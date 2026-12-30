"use client";

import { MAX_GROUP_SIZE } from "@/utils/timeSlots";

interface PeopleToggleProps {
  value: number;
  onChange: (n: number) => void;
}

const OPTIONS = [
  { n: 1, title: "Solo yo", subtitle: "1 horario de 30 min", icon: "👤" },
  { n: 2, title: "2 personas", subtitle: "2 horarios seguidos", icon: "👥" },
].filter((o) => o.n <= MAX_GROUP_SIZE);

/** "¿Cuántas personas vienen?" — max 2, each person gets their own 30-min slot. */
export default function PeopleToggle({ value, onChange }: PeopleToggleProps) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-slate-300">¿Cuántas personas vienen?</p>
      <div role="radiogroup" aria-label="Número de personas" className="grid grid-cols-2 gap-2">
        {OPTIONS.map((o) => {
          const active = value === o.n;
          return (
            <button
              key={o.n}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.n)}
              className={`flex items-center gap-2 sm:gap-3 rounded-xl border px-2.5 sm:px-3 py-3 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] ${
                active
                  ? "bg-[#006828]/20 border-[#006828] shadow-[0_0_12px_rgba(0,104,40,0.3)]"
                  : "bg-[#0a0a0a] border-white/10 hover:border-white/25"
              }`}
            >
              <span className="text-xl sm:text-2xl leading-none shrink-0" aria-hidden>{o.icon}</span>
              <span className="flex flex-col min-w-0">
                <span className={`text-sm font-bold whitespace-nowrap ${active ? "text-white" : "text-slate-200"}`}>{o.title}</span>
                <span className="text-xs leading-tight text-slate-400">{o.subtitle}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-slate-400">Máximo 2 personas por registro. ¿Son más? Haz otro registro.</p>
    </div>
  );
}
