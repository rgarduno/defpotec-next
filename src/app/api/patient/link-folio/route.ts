import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, verifyUserRequest } from "@/lib/firebaseAdmin";
import { checkPersistentRateLimit } from "@/lib/rateLimit";
import { normalizeEmail } from "@/utils/emailValidation";

const LINK_FOLIO_PER_CODE_MAX = 5;
const LINK_FOLIO_PER_UID_MAX = 15;
const LINK_FOLIO_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function digitsOnly(value?: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value).replace(/\D/g, "")
    : "";
}

function matchesCellphone(providedDigits: string, registeredDigits: string): boolean {
  if (providedDigits.length < 4 || registeredDigits.length < 4) return false;
  if (providedDigits === registeredDigits) return true;
  if (providedDigits.length === 4 && registeredDigits.endsWith(providedDigits)) return true;
  // Also handle 10-digit Mexican numbers with/without country code prefix (e.g., 52)
  if (
    providedDigits.length >= 10 &&
    registeredDigits.length >= 10 &&
    providedDigits.slice(-10) === registeredDigits.slice(-10)
  ) {
    return true;
  }
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyUserRequest(req);
    if (!authResult.ok) return authResult.response;

    const { decoded } = authResult;
    const userEmail = normalizeEmail(decoded.email);
    if (!userEmail) {
      return NextResponse.json(
        { ok: false, error: "Tu cuenta no tiene un correo electrónico asociado." },
        { status: 400 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      folioCode?: string;
      cellphone?: string;
    };

    const rawFolio = typeof body.folioCode === "string" ? body.folioCode.trim() : "";
    const normalizedFolio = rawFolio.toUpperCase();
    const providedDigits = digitsOnly(body.cellphone);

    if (!normalizedFolio) {
      return NextResponse.json(
        { ok: false, error: "Ingresa el código de tu folio." },
        { status: 400 }
      );
    }

    if (providedDigits.length < 4) {
      return NextResponse.json(
        {
          ok: false,
          error: "Ingresa el teléfono registrado en tu cita o sus últimos 4 dígitos.",
        },
        { status: 400 }
      );
    }

    const [perFolioRate, perUidRate] = await Promise.all([
      checkPersistentRateLimit(
        `link_${decoded.uid}_${normalizedFolio}`,
        LINK_FOLIO_PER_CODE_MAX,
        LINK_FOLIO_WINDOW_MS
      ),
      checkPersistentRateLimit(
        `link_uid_${decoded.uid}`,
        LINK_FOLIO_PER_UID_MAX,
        LINK_FOLIO_WINDOW_MS
      ),
    ]);

    if (!perFolioRate.allowed || !perUidRate.allowed) {
      const retryAfterSeconds = Math.max(
        perFolioRate.retryAfterSeconds,
        perUidRate.retryAfterSeconds
      );
      return NextResponse.json(
        {
          ok: false,
          error:
            "Demasiados intentos para vincular folios. Espera unos minutos antes de volver a intentar.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      );
    }

    const adminDb = getAdminDb();
    let folioRef = adminDb.collection("folios").doc(normalizedFolio);
    let folioSnap = await folioRef.get();

    // Fallback to raw case if a legacy folio document ID wasn't uppercased
    if (!folioSnap.exists && rawFolio !== normalizedFolio) {
      folioRef = adminDb.collection("folios").doc(rawFolio);
      folioSnap = await folioRef.get();
    }

    if (!folioSnap.exists) {
      return NextResponse.json(
        { ok: false, error: "Folio no encontrado. Verifica el código." },
        { status: 404 }
      );
    }

    const folioData = folioSnap.data() || {};
    const existingEmail = normalizeEmail(folioData.email as string | undefined);

    if (existingEmail && existingEmail !== userEmail) {
      return NextResponse.json(
        { ok: false, error: "Este folio ya está vinculado a otra cuenta de correo." },
        { status: 403 }
      );
    }

    const registeredDigits = digitsOnly(
      folioData.cellphone ?? folioData.phone ?? folioData.phoneNumber
    );

    if (!matchesCellphone(providedDigits, registeredDigits)) {
      return NextResponse.json(
        {
          ok: false,
          error: "El teléfono proporcionado no coincide con el registrado en este folio.",
        },
        { status: 403 }
      );
    }

    const matchedCode = folioSnap.id;

    // Update folio email + all matching appointments atomically in a batch
    const appointmentsSnap = await adminDb
      .collection("appointments")
      .where("folioCode", "==", matchedCode)
      .get();

    const batch = adminDb.batch();
    batch.update(folioRef, {
      email: userEmail,
      linkedUid: decoded.uid,
      linkedAt: FieldValue.serverTimestamp(),
    });

    appointmentsSnap.forEach((docSnap) => {
      batch.update(docSnap.ref, { email: userEmail });
    });

    await batch.commit();

    return NextResponse.json({
      ok: true,
      folioCode: matchedCode,
      email: userEmail,
      updatedAppointments: appointmentsSnap.size,
    });
  } catch (err: unknown) {
    console.error("[patient/link-folio] Error:", err);
    const message = err instanceof Error ? err.message : "Error al vincular el folio.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
