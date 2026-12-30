import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { Resend } from "resend";
import { getAdminDb } from "@/lib/firebaseAdmin";
import {
  buildAppointmentConfirmationEmail,
  type AppointmentEmailPayload,
} from "@/utils/emailTemplates";
import { normalizeEmail } from "@/utils/emailValidation";
import { isValidEmail } from "@/utils/validators";

type SendConfirmationBody = AppointmentEmailPayload & {
  to: string;
};

// Lightweight in-memory IP rate limiter: max 10 requests per 60 seconds per IP
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;
const ipRateLimitMap = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();

  // Opportunistic cleanup to keep map bounded
  if (ipRateLimitMap.size > 500) {
    for (const [key, entry] of ipRateLimitMap.entries()) {
      if (entry.resetAt <= now) ipRateLimitMap.delete(key);
    }
  }

  const existing = ipRateLimitMap.get(ip);
  if (!existing || existing.resetAt <= now) {
    ipRateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }

  if (existing.count >= RATE_LIMIT_MAX) {
    return false;
  }

  existing.count += 1;
  return true;
}

class ConfirmationError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(clientIp)) {
      return NextResponse.json(
        { ok: false, error: "Demasiadas solicitudes. Intenta de nuevo en un minuto." },
        { status: 429 }
      );
    }

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "RESEND_API_KEY no está configurada en el servidor." },
        { status: 503 }
      );
    }

    const body = (await req.json()) as SendConfirmationBody;
    const to = normalizeEmail(body.to);
    const folioCode = (body.folioCode || "").trim();

    if (!to || !isValidEmail(to)) {
      return NextResponse.json({ ok: false, error: "Correo de destino inválido." }, { status: 400 });
    }
    if (!folioCode || !body.name) {
      return NextResponse.json(
        { ok: false, error: "Faltan datos requeridos (folioCode, name)." },
        { status: 400 }
      );
    }

    const adminDb = getAdminDb();
    const folioRef = adminDb.collection("folios").doc(folioCode);

    // Atomically verify folio ownership + prevent replay before sending
    const verifiedFolioName = await adminDb.runTransaction(async (tx) => {
      const folioSnap = await tx.get(folioRef);
      if (!folioSnap.exists) {
        throw new ConfirmationError("Folio no encontrado.", 404);
      }

      const folioData = folioSnap.data() || {};
      const registeredEmail = normalizeEmail(folioData.email as string | undefined);
      if (!registeredEmail || registeredEmail !== to) {
        throw new ConfirmationError(
          "El correo electrónico no coincide con el folio registrado.",
          403
        );
      }

      if (folioData.confirmationEmailSent === true) {
        throw new ConfirmationError(
          "El correo de confirmación ya fue enviado para este folio.",
          409
        );
      }

      tx.update(folioRef, {
        confirmationEmailSent: true,
        confirmationEmailSentAt: FieldValue.serverTimestamp(),
      });

      return typeof folioData.name === "string" && folioData.name.trim()
        ? folioData.name.trim()
        : body.name.trim();
    });

    const from =
      (process.env.RESEND_FROM_EMAIL || "").trim() || "Defpotec MX <onboarding@resend.dev>";

    const { subject, html, text } = buildAppointmentConfirmationEmail({
      ...body,
      folioCode,
      name: verifiedFolioName,
    });

    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to,
      subject,
      html,
      text,
      replyTo: "contacto@defpotecmx.com",
    });

    if (error) {
      console.error("[send-confirmation] Resend error:", error);
      // Roll back the sent flag on provider failure so a retry is possible
      await folioRef.update({ confirmationEmailSent: false }).catch(() => {});
      return NextResponse.json(
        { ok: false, error: error.message || "Error al enviar correo." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, id: data?.id || null });
  } catch (err: unknown) {
    if (err instanceof ConfirmationError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error("[send-confirmation] Unexpected error:", err);
    const message = err instanceof Error ? err.message : "Error inesperado al enviar correo.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
