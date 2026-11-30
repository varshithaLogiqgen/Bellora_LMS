import { pool } from "./db.js";

// ── Env vars ────────────────────────────────────────────────────────────────

const WA_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID ?? "";
const WA_ACCESS_TOKEN    = process.env.WHATSAPP_ACCESS_TOKEN ?? "";
const WA_TEST_MODE       = (process.env.WHATSAPP_TEST_MODE ?? "true") === "true";
const WA_TEST_PHONE      = process.env.WHATSAPP_TEST_PHONE ?? "";
const BELLORA_BASE_URL   = process.env.BELLORA_BASE_URL ?? "http://localhost:3000";

const QUEUE_INTERVAL_MS = 60_000;

// ── Eligible notification kinds → WhatsApp template name ────────────────────

const KIND_TEMPLATE_MAP: Record<string, string> = {
  institute_mentoring_confirmed:      "mentoring_confirmed",
  institute_class_cancelled:          "class_cancelled",
  institute_placement_exam_published:  "exam_reminder",
};

// ── Public helpers ──────────────────────────────────────────────────────────

export function isWhatsAppConfigured(): boolean {
  return !!(WA_PHONE_NUMBER_ID && WA_ACCESS_TOKEN);
}

// ── Meta Cloud API sender ───────────────────────────────────────────────────

async function sendTemplate(
  phone: string,
  templateName: string,
  bodyParams: string[],
): Promise<{ waMessageId?: string; error?: string }> {
  if (!isWhatsAppConfigured()) return { error: "WhatsApp not configured" };

  if (WA_TEST_MODE) {
    if (!WA_TEST_PHONE) return { error: "Test mode: no allowlisted phone" };
    if (phone !== WA_TEST_PHONE) {
      return { error: `Test mode: ${phone} is not the allowlisted number` };
    }
  }

  const url = `https://graph.facebook.com/v21.0/${WA_PHONE_NUMBER_ID}/messages`;
  const body = {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: {
      name: templateName,
      language: { code: "en" },
      components: bodyParams.length
        ? [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: t })) }]
        : [],
    },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WA_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as { messages?: { id: string }[]; error?: { message: string } };
    if (!res.ok || data.error) {
      return { error: data.error?.message ?? `HTTP ${res.status}` };
    }
    return { waMessageId: data.messages?.[0]?.id };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : "Unknown fetch error" };
  }
}

// ── Build template params from notification data ────────────────────────────

function templateParams(kind: string, title: string, _message: string): string[] {
  const link = `${BELLORA_BASE_URL}/institute`;
  switch (kind) {
    case "institute_mentoring_confirmed":
      return [title, link];
    case "institute_class_cancelled":
      return [title, link];
    case "institute_placement_exam_published":
      return [title, link];
    default:
      return [title, link];
  }
}

// ── Queue processor (runs periodically) ─────────────────────────────────────

async function processQueue(): Promise<void> {
  try {
    if (!isWhatsAppConfigured()) return;

    const eligible = await pool.query<{
      notification_id: string;
      recipient_user_id: string;
      organization_id: string;
      kind: string;
      title: string;
      message: string;
      phone: string;
    }>(
      `SELECT n.id AS notification_id,
              n.recipient_user_id,
              n.organization_id,
              n.kind,
              n.title,
              n.message,
              u.phone
       FROM public.notifications n
       JOIN public.users u
         ON u.id = n.recipient_user_id AND u.phone IS NOT NULL
       JOIN public.memberships m
         ON m.user_id = n.recipient_user_id
        AND m.organization_id = n.organization_id
        AND m.organization_type = 'institute'
        AND m.whatsapp_opted_in = true
        AND m.status = 'active'
       WHERE n.kind = ANY($1)
         AND n.created_at > now() - interval '2 hours'
         AND NOT EXISTS (
           SELECT 1 FROM public.whatsapp_send_log wsl
           WHERE wsl.notification_id = n.id
         )
       ORDER BY n.created_at
       LIMIT 50`,
      [Object.keys(KIND_TEMPLATE_MAP)],
    );

    for (const row of eligible.rows) {
      const templateName = KIND_TEMPLATE_MAP[row.kind];
      if (!templateName) continue;

      // Insert pending log entry (dedup: unique on notification_id)
      try {
        await pool.query(
          `INSERT INTO public.whatsapp_send_log
             (notification_id, recipient_user_id, organization_id, template_name, phone, status)
           VALUES ($1, $2, $3, $4, $5, 'pending')
           ON CONFLICT ON CONSTRAINT wsl_notification_unique DO NOTHING`,
          [row.notification_id, row.recipient_user_id, row.organization_id, templateName, row.phone],
        );
      } catch {
        continue;
      }

      const params = templateParams(row.kind, row.title, row.message);
      const result = await sendTemplate(row.phone, templateName, params);

      if (result.waMessageId) {
        await pool.query(
          `UPDATE public.whatsapp_send_log
           SET status = 'sent', wa_message_id = $1, sent_at = now()
           WHERE notification_id = $2`,
          [result.waMessageId, row.notification_id],
        );
      } else {
        await pool.query(
          `UPDATE public.whatsapp_send_log
           SET status = 'failed', error_message = $1
           WHERE notification_id = $2`,
          [result.error ?? "Unknown error", row.notification_id],
        );
      }
    }
  } catch (err) {
    console.error("WhatsApp queue error:", err);
  } finally {
    setTimeout(() => void processQueue(), QUEUE_INTERVAL_MS).unref();
  }
}

// ── Start the background queue ──────────────────────────────────────────────

export function startWhatsAppQueue(): void {
  void processQueue();
}
