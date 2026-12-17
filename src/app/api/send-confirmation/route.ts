import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { buildAppointmentConfirmationEmail, type AppointmentEmailPayload } from "@/utils/emailTemplates";
import { isValidEmail } from "@/utils/validators";

type SendConfirmationBody = AppointmentEmailPayload & {
  to: string;
};

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "RESEND_API_KEY no está configurada en el servidor." },
        { status: 503 }
      );
    }

    const body = (await req.json()) as SendConfirmationBody;
    const to = (body.to || "").trim();

    if (!to || !isValidEmail(to)) {
      return NextResponse.json({ ok: false, error: "Correo de destino inválido." }, { status: 400 });
    }
    if (!body.folioCode || !body.name) {
      return NextResponse.json(
        { ok: false, error: "Faltan datos requeridos (folioCode, name)." },
        { status: 400 }
      );
    }

    const from =
      (process.env.RESEND_FROM_EMAIL || "").trim() || "Defpotec MX <onboarding@resend.dev>";

    const { subject, html, text } = buildAppointmentConfirmationEmail(body);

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
      return NextResponse.json({ ok: false, error: error.message || "Error al enviar correo." }, { status: 502 });
    }

    return NextResponse.json({ ok: true, id: data?.id || null });
  } catch (err: unknown) {
    console.error("[send-confirmation] Unexpected error:", err);
    const message = err instanceof Error ? err.message : "Error inesperado al enviar correo.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
