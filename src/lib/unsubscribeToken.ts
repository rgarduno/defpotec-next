import { createHmac, timingSafeEqual } from "crypto";
import { normalizeEmail } from "@/utils/emailValidation";

function getUnsubscribeSecret(): string {
  const secret = (process.env.UNSUBSCRIBE_SECRET || process.env.RESEND_API_KEY || "").trim();
  if (!secret) {
    throw new Error("UNSUBSCRIBE_SECRET (o RESEND_API_KEY) no está configurada en el servidor.");
  }
  return secret;
}

/**
 * Generates an HMAC-SHA256 token for a normalized email address.
 */
export function signUnsubscribeToken(email: string): string {
  const normalized = normalizeEmail(email);
  if (!normalized) return "";
  const secret = getUnsubscribeSecret();
  return createHmac("sha256", secret)
    .update(`unsubscribe:${normalized}`)
    .digest("base64url");
}

/**
 * Constant-time verification of an unsubscribe HMAC-SHA256 token.
 */
export function verifyUnsubscribeToken(email: string, token?: string | null): boolean {
  const normalized = normalizeEmail(email);
  const candidate = (token || "").trim();
  if (!normalized || !candidate) return false;

  try {
    const expected = signUnsubscribeToken(normalized);
    if (!expected) return false;

    const candidateBuf = Buffer.from(candidate, "utf8");
    const expectedBuf = Buffer.from(expected, "utf8");
    if (candidateBuf.length !== expectedBuf.length) return false;

    return timingSafeEqual(candidateBuf, expectedBuf);
  } catch (err) {
    console.error("[unsubscribeToken] Verification error:", err);
    return false;
  }
}
