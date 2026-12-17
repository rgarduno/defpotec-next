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
  appName: "Tu Editor de PDF Web",
  // Optional: public HTTPS logo URL (PNG/JPG recommended for email clients)
  logoUrl: "",
  headline: "Edita, une y firma PDFs gratis desde tu celular",
  description:
    "¿Necesitas modificar un documento rápido? Edita, organiza o firma tus archivos PDF directo en el navegador — sin instalar apps y 100% gratis.",
  ctaLabel: "Probar gratis ahora →",
  // Replace with your real MVP domain when ready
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
