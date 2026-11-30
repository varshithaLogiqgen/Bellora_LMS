import { Router } from "express";
import { z } from "zod";
import { pool } from "./db.js";

const router = Router();

const readSchema = z.union([
  z.object({ id: z.string().uuid() }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);

// Restrict the feed and updates to the signed-in user's active companies.
const visible = `
  n.recipient_user_id = $1
  AND EXISTS (
    SELECT 1
    FROM memberships m
    JOIN organizations o ON o.id = m.organization_id
    JOIN users u ON u.id = m.user_id
    WHERE m.user_id = n.recipient_user_id
      AND m.organization_id = n.organization_id
      AND m.organization_type = 'company'
      AND m.role IN ('company_admin', 'manager', 'employee')
      AND m.status = 'active'
      AND o.type = 'company'
      AND o.status = 'active'
      AND u.status = 'active'
  )
`;

router.get("/", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const userId = req.session?.userId;

  if (!userId) {
    res.status(401).json({ message: "Please sign in" });
    return;
  }

  try {
    const result = await pool.query(
      `WITH visible_notifications AS (
         SELECT n.id, n.kind, n.title, n.message, n.created_at, n.read_at,
                o.name AS company_name
         FROM notifications n
         JOIN organizations o ON o.id = n.organization_id
         WHERE ${visible}
       )
       SELECT
         (SELECT count(*)::int FROM visible_notifications
          WHERE read_at IS NULL) AS unread_count,
         COALESCE(
           (SELECT json_agg(recent ORDER BY recent.created_at DESC, recent.id DESC)
            FROM (
              SELECT * FROM visible_notifications
              ORDER BY created_at DESC, id DESC
              LIMIT 20
            ) recent),
           '[]'::json
         ) AS notifications`,
      [userId],
    );

    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

router.patch("/read", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  const userId = req.session?.userId;

  if (!userId) {
    res.status(401).json({ message: "Please sign in" });
    return;
  }

  const parsed = readSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Select a notification or mark all as read" });
    return;
  }

  const id = "id" in parsed.data ? parsed.data.id : null;

  try {
    await pool.query(
      `UPDATE notifications AS n
       SET read_at = now()
       WHERE ${visible}
         AND n.read_at IS NULL
         AND ($2::uuid IS NULL OR n.id = $2)`,
      [userId, id],
    );

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default router;