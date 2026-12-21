import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { db } from "@/firebase/config";
import { buildCampaignReturnEmail } from "@/utils/emailTemplates";
import {
  DAILY_NOTIFY_LIMIT,
  EMAIL_QUOTA_COLLECTION,
  getTodayQuotaKey,
  isStrictDeliverableEmail,
  normalizeEmail,
  NOTIFICATION_LOGS_COLLECTION,
  UNSUBSCRIBED_COLLECTION,
} from "@/utils/emailValidation";

type RecipientInput = {
  email: string;
  name?: string;
};

type CampaignInput = {
  uuid: string;
  title: string;
  date: string;
  endDate?: string;
  time?: string;
  place?: string;
  address?: string;
  municipality?: string;
  state?: string;
  maps?: string;
};

type NotifyPatientsBody = {
  mode: "test" | "send";
  campaign: CampaignInput;
  testEmail?: string;
  testName?: string;
  recipients?: RecipientInput[];
  scopeLabel?: string;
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

    const body = (await req.json()) as NotifyPatientsBody;
    const { mode, campaign } = body;

    if (!campaign?.uuid || !campaign?.title) {
      return NextResponse.json(
        { ok: false, error: "Faltan datos de la campaña (uuid, title)." },
        { status: 400 }
      );
    }

    const from =
      (process.env.RESEND_FROM_EMAIL || "").trim() || "Defpotec MX <onboarding@resend.dev>";
    const resend = new Resend(apiKey);

    // 1. TEST MODE: send 1 preview email to the admin without touching logs
    if (mode === "test") {
      const target = normalizeEmail(body.testEmail);
      if (!isStrictDeliverableEmail(target)) {
        return NextResponse.json({ ok: false, error: "Correo de prueba inválido." }, { status: 400 });
      }

      const rendered = buildCampaignReturnEmail({
        recipientEmail: target,
        recipientName: body.testName || "Rafael (Prueba)",
        campaignId: campaign.uuid,
        campaignTitle: campaign.title,
        campaignDate: campaign.date || "",
        campaignEndDate: campaign.endDate || "",
        time: campaign.time || "",
        place: campaign.place || "",
        address: campaign.address || "",
        municipality: campaign.municipality || "",
        state: campaign.state || "",
        mapsUrl: campaign.maps || "",
      });

      const { data, error } = await resend.emails.send({
        from,
        to: target,
        subject: `[PRUEBA] ${rendered.subject}`,
        html: rendered.html,
        text: rendered.text,
        replyTo: "contacto@defpotecmx.com",
        headers: {
          "List-Unsubscribe": `<${rendered.unsubscribeApiUrl}>, <${rendered.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      });

      if (error) {
        return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
      }
      return NextResponse.json({ ok: true, mode: "test", id: data?.id || null, to: target });
    }

    // 2. SEND MODE: strict validation + deduplication + unsubscribe check + anti-duplicate log
    const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
    if (rawRecipients.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No hay destinatarios para enviar." },
        { status: 400 }
      );
    }

    // Load unsubscribed emails, already notified emails for this campaign, and today's quota in parallel
    const quotaKey = getTodayQuotaKey();
    const [unsubSnap, logSnap, quotaSnap] = await Promise.all([
      getDocs(collection(db, UNSUBSCRIBED_COLLECTION)),
      getDoc(doc(db, NOTIFICATION_LOGS_COLLECTION, campaign.uuid)),
      getDoc(doc(db, EMAIL_QUOTA_COLLECTION, quotaKey)),
    ]);

    const sentToday = quotaSnap.exists() ? Number(quotaSnap.data()?.notifySent || 0) : 0;
    const remainingQuotaToday = Math.max(0, DAILY_NOTIFY_LIMIT - sentToday);

    if (remainingQuotaToday === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: `Cupo diario de avisos completado (${sentToday}/${DAILY_NOTIFY_LIMIT}). Reservamos 30 correos diarios para confirmaciones de citas. Vuelve mañana para continuar sin repetir a nadie.`,
          sentToday,
          dailyLimit: DAILY_NOTIFY_LIMIT,
          remainingQuotaToday: 0,
        },
        { status: 429 }
      );
    }

    const unsubscribedSet = new Set<string>();
    unsubSnap.forEach((d) => {
      const e = normalizeEmail((d.data()?.email as string) || d.id);
      if (e) unsubscribedSet.add(e);
    });

    const alreadyNotifiedSet = new Set<string>();
    const existingList = logSnap.exists() ? (logSnap.data()?.notifiedEmails as string[] | undefined) : [];
    if (Array.isArray(existingList)) {
      existingList.forEach((e) => alreadyNotifiedSet.add(normalizeEmail(e)));
    }

    // Deduplicate & filter
    const uniqueValidMap = new Map<string, string>();
    let skippedInvalid = 0;
    let skippedDuplicate = 0;
    let skippedUnsubscribed = 0;
    let skippedAlreadyNotified = 0;

    for (const r of rawRecipients) {
      const cleaned = normalizeEmail(r?.email);
      if (!isStrictDeliverableEmail(cleaned)) {
        skippedInvalid++;
        continue;
      }
      if (uniqueValidMap.has(cleaned)) {
        skippedDuplicate++;
        continue;
      }
      if (unsubscribedSet.has(cleaned)) {
        skippedUnsubscribed++;
        continue;
      }
      if (alreadyNotifiedSet.has(cleaned)) {
        skippedAlreadyNotified++;
        continue;
      }
      uniqueValidMap.set(cleaned, (r?.name || "").trim());
    }

    const eligibleList = Array.from(uniqueValidMap.entries()).map(([email, name]) => ({
      email,
      name,
    }));

    if (eligibleList.length === 0) {
      return NextResponse.json({
        ok: true,
        sent: 0,
        skippedInvalid,
        skippedDuplicate,
        skippedUnsubscribed,
        skippedAlreadyNotified,
        remainingForLater: 0,
        message: "No quedaron correos elegibles tras aplicar los filtros de validación, duplicados y bajas.",
      });
    }

    // Cap batch at today's remaining safe daily quota (max 70/day)
    const batchToSend = eligibleList.slice(0, remainingQuotaToday);
    const remainingForLater = Math.max(0, eligibleList.length - batchToSend.length);

    const emailPayloads = batchToSend.map(({ email, name }) => {
      const rendered = buildCampaignReturnEmail({
        recipientEmail: email,
        recipientName: name,
        campaignId: campaign.uuid,
        campaignTitle: campaign.title,
        campaignDate: campaign.date || "",
        campaignEndDate: campaign.endDate || "",
        time: campaign.time || "",
        place: campaign.place || "",
        address: campaign.address || "",
        municipality: campaign.municipality || "",
        state: campaign.state || "",
        mapsUrl: campaign.maps || "",
      });

      return {
        from,
        to: email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        replyTo: "contacto@defpotecmx.com",
        headers: {
          "List-Unsubscribe": `<${rendered.unsubscribeApiUrl}>, <${rendered.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      };
    });

    const { data, error } = await resend.batch.send(emailPayloads);
    if (error) {
      console.error("[notify-patients] Resend batch error:", error);
      return NextResponse.json({ ok: false, error: error.message || "Error al enviar lote." }, { status: 502 });
    }

    const sentEmails = batchToSend.map((item) => item.email);

    // Record notified emails + increment today's quota in Firestore
    await Promise.all([
      setDoc(
        doc(db, NOTIFICATION_LOGS_COLLECTION, campaign.uuid),
        {
          campaignId: campaign.uuid,
          campaignTitle: campaign.title,
          place: campaign.place || "",
          municipality: campaign.municipality || "",
          state: campaign.state || "",
          lastScope: body.scopeLabel || "",
          lastSentAt: serverTimestamp(),
          notifiedEmails: arrayUnion(...sentEmails),
        },
        { merge: true }
      ),
      setDoc(
        doc(db, EMAIL_QUOTA_COLLECTION, quotaKey),
        {
          dateKey: quotaKey,
          notifySent: increment(sentEmails.length),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
    ]);

    const newSentToday = sentToday + sentEmails.length;

    return NextResponse.json({
      ok: true,
      sent: sentEmails.length,
      batchIdsCount: Array.isArray(data?.data) ? data.data.length : sentEmails.length,
      skippedInvalid,
      skippedDuplicate,
      skippedUnsubscribed,
      skippedAlreadyNotified,
      remainingForLater,
      sentToday: newSentToday,
      dailyLimit: DAILY_NOTIFY_LIMIT,
      remainingQuotaToday: Math.max(0, DAILY_NOTIFY_LIMIT - newSentToday),
    });
  } catch (err: unknown) {
    console.error("[notify-patients] Unexpected error:", err);
    const message = err instanceof Error ? err.message : "Error inesperado al notificar pacientes.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
