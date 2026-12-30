import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { Resend } from "resend";
import { getContactTargetEmail } from "@/config/mailConfig";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { checkPersistentRateLimit, getClientIp } from "@/lib/rateLimit";
import { normalizeEmail } from "@/utils/emailValidation";
import { isValidEmail } from "@/utils/validators";

const CONTACT_RATE_LIMIT_MAX = 5;
const CONTACT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

type ContactBody = {
  name?: unknown;
  email?: unknown;
  category?: unknown;
  subject?: unknown;
  description?: unknown;
  website?: unknown;
};

function escapeHtml(str: string): string {
  return (str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rate = await checkPersistentRateLimit(
      `contact_${clientIp}`,
      CONTACT_RATE_LIMIT_MAX,
      CONTACT_RATE_LIMIT_WINDOW_MS
    );

    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: "Has enviado demasiados mensajes. Intenta de nuevo más tarde.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

    const body = (await req.json().catch(() => null)) as ContactBody | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { ok: false, error: "Solicitud inválida." },
        { status: 400 }
      );
    }

    // Silent honeypot trap for bots
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return NextResponse.json({ ok: true });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
    const email = normalizeEmail(rawEmail);
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "Duda general";
    const description = typeof body.description === "string" ? body.description.trim() : "";

    if (!name || name.length > 200) {
      return NextResponse.json(
        { ok: false, error: "Ingresa un nombre válido (máximo 200 caracteres)." },
        { status: 400 }
      );
    }
    if (!email || email.length > 254 || !isValidEmail(email)) {
      return NextResponse.json(
        { ok: false, error: "Ingresa un correo electrónico válido." },
        { status: 400 }
      );
    }
    if (!subject || subject.length > 200) {
      return NextResponse.json(
        { ok: false, error: "Ingresa un asunto válido (máximo 200 caracteres)." },
        { status: 400 }
      );
    }
    if (category.length > 80) {
      return NextResponse.json(
        { ok: false, error: "La categoría excede el límite permitido." },
        { status: 400 }
      );
    }
    if (description.length > 5000) {
      return NextResponse.json(
        { ok: false, error: "El mensaje no puede exceder los 5000 caracteres." },
        { status: 400 }
      );
    }

    const targetEmail = getContactTargetEmail();
    const emailSubject = `[Defpotec Contacto] ${subject}`;
    const emailText = `Nuevo mensaje de ${name} (${email})\nCategoría: ${category}\n\nMensaje:\n${description}`;

    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeCategory = escapeHtml(category);
    const safeSubject = escapeHtml(subject);
    const safeDescription = escapeHtml(description);

    const emailHtml = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 12px; background-color: #ffffff;">
        <div style="border-bottom: 3px solid #006828; padding-bottom: 12px; margin-bottom: 20px;">
          <h2 style="color: #006828; margin: 0;">DEFPOTEC MX - Contacto</h2>
        </div>
        <p style="font-size: 15px; color: #333;">Has recibido un nuevo mensaje desde el sitio web:</p>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
          <tr><td style="padding: 8px 0; color: #666; width: 120px;"><strong>Nombre:</strong></td><td style="color: #111;">${safeName}</td></tr>
          <tr><td style="padding: 8px 0; color: #666;"><strong>Correo:</strong></td><td style="color: #111;">${safeEmail}</td></tr>
          <tr><td style="padding: 8px 0; color: #666;"><strong>Categoría:</strong></td><td style="color: #111;">${safeCategory}</td></tr>
          <tr><td style="padding: 8px 0; color: #666;"><strong>Asunto:</strong></td><td style="color: #111;">${safeSubject}</td></tr>
        </table>
        <div style="background-color: #f9f9f9; padding: 15px; border-radius: 8px; border-left: 4px solid #006828;">
          <p style="margin: 0; font-size: 14px; color: #444; white-space: pre-wrap;">${safeDescription}</p>
        </div>
      </div>
    `;

    // 1. Save message in Firestore `mails` collection (structure expected by /admin/mensajes)
    const adminDb = getAdminDb();
    const mailRef = await adminDb.collection("mails").add({
      to: targetEmail,
      message: {
        subject: emailSubject,
        text: emailText,
        html: emailHtml,
      },
      template: {
        name: "Contact",
        data: {
          userName: name,
          userMail: email,
          category,
          subject,
          description,
          acceptTermsAndConditions: true,
        },
      },
      delivery: {
        state: "PENDING",
      },
      createdAt: FieldValue.serverTimestamp(),
    });

    // 2. Send notification email via Resend
    let emailSent = false;
    const apiKey = process.env.RESEND_API_KEY;
    if (apiKey) {
      try {
        const from =
          (process.env.RESEND_FROM_EMAIL || "").trim() ||
          "Defpotec MX <onboarding@resend.dev>";
        const resend = new Resend(apiKey);
        const { error } = await resend.emails.send({
          from,
          to: targetEmail,
          replyTo: email,
          subject: emailSubject,
          html: emailHtml,
          text: emailText,
        });

        if (error) {
          console.error("[api/contact] Resend error:", error);
          await mailRef
            .update({
              delivery: {
                state: "ERROR",
                error: error.message || "Error al enviar correo con Resend.",
                endTime: FieldValue.serverTimestamp(),
              },
            })
            .catch(() => {});
        } else {
          emailSent = true;
          await mailRef
            .update({
              delivery: {
                state: "SUCCESS",
                endTime: FieldValue.serverTimestamp(),
              },
            })
            .catch(() => {});
        }
      } catch (resendErr) {
        console.error("[api/contact] Unexpected Resend error:", resendErr);
        const errMsg =
          resendErr instanceof Error ? resendErr.message : "Error inesperado en Resend.";
        await mailRef
          .update({
            delivery: {
              state: "ERROR",
              error: errMsg,
              endTime: FieldValue.serverTimestamp(),
            },
          })
          .catch(() => {});
      }
    } else {
      console.warn("[api/contact] RESEND_API_KEY is not configured; message saved to Firestore only.");
    }

    return NextResponse.json({ ok: true, id: mailRef.id, emailSent });
  } catch (err: unknown) {
    console.error("[api/contact] Unexpected error:", err);
    return NextResponse.json(
      { ok: false, error: "Ocurrió un error al enviar tu mensaje. Intenta de nuevo." },
      { status: 500 }
    );
  }
}
