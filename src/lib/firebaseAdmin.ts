import { createRequire } from "module";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import type { App } from "firebase-admin/app";
import type { Auth, DecodedIdToken } from "firebase-admin/auth";
import type { FieldValue as AdminFieldValue, Firestore } from "firebase-admin/firestore";
import { normalizeEmail } from "@/utils/emailValidation";

// Load firebase-admin at runtime from the project's node_modules via Node's
// createRequire so Next.js 16 Turbopack never rewrites it to a hashed
// `.next/node_modules/firebase-admin-<hash>` symlink (which Firebase Hosting
// Web Frameworks does not preserve when packaging Cloud Functions).
function loadFirebaseAdminModule<T>(subpath: string): T {
  const pkgJsonPath = path.join(process.cwd(), "package.json");
  const runtimeRequire = createRequire(pkgJsonPath);
  return runtimeRequire(`firebase-admin/${subpath}`) as T;
}

const getAppModule = () =>
  loadFirebaseAdminModule<typeof import("firebase-admin/app")>("app");
const getAuthModule = () =>
  loadFirebaseAdminModule<typeof import("firebase-admin/auth")>("auth");
const getFirestoreModule = () =>
  loadFirebaseAdminModule<typeof import("firebase-admin/firestore")>("firestore");

export const FieldValue: typeof AdminFieldValue = new Proxy(
  {} as typeof AdminFieldValue,
  {
    get(_target, prop, receiver) {
      const realFieldValue = getFirestoreModule().FieldValue;
      const value = Reflect.get(realFieldValue, prop, receiver);
      return typeof value === "function" ? value.bind(realFieldValue) : value;
    },
  }
);

export const MASTER_ADMIN_EMAILS = [
  "lx.garduno@gmail.com",
  "alosgar@gmail.com",
] as const;

export function isMasterAdminEmail(email?: string | null): boolean {
  const normalized = normalizeEmail(email);
  return (MASTER_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

let cachedApp: App | null = null;

function getAdminApp(): App {
  if (cachedApp) return cachedApp;

  const { cert, getApps, initializeApp } = getAppModule();
  const existingApps = getApps();
  if (existingApps.length > 0) {
    cachedApp = existingApps[0];
    return cachedApp;
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "defpotec-3bd15";
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (clientEmail && privateKey) {
    cachedApp = initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
  } else {
    cachedApp = initializeApp({ projectId });
  }

  return cachedApp;
}

export function getAdminAuth(): Auth {
  return getAuthModule().getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  return getFirestoreModule().getFirestore(getAdminApp());
}

export type AuthVerificationResult =
  | {
      ok: true;
      decoded: DecodedIdToken;
    }
  | {
      ok: false;
      status: 401 | 403;
      error: string;
      response: NextResponse;
    };

function extractBearerToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function verifyUserRequest(req: NextRequest): Promise<AuthVerificationResult> {
  const token = extractBearerToken(req);
  if (!token) {
    const error = "No autorizado. Se requiere token de autenticación.";
    return {
      ok: false,
      status: 401,
      error,
      response: NextResponse.json({ ok: false, error }, { status: 401 }),
    };
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    return { ok: true, decoded };
  } catch (err) {
    console.warn("[firebaseAdmin] Invalid or expired ID token:", err);
    const error = "Sesión inválida o expirada. Inicia sesión nuevamente.";
    return {
      ok: false,
      status: 401,
      error,
      response: NextResponse.json({ ok: false, error }, { status: 401 }),
    };
  }
}

export async function verifyAdminRequest(req: NextRequest): Promise<AuthVerificationResult> {
  const userResult = await verifyUserRequest(req);
  if (!userResult.ok) return userResult;

  const { decoded } = userResult;

  // 1. Firebase Auth Custom Claim: admin === true
  if (decoded.admin === true) {
    return { ok: true, decoded };
  }

  // 2. Master admin allowlist
  if (isMasterAdminEmail(decoded.email)) {
    return { ok: true, decoded };
  }

  // 3. Active admin document in users/{uid}
  try {
    const userDoc = await getAdminDb().collection("users").doc(decoded.uid).get();
    if (userDoc.exists) {
      const data = userDoc.data();
      const role = typeof data?.userRole === "string" ? data.userRole.toLowerCase() : "";
      if (role === "admin" && data?.active !== false) {
        return { ok: true, decoded };
      }
    }
  } catch (err) {
    console.error("[firebaseAdmin] Error checking admin user document:", err);
  }

  const error = "Acceso denegado. Se requieren permisos de administrador.";
  return {
    ok: false,
    status: 403,
    error,
    response: NextResponse.json({ ok: false, error }, { status: 403 }),
  };
}
