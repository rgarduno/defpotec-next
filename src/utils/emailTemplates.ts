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

export type PromoBannerRenderOverride = {
  forceEnabled?: boolean;
  logoSrcOverride?: string;
};

export function renderPromoBannerHtml(override?: PromoBannerRenderOverride): string {
  const isEnabled = override?.forceEnabled ?? EMAIL_PROMO_BANNER.enabled;
  const bannerUrl = isEnabled ? buildBannerTrackingUrl(EMAIL_PROMO_BANNER) : "";
  if (!isEnabled || !bannerUrl) return "";

  const overrideLogo = override?.logoSrcOverride?.trim();
  const bannerLogoUrl = overrideLogo
    ? overrideLogo
    : EMAIL_PROMO_BANNER.logoUrl && /^https?:\/\//i.test(EMAIL_PROMO_BANNER.logoUrl.trim())
      ? EMAIL_PROMO_BANNER.logoUrl.trim()
      : "";

  const brandLockupHtml =
    EMAIL_PROMO_BANNER.appName === "AxioPDF"
      ? `<strong style="font-weight: 800;">Axio</strong><span style="font-weight: 400;">PDF</span>`
      : `<strong style="font-weight: 800;">${escapeHtml(EMAIL_PROMO_BANNER.appName)}</strong>`;

  return `
      <tr>
        <td class="email-pad" style="padding: 0 28px 24px 28px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top: 1px solid #e5e7eb; padding-top: 20px;">
            <tr>
              <td style="padding-top: 18px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0a1628; border-radius: 14px; overflow: hidden; border: 1px solid #1e293b;">
                  <tr>
                    <td style="padding: 20px 22px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom: 12px;">
                        <tr>
                          ${
                            bannerLogoUrl
                              ? `<td width="44" valign="middle" style="padding-right: 12px;">
                                  <img src="${escapeHtml(bannerLogoUrl)}" alt="" width="40" height="40" style="display: block; width: 40px; height: 40px; border-radius: 10px; border: 0;" />
                                </td>`
                              : ""
                          }
                          <td valign="middle">
                            <p style="margin: 0 0 4px 0; font-size: 16px; line-height: 1.1; color: #ffffff; letter-spacing: -0.3px;">
                              ${brandLockupHtml}
                            </p>
                            <span style="display: inline-block; background-color: rgba(0, 212, 255, 0.12); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); font-size: 10px; font-weight: 700; letter-spacing: 1.3px; text-transform: uppercase; padding: 2px 8px; border-radius: 999px;">
                              ${escapeHtml(EMAIL_PROMO_BANNER.eyebrow)}
                            </span>
                          </td>
                        </tr>
                      </table>
                      <p style="margin: 0 0 6px 0; font-size: 17px; font-weight: 800; line-height: 1.35; color: #ffffff;">
                        ${escapeHtml(EMAIL_PROMO_BANNER.headline)}
                      </p>
                      <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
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
                         style="display: inline-block; background-color: #635BFF; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 15px; padding: 14px 24px; border-radius: 10px;">
                        ${escapeHtml(EMAIL_PROMO_BANNER.ctaLabel)}
                      </a>
                      ${
                        EMAIL_PROMO_BANNER.trustLine
                          ? `<p style="margin: 12px 0 0 0; font-size: 12px; line-height: 1.4; color: #94a3b8;">
                              ${escapeHtml(EMAIL_PROMO_BANNER.trustLine)}
                            </p>`
                          : ""
                      }
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
}

export function buildAppointmentConfirmationEmail(
  payload: AppointmentEmailPayload,
  promoBannerOverride?: PromoBannerRenderOverride
): {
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
        <td class="email-pad" style="padding: 0 28px 20px 28px;">
          <table role="presentation" class="email-schedule" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px;">
            <tr>
              <td style="padding: 18px 20px;">
                <p class="email-accent" style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #006828;">
                  🕐 Tu horario apartado
                </p>
                <p class="email-heading" style="margin: 0 0 8px 0; font-size: 17px; font-weight: 700; color: #111827;">
                  ${escapeHtml(booking.slotText.charAt(0).toUpperCase() + booking.slotText.slice(1))}
                </p>
                ${
                  turnsHtml
                    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin: 6px 0 8px 0;">${turnsHtml}</table>`
                    : ""
                }
                <p class="email-body" style="margin: 0; font-size: 13px; line-height: 1.5; color: #374151;">
                  ${escapeHtml(booking.friendly)}
                </p>
                <p class="email-accent" style="margin: 8px 0 0 0; font-size: 12px; font-weight: 600; color: #006828;">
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
        <td align="center" class="email-pad" style="padding: 4px 28px 24px 28px;">
          <a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer"
             style="display: inline-block; background-color: #006828; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 15px; padding: 14px 28px; border-radius: 10px;">
            📍 Cómo llegar (Google Maps)
          </a>
        </td>
      </tr>`
    : "";

  const promoBannerHtml = renderPromoBannerHtml(promoBannerOverride);

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeHtml(subject)}</title>
  <style>
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    @media (prefers-color-scheme: dark) {
      .email-bg { background-color: #0a0a0a !important; }
      .email-card { background-color: #161616 !important; border-color: #262626 !important; }
      .email-heading { color: #f8fafc !important; }
      .email-body { color: #cbd5e1 !important; }
      .email-muted { color: #94a3b8 !important; }
      .email-surface { background-color: #1f1f1f !important; border-color: #2e2e2e !important; }
      .email-schedule { background-color: #072613 !important; border-color: #14532d !important; }
      .email-accent { color: #4ade80 !important; }
      .email-footer { background-color: #111111 !important; border-top-color: #262626 !important; }
      .email-footer-text { color: #cbd5e1 !important; }
      .email-link { color: #4ade80 !important; }
    }
    @media only screen and (max-width: 480px) {
      .email-outer { padding: 12px 6px !important; }
      .email-pad { padding-left: 16px !important; padding-right: 16px !important; }
      .email-folio { font-size: 24px !important; letter-spacing: 3px !important; }
    }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;">
  <table role="presentation" class="email-bg email-outer" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f4f6" style="padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" class="email-card" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 580px; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e5e7eb;">
          <!-- Brand Header -->
          <tr>
            <td class="email-pad" style="background-color: #0a0a0a; padding: 24px 28px; text-align: center; border-bottom: 4px solid #006828;">
              <div style="display: inline-block;">
                <div style="height: 3px; background-color: #006828; margin-bottom: 6px;"></div>
                <span style="font-size: 22px; font-weight: 900; letter-spacing: 3px; color: #ffffff;">DEFPOTEC MX</span>
                <div style="height: 3px; background-color: #9B0000; margin-top: 6px;"></div>
              </div>
              <p style="margin: 10px 0 0 0; font-size: 13px; color: #cbd5e1;">Confirmación de Cita · Pase Digital</p>
            </td>
          </tr>

          <!-- Greeting -->
          <tr>
            <td class="email-pad" style="padding: 26px 28px 16px 28px;">
              <p class="email-heading" style="margin: 0 0 8px 0; font-size: 18px; font-weight: 700; color: #111827;">
                Hola ${safeName},
              </p>
              <p class="email-body" style="margin: 0; font-size: 14px; line-height: 1.6; color: #4b5563;">
                Tu lugar ha quedado apartado con éxito. Presenta el siguiente código de folio al llegar a tu consulta:
              </p>
            </td>
          </tr>

          <!-- Folio Card -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 20px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0a0a0a; border: 2px dashed #006828; border-radius: 14px;">
                <tr>
                  <td style="padding: 20px; text-align: center;">
                    <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: #cbd5e1;">
                      Código de Folio
                    </p>
                    <p class="email-folio" style="margin: 0; font-size: 34px; font-weight: 900; letter-spacing: 6px; color: #4ade80; font-family: 'Courier New', Courier, monospace;">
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
            <td class="email-pad" style="padding: 0 28px 20px 28px;">
              <table role="presentation" class="email-surface" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 12px;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <p class="email-muted" style="margin: 0 0 12px 0; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #4b5563;">
                      Detalles de la Jornada
                    </p>
                    <table role="presentation" class="email-body" width="100%" cellspacing="0" cellpadding="0" border="0" style="font-size: 14px; color: #1f2937;">
                      <tr>
                        <td class="email-muted" style="padding: 5px 0; color: #4b5563; width: 130px; vertical-align: top;">Campaña:</td>
                        <td class="email-heading" style="padding: 5px 0; font-weight: 600;">${safeTitle}</td>
                      </tr>
                      ${
                        safeDate
                          ? `<tr>
                              <td class="email-muted" style="padding: 5px 0; color: #4b5563; vertical-align: top;">Fecha:</td>
                              <td class="email-heading" style="padding: 5px 0; font-weight: 600;">${safeDate}</td>
                            </tr>`
                          : ""
                      }
                      <tr>
                        <td class="email-muted" style="padding: 5px 0; color: #4b5563; vertical-align: top;">Personas:</td>
                        <td class="email-heading" style="padding: 5px 0; font-weight: 600;">${people} ${people === 1 ? "persona" : "personas"}</td>
                      </tr>
                      ${
                        locationDisplay
                          ? `<tr>
                              <td class="email-muted" style="padding: 5px 0; color: #4b5563; vertical-align: top;">Dirección:</td>
                              <td class="email-heading" style="padding: 5px 0; font-weight: 600;">${locationDisplay}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safeState && locationDisplay !== safeState
                          ? `<tr>
                              <td class="email-muted" style="padding: 5px 0; color: #4b5563; vertical-align: top;">Ubicación:</td>
                              <td class="email-body" style="padding: 5px 0;">${safeState}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safeAuthor
                          ? `<tr>
                              <td class="email-muted" style="padding: 5px 0; color: #4b5563; vertical-align: top;">Responsable:</td>
                              <td class="email-body" style="padding: 5px 0;">${safeAuthor}</td>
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
            <td class="email-footer email-pad" style="background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 18px 28px; text-align: center;">
              <p class="email-footer-text" style="margin: 0 0 6px 0; font-size: 12px; color: #4b5563;">
                ¿Tienes dudas? Escríbenos por WhatsApp al <a href="https://wa.me/525528973384" target="_blank" rel="noopener noreferrer" class="email-link" style="color: #006828; font-weight: 700; text-decoration: underline;">55 2897 3384</a>
              </p>
              <p class="email-footer-text" style="margin: 0; font-size: 12px; color: #4b5563;">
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

export type CampaignReturnEmailPayload = {
  recipientEmail: string;
  recipientName?: string;
  campaignId: string;
  campaignTitle: string;
  campaignDate: string;
  campaignEndDate?: string;
  time?: string;
  place?: string;
  address?: string;
  municipality?: string;
  state?: string;
  mapsUrl?: string;
  baseUrl?: string;
  unsubscribeToken?: string;
};

export function buildCampaignReturnEmail(
  payload: CampaignReturnEmailPayload,
  promoBannerOverride?: PromoBannerRenderOverride
): {
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
  unsubscribeApiUrl: string;
} {
  const baseUrl = (payload.baseUrl || "https://defpotecmx.com").replace(/\/+$/, "");
  const bookingUrl = `${baseUrl}/jornada/${encodeURIComponent(payload.campaignId)}`;
  const tokenParam = payload.unsubscribeToken
    ? `&token=${encodeURIComponent(payload.unsubscribeToken)}`
    : "";
  const unsubscribeUrl = `${baseUrl}/baja?email=${encodeURIComponent(payload.recipientEmail)}${tokenParam}`;
  const unsubscribeApiUrl = `${baseUrl}/api/unsubscribe?email=${encodeURIComponent(payload.recipientEmail)}${tokenParam}`;

  const rawLocation = payload.municipality || payload.place || payload.state || "tu ciudad";
  const dateDisplay =
    payload.campaignEndDate && payload.campaignEndDate !== payload.campaignDate
      ? `${payload.campaignDate} al ${payload.campaignEndDate}`
      : payload.campaignDate;

  const firstName = (payload.recipientName || "").trim().split(/\s+/)[0] || "";
  const greeting = firstName ? `Hola ${escapeHtml(firstName)},` : "¡Hola!";

  const safeLocation = escapeHtml(rawLocation);
  const safeTitle = escapeHtml(payload.campaignTitle || "Jornada por la Salud Visual");
  const safeDate = escapeHtml(dateDisplay || "");
  const safeTime = escapeHtml(payload.time || "");
  const safePlace = escapeHtml(payload.place || "");
  const safeAddress = escapeHtml(payload.address || "");
  const safeState = escapeHtml([payload.municipality, payload.state].filter(Boolean).join(", "));

  const mapsHref = resolveMapsHref({
    name: "",
    folioCode: "",
    campaignTitle: payload.campaignTitle,
    campaignDate: payload.campaignDate,
    place: payload.place,
    address: payload.address,
    municipality: payload.municipality,
    state: payload.state,
    mapsUrl: payload.mapsUrl,
    numberOfPatients: 1,
    selectedHour: "",
  });

  const subject = `¡Volvemos a ${rawLocation}! Aparta tu horario en Defpotec MX`;
  const promoBannerHtml = renderPromoBannerHtml(promoBannerOverride);

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeHtml(subject)}</title>
  <style>
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    @media (prefers-color-scheme: dark) {
      .email-bg { background-color: #0a0a0a !important; }
      .email-card { background-color: #161616 !important; border-color: #262626 !important; }
      .email-heading { color: #f8fafc !important; }
      .email-body { color: #cbd5e1 !important; }
      .email-muted { color: #94a3b8 !important; }
      .email-schedule { background-color: #072613 !important; border-color: #14532d !important; }
      .email-accent { color: #4ade80 !important; }
      .email-footer { background-color: #111111 !important; border-top-color: #262626 !important; }
      .email-footer-text { color: #cbd5e1 !important; }
      .email-link { color: #4ade80 !important; }
    }
    @media only screen and (max-width: 480px) {
      .email-outer { padding: 12px 6px !important; }
      .email-pad { padding-left: 16px !important; padding-right: 16px !important; }
    }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;">
  <table role="presentation" class="email-bg email-outer" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f4f6" style="padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" class="email-card" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 580px; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e5e7eb;">
          <!-- Brand Header -->
          <tr>
            <td class="email-pad" style="background-color: #0a0a0a; padding: 24px 28px; text-align: center; border-bottom: 4px solid #006828;">
              <div style="display: inline-block;">
                <div style="height: 3px; background-color: #006828; margin-bottom: 6px;"></div>
                <span style="font-size: 22px; font-weight: 900; letter-spacing: 3px; color: #ffffff;">DEFPOTEC MX</span>
                <div style="height: 3px; background-color: #9B0000; margin-top: 6px;"></div>
              </div>
              <p style="margin: 10px 0 0 0; font-size: 13px; color: #4ade80; font-weight: 600;">¡Regresamos a ${safeLocation}!</p>
            </td>
          </tr>

          <!-- Greeting & Message -->
          <tr>
            <td class="email-pad" style="padding: 26px 28px 18px 28px;">
              <p class="email-heading" style="margin: 0 0 10px 0; font-size: 18px; font-weight: 700; color: #111827;">
                ${greeting}
              </p>
              <p class="email-body" style="margin: 0 0 12px 0; font-size: 14px; line-height: 1.65; color: #374151;">
                Como ya nos visitaste anteriormente, queremos avisarte que <strong>regresamos a ${safePlace || safeLocation}</strong> con nuestra nueva Jornada de Salud Visual.
              </p>
              <p class="email-body" style="margin: 0; font-size: 14px; line-height: 1.65; color: #374151;">
                Es el momento ideal para revisar tu graduación, renovar tus lentes o traer a tu familia. Ahora puedes <strong>elegir tu horario exacto</strong> para que te atendamos sin esperas.
              </p>
            </td>
          </tr>

          <!-- Campaign Details Card -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 20px 28px;">
              <table role="presentation" class="email-schedule" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <p class="email-accent" style="margin: 0 0 10px 0; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #006828;">
                      📅 Próxima Jornada
                    </p>
                    <p class="email-heading" style="margin: 0 0 10px 0; font-size: 17px; font-weight: 800; color: #111827;">
                      ${safeTitle}
                    </p>
                    <table role="presentation" class="email-body" width="100%" cellspacing="0" cellpadding="0" border="0" style="font-size: 14px; color: #1f2937;">
                      ${
                        safeDate
                          ? `<tr>
                              <td class="email-muted" style="padding: 4px 0; color: #4b5563; width: 120px; vertical-align: top;">Fecha:</td>
                              <td class="email-heading" style="padding: 4px 0; font-weight: 700;">${safeDate}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safeTime
                          ? `<tr>
                              <td class="email-muted" style="padding: 4px 0; color: #4b5563; vertical-align: top;">Horario:</td>
                              <td class="email-heading" style="padding: 4px 0; font-weight: 600;">${safeTime}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safePlace
                          ? `<tr>
                              <td class="email-muted" style="padding: 4px 0; color: #4b5563; vertical-align: top;">Lugar:</td>
                              <td class="email-heading" style="padding: 4px 0; font-weight: 600;">${safePlace}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safeAddress
                          ? `<tr>
                              <td class="email-muted" style="padding: 4px 0; color: #4b5563; vertical-align: top;">Dirección:</td>
                              <td class="email-body" style="padding: 4px 0;">${safeAddress}</td>
                            </tr>`
                          : ""
                      }
                      ${
                        safeState
                          ? `<tr>
                              <td class="email-muted" style="padding: 4px 0; color: #4b5563; vertical-align: top;">Ubicación:</td>
                              <td class="email-body" style="padding: 4px 0;">${safeState}</td>
                            </tr>`
                          : ""
                      }
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Primary CTA -->
          <tr>
            <td align="center" class="email-pad" style="padding: 4px 28px 16px 28px;">
              <a href="${escapeHtml(bookingUrl)}" target="_blank" rel="noopener noreferrer"
                 style="display: inline-block; background-color: #006828; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 16px; padding: 15px 30px; border-radius: 10px;">
                📅 Apartar mi horario ahora →
              </a>
              ${
                mapsHref
                  ? `<p style="margin: 8px 0 0 0; font-size: 13px;">
                      <a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer" class="email-link" style="display: inline-block; padding: 10px 8px; color: #006828; font-weight: 600; text-decoration: underline;">
                        📍 Ver ubicación en Google Maps
                      </a>
                    </p>`
                  : ""
              }
            </td>
          </tr>

          <!-- Discreet Partner Promo Banner (controlled by EMAIL_PROMO_BANNER.enabled) -->
          ${promoBannerHtml}

          <!-- Footer + Unsubscribe -->
          <tr>
            <td class="email-footer email-pad" style="background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 18px 28px; text-align: center;">
              <p class="email-footer-text" style="margin: 0 0 6px 0; font-size: 12px; color: #4b5563;">
                ¿Tienes dudas? Escríbenos por WhatsApp al <a href="https://wa.me/525528973384" target="_blank" rel="noopener noreferrer" class="email-link" style="color: #006828; font-weight: 700; text-decoration: underline;">55 2897 3384</a>
              </p>
              <p class="email-footer-text" style="margin: 0 0 6px 0; font-size: 12px; color: #4b5563;">
                Recibiste este correo porque agendaste anteriormente una consulta visual con DEFPOTEC MX.
              </p>
              <p class="email-footer-text" style="margin: 0; font-size: 12px; color: #4b5563;">
                <a href="${escapeHtml(unsubscribeUrl)}" target="_blank" rel="noopener noreferrer" class="email-link" style="display: inline-block; padding: 10px 8px; color: #4b5563; text-decoration: underline;">
                  Dejar de recibir avisos de nuevas jornadas
                </a>
                &nbsp;·&nbsp; © ${new Date().getFullYear()} DEFPOTEC MX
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
    `DEFPOTEC MX - ¡Volvemos a ${rawLocation}!`,
    ``,
    firstName ? `Hola ${firstName},` : `¡Hola!`,
    `Como ya nos visitaste anteriormente, queremos avisarte que regresamos a ${payload.place || rawLocation} con nuestra nueva Jornada de Salud Visual.`,
    ``,
    `Campaña: ${payload.campaignTitle || "Jornada por la Salud Visual"}`,
    dateDisplay ? `Fecha: ${dateDisplay}` : "",
    payload.time ? `Horario: ${payload.time}` : "",
    payload.place ? `Lugar: ${payload.place}` : "",
    payload.address ? `Dirección: ${payload.address}` : "",
    ``,
    `Aparta tu horario aquí: ${bookingUrl}`,
    mapsHref ? `Cómo llegar: ${mapsHref}` : "",
    ``,
    `¿Ya no deseas recibir avisos de nuevas jornadas? Date de baja aquí: ${unsubscribeUrl}`,
  ].filter((line, idx, arr) => line !== "" || (idx > 0 && arr[idx - 1] !== ""));

  return {
    subject,
    text: textLines.join("\n"),
    html,
    unsubscribeUrl,
    unsubscribeApiUrl,
  };
}
