"use client";

import { use, useEffect, useRef, useState } from "react";
import { doc, getDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/firebase/config";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";
import Header from "@/components/Header";
import { isValidEmail, isValidPhone } from "@/utils/validators";
import { getContactTargetEmail } from "@/config/mailConfig";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import PeopleToggle from "@/components/PeopleToggle";
import { describeBooking, type CampaignDay } from "@/utils/timeSlots";
import { commitBooking, SlotTakenError } from "@/utils/booking";
import { buildAppointmentConfirmationEmail, type AppointmentEmailPayload } from "@/utils/emailTemplates";

function generateFolioCode(length: number = 5): string {
  const characters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let result = "";
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
}


type DayTrip = {
  uuid: string;
  title: string;
  state: string;
  date: string;
  author: string;
  picture: string;
  status: string;
  municipality?: string;
  place?: string;
  address?: string;
  time?: string;
  maps?: string;
  endDate?: string;
  day?: number;
  month?: number;
  year?: number;
  endDay?: number;
  endMonth?: number;
  endYear?: number;
};

type FormData = {
  name: string;
  phone: string;
  email: string;
  numberOfPatients: string;
};

export default function JornadaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  // Next.js 15+: params is a Promise, must be unwrapped with React.use()
  const { id } = use(params);

  const [jornada, setJornada] = useState<DayTrip | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [generatedFolio, setGeneratedFolio] = useState("");
  const [form, setForm] = useState<FormData>({ name: "", phone: "", email: "", numberOfPatients: "1" });
  const [selectedDay, setSelectedDay] = useState<CampaignDay | null>(null);
  const [selectedHour, setSelectedHour] = useState("");
  const [hourError, setHourError] = useState(false);
  const [confirmedSlot, setConfirmedSlot] = useState("");
  const [emailSentTo, setEmailSentTo] = useState("");
  const formCardRef = useRef<HTMLDivElement>(null);

  // Scroll back to the digital pass after submitting so mobile users see it right away
  useEffect(() => {
    if (success) {
      formCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [success]);

  useEffect(() => {
    const fetchJornada = async () => {
      try {
        const docRef = doc(db, "dayTrip", id);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setJornada({ uuid: docSnap.id, ...docSnap.data() } as DayTrip);
        }
      } catch (error) {
        console.error("Error fetching jornada:", error);
        toast.error("Error al cargar la jornada.");
      } finally {
        setLoading(false);
      }
    };
    fetchJornada();
  }, [id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.phone) {
      toast.error("Por favor llena todos los campos requeridos.");
      return;
    }
    if (!isValidPhone(form.phone)) {
      toast.error("El número de teléfono debe tener exactamente 10 dígitos.");
      return;
    }
    if (form.email && !isValidEmail(form.email)) {
      toast.error("Por favor ingresa un correo electrónico válido (ejemplo@dominio.com).");
      return;
    }
    if (!selectedHour) {
      setHourError(true);
      toast.error("Selecciona la hora a la que asistirás.");
      return;
    }
    setSubmitting(true);
    try {
      const folioCode = generateFolioCode(5);
      const booking = describeBooking(selectedHour, Number(form.numberOfPatients), selectedDay?.longLabel || "");
      const hourLabel = booking.labels[0];
      const slotLabel = booking.slotText;
      const fallbackDay = typeof jornada?.day === "number" ? jornada.day : (jornada?.date ? parseInt(jornada.date.split(" ")[0]) || "" : "");

      // 1. Datos para appointments
      const appointment = {
        name: form.name,
        phoneNumber: form.phone,
        email: form.email,
        numberOfPatients: Number(form.numberOfPatients),
        jornadaId: id,
        jornadaTitle: jornada?.title || "",
        jornadaDate: jornada?.date || "",
        jornadaState: jornada?.state || "",
        hour: selectedHour,
        hours: booking.hours,
        hourEnd: booking.endHour,
        appointmentDay: selectedDay?.key || "",
        status: "pending",
        folioCode,
        createdAt: serverTimestamp(),
      };

      // 2. Datos para folios (compatibilidad con panel de control)
      const folio = {
        name: form.name,
        cellphone: form.phone,
        email: form.email,
        dayTrip: id,
        code: folioCode,
        hour: selectedHour,
        hours: booking.hours,
        hourEnd: booking.endHour,
        day: selectedDay ? selectedDay.day : fallbackDay,
        month: selectedDay ? selectedDay.month : (typeof jornada?.month === "number" ? jornada.month : ""),
        year: selectedDay ? selectedDay.year : (typeof jornada?.year === "number" ? jornada.year : ""),
        campaignTitle: jornada?.title || "",
        campaignDate: jornada?.date || "",
        active: true,
        numberOfPatients: Number(form.numberOfPatients),
        createdAt: serverTimestamp(),
      };

      // 3. Construir correo de confirmación (Resend + respaldo en colección mails)
      const emailPayload: AppointmentEmailPayload = {
        name: form.name.trim(),
        folioCode,
        campaignTitle: jornada?.title || "Jornada por la Salud Visual",
        campaignDate: jornada?.date || "",
        place: jornada?.place || "",
        address: jornada?.address || "",
        municipality: jornada?.municipality || "",
        state: jornada?.state || "",
        mapsUrl: jornada?.maps || "",
        author: jornada?.author || "",
        numberOfPatients: Number(form.numberOfPatients),
        selectedHour,
        dayLongLabel: selectedDay?.longLabel || "",
      };
      const renderedEmail = buildAppointmentConfirmationEmail(emailPayload);
      const patientEmail = form.email.trim();

      const mail = {
        to: patientEmail || getContactTargetEmail(),
        message: renderedEmail,
        template: {
          name: 'Folio',
          data: {
            name: form.name.trim(),
            code: folioCode,
            startDate: jornada?.date || "",
            endDate: jornada?.endDate || jornada?.date || "",
            address: jornada?.address || jornada?.state || "",
            place: jornada?.place || "",
            title: jornada?.title || "",
            hour: hourLabel,
            appointmentSlot: slotLabel,
          }
        }
      };

      // Guarda todo y aparta el horario (1 cita por horario) en una sola transacción
      await commitBooking({
        slots: booking.hours.map((h) => ({ dayTripId: id, dayKey: selectedDay?.key || "", hour: h })),
        folioCode,
        appointment,
        folio,
        mail,
      });

      // Enviar correo real vía Resend si el paciente ingresó correo (no bloquea el registro si falla)
      let sentTo = "";
      if (patientEmail) {
        try {
          const res = await fetch("/api/send-confirmation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ to: patientEmail, ...emailPayload }),
          });
          if (res.ok) sentTo = patientEmail;
        } catch (mailErr) {
          console.warn("No se pudo enviar el correo de confirmación:", mailErr);
        }
      }

      setGeneratedFolio(folioCode);
      setConfirmedSlot(slotLabel);
      setEmailSentTo(sentTo);
      setSuccess(true);
      toast.success("¡Registro exitoso! Te esperamos en la campaña.");
      setForm({ name: "", phone: "", email: "", numberOfPatients: "1" });
      setSelectedHour("");
      setHourError(false);
    } catch (error) {
      if (error instanceof SlotTakenError) {
        setSelectedHour("");
        setHourError(true);
        toast.error("Alguien acaba de apartar ese horario. Por favor elige otro.");
        return;
      }
      console.error("Error registering appointment:", error);
      toast.error("Ocurrió un error. Por favor intenta de nuevo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white">
      <Header />

      {loading ? (
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="w-12 h-12 border-4 border-[#006828] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : !jornada ? (
        <div className="text-center py-32">
          <p className="text-slate-400 text-xl">No se encontró la jornada.</p>
          <Link href="/jornadas" className="mt-6 inline-block text-[#4ade80] underline">Volver a jornadas</Link>
        </div>
      ) : (
        <div className="container mx-auto px-6 lg:px-16 py-12">
          <Link 
            href="/jornadas" 
            className="inline-flex items-center gap-2 min-h-[44px] text-slate-400 hover:text-white text-sm font-medium mb-6 transition-colors"
          >
            ← Volver a todas las campañas
          </Link>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-start">

            {/* Columna izquierda: Info de la jornada */}
            <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }}>
              {/* Badge */}
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-[#006828]/40 bg-[#006828]/10 text-sm text-[#4ade80] mb-6">
                <span className="w-2 h-2 bg-[#4ade80] rounded-full animate-pulse" />
                Campaña Activa
              </div>

              <h1 className="text-4xl md:text-5xl font-extrabold mb-4 leading-tight">
                {jornada.title} en {jornada.municipality || jornada.state}
              </h1>
              <p className="text-2xl text-slate-300 font-medium mb-6 lg:mb-8">
                {jornada.place ? `${jornada.place} · ` : ""}{jornada.state}
              </p>

              {/* Quick jump to booking form on mobile */}
              <button
                type="button"
                onClick={() => formCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="lg:hidden w-full min-h-[48px] bg-[#006828] hover:bg-[#00501f] text-white font-bold text-base rounded-xl px-5 py-3.5 mb-8 flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(0,104,40,0.35)] border border-[#4ade80]/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                📅 Apartar mi horario ahora ↓
              </button>
 
              {/* Detalles */}
              <div className="flex flex-col gap-4 mb-8">
                <div className="flex items-center gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
                  <span className="text-2xl">📅</span>
                  <div>
                    <p className="text-xs text-slate-400 uppercase tracking-widest">Fecha</p>
                    <p className="text-white font-semibold">
                      {jornada.date}
                      {jornada.endDate && jornada.endDate !== jornada.date ? ` al ${jornada.endDate}` : ""}
                    </p>
                  </div>
                </div>
                
                {jornada.time && (
                  <div className="flex items-center gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-2xl">🕐</span>
                    <div>
                      <p className="text-xs text-slate-400 uppercase tracking-widest">Horario</p>
                      <p className="text-white font-semibold">{jornada.time}</p>
                    </div>
                  </div>
                )}
 
                {jornada.place && (
                  <div className="flex items-center gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-2xl">🏢</span>
                    <div>
                      <p className="text-xs text-slate-400 uppercase tracking-widest">Establecimiento</p>
                      <p className="text-white font-semibold">{jornada.place}</p>
                    </div>
                  </div>
                )}
 
                {jornada.address && (
                  <div className="flex items-start gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-2xl shrink-0 mt-0.5">📍</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-slate-400 uppercase tracking-widest">Ubicación</p>
                      <p className="text-white font-semibold text-sm leading-snug break-words">{jornada.address}</p>
                      {jornada.maps && (
                        <a 
                          href={jornada.maps} 
                          target="_blank" 
                          rel="noreferrer" 
                          className="inline-flex items-center gap-1.5 min-h-[44px] py-2 text-sm text-[#4ade80] hover:underline font-bold mt-1"
                        >
                          🧭 Cómo llegar (Google Maps) →
                        </a>
                      )}
                    </div>
                  </div>
                )}
 
                <div className="flex items-center gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
                  <span className="text-2xl">👤</span>
                  <div>
                    <p className="text-xs text-slate-400 uppercase tracking-widest">Responsable</p>
                    <p className="text-white font-semibold">
                      {jornada.author === "Guillermo Alfredo Osornio García" ? "Lic. Opt. Guillermo Osornio" : jornada.author}
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Columna derecha: Formulario */}
            <motion.div ref={formCardRef} className="scroll-mt-24" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 }}>
              <div className="bg-[#161616] border-t-4 border-[#006828] p-8 md:p-10 rounded-3xl shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-40 h-40 bg-[#006828]/10 blur-3xl pointer-events-none" />

                <AnimatePresence mode="wait">
                  {success ? (
                    <motion.div
                      key="success"
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="flex flex-col items-center justify-center text-center py-4 gap-6"
                    >
                      <div className="w-16 h-16 rounded-full bg-[#006828]/20 border-2 border-[#006828] flex items-center justify-center text-3xl">
                        ✅
                      </div>
                      
                      <div>
                        <h3 className="text-2xl font-bold text-white mb-1">¡Registro Exitoso!</h3>
                        <p className="text-slate-400 text-sm max-w-xs mx-auto">
                          Hemos apartado tu lugar en la campaña visual.
                        </p>
                      </div>

                      {/* Boleto de Folio Premium */}
                      <div className="w-full max-w-sm bg-neutral-900 border border-white/10 rounded-2xl overflow-hidden relative shadow-lg">
                        {/* Círculos laterales de corte de ticket */}
                        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-4 h-4 rounded-r-full bg-[#161616] border-r border-y border-white/10" />
                        <div className="absolute right-0 top-1/2 -translate-y-1/2 w-4 h-4 rounded-l-full bg-[#161616] border-l border-y border-white/10" />
                        
                        {/* Encabezado del ticket */}
                        <div className="bg-[#006828]/10 px-6 py-4 border-b border-dashed border-white/10 text-left">
                          <p className="text-xs font-bold text-[#4ade80] uppercase tracking-widest mb-1">Pase Digital</p>
                          <h4 className="text-sm font-bold text-white truncate">{jornada.title}</h4>
                          <p className="text-xs text-slate-400">{jornada.state}</p>
                        </div>

                        {/* Código de Folio */}
                        <div className="px-6 py-6 flex flex-col items-center gap-2">
                          <p className="text-xs text-slate-400 font-medium">CÓDIGO DE FOLIO</p>
                          <div className="flex items-center gap-3 bg-[#0a0a0a] border border-white/10 px-6 py-3 rounded-xl shadow-inner relative group">
                            <span className="text-3xl font-black tracking-widest text-[#4ade80] font-mono select-all">
                              {generatedFolio}
                            </span>
                            <button
                              type="button"
                              aria-label="Copiar código de folio"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(generatedFolio);
                                  toast.success("¡Código copiado al portapapeles!");
                                } catch {
                                  toast.error("No se pudo copiar el código.");
                                }
                              }}
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-white/5 hover:bg-[#006828] text-slate-300 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                              title="Copiar código"
                            >
                              📋
                            </button>
                          </div>
                          <p className="text-xs text-slate-300 mt-1">Presenta este código al llegar a tu consulta</p>
                        </div>

                        {confirmedSlot && (
                          <div className="px-6 pb-5 -mt-2">
                            <div className="flex items-center gap-3 rounded-xl bg-[#006828]/10 border border-[#006828]/25 px-4 py-3 text-left">
                              <span className="text-xl" aria-hidden>🕐</span>
                              <div>
                                <p className="text-xs font-bold text-[#4ade80] uppercase tracking-widest">Tu horario</p>
                                <p className="text-sm font-semibold text-white first-letter:uppercase">{confirmedSlot}</p>
                                <p className="text-xs text-slate-300">Llega 10 minutos antes</p>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="text-xs text-slate-300 leading-relaxed max-w-xs mx-auto flex flex-col gap-1.5">
                        {emailSentTo && (
                          <p className="text-[#4ade80]">
                            📧 Te enviamos tu pase digital a <strong>{emailSentTo}</strong> (revisa también spam).
                          </p>
                        )}
                        <p className="text-slate-300">
                          📸 Toma una captura de este pase o guarda tu código de folio: lo vas a necesitar al llegar a tu consulta.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSuccess(false);
                          setGeneratedFolio("");
                          setConfirmedSlot("");
                          setEmailSentTo("");
                        }}
                        className="mt-2 min-h-[44px] px-8 py-3 bg-[#006828] hover:bg-[#00501f] text-white rounded-full text-sm font-bold transition-colors shadow-[0_0_15px_rgba(0,104,40,0.3)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                      >
                        Registrar otra persona
                      </button>
                    </motion.div>
                  ) : (
                    <motion.div key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                      <h2 className="text-2xl font-bold mb-2">Registra tu Cita</h2>
                      <p className="text-slate-400 text-sm mb-8">
                        Completa el formulario para asegurar tu lugar en esta campaña visual.
                      </p>

                      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                        <div className="flex flex-col gap-2">
                          <label htmlFor="jornada-name" className="text-sm font-medium text-slate-300">Nombre Completo <span className="text-red-400">*</span></label>
                          <input
                            id="jornada-name"
                            type="text"
                            autoComplete="name"
                            placeholder="Escribe tu nombre"
                            value={form.name}
                            onChange={e => setForm({ ...form, name: e.target.value })}
                            className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-all"
                            required
                          />
                        </div>

                        <div className="flex flex-col gap-2">
                          <label htmlFor="jornada-phone" className="text-sm font-medium text-slate-300">Teléfono / WhatsApp <span className="text-red-400">*</span></label>
                          <input
                            id="jornada-phone"
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel"
                            maxLength={10}
                            placeholder="Ej. 5512345678"
                            value={form.phone}
                            onChange={e => setForm({ ...form, phone: e.target.value })}
                            className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-all"
                            required
                          />
                          <p className="text-xs text-slate-400">10 dígitos (sin espacios ni guiones)</p>
                        </div>

                        <div className="flex flex-col gap-2">
                          <label htmlFor="jornada-email" className="text-sm font-medium text-slate-300">Correo electrónico</label>
                          <input
                            id="jornada-email"
                            type="email"
                            autoComplete="email"
                            placeholder="tu@correo.com"
                            value={form.email}
                            onChange={e => setForm({ ...form, email: e.target.value })}
                            className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-all"
                          />
                        </div>

                        <PeopleToggle
                          value={Number(form.numberOfPatients)}
                          onChange={(n) => setForm({ ...form, numberOfPatients: String(n) })}
                        />

                        <TimeSlotPicker
                          campaignId={id}
                          campaign={jornada}
                          groupSize={Number(form.numberOfPatients)}
                          selectedDayKey={selectedDay?.key || ""}
                          selectedHour={selectedHour}
                          onChangeDay={setSelectedDay}
                          onChangeHour={(h) => {
                            setSelectedHour(h);
                            if (h) setHourError(false);
                          }}
                          error={hourError}
                        />

                        {/* Info de la jornada dentro del form (readonly) */}
                        <div className="p-4 rounded-xl bg-[#006828]/10 border border-[#006828]/20 text-sm text-slate-300">
                          <p className="font-semibold text-[#4ade80] mb-1">{jornada.title}</p>
                          <p>📅 {selectedDay && selectedHour ? selectedDay.longLabel.charAt(0).toUpperCase() + selectedDay.longLabel.slice(1) : jornada.date} — 📍 {jornada.state}</p>
                          {selectedHour && (
                            <p className="mt-1">🕐 Tu horario: <strong className="text-white">{describeBooking(selectedHour, Number(form.numberOfPatients)).slotText}</strong></p>
                          )}
                        </div>

                        <button
                          type="submit"
                          disabled={submitting}
                          className="mt-2 w-full bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-4 rounded-xl transition-colors shadow-[0_0_20px_rgba(0,104,40,0.3)] flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          {submitting ? (
                            <>
                              <span className="w-5 h-5 border-2 border-white/50 border-t-white rounded-full animate-spin" />
                              Registrando...
                            </>
                          ) : "Confirmar Registro"}
                        </button>
                      </form>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>

          </div>

          {/* Imagen de la campaña (Ubicada al final, después de la información y del formulario) */}
          {jornada.picture && (
            <div className="mt-12 rounded-3xl overflow-hidden border border-white/10 shadow-2xl relative group max-w-4xl mx-auto">
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={jornada.picture} alt={jornada.title} loading="lazy" decoding="async" className="w-full object-cover max-h-[420px] group-hover:scale-[1.02] transition-transform duration-300" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
