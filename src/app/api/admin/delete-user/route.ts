import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminDb,
  isMasterAdminEmail,
  verifyAdminRequest,
} from "@/lib/firebaseAdmin";
import { normalizeEmail } from "@/utils/emailValidation";

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyAdminRequest(req);
    if (!authResult.ok) return authResult.response;

    const { decoded } = authResult;
    const { userId, email } = (await req.json()) as {
      userId?: string;
      email?: string;
    };

    const rawUserId = typeof userId === "string" ? userId.trim() : "";
    let targetEmail = normalizeEmail(email);

    if (!rawUserId && !targetEmail) {
      return NextResponse.json({ error: "Se requiere userId o email." }, { status: 400 });
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();

    let targetUid = rawUserId;

    if (!targetUid && targetEmail) {
      try {
        const userRecord = await adminAuth.getUserByEmail(targetEmail);
        targetUid = userRecord.uid;
      } catch {
        console.warn("User not found in Auth by email:", targetEmail);
      }
    }

    if (targetUid && !targetEmail) {
      try {
        const userRecord = await adminAuth.getUser(targetUid);
        targetEmail = normalizeEmail(userRecord.email);
      } catch {
        // Fallback to Firestore user doc if not in Firebase Auth
        try {
          const userSnap = await adminDb.collection("users").doc(targetUid).get();
          if (userSnap.exists) {
            targetEmail = normalizeEmail(userSnap.data()?.email as string | undefined);
          }
        } catch {
          // Ignore lookup failure
        }
      }
    }

    // Prevent self-deletion
    const callerEmail = normalizeEmail(decoded.email);
    if (
      (targetUid && decoded.uid === targetUid) ||
      (targetEmail && callerEmail && targetEmail === callerEmail)
    ) {
      return NextResponse.json(
        { error: "No puedes eliminar tu propia cuenta de administrador." },
        { status: 403 }
      );
    }

    // Prevent deleting master admin accounts
    if (isMasterAdminEmail(targetEmail)) {
      return NextResponse.json(
        { error: "No está permitido eliminar una cuenta de administrador maestro." },
        { status: 403 }
      );
    }

    let deletedFromAuth = false;
    if (targetUid) {
      try {
        await adminAuth.deleteUser(targetUid);
        deletedFromAuth = true;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn("Could not delete user from Auth console:", message);
      }
    }

    if (targetUid) {
      try {
        await adminDb.collection("users").doc(targetUid).delete();
      } catch (e) {
        console.warn("Could not delete user doc from Firestore:", e);
      }
    }

    return NextResponse.json({
      success: true,
      deletedFromAuth,
      message: deletedFromAuth
        ? "Usuario eliminado al 100% de Firebase Auth y Base de Datos."
        : "Usuario eliminado de la Base de Datos.",
    });
  } catch (error: unknown) {
    console.error("Error in delete-user API route:", error);
    const message = error instanceof Error ? error.message : "Error al eliminar el usuario.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
