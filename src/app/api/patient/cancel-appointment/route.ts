import { NextRequest, NextResponse } from "next/server";
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { getAdminDb, verifyUserRequest } from "@/lib/firebaseAdmin";
import { normalizeEmail } from "@/utils/emailValidation";

const SLOT_COLLECTION = "slotReservations";

class CancelHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function collectSlotIds(data: Record<string, unknown> | undefined, target: Set<string>) {
  if (!data) return;
  if (typeof data.slotId === "string" && data.slotId.trim()) {
    target.add(data.slotId.trim());
  }
  if (Array.isArray(data.slotIds)) {
    for (const s of data.slotIds) {
      if (typeof s === "string" && s.trim()) {
        target.add(s.trim());
      }
    }
  }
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
      appointmentId?: unknown;
      folioCode?: unknown;
    };

    const appointmentId =
      typeof body.appointmentId === "string" ? body.appointmentId.trim() : "";
    const rawFolioCode =
      typeof body.folioCode === "string" ? body.folioCode.trim() : "";
    const normalizedFolioCode = rawFolioCode.toUpperCase();

    if (!appointmentId && !normalizedFolioCode) {
      return NextResponse.json(
        { ok: false, error: "Se requiere el identificador de la cita o el código de folio." },
        { status: 400 }
      );
    }

    if (appointmentId.includes("/") || rawFolioCode.includes("/")) {
      return NextResponse.json(
        { ok: false, error: "Identificador inválido." },
        { status: 400 }
      );
    }

    const adminDb = getAdminDb();

    // 1. Pre-lookup appointment and/or folio to discover linked documents
    let resolvedFolioCode = normalizedFolioCode;
    let appointmentRef: DocumentReference | null = null;
    if (appointmentId) {
      appointmentRef = adminDb.collection("appointments").doc(appointmentId);
      const apptSnap = await appointmentRef.get();
      if (apptSnap.exists) {
        const apptData = apptSnap.data() || {};
        if (!resolvedFolioCode && typeof apptData.folioCode === "string" && apptData.folioCode.trim()) {
          resolvedFolioCode = apptData.folioCode.trim();
        }
      } else {
        appointmentRef = null;
      }
    }

    let folioRef: DocumentReference | null = null;
    if (resolvedFolioCode) {
      const candidateRef = adminDb.collection("folios").doc(resolvedFolioCode);
      const candidateSnap = await candidateRef.get();
      if (candidateSnap.exists) {
        folioRef = candidateRef;
      } else if (rawFolioCode && rawFolioCode !== resolvedFolioCode) {
        const legacyRef = adminDb.collection("folios").doc(rawFolioCode);
        const legacySnap = await legacyRef.get();
        if (legacySnap.exists) {
          folioRef = legacyRef;
          resolvedFolioCode = legacySnap.id;
        }
      }
    }

    // Find all appointments matching the folioCode (if known)
    const appointmentRefsMap = new Map<string, DocumentReference>();
    if (appointmentRef) {
      appointmentRefsMap.set(appointmentRef.id, appointmentRef);
    }
    if (resolvedFolioCode) {
      const matchingAppts = await adminDb
        .collection("appointments")
        .where("folioCode", "==", resolvedFolioCode)
        .get();
      matchingAppts.forEach((docSnap) => {
        appointmentRefsMap.set(docSnap.id, docSnap.ref);
      });
    }

    const appointmentRefs = Array.from(appointmentRefsMap.values());
    if (!folioRef && appointmentRefs.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No se encontró la cita o el folio especificado." },
        { status: 404 }
      );
    }

    // 2. Atomically verify ownership, cancellation state, update docs, and release slots
    const result = await adminDb.runTransaction(async (tx) => {
      const folioSnap = folioRef ? await tx.get(folioRef) : null;
      const apptSnaps = await Promise.all(appointmentRefs.map((ref) => tx.get(ref)));

      const existingApptSnaps = apptSnaps.filter((s) => s.exists);
      if ((!folioSnap || !folioSnap.exists) && existingApptSnaps.length === 0) {
        throw new CancelHttpError("No se encontró la cita o el folio especificado.", 404);
      }

      const folioData = folioSnap?.exists ? (folioSnap.data() as Record<string, unknown>) : undefined;

      // Ownership verification
      let verifiedOwner = false;
      if (folioData) {
        const folioEmail = normalizeEmail(folioData.email as string | undefined);
        if (folioEmail && folioEmail !== userEmail) {
          throw new CancelHttpError("No tienes permiso para cancelar esta cita.", 403);
        }
        if (folioEmail === userEmail) {
          verifiedOwner = true;
        }
      }

      for (const apptSnap of existingApptSnaps) {
        const apptData = (apptSnap.data() || {}) as Record<string, unknown>;
        const apptEmail = normalizeEmail(apptData.email as string | undefined);
        if (apptEmail && apptEmail !== userEmail) {
          throw new CancelHttpError("No tienes permiso para cancelar esta cita.", 403);
        }
        if (apptEmail === userEmail) {
          verifiedOwner = true;
        }
      }

      if (!verifiedOwner) {
        throw new CancelHttpError("No tienes permiso para cancelar esta cita.", 403);
      }

      // Already cancelled check
      if (folioData?.active === false) {
        throw new CancelHttpError("Esta cita ya fue cancelada anteriormente.", 409);
      }
      if (existingApptSnaps.some((s) => s.data()?.status === "cancelled")) {
        throw new CancelHttpError("Esta cita ya fue cancelada anteriormente.", 409);
      }

      // Collect all slot reservations to release
      const slotIdSet = new Set<string>();
      collectSlotIds(folioData, slotIdSet);
      for (const apptSnap of existingApptSnaps) {
        collectSlotIds(apptSnap.data() as Record<string, unknown> | undefined, slotIdSet);
      }

      const releasedSlots = Array.from(slotIdSet);

      // Perform atomic writes
      if (folioRef && folioSnap?.exists) {
        tx.update(folioRef, {
          active: false,
          cancelledAt: FieldValue.serverTimestamp(),
          cancelledBy: "patient",
        });
      }

      for (const apptSnap of existingApptSnaps) {
        tx.update(apptSnap.ref, {
          status: "cancelled",
          cancelledAt: FieldValue.serverTimestamp(),
        });
      }

      for (const slotId of releasedSlots) {
        tx.delete(adminDb.collection(SLOT_COLLECTION).doc(slotId));
      }

      const finalFolioCode =
        folioSnap?.id ||
        resolvedFolioCode ||
        (typeof existingApptSnaps[0]?.data()?.folioCode === "string"
          ? (existingApptSnaps[0].data()?.folioCode as string)
          : "");

      return { folioCode: finalFolioCode, releasedSlots };
    });

    return NextResponse.json({
      ok: true,
      folioCode: result.folioCode,
      releasedSlots: result.releasedSlots,
    });
  } catch (err: unknown) {
    if (err instanceof CancelHttpError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error("[patient/cancel-appointment] Error:", err);
    return NextResponse.json(
      { ok: false, error: "Error al cancelar la cita. Intenta de nuevo." },
      { status: 500 }
    );
  }
}
