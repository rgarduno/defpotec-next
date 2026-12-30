import { randomInt } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { checkPersistentRateLimit, getClientIp } from "@/lib/rateLimit";
import { normalizeEmail } from "@/utils/emailValidation";
import { describeBooking } from "@/utils/timeSlots";
import { isValidEmail, isValidPhone } from "@/utils/validators";

const SLOT_COLLECTION = "slotReservations";
const FOLIO_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const FOLIO_LENGTH = 5;
const MAX_FOLIO_ATTEMPTS = 5;

const BOOK_RATE_LIMIT_MAX = 8;
const BOOK_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

type IncomingSlot = {
  dayTripId?: unknown;
  dayKey?: unknown;
  hour?: unknown;
};

type ValidSlot = {
  dayTripId: string;
  dayKey: string;
  hour: string;
};

type BookRequestBody = {
  dayTripId?: unknown;
  name?: unknown;
  cellphone?: unknown;
  phoneNumber?: unknown;
  email?: unknown;
  numberOfPatients?: unknown;
  slots?: unknown;
  hour?: unknown;
  hourEnd?: unknown;
  day?: unknown;
  month?: unknown;
  year?: unknown;
  campaignDate?: unknown;
  campaignTitle?: unknown;
  website?: unknown;
};

class BookingHttpError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function generateFolioCode(length = FOLIO_LENGTH): string {
  let result = "";
  for (let i = 0; i < length; i++) {
    result += FOLIO_ALPHABET.charAt(randomInt(0, FOLIO_ALPHABET.length));
  }
  return result;
}

function buildSlotDocId(slot: ValidSlot): string {
  return `${slot.dayTripId}_${slot.dayKey}_${slot.hour}`;
}

function parseDayKeyParts(dayKey: string): { day: number; month: number; year: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { day, month, year };
}

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rate = await checkPersistentRateLimit(
      `book_${clientIp}`,
      BOOK_RATE_LIMIT_MAX,
      BOOK_RATE_LIMIT_WINDOW_MS
    );

    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: "Demasiados intentos de registro. Intenta de nuevo en unos minutos.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

    const body = (await req.json().catch(() => null)) as BookRequestBody | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { ok: false, error: "Solicitud inválida." },
        { status: 400 }
      );
    }

    // Silent honeypot trap for bots
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return NextResponse.json({ ok: true, folioCode: "DF000", slotIds: [] });
    }

    const dayTripId = typeof body.dayTripId === "string" ? body.dayTripId.trim() : "";
    if (!dayTripId || dayTripId.length > 128 || dayTripId.includes("/")) {
      return NextResponse.json(
        { ok: false, error: "Campaña inválida o no especificada." },
        { status: 400 }
      );
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 200) {
      return NextResponse.json(
        { ok: false, error: "Ingresa un nombre válido (máximo 200 caracteres)." },
        { status: 400 }
      );
    }

    const rawPhone =
      typeof body.cellphone === "string"
        ? body.cellphone
        : typeof body.phoneNumber === "string"
          ? body.phoneNumber
          : "";
    const phoneDigits = rawPhone.replace(/\D/g, "");
    if (!isValidPhone(phoneDigits)) {
      return NextResponse.json(
        { ok: false, error: "El número de teléfono debe tener exactamente 10 dígitos." },
        { status: 400 }
      );
    }

    const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
    const email = rawEmail ? normalizeEmail(rawEmail) : "";
    if (email && (!isValidEmail(email) || email.length > 254)) {
      return NextResponse.json(
        { ok: false, error: "Ingresa un correo electrónico válido." },
        { status: 400 }
      );
    }

    const numberOfPatients = Number(body.numberOfPatients);
    if (numberOfPatients !== 1 && numberOfPatients !== 2) {
      return NextResponse.json(
        { ok: false, error: "El número de pacientes debe ser 1 o 2." },
        { status: 400 }
      );
    }

    const rawSlots = body.slots === undefined ? [] : body.slots;
    if (!Array.isArray(rawSlots)) {
      return NextResponse.json(
        { ok: false, error: "Formato de horarios inválido." },
        { status: 400 }
      );
    }

    if (rawSlots.length > 2 || (rawSlots.length > 0 && rawSlots.length !== numberOfPatients)) {
      return NextResponse.json(
        {
          ok: false,
          error: "La cantidad de horarios seleccionados no coincide con el número de personas.",
        },
        { status: 400 }
      );
    }

    const slots: ValidSlot[] = [];
    const seenSlotIds = new Set<string>();
    for (const item of rawSlots as IncomingSlot[]) {
      if (!item || typeof item !== "object") {
        return NextResponse.json(
          { ok: false, error: "Horario seleccionado inválido." },
          { status: 400 }
        );
      }
      const slotDayTripId = typeof item.dayTripId === "string" ? item.dayTripId.trim() : "";
      const dayKey = typeof item.dayKey === "string" ? item.dayKey.trim() : "";
      const hour = typeof item.hour === "string" ? item.hour.trim() : "";

      if (slotDayTripId !== dayTripId) {
        return NextResponse.json(
          { ok: false, error: "El horario no corresponde a la campaña seleccionada." },
          { status: 400 }
        );
      }
      if (dayKey && !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
        return NextResponse.json(
          { ok: false, error: "Fecha de horario inválida." },
          { status: 400 }
        );
      }
      if (!/^\d{2}:\d{2}$/.test(hour)) {
        return NextResponse.json(
          { ok: false, error: "Hora seleccionada inválida." },
          { status: 400 }
        );
      }

      const validSlot: ValidSlot = { dayTripId, dayKey, hour };
      const id = buildSlotDocId(validSlot);
      if (seenSlotIds.has(id)) {
        return NextResponse.json(
          { ok: false, error: "Horarios duplicados en la solicitud." },
          { status: 400 }
        );
      }
      seenSlotIds.add(id);
      slots.push(validSlot);
    }

    const slotIds = slots.map(buildSlotDocId);
    const adminDb = getAdminDb();

    const result = await adminDb.runTransaction(async (tx) => {
      // 1. Read authoritative dayTrip
      const dayTripRef = adminDb.collection("dayTrip").doc(dayTripId);
      const dayTripSnap = await tx.get(dayTripRef);
      if (!dayTripSnap.exists) {
        throw new BookingHttpError("No se encontró la campaña seleccionada.", 404);
      }

      const dayTripData = dayTripSnap.data() || {};
      const status = typeof dayTripData.status === "string" ? dayTripData.status.trim().toLowerCase() : "";
      if (status !== "active") {
        throw new BookingHttpError("Esta campaña ya no está disponible para registro.", 400);
      }

      // 2. Read all requested slotReservations
      const slotRefs = slotIds.map((id) => adminDb.collection(SLOT_COLLECTION).doc(id));
      const slotSnaps = await Promise.all(slotRefs.map((ref) => tx.get(ref)));
      if (slotSnaps.some((snap) => snap.exists)) {
        throw new BookingHttpError(
          "Ese horario acaba de ser apartado. Elige otro horario disponible.",
          409,
          "SLOT_TAKEN"
        );
      }

      // 3. Generate a collision-proof folioCode (check inside transaction before any writes)
      let folioCode = "";
      let folioRef = adminDb.collection("folios").doc("placeholder");
      for (let attempt = 0; attempt < MAX_FOLIO_ATTEMPTS; attempt++) {
        const candidate = generateFolioCode(FOLIO_LENGTH);
        const candidateRef = adminDb.collection("folios").doc(candidate);
        const candidateSnap = await tx.get(candidateRef);
        if (!candidateSnap.exists) {
          folioCode = candidate;
          folioRef = candidateRef;
          break;
        }
      }

      if (!folioCode) {
        throw new BookingHttpError(
          "No se pudo generar un código de folio único. Intenta de nuevo.",
          500
        );
      }

      // 4. Derive authoritative campaign & schedule fields
      const campaignTitle =
        typeof dayTripData.title === "string" ? dayTripData.title : "";
      const campaignDate =
        typeof dayTripData.date === "string" ? dayTripData.date : "";
      const campaignState =
        typeof dayTripData.state === "string" ? dayTripData.state : "";

      const primaryHour =
        slots[0]?.hour || (typeof body.hour === "string" ? body.hour.trim() : "");
      const bookingInfo = primaryHour ? describeBooking(primaryHour, numberOfPatients) : null;
      const hours =
        slots.length > 0
          ? slots.map((s) => s.hour)
          : bookingInfo
            ? bookingInfo.hours
            : [];
      const hourEnd =
        bookingInfo?.endHour || (typeof body.hourEnd === "string" ? body.hourEnd.trim() : "");

      const appointmentDay = slots[0]?.dayKey || "";
      const parsedDay = appointmentDay ? parseDayKeyParts(appointmentDay) : null;

      const fallbackDay =
        typeof dayTripData.day === "number"
          ? dayTripData.day
          : campaignDate
            ? parseInt(campaignDate.split(" ")[0], 10) || ""
            : "";
      const fallbackMonth = typeof dayTripData.month === "number" ? dayTripData.month : "";
      const fallbackYear = typeof dayTripData.year === "number" ? dayTripData.year : "";

      const resolvedDay = parsedDay ? parsedDay.day : fallbackDay;
      const resolvedMonth = parsedDay ? parsedDay.month : fallbackMonth;
      const resolvedYear = parsedDay ? parsedDay.year : fallbackYear;

      const slotFields = {
        slotId: slotIds[0] || "",
        slotIds,
      };

      // 5. Atomic writes (slotReservations, folios, appointments — no legacy mails doc)
      slotRefs.forEach((ref, i) => {
        tx.set(ref, {
          dayTripId: slots[i].dayTripId,
          dayKey: slots[i].dayKey,
          hour: slots[i].hour,
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      tx.set(folioRef, {
        name,
        cellphone: phoneDigits,
        email,
        dayTrip: dayTripId,
        code: folioCode,
        hour: primaryHour,
        hours,
        hourEnd,
        day: resolvedDay,
        month: resolvedMonth,
        year: resolvedYear,
        campaignTitle,
        campaignDate,
        active: true,
        numberOfPatients,
        ...slotFields,
        createdAt: FieldValue.serverTimestamp(),
      });

      const appointmentRef = adminDb.collection("appointments").doc();
      tx.set(appointmentRef, {
        name,
        phoneNumber: phoneDigits,
        email,
        numberOfPatients,
        jornadaId: dayTripId,
        jornadaTitle: campaignTitle,
        jornadaDate: campaignDate,
        jornadaState: campaignState,
        hour: primaryHour,
        hours,
        hourEnd,
        appointmentDay,
        status: "pending",
        folioCode,
        ...slotFields,
        createdAt: FieldValue.serverTimestamp(),
      });

      return { folioCode, slotIds };
    });

    return NextResponse.json({
      ok: true,
      folioCode: result.folioCode,
      slotIds: result.slotIds,
    });
  } catch (err: unknown) {
    if (err instanceof BookingHttpError) {
      return NextResponse.json(
        {
          ok: false,
          ...(err.code ? { code: err.code } : {}),
          error: err.message,
        },
        { status: err.status }
      );
    }
    console.error("[api/book] Unexpected error:", err);
    return NextResponse.json(
      { ok: false, error: "Ocurrió un error al registrar tu cita. Intenta de nuevo." },
      { status: 500 }
    );
  }
}
