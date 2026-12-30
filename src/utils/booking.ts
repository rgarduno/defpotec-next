// Saves an appointment via POST /api/book (server-side atomic transaction across
// slotReservations, folios, and appointments with collision-proof folio codes).
//
// Slot reservations live in their own collection with NO personal data
// (no name, phone or folio code), so the public booking form can read which
// hours are taken without exposing other patients' information.

export const SLOT_COLLECTION = "slotReservations";

export type SlotRef = { dayTripId: string; dayKey: string; hour: string };

/** Doc id: "<dayTripId>_<YYYY-MM-DD>_<HH:MM>" (dayKey may be empty for legacy campaigns). */
export function slotDocId({ dayTripId, dayKey, hour }: SlotRef): string {
  return `${dayTripId}_${dayKey}_${hour}`;
}

/** Key used by the picker to look up taken slots inside one campaign. */
export function slotKey(dayKey: string, hour: string): string {
  return `${dayKey}_${hour}`;
}

export class SlotTakenError extends Error {
  constructor() {
    super("SLOT_TAKEN");
    this.name = "SlotTakenError";
  }
}

export type CommitBookingParams = {
  dayTripId: string;
  /** One slot per person, back to back. Empty array = no slot lock. */
  slots: SlotRef[];
  name: string;
  cellphone: string;
  email?: string;
  numberOfPatients: number;
  hour: string;
  hourEnd: string;
  day?: number | string;
  month?: number | string;
  year?: number | string;
  campaignDate?: string;
  campaignTitle?: string;
  website?: string;
};

export type CommitBookingResult = {
  folioCode: string;
  slotIds: string[];
};

export async function commitBooking(params: CommitBookingParams): Promise<CommitBookingResult> {
  const res = await fetch("/api/book", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: string;
    error?: string;
    folioCode?: string;
    slotIds?: string[];
  };

  if (res.status === 409 || data?.code === "SLOT_TAKEN") {
    throw new SlotTakenError();
  }

  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || "Error al registrar tu cita.");
  }

  if (!data?.folioCode) {
    throw new Error("No se recibió el código de folio del servidor.");
  }

  return {
    folioCode: data.folioCode,
    slotIds: Array.isArray(data.slotIds) ? data.slotIds : [],
  };
}
