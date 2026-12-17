// Saves an appointment (appointments + folios + mails) and, when a time slot is
// given, reserves it atomically so a slot can only ever be booked once.
//
// Slot reservations live in their own collection with NO personal data
// (no name, phone or folio code), so the public booking form can read which
// hours are taken without exposing other patients' information.

import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  addDoc,
  type DocumentData,
} from "firebase/firestore";
import { db } from "@/firebase/config";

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

const isPermissionDenied = (e: unknown) =>
  typeof e === "object" && e !== null && (e as { code?: string }).code === "permission-denied";

export async function commitBooking(params: {
  /** One slot per person, back to back. Empty array = no slot lock. */
  slots: SlotRef[];
  folioCode: string;
  appointment: DocumentData;
  folio: DocumentData;
  mail: DocumentData;
}): Promise<void> {
  const { slots, folioCode, appointment, folio, mail } = params;
  const slotIds = slots.map(slotDocId);
  // `slotId` (first slot) kept for backwards compatibility.
  const slotFields = { slotId: slotIds[0] || "", slotIds };

  try {
    await runTransaction(db, async (tx) => {
      // All reads first (Firestore transaction rule), then all writes.
      const refs = slotIds.map((id) => doc(db, SLOT_COLLECTION, id));
      const snaps = await Promise.all(refs.map((r) => tx.get(r)));
      if (snaps.some((s) => s.exists())) throw new SlotTakenError();

      refs.forEach((ref, i) =>
        tx.set(ref, {
          dayTripId: slots[i].dayTripId,
          dayKey: slots[i].dayKey,
          hour: slots[i].hour,
          createdAt: serverTimestamp(),
        })
      );
      tx.set(doc(collection(db, "appointments")), { ...appointment, ...slotFields });
      tx.set(doc(db, "folios", folioCode), { ...folio, ...slotFields });
      tx.set(doc(collection(db, "mails")), mail);
    });
  } catch (e) {
    if (e instanceof SlotTakenError) throw e;

    // The security rules for `slotReservations` may block access.
    // Don't block patients from registering: save without the slot lock.
    if (slots.length && isPermissionDenied(e)) {
      console.warn(
        `[booking] No se pudo reservar el horario en "${SLOT_COLLECTION}" (permission-denied). ` +
          "Revisa las reglas de Firestore para activar el límite de 1 persona por horario."
      );
      await addDoc(collection(db, "appointments"), { ...appointment, slotId: "", slotIds: [] });
      await setDoc(doc(db, "folios", folioCode), { ...folio, slotId: "", slotIds: [] });
      await addDoc(collection(db, "mails"), mail);
      return;
    }
    throw e;
  }
}
