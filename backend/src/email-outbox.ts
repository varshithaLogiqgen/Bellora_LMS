import nodemailer from "nodemailer";
import { pool } from "./db.js";

type OutboxMessage = {
  id: string;
  recipient_email: string;
  subject: string;
  text_body: string;
  attempts: number;
};

function smtpConfiguration() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT ?? "587");
  const from = process.env.EMAIL_FROM?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD;

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !from) {
    return null;
  }
  if (Boolean(user) !== Boolean(pass)) return null;

  return {
    host,
    port,
    from,
    secure: process.env.SMTP_SECURE === "true",
    auth: user && pass ? { user, pass } : undefined,
  };
}

async function deliver(message: OutboxMessage) {
  const configuration = smtpConfiguration();
  if (!configuration) throw new Error("SMTP delivery is not configured");

  const transporter = nodemailer.createTransport({
    host: configuration.host,
    port: configuration.port,
    secure: configuration.secure,
    auth: configuration.auth,
  });

  await transporter.sendMail({
    from: configuration.from,
    to: message.recipient_email,
    subject: message.subject,
    text: message.text_body,
  });
}

let running = false;
let warnedMissingConfiguration = false;

async function processOutbox() {
  if (running) return;
  if (!smtpConfiguration()) {
    if (!warnedMissingConfiguration) {
      console.warn("Removal emails are queued but SMTP is not configured.");
      warnedMissingConfiguration = true;
    }
    return;
  }

  running = true;
  try {
    const claimed = await pool.query<OutboxMessage>(
      `WITH candidates AS (
         SELECT id
         FROM public.email_outbox
         WHERE (status = 'pending' AND available_at <= now())
            OR (status = 'sending' AND claimed_at < now() - interval '10 minutes')
         ORDER BY created_at, id
         LIMIT 10
         FOR UPDATE SKIP LOCKED
       )
       UPDATE public.email_outbox message
       SET status = 'sending',
           attempts = message.attempts + 1,
           claimed_at = now()
       FROM candidates
       WHERE message.id = candidates.id
       RETURNING message.id, message.recipient_email, message.subject,
                 message.text_body, message.attempts`,
    );

    for (const message of claimed.rows) {
      try {
        await deliver(message);
        await pool.query(
          `UPDATE public.email_outbox
           SET status = 'sent', sent_at = now(), claimed_at = NULL, last_error = NULL
           WHERE id = $1 AND status = 'sending'`,
          [message.id],
        );
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown email delivery error";
        const failed = message.attempts >= 5;
        await pool.query(
          `UPDATE public.email_outbox
           SET status = $2,
               claimed_at = NULL,
               available_at = CASE
                 WHEN $2 = 'pending'
                   THEN now() + LEAST(3600, 60 * power(2, attempts - 1)) * interval '1 second'
                 ELSE available_at
               END,
               last_error = $3
           WHERE id = $1 AND status = 'sending'`,
          [message.id, failed ? "failed" : "pending", detail.slice(0, 1000)],
        );
        console.error(`Removal email delivery failed for outbox message ${message.id}.`);
      }
    }
  } catch (error) {
    console.error("Could not process the email outbox:", error);
  } finally {
    running = false;
  }
}

export function startEmailOutbox(): void {
  void processOutbox();
  setInterval(() => void processOutbox(), 15_000);
}
