import { DEFAULT_SLOT_MINUTES, describeBooking, formatHourLabel, minutesToValue } from "./timeSlots";
import { EMAIL_PROMO_BANNER, buildBannerTrackingUrl } from "@/config/emailBannerConfig";

export type AppointmentEmailPayload = {
  name: string;
  folioCode: string;
  campaignTitle: string;
  campaignDate: string;
  place?: string;
  address?: string;
  municipality?: string;
  state?: string;
  mapsUrl?: string;
  author?: string;
  numberOfPatients: number;
  selectedHour: string; // "HH:MM"
  dayLongLabel?: string; // e.g. "miércoles 28 de octubre"
};

function escapeHtml(str: string): string {
  return (str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

/** Ensures the maps URL is safe (http/https), or builds a Google Maps search fallback from address. */
function resolveMapsHref(payload: AppointmentEmailPayload): string {
  const raw = (payload.mapsUrl || "").trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const queryParts = [payload.address, payload.place, payload.municipality, payload.state].filter(Boolean);
  if (!queryParts.length) return "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryParts.join(", "))}`;
}

export function buildAppointmentConfirmationEmail(payload: AppointmentEmailPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const safeName = escapeHtml(payload.name.trim());
  const safeFolio = escapeHtml(payload.folioCode.trim());
  const safeTitle = escapeHtml(payload.campaignTitle || "Jornada por la Salud Visual");
  const safeDate = escapeHtml(payload.campaignDate || "");
  const safePlace = escapeHtml(payload.place || "");
  const safeAddress = escapeHtml(payload.address || "");
  const safeState = escapeHtml([payload.municipality, payload.state].filter(Boolean).join(", "));
  const safeAuthor = escapeHtml(
    payload.author === "Guillermo Alfredo Osornio García" ? "Lic. Opt. Guillermo Osornio" : payload.author || ""
  );

  const people = Math.max(1, payload.numberOfPatients || 1);
  const booking = payload.selectedHour
    ? describeBooking(payload.selectedHour, people, payload.dayLongLabel || "")
    : null;

  const mapsHref = resolveMapsHref(payload);
  const locationDisplay = [safePlace, safeAddress].filter(Boolean).join(" — ") || safeState;

  const subject = `Tu Pase Digital Defpotec MX · Folio ${payload.folioCode}`;

  const turnsHtml =
    booking && booking.size > 1
      ? booking.hours
          .map((h, i) => {
            const startLbl = formatHourLabel(h);
            const endLbl = formatHourLabel(minutesToValue(toMinutes(h) + DEFAULT_SLOT_MINUTES));
            return `
              <tr>
                <td style="padding: 6px 0; font-size: 14px; color: #1f2937;">
                  <span style="display: inline-block; background-color: #006828; color: #ffffff; font-weight: 700; font-size: 11px; padding: 2px 8px; border-radius: 999px; margin-right: 8px;">${i + 1}ª persona</span>
                  <strong>${escapeHtml(startLbl)}</strong> a ${escapeHtml(endLbl)}
                </td>
              </tr>`;
          })
          .join("")
      : "";

  const scheduleBlockHtml = booking
    ? `
      <tr>
        <td style="padding: 0 28px 20px 28px;">
          <table width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px;">
            <tr>
              <td style="padding: 18px 20px;">
                <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #006828;">
                  🕐 Tu horario apartado
                </p>
                <p style="margin: 0 0 8px 0; font-size: 17px; font-weight: 700; color: #111827;">
                  ${escapeHtml(booking.slotText.charAt(0).toUpperCase() + booking.slotText.slice(1))}
                </p>
                ${
                  turnsHtml
                    ? `<table width="100%" cellspacing="0" cellpadding="0" border="0" style="margin: 6px 0 8px 0;">${turnsHtml}</table>`
                    : ""
                }
                <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #374151;">
                  ${escapeHtml(booking.friendly)}
                </p>
                <p style="margin: 8px 0 0 0; font-size: 12px; font-weight: 600; color: #006828;">
                  ⏰ Te recomendamos llegar 10 minutos antes.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>`
    : "";

  const mapsButtonHtml = mapsHref
    ? `
      <tr>
        <td align="center" style="padding: 4px 28px 24px 28px;">
          <a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer"
             style="display: inline-block; background-color: #006828; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 15px; padding: 14px 28px; border-radius: 10px;">
            📍 Cómo llegar (Google Maps)
          </a>
        </td>
      </tr>`
    : "";

  const bannerUrl = EMAIL_PROMO_BANNER.enabled ? buildBannerTrackingUrl(EMAIL_PROMO_BANNER) : "";
  const bannerLogoUrl =
    EMAIL_PROMO_BANNER.logoUrl && /^https?:\/\//i.test(EMAIL_PROMO_BANNER.logoUrl.trim())
      ? EMAIL_PROMO_BANNER.logoUrl.trim()
      : "";
  const promoBannerHtml =
    EMAIL_PROMO_BANNER.enabled && bannerUrl
      ? `
      <tr>
        <td style="padding: 0 28px 24px 28px;">
          <table width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top: 1px solid #e5e7eb; padding-top: 20px;">
            <tr>
              <td style="padding-top: 18px;">
                <table width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0f172a; border-radius: 14px; overflow: hidden; border: 1px solid #1e293b;">
                  <tr>
                    <td style="padding: 20px 22px;">
                      ${
                        bannerLogoUrl
                          ? `<p style="margin: 0 0 12px 0;">
                              <img src="${escapeHtml(bannerLogoUrl)}" alt="${escapeHtml(EMAIL_PROMO_BANNER.appName)}" height="28" style="display: block; height: 28px; width: auto; border: 0;" />
                            </p>`
                          : ""
                      }
                      <p style="margin: 0 0 8px 0;">
                        <span style="display: inline-block; background-color: rgba(56, 189, 248, 0.14); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); font-size: 10px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase; padding: 3px 9px; border-radius: 999px;">
                          📄 ${escapeHtml(EMAIL_PROMO_BANNER.eyebrow)}
                        </span>
                      </p>
                      <p style="margin: 0 0 6px 0; font-size: 16px; font-weight: 800; line-height: 1.35; color: #ffffff;">
                        ${escapeHtml(EMAIL_PROMO_BANNER.headline)}
                      </p>
                      <p style="margin: 0 0 14px 0; font-size: 13px; line-height: 1.55; color: #cbd5e1;">
                        ${escapeHtml(EMAIL_PROMO_BANNER.description)}
                      </p>
                      ${
                        EMAIL_PROMO_BANNER.promoCode
                          ? `<p style="margin: 0 0 14px 0; font-size: 12px; color: #94a3b8;">
                              Usa el código: <strong style="color: #38bdf8; font-family: 'Courier New', Courier, monospace; letter-spacing: 1px;">${escapeHtml(EMAIL_PROMO_BANNER.promoCode)}</strong>
                            </p>`
                          : ""
                      }
                      <a href="${escapeHtml(bannerUrl)}" target="_blank" rel="noopener noreferrer"
                         style="display: inline-block; background-color: #ffffff; color: #0f172a; text-decoration: none; font-weight: 700; font-size: 13px; padding: 10px 18px; border-radius: 8px;">
                        ${escapeHtml(EMAIL_PROMO_BANNER.ctaLabel)}
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;">
  <table width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f4f6" style="padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 580px; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e5e7eb;">
          <!-- Brand Header -->
          <tr>
            <td style="background-color: #0a0a0a; padding: 24px 28px; text-align: center; border-bottom: 4px solid #006828;">
              <div style="display: inline-block;">
                <div style="height: 3px; background-color: #006828; margin-bottom: 6px;"></div>
                <span style="font-size: 22px; font-weight: 900; letter-spacing: 3px; color: #ffffff;">DEFPOTEC MX</span>
                <div style="height: 3px; background-color: #9B0000; margin-top: 6px;"></div>
              </div>
              <p style="margin: 10px 0 0 0; font-size: 13px; color: #9ca3af;">Confirmación de Cita · Pase Digital</p>
            </td>
          </tr>

          <!-- Greeting -->
          <tr>
            <td style="padding: 26px 28px 16px 28px;">
              <p style="margin: 0 0 8px 0; font-size: 18px; font-weight: 700; color: #111827;">
                Hola ${safeName},
              </p>
              <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #4b5563;">
                Tu lugar ha quedado apartado con éxito. Presenta el siguiente código de folio al llegar a tu consulta:
              </p>
            </td>
          </tr>

          <!-- Folio Card -->
          <tr>
            <td style="padding: 0 28px 20px 28px;">
              <table width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0a0a0a; border: 2px dashed #006828; border-radius: 14px;">
                <tr>
                  <td style="padding: 20px; text-align: center;">
                    <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: #9ca3af;">
                      Código de Folio
                    </p>
                    <p style="margin: 0; font-size: 34px; font-weight: 900; letter-spacing: 6px; color: #4ade80; font-family: 'Courier New', Courier, monospace;">
                      ${safeFolio}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Time Slot Block -->
          ${scheduleBlockHtml}

          <!-- Campaign Details -->
          <tr>
            <td style="padding: 0 28px 20px 28px;">
              <table width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 12px;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <p style="margin: 0 0 12px 0; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #6b7280;">
                      Detalles de la Jornada
                    </p>
                    <table width="100%" cellspacing="0" cellpadding="0" border="0" style="font-size: 14px; color: #1f2937;">
                      <tr>
                        <td style="padding: 5px 0; color: #6b7280; width: 130px; vertical-align: top;">Campaña:</td>
                        <td style="padding: 5px 0; font-weight: 600;">${safeTitle}</td>
                      </tr>
                      ${
                        safeDate
                          ? `<tr>
                              <td style="padding: 5px 0; color: #6b7280; vertical-align: top;">Fecha:</td>
                              <td style="padding: 5px 0; font-weight: 600;">${safeDate}</td>
                            </tr>`
                          : ""
                      }
                      <tr>
                        <td style="padding: 5px 0; color: #6b7280; vertical-align: top;">Personas:</td>
                        <td style="padding: 5px 0; font-weight: 600;">${people} ${people === 1 ? "persona" : "personas"}</td>
                      </tr>
                      ${
                        locationDisplay
                          ? `<tr>
                              <td style="padding: 5px 0; color: #6b7280; vertical-align: top;">Dirección:</td>
                              <td style="padding: 5px 0; font-weight: 600;">${locationDisplay}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safeState && locationDisplay !== safeState
                          ? `<tr>
                              <td style="padding: 5px 0; color: #6b7280; vertical-align: top;">Ubicación:</td>
                              <td style="padding: 5px 0;">${safeState}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safeAuthor
                          ? `<tr>
                              <td style="padding: 5px 0; color: #6b7280; vertical-align: top;">Responsable:</td>
                              <td style="padding: 5px 0;">${safeAuthor}</td>
                            </tr>`
                          : ""
                      }
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Google Maps CTA -->
          ${mapsButtonHtml}

          <!-- Discreet Partner Promo Banner -->
          ${promoBannerHtml}

          <!-- Footer -->
          <tr>
            <td style="background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 18px 28px; text-align: center;">
              <p style="margin: 0 0 4px 0; font-size: 12px; color: #6b7280;">
                ¿Tienes dudas? Escríbenos por WhatsApp al <strong>55 2897 3384</strong>
              </p>
              <p style="margin: 0; font-size: 11px; color: #9ca3af;">
                © ${new Date().getFullYear()} DEFPOTEC MX · Salud Visual para Todos
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `DEFPOTEC MX - Confirmación de Cita`,
    ``,
    `Hola ${payload.name.trim()},`,
    `Tu lugar ha quedado apartado con éxito. Presenta este código al llegar:`,
    ``,
    `CÓDIGO DE FOLIO: ${payload.folioCode}`,
    booking ? `TU HORARIO: ${booking.slotText}` : "",
    booking ? booking.friendly : "",
    `Te recomendamos llegar 10 minutos antes.`,
    ``,
    `Campaña: ${payload.campaignTitle || "Jornada por la Salud Visual"}`,
    payload.campaignDate ? `Fecha: ${payload.campaignDate}` : "",
    `Personas: ${people}`,
    payload.place || payload.address
      ? `Dirección: ${[payload.place, payload.address, payload.municipality, payload.state].filter(Boolean).join(", ")}`
      : "",
    mapsHref ? `Cómo llegar (Google Maps): ${mapsHref}` : "",
  ].filter((line, idx, arr) => line !== "" || (idx > 0 && arr[idx - 1] !== ""));

  return {
    subject,
    text: textLines.join("\n"),
    html,
  };
}
