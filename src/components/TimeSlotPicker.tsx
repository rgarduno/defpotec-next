"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/firebase/config";
import { SLOT_COLLECTION, slotKey } from "@/utils/booking";
import {
  buildTimeSlots,
  describeBooking,
  formatHourLabel,
  getCampaignDays,
  minutesToValue,
  nowMinutes,
  parseSchedule,
  todayKey,
  DEFAULT_SLOT_MINUTES,
  type CampaignDay,
  type TimeSlot,
} from "@/utils/timeSlots";

type CampaignLike = {
  time?: string;
  day?: number;
  month?: number;
  year?: number;
  endDay?: number;
  endMonth?: number;
  endYear?: number;
};

interface TimeSlotPickerProps {
  campaignId: string;
  campaign: CampaignLike;
  selectedDayKey: string;
  selectedHour: string;
  onChangeDay: (day: CampaignDay | null) => void;
  onChangeHour: (hour: string) => void;
  /** People in this booking: each one gets their own 30-min slot, back to back. */
  groupSize?: number;
  error?: boolean;
}

const PERIODS: { id: TimeSlot["period"]; label: string; icon: string }[] = [
  { id: "morning", label: "Mañana", icon: "☀️" },
  { id: "afternoon", label: "Tarde", icon: "🌤️" },
  { id: "evening", label: "Noche", icon: "🌙" },
];

export default function TimeSlotPicker({
  campaignId,
  campaign,
  selectedDayKey,
  selectedHour,
  onChangeDay,
  onChangeHour,
  groupSize = 1,
  error = false,
}: TimeSlotPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [takenKeys, setTakenKeys] = useState<Set<string>>(new Set());

  // Live list of booked slots for this campaign (1 person per slot).
  useEffect(() => {
    if (!campaignId) return;
    const q = query(collection(db, SLOT_COLLECTION), where("dayTripId", "==", campaignId));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next = new Set<string>();
        snap.forEach((d) => {
          const data = d.data() as { dayKey?: string; hour?: string };
          if (data.hour) next.add(slotKey(data.dayKey || "", data.hour));
        });
        setTakenKeys(next);
      },
      (err) => {
        // Rules not deployed yet → behave as if nothing is taken.
        console.warn("[TimeSlotPicker] No se pudieron leer los horarios ocupados:", err.code);
      }
    );
    return unsub;
  }, [campaignId]);

  const range = useMemo(() => parseSchedule(campaign.time), [campaign.time]);
  const slots = useMemo(() => buildTimeSlots(range), [range]);
  const days = useMemo(
    () => getCampaignDays(campaign),
    [campaign.day, campaign.month, campaign.year, campaign.endDay, campaign.endMonth, campaign.endYear] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const today = todayKey();
  // Only offer days that haven't passed yet (keep all if every day is in the past, e.g. stale campaign).
  const upcomingDays = useMemo(() => {
    const future = days.filter((d) => d.key >= today);
    return future.length ? future : days;
  }, [days, today]);

  const selectedDay = upcomingDays.find((d) => d.key === selectedDayKey) || null;

  // Auto-select the day when there is only one, or keep the selection valid.
  useEffect(() => {
    if (!upcomingDays.length) return;
    if (!selectedDay) onChangeDay(upcomingDays[0]);
  }, [upcomingDays, selectedDay]); // eslint-disable-line react-hooks/exhaustive-deps

  const isToday = selectedDay?.key === today;
  const currentMin = nowMinutes();
  const isSlotPast = (s: TimeSlot) => isToday && s.minutes <= currentMin;
  const isSlotTaken = (s: TimeSlot) => takenKeys.has(slotKey(selectedDay?.key || "", s.value));
  const isSlotUnavailable = (s: TimeSlot) => isSlotPast(s) || isSlotTaken(s);

  const size = Math.max(1, groupSize);
  // A slot can start a booking only if it and the next (size-1) slots are free and back to back.
  const canStartAt = (index: number) => {
    const first = slots[index];
    if (!first) return false;
    for (let k = 0; k < size; k++) {
      const s = slots[index + k];
      if (!s || s.minutes !== first.minutes + k * DEFAULT_SLOT_MINUTES || isSlotUnavailable(s)) return false;
    }
    return true;
  };
  const startIndex = selectedHour ? slots.findIndex((s) => s.value === selectedHour) : -1;
  const coveredValues = new Set(
    startIndex >= 0 ? slots.slice(startIndex, startIndex + size).map((s) => s.value) : []
  );

  // Drop the hour if it's no longer valid (other day, past, group size changed, or just booked by someone else).
  useEffect(() => {
    if (!selectedHour) return;
    const idx = slots.findIndex((s) => s.value === selectedHour);
    if (idx < 0 || !canStartAt(idx)) onChangeHour("");
  }, [selectedDayKey, slots, takenKeys, size]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bring the picker into view when the form flags it as missing.
  useEffect(() => {
    if (error) containerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  const availableCount = slots.filter((_, i) => canStartAt(i)).length;
  const booking = selectedHour ? describeBooking(selectedHour, size, selectedDay?.longLabel || "") : null;
  const scheduleLabel = `${formatHourLabel(slots[0]?.value || "09:00")} – ${formatHourLabel(
    `${String(Math.floor(range.endMin / 60)).padStart(2, "0")}:${String(range.endMin % 60).padStart(2, "0")}`
  )}`;

  return (
    <div
      ref={containerRef}
      className={`flex flex-col gap-3 rounded-2xl border p-4 transition-colors ${
        error ? "border-[#9B0000] bg-[#9B0000]/5" : "border-white/10 bg-[#0a0a0a]"
      }`}
    >
      {/* Header: stacks on small phones so the schedule badge doesn't squeeze the title */}
      <div className="flex flex-col-reverse items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-200">
            ¿A qué hora llegarás? <span className="text-red-400">*</span>
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Cada horario dura 30 minutos y es para una sola persona, así te atendemos sin esperas.
          </p>
          {availableCount > 0 && (
            <p className={`text-[11px] mt-1 font-semibold ${availableCount <= 3 ? "text-amber-400" : "text-[#4ade80]"}`}>
              {availableCount <= 3 ? "⚡ ¡Últimos " : ""}
              {availableCount} {availableCount === 1 ? "horario disponible" : "horarios disponibles"}
              {size > 1 ? ` para ${size} personas` : ""}
              {availableCount <= 3 ? "!" : ""}
            </p>
          )}
        </div>
        <span className="shrink-0 text-[11px] font-semibold px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300 whitespace-nowrap">
          🕐 {scheduleLabel}
        </span>
      </div>

      {/* Group explanation */}
      {size > 1 && !selectedHour && (
        <div className="flex gap-2.5 items-start rounded-xl bg-sky-500/10 border border-sky-500/25 px-3 py-2.5">
          <span className="text-lg leading-none" aria-hidden>👥</span>
          <p className="text-xs text-sky-100 leading-relaxed">
            <strong>Son {size} personas.</strong> Al elegir una hora te apartamos esa y la siguiente (30 min cada una),
            para atenderlos uno después del otro. Ejemplo: si eliges las 10:00, la primera persona pasa a las 10:00 y la
            segunda a las 10:30.
          </p>
        </div>
      )}

      {/* Day selector (only for multi-day campaigns) */}
      {upcomingDays.length > 1 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">1. Elige el día</p>
          <div role="radiogroup" aria-label="Día de la cita" className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {upcomingDays.map((d) => {
              const active = d.key === selectedDay?.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChangeDay(d)}
                  className={`shrink-0 min-w-[88px] px-3 py-2 rounded-xl border text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] ${
                    active
                      ? "bg-[#006828] border-[#006828] text-white shadow-[0_0_12px_rgba(0,104,40,0.45)]"
                      : "bg-white/5 border-white/10 text-slate-300 hover:border-white/25"
                  }`}
                >
                  <span className="block text-[10px] uppercase tracking-wider opacity-80">
                    {d.key === today ? "Hoy" : d.shortLabel.split(" ")[0]}
                  </span>
                  <span className="block text-sm font-bold">{d.shortLabel.split(" ").slice(1).join(" ")}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Slots grouped by period */}
      <div className="flex flex-col gap-3">
        {upcomingDays.length > 1 && (
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">2. Elige tu hora</p>
        )}
        {isToday && slots.some(isSlotPast) && availableCount > 0 && (
          <p className="text-xs text-slate-400">La jornada es hoy: solo te mostramos los horarios que aún no pasan.</p>
        )}

        {availableCount === 0 ? (
          <p className="text-sm text-slate-400 py-3 text-center">
            Ya no hay horarios disponibles para este día.
            {upcomingDays.length > 1 ? " Elige otro día." : ""}
          </p>
        ) : (
          PERIODS.map((p) => {
            const periodSlots = slots.filter((s) => s.period === p.id);
            if (!periodSlots.length) return null;
            if (periodSlots.every(isSlotPast)) return null; // hide fully-elapsed periods; keep booked ones visible
            return (
              <div key={p.id} className="flex flex-col gap-2">
                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                  <span aria-hidden>{p.icon}</span> {p.label}
                </p>
                <div role="radiogroup" aria-label={`Horarios de la ${p.label.toLowerCase()}`} className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1 pr-1">
                  {periodSlots.map((s) => {
                    const index = slots.indexOf(s);
                    const past = isSlotPast(s);
                    const taken = !past && isSlotTaken(s);
                    const isStart = s.value === selectedHour;
                    const isCovered = !isStart && coveredValues.has(s.value);
                    // Free, but there's no free slot right after it for the 2nd person.
                    const tooShort = !past && !taken && !isCovered && !canStartAt(index);
                    const disabled = past || taken || tooShort;
                    return (
                      <button
                        key={s.value}
                        type="button"
                        role="radio"
                        aria-checked={isStart}
                        disabled={disabled && !isCovered}
                        aria-label={
                          taken
                            ? `${s.label}, ocupado`
                            : tooShort
                            ? `${s.label}, no alcanza para ${size} personas`
                            : isCovered
                            ? `${s.label}, apartado para la segunda persona`
                            : s.label
                        }
                        title={tooShort ? `No hay un horario libre justo después para la segunda persona` : undefined}
                        onClick={() => {
                          if (isCovered) return;
                          onChangeHour(s.value);
                        }}
                        className={`relative h-11 px-1 rounded-xl border text-[13px] sm:text-sm font-semibold whitespace-nowrap tracking-tight transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] ${
                          isStart
                            ? "bg-[#006828] border-[#006828] text-white shadow-[0_0_12px_rgba(0,104,40,0.45)] scale-[1.03]"
                            : isCovered
                            ? "bg-[#006828]/35 border-[#006828] text-white cursor-default"
                            : past
                            ? "bg-transparent border-white/5 text-slate-500 cursor-not-allowed"
                            : taken
                            ? "bg-white/[0.02] border-white/5 text-slate-500 cursor-not-allowed"
                            : tooShort
                            ? "bg-white/[0.02] border-dashed border-white/10 text-slate-400 cursor-not-allowed"
                            : "bg-white/5 border-white/10 text-slate-200 hover:border-[#006828]/60 hover:bg-[#006828]/10 active:scale-95 cursor-pointer"
                        }`}
                      >
                        {taken || tooShort || past ? (
                          <span className="flex flex-col leading-tight">
                            <span className={taken || past ? "line-through" : ""}>{s.label}</span>
                            <span className={`text-[9px] uppercase tracking-normal sm:tracking-wider font-bold ${past ? "text-slate-500" : "text-slate-400"}`}>
                              {past ? "Ya pasó" : taken ? "Ocupado" : "1 lugar"}
                            </span>
                          </span>
                        ) : (
                          s.label
                        )}
                        {(isStart || isCovered) && (
                          <span className="absolute -top-2 -right-2 min-w-5 h-5 px-1 rounded-full bg-white text-[#006828] text-[10px] font-black flex items-center justify-center shadow ring-2 ring-[#0a0a0a]">
                            {size > 1 ? (isStart ? "1ª" : "2ª") : "✓"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Confirmation / error line */}
      <AnimatePresence mode="wait">
        {booking ? (
          <motion.div
            key={`ok-${booking.size}`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="text-xs text-slate-200 bg-[#006828]/10 border border-[#006828]/30 rounded-xl px-3 py-3 flex flex-col gap-2"
          >
            <p className="text-[#4ade80] font-semibold">
              ✅ ¡Listo!{selectedDay ? ` ${selectedDay.longLabel.charAt(0).toUpperCase()}${selectedDay.longLabel.slice(1)}` : ""}
            </p>
            {booking.size > 1 && (
              <ul className="flex flex-col gap-1">
                {booking.hours.map((h, i) => (
                  <li key={h} className="flex items-center gap-2">
                    <span className="inline-flex shrink-0 items-center justify-center w-6 h-6 rounded-full bg-[#006828] text-white text-[10px] font-black">
                      {i + 1}ª
                    </span>
                    <span>
                      Persona {i + 1}: <strong className="text-white whitespace-nowrap">{formatHourLabel(h)}</strong>
                      <span className="text-slate-400 whitespace-nowrap">
                        {" "}
                        a {formatHourLabel(minutesToValue(slots.find((s) => s.value === h)!.minutes + DEFAULT_SLOT_MINUTES))}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="leading-relaxed text-slate-300">{booking.friendly}</p>
            <p className="text-slate-400">⏰ Te recomendamos llegar 10 minutos antes.</p>
          </motion.div>
        ) : error ? (
          <motion.p
            key="err"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="text-xs text-[#f87171]"
          >
            Selecciona la hora a la que asistirás.
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
