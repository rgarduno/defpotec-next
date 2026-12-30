"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Heart } from "lucide-react";
import Header from "@/components/Header";
import { isStrictDeliverableEmail, normalizeEmail } from "@/utils/emailValidation";

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const initialEmail = normalizeEmail(searchParams.get("email"));

  const [email, setEmail] = useState(initialEmail);
  const [status, setStatus] = useState<"idle" | "loading" | "unsubscribed" | "resubscribed" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const handleUnsubscribe = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = normalizeEmail(email);
    if (!isStrictDeliverableEmail(cleaned)) {
      setErrorMsg("Por favor ingresa un correo electrónico válido.");
      setStatus("error");
      return;
    }

    setStatus("loading");
    setErrorMsg("");
    try {
      const res = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleaned }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "No se pudo procesar tu solicitud.");
      }
      setEmail(cleaned);
      setStatus("unsubscribed");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Ocurrió un error. Intenta de nuevo.");
      setStatus("error");
    }
  };

  const handleResubscribe = async () => {
    const cleaned = normalizeEmail(email);
    if (!isStrictDeliverableEmail(cleaned)) return;
    setStatus("loading");
    try {
      const res = await fetch(`/api/unsubscribe?email=${encodeURIComponent(cleaned)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("No se pudo reactivar.");
      setStatus("resubscribed");
    } catch {
      setErrorMsg("No pudimos reactivar los avisos. Intenta nuevamente.");
      setStatus("error");
    }
  };

  return (
    <div className="w-full max-w-md bg-[#161616] border border-white/10 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-1 bg-[#006828]" />

      {status === "unsubscribed" ? (
        <div className="flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-full bg-[#006828]/20 border border-[#006828] flex items-center justify-center text-[#4ade80]">
            <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-white">Listo, ya no recibirás avisos</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Respetamos tu privacidad. Dimos de baja el correo{" "}
            <strong className="text-white">{email}</strong> de nuestra lista de avisos de próximas jornadas visuales.
          </p>
          <p className="text-xs text-slate-400">
            Nota: si en algún momento agendas una cita nueva, seguirás recibiendo únicamente tu pase digital de confirmación.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 mt-3 w-full">
            <button
              type="button"
              onClick={handleResubscribe}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-white/10 hover:border-white/25 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
            >
              Fue un error, volver a recibir avisos
            </button>
            <Link
              href="/"
              className="flex-1 min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#006828] hover:bg-[#00501f] text-xs font-bold text-white text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
            >
              Ir al inicio
            </Link>
          </div>
        </div>
      ) : status === "resubscribed" ? (
        <div className="flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-full bg-[#006828]/20 border border-[#006828] flex items-center justify-center text-[#4ade80]">
            <Heart className="w-7 h-7" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-white">Avisos reactivados</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Volveremos a avisarle a <strong className="text-white">{email}</strong> cuando regresemos a tu zona con una jornada visual.
          </p>
          <Link
            href="/jornadas"
            className="mt-2 min-h-[44px] inline-flex items-center justify-center px-6 py-3 rounded-xl bg-[#006828] hover:bg-[#00501f] text-sm font-bold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
          >
            Ver campañas activas
          </Link>
        </div>
      ) : (
        <form onSubmit={handleUnsubscribe} className="flex flex-col gap-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-[#4ade80] mb-1">
              Preferencias de correo
            </p>
            <h1 className="text-2xl font-bold text-white">Dejar de recibir avisos</h1>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              Si ya no deseas recibir correos cuando regresemos a tu municipio o estado con una jornada visual de DEFPOTEC MX, confirma tu correo aquí.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="unsubscribe-email" className="text-xs text-slate-300 font-medium">
              Tu correo electrónico
            </label>
            <input
              id="unsubscribe-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              className="w-full min-h-[44px] bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-400 text-base sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] focus:border-[#4ade80]"
              required
            />
          </div>

          {status === "error" && errorMsg && (
            <p className="text-xs text-red-400 bg-[#9B0000]/10 border border-[#9B0000]/30 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={status === "loading"}
            className="w-full min-h-[44px] py-3.5 rounded-xl bg-[#9B0000] hover:bg-[#7d0000] disabled:opacity-50 text-white font-bold text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
          >
            {status === "loading" ? "Procesando..." : "Confirmar baja de avisos"}
          </button>

          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center justify-center text-center text-xs text-slate-400 hover:text-slate-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] rounded-lg"
          >
            Cancelar y volver a Defpotec MX
          </Link>
        </form>
      )}
    </div>
  );
}

export default function BajaPage() {
  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col">
      <Header />
      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <Suspense
          fallback={
            <div className="w-10 h-10 border-4 border-[#006828] border-t-transparent rounded-full animate-spin" />
          }
        >
          <UnsubscribeContent />
        </Suspense>
      </main>
    </div>
  );
}
