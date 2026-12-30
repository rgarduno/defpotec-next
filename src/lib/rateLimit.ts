import { NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";

export const RATE_LIMITS_COLLECTION = "rateLimits";

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/**
 * Extracts the best-effort client IP address from standard proxy headers.
 */
export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function sanitizeRateLimitKey(key: string): string {
  const cleaned = key
    .trim()
    .replace(/[^a-zA-Z0-9._:-]/g, "_")
    .replace(/^\.+/, "_")
    .slice(0, 180);
  return cleaned || "default";
}

/**
 * Persistent Firestore-backed fixed-window rate limiter using a transaction
 * on `rateLimits/{sanitizedKey}`.
 */
export async function checkPersistentRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<RateLimitResult> {
  const limit = Math.max(1, Math.floor(maxRequests));
  const windowDuration = Math.max(1000, Math.floor(windowMs));
  const docId = sanitizeRateLimitKey(key);

  const adminDb = getAdminDb();
  const docRef = adminDb.collection(RATE_LIMITS_COLLECTION).doc(docId);

  return adminDb.runTransaction(async (tx) => {
    const now = Date.now();
    const snap = await tx.get(docRef);

    if (snap.exists) {
      const data = snap.data() || {};
      const count = typeof data.count === "number" ? data.count : 0;
      const resetAt = typeof data.resetAt === "number" ? data.resetAt : 0;

      if (resetAt > now) {
        if (count >= limit) {
          const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
          return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds,
          };
        }

        const nextCount = count + 1;
        tx.set(
          docRef,
          {
            count: nextCount,
            resetAt,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        return {
          allowed: true,
          remaining: Math.max(0, limit - nextCount),
          retryAfterSeconds: 0,
        };
      }
    }

    const resetAt = now + windowDuration;
    tx.set(docRef, {
      count: 1,
      resetAt,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: 0,
    };
  });
}
