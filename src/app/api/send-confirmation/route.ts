import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { Resend } from "resend";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { checkPersistentRateLimit, getClientIp } from "@/lib/rateLimit";
import {
  buildAppointmentConfirmationEmail,
  type AppointmentEmailPayload,
} from "@/utils/emailTemplates";
import { normalizeEmail } from "@/utils/emailValidation";
import { dayKeyToLongLabel } from "@/utils/timeSlots";
import { isValidEmail } from "@/utils/validators";

type SendConfirmationBody = Partial<AppointmentEmailPayload> & {
  to: string;
  folioCode: string;
};

const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;

class ConfirmationError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function pickNonEmptyString(...values: unknown[]): string {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return "";
}

function buildDayLongLabelFromFolio(folioData: Record<string, unknown>, fallback?: string): string {
  const day = typeof folioData.day === "number" ? folioData.day : Number(folioData.day);
  const month = typeof folioData.month === "number" ? folioData.month : Number(folioData.month);
  const year = typeof folioData.year === "number" ? folioData.year : Number(folioData.year);
  if (
    Number.isInteger(day) &&
    Number.isInteger(month) &&
    Number.isInteger(year) &&
    year >= 2000 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31
  ) {
    const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const label = dayKeyToLongLabel(key);
    if (label) return label;
  }
  return typeof fallback === "string" ? fallback.trim() : "";
}

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rate = await checkPersistentRateLimit(
      `confirm_${clientIp}`,
      RATE_LIMIT_MAX,
      RATE_LIMIT_WINDOW_MS
    );

    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: "Demasiadas solicitudes. Intenta de nuevo en un minuto." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "RESEND_API_KEY no está configurada en el servidor." },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as SendConfirmationBody;
    const to = normalizeEmail(body.to);
    const folioCode = typeof body.folioCode === "string" ? body.folioCode.trim() : "";

    if (!to || !isValidEmail(to)) {
      return NextResponse.json({ ok: false, error: "Correo de destino inválido." }, { status: 400 });
    }
    if (!folioCode || folioCode.includes("/")) {
      return NextResponse.json(
        { ok: false, error: "Faltan datos requeridos (folioCode)." },
        { status: 400 }
      );
    }

    const adminDb = getAdminDb();
    const folioRef = adminDb.collection("folios").doc(folioCode);

    // Atomically verify folio ownership, read authoritative folio + dayTrip fields, and prevent replay
    const authoritativePayload = await adminDb.runTransaction<AppointmentEmailPayload>(async (tx) => {
      const folioSnap = await tx.get(folioRef);
      if (!folioSnap.exists) {
        throw new ConfirmationError("Folio no encontrado.", 404);
      }

      const folioData = (folioSnap.data() || {}) as Record<string, unknown>;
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

      const dayTripId =
        typeof folioData.dayTrip === "string" ? folioData.dayTrip.trim() : "";
      let dayTripData: Record<string, unknown> = {};
      if (dayTripId && !dayTripId.includes("/")) {
        const dayTripSnap = await tx.get(adminDb.collection("dayTrip").doc(dayTripId));
        if (dayTripSnap.exists) {
          dayTripData = (dayTripSnap.data() || {}) as Record<string, unknown>;
        }
      }

      tx.update(folioRef, {
        confirmationEmailSent: true,
        confirmationEmailSentAt: FieldValue.serverTimestamp(),
      });

      const resolvedName = pickNonEmptyString(folioData.name, body.name);
      if (!resolvedName) {
        throw new ConfirmationError("Faltan datos requeridos (name).", 400);
      }

      const rawPatients =
        typeof folioData.numberOfPatients === "number" && folioData.numberOfPatients > 0
          ? folioData.numberOfPatients
          : typeof body.numberOfPatients === "number" && body.numberOfPatients > 0
            ? body.numberOfPatients
            : 1;

      return {
        name: resolvedName,
        folioCode: folioSnap.id,
        campaignTitle: pickNonEmptyString(
          dayTripData.title,
          folioData.campaignTitle,
          body.campaignTitle,
          "Jornada por la Salud Visual"
        ),
        campaignDate: pickNonEmptyString(
          dayTripData.date,
          folioData.campaignDate,
          body.campaignDate
        ),
        place: pickNonEmptyString(dayTripData.place, body.place),
        address: pickNonEmptyString(dayTripData.address, body.address),
        municipality: pickNonEmptyString(dayTripData.municipality, body.municipality),
        state: pickNonEmptyString(dayTripData.state, body.state),
        mapsUrl: pickNonEmptyString(dayTripData.maps, body.mapsUrl),
        author: pickNonEmptyString(dayTripData.author, body.author),
        numberOfPatients: rawPatients,
        selectedHour: pickNonEmptyString(folioData.hour, body.selectedHour),
        dayLongLabel: buildDayLongLabelFromFolio(folioData, body.dayLongLabel),
      };
    });

    const from =
      (process.env.RESEND_FROM_EMAIL || "").trim() || "Defpotec MX <onboarding@resend.dev>";

    const { subject, html, text } = buildAppointmentConfirmationEmail(authoritativePayload);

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
