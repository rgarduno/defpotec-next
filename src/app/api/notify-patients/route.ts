import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { Resend } from "resend";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebaseAdmin";
import { signUnsubscribeToken } from "@/lib/unsubscribeToken";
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

const DAILY_TEST_LIMIT = 15;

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
    const authResult = await verifyAdminRequest(req);
    if (!authResult.ok) return authResult.response;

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

    const adminDb = getAdminDb();

    // Load authoritative campaign details from Firestore (dayTrip/{uuid}) when available
    // so arbitrary phishing text cannot be injected via the request body.
    const campaignDoc = await adminDb.collection("dayTrip").doc(campaign.uuid).get();
    const serverData = campaignDoc.exists ? campaignDoc.data() : null;

    const resolvedCampaign: CampaignInput = serverData
      ? {
          uuid: campaign.uuid,
          title: String(serverData.title || campaign.title),
          date: String(serverData.date || ""),
          endDate: String(serverData.endDate || ""),
          time: String(serverData.time || ""),
          place: String(serverData.place || ""),
          address: String(serverData.address || ""),
          municipality: String(serverData.municipality || ""),
          state: String(serverData.state || ""),
          maps: String(serverData.maps || ""),
        }
      : {
          uuid: campaign.uuid,
          title: campaign.title,
          date: campaign.date || "",
          endDate: campaign.endDate || "",
          time: campaign.time || "",
          place: campaign.place || "",
          address: campaign.address || "",
          municipality: campaign.municipality || "",
          state: campaign.state || "",
          maps: campaign.maps || "",
        };

    const from =
      (process.env.RESEND_FROM_EMAIL || "").trim() || "Defpotec MX <onboarding@resend.dev>";
    const resend = new Resend(apiKey);
    const quotaKey = getTodayQuotaKey();

    // 1. TEST MODE: send 1 preview email to the admin with a daily test cap
    if (mode === "test") {
      const target = normalizeEmail(body.testEmail);
      if (!isStrictDeliverableEmail(target)) {
        return NextResponse.json({ ok: false, error: "Correo de prueba inválido." }, { status: 400 });
      }

      const quotaRef = adminDb.collection(EMAIL_QUOTA_COLLECTION).doc(quotaKey);
      const quotaSnap = await quotaRef.get();
      const testSentToday = quotaSnap.exists ? Number(quotaSnap.data()?.testSent || 0) : 0;

      if (testSentToday >= DAILY_TEST_LIMIT) {
        return NextResponse.json(
          {
            ok: false,
            error: `Límite diario de correos de prueba alcanzado (${testSentToday}/${DAILY_TEST_LIMIT}). Intenta nuevamente mañana.`,
          },
          { status: 429 }
        );
      }

      const rendered = buildCampaignReturnEmail({
        recipientEmail: target,
        recipientName: body.testName || "Rafael (Prueba)",
        campaignId: resolvedCampaign.uuid,
        campaignTitle: resolvedCampaign.title,
        campaignDate: resolvedCampaign.date || "",
        campaignEndDate: resolvedCampaign.endDate || "",
        time: resolvedCampaign.time || "",
        place: resolvedCampaign.place || "",
        address: resolvedCampaign.address || "",
        municipality: resolvedCampaign.municipality || "",
        state: resolvedCampaign.state || "",
        mapsUrl: resolvedCampaign.maps || "",
        unsubscribeToken: signUnsubscribeToken(target),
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

      await quotaRef.set(
        {
          dateKey: quotaKey,
          testSent: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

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
    const [unsubSnap, logSnap, quotaSnap] = await Promise.all([
      adminDb.collection(UNSUBSCRIBED_COLLECTION).get(),
      adminDb.collection(NOTIFICATION_LOGS_COLLECTION).doc(resolvedCampaign.uuid).get(),
      adminDb.collection(EMAIL_QUOTA_COLLECTION).doc(quotaKey).get(),
    ]);

    const sentToday = quotaSnap.exists ? Number(quotaSnap.data()?.notifySent || 0) : 0;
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
    const existingList = logSnap.exists
      ? (logSnap.data()?.notifiedEmails as string[] | undefined)
      : [];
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
        campaignId: resolvedCampaign.uuid,
        campaignTitle: resolvedCampaign.title,
        campaignDate: resolvedCampaign.date || "",
        campaignEndDate: resolvedCampaign.endDate || "",
        time: resolvedCampaign.time || "",
        place: resolvedCampaign.place || "",
        address: resolvedCampaign.address || "",
        municipality: resolvedCampaign.municipality || "",
        state: resolvedCampaign.state || "",
        mapsUrl: resolvedCampaign.maps || "",
        unsubscribeToken: signUnsubscribeToken(email),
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
      return NextResponse.json(
        { ok: false, error: error.message || "Error al enviar lote." },
        { status: 502 }
      );
    }

    const sentEmails = batchToSend.map((item) => item.email);

    // Record notified emails + increment today's quota in Firestore via Admin SDK
    await Promise.all([
      adminDb
        .collection(NOTIFICATION_LOGS_COLLECTION)
        .doc(resolvedCampaign.uuid)
        .set(
          {
            campaignId: resolvedCampaign.uuid,
            campaignTitle: resolvedCampaign.title,
            place: resolvedCampaign.place || "",
            municipality: resolvedCampaign.municipality || "",
            state: resolvedCampaign.state || "",
            lastScope: body.scopeLabel || "",
            lastSentAt: FieldValue.serverTimestamp(),
            notifiedEmails: FieldValue.arrayUnion(...sentEmails),
          },
          { merge: true }
        ),
      adminDb
        .collection(EMAIL_QUOTA_COLLECTION)
        .doc(quotaKey)
        .set(
          {
            dateKey: quotaKey,
            notifySent: FieldValue.increment(sentEmails.length),
            updatedAt: FieldValue.serverTimestamp(),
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
