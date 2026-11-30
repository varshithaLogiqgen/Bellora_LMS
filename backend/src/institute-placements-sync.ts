import { pool } from "./db.js";

// Advisory lock key — unique integer for this feature
const ADVISORY_LOCK_KEY = 2_026_027; // matches migration numbers

const DEFAULT_SYNC_INTERVAL_MS = 3_600_000; // 1 hour

// ── HTML utilities ────────────────────────────────────────────────────────────

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ── Provider interface ────────────────────────────────────────────────────────

interface NormalizedListing {
  externalId: string;
  sourceUrl: string;
  jobTitle: string;
  companyName: string;
  description: string;
  location: string | null;
  workMode: "onsite" | "remote" | "hybrid" | null;
  employmentType: "full_time" | "part_time" | "contract" | "freelance" | "other" | null;
  salaryPackage: string | null;
  requiredSkills: string[];
  externalUrl: string;
  opportunityType: "job" | "internship";
  providerUpdatedAt: Date | null;
  internshipDuration: string | null;
}

interface SyncFilter {
  keywords: string[];
  locations: string[];
  experienceLevels: string[];
  syncTypes: string[];
}

interface ProviderAdapter {
  name: string;
  fetchListings(filter: SyncFilter): Promise<NormalizedListing[]>;
}

// ── JSearch (RapidAPI) adapter ────────────────────────────────────────────────

function mapJSearchWorkMode(remote: unknown): "remote" | "onsite" | null {
  if (remote === true || remote === "true" || remote === 1) return "remote";
  return "onsite";
}

function mapJSearchEmploymentType(et: string | undefined): NormalizedListing["employmentType"] {
  if (!et) return null;
  const upper = et.toUpperCase();
  if (upper.includes("FULL")) return "full_time";
  if (upper.includes("PART")) return "part_time";
  if (upper.includes("CONTRACT")) return "contract";
  if (upper.includes("FREELANCE")) return "freelance";
  return "other";
}

function detectInternship(title: string, et: string | undefined): boolean {
  const haystack = `${title} ${et ?? ""}`.toLowerCase();
  return haystack.includes("intern");
}

class JSearchAdapter implements ProviderAdapter {
  readonly name = "jsearch";

  async fetchListings(filter: SyncFilter): Promise<NormalizedListing[]> {
    const apiKey = process.env.JOBS_API_KEY;
    if (!apiKey) {
      throw new Error("JOBS_API_KEY env var not set");
    }

    const results: NormalizedListing[] = [];
    const queries = filter.keywords.length > 0 ? filter.keywords : ["software developer"];

    for (const keyword of queries.slice(0, 5)) {
      const params = new URLSearchParams({
        query: keyword,
        num_pages: "2",
        date_posted: "week",
      });
      if (filter.locations.length > 0) {
        params.set("location", filter.locations[0]);
      }
      if (filter.experienceLevels.length > 0) {
        params.set("job_requirements", filter.experienceLevels.join(","));
      }

      const url = `https://jsearch.p.rapidapi.com/search?${params.toString()}`;

      let resp: Response;
      try {
        resp = await fetch(url, {
          headers: {
            "x-rapidapi-key": apiKey,
            "x-rapidapi-host": "jsearch.p.rapidapi.com",
          },
        });
      } catch (err) {
        console.error(`[jobs-sync] JSearch fetch error for "${keyword}":`, err);
        continue;
      }

      if (!resp.ok) {
        console.error(`[jobs-sync] JSearch HTTP ${resp.status} for "${keyword}"`);
        continue;
      }

      let body: { data?: unknown[] };
      try {
        body = (await resp.json()) as { data?: unknown[] };
      } catch {
        console.error(`[jobs-sync] JSearch JSON parse error for "${keyword}"`);
        continue;
      }

      for (const item of body.data ?? []) {
        const j = item as Record<string, unknown>;
        const id = String(j["job_id"] ?? "");
        const title = String(j["job_title"] ?? "");
        if (!id || !title) continue;

        const isIntern =
          detectInternship(title, j["job_employment_type"] as string | undefined) ||
          filter.syncTypes.includes("internship");
        const opportunityType: "job" | "internship" =
          filter.syncTypes.includes("internship") && !filter.syncTypes.includes("job")
            ? "internship"
            : isIntern
              ? "internship"
              : "job";

        const rawDescription = String(
          (j["job_description"] as string | undefined) ?? ""
        );

        const skillsRaw = j["job_required_skills"];
        const skills: string[] = Array.isArray(skillsRaw)
          ? (skillsRaw as unknown[]).map((s) => String(s)).filter(Boolean).slice(0, 15)
          : [];

        results.push({
          externalId: id,
          sourceUrl: String(j["job_apply_link"] ?? j["job_google_link"] ?? ""),
          jobTitle: title,
          companyName: String(j["employer_name"] ?? "Unknown"),
          description: stripHtml(rawDescription).slice(0, 5000),
          location: String(j["job_city"] ?? j["job_country"] ?? "").trim() || null,
          workMode: mapJSearchWorkMode(j["job_is_remote"]),
          employmentType: mapJSearchEmploymentType(j["job_employment_type"] as string | undefined),
          salaryPackage: null, // JSearch salary data is sparse
          requiredSkills: skills,
          externalUrl: String(j["job_apply_link"] ?? ""),
          opportunityType,
          providerUpdatedAt: j["job_posted_at_datetime_utc"]
            ? new Date(String(j["job_posted_at_datetime_utc"]))
            : null,
          internshipDuration: null,
        });
      }
    }

    return results;
  }
}

// ── Provider registry ─────────────────────────────────────────────────────────

function getAdapter(provider: string): ProviderAdapter | null {
  if (provider === "jsearch") return new JSearchAdapter();
  return null;
}

// ── Sync logic ────────────────────────────────────────────────────────────────

interface SyncConfig {
  organizationId: string;
  provider: string;
  keywords: string[];
  locations: string[];
  experienceLevels: string[];
  syncTypes: string[];
  autoPublish: boolean;
}

async function syncOrg(cfg: SyncConfig): Promise<void> {
  const adapter = getAdapter(cfg.provider);
  if (!adapter) {
    console.error(`[jobs-sync] Unknown provider "${cfg.provider}" for org ${cfg.organizationId}`);
    return;
  }

  const runId: string = await (async () => {
    const r = await pool.query<{ id: string }>(
      `INSERT INTO public.institute_placement_sync_runs
         (organization_id, provider, triggered_by)
       VALUES ($1, $2, 'scheduler')
       RETURNING id`,
      [cfg.organizationId, cfg.provider]
    );
    return r.rows[0].id;
  })();

  let fetched = 0;
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  let errorMessage: string | null = null;

  try {
    // Find or create a system membership to use as created_by
    const memberRes = await pool.query<{ id: string }>(
      `SELECT m.id FROM public.memberships m
       WHERE m.organization_id = $1
         AND m.role IN ('institute_admin', 'admin')
         AND m.status = 'active'
       ORDER BY m.created_at ASC
       LIMIT 1`,
      [cfg.organizationId]
    );
    if (memberRes.rows.length === 0) {
      throw new Error("No active admin membership found for org");
    }
    const adminMembershipId = memberRes.rows[0].id;

    const listings = await adapter.fetchListings({
      keywords: cfg.keywords,
      locations: cfg.locations,
      experienceLevels: cfg.experienceLevels,
      syncTypes: cfg.syncTypes,
    });
    fetched = listings.length;

    for (const listing of listings) {
      try {
        // Check if this listing was previously hidden or archived — never re-import
        const existingRes = await pool.query<{
          id: string;
          import_review_status: string | null;
          status: string;
        }>(
          `SELECT id, import_review_status, status
           FROM public.institute_placements
           WHERE organization_id = $1
             AND import_source = $2
             AND import_external_id = $3`,
          [cfg.organizationId, cfg.provider, listing.externalId]
        );

        if (existingRes.rows.length > 0) {
          const existing = existingRes.rows[0];
          // Never touch hidden or archived listings
          if (existing.import_review_status === "hidden" || existing.status === "archived") {
            skipped++;
            continue;
          }

          // Update provider-owned fields only
          await pool.query(
            `UPDATE public.institute_placements SET
               job_title               = $1,
               company_name            = $2,
               description             = $3,
               location                = $4,
               work_mode               = $5,
               employment_type         = $6,
               required_skills         = $7,
               external_url            = $8,
               import_last_synced_at   = now(),
               import_provider_updated_at = $9,
               updated_at              = now()
             WHERE id = $10`,
            [
              listing.jobTitle,
              listing.companyName,
              listing.description,
              listing.location,
              listing.workMode,
              listing.employmentType,
              listing.requiredSkills,
              listing.externalUrl,
              listing.providerUpdatedAt,
              existing.id,
            ]
          );
          updated++;
        } else {
          // New listing — insert
          const reviewStatus = cfg.autoPublish ? "approved" : "pending_review";
          const status = cfg.autoPublish ? "published" : "draft";

          await pool.query(
            `INSERT INTO public.institute_placements (
               organization_id,
               opportunity_type,
               status,
               company_name,
               job_title,
               description,
               required_skills,
               location,
               work_mode,
               employment_type,
               audience_type,
               external_url,
               internship_duration,
               import_source,
               import_external_id,
               import_source_url,
               import_first_seen_at,
               import_last_synced_at,
               import_provider_updated_at,
               import_review_status,
               created_by_membership_id,
               published_at
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
               'all',$11,$12,$13,$14,$15,
               now(), now(), $16, $17, $18,
               CASE WHEN $3 = 'published' THEN now() ELSE NULL END
             )`,
            [
              cfg.organizationId,
              listing.opportunityType,
              status,
              listing.companyName,
              listing.jobTitle,
              listing.description,
              listing.requiredSkills,
              listing.location,
              listing.workMode,
              listing.employmentType,
              listing.externalUrl,
              listing.internshipDuration,
              cfg.provider,
              listing.externalId,
              listing.sourceUrl,
              listing.providerUpdatedAt,
              reviewStatus,
              adminMembershipId,
            ]
          );
          imported++;
        }
      } catch (rowErr) {
        failed++;
        console.error(`[jobs-sync] Failed to upsert listing ${listing.externalId}:`, rowErr);
      }
    }

    // Mark run succeeded and update config timestamps
    await pool.query(
      `UPDATE public.institute_placement_sync_runs
       SET finished_at = now(), status = 'success',
           fetched = $1, imported = $2, updated_count = $3,
           skipped = $4, failed_count = $5
       WHERE id = $6`,
      [fetched, imported, updated, skipped, failed, runId]
    );

    await pool.query(
      `UPDATE public.institute_placement_sync_config
       SET last_sync_succeeded_at = now(),
           last_sync_started_at   = now(),
           updated_at             = now()
       WHERE organization_id = $1`,
      [cfg.organizationId]
    );

    console.log(
      `[jobs-sync] org=${cfg.organizationId} fetched=${fetched} imported=${imported} updated=${updated} skipped=${skipped} failed=${failed}`
    );
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err);
    console.error(`[jobs-sync] Sync failed for org ${cfg.organizationId}:`, err);

    await pool.query(
      `UPDATE public.institute_placement_sync_runs
       SET finished_at = now(), status = 'failed',
           fetched = $1, imported = $2, updated_count = $3,
           skipped = $4, failed_count = $5, error_message = $6
       WHERE id = $7`,
      [fetched, imported, updated, skipped, failed, errorMessage, runId]
    ).catch(() => {});
  }
}

async function runAllSyncs(): Promise<void> {
  // Try to acquire advisory lock — skip if another process is already syncing
  const lockRes = await pool.query<{ pg_try_advisory_lock: boolean }>(
    "SELECT pg_try_advisory_lock($1)",
    [ADVISORY_LOCK_KEY]
  );
  if (!lockRes.rows[0].pg_try_advisory_lock) {
    return; // another sync is running
  }

  try {
    const cfgRes = await pool.query<{
      organization_id: string;
      provider: string;
      keywords: string[];
      locations: string[];
      experience_levels: string[];
      sync_types: string[];
      auto_publish: boolean;
    }>(
      `SELECT c.organization_id, c.provider, c.keywords, c.locations,
              c.experience_levels, c.sync_types, c.auto_publish
       FROM public.institute_placement_sync_config c
       JOIN public.organizations o ON o.id = c.organization_id
       WHERE c.enabled = true
         AND c.provider IS NOT NULL
         AND o.status = 'active'
         AND o.type = 'institute'
         AND (
           c.next_sync_at IS NULL
           OR c.next_sync_at <= now()
         )`
    );

    for (const row of cfgRes.rows) {
      await syncOrg({
        organizationId: row.organization_id,
        provider: row.provider,
        keywords: row.keywords ?? [],
        locations: row.locations ?? [],
        experienceLevels: row.experience_levels ?? [],
        syncTypes: row.sync_types ?? ["job", "internship"],
        autoPublish: row.auto_publish,
      });

      // Set next_sync_at based on the org's configured interval
      await pool.query(
        `UPDATE public.institute_placement_sync_config
         SET next_sync_at = now() + (sync_interval_minutes * interval '1 minute'),
             updated_at   = now()
         WHERE organization_id = $1`,
        [row.organization_id]
      );
    }
  } finally {
    await pool
      .query("SELECT pg_advisory_unlock($1)", [ADVISORY_LOCK_KEY])
      .catch(() => {});
  }
}

// ── Auto-seed: create default sync config for every active institute org ────────
// Runs once at startup when JOBS_API_PROVIDER + JOBS_API_KEY are set.
// Orgs that already have a config row are skipped (ON CONFLICT DO NOTHING).

const DEFAULT_KEYWORDS = [
  "fresher data scientist",
  "python developer fresher",
  "full stack developer fresher",
  "ai engineer fresher",
  "machine learning fresher",
  "data analyst fresher",
];

async function seedSyncConfigs(): Promise<void> {
  const provider = process.env.JOBS_API_PROVIDER;
  const apiKey = process.env.JOBS_API_KEY;
  if (!provider || !apiKey) return;

  try {
    // Find all active institute orgs that have no sync config yet
    const orgs = await pool.query<{ id: string }>(
      `SELECT o.id FROM public.organizations o
       WHERE o.type = 'institute' AND o.status = 'active'
         AND NOT EXISTS (
           SELECT 1 FROM public.institute_placement_sync_config c
           WHERE c.organization_id = o.id
         )`
    );

    for (const org of orgs.rows) {
      await pool.query(
        `INSERT INTO public.institute_placement_sync_config
           (organization_id, provider, enabled, auto_publish,
            keywords, locations, sync_types, sync_interval_minutes)
         VALUES ($1, $2, true, true, $3, '{}', ARRAY['job','internship'], $4)
         ON CONFLICT (organization_id) DO NOTHING`,
        [
          org.id,
          provider,
          DEFAULT_KEYWORDS,
          Math.round((parseInt(process.env.JOBS_SYNC_INTERVAL_MS ?? "86400000", 10)) / 60_000),
        ]
      );
      console.log(`[jobs-sync] Auto-seeded sync config for org ${org.id}`);
    }
  } catch (err) {
    console.error("[jobs-sync] Could not seed sync configs:", err);
  }
}

// ── Scheduler — same pattern as deadline-reminders.ts ────────────────────────

export function startJobsSync(): void {
  const intervalMs = process.env.JOBS_SYNC_INTERVAL_MS
    ? parseInt(process.env.JOBS_SYNC_INTERVAL_MS, 10)
    : DEFAULT_SYNC_INTERVAL_MS;

  async function tick(): Promise<void> {
    try {
      await runAllSyncs();
    } catch (error) {
      console.error("[jobs-sync] Unexpected error in sync tick:", error);
    } finally {
      setTimeout(() => void tick(), intervalMs).unref();
    }
  }

  // Seed default configs first, then start the sync loop
  void seedSyncConfigs().then(() => void tick());
}

// ── Manual trigger (called by admin "Sync Now" route) ─────────────────────────

export async function triggerOrgSync(
  organizationId: string,
  triggeredBy: "admin"
): Promise<{ runId: string }> {
  const cfgRes = await pool.query<{
    provider: string;
    keywords: string[];
    locations: string[];
    experience_levels: string[];
    sync_types: string[];
    auto_publish: boolean;
  }>(
    `SELECT provider, keywords, locations, experience_levels, sync_types, auto_publish
     FROM public.institute_placement_sync_config
     WHERE organization_id = $1 AND enabled = true AND provider IS NOT NULL`,
    [organizationId]
  );

  if (cfgRes.rows.length === 0) {
    throw new Error("Sync not configured or not enabled for this organisation");
  }

  const cfg = cfgRes.rows[0];

  // Insert a run row up front so we can return its ID immediately
  const runRes = await pool.query<{ id: string }>(
    `INSERT INTO public.institute_placement_sync_runs
       (organization_id, provider, triggered_by)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [organizationId, cfg.provider, triggeredBy]
  );
  const runId = runRes.rows[0].id;

  // Fire and forget — caller gets the runId to poll status
  void (async () => {
    try {
      await syncOrg({
        organizationId,
        provider: cfg.provider,
        keywords: cfg.keywords ?? [],
        locations: cfg.locations ?? [],
        experienceLevels: cfg.experience_levels ?? [],
        syncTypes: cfg.sync_types ?? ["job", "internship"],
        autoPublish: cfg.auto_publish,
      });
    } catch (err) {
      console.error("[jobs-sync] triggerOrgSync error:", err);
    }
  })();

  return { runId };
}
