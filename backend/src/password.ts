import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";

const deriveKey = promisify(scrypt);

export const passwordSchema = z.string().min(12).max(256);

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await deriveKey(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${hash.toString("hex")}`;
}

export function developmentAccountLinksEnabled() {
  return process.env.NODE_ENV !== "production"
    && process.env.DEV_ACCOUNT_LINKS === "true";
}

export function logDevelopmentAccountLink(
  kind: "invitation" | "password reset",
  email: string,
  link: string,
) {
  if (!developmentAccountLinksEnabled()) return;

  console.info(`[development-only] ${kind} for ${email}: ${link}`);
}
