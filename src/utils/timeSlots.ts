// Utilities to turn a campaign schedule ("10:00 Hrs. a 18:00 Hrs.") into
// bookable time slots and to work with the campaign's day range.

export const DEFAULT_SLOT_MINUTES = 30;

// Fallback when a campaign has no schedule or it can't be parsed.
const FALLBACK_START = 9 * 60;
const FALLBACK_END = 18 * 60;

export type ScheduleRange = {
  startMin: number; // minutes from midnight
  endMin: number;
  isFallback: boolean;
};

export type TimeSlot = {
  value: string; // "HH:MM" 24h — stored in Firestore (sortable)
  label: string; // "10:30 a.m." — shown to users
  minutes: number;
  period: "morning" | "afternoon" | "evening";
};

export type CampaignDay = {
  key: string; // "YYYY-MM-DD"
  day: number;
  month: number; // 1-12
  year: number;
  shortLabel: string; // "Mié 28 Oct"
  longLabel: string; // "miércoles 28 de octubre"
};

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Parses free-text schedules such as:
 *  "10:00 Hrs. a 18:00 Hrs.", "9:00 - 17:30", "10 am a 6 pm", "10:00 a 14:00 hrs"
 */
export function parseSchedule(time?: string | null): ScheduleRange {
  if (time) {
    const re = /(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/gi;
    const found: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(time)) !== null && found.length < 2) {
      let h = parseInt(m[1], 10);
      const min = m[2] ? parseInt(m[2], 10) : 0;
      const meridiem = m[3]?.toLowerCase().replace(/[\s.]/g, "");
      if (meridiem === "pm" && h < 12) h += 12;
      if (meridiem === "am" && h === 12) h = 0;
      if (h <= 24 && min < 60) found.push(h * 60 + min);
    }
    if (found.length === 2 && found[1] > found[0]) {
      return { startMin: found[0], endMin: found[1], isFallback: false };
    }
  }
  return { startMin: FALLBACK_START, endMin: FALLBACK_END, isFallback: true };
}

export function minutesToValue(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatHourLabel(value: string): string {
  const [hStr, mStr] = value.split(":");
  const h = parseInt(hStr, 10);
  if (isNaN(h)) return value;
  const suffix = h < 12 ? "a.m." : "p.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  // Non-breaking space so "12:30 p.m." never wraps in the middle.
  return `${h12}:${mStr ?? "00"}\u00a0${suffix}`;
}

export const MAX_GROUP_SIZE = 2;

function valueToMinutes(value: string): number {
  const [h, m] = value.split(":").map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

/**
 * Everything derived from "start hour + number of people": one 30-min slot per person,
 * back to back. Used for Firestore data, the ticket, the email and "Mis Citas".
 */
export function describeBooking(startHour: string, people: number, dayLongLabel = "", interval = DEFAULT_SLOT_MINUTES) {
  const size = Math.max(1, Math.min(MAX_GROUP_SIZE, people || 1));
  const start = valueToMinutes(startHour);
  const hours = Array.from({ length: size }, (_, i) => minutesToValue(start + i * interval));
  const endHour = minutesToValue(start + size * interval);
  const labels = hours.map(formatHourLabel);
  const timesText = size === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} y ${labels[labels.length - 1]}`;
  const prefix = dayLongLabel ? `${dayLongLabel}, ` : "";
  return {
    size,
    hours,
    endHour,
    labels,
    /** "miércoles 28 de octubre, 10:00 a.m. y 10:30 a.m. (2 personas)" */
    slotText: `${prefix}${timesText}${size > 1 ? ` (${size} personas)` : ""}`,
    /** Friendly sentence for the patient (labels already end in "a.m."/"p.m.", so no trailing period). */
    friendly:
      size === 1
        ? `Apartaste el horario de las ${labels[0]}: tu consulta dura 30 minutos (de ${labels[0]} a ${formatHourLabel(endHour)})`
        : `Apartaste ${size} horarios seguidos, uno para cada persona: la primera pasa a las ${labels[0]} y la segunda a las ${labels[1]}; cada consulta dura 30 minutos (terminamos aprox. a las ${formatHourLabel(endHour)})`,
  };
}

/** Slots start at the opening time; the last one starts one interval before closing. */
export function buildTimeSlots(range: ScheduleRange, interval = DEFAULT_SLOT_MINUTES): TimeSlot[] {
  const slots: TimeSlot[] = [];
  for (let t = range.startMin; t + interval <= range.endMin; t += interval) {
    const value = minutesToValue(t);
    slots.push({
      value,
      label: formatHourLabel(value),
      minutes: t,
      period: t < 12 * 60 ? "morning" : t < 18 * 60 ? "afternoon" : "evening",
    });
  }
  return slots;
}

function toCampaignDay(d: Date): CampaignDay {
  const day = d.getDate();
  const month = d.getMonth() + 1;
  const year = d.getFullYear();
  const weekday = WEEKDAYS[d.getDay()];
  const monthName = MONTHS[d.getMonth()];
  return {
    key: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    day,
    month,
    year,
    shortLabel: `${capitalize(weekday.slice(0, 3))} ${day} ${capitalize(monthName.slice(0, 3))}`,
    longLabel: `${weekday} ${day} de ${monthName}`,
  };
}

/**
 * Lists every day of a campaign using its numeric fields
 * (day/month/year → endDay/endMonth/endYear). Months are 1-based.
 * Returns [] when the campaign has no numeric start date.
 */
export function getCampaignDays(c: {
  day?: number; month?: number; year?: number;
  endDay?: number; endMonth?: number; endYear?: number;
}): CampaignDay[] {
  if (typeof c.day !== "number" || typeof c.month !== "number" || typeof c.year !== "number") {
    return [];
  }
  const start = new Date(c.year, c.month - 1, c.day);
  const end =
    typeof c.endDay === "number" && typeof c.endMonth === "number" && typeof c.endYear === "number"
      ? new Date(c.endYear, c.endMonth - 1, c.endDay)
      : start;

  const days: CampaignDay[] = [];
  const cursor = new Date(start);
  // Hard cap to protect against bad data (e.g. end year typo).
  while (cursor <= end && days.length < 31) {
    days.push(toCampaignDay(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days.length ? days : [toCampaignDay(start)];
}

export function todayKey(): string {
  return toCampaignDay(new Date()).key;
}

/** "2026-10-28" → "miércoles 28 de octubre" ("" if invalid). */
export function dayKeyToLongLabel(key?: string): string {
  if (!key) return "";
  const [y, m, d] = key.split("-").map((n) => parseInt(n, 10));
  if (!y || !m || !d) return "";
  return toCampaignDay(new Date(y, m - 1, d)).longLabel;
}

export function nowMinutes(): number {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}
