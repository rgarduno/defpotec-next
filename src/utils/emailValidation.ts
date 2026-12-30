// Strict email validation, deduplication, and location normalization helpers
// used when notifying past patients about returning campaigns.

export const UNSUBSCRIBED_COLLECTION = "unsubscribedEmails";
export const NOTIFICATION_LOGS_COLLECTION = "campaignNotificationLogs";
export const EMAIL_QUOTA_COLLECTION = "emailQuota";

/** Max campaign return notices per day (leaves 30/day buffer on Resend's 100/day free tier for live bookings). */
export const DAILY_NOTIFY_LIMIT = 70;

/** YYYY-MM-DD in America/Mexico_City timezone. */
export function getTodayQuotaKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Strips accents, lowercases, and collapses whitespace so "Michoacán" matches "michoacan". */
export function normalizeLocationText(value?: string | null): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeEmail(raw?: string | null): string {
  return (raw || "").trim().toLowerCase();
}

/**
 * Strict check for deliverable email addresses.
 * Rejects incomplete legacy entries like "juan@gmail", "sin correo", spaces,
 * double dots, or invalid TLDs.
 */
export function isStrictDeliverableEmail(raw?: string | null): boolean {
  const email = normalizeEmail(raw);
  if (!email || email.length > 254) return false;
  if (email.includes("..") || /\s/.test(email)) return false;

  const atIndex = email.indexOf("@");
  if (atIndex <= 0 || atIndex !== email.lastIndexOf("@")) return false;

  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (!local || local.length > 64 || !domain || domain.length > 253) return false;
  if (local.startsWith(".") || local.endsWith(".")) return false;
  if (domain.startsWith("-") || domain.endsWith("-")) return false;

  // Must have at least one dot in domain and a real alphabetic TLD (>= 2 chars)
  return /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email);
}
