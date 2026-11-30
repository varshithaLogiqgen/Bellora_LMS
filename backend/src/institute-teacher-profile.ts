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

async function getTeacherMembership(userId: string, organizationId: string) {
  const result = await pool.query<{ id: string }>(
    `SELECT m.id
     FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.status = 'active'
     JOIN organizations o ON o.id = m.organization_id AND o.type = 'institute' AND o.status = 'active'
     WHERE m.user_id = $1 AND m.organization_id = $2
       AND m.organization_type = 'institute' AND m.role = 'teacher' AND m.status = 'active'`,
    [userId, organizationId],
  );
  if (!result.rows[0]) throw new ApiError(403, "Active Institute Teacher access is required");
  return result.rows[0].id;
}

const certificationSchema = z.object({
  name: z.string().max(200),
  issuer: z.string().max(200),
  year: z.string().max(10),
});

const profileSchema = z.object({
  bio: z.string().max(2000).default(""),
  teaching_summary: z.string().max(1000).default(""),
  years_experience: z.number().int().min(0).max(80).nullable().default(null),
  qualification: z.string().max(200).default(""),
  specializations: z.array(z.string().max(100)).max(30).default([]),
  certifications: z.array(certificationSchema).max(20).default([]),
  linkedin_url: z.string().max(500).default(""),
  website_url: z.string().max(500).default(""),
});

const emptyProfile = {
  bio: "",
  teaching_summary: "",
  years_experience: null,
  qualification: "",
  specializations: [],
  certifications: [],
  linkedin_url: "",
  website_url: "",
  updated_at: null,
};

router.get("/:organizationId", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const membershipId = await getTeacherMembership(req.session.userId!, organizationId);

    let profile = emptyProfile;
    try {
      const result = await pool.query(
        `SELECT bio, teaching_summary, years_experience, qualification,
                specializations, certifications, linkedin_url, website_url, updated_at
         FROM teacher_profiles
         WHERE membership_id = $1 AND organization_id = $2`,
        [membershipId, organizationId],
      );
      if (result.rows[0]) profile = result.rows[0];
    } catch {
      // table not yet created — return empty profile so the page still loads
    }

    res.json({ success: true, profile });
  } catch (err) {
    if (err instanceof ApiError) {
      res.status(err.status).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
});

router.put("/:organizationId", async (req, res, next) => {
  try {
    const organizationId = uuid.parse(req.params.organizationId);
    const membershipId = await getTeacherMembership(req.session.userId!, organizationId);

    const data = profileSchema.parse(req.body);

    try { await pool.query(`SELECT 1 FROM teacher_profiles LIMIT 0`); }
    catch { throw new ApiError(503, "Profile table not ready — please run migration 019_teacher_profiles.sql first"); }

    await pool.query(
      `INSERT INTO teacher_profiles
         (membership_id, organization_id, bio, teaching_summary, years_experience,
          qualification, specializations, certifications, linkedin_url, website_url, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, now())
       ON CONFLICT (membership_id, organization_id) DO UPDATE SET
         bio              = EXCLUDED.bio,
         teaching_summary = EXCLUDED.teaching_summary,
         years_experience = EXCLUDED.years_experience,
         qualification    = EXCLUDED.qualification,
         specializations  = EXCLUDED.specializations,
         certifications   = EXCLUDED.certifications,
         linkedin_url     = EXCLUDED.linkedin_url,
         website_url      = EXCLUDED.website_url,
         updated_at       = now()`,
      [
        membershipId,
        organizationId,
        data.bio,
        data.teaching_summary,
        data.years_experience,
        data.qualification,
        data.specializations,
        JSON.stringify(data.certifications),
        data.linkedin_url,
        data.website_url,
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
