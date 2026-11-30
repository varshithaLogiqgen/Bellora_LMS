import { Router } from "express";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();
const uuid = z.string().uuid();

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  next();
});

async function getStudentMembership(userId: string, organizationId: string) {
  const result = await pool.query<{ id: string }>(
    `SELECT m.id
     FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.role = 'student' AND m.status = 'active'`,
    [userId, organizationId],
  );
  if (!result.rows[0]) throw new ApiError(403, "Active Institute Student access is required");
  return result.rows[0].id;
}

const httpsUrl = z.string().max(500).refine(
  (v) => v === "" || /^https:\/\/.+/i.test(v),
  "Only HTTPS URLs are allowed",
);

const githubUrl = z.string().max(500).refine(
  (v) => v === "" || /^https:\/\/(www\.)?github\.com\/.+/i.test(v),
  "Must be a GitHub URL (https://github.com/...)",
);

const linkedinUrl = z.string().max(500).refine(
  (v) => v === "" || /^https:\/\/(www\.)?linkedin\.com\/.+/i.test(v),
  "Must be a LinkedIn URL (https://linkedin.com/...)",
);

const extraLinkSchema = z.object({
  label: z.string().max(50),
  url: httpsUrl,
});

const featuredProjectSchema = z.object({
  title: z.string().max(200),
  description: z.string().max(1000),
  tools: z.string().max(500).default(""),
  repo_url: httpsUrl.default(""),
  demo_url: httpsUrl.default(""),
  career_project_id: z.string().uuid().nullable().default(null),
});

const educationSchema = z.object({
  degree: z.string().max(200),
  institution: z.string().max(200),
  years: z.string().max(50),
});

const profileSchema = z.object({
  headline: z.string().max(200).default(""),
  target_role: z.string().max(200).default(""),
  about: z.string().max(2000).default(""),
  skills: z.array(z.string().max(50)).max(30).default([]),
  github_url: githubUrl.default(""),
  linkedin_url: linkedinUrl.default(""),
  portfolio_url: httpsUrl.default(""),
  extra_links: z.array(extraLinkSchema).max(10).default([]),
  featured_projects: z.array(featuredProjectSchema).max(3).default([]),
  education: z.array(educationSchema).max(5).default([]),
});

const emptyProfile = {
  headline: "",
  target_role: "",
  about: "",
  skills: [],
  github_url: "",
  linkedin_url: "",
  portfolio_url: "",
  extra_links: [],
  featured_projects: [],
  education: [],
  updated_at: null,
};

// GET /:organizationId — fetch profile + institute context
router.get("/:organizationId", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const membershipId = await getStudentMembership(req.session.userId!, organizationId);

    let profile: typeof emptyProfile & { updated_at: string | null } = { ...emptyProfile, updated_at: null };
    const result = await pool.query(
      `SELECT headline, target_role, about, skills, github_url, linkedin_url,
              portfolio_url, extra_links, featured_projects, education, updated_at
       FROM student_professional_profiles
       WHERE membership_id = $1 AND organization_id = $2`,
      [membershipId, organizationId],
    );
    if (result.rows[0]) profile = result.rows[0] as typeof profile;

    // Batches
    const batches = await pool.query<{ batch_name: string }>(
      `SELECT b.name AS batch_name
       FROM institute_batch_enrollments e
       JOIN institute_batches b ON b.id = e.batch_id AND b.organization_id = e.organization_id
       WHERE e.organization_id = $1 AND e.student_membership_id = $2
       ORDER BY e.enrolled_at DESC`,
      [organizationId, membershipId],
    );

    // Student ID
    const idSuffix = parseInt(membershipId.replace(/-/g, "").slice(-6), 16) % 10000;
    const studentId = `ST-${String(idSuffix).padStart(4, "0")}`;

    // Org name
    const org = await pool.query<{ name: string }>(
      `SELECT name FROM organizations WHERE id = $1`,
      [organizationId],
    );

    // Certificates
    const certs = await pool.query<{ course_name: string; batch_name: string; issued_at: string }>(
      `SELECT course_name, batch_name, issued_at
       FROM institute_completion_certificates
       WHERE organization_id = $1 AND student_membership_id = $2
       ORDER BY issued_at DESC`,
      [organizationId, membershipId],
    );

    // User info
    const user = await pool.query<{ full_name: string; email: string; avatar_url: string | null }>(
      `SELECT full_name, email, avatar_url FROM users WHERE id = $1`,
      [req.session.userId!],
    );

    res.json({
      success: true,
      profile,
      context: {
        studentId,
        batches: batches.rows.map((r) => r.batch_name),
        instituteName: org.rows[0]?.name ?? "",
        certificates: certs.rows,
        user: user.rows[0] ?? { full_name: "", email: "", avatar_url: null },
      },
    });
  } catch (err) {
    if (err instanceof ApiError) {
      res.status(err.status).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
});

// PUT /:organizationId — save profile
router.put("/:organizationId", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const membershipId = await getStudentMembership(req.session.userId!, organizationId);

    const data = profileSchema.parse(req.body);

    await pool.query(
      `INSERT INTO student_professional_profiles
         (membership_id, organization_id, headline, target_role, about, skills,
          github_url, linkedin_url, portfolio_url, extra_links, featured_projects, education, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, now())
       ON CONFLICT (membership_id, organization_id) DO UPDATE SET
         headline          = EXCLUDED.headline,
         target_role       = EXCLUDED.target_role,
         about             = EXCLUDED.about,
         skills            = EXCLUDED.skills,
         github_url        = EXCLUDED.github_url,
         linkedin_url      = EXCLUDED.linkedin_url,
         portfolio_url     = EXCLUDED.portfolio_url,
         extra_links       = EXCLUDED.extra_links,
         featured_projects = EXCLUDED.featured_projects,
         education         = EXCLUDED.education,
         updated_at        = now()`,
      [
        membershipId,
        organizationId,
        data.headline,
        data.target_role,
        data.about,
        data.skills,
        data.github_url,
        data.linkedin_url,
        data.portfolio_url,
        JSON.stringify(data.extra_links),
        JSON.stringify(data.featured_projects),
        JSON.stringify(data.education),
      ],
    );

    res.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ success: false, message: err.issues[0]?.message ?? "Invalid input" });
      return;
    }
    if (err instanceof ApiError) {
      res.status(err.status).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
});

export default router;
