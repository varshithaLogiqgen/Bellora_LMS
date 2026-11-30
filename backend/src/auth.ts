import "dotenv/config";
import learningAssignmentsRouter from "./learning-assignments.js";
import notificationsRouter from "./notifications.js";
import { Router, type Response } from "express";
import companyUsersRouter from "./company-users.js";
import companyReportsRouter from "./company-reports.js";
import { rateLimit } from "express-rate-limit";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { pool } from "./db.js";
import {
  developmentAccountLinksEnabled,
  hashPassword,
  logDevelopmentAccountLink,
  passwordSchema,
} from "./password.js";
import contributionsRouter from "./contributions.js";
import askBelloraRouter from "./ask-bellora.js";
import instituteUsersRouter from "./institute-users.js";
import instituteCoursesRouter from "./institute-courses.js";
import instituteBatchesRouter from "./institute-batches.js";
import instituteEnrollmentsRouter from "./institute-enrollments.js";
import instituteChaptersRouter from "./institute-chapters.js";
import instituteAssignmentsRouter from "./institute-assignments.js";
import instituteQuizzesRouter from "./institute-quizzes.js";
import instituteCompletionRouter from "./institute-completion.js";
import instituteAdminDashboardRouter from "./institute-admin-dashboard.js";
import instituteAnnouncementsRouter from "./institute-announcements.js";
import instituteNotificationsRouter from "./institute-notifications.js";
import instituteTeacherDashboardRouter from "./institute-teacher-dashboard.js";
import instituteStudentDashboardRouter from "./institute-student-dashboard.js";
import instituteTeacherProfileRouter from "./institute-teacher-profile.js";
import instituteStudentProfileRouter from "./institute-student-profile.js";
import instituteSettingsRouter from "./institute-settings.js";
import instituteInterviewPrepRouter from "./institute-interview-prep.js";
import instituteMentoringRouter from "./institute-mentoring.js";
import institutePlacementsRouter from "./institute-placements.js";
import institutePlacementExamsRouter from "./institute-placement-exams.js";
import instituteCareerToolkitRouter from "./institute-career-toolkit.js";
import instituteAttendanceRouter from "./institute-attendance.js";
import instituteBatchCommonsRouter from "./institute-batch-commons.js";
import instituteNotesRouter from "./institute-notes.js";
import instituteGoalsRouter from "./institute-goals.js";
import instituteWhatsAppRouter from "./institute-whatsapp-settings.js";
import instituteBulkImportRouter from "./institute-bulk-import.js";

declare module "express-session" {
  interface SessionData {
    userId: string;
    lastSignedInAt?: string; // previous global sign-in; null = first ever login
  }
}

const router = Router();
const deriveKey = promisify(scrypt);
const frontendUrl =
  process.env.FRONTEND_URL ?? "http://localhost:3000";

// Browser requests that change authentication must come from our frontend.
router.use((req, res, next) => {
  if (
    req.method !== "GET" &&
    req.method !== "HEAD" &&
    req.get("origin") !== frontendUrl
  ) {
    res.status(403).json({
      success: false,
      message: "Request origin is not allowed",
    });
    return;
  }

  next();
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts. Try again in 15 minutes.",
  },
});

const recoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
const invitationAcceptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(1024),
  mode: z.literal("platform").optional(),
});
const recoveryRequestSchema = z.object({
  email: z.string().trim().email().max(254),
}).strict();
const passwordResetSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/i),
  password: passwordSchema,
}).strict();
const invitationAcceptSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/i),
  fullName: z.string().trim().min(1).max(150).optional(),
  password: passwordSchema.optional(),
}).strict();

class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function invalidInvitation(res: Response) {
  res.status(404).json({
    success: false,
    message: "This invitation is invalid, expired, or has already been used.",
  });
}

async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const [algorithm, salt, hash] = storedHash.split(":");

  if (
    algorithm !== "scrypt" ||
    !salt ||
    !hash ||
    !/^[0-9a-f]{128}$/i.test(hash)
  ) {
    return false;
  }

  const expected = Buffer.from(hash, "hex");
  const actual = (await deriveKey(password, salt, 64)) as Buffer;

  return timingSafeEqual(expected, actual);
}

// Used for comparable password work when an email does not exist.
const dummyHash = `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`;

router.post("/login", loginLimiter, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Enter a valid email and password" });
    return;
  }
  const { email, password } = parsed.data;

  // Use a checked-out client with a transaction + FOR UPDATE so concurrent logins
  // cannot both capture the same stale previous-sign-in timestamp.
  const client = await pool.connect();
  let userId = "";
  let prevSignedInAt: string | null = null;
  try {
    await client.query("BEGIN");

    const userResult = await client.query<{
      id: string; password_hash: string; status: string;
      last_signed_in_at: Date | string | null;
    }>(
      `SELECT id, password_hash, status, last_signed_in_at
       FROM users WHERE lower(email) = $1 FOR UPDATE`,
      [email.toLowerCase()],
    );

    const user = userResult.rows[0];
    const valid = await verifyPassword(password, user?.password_hash ?? dummyHash);

    if (!user || !valid || user.status !== "active") {
      await client.query("ROLLBACK");
      res.status(401).json({ success: false, message: "Invalid email or password" });
      return;
    }

    if (parsed.data.mode === "platform") {
      const pa = await client.query(
        `SELECT 1 FROM platform_admins WHERE user_id = $1 AND revoked_at IS NULL`,
        [user.id],
      );
      if (!pa.rowCount) {
        await client.query("ROLLBACK");
        res.status(403).json({ success: false, message: "This account does not have Bellora platform access." });
        return;
      }
    }

    // Capture PREVIOUS sign-in time before overwriting it
    prevSignedInAt = user.last_signed_in_at
      ? (user.last_signed_in_at instanceof Date
          ? user.last_signed_in_at.toISOString()
          : String(user.last_signed_in_at))
      : null;

    // Only update users — memberships are updated per-workspace on workspace-enter
    await client.query(`UPDATE users SET last_signed_in_at = now() WHERE id = $1`, [user.id]);
    await client.query("COMMIT");
    userId = user.id;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
    return;
  } finally {
    client.release();
  }

  await new Promise<void>((resolve, reject) => {
    req.session.regenerate((e) => { if (e) reject(e); else resolve(); });
  });

  req.session.userId = userId;
  // null = first ever login; ISO string = previous login time
  req.session.lastSignedInAt = prevSignedInAt ?? undefined;

  await new Promise<void>((resolve, reject) => {
    req.session.save((e) => { if (e) reject(e); else resolve(); });
  });

  res.json({ success: true, message: "Signed in successfully" });
});

router.post("/password/forgot", recoveryLimiter, async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = recoveryRequestSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Enter a valid email address.",
    });
    return;
  }

  try {
    if (developmentAccountLinksEnabled()) {
      const email = parsed.data.email.toLowerCase();
      const token = randomBytes(32).toString("hex");
      const client = await pool.connect();
      let accountFound = false;

      try {
        await client.query("BEGIN");
        const user = await client.query<{ id: string }>(
          `SELECT id
           FROM users
           WHERE lower(email) = $1 AND status = 'active'
           FOR UPDATE`,
          [email],
        );
        if (user.rows[0]) {
          accountFound = true;
          await client.query(
            `UPDATE account_recovery_tokens
             SET consumed_at = now()
             WHERE user_id = $1 AND consumed_at IS NULL`,
            [user.rows[0].id],
          );
          await client.query(
            `INSERT INTO account_recovery_tokens (user_id, token_hash, expires_at)
             VALUES ($1, $2, now() + interval '30 minutes')`,
            [user.rows[0].id, tokenHash(token)],
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      if (accountFound) {
        const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:3000";
        const link = new URL(
          `/password/reset?token=${encodeURIComponent(token)}`,
          frontendUrl,
        ).toString();
        logDevelopmentAccountLink("password reset", email, link);
      }
    } else if (process.env.NODE_ENV === "production") {
      console.error("Password recovery is unavailable: production email delivery is not configured.");
    }

    res.json({
      success: true,
      message: "If an active account matches that email, recovery instructions will be provided when account-link delivery is configured.",
    });
  } catch (error) {
    next(error);
  }
});

router.post("/password/reset", recoveryLimiter, async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = passwordResetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Enter a valid reset link and a password of at least 12 characters.",
    });
    return;
  }

  try {
    const newPasswordHash = await hashPassword(parsed.data.password);
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      const token = await client.query<{ id: string; user_id: string }>(
        `SELECT id, user_id
         FROM account_recovery_tokens
         WHERE token_hash = $1
           AND consumed_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [tokenHash(parsed.data.token)],
      );

      if (!token.rows[0]) {
        throw new AuthError(400, "This reset link is invalid, expired, or has already been used.");
      }

      const updated = await client.query(
        `UPDATE users
         SET password_hash = $1
         WHERE id = $2 AND status = 'active'`,
        [newPasswordHash, token.rows[0].user_id],
      );
      if (!updated.rowCount) {
        throw new AuthError(400, "This reset link is invalid, expired, or has already been used.");
      }

      await client.query(
        `UPDATE account_recovery_tokens
         SET consumed_at = now()
         WHERE id = $1`,
        [token.rows[0].id],
      );
      await client.query(
        `DELETE FROM user_sessions
         WHERE sess->>'userId' = $1`,
        [token.rows[0].user_id],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    res.json({ success: true, message: "Password updated. Please sign in with your new password." });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.get("/invitations/:token", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsedToken = z.string().regex(/^[0-9a-f]{64}$/i).safeParse(req.params.token);
  if (!parsedToken.success) {
    invalidInvitation(res);
    return;
  }

  try {
    const result = await pool.query<{
      email: string;
      role: string;
      organization_name: string;
      expires_at: string;
      account_exists: boolean;
    }>(
      `SELECT invitation.email, invitation.role, organization.name AS organization_name,
              invitation.expires_at,
              EXISTS (
                SELECT 1 FROM users account
                WHERE lower(account.email) = invitation.email
              ) AS account_exists
       FROM company_invitations invitation
       JOIN organizations organization
         ON organization.id = invitation.organization_id
        AND organization.type = 'company'
        AND organization.status = 'active'
       WHERE invitation.token_hash = $1
         AND invitation.consumed_at IS NULL
         AND invitation.expires_at > now()`,
      [tokenHash(parsedToken.data)],
    );

    if (!result.rows[0]) {
      invalidInvitation(res);
      return;
    }

    let signedInEmail: string | null = null;
    if (req.session.userId) {
      const account = await pool.query<{ email: string }>(
        "SELECT email FROM users WHERE id = $1 AND status = 'active'",
        [req.session.userId],
      );
      signedInEmail = account.rows[0]?.email ?? null;
    }

    res.json({
      success: true,
      invitation: {
        email: result.rows[0].email,
        role: result.rows[0].role,
        organizationName: result.rows[0].organization_name,
        expiresAt: result.rows[0].expires_at,
        accountExists: result.rows[0].account_exists,
        signedInMatches: signedInEmail?.toLowerCase() === result.rows[0].email,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post("/invitations/accept", invitationAcceptLimiter, async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = invitationAcceptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Enter a valid invitation link and complete the required account details.",
    });
    return;
  }

  try {
    const preflight = await pool.query<{ email: string }>(
      `SELECT email
       FROM company_invitations
       WHERE token_hash = $1
         AND consumed_at IS NULL
         AND expires_at > now()`,
      [tokenHash(parsed.data.token)],
    );
    if (!preflight.rows[0]) {
      invalidInvitation(res);
      return;
    }

    const newPasswordHash = parsed.data.password
      ? await hashPassword(parsed.data.password)
      : null;
    const client = await pool.connect();
    let userId = "";
    let membershipId = "";

    try {
      await client.query("BEGIN");

      const initial = await client.query<{ id: string; organization_id: string }>(
        `SELECT id, organization_id
         FROM company_invitations
         WHERE token_hash = $1
           AND consumed_at IS NULL
           AND expires_at > now()`,
        [tokenHash(parsed.data.token)],
      );
      if (!initial.rows[0]) {
        throw new AuthError(404, "This invitation is invalid, expired, or has already been used.");
      }

      const organization = await client.query(
        `SELECT id FROM organizations
         WHERE id = $1 AND type = 'company' AND status = 'active'
         FOR UPDATE`,
        [initial.rows[0].organization_id],
      );
      if (!organization.rowCount) {
        throw new AuthError(404, "This invitation is invalid, expired, or has already been used.");
      }

      const invitationResult = await client.query<{
        id: string;
        organization_id: string;
        email: string;
        role: "company_admin" | "manager" | "employee";
        department_id: string | null;
        manager_membership_id: string | null;
      }>(
        `SELECT id, organization_id, email, role, department_id, manager_membership_id
         FROM company_invitations
         WHERE id = $1
           AND token_hash = $2
           AND consumed_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [initial.rows[0].id, tokenHash(parsed.data.token)],
      );
      const invitation = invitationResult.rows[0];
      if (!invitation) {
        throw new AuthError(404, "This invitation is invalid, expired, or has already been used.");
      }

      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1))",
        [invitation.email],
      );

      const existing = await client.query<{ id: string; status: string }>(
        `SELECT id, status
         FROM users
         WHERE lower(email) = $1
         FOR UPDATE`,
        [invitation.email],
      );

      if (existing.rows[0]) {
        if (!req.session.userId) {
          throw new AuthError(401, "Sign in to the invited account before accepting this invitation.");
        }
        const currentAccount = await client.query<{ id: string; email: string; status: string }>(
            "SELECT id, email, status FROM users WHERE id = $1",
          [req.session.userId],
        );
        if (
          currentAccount.rows[0]?.status !== "active"
          || currentAccount.rows[0]?.email.toLowerCase() !== invitation.email
          || currentAccount.rows[0]?.id !== existing.rows[0].id
        ) {
          throw new AuthError(403, "Sign in to the account invited at this email address.");
        }
        if (existing.rows[0].status !== "active") {
          throw new AuthError(403, "This account is not active.");
        }
        userId = existing.rows[0].id;
      } else {
        if (req.session.userId) {
          throw new AuthError(403, "Sign out before accepting this invitation as a new account.");
        }
        if (!parsed.data.fullName || !parsed.data.password) {
          throw new AuthError(400, "Enter your name and a password of at least 12 characters.");
        }
        const createdUser = await client.query<{ id: string }>(
          `INSERT INTO users (full_name, email, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [
            parsed.data.fullName,
            invitation.email,
            newPasswordHash,
          ],
        );
        userId = createdUser.rows[0].id;
      }

      if (invitation.department_id) {
        const department = await client.query(
          "SELECT 1 FROM departments WHERE id = $1 AND organization_id = $2",
          [invitation.department_id, invitation.organization_id],
        );
        if (!department.rowCount) {
          throw new AuthError(409, "The invited department is no longer available. Ask the administrator for a new invitation.");
        }
      }

      if (invitation.manager_membership_id) {
        const manager = await client.query(
          `SELECT 1 FROM memberships member
           JOIN users account ON account.id = member.user_id
           WHERE member.id = $1
             AND member.organization_id = $2
             AND member.organization_type = 'company'
             AND member.role = 'manager'
             AND member.status = 'active'
             AND account.status = 'active'`,
          [invitation.manager_membership_id, invitation.organization_id],
        );
        if (!manager.rowCount || invitation.role !== "employee") {
          throw new AuthError(409, "The assigned Manager is no longer available. Ask the administrator for a new invitation.");
        }
      }

      const duplicate = await client.query(
        `SELECT 1 FROM memberships
         WHERE user_id = $1
           AND organization_id = $2
           AND organization_type = 'company'
           AND role = $3
         LIMIT 1`,
        [userId, invitation.organization_id, invitation.role],
      );
      if (duplicate.rowCount) {
        throw new AuthError(409, "This account already has a membership with the invited company role.");
      }

      const createdMembership = await client.query<{ id: string }>(
        `INSERT INTO memberships (
           user_id, organization_id, organization_type, role,
           department_id, manager_membership_id
         )
         VALUES ($1, $2, 'company', $3, $4, $5)
         RETURNING id`,
        [
          userId,
          invitation.organization_id,
          invitation.role,
          invitation.department_id,
          invitation.manager_membership_id,
        ],
      );
      membershipId = createdMembership.rows[0].id;

      await client.query(
        `UPDATE company_invitations
         SET consumed_at = now(), accepted_by_user_id = $2
         WHERE id = $1`,
        [invitation.id, userId],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    res.status(201).json({
      success: true,
      message: "Invitation accepted. Sign in to open your company workspace.",
      membershipId,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.patch("/profile", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  const parsed = z.object({ fullName: z.string().trim().min(1).max(150) }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Full name is required (max 150 characters)" });
    return;
  }
  try {
    const result = await pool.query(
      `UPDATE users SET full_name = $1 WHERE id = $2 AND status = 'active' RETURNING full_name`,
      [parsed.data.fullName, req.session.userId],
    );
    if (!result.rows[0]) {
      res.status(404).json({ success: false, message: "User not found" });
      return;
    }
    res.json({ success: true, full_name: result.rows[0].full_name });
  } catch (error) {
    next(error);
  }
});

router.get("/me", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session.userId) {
    res.status(401).json({
      success: false,
      message: "Please sign in",
    });
    return;
  }

  try {
    const [userResult, membershipsResult] = await Promise.all([
      pool.query(
        `SELECT id, full_name, email, avatar_url
         FROM users
         WHERE id = $1 AND status = 'active'`,
        [req.session.userId],
      ),
      pool.query(
        `SELECT
           m.organization_id,
           o.name AS organization_name,
           o.type AS organization_type,
           m.role
         FROM memberships m
         JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = $1
           AND m.status = 'active'
           AND o.status = 'active'`,
        [req.session.userId],
      ),
    ]);

    if (!userResult.rows[0]) {
      req.session.destroy(() => {});
      res.status(401).json({
        success: false,
        message: "Please sign in",
      });
      return;
    }

    res.setHeader("Cache-Control", "private, max-age=20, stale-while-revalidate=40");
    res.json({
      success: true,
      user: {
        ...userResult.rows[0],
        last_signed_in_at: req.session.lastSignedInAt ?? null,
      },
      memberships: membershipsResult.rows,
    });
  } catch (error) {
    next(error);
  }
});

// ── POST /workspace-enter — capture and advance per-membership visit timestamp ─
router.post("/workspace-enter", async (req, res, next) => {
  const userId = req.session.userId;
  if (!userId) { res.status(401).json({ success: false, message: "Please sign in" }); return; }

  const parsed = z.object({ organizationId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false }); return; }
  const { organizationId } = parsed.data;

  // Atomically read the previous visit timestamp and stamp now() on this entry.
  // FOR UPDATE locks all matching rows so concurrent entries don't see the same stale value.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const memberResult = await client.query<{ last_signed_in_at: Date | string | null }>(
      `SELECT last_signed_in_at
       FROM memberships
       WHERE user_id = $1 AND organization_id = $2 AND status = 'active'
       ORDER BY last_signed_in_at DESC NULLS LAST
       FOR UPDATE`,
      [userId, organizationId],
    );

    if (!memberResult.rows.length) {
      await client.query("ROLLBACK");
      res.status(403).json({ success: false, message: "No active membership found" });
      return;
    }

    const raw = memberResult.rows[0].last_signed_in_at;
    const prevSignedInAt: string | null = raw
      ? (raw instanceof Date ? raw.toISOString() : String(raw))
      : null;

    // Update every active membership for this user+org (handles multiple roles in one org)
    await client.query(
      `UPDATE memberships SET last_signed_in_at = now()
       WHERE user_id = $1 AND organization_id = $2 AND status = 'active'`,
      [userId, organizationId],
    );

    // Record a login day for student memberships (one row per local date, ON CONFLICT DO NOTHING)
    await client.query(
      `INSERT INTO student_login_days (membership_id, organization_id, login_date, first_login_at)
       SELECT m.id, m.organization_id,
              (now() AT TIME ZONE 'Asia/Kolkata')::date,
              now()
       FROM memberships m
       WHERE m.user_id = $1
         AND m.organization_id = $2
         AND m.status = 'active'
         AND m.role = 'student'
       ON CONFLICT (membership_id, login_date) DO NOTHING`,
      [userId, organizationId],
    );

    await client.query("COMMIT");
    res.json({ success: true, prevSignedInAt });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

router.post("/avatar", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  const parsed = z.object({
    avatarUrl: z.string().trim().max(300_000).nullable(),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid avatar data" });
    return;
  }
  const url = parsed.data.avatarUrl;
  if (url !== null && !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(url)) {
    res.status(400).json({ success: false, message: "Invalid image format" });
    return;
  }
  try {
    await pool.query(
      `UPDATE users SET avatar_url = $1 WHERE id = $2 AND status = 'active'`,
      [url, req.session.userId],
    );
    res.json({ success: true, avatar_url: url });
  } catch (error) {
    next(error);
  }
});

router.post("/logout", (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }

    res.clearCookie("bellora.sid", { path: "/" });
    res.json({ success: true, message: "Signed out successfully" });
  });
});
router.get("/company-admin/workspaces", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.session.userId) {
    res.status(401).json({
      success: false,
      message: "Please sign in",
    });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT
         o.id,
         o.name,
         (
           SELECT COUNT(DISTINCT m.user_id)::int
           FROM memberships m
           JOIN users u ON u.id = m.user_id
           WHERE m.organization_id = o.id
             AND m.status = 'active'
             AND u.status = 'active'
         ) AS active_members,
         (
           SELECT COUNT(DISTINCT m.user_id)::int
           FROM memberships m
           JOIN users u ON u.id = m.user_id
           WHERE m.organization_id = o.id
             AND m.role = 'employee'
             AND m.status = 'active'
             AND u.status = 'active'
         ) AS employees,
         (
           SELECT COUNT(DISTINCT m.user_id)::int
           FROM memberships m
           JOIN users u ON u.id = m.user_id
           WHERE m.organization_id = o.id
             AND m.role = 'manager'
             AND m.status = 'active'
             AND u.status = 'active'
         ) AS managers
       FROM organizations o
       WHERE o.type = 'company'
         AND o.status = 'active'
         AND EXISTS (
           SELECT 1
           FROM memberships admin
           JOIN users account ON account.id = admin.user_id
           WHERE admin.organization_id = o.id
             AND admin.user_id = $1
             AND admin.role = 'company_admin'
             AND admin.status = 'active'
             AND account.status = 'active'
         )
       ORDER BY o.name`,
      [req.session.userId],
    );

    res.json({ success: true, workspaces: result.rows });
  } catch (error) {
    next(error);
  }
});
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: passwordSchema,
}).strict();

router.post("/password/change", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.session.userId) {
    res.status(401).json({ success: false, message: "Please sign in" });
    return;
  }
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? "Invalid request" });
    return;
  }
  try {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query<{ id: string; password_hash: string }>(
        `SELECT id, password_hash FROM users WHERE id = $1 AND status = 'active' FOR UPDATE`,
        [req.session.userId],
      );
      if (!user.rows[0]) {
        res.status(401).json({ success: false, message: "Please sign in" });
        return;
      }
      const valid = await verifyPassword(parsed.data.currentPassword, user.rows[0].password_hash ?? dummyHash);
      if (!valid) {
        res.status(400).json({ success: false, message: "Current password is incorrect" });
        return;
      }
      const newHash = await hashPassword(parsed.data.newPassword);
      await client.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [newHash, req.session.userId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    res.json({ success: true, message: "Password updated successfully" });
  } catch (error) {
    next(error);
  }
});

const platformInvitationAcceptSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/i),
  fullName: z.string().trim().min(1).max(150).optional(),
  password: passwordSchema.optional(),
}).strict();

router.get("/platform-invitations/:token", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsedToken = z.string().regex(/^[0-9a-f]{64}$/i).safeParse(req.params.token);
  if (!parsedToken.success) {
    invalidInvitation(res);
    return;
  }

  try {
    const result = await pool.query<{
      email: string;
      role: string;
      organization_name: string;
      expires_at: string;
      account_exists: boolean;
    }>(
      `SELECT pi.email, pi.role, o.name AS organization_name,
              pi.expires_at,
              EXISTS (
                SELECT 1 FROM users u WHERE lower(u.email) = pi.email
              ) AS account_exists
       FROM platform_invitations pi
       JOIN organizations o ON o.id = pi.organization_id
       WHERE pi.token_hash = $1
         AND pi.consumed_at IS NULL
         AND pi.expires_at > now()`,
      [tokenHash(parsedToken.data)],
    );

    if (!result.rows[0]) {
      invalidInvitation(res);
      return;
    }

    let signedInEmail: string | null = null;
    if (req.session.userId) {
      const account = await pool.query<{ email: string }>(
        "SELECT email FROM users WHERE id = $1 AND status = 'active'",
        [req.session.userId],
      );
      signedInEmail = account.rows[0]?.email ?? null;
    }

    res.json({
      success: true,
      invitation: {
        email: result.rows[0].email,
        role: result.rows[0].role,
        organizationName: result.rows[0].organization_name,
        expiresAt: result.rows[0].expires_at,
        accountExists: result.rows[0].account_exists,
        signedInMatches: signedInEmail?.toLowerCase() === result.rows[0].email,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post("/platform-invitations/accept", invitationAcceptLimiter, async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = platformInvitationAcceptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Enter a valid invitation link and complete the required account details.",
    });
    return;
  }

  try {
    const preflight = await pool.query<{ email: string }>(
      `SELECT email
       FROM platform_invitations
       WHERE token_hash = $1
         AND consumed_at IS NULL
         AND expires_at > now()`,
      [tokenHash(parsed.data.token)],
    );
    if (!preflight.rows[0]) {
      invalidInvitation(res);
      return;
    }

    const newPasswordHash = parsed.data.password
      ? await hashPassword(parsed.data.password)
      : null;

    const client = await pool.connect();
    let userId = "";
    let membershipId = "";

    try {
      await client.query("BEGIN");

      const invitationResult = await client.query<{
        id: string;
        organization_id: string;
        email: string;
        role: "company_admin" | "institute_admin";
      }>(
        `SELECT id, organization_id, email, role
         FROM platform_invitations
         WHERE token_hash = $1
           AND consumed_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [tokenHash(parsed.data.token)],
      );
      const invitation = invitationResult.rows[0];
      if (!invitation) {
        throw new AuthError(404, "This invitation is invalid, expired, or has already been used.");
      }

      const organization = await client.query(
        `SELECT id FROM organizations
         WHERE id = $1 AND status = 'active'
         FOR UPDATE`,
        [invitation.organization_id],
      );
      if (!organization.rowCount) {
        throw new AuthError(404, "This invitation is invalid, expired, or has already been used.");
      }

      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1))",
        [invitation.email],
      );

      const existing = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM users WHERE lower(email) = $1 FOR UPDATE`,
        [invitation.email],
      );

      if (existing.rows[0]) {
        if (!req.session.userId) {
          throw new AuthError(401, "Sign in to the invited account before accepting this invitation.");
        }
        const currentAccount = await client.query<{ id: string; email: string; status: string }>(
          "SELECT id, email, status FROM users WHERE id = $1",
          [req.session.userId],
        );
        if (
          currentAccount.rows[0]?.status !== "active"
          || currentAccount.rows[0]?.email.toLowerCase() !== invitation.email
          || currentAccount.rows[0]?.id !== existing.rows[0].id
        ) {
          throw new AuthError(403, "Sign in to the account invited at this email address.");
        }
        if (existing.rows[0].status !== "active") {
          throw new AuthError(403, "This account is not active.");
        }
        userId = existing.rows[0].id;
      } else {
        if (req.session.userId) {
          throw new AuthError(403, "Sign out before accepting this invitation as a new account.");
        }
        if (!parsed.data.fullName || !parsed.data.password) {
          throw new AuthError(400, "Enter your name and a password of at least 12 characters.");
        }
        const createdUser = await client.query<{ id: string }>(
          `INSERT INTO users (full_name, email, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [parsed.data.fullName, invitation.email, newPasswordHash],
        );
        userId = createdUser.rows[0].id;
      }

      const orgType = invitation.role === "company_admin" ? "company" : "institute";

      const duplicate = await client.query(
        `SELECT 1 FROM memberships
         WHERE user_id = $1
           AND organization_id = $2
           AND organization_type = $3
           AND role = $4
         LIMIT 1`,
        [userId, invitation.organization_id, orgType, invitation.role],
      );
      if (duplicate.rowCount) {
        throw new AuthError(409, "This account already has a membership with the invited role.");
      }

      const createdMembership = await client.query<{ id: string }>(
        `INSERT INTO memberships (user_id, organization_id, organization_type, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [userId, invitation.organization_id, orgType, invitation.role],
      );
      membershipId = createdMembership.rows[0].id;

      await client.query(
        `UPDATE platform_invitations
         SET consumed_at = now(), accepted_by_user_id = $2
         WHERE id = $1`,
        [invitation.id, userId],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    res.status(201).json({
      success: true,
      message: "Invitation accepted. Sign in to open your workspace.",
      membershipId,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
});

router.use("/company-users", companyUsersRouter);
router.use("/company-reports", companyReportsRouter);
router.use("/institute-users", instituteUsersRouter);
router.use("/institute-courses", instituteCoursesRouter);
router.use("/institute-batches", instituteBatchesRouter);
router.use("/institute-enrollments", instituteEnrollmentsRouter);
router.use("/institute-chapters", instituteChaptersRouter);
router.use("/institute-assignments", instituteAssignmentsRouter);
router.use("/institute-quizzes", instituteQuizzesRouter);
router.use("/institute-completion", instituteCompletionRouter);
router.use("/institute-admin-dashboard", instituteAdminDashboardRouter);
router.use("/institute-announcements", instituteAnnouncementsRouter);
router.use("/institute-notifications", instituteNotificationsRouter);
router.use("/institute-teacher-dashboard", instituteTeacherDashboardRouter);
router.use("/institute-student-dashboard", instituteStudentDashboardRouter);
router.use("/institute-teacher-profile", instituteTeacherProfileRouter);
router.use("/institute-student-profile", instituteStudentProfileRouter);
router.use("/institute-settings", instituteSettingsRouter);
router.use("/institute-interview-prep", instituteInterviewPrepRouter);
router.use("/institute-mentoring", instituteMentoringRouter);
router.use("/institute-placements", institutePlacementsRouter);
router.use("/institute-placement-exams", institutePlacementExamsRouter);
router.use("/institute-career-toolkit", instituteCareerToolkitRouter);
router.use("/institute-attendance", instituteAttendanceRouter);
router.use("/institute-batch-commons", instituteBatchCommonsRouter);
router.use("/institute-notes", instituteNotesRouter);
router.use("/institute-goals", instituteGoalsRouter);
router.use("/institute-whatsapp", instituteWhatsAppRouter);
router.use("/institute-bulk-import", instituteBulkImportRouter);
router.use("/contributions", contributionsRouter);
router.use("/ask-bellora", askBelloraRouter);
router.use("/learning-assignments", learningAssignmentsRouter);
router.use("/notifications", notificationsRouter);
export default router;