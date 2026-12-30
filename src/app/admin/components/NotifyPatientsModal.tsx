"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { auth, db } from "@/firebase/config";
import toast from "react-hot-toast";
import { useAdmin, DayTrip } from "../context/AdminContext";
import {
  DAILY_NOTIFY_LIMIT,
  EMAIL_QUOTA_COLLECTION,
  getTodayQuotaKey,
  isStrictDeliverableEmail,
  normalizeEmail,
  normalizeLocationText,
  NOTIFICATION_LOGS_COLLECTION,
  UNSUBSCRIBED_COLLECTION,
} from "@/utils/emailValidation";

interface NotifyPatientsModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaign: DayTrip;
}

type ScopeMode = "place" | "municipality" | "state";
type TimeframeMode = "recent" | "all";

type HistoricalCampaign = {
  id: string;
  place: string;
  municipality: string;
  state: string;
  year: number;
};

type RawFolioRecord = {
  email: string;
  name: string;
  dayTrip: string;
  year: number;
};

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export default function NotifyPatientsModal({
  isOpen,
  onClose,
  campaign,
}: NotifyPatientsModalProps) {
  const { currentUser } = useAdmin();
  const [scope, setScope] = useState<ScopeMode>(
    campaign.place ? "place" : campaign.municipality ? "municipality" : "state"
  );
  const [timeframe, setTimeframe] = useState<TimeframeMode>("recent");

  const [loadingBase, setLoadingBase] = useState(true);
  const [loadingAudience, setLoadingAudience] = useState(false);

  const [allCampaigns, setAllCampaigns] = useState<HistoricalCampaign[]>([]);
  const [unsubscribedSet, setUnsubscribedSet] = useState<Set<string>>(new Set());
  const [alreadyNotifiedSet, setAlreadyNotifiedSet] = useState<Set<string>>(new Set());
  const [alreadyBookedSet, setAlreadyBookedSet] = useState<Set<string>>(new Set());
  const [lastSentAtLabel, setLastSentAtLabel] = useState<string>("");
  const [sentToday, setSentToday] = useState<number>(0);

  const [matchedFolios, setMatchedFolios] = useState<RawFolioRecord[]>([]);

  const [testEmail, setTestEmail] = useState(currentUser?.email || "lx.garduno@gmail.com");
  const [sendingTest, setSendingTest] = useState(false);
  const [confirmingSend, setConfirmingSend] = useState(false);
  const [sendingBatch, setSendingBatch] = useState(false);
  const [showPreviewList, setShowPreviewList] = useState(false);

  useEffect(() => {
    if (currentUser?.email) {
      setTestEmail(currentUser.email);
    }
  }, [currentUser?.email]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sendingBatch && !sendingTest) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, sendingBatch, sendingTest, onClose]);

  // 1. Load historical campaigns, unsubscribed emails, notification log, and current campaign bookings
  useEffect(() => {
    if (!isOpen || !campaign) return;
    let cancelled = false;

    const loadBaseData = async () => {
      setLoadingBase(true);
      try {
        const quotaKey = getTodayQuotaKey();
        const [dtSnap, unsubSnap, logSnap, currentFoliosSnap, quotaSnap] = await Promise.all([
          getDocs(collection(db, "dayTrip")),
          getDocs(collection(db, UNSUBSCRIBED_COLLECTION)),
          getDoc(doc(db, NOTIFICATION_LOGS_COLLECTION, campaign.uuid)),
          getDocs(query(collection(db, "folios"), where("dayTrip", "==", campaign.uuid))),
          getDoc(doc(db, EMAIL_QUOTA_COLLECTION, quotaKey)),
        ]);

        if (cancelled) return;

        setSentToday(quotaSnap.exists() ? Number(quotaSnap.data()?.notifySent || 0) : 0);

        const dtList: HistoricalCampaign[] = dtSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            place: String(data.place || ""),
            municipality: String(data.municipality || ""),
            state: String(data.state || ""),
            year: Number(data.year || 0),
          };
        });
        setAllCampaigns(dtList);

        const unsubs = new Set<string>();
        unsubSnap.forEach((d) => {
          const e = normalizeEmail((d.data()?.email as string) || d.id);
          if (e) unsubs.add(e);
        });
        setUnsubscribedSet(unsubs);

        const notified = new Set<string>();
        if (logSnap.exists()) {
          const data = logSnap.data();
          if (Array.isArray(data?.notifiedEmails)) {
            data.notifiedEmails.forEach((e: string) => notified.add(normalizeEmail(e)));
          }
          if (data?.lastSentAt?.toDate) {
            setLastSentAtLabel(
              data.lastSentAt.toDate().toLocaleString("es-MX", {
                dateStyle: "medium",
                timeStyle: "short",
              })
            );
          }
        } else {
          setLastSentAtLabel("");
        }
        setAlreadyNotifiedSet(notified);

        const booked = new Set<string>();
        currentFoliosSnap.forEach((d) => {
          const e = normalizeEmail(d.data()?.email as string);
          if (e) booked.add(e);
        });
        setAlreadyBookedSet(booked);
      } catch (err) {
        console.error("Error loading notification audience metadata:", err);
        toast.error("Error al cargar historial de campañas.");
      } finally {
        if (!cancelled) setLoadingBase(false);
      }
    };

    loadBaseData();
    return () => {
      cancelled = true;
    };
  }, [isOpen, campaign]);

  // 2. Find matching historical campaign IDs for the selected scope
  const matchingCampaignIds = useMemo(() => {
    const targetPlace = normalizeLocationText(campaign.place);
    const targetMuni = normalizeLocationText(campaign.municipality);
    const targetState = normalizeLocationText(campaign.state);

    return allCampaigns
      .filter((dt) => {
        if (dt.id === campaign.uuid) return false;
        if (scope === "place") {
          return Boolean(targetPlace) && normalizeLocationText(dt.place) === targetPlace;
        }
        if (scope === "municipality") {
          if (!targetMuni) return false;
          return (
            normalizeLocationText(dt.municipality) === targetMuni ||
            normalizeLocationText(dt.state) === targetMuni
          );
        }
        return Boolean(targetState) && normalizeLocationText(dt.state) === targetState;
      })
      .map((dt) => dt.id);
  }, [allCampaigns, campaign, scope]);

  // 3. Query folios ONLY for the matching historical campaign IDs (chunks of 30)
  useEffect(() => {
    if (!isOpen || loadingBase) return;
    let cancelled = false;

    const loadMatchingFolios = async () => {
      if (matchingCampaignIds.length === 0) {
        setMatchedFolios([]);
        return;
      }

      setLoadingAudience(true);
      try {
        const dtYearMap = new Map(allCampaigns.map((c) => [c.id, c.year]));
        const chunks = chunkArray(matchingCampaignIds, 30);
        const snaps = await Promise.all(
          chunks.map((ids) => getDocs(query(collection(db, "folios"), where("dayTrip", "in", ids))))
        );

        if (cancelled) return;

        const records: RawFolioRecord[] = [];
        snaps.forEach((snap) => {
          snap.forEach((d) => {
            const data = d.data();
            const dtId = String(data.dayTrip || "");
            records.push({
              email: String(data.email || ""),
              name: String(data.name || ""),
              dayTrip: dtId,
              year: Number(data.year || dtYearMap.get(dtId) || 0),
            });
          });
        });
        setMatchedFolios(records);
      } catch (err) {
        console.error("Error fetching matching folios:", err);
        toast.error("Error al consultar correos de la zona.");
      } finally {
        if (!cancelled) setLoadingAudience(false);
      }
    };

    loadMatchingFolios();
    return () => {
      cancelled = true;
    };
  }, [isOpen, loadingBase, matchingCampaignIds, allCampaigns]);

  // 4. Compute strict-validated, deduplicated, unsubscribe-safe audience
  const stats = useMemo(() => {
    const minYear = new Date().getFullYear() - 2;
    const eligibleMap = new Map<string, string>();
    const seenValid = new Set<string>();

    let emptyOrInvalid = 0;
    let duplicates = 0;
    let unsubscribed = 0;
    let alreadyNotified = 0;
    let alreadyBooked = 0;
    let filteredByYear = 0;

    for (const rec of matchedFolios) {
      if (timeframe === "recent" && rec.year > 0 && rec.year < minYear) {
        filteredByYear++;
        continue;
      }

      const cleaned = normalizeEmail(rec.email);
      if (!isStrictDeliverableEmail(cleaned)) {
        emptyOrInvalid++;
        continue;
      }

      if (seenValid.has(cleaned)) {
        duplicates++;
        continue;
      }
      seenValid.add(cleaned);

      if (unsubscribedSet.has(cleaned)) {
        unsubscribed++;
        continue;
      }
      if (alreadyNotifiedSet.has(cleaned)) {
        alreadyNotified++;
        continue;
      }
      if (alreadyBookedSet.has(cleaned)) {
        alreadyBooked++;
        continue;
      }

      eligibleMap.set(cleaned, rec.name.trim());
    }

    const recipients = Array.from(eligibleMap.entries()).map(([email, name]) => ({
      email,
      name,
    }));

    return {
      recipients,
      emptyOrInvalid,
      duplicates,
      unsubscribed,
      alreadyNotified,
      alreadyBooked,
      filteredByYear,
    };
  }, [matchedFolios, timeframe, unsubscribedSet, alreadyNotifiedSet, alreadyBookedSet]);

  if (!isOpen) return null;

  const scopeLabel =
    scope === "place"
      ? `Lugar exacto: ${campaign.place || "N/A"}`
      : scope === "municipality"
      ? `Municipio: ${campaign.municipality || "N/A"}`
      : `Estado: ${campaign.state || "N/A"}`;

  const handleSendTest = async () => {
    const cleaned = normalizeEmail(testEmail);
    if (!isStrictDeliverableEmail(cleaned)) {
      toast.error("Ingresa un correo de prueba válido.");
      return;
    }

    setSendingTest(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast.error("Tu sesión expiró. Vuelve a iniciar sesión.");
        return;
      }

      const res = await fetch("/api/notify-patients", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "test",
          testEmail: cleaned,
          campaign,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        toast.error(data.error || "No tienes permisos para enviar correos de prueba.");
        return;
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "No se pudo enviar el correo de prueba.");
      }
      toast.success(`Correo de prueba enviado a ${cleaned}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al enviar prueba.");
    } finally {
      setSendingTest(false);
    }
  };

  const handleSendBatch = async () => {
    if (stats.recipients.length === 0) return;

    setSendingBatch(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast.error("Tu sesión expiró. Vuelve a iniciar sesión.");
        return;
      }

      const res = await fetch("/api/notify-patients", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "send",
          campaign,
          recipients: stats.recipients,
          scopeLabel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        toast.error(data.error || "No tienes permisos para enviar avisos a pacientes.");
        return;
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "No se pudieron enviar los avisos.");
      }

      // Mark sent emails locally so UI updates immediately without allowing double sends
      const sentSlice = stats.recipients.slice(0, data.sent || 0);
      setAlreadyNotifiedSet((prev) => {
        const next = new Set(prev);
        sentSlice.forEach((r) => next.add(r.email));
        return next;
      });
      setLastSentAtLabel("Hace un momento");
      if (typeof data.sentToday === "number") {
        setSentToday(data.sentToday);
      } else {
        setSentToday((prev) => prev + (data.sent || 0));
      }
      setConfirmingSend(false);

      if (data.remainingForLater > 0) {
        toast.success(
          `Se enviaron ${data.sent} correos. Quedan ${data.remainingForLater} pendientes para el siguiente lote.`
        );
      } else {
        toast.success(`¡Listo! Se enviaron ${data.sent} avisos a pacientes de la zona.`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al enviar avisos.");
    } finally {
      setSendingBatch(false);
    }
  };

  const remainingQuotaToday = Math.max(0, DAILY_NOTIFY_LIMIT - sentToday);
  const willSendNow = Math.min(stats.recipients.length, remainingQuotaToday);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-6 bg-black/80 backdrop-blur-sm"
      onClick={() => {
        if (!sendingBatch && !sendingTest) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notify-modal-title"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-[#161616] border border-white/10 w-full max-w-2xl rounded-3xl p-6 md:p-8 shadow-2xl relative flex flex-col max-h-[90dvh] overflow-y-auto"
      >
        <div className="absolute top-0 left-0 w-full h-1 bg-[#006828]" />

        {/* Header */}
        <div className="flex justify-between items-start gap-4 mb-5">
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-widest bg-[#006828]/20 text-[#4ade80] border border-[#006828]/30 mb-2">
              📣 Aviso de Regreso a Pacientes
            </span>
            <h3 id="notify-modal-title" className="text-xl font-bold text-white leading-tight">{campaign.title}</h3>
            <p className="text-xs text-slate-400 mt-1">
              {campaign.place ? `${campaign.place} · ` : ""}
              {campaign.municipality ? `${campaign.municipality}, ` : ""}
              {campaign.state} — {campaign.date}
            </p>
          </div>
          <button
            type="button"
            disabled={sendingBatch || sendingTest}
            onClick={onClose}
            aria-label="Cerrar modal de aviso"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center bg-white/5 hover:bg-white/10 disabled:opacity-50 rounded-full text-slate-400 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] shrink-0"
          >
            ✕
          </button>
        </div>

        {loadingBase ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-400 text-sm">
            <div className="w-8 h-8 border-2 border-[#006828] border-t-transparent rounded-full animate-spin" />
            Analizando campañas anteriores y preferencias de baja...
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Scope selector */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                1. ¿A qué pacientes anteriores avisamos?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!campaign.place}
                  onClick={() => {
                    setScope("place");
                    setConfirmingSend(false);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    scope === "place"
                      ? "bg-[#006828]/20 border-[#006828] text-white"
                      : "bg-[#0a0a0a] border-white/10 text-slate-400 hover:border-white/25"
                  }`}
                >
                  <p className="text-xs font-bold text-white">🏢 Lugar exacto</p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    {campaign.place || "Sin establecimiento"}
                  </p>
                </button>

                <button
                  type="button"
                  disabled={!campaign.municipality}
                  onClick={() => {
                    setScope("municipality");
                    setConfirmingSend(false);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    scope === "municipality"
                      ? "bg-[#006828]/20 border-[#006828] text-white"
                      : "bg-[#0a0a0a] border-white/10 text-slate-400 hover:border-white/25"
                  }`}
                >
                  <p className="text-xs font-bold text-white">📍 Municipio exacto</p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    {campaign.municipality || "Sin municipio"}
                  </p>
                </button>

                <button
                  type="button"
                  disabled={!campaign.state}
                  onClick={() => {
                    setScope("state");
                    setConfirmingSend(false);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    scope === "state"
                      ? "bg-[#006828]/20 border-[#006828] text-white"
                      : "bg-[#0a0a0a] border-white/10 text-slate-400 hover:border-white/25"
                  }`}
                >
                  <p className="text-xs font-bold text-white">🗺️ Todo el estado</p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    {campaign.state || "Sin estado"}
                  </p>
                </button>
              </div>
            </div>

            {/* Timeframe filter */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                2. Antigüedad de pacientes
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTimeframe("recent");
                    setConfirmingSend(false);
                  }}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    timeframe === "recent"
                      ? "bg-[#006828]/20 border-[#006828] text-[#4ade80]"
                      : "bg-[#0a0a0a] border-white/10 text-slate-400 hover:border-white/25"
                  }`}
                >
                  ✨ Últimos 2 años (menos rebotes)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimeframe("all");
                    setConfirmingSend(false);
                  }}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    timeframe === "all"
                      ? "bg-[#006828]/20 border-[#006828] text-[#4ade80]"
                      : "bg-[#0a0a0a] border-white/10 text-slate-400 hover:border-white/25"
                  }`}
                >
                  📚 Todo el historial
                </button>
              </div>
            </div>

            {/* Audience summary card */}
            <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-4 flex flex-col gap-3">
              {loadingAudience ? (
                <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <div className="w-4 h-4 border-2 border-[#006828] border-t-transparent rounded-full animate-spin" />
                  Validando y limpiando correos en {matchingCampaignIds.length} campañas anteriores...
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-400">
                        Campañas previas encontradas: <strong className="text-white">{matchingCampaignIds.length}</strong>
                      </p>
                      <p className="text-2xl font-black text-[#4ade80] mt-0.5">
                        {stats.recipients.length}{" "}
                        <span className="text-sm font-semibold text-slate-300">
                          {stats.recipients.length === 1 ? "correo listo para enviar" : "correos únicos listos"}
                        </span>
                      </p>
                    </div>
                    {stats.recipients.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowPreviewList((v) => !v)}
                        className="text-xs text-slate-400 hover:text-white underline cursor-pointer shrink-0"
                      >
                        {showPreviewList ? "Ocultar lista" : "Ver correos"}
                      </button>
                    )}
                  </div>

                  {/* Safety filter badges */}
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="px-2.5 py-1 rounded-lg bg-white/5 text-slate-400">
                      🚫 {stats.emptyOrInvalid} inválidos/vacíos descartados
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white/5 text-slate-400">
                      ♻️ {stats.duplicates} duplicados eliminados
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white/5 text-slate-400">
                      🔕 {stats.unsubscribed} dados de baja respetados
                    </span>
                    {stats.alreadyNotified > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-300 border border-amber-500/20">
                        ✓ {stats.alreadyNotified} ya avisados antes
                      </span>
                    )}
                    {stats.alreadyBooked > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-sky-500/10 text-sky-300 border border-sky-500/20">
                        📅 {stats.alreadyBooked} ya agendados en esta jornada
                      </span>
                    )}
                  </div>

                  {/* Daily quota bar (70/day safe cap, 30 reserved for live bookings) */}
                  <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">
                        Cupo diario de avisos (30/día reservados para citas)
                      </span>
                      <span
                        className={`font-bold ${
                          remainingQuotaToday === 0 ? "text-amber-400" : "text-[#4ade80]"
                        }`}
                      >
                        {sentToday} / {DAILY_NOTIFY_LIMIT} usados hoy
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          remainingQuotaToday === 0 ? "bg-amber-400" : "bg-[#006828]"
                        }`}
                        style={{
                          width: `${Math.min(100, Math.round((sentToday / DAILY_NOTIFY_LIMIT) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>

                  {lastSentAtLabel && (
                    <p className="text-[11px] text-slate-500">
                      Último envío registrado para esta jornada: <strong className="text-slate-300">{lastSentAtLabel}</strong> ({alreadyNotifiedSet.size} correos enviados en total).
                    </p>
                  )}

                  {remainingQuotaToday === 0 ? (
                    <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                      🛑 Cupo diario de avisos completado ({DAILY_NOTIFY_LIMIT}/{DAILY_NOTIFY_LIMIT}). Reservamos 30 correos diarios para confirmaciones de citas. Vuelve mañana para enviar los{" "}
                      <strong>{stats.recipients.length}</strong> pendientes sin repetir a nadie.
                    </p>
                  ) : stats.recipients.length > remainingQuotaToday ? (
                    <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                      ⚡ Hoy te quedan <strong>{remainingQuotaToday} avisos</strong> disponibles (tope {DAILY_NOTIFY_LIMIT}/día). Este envío mandará los primeros{" "}
                      <strong>{remainingQuotaToday}</strong> y mañana podrás enviar los{" "}
                      <strong>{stats.recipients.length - remainingQuotaToday}</strong> restantes sin repetir a nadie.
                    </p>
                  ) : null}

                  {showPreviewList && stats.recipients.length > 0 && (
                    <div className="max-h-36 overflow-y-auto border border-white/10 rounded-xl p-2.5 bg-black/50 text-xs text-slate-300 flex flex-col gap-1">
                      {stats.recipients.slice(0, 50).map((r) => (
                        <div key={r.email} className="flex justify-between gap-2 truncate">
                          <span className="font-mono text-[#4ade80] truncate">{r.email}</span>
                          <span className="text-slate-500 truncate">{r.name || "Sin nombre"}</span>
                        </div>
                      ))}
                      {stats.recipients.length > 50 && (
                        <p className="text-[11px] text-slate-500 pt-1 text-center">
                          ... y {stats.recipients.length - 50} correos más
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Test email bar */}
            <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 flex flex-col gap-2">
              <label htmlFor="notify-test-email" className="text-xs font-semibold text-slate-300">
                🧪 Enviar correo de prueba primero (recomendado)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="notify-test-email"
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder={currentUser?.email || "lx.garduno@gmail.com"}
                  className="flex-1 bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2 text-base sm:text-sm text-white placeholder-slate-600 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                />
                <button
                  type="button"
                  onClick={handleSendTest}
                  disabled={sendingTest}
                  className="px-4 min-h-[44px] sm:min-h-[38px] rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 text-xs font-bold text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  {sendingTest ? "Enviando prueba..." : "Enviar prueba"}
                </button>
              </div>
            </div>

            {/* Main action footer */}
            {confirmingSend ? (
              <div className="bg-[#006828]/15 border border-[#006828]/40 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-xs text-slate-200">
                  ¿Confirmas enviar el aviso de regreso a{" "}
                  <strong className="text-[#4ade80]">{willSendNow} correos únicos</strong>? Cada correo incluye el link de baja.
                </p>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmingSend(false)}
                    disabled={sendingBatch}
                    className="px-4 py-2 rounded-full border border-white/15 text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSendBatch}
                    disabled={sendingBatch}
                    className="px-5 py-2 rounded-full bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 text-xs font-bold text-white shadow-[0_0_15px_rgba(0,104,40,0.4)] cursor-pointer"
                  >
                    {sendingBatch ? "Enviando lote..." : `Sí, enviar (${willSendNow})`}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-full border border-white/10 hover:border-white/25 text-xs font-bold text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={loadingAudience || willSendNow === 0}
                  onClick={() => setConfirmingSend(true)}
                  className="px-6 py-2.5 rounded-full bg-[#006828] hover:bg-[#00501f] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white shadow-[0_0_15px_rgba(0,104,40,0.3)] transition-colors cursor-pointer"
                >
                  📣 Enviar aviso a {willSendNow} {willSendNow === 1 ? "paciente" : "pacientes"}
                </button>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}
