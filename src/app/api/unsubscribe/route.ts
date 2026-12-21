import { NextRequest, NextResponse } from "next/server";
import { doc, setDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/firebase/config";
import {
  isStrictDeliverableEmail,
  normalizeEmail,
  UNSUBSCRIBED_COLLECTION,
} from "@/utils/emailValidation";

async function extractEmail(req: NextRequest): Promise<string> {
  const fromQuery = req.nextUrl.searchParams.get("email");
  if (fromQuery) return normalizeEmail(fromQuery);

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as { email?: string };
    return normalizeEmail(body.email);
  }
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const text = await req.text().catch(() => "");
    const params = new URLSearchParams(text);
    return normalizeEmail(params.get("email"));
  }
  return "";
}

/**
 * Unsubscribes an email from future campaign return notifications.
 * Supports both JSON calls from `/baja` and RFC 8058 One-Click POST from Gmail/Yahoo.
 */
export async function POST(req: NextRequest) {
  try {
    const email = await extractEmail(req);
    if (!isStrictDeliverableEmail(email)) {
      return NextResponse.json({ ok: false, error: "Correo inválido." }, { status: 400 });
    }

    await setDoc(doc(db, UNSUBSCRIBED_COLLECTION, email), {
      email,
      source: "unsubscribe_link",
      unsubscribedAt: serverTimestamp(),
    });

    return NextResponse.json({ ok: true, email });
  } catch (err: unknown) {
    console.error("[unsubscribe] POST error:", err);
    const message = err instanceof Error ? err.message : "Error al procesar la baja.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/** Re-subscribes an email if the user clicked unsubscribe by mistake. */
export async function DELETE(req: NextRequest) {
  try {
    const email = await extractEmail(req);
    if (!isStrictDeliverableEmail(email)) {
      return NextResponse.json({ ok: false, error: "Correo inválido." }, { status: 400 });
    }

    await deleteDoc(doc(db, UNSUBSCRIBED_COLLECTION, email));
    return NextResponse.json({ ok: true, email });
  } catch (err: unknown) {
    console.error("[unsubscribe] DELETE error:", err);
    const message = err instanceof Error ? err.message : "Error al reactivar avisos.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
