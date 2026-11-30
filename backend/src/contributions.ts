import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();
const uploadDirectory = resolve(
  process.env.CONTRIBUTION_UPLOAD_DIR ?? "uploads/contributions",
);
const maximumFileSize = 100 * 1024 * 1024;

const allowedTypes: Record<
  string,
  { kind: "document" | "video"; mimeTypes: string[] }
> = {
  ".csv": { kind: "document", mimeTypes: ["text/csv", "application/vnd.ms-excel"] },
  ".doc": { kind: "document", mimeTypes: ["application/msword"] },
  ".docx": {
    kind: "document",
    mimeTypes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  },
  ".pdf": { kind: "document", mimeTypes: ["application/pdf"] },
  ".ppt": { kind: "document", mimeTypes: ["application/vnd.ms-powerpoint"] },
  ".pptx": {
    kind: "document",
    mimeTypes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  },
  ".txt": { kind: "document", mimeTypes: ["text/plain"] },
  ".xls": { kind: "document", mimeTypes: ["application/vnd.ms-excel"] },
  ".xlsx": {
    kind: "document",
    mimeTypes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  },
  ".mov": { kind: "video", mimeTypes: ["video/quicktime"] },
  ".mp4": { kind: "video", mimeTypes: ["video/mp4"] },
  ".webm": { kind: "video", mimeTypes: ["video/webm"] },
};

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const idSchema = z.string().uuid();

const metadataSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).default(""),
  category: z.string().trim().min(1).max(80).default("General"),
  tags: z.string().max(2000).default("[]").transform((value, ctx) => {
    let decoded: unknown;
    try {
      decoded = JSON.parse(value);
    } catch {
      decoded = null;
    }

    const result = z.array(z.string().trim().min(1).max(40)).max(10).safeParse(decoded);
    if (!result.success) {
      ctx.addIssue({ code: "custom", message: "Use up to 10 tags, each 1–40 characters" });
      return z.NEVER;
    }

    return [...new Map(result.data.map((tag) => [tag.toLowerCase(), tag])).values()];
  }),
  kind: z.enum(["document", "video"]),
  status: z.enum(["draft", "submitted", "published"]),
}).strict();

const createSchema = metadataSchema.extend({ organizationId: idSchema });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadDirectory),
    filename: (_req, file, callback) =>
      callback(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: maximumFileSize, files: 1, fields: 7, fieldSize: 10_000, parts: 8 },
  fileFilter: (_req, file, callback) => {
    const allowed = allowedTypes[extname(file.originalname).toLowerCase()];
    if (!allowed || !allowed.mimeTypes.includes(file.mimetype)) {
      callback(new ApiError(400, "Choose a supported document or video file"));
      return;
    }
    callback(null, true);
  },
});

type MemberAccess = {
  id: string;
  role: "company_admin" | "manager" | "employee";
  manager_membership_id: string | null;
};

async function membership(
  db: Pick<PoolClient, "query">,
  organizationId: string,
  userId: string,
) {
  const result = await db.query<MemberAccess>(
    `SELECT m.id, m.role, m.manager_membership_id
     FROM memberships m
     JOIN organizations o ON o.id = m.organization_id
     JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1 AND m.user_id = $2
       AND m.organization_type = 'company'
       AND m.role IN ('company_admin', 'manager', 'employee')
       AND m.status = 'active' AND u.status = 'active'
       AND o.type = 'company' AND o.status = 'active'
     ORDER BY CASE m.role WHEN 'company_admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,
       m.created_at, m.id
     LIMIT 1`,
    [organizationId, userId],
  );

  if (!result.rows[0]) {
    throw new ApiError(403, "Active company membership is required");
  }
  return result.rows[0];
}

async function reviewer(
  db: Pick<PoolClient, "query">,
  organizationId: string,
  userId: string,
  managerId: string | null,
) {
  if (!managerId) return null;

  const result = await db.query<{ id: string; user_id: string; full_name: string }>(
    `SELECT m.id, m.user_id, u.full_name
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.id = $1 AND m.organization_id = $2
       AND m.organization_type = 'company' AND m.role = 'manager'
       AND m.status = 'active' AND u.status = 'active' AND m.user_id <> $3`,
    [managerId, organizationId, userId],
  );

  return result.rows[0] ?? null;
}

async function workflow(
  db: PoolClient,
  organizationId: string,
  userId: string,
  status: string,
) {
  const access = await membership(db, organizationId, userId);
  if (status === "draft") return null;

  if (access.role === "employee") {
    if (status === "published") {
      throw new ApiError(403, "Employees cannot publish directly. Submit to your Manager for approval.");
    }

    const assigned = await reviewer(db, organizationId, userId, access.manager_membership_id);
    if (!assigned) {
      throw new ApiError(409, "Ask your Company Admin to assign a Manager before submitting.");
    }

    return assigned.id;
  }

  if (status === "submitted") {
    throw new ApiError(400, "Managers and Admins can publish directly. Choose Publish or Save draft.");
  }

  return null;
}

async function transaction<T>(
  organizationId: string,
  action: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const company = await client.query(
      `SELECT id FROM organizations WHERE id = $1 AND type = 'company'
       AND status = 'active' FOR UPDATE`,
      [organizationId],
    );

    if (!company.rowCount) throw new ApiError(403, "Company is unavailable");

    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function storedPath(filename: string) {
  if (
    basename(filename) !== filename ||
    !/^[a-f0-9-]+\.(csv|doc|docx|pdf|ppt|pptx|txt|xls|xlsx|mov|mp4|webm)$/i.test(filename)
  ) {
    throw new ApiError(404, "File not found");
  }

  return resolve(uploadDirectory, filename);
}

async function removeFile(filename: string | null) {
  if (!filename) return;

  try {
    await unlink(storedPath(filename));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("Could not remove obsolete contribution file:", error);
    }
  }
}

function checkFile(
  req: Request,
  kind: string,
  status: string,
  current?: { kind: string; stored_filename: string | null },
) {
  if (req.file) {
    if (!req.file.size) throw new ApiError(400, "The selected file is empty");

    if (allowedTypes[extname(req.file.originalname).toLowerCase()]?.kind !== kind) {
      throw new ApiError(400, "The file does not match the selected contribution type");
    }
  } else if (current?.stored_filename && current.kind !== kind) {
    throw new ApiError(400, "Upload a replacement file to change its type");
  }

  if (status !== "draft" && !req.file && !current?.stored_filename) {
    throw new ApiError(400, "Add a document or video before submitting or publishing");
  }
}

async function ownedCompany(id: string, userId: string) {
  const result = await pool.query<{ organization_id: string }>(
    "SELECT organization_id FROM contributions WHERE id = $1 AND user_id = $2",
    [id, userId],
  );

  if (!result.rows[0]) throw new ApiError(404, "Contribution not found");
  return result.rows[0].organization_id;
}

function withUpload(
  req: Request,
  res: Response,
  next: NextFunction,
  action: () => Promise<void>,
) {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      next(new ApiError(
        400,
        error.code === "LIMIT_FILE_SIZE"
          ? "Files must be 100 MB or smaller"
          : "Upload one file and the expected form fields",
      ));
      return;
    }

    if (error) {
      next(error);
      return;
    }

    void action().catch(async (failure: unknown) => {
      await removeFile(req.file?.filename ?? null);
      next(failure);
    });
  });
}

// Keep this router inside auth.ts, after its session and Origin middleware.
router.use(async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session?.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }

  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.get("origin") !== (process.env.FRONTEND_URL ?? "http://localhost:3000")
  ) {
    res.status(403).json({ success: false, message: "Request origin is not allowed" });
    return;
  }

  try {
    const user = await pool.query(
      "SELECT id FROM users WHERE id = $1 AND status = 'active'",
      [req.session.userId],
    );

    if (!user.rowCount) {
      throw new ApiError(401, "Please sign in with an active account");
    }

    next();
  } catch (error) {
    next(error);
  }
});

router.get("/workspaces", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT DISTINCT ON (m.organization_id)
         m.organization_id AS id, o.name, m.role, m.manager_membership_id
       FROM memberships m JOIN organizations o ON o.id = m.organization_id
       WHERE m.user_id = $1 AND m.organization_type = 'company'
         AND m.role IN ('company_admin', 'manager', 'employee')
         AND m.status = 'active' AND o.status = 'active' AND o.type = 'company'
       ORDER BY m.organization_id,
         CASE m.role WHEN 'company_admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,
         m.created_at, m.id`,
      [req.session.userId],
    );

    const workspaces = [];

    for (const company of result.rows) {
      const assigned = company.role === "employee"
        ? await reviewer(pool, company.id, req.session.userId!, company.manager_membership_id)
        : null;

      workspaces.push({
        id: company.id,
        name: company.name,
        role: company.role,
        can_publish: company.role !== "employee",
        can_submit: company.role === "employee" && Boolean(assigned),
        reviewer_name: assigned?.full_name ?? null,
      });
    }

    res.json({ success: true, workspaces });
  } catch (error) {
    next(error);
  }
});

// Knowledge Library

const libraryQuerySchema = z.object({
  organizationId: z.string().uuid(),
  search: z.string().trim().max(200).default(""),
  kind: z.enum(["all", "document", "video"]).default("all"),
  category: z.string().trim().max(80).default(""),
  bookmarked: z.enum(["true", "false"]).default("false"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
}).strict();

async function libraryResource(
  db: Pick<PoolClient, "query">,
  contributionId: string,
  userId: string,
  lock = false,
) {
  const result = await db.query(
    `SELECT c.id, c.organization_id, c.stored_filename, c.original_filename, c.mime_type
     FROM contributions c
     JOIN organizations o ON o.id = c.organization_id
     WHERE c.id = $1
       AND c.status = 'published'
       AND c.archived_at IS NULL
       AND c.stored_filename IS NOT NULL
       AND o.type = 'company'
       AND o.status = 'active'
       AND EXISTS (
         SELECT 1
         FROM memberships m
         JOIN users viewer ON viewer.id = m.user_id
         WHERE m.user_id = $2
           AND m.organization_id = c.organization_id
           AND m.organization_type = 'company'
           AND m.role IN ('company_admin', 'manager', 'employee')
           AND m.status = 'active'
           AND viewer.status = 'active'
       )
     ${lock ? "FOR SHARE OF c" : ""}`,
    [contributionId, userId],
  );

  if (!result.rows[0]) throw new ApiError(404, "Published resource not found");
  return result.rows[0];
}

router.get("/library", async (req, res, next) => {
  try {
    const parsed = libraryQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new ApiError(400, "Invalid library filters");

    const input = parsed.data;
    const userId = req.session.userId!;
    const viewer = await membership(pool, input.organizationId, userId);

    // All trusted DB values (viewer.id, viewer.role, viewer.manager_membership_id)
    // are embedded as literals so params stay contiguous and PostgreSQL can always
    // infer types for every $N referenced.

    // Used by resources/count queries: $6 = userId (positions match baseParams)
    let visibilityClause: string;
    // Used by categories query: $2 = userId (only $1 and $2 needed → no gaps)
    let catVisibilityClause: string;

    if (viewer.role === "company_admin") {
      visibilityClause = "TRUE";
      catVisibilityClause = "TRUE";
    } else if (viewer.role === "manager") {
      const teamClause = `EXISTS (
          SELECT 1 FROM memberships am
          WHERE am.organization_id = $1
            AND am.user_id = c.user_id
            AND am.organization_type = 'company'
            AND am.role = 'employee'
            AND am.status = 'active'
            AND am.manager_membership_id = '${viewer.id}'
        )`;
      visibilityClause = `(c.user_id = $6 OR ${teamClause})`;
      catVisibilityClause = `(c.user_id = $2 OR ${teamClause})`;
    } else if (viewer.manager_membership_id) {
      // employee with an assigned manager — own + teammates
      const teamClause = `EXISTS (
          SELECT 1 FROM memberships am
          WHERE am.organization_id = $1
            AND am.user_id = c.user_id
            AND am.organization_type = 'company'
            AND am.role = 'employee'
            AND am.status = 'active'
            AND am.manager_membership_id = '${viewer.manager_membership_id}'
        )`;
      visibilityClause = `(c.user_id = $6 OR ${teamClause})`;
      catVisibilityClause = `(c.user_id = $2 OR ${teamClause})`;
    } else {
      // employee with no manager assigned — own content only
      visibilityClause = "c.user_id = $6";
      catVisibilityClause = "c.user_id = $2";
    }

    // can_remove: admin always can; managers can remove their direct reports' content.
    // Embedded as literals (trusted DB values) so the resources query stays self-contained.
    const canRemoveClause = viewer.role === "company_admin"
      ? "TRUE"
      : `EXISTS (
          SELECT 1 FROM memberships author_membership
          WHERE author_membership.organization_id = c.organization_id
            AND author_membership.user_id = c.user_id
            AND author_membership.organization_type = 'company'
            AND author_membership.role = 'employee'
            AND author_membership.status = 'active'
            AND author_membership.manager_membership_id = '${viewer.id}'
        )`;

    const baseParams = [
      input.organizationId,        // $1
      input.search,                // $2
      input.kind,                  // $3
      input.category,              // $4
      input.bookmarked === "true", // $5
      userId,                      // $6
    ];

    const conditions = `
      c.organization_id = $1
      AND c.status = 'published'
      AND c.archived_at IS NULL
      AND c.stored_filename IS NOT NULL
      AND o.type = 'company'
      AND o.status = 'active'
      AND (
        $2 = ''
        OR strpos(
          lower(concat_ws(' ', c.title, c.description, c.category, array_to_string(c.tags, ' '))),
          lower($2)
        ) > 0
      )
      AND ($3 = 'all' OR c.kind = $3)
      AND ($4 = '' OR c.category = $4)
      AND ($5::boolean = false OR bookmark.user_id IS NOT NULL)
      AND ${visibilityClause}
    `;

    const joins = `
      FROM contributions c
      JOIN organizations o ON o.id = c.organization_id
      LEFT JOIN contribution_bookmarks bookmark
        ON bookmark.contribution_id = c.id
       AND bookmark.organization_id = c.organization_id
       AND bookmark.user_id = $6
    `;

    const [resources, count, categories] = await Promise.all([
      pool.query(
        `SELECT
           c.id, c.organization_id, o.name AS organization_name,
           c.title, c.description, c.kind, c.category, c.tags,
           c.original_filename, c.mime_type, c.file_size, c.created_at, c.published_at,
           author.full_name AS author_name,
           (bookmark.user_id IS NOT NULL) AS bookmarked,
           (${canRemoveClause}) AS can_remove
         ${joins}
         JOIN users author ON author.id = c.user_id
         WHERE ${conditions}
         ORDER BY c.published_at DESC, c.id DESC
         LIMIT $7 OFFSET $8`,
        [...baseParams, input.limit, (input.page - 1) * input.limit],
      ),
      pool.query(
        `SELECT count(*) AS total
         ${joins}
         WHERE ${conditions}`,
        baseParams,
      ),
      pool.query(
        `SELECT DISTINCT c.category
         FROM contributions c
         JOIN organizations o ON o.id = c.organization_id
         WHERE c.organization_id = $1
           AND c.status = 'published'
           AND c.archived_at IS NULL
           AND c.stored_filename IS NOT NULL
           AND o.type = 'company'
           AND o.status = 'active'
           AND ${catVisibilityClause}
         ORDER BY c.category`,
        // catVisibilityClause uses $1 (orgId) and $2 (userId) at most — no gaps, types always inferable
        viewer.role === "company_admin" ? [input.organizationId] : [input.organizationId, userId],
      ),
    ]);

    const total = Number(count.rows[0].total);

    res.json({
      success: true,
      resources: resources.rows,
      categories: categories.rows.map((row) => row.category),
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.ceil(total / input.limit),
    });
  } catch (error) {
    next(error);
  }
});

router.post("/library/:id/bookmark", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, "Invalid resource ID");

    const userId = req.session.userId!;
    const resource = await libraryResource(pool, id.data, userId);

    await transaction(resource.organization_id, async (client) => {
      await libraryResource(client, id.data, userId, true);

      await client.query(
        `INSERT INTO contribution_bookmarks (user_id, contribution_id, organization_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, contribution_id) DO NOTHING`,
        [userId, id.data, resource.organization_id],
      );
    });

    res.json({ success: true, bookmarked: true, message: "Bookmark saved" });
  } catch (error) {
    next(error);
  }
});

router.delete("/library/:id/bookmark", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, "Invalid resource ID");

    const userId = req.session.userId!;
    const resource = await libraryResource(pool, id.data, userId);

    await transaction(resource.organization_id, async (client) => {
      await libraryResource(client, id.data, userId, true);

      await client.query(
        `DELETE FROM contribution_bookmarks
         WHERE user_id = $1 AND contribution_id = $2 AND organization_id = $3`,
        [userId, id.data, resource.organization_id],
      );
    });

    res.json({ success: true, bookmarked: false, message: "Bookmark removed" });
  } catch (error) {
    next(error);
  }
});

router.get("/library/:id/file", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, "Invalid resource ID");

    const resource = await libraryResource(pool, id.data, req.session.userId!);
    const path = storedPath(resource.stored_filename);

    const handleFileError = (error: Error | null | undefined) => {
      if (!error || res.headersSent) return;

      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        res.status(404).json({ success: false, message: "File not found" });
        return;
      }

      next(error);
    };

    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const inlineTypes = new Set([
      "application/pdf", "text/plain", "video/mp4", "video/webm", "video/quicktime",
    ]);

    if (req.query.download === "1" || !inlineTypes.has(resource.mime_type)) {
      res.download(
        path,
        resource.original_filename,
        {
          headers: {
            "Content-Type": resource.mime_type,
            "Cache-Control": "private, no-store",
          },
        },
        handleFileError,
      );
      return;
    }

    const frontendOrigin = new URL(
      process.env.FRONTEND_URL ?? "http://localhost:3000",
    ).origin;

    res.removeHeader("X-Frame-Options");
    res.setHeader("Content-Security-Policy", `default-src 'none'; frame-ancestors ${frontendOrigin}`);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

    res.sendFile(
      path,
      {
        acceptRanges: true,
        headers: {
          "Content-Type": resource.mime_type,
          "Content-Disposition": "inline",
          "Cache-Control": "private, no-store",
        },
      },
      handleFileError,
    );
  } catch (error) {
    next(error);
  }
});

const contributionSelectCols = `
  c.id, c.organization_id, o.name AS organization_name,
  c.title, c.description, c.kind, c.status, c.category, c.tags,
  c.original_filename, c.file_size, c.created_at, c.file_uploaded_at,
  c.updated_at, c.submitted_at, c.published_at,
  c.reviewer_membership_id, reviewer_user.full_name AS reviewer_name,
  c.archived_at,
  author.full_name AS author_name,
  removal.status AS removal_request_status,
  removal.reason AS removal_request_reason,
  removal.review_feedback AS removal_request_feedback
`;

const contributionJoins = `
  FROM contributions c JOIN organizations o ON o.id = c.organization_id
  JOIN users author ON author.id = c.user_id
  LEFT JOIN memberships rm ON rm.id = c.reviewer_membership_id
    AND rm.organization_id = c.organization_id
  LEFT JOIN users reviewer_user ON reviewer_user.id = rm.user_id
  LEFT JOIN LATERAL (
    SELECT request.status, request.reason, request.review_feedback
    FROM public.contribution_removal_requests request
    WHERE request.contribution_id = c.id
      AND request.organization_id = c.organization_id
    ORDER BY request.requested_at DESC, request.id DESC
    LIMIT 1
  ) removal ON true
`;

router.get("/", async (req, res, next) => {
  try {
    const userId = req.session.userId!;
    const rawOrgId = req.query.organizationId;

    if (typeof rawOrgId === "string") {
      const orgId = idSchema.safeParse(rawOrgId);
      if (!orgId.success) throw new ApiError(400, "Invalid organization ID");

      const access = await membership(pool, orgId.data, userId);

      // Build a parameterized owner filter based on role.
      // $1 = orgId, $2 = userId, $3 = manager membership id (manager only)
      let ownerWhere: string;
      const params: unknown[] = [orgId.data, userId];

      if (access.role === "company_admin") {
        ownerWhere = "1=1";
      } else if (access.role === "manager") {
        params.push(access.id);
        ownerWhere = `(c.user_id = $2 OR EXISTS (
          SELECT 1 FROM memberships emp
          WHERE emp.organization_id = $1
            AND emp.user_id = c.user_id
            AND emp.organization_type = 'company'
            AND emp.role = 'employee'
            AND emp.status = 'active'
            AND emp.manager_membership_id = $3
        ))`;
      } else {
        ownerWhere = "c.user_id = $2";
      }

      const result = await pool.query(
        `SELECT ${contributionSelectCols}, (c.user_id = $2) AS is_own
         ${contributionJoins}
         WHERE c.organization_id = $1 AND o.status = 'active' AND o.type = 'company'
           AND ${ownerWhere}
         ORDER BY c.updated_at DESC, c.id`,
        params,
      );

      res.json({ success: true, contributions: result.rows });
      return;
    }

    // Fallback: own contributions across all companies (backward-compatible)
    const result = await pool.query(
      `SELECT ${contributionSelectCols}, true AS is_own
       ${contributionJoins}
       WHERE c.user_id = $1 AND o.status = 'active' AND o.type = 'company'
         AND EXISTS (
           SELECT 1 FROM memberships m WHERE m.user_id = $1
             AND m.organization_id = c.organization_id AND m.organization_type = 'company'
             AND m.role IN ('company_admin', 'manager', 'employee') AND m.status = 'active'
         )
       ORDER BY c.updated_at DESC, c.id`,
      [userId],
    );

    res.json({ success: true, contributions: result.rows });
  } catch (error) {
    next(error);
  }
});

router.use(async (req, _res, next) => {
  if (req.method !== "POST" && req.method !== "PATCH") {
    next();
    return;
  }

  try {
    await mkdir(uploadDirectory, { recursive: true });
    next();
  } catch (error) {
    next(error);
  }
});

// Manager approvals

const reviewDecisionSchema = z.object({
  action: z.enum(["approved", "changes_requested", "rejected"]),
  feedback: z.string().trim().max(4000).default(""),
  reviewRound: z.number().int().positive(),
}).strict().refine(
  (value) => value.action === "approved" || value.feedback.length > 0,
  {
    message: "Feedback is required when requesting changes or rejecting",
    path: ["feedback"],
  },
);

async function recordReviewEvent(
  client: PoolClient,
  contributionId: string,
  organizationId: string,
  actorUserId: string,
  reviewRound: number,
  action: string,
  feedback = "",
) {
  await client.query(
    `INSERT INTO contribution_review_history (
       contribution_id, organization_id, actor_user_id, review_round, action, feedback
     )
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [contributionId, organizationId, actorUserId, reviewRound, action, feedback],
  );
}

const assignedReviewerSql = `
  (
    c.user_id <> $2
    AND EXISTS (
      SELECT 1
      FROM memberships reviewer_membership
      JOIN users reviewer_user ON reviewer_user.id = reviewer_membership.user_id
      WHERE reviewer_membership.id = c.reviewer_membership_id
        AND reviewer_membership.organization_id = c.organization_id
        AND reviewer_membership.organization_type = 'company'
        AND reviewer_membership.user_id = $2
        AND reviewer_membership.role = 'manager'
        AND reviewer_membership.status = 'active'
        AND reviewer_user.status = 'active'
    )
  )
`;

async function reviewAccess(
  db: Pick<PoolClient, "query">,
  contributionId: string,
  userId: string,
  lock = false,
) {
  const result = await db.query(
    `SELECT c.*, ${assignedReviewerSql} AS is_reviewer
     FROM contributions c
     JOIN organizations o ON o.id = c.organization_id
     WHERE c.id = $1
       AND o.type = 'company'
       AND o.status = 'active'
       AND EXISTS (
         SELECT 1
         FROM memberships viewer_membership
         JOIN users viewer_user ON viewer_user.id = viewer_membership.user_id
         WHERE viewer_membership.user_id = $2
           AND viewer_membership.organization_id = c.organization_id
           AND viewer_membership.organization_type = 'company'
           AND viewer_membership.role IN ('company_admin', 'manager', 'employee')
           AND viewer_membership.status = 'active'
           AND viewer_user.status = 'active'
       )
       AND (c.user_id = $2 OR ${assignedReviewerSql})
     ${lock ? "FOR UPDATE OF c" : ""}`,
    [contributionId, userId],
  );

  if (!result.rows[0]) throw new ApiError(404, "Contribution not found");
  return result.rows[0];
}

const removalReasonSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
}).strict();

const removalDecisionSchema = z.object({
  action: z.enum(["approved", "rejected"]),
  feedback: z.string().trim().max(2000).default(""),
}).strict().refine(
  (value) => value.action === "approved" || value.feedback.length > 0,
  { message: "Explain why the removal request is rejected", path: ["feedback"] },
);

async function contributionForRemoval(
  db: Pick<PoolClient, "query">,
  contributionId: string,
  organizationId: string,
  lock = false,
) {
  const result = await db.query<{
    id: string;
    organization_id: string;
    user_id: string;
    title: string;
    status: string;
    archived_at: Date | null;
    author_name: string;
    author_email: string;
  }>(
    `SELECT c.id, c.organization_id, c.user_id, c.title, c.status, c.archived_at,
            author.full_name AS author_name, author.email AS author_email
     FROM contributions c
     JOIN users author ON author.id = c.user_id
     WHERE c.id = $1 AND c.organization_id = $2
     ${lock ? "FOR UPDATE OF c" : ""}`,
    [contributionId, organizationId],
  );
  if (!result.rows[0]) throw new ApiError(404, "Contribution not found");
  return result.rows[0];
}

async function canManagerManageContributor(
  db: Pick<PoolClient, "query">,
  organizationId: string,
  managerMembershipId: string,
  authorUserId: string,
) {
  const result = await db.query(
    `SELECT 1
     FROM memberships employee
     JOIN users employee_user ON employee_user.id = employee.user_id
     WHERE employee.organization_id = $1
       AND employee.user_id = $2
       AND employee.organization_type = 'company'
       AND employee.role = 'employee'
       AND employee.status = 'active'
       AND employee_user.status = 'active'
       AND employee.manager_membership_id = $3
     LIMIT 1`,
    [organizationId, authorUserId, managerMembershipId],
  );
  return Boolean(result.rowCount);
}

async function notifyUser(
  client: PoolClient,
  organizationId: string,
  recipientUserId: string,
  kind: string,
  contributionId: string,
  occurrence: number,
  title: string,
  message: string,
) {
  await client.query(
    `INSERT INTO public.notifications (
       organization_id, recipient_user_id, kind, subject_id,
       occurrence, title, message
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
    [organizationId, recipientUserId, kind, contributionId, occurrence, title, message],
  );
}

async function queueRemovalEmail(
  client: PoolClient,
  recipientEmail: string,
  title: string,
  removedBy: string,
  reason: string,
) {
  await client.query(
    `INSERT INTO public.email_outbox (recipient_email, subject, text_body)
     VALUES ($1, $2, $3)`,
    [
      recipientEmail,
      `Company content removed: ${title}`,
      `Your company contribution "${title}" was removed by ${removedBy}.\n\nReason: ${reason}\n\nThe content is no longer available in your company Knowledge Library or assigned learning.`,
    ],
  );
}

router.get("/removal-requests", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT request.id, request.organization_id, request.contribution_id,
              request.requester_user_id, request.reason, request.requested_at,
              contribution.title, contribution.kind,
              author.full_name AS author_name, organization.name AS organization_name
       FROM public.contribution_removal_requests request
       JOIN public.contributions contribution
         ON contribution.id = request.contribution_id
        AND contribution.organization_id = request.organization_id
       JOIN public.users author ON author.id = request.requester_user_id
       JOIN public.organizations organization
         ON organization.id = request.organization_id
       WHERE request.status = 'pending'
         AND contribution.archived_at IS NULL
         AND organization.type = 'company'
         AND organization.status = 'active'
         AND EXISTS (
           SELECT 1
           FROM memberships viewer
           JOIN users viewer_user ON viewer_user.id = viewer.user_id
           WHERE viewer.user_id = $1
             AND viewer.organization_id = request.organization_id
             AND viewer.organization_type = 'company'
             AND viewer.status = 'active'
             AND viewer_user.status = 'active'
             AND (
               viewer.role = 'company_admin'
               OR (
                 viewer.role = 'manager'
                 AND EXISTS (
                   SELECT 1 FROM memberships employee
                   WHERE employee.organization_id = request.organization_id
                     AND employee.user_id = request.requester_user_id
                     AND employee.organization_type = 'company'
                     AND employee.role = 'employee'
                     AND employee.status = 'active'
                     AND employee.manager_membership_id = viewer.id
                 )
               )
             )
         )
       ORDER BY request.requested_at, request.id`,
      [req.session.userId],
    );

    res.json({ success: true, requests: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post("/removal-requests/:requestId/decision", async (req, res, next) => {
  try {
    const requestId = idSchema.safeParse(req.params.requestId);
    const parsed = removalDecisionSchema.safeParse(req.body);
    if (!requestId.success || !parsed.success) {
      throw new ApiError(400, parsed.success
        ? "Invalid removal request ID"
        : parsed.error.issues[0]?.message ?? "Invalid removal decision");
    }

    const userId = req.session.userId!;
    const located = await pool.query<{ organization_id: string }>(
      `SELECT organization_id
       FROM public.contribution_removal_requests
       WHERE id = $1`,
      [requestId.data],
    );
    if (!located.rows[0]) throw new ApiError(404, "Removal request not found");

    const result = await transaction(located.rows[0].organization_id, async (client) => {
      const currentResult = await client.query<{
        id: string;
        organization_id: string;
        contribution_id: string;
        requester_user_id: string;
        reason: string;
        status: string;
        title: string;
        author_email: string;
        author_name: string;
      }>(
        `SELECT request.id, request.organization_id, request.contribution_id,
                request.requester_user_id, request.reason, request.status,
                contribution.title, author.email AS author_email,
                author.full_name AS author_name
         FROM public.contribution_removal_requests request
         JOIN public.contributions contribution
           ON contribution.id = request.contribution_id
          AND contribution.organization_id = request.organization_id
         JOIN public.users author ON author.id = request.requester_user_id
         WHERE request.id = $1 AND request.organization_id = $2
         FOR UPDATE OF request, contribution`,
        [requestId.data, located.rows[0].organization_id],
      );
      const current = currentResult.rows[0];
      if (!current) throw new ApiError(404, "Removal request not found");
      if (current.status !== "pending") {
        throw new ApiError(409, "This removal request has already been reviewed");
      }

      const viewer = await membership(client, current.organization_id, userId);
      if (viewer.role !== "company_admin") {
        if (
          viewer.role !== "manager"
          || !(await canManagerManageContributor(
            client,
            current.organization_id,
            viewer.id,
            current.requester_user_id,
          ))
        ) {
          throw new ApiError(403, "Only the Employee’s active Manager or a Company Admin can review this request");
        }
      }

      const contribution = await contributionForRemoval(
        client,
        current.contribution_id,
        current.organization_id,
        true,
      );
      if (contribution.archived_at || contribution.status !== "published") {
        throw new ApiError(409, "This content is no longer available for removal review");
      }

      await client.query(
        `UPDATE public.contribution_removal_requests
         SET status = $1, reviewed_by_user_id = $2, review_feedback = $3,
             reviewed_at = now()
         WHERE id = $4 AND status = 'pending'`,
        [
          parsed.data.action,
          userId,
          parsed.data.feedback,
          requestId.data,
        ],
      );

      const occurrenceResult = await client.query<{ occurrence: number }>(
        `SELECT count(*)::int AS occurrence
         FROM public.contribution_removal_requests
         WHERE contribution_id = $1`,
        [current.contribution_id],
      );
      const occurrence = occurrenceResult.rows[0]!.occurrence;

      if (parsed.data.action === "approved") {
        await client.query(
          `UPDATE public.contributions
           SET archived_at = now(), updated_at = now()
           WHERE id = $1 AND organization_id = $2 AND archived_at IS NULL`,
          [current.contribution_id, current.organization_id],
        );
        await client.query(
          `INSERT INTO public.contribution_removal_events (
             organization_id, contribution_id, actor_user_id, request_id, action, reason
           )
           VALUES ($1, $2, $3, $4, 'removed', $5)`,
          [
            current.organization_id,
            current.contribution_id,
            userId,
            requestId.data,
            current.reason,
          ],
        );
        await notifyUser(
          client,
          current.organization_id,
          current.requester_user_id,
          "removal_request",
          current.contribution_id,
          occurrence,
          "Content removal approved",
          `“${current.title}” was removed from the company library. Reason: ${current.reason}`,
        );
        await queueRemovalEmail(
          client,
          current.author_email,
          current.title,
          viewer.role === "company_admin" ? "a Company Admin" : "your Manager",
          current.reason,
        );
        return { message: "Content removed. The contributor was notified in-app and an email is queued." };
      }

      await client.query(
        `INSERT INTO public.contribution_removal_events (
           organization_id, contribution_id, actor_user_id, request_id, action, reason
         )
         VALUES ($1, $2, $3, $4, 'request_rejected', $5)`,
        [
          current.organization_id,
          current.contribution_id,
          userId,
          requestId.data,
          parsed.data.feedback,
        ],
      );
      await notifyUser(
        client,
        current.organization_id,
        current.requester_user_id,
        "removal_request",
        current.contribution_id,
        occurrence,
        "Content removal request declined",
        `The request to remove “${current.title}” was declined. ${parsed.data.feedback}`,
      );
      return { message: "Removal request declined and the contributor was notified." };
    });

    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/removal-requests", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    const parsed = removalReasonSchema.safeParse(req.body);
    if (!id.success || !parsed.success) {
      throw new ApiError(400, parsed.success
        ? "Invalid contribution ID"
        : parsed.error.issues[0]?.message ?? "Invalid removal reason");
    }

    const userId = req.session.userId!;
    const organizationId = await ownedCompany(id.data, userId);
    const result = await transaction(organizationId, async (client) => {
      const viewer = await membership(client, organizationId, userId);
      if (viewer.role !== "employee") {
        throw new ApiError(403, "Only Employees can request removal of their published content");
      }

      const contribution = await contributionForRemoval(client, id.data, organizationId, true);
      if (contribution.user_id !== userId) throw new ApiError(404, "Contribution not found");
      if (contribution.status !== "published" || contribution.archived_at) {
        throw new ApiError(409, "Only active published content can be submitted for removal");
      }

      const authorMembership = await client.query<{ manager_membership_id: string | null }>(
        `SELECT manager_membership_id
         FROM memberships
         WHERE organization_id = $1 AND user_id = $2
           AND organization_type = 'company' AND role = 'employee'
           AND status = 'active'
         LIMIT 1`,
        [organizationId, userId],
      );
      const reviewerId = authorMembership.rows[0]?.manager_membership_id;
      if (!reviewerId) throw new ApiError(409, "Ask your Company Admin to assign a Manager before requesting removal");

      const reviewerAccess = await reviewer(client, organizationId, userId, reviewerId);
      if (!reviewerAccess) throw new ApiError(409, "Your assigned Manager is not active");

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO public.contribution_removal_requests (
           organization_id, contribution_id, requester_user_id, reason
         )
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [organizationId, id.data, userId, parsed.data.reason],
      );
      await client.query(
        `INSERT INTO public.contribution_removal_events (
           organization_id, contribution_id, actor_user_id, request_id, action, reason
         )
         VALUES ($1, $2, $3, $4, 'requested', $5)`,
        [organizationId, id.data, userId, inserted.rows[0]!.id, parsed.data.reason],
      );

      const occurrenceResult = await client.query<{ occurrence: number }>(
        `SELECT count(*)::int AS occurrence
         FROM public.contribution_removal_requests
         WHERE contribution_id = $1`,
        [id.data],
      );
      await notifyUser(
        client,
        organizationId,
        reviewerAccess.user_id,
        "removal_request",
        id.data,
        occurrenceResult.rows[0]!.occurrence,
        "Content removal requested",
        `${contribution.author_name} requested removal of “${contribution.title}”.`,
      );

      return { message: "Removal request sent to your Manager for review." };
    });

    res.status(201).json({ success: true, ...result });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      next(new ApiError(409, "A removal request is already awaiting review."));
      return;
    }
    next(error);
  }
});

router.post("/:id/remove", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    const parsed = removalReasonSchema.safeParse(req.body);
    if (!id.success || !parsed.success) {
      throw new ApiError(400, parsed.success
        ? "Invalid contribution ID"
        : parsed.error.issues[0]?.message ?? "A removal reason is required");
    }

    const located = await pool.query<{ organization_id: string }>(
      `SELECT organization_id FROM public.contributions WHERE id = $1`,
      [id.data],
    );
    if (!located.rows[0]) throw new ApiError(404, "Contribution not found");
    const organizationId = located.rows[0].organization_id;

    const result = await transaction(organizationId, async (client) => {
      const viewer = await membership(client, organizationId, req.session.userId!);
      if (!["company_admin", "manager"].includes(viewer.role)) {
        throw new ApiError(403, "Manager or Company Admin access is required");
      }

      const contribution = await contributionForRemoval(client, id.data, organizationId, true);
      if (contribution.status !== "published" || contribution.archived_at) {
        throw new ApiError(409, "Only active published content can be removed");
      }
      if (
        viewer.role === "manager"
        && !(await canManagerManageContributor(
          client,
          organizationId,
          viewer.id,
          contribution.user_id,
        ))
      ) {
        throw new ApiError(403, "Managers can remove content only from their direct reports");
      }

      const pendingRequest = await client.query<{ id: string; requested_at: Date }>(
        `UPDATE public.contribution_removal_requests
         SET status = 'approved', reviewed_by_user_id = $1,
             review_feedback = $2, reviewed_at = now()
         WHERE contribution_id = $3 AND organization_id = $4 AND status = 'pending'
         RETURNING id, requested_at`,
        [req.session.userId, `Removed directly by ${viewer.role}`, id.data, organizationId],
      );

      await client.query(
        `UPDATE public.contributions
         SET archived_at = now(), updated_at = now()
         WHERE id = $1 AND organization_id = $2 AND archived_at IS NULL`,
        [id.data, organizationId],
      );
      await client.query(
        `INSERT INTO public.contribution_removal_events (
           organization_id, contribution_id, actor_user_id, request_id, action, reason
         )
         VALUES ($1, $2, $3, $4, 'removed', $5)`,
        [organizationId, id.data, req.session.userId, pendingRequest.rows[0]?.id ?? null, parsed.data.reason],
      );

      const occurrenceResult = await client.query<{ occurrence: number }>(
        `SELECT count(*)::int + 1 AS occurrence
         FROM public.contribution_removal_events
         WHERE contribution_id = $1 AND action = 'removed'`,
        [id.data],
      );
      await notifyUser(
        client,
        organizationId,
        contribution.user_id,
        "removal_request",
        id.data,
        occurrenceResult.rows[0]!.occurrence,
        "Company content removed",
        `“${contribution.title}” was removed from the company library by ${viewer.role === "company_admin" ? "a Company Admin" : "your Manager"}. Reason: ${parsed.data.reason}`,
      );
      await queueRemovalEmail(
        client,
        contribution.author_email,
        contribution.title,
        viewer.role === "company_admin" ? "a Company Admin" : "your Manager",
        parsed.data.reason,
      );

      return { message: "Content removed. The contributor was notified in-app and an email is queued." };
    });

    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
});

router.get("/approvals", async (req, res, next) => {
  try {
    const scope = z.enum(["pending", "all"]).safeParse(req.query.scope ?? "pending");
    if (!scope.success) throw new ApiError(400, "Invalid approval filter");

    const result = await pool.query(
      `SELECT
         c.id, c.organization_id, o.name AS organization_name,
         c.title, c.description, c.category, c.tags, c.kind, c.status,
         c.original_filename, c.mime_type, c.file_size, c.submitted_at,
         c.updated_at, c.published_at, c.review_round,
         author.full_name AS author_name, author.email AS author_email
       FROM contributions c
       JOIN organizations o ON o.id = c.organization_id
       JOIN users author ON author.id = c.user_id
       JOIN memberships reviewer_membership
         ON reviewer_membership.id = c.reviewer_membership_id
        AND reviewer_membership.organization_id = c.organization_id
       JOIN users reviewer_user ON reviewer_user.id = reviewer_membership.user_id
       WHERE reviewer_membership.user_id = $1
         AND reviewer_membership.organization_type = 'company'
         AND reviewer_membership.role = 'manager'
         AND reviewer_membership.status = 'active'
         AND reviewer_user.status = 'active'
         AND c.user_id <> $1
         AND o.type = 'company'
         AND o.status = 'active'
         AND (
           ($2 = 'pending' AND c.status IN ('submitted', 'in_review'))
           OR ($2 = 'all' AND c.status IN (
             'submitted', 'in_review', 'changes_requested', 'rejected', 'published'
           ))
         )
         AND c.archived_at IS NULL
       ORDER BY c.submitted_at DESC NULLS LAST, c.id`,
      [req.session.userId, scope.data],
    );

    res.json({ success: true, submissions: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get("/:id/review-history", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, "Invalid contribution ID");

    const contribution = await reviewAccess(pool, id.data, req.session.userId!);

    const result = await pool.query(
      `SELECT history.id, history.action, history.feedback, history.review_round,
         history.created_at, actor.full_name AS actor_name
       FROM contribution_review_history history
       JOIN users actor ON actor.id = history.actor_user_id
       WHERE history.contribution_id = $1 AND history.organization_id = $2
       ORDER BY history.created_at, history.id`,
      [id.data, contribution.organization_id],
    );

    res.json({
      success: true,
      status: contribution.status,
      reviewRound: contribution.review_round,
      history: result.rows,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:id/preview", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, "Invalid contribution ID");

    const contribution = await reviewAccess(pool, id.data, req.session.userId!);

    if (contribution.archived_at) throw new ApiError(404, "Content is no longer available");

    if (
      contribution.user_id !== req.session.userId &&
      !["submitted", "in_review", "published", "rejected"].includes(contribution.status)
    ) {
      throw new ApiError(409, "This contribution is being edited by its author");
    }

    if (!contribution.stored_filename) throw new ApiError(404, "File not found");

    const path = storedPath(contribution.stored_filename);
    const handleFileError = (error: Error | null | undefined) => {
      if (!error || res.headersSent) return;

      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        res.status(404).json({ success: false, message: "File not found" });
        return;
      }

      next(error);
    };

    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.query.download === "1") {
      res.download(
        path,
        contribution.original_filename,
        {
          headers: {
            "Content-Type": contribution.mime_type,
            "Cache-Control": "private, no-store",
          },
        },
        handleFileError,
      );
      return;
    }

    const inlineTypes = new Set([
      "application/pdf", "text/plain", "video/mp4", "video/webm", "video/quicktime",
    ]);

    if (!inlineTypes.has(contribution.mime_type)) {
      throw new ApiError(415, "Preview is unavailable for this format. Download the file instead.");
    }

    const frontendOrigin = new URL(
      process.env.FRONTEND_URL ?? "http://localhost:3000",
    ).origin;

    res.removeHeader("X-Frame-Options");
    res.setHeader("Content-Security-Policy", `default-src 'none'; frame-ancestors ${frontendOrigin}`);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

    res.sendFile(
      path,
      {
        headers: {
          "Content-Type": contribution.mime_type,
          "Content-Disposition": "inline",
          "Cache-Control": "private, no-store",
        },
      },
      handleFileError,
    );
  } catch (error) {
    next(error);
  }
});

router.post("/:id/review", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    const parsed = reviewDecisionSchema.safeParse(req.body);

    if (!id.success || !parsed.success) {
      throw new ApiError(
        400,
        !parsed.success
          ? parsed.error.issues[0]?.message ?? "Invalid review"
          : "Invalid contribution ID",
      );
    }

    const userId = req.session.userId!;
    const initial = await reviewAccess(pool, id.data, userId);

    if (!initial.is_reviewer) {
      throw new ApiError(403, "Only the assigned active Manager can review this submission");
    }

    const input = parsed.data;

    await transaction(initial.organization_id, async (client) => {
      const current = await reviewAccess(client, id.data, userId, true);

      if (!current.is_reviewer) {
        throw new ApiError(403, "Manager review access is required");
      }

      if (!["submitted", "in_review"].includes(current.status)) {
        throw new ApiError(409, "This submission has already been reviewed. Refresh the queue.");
      }

      if (current.review_round !== input.reviewRound) {
        throw new ApiError(409, "A newer submission exists. Refresh before reviewing.");
      }

      if (!current.stored_filename) {
        throw new ApiError(409, "The submission has no file");
      }

      await membership(client, current.organization_id, current.user_id);

      const nextStatus = input.action === "approved" ? "published" : input.action;

      await client.query(
        `UPDATE contributions
         SET status = $1,
             updated_at = now(),
             published_at = CASE WHEN $1 = 'published' THEN now() ELSE NULL END
         WHERE id = $2 AND organization_id = $3`,
        [nextStatus, id.data, current.organization_id],
      );

      await recordReviewEvent(
        client,
        id.data,
        current.organization_id,
        userId,
        current.review_round,
        input.action,
        input.feedback,
      );

      const decisionLabels = {
        approved: "approved",
        rejected: "rejected",
        changes_requested: "returned for changes",
      } as const;

      const decision = decisionLabels[input.action];

      await client.query(
        `INSERT INTO public.notifications (
           organization_id, recipient_user_id, kind, subject_id,
           occurrence, title, message
         )
         VALUES ($1, $2, 'submission_decision', $3, $4, $5, $6)
         ON CONFLICT ON CONSTRAINT notifications_event_unique DO NOTHING`,
        [
          current.organization_id,
          current.user_id,
          id.data,
          current.review_round,
          `Submission ${decision}`,
          `Your submission “${current.title}” was ${decision}.`,
        ],
      );
    });

    res.json({
      success: true,
      message:
        input.action === "approved"
          ? "Approved and published to the company library"
          : input.action === "changes_requested"
            ? "Changes requested. The Employee can edit and resubmit."
            : "Contribution rejected",
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      next(new ApiError(
        409,
        "This submission round already has a decision. Refresh the queue.",
      ));
      return;
    }

    next(error);
  }
});

router.post("/", (req, res, next) => {
  withUpload(req, res, next, async () => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid contribution details");
    }

    const input = parsed.data;
    const userId = req.session.userId!;

    checkFile(req, input.kind, input.status);

    const result = await transaction(input.organizationId, async (client) => {
      const reviewerId = await workflow(client, input.organizationId, userId, input.status);

      const saved = await client.query(
        `INSERT INTO contributions (
           organization_id, user_id, title, description, kind, status, category, tags,
           original_filename, stored_filename, mime_type, file_size, reviewer_membership_id,
           submitted_at, published_at, file_uploaded_at
         )
         VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
           CASE WHEN $6 = 'submitted' THEN now() END,
           CASE WHEN $6 = 'published' THEN now() END,
           CASE WHEN $10::text IS NOT NULL THEN now() END
         )
         RETURNING id, review_round`,
        [
          input.organizationId,
          userId,
          input.title,
          input.description,
          input.kind,
          input.status,
          input.category,
          input.tags,
          req.file?.originalname ?? null,
          req.file?.filename ?? null,
          req.file?.mimetype ?? null,
          req.file?.size ?? null,
          reviewerId,
        ],
      );

      if (input.status === "submitted") {
        await recordReviewEvent(
          client,
          saved.rows[0].id,
          input.organizationId,
          userId,
          saved.rows[0].review_round,
          "submitted",
        );
      }

      return saved;
    });

    res.status(201).json({
      success: true,
      id: result.rows[0].id,
      message: saveMessage(input.status),
    });
  });
});

function saveMessage(status: string) {
  return status === "draft"
    ? "Draft saved"
    : status === "published"
      ? "Published to your company's library"
      : "Submitted to your assigned Manager for approval";
}
router.post("/:id/revisions", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      throw new ApiError(400, "Invalid contribution ID");
    }

    const userId = req.session.userId!;
    const organizationId = await ownedCompany(id.data, userId);

    const revision = await transaction(organizationId, async (client) => {
      await membership(client, organizationId, userId);

      const source = await client.query<{ version_number: number }>(
        `SELECT v.version_number
         FROM public.contributions c
         JOIN public.contribution_versions v
           ON v.organization_id = c.organization_id
          AND v.contribution_id = c.id
          AND v.version_number = c.published_version_number
         WHERE c.id = $1
           AND c.organization_id = $2
           AND c.user_id = $3
           AND c.status = 'published'
           AND c.archived_at IS NULL`,
        [id.data, organizationId, userId],
      );

      const version = source.rows[0];
      if (!version) {
        throw new ApiError(409, "You can revise a published resource that is not archived");
      }

      const result = await client.query(
        `INSERT INTO public.contribution_revisions (
           organization_id, contribution_id, base_version_number,
           created_by_user_id, title, description, category, tags, kind,
           original_filename, stored_filename, mime_type, file_size
         )
         SELECT
           v.organization_id, v.contribution_id, v.version_number,
           $4, v.title, v.description, v.category, v.tags, v.kind,
           v.original_filename, v.stored_filename, v.mime_type, v.file_size
         FROM public.contribution_versions v
         WHERE v.contribution_id = $1
           AND v.organization_id = $2
           AND v.version_number = $3
         ON CONFLICT (organization_id, contribution_id)
           WHERE status IN ('draft', 'submitted', 'changes_requested')
         DO NOTHING
         RETURNING id, contribution_id, base_version_number, status,
          title, description, category, tags, created_at`,
        [id.data, organizationId, version.version_number, userId],
      );

            const draft = result.rows[0];
      if (draft) {
        return { revision: draft, created: true };
      }

      const existing = await client.query(
        `SELECT id, contribution_id, base_version_number, status,
                title, description, category, tags, created_at
         FROM public.contribution_revisions
         WHERE contribution_id = $1
           AND organization_id = $2
           AND created_by_user_id = $3
           AND status IN ('draft', 'changes_requested')`,
        [id.data, organizationId, userId],
      );

      const editable = existing.rows[0];
      if (!editable) {
        throw new ApiError(409, "A revision is already awaiting review");
      }

      return { revision: editable, created: false };
    });

    res.status(revision.created ? 201 : 200).json({
      success: true,
      message: revision.created ? "Revision draft created" : "Revision draft opened",
      revision: revision.revision,
    });
  } catch (error) {
    next(error);
  }
});
const revisionEditSchema = metadataSchema.omit({
  kind: true,
  status: true,
});

router.patch("/:id/revisions/:revisionId", (req, res, next) => {
  withUpload(req, res, next, async () => {
    const id = idSchema.safeParse(req.params.id);
    const revisionId = idSchema.safeParse(req.params.revisionId);
    const input = revisionEditSchema.safeParse(req.body);

    if (!id.success || !revisionId.success) {
      throw new ApiError(400, "Invalid contribution or revision ID");
    }

    if (!input.success) {
      throw new ApiError(
        400,
        input.error.issues[0]?.message ?? "Invalid revision details",
      );
    }

    const userId = req.session.userId!;
    const organizationId = await ownedCompany(id.data, userId);

    const { revision, obsoleteFile } = await transaction(
      organizationId,
      async (client) => {
        await membership(client, organizationId, userId);

        const result = await client.query<{
          status: string;
          kind: "document" | "video";
          stored_filename: string;
          archived_at: Date | null;
        }>(
          `SELECT r.status, r.kind, r.stored_filename, c.archived_at
           FROM public.contribution_revisions r
           JOIN public.contributions c
             ON c.id = r.contribution_id
            AND c.organization_id = r.organization_id
           WHERE r.id = $1
             AND r.contribution_id = $2
             AND r.organization_id = $3
             AND r.created_by_user_id = $4
             AND c.user_id = $4
             AND c.status = 'published'
           FOR UPDATE OF r`,
          [revisionId.data, id.data, organizationId, userId],
        );

        const current = result.rows[0];

        if (!current) {
          throw new ApiError(404, "Revision not found");
        }

        if (current.archived_at) {
          throw new ApiError(409, "Archived resources cannot be revised");
        }

        if (!["draft", "changes_requested"].includes(current.status)) {
          throw new ApiError(409, "This revision is no longer editable");
        }

        checkFile(req, current.kind, current.status, current);

        const updated = await client.query(
          `UPDATE public.contribution_revisions
           SET title = $1,
               description = $2,
               category = $3,
               tags = $4,
               original_filename = COALESCE($5, original_filename),
               stored_filename = COALESCE($6, stored_filename),
               mime_type = COALESCE($7, mime_type),
               file_size = COALESCE($8, file_size),
               updated_at = now()
           WHERE id = $9
             AND contribution_id = $10
             AND organization_id = $11
           RETURNING id, contribution_id, base_version_number, status,
                     title, description, category, tags, kind,
                     original_filename, updated_at`,
          [
            input.data.title,
            input.data.description,
            input.data.category,
            input.data.tags,
            req.file?.originalname ?? null,
            req.file?.filename ?? null,
            req.file?.mimetype ?? null,
            req.file?.size ?? null,
            revisionId.data,
            id.data,
            organizationId,
          ],
        );

        let obsoleteFile: string | null = null;

        if (req.file) {
          // A fresh draft shares the published file. Keep any file still in use.
          const references = await client.query(
            `SELECT 1 FROM public.contribution_versions WHERE stored_filename = $1
             UNION ALL
             SELECT 1 FROM public.contribution_revisions WHERE stored_filename = $1
             UNION ALL
             SELECT 1 FROM public.contributions WHERE stored_filename = $1
             LIMIT 1`,
            [current.stored_filename],
          );

          if (!references.rowCount) {
            obsoleteFile = current.stored_filename;
          }
        }

        return { revision: updated.rows[0], obsoleteFile };
      },
    );

    await removeFile(obsoleteFile);

    res.json({ success: true, message: "Revision saved", revision });
  });
});
router.patch("/:id", (req, res, next) => {
  withUpload(req, res, next, async () => {
    const id = idSchema.safeParse(req.params.id);
    const parsed = metadataSchema.safeParse(req.body);

    if (!id.success || !parsed.success) {
      throw new ApiError(400, "Invalid contribution details");
    }

    const userId = req.session.userId!;
    const organizationId = await ownedCompany(id.data, userId);
    const input = parsed.data;

    const oldFilename = await transaction(organizationId, async (client) => {
      const result = await client.query(
        `SELECT status, kind, stored_filename, reviewer_membership_id, submitted_at, review_round
         FROM contributions
         WHERE id = $1 AND user_id = $2 AND organization_id = $3
         FOR UPDATE`,
        [id.data, userId, organizationId],
      );

      const current = result.rows[0];

      if (!current) throw new ApiError(404, "Contribution not found");

      if (!["draft", "changes_requested"].includes(current.status)) {
        throw new ApiError(409, "Only drafts or contributions returned for changes can be edited");
      }

      checkFile(req, input.kind, input.status, current);

      const assignedReviewerId = await workflow(client, organizationId, userId, input.status);

      const nextStatus =
        current.status === "changes_requested" && input.status === "draft"
          ? "changes_requested"
          : input.status;

      const reviewerId = nextStatus === "changes_requested"
        ? current.reviewer_membership_id
        : assignedReviewerId;

      const nextRound = input.status === "submitted" && current.submitted_at
        ? current.review_round + 1
        : current.review_round;

      await client.query(
        `UPDATE contributions
         SET title = $1,
             description = $2,
             kind = $3,
             status = $4,
             category = $5,
             tags = $6,
             original_filename = COALESCE($7, original_filename),
             stored_filename = COALESCE($8, stored_filename),
             mime_type = COALESCE($9, mime_type),
             file_size = COALESCE($10, file_size),
             reviewer_membership_id = $11,
             updated_at = now(),
             submitted_at = CASE WHEN $4 = 'submitted' THEN now() ELSE submitted_at END,
             published_at = CASE WHEN $4 = 'published' THEN now() ELSE published_at END,
             file_uploaded_at = CASE
               WHEN $8::text IS NOT NULL THEN COALESCE(file_uploaded_at, now())
               ELSE file_uploaded_at
             END,
             review_round = $15
         WHERE id = $12 AND user_id = $13 AND organization_id = $14`,
        [
          input.title,
          input.description,
          input.kind,
          nextStatus,
          input.category,
          input.tags,
          req.file?.originalname ?? null,
          req.file?.filename ?? null,
          req.file?.mimetype ?? null,
          req.file?.size ?? null,
          reviewerId,
          id.data,
          userId,
          organizationId,
          nextRound,
        ],
      );

      if (input.status === "submitted") {
        await recordReviewEvent(
          client,
          id.data,
          organizationId,
          userId,
          nextRound,
          current.submitted_at ? "resubmitted" : "submitted",
        );
      }

      return req.file ? current.stored_filename as string | null : null;
    });

    await removeFile(oldFilename);

    res.json({
      success: true,
      message: input.status === "draft" ? "Changes saved" : saveMessage(input.status),
    });
  });
});

router.delete("/:id", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, "Invalid contribution ID");

    const organizationId = await ownedCompany(id.data, req.session.userId!);

    const outcome = await transaction(organizationId, async (client) => {
      await membership(client, organizationId, req.session.userId!);
      const current = await client.query<{
        status: string;
        stored_filename: string | null;
        archived_at: Date | null;
      }>(
        `SELECT status, stored_filename, archived_at
         FROM contributions
         WHERE id = $1 AND user_id = $2 AND organization_id = $3
         FOR UPDATE`,
        [id.data, req.session.userId, organizationId],
      );
      const contribution = current.rows[0];
      if (!contribution) throw new ApiError(404, "Contribution not found");

      if (contribution.status === "draft") {
        const deleted = await client.query(
          `DELETE FROM contributions
           WHERE id = $1 AND user_id = $2 AND organization_id = $3
             AND status = 'draft'
             AND NOT EXISTS (
               SELECT 1 FROM contribution_review_history history
               WHERE history.contribution_id = contributions.id
                 AND history.organization_id = contributions.organization_id
             )
           RETURNING stored_filename`,
          [id.data, req.session.userId, organizationId],
        );
        if (!deleted.rowCount) throw new ApiError(409, "This draft has review history and cannot be permanently deleted");
        return { kind: "draft" as const, filename: deleted.rows[0].stored_filename as string | null };
      }

      if (["submitted", "in_review"].includes(contribution.status) && !contribution.archived_at) {
        await client.query(
          `UPDATE contributions
           SET status = 'withdrawn', archived_at = now(), updated_at = now()
           WHERE id = $1 AND user_id = $2 AND organization_id = $3`,
          [id.data, req.session.userId, organizationId],
        );
        await client.query(
          `INSERT INTO public.contribution_removal_events (
             organization_id, contribution_id, actor_user_id, action, reason
           )
           VALUES ($1, $2, $3, 'withdrawn', 'Withdrawn by contributor before approval')`,
          [organizationId, id.data, req.session.userId],
        );
        return { kind: "withdrawn" as const, filename: null };
      }

      throw new ApiError(409, "Only drafts or submissions awaiting approval can be deleted here. Request removal for published content.");
    });

    if (outcome.kind === "draft") {
      await removeFile(outcome.filename);
    }
    res.json({
      success: true,
      message: outcome.kind === "draft"
        ? "Draft deleted"
        : "Submission withdrawn. It is no longer available to reviewers.",
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:id/file", async (req, res, next) => {
  try {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, "Invalid contribution ID");

    const result = await pool.query(
      `SELECT c.stored_filename, c.original_filename, c.mime_type
       FROM contributions c JOIN organizations o ON o.id = c.organization_id
       WHERE c.id = $1 AND c.stored_filename IS NOT NULL
         AND c.archived_at IS NULL
         AND o.status = 'active' AND o.type = 'company'
         AND (c.user_id = $2 OR c.status = 'published')
         AND EXISTS (
           SELECT 1 FROM memberships m WHERE m.user_id = $2
             AND m.organization_id = c.organization_id AND m.organization_type = 'company'
             AND m.role IN ('company_admin', 'manager', 'employee') AND m.status = 'active'
         )`,
      [id.data, req.session.userId],
    );

    if (!result.rows[0]) throw new ApiError(404, "File not found");

    const file = result.rows[0];
    res.setHeader("X-Content-Type-Options", "nosniff");

    res.download(
      storedPath(file.stored_filename),
      file.original_filename,
      { headers: { "Content-Type": file.mime_type, "Cache-Control": "private, no-store" } },
      (error) => {
        if (!error || res.headersSent) return;

        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          res.status(404).json({ success: false, message: "File not found" });
          return;
        }

        next(error);
      },
    );
  } catch (error) {
    next(error);
  }
});

router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }

  next(error);
});

export default router;