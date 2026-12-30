import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { verifyUnsubscribeToken } from "@/lib/unsubscribeToken";
import {
  isStrictDeliverableEmail,
  normalizeEmail,
  UNSUBSCRIBED_COLLECTION,
} from "@/utils/emailValidation";

async function extractEmailAndToken(
  req: NextRequest
): Promise<{ email: string; token: string }> {
  let email = normalizeEmail(req.nextUrl.searchParams.get("email"));
  let token = (req.nextUrl.searchParams.get("token") || "").trim();

  if (email && token) {
    return { email, token };
  }

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as {
      email?: string;
      token?: string;
    };
    if (!email && body.email) email = normalizeEmail(body.email);
    if (!token && body.token) token = String(body.token).trim();
  } else if (contentType.includes("application/x-www-form-urlencoded")) {
    const text = await req.text().catch(() => "");
    const params = new URLSearchParams(text);
    if (!email) email = normalizeEmail(params.get("email"));
    if (!token) token = (params.get("token") || "").trim();
  }

  return { email, token };
}

/**
 * Unsubscribes an email from future campaign return notifications.
 * Supports both JSON calls from `/baja` and RFC 8058 One-Click POST from Gmail/Yahoo.
 * Requires a valid HMAC-SHA256 token matching the email.
 */
export async function POST(req: NextRequest) {
  try {
    const { email, token } = await extractEmailAndToken(req);
    if (!isStrictDeliverableEmail(email)) {
      return NextResponse.json({ ok: false, error: "Correo inválido." }, { status: 400 });
    }

    if (!verifyUnsubscribeToken(email, token)) {
      return NextResponse.json(
        { ok: false, error: "Enlace de baja inválido o expirado." },
        { status: 403 }
      );
    }

    const adminDb = getAdminDb();
    await adminDb.collection(UNSUBSCRIBED_COLLECTION).doc(email).set(
      {
        email,
        source: "unsubscribe_link",
        unsubscribedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return NextResponse.json({ ok: true, email });
  } catch (err: unknown) {
    console.error("[unsubscribe] POST error:", err);
    const message = err instanceof Error ? err.message : "Error al procesar la baja.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/** Re-subscribes an email if the user clicked unsubscribe by mistake (requires valid HMAC token). */
export async function DELETE(req: NextRequest) {
  try {
    const { email, token } = await extractEmailAndToken(req);
    if (!isStrictDeliverableEmail(email)) {
      return NextResponse.json({ ok: false, error: "Correo inválido." }, { status: 400 });
    }

    if (!verifyUnsubscribeToken(email, token)) {
      return NextResponse.json(
        { ok: false, error: "Enlace inválido o expirado." },
        { status: 403 }
      );
    }

    const adminDb = getAdminDb();
    await adminDb.collection(UNSUBSCRIBED_COLLECTION).doc(email).delete();
    return NextResponse.json({ ok: true, email });
  } catch (err: unknown) {
    console.error("[unsubscribe] DELETE error:", err);
    const message = err instanceof Error ? err.message : "Error al reactivar avisos.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
