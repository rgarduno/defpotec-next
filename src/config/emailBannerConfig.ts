/**
 * Discreet partner/cross-promotion banner shown at the bottom of
 * appointment confirmation emails (below the primary appointment details).
 *
 * Set `enabled: false` before deploying to production until the final URL is ready.
 */
export type EmailPromoBannerConfig = {
  enabled: boolean;
  eyebrow: string;
  appName: string;
  logoUrl?: string;
  headline: string;
  description: string;
  ctaLabel: string;
  trustLine?: string;
  url: string;
  utm?: {
    source: string;
    medium: string;
    campaign: string;
  };
  promoCode?: string;
};

export const EMAIL_PROMO_BANNER: EmailPromoBannerConfig = {
  enabled: false,
  eyebrow: "Herramienta recomendada",
  appName: "AxioPDF",
  // Public HTTPS PNG served from defpotec-next/public/images/axiopdf-icon.png
  // (Gmail & Outlook block SVG images, so we use the 192x192 PNG version)
  logoUrl: "https://defpotecmx.com/images/axiopdf-icon.png",
  headline: "Firma y edita cualquier PDF en segundos",
  description:
    "Para documentos de trabajo, escuela o trámites. Úsalo al instante en tu navegador o en la app para Mac.",
  ctaLabel: "Probar gratis →",
  trustLine: "✓ Web y Mac · ✓ Sin tarjeta · ✓ Archivos privados",
  // Replace with your real Axio PDF domain when ready
  url: "https://defpotecmx.com",
  utm: {
    source: "defpotec",
    medium: "email_folio",
    campaign: "pase_digital",
  },
  // Optional: uncomment when you want to offer an exclusive coupon
  // promoCode: "DEFPOTEC20",
};

export function buildBannerTrackingUrl(config: EmailPromoBannerConfig): string {
  const raw = (config.url || "").trim();
  if (!/^https?:\/\//i.test(raw)) return "";
  if (!config.utm) return raw;
  try {
    const u = new URL(raw);
    u.searchParams.set("utm_source", config.utm.source);
    u.searchParams.set("utm_medium", config.utm.medium);
    u.searchParams.set("utm_campaign", config.utm.campaign);
    return u.toString();
  } catch {
    return raw;
  }
}
