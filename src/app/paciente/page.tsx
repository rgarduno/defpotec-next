"use client";

import { useState, useEffect } from "react";
import { onAuthStateChanged, signOut, User, updateProfile } from "firebase/auth";
import { collection, query, where, getDocs, doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "@/firebase/config";
import { useRouter } from "next/navigation";
import Link from "next/link";
import toast from "react-hot-toast";
import Header from "@/components/Header";
import { formatHourLabel, dayKeyToLongLabel, describeBooking } from "@/utils/timeSlots";

type PatientAppointment = {
  id: string;
  name: string;
  email: string;
  phoneNumber: string;
  numberOfPatients: number;
  jornadaId: string;
  jornadaTitle: string;
  jornadaDate: string;
  jornadaState: string;
  folioCode: string;
  hour?: string;
  appointmentDay?: string;
  status: string;
  createdAt: any;
};

export default function PacientePage() {
  const [user, setUser] = useState<User | null>(null);
  const [appointments, setAppointments] = useState<PatientAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  
  // Link folio state
  const [folioCodeToLink, setFolioCodeToLink] = useState("");
  const [cellphoneToLink, setCellphoneToLink] = useState("");
  const [linking, setLinking] = useState(false);

  // Copy feedback state
  const [copiedFolioId, setCopiedFolioId] = useState<string | null>(null);

  // Profile state
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileLastname, setProfileLastname] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Cancel appointment modal state
  const [appointmentToCancel, setAppointmentToCancel] = useState<PatientAppointment | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const router = useRouter();

  useEffect(() => {
    if (!isProfileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsProfileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isProfileOpen]);

  useEffect(() => {
    if (!appointmentToCancel) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !cancelling) {
        setAppointmentToCancel(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [appointmentToCancel, cancelling]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!currentUser) {
        router.replace("/login");
      } else {
        setUser(currentUser);
        await fetchAppointments(currentUser.email || "");
      }
    });

    return () => unsubscribe();
  }, [router]);

  const fetchAppointments = async (email: string) => {
    setFetchError(null);
    try {
      // Query from appointments collection matching current user email
      const q = query(
        collection(db, "appointments"),
        where("email", "==", email)
      );
      
      const snapshot = await getDocs(q);
      const data: PatientAppointment[] = [];
      snapshot.forEach((doc) => {
        data.push({ id: doc.id, ...doc.data() } as PatientAppointment);
      });

      // Sort by createdAt locally if not ordered
      data.sort((a, b) => {
        const dateA = a.createdAt?.seconds || 0;
        const dateB = b.createdAt?.seconds || 0;
        return dateB - dateA;
      });

      setAppointments(data);
    } catch (error) {
      console.error("Error fetching appointments:", error);
      setFetchError("No pudimos cargar tus citas. Verifica tu conexión e intenta nuevamente.");
      toast.error("Error al cargar tus citas.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyFolio = async (appointmentId: string, folioCode: string) => {
    if (!folioCode) return;
    try {
      await navigator.clipboard.writeText(folioCode);
      setCopiedFolioId(appointmentId);
      toast.success("¡Código de folio copiado!");
      setTimeout(() => {
        setCopiedFolioId((prev) => (prev === appointmentId ? null : prev));
      }, 2000);
    } catch {
      toast.error("No se pudo copiar automáticamente. Selecciona el folio manualmente.");
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      router.push("/");
    } catch (error) {
      console.error("Signout error:", error);
    }
  };

  const handleLinkFolio = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedFolio = folioCodeToLink.trim().toUpperCase();
    const trimmedCellphone = cellphoneToLink.trim();
    if (!trimmedFolio) return toast.error("Ingresa el código de tu folio.");
    if (!trimmedCellphone || trimmedCellphone.replace(/\D/g, "").length < 4) {
      return toast.error("Ingresa tu teléfono o los últimos 4 dígitos registrados en tu folio.");
    }
    if (!user) {
      return toast.error("Tu sesión expiró. Vuelve a iniciar sesión.");
    }

    setLinking(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/patient/link-folio", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          folioCode: trimmedFolio,
          cellphone: trimmedCellphone,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        toast.error(data.error || "No se pudo vincular el folio. Verifica el código y el teléfono registrado.");
        return;
      }

      toast.success("¡Folio vinculado con éxito!");
      setFolioCodeToLink("");
      setCellphoneToLink("");
      await fetchAppointments(user.email || "");
    } catch (err) {
      console.error(err);
      toast.error("Error de conexión al vincular el folio. Intenta nuevamente.");
    } finally {
      setLinking(false);
    }
  };

  const openProfile = async () => {
    setIsProfileOpen(true);
    setProfileName(user?.displayName || "");
    if (user?.uid) {
      try {
        const uSnap = await getDoc(doc(db, "users", user.uid));
        if (uSnap.exists()) {
          setProfileName(uSnap.data().name || user?.displayName || "");
          setProfileLastname(uSnap.data().lastname || "");
        }
      } catch (err) {
        console.error("Error loading profile data", err);
      }
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName) return toast.error("El nombre es requerido.");
    setSavingProfile(true);
    try {
      if (user) {
        await updateProfile(user, { displayName: profileName });
        await setDoc(doc(db, "users", user.uid), {
          name: profileName,
          lastname: profileLastname,
          email: user.email,
        }, { merge: true });
        
        // Update local user state
        setUser({ ...user, displayName: profileName } as User);
        toast.success("Perfil actualizado exitosamente.");
        setIsProfileOpen(false);
      }
    } catch (err) {
      console.error("Error saving profile", err);
      toast.error("Error al actualizar el perfil.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!appointmentToCancel || !user) return;
    setCancelling(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/patient/cancel-appointment", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          appointmentId: appointmentToCancel.id,
          folioCode: appointmentToCancel.folioCode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        toast.error(data.error || "No se pudo cancelar la cita. Intenta nuevamente.");
        return;
      }
      toast.success("Cita cancelada. Tu horario ha sido liberado.");
      setAppointmentToCancel(null);
      await fetchAppointments(user.email || "");
    } catch (err) {
      console.error("Error cancelling appointment:", err);
      toast.error("Error de conexión al cancelar la cita. Intenta nuevamente.");
    } finally {
      setCancelling(false);
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center">
        <div
          role="status"
          aria-label="Cargando"
          className="w-12 h-12 border-4 border-[#006828] border-t-transparent rounded-full animate-spin"
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col font-sans">
      <Header />

      <main className="flex-1 container mx-auto px-6 py-12 max-w-4xl">
        {/* User Greeting Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-12 border-b border-white/10 pb-8">
          <div>
            <p className="text-[#4ade80] text-xs font-bold uppercase tracking-wider mb-2">Panel del Paciente</p>
            <h1 className="text-3xl md:text-4xl font-extrabold text-white">
              Hola, {user.displayName || "Paciente"} 👋
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Aquí puedes ver los pases digitales de tus citas visuales registradas con tu cuenta <strong className="text-white">{user.email}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={openProfile}
              className="min-h-[44px] px-6 py-2.5 border border-white/10 hover:border-[#006828] hover:bg-[#006828]/10 rounded-full text-sm font-semibold text-white transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
            >
              👤 Mi Perfil
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[44px] px-6 py-2.5 border border-white/10 hover:border-[#9B0000] hover:bg-[#9B0000]/10 rounded-full text-sm font-semibold text-slate-300 hover:text-white transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
            >
              Cerrar Sesión
            </button>
          </div>
        </div>

        {/* Citas List */}
        <div>
          <h2 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
            <span aria-hidden="true">🎟️</span> Mis Pases de Citas
          </h2>

          {fetchError ? (
            <div
              role="alert"
              className="bg-[#161616]/80 border border-red-500/30 rounded-3xl p-10 text-center flex flex-col items-center gap-4"
            >
              <span className="text-4xl" aria-hidden="true">⚠️</span>
              <h3 className="text-xl font-bold text-white">Error al cargar tus citas</h3>
              <p className="text-slate-400 text-sm max-w-md">{fetchError}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  fetchAppointments(user.email || "");
                }}
                className="min-h-[44px] px-8 py-3 bg-[#006828] hover:bg-[#00501f] text-white rounded-full font-bold transition-all text-sm shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                Reintentar
              </button>
            </div>
          ) : appointments.length === 0 ? (
            <div className="bg-[#161616]/60 border border-dashed border-white/10 rounded-3xl p-8 md:p-12 text-center flex flex-col items-center gap-4">
              <span className="text-5xl" aria-hidden="true">👁️</span>
              <h3 className="text-xl font-bold text-slate-200">No tienes citas agendadas</h3>
              <p className="text-slate-400 text-sm max-w-sm mb-2">
                No encontramos registros de citas asociados a tu correo electrónico en este momento. Si ya tienes un código de folio físico, vincúlalo a continuación:
              </p>
              
              <form onSubmit={handleLinkFolio} className="flex flex-col gap-3 w-full max-w-md text-left">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="link-folio-empty" className="text-xs text-slate-300 font-medium ml-1">
                      Código de folio
                    </label>
                    <input
                      id="link-folio-empty"
                      type="text"
                      placeholder="Ej. DEF-1234"
                      value={folioCodeToLink}
                      onChange={(e) => setFolioCodeToLink(e.target.value.toUpperCase())}
                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors font-mono uppercase"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="link-cellphone-empty" className="text-xs text-slate-300 font-medium ml-1">
                      Teléfono o últimos 4 dígitos
                    </label>
                    <input
                      id="link-cellphone-empty"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      placeholder="Ej. 5512345678 o 5678"
                      value={cellphoneToLink}
                      onChange={(e) => setCellphoneToLink(e.target.value)}
                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
                      required
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={linking}
                  className="min-h-[44px] w-full px-6 py-3 bg-[#0a0a0a] border border-white/10 hover:border-[#006828] hover:bg-[#006828]/20 disabled:opacity-50 text-white rounded-xl font-bold transition-all text-sm shrink-0 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  {linking ? "Vinculando..." : "Vincular Folio"}
                </button>
              </form>

              <div className="flex items-center gap-4 w-full max-w-md my-2">
                <div className="h-px bg-white/10 flex-1" />
                <span className="text-xs text-slate-400 font-medium">O</span>
                <div className="h-px bg-white/10 flex-1" />
              </div>

              <Link
                href="/jornadas"
                className="min-h-[44px] inline-flex items-center justify-center px-8 py-3 bg-[#006828] hover:bg-[#00501f] text-white rounded-full font-bold transition-all text-sm shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                Agendar Nueva Cita
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {appointments.map((appointment) => {
                const isCancelled = appointment.status === "cancelled";
                return (
                <div
                  key={appointment.id}
                  className={`bg-[#161616] border rounded-2xl overflow-hidden relative shadow-lg group transition-colors ${
                    isCancelled
                      ? "border-white/5 opacity-80"
                      : "border-white/10 hover:border-[#006828]/50"
                  }`}
                >
                  {/* Left edge colored visual notch */}
                  <div
                    className={`absolute left-0 top-0 bottom-0 w-1.5 ${
                      isCancelled
                        ? "bg-slate-600"
                        : "bg-gradient-to-b from-[#006828] to-[#9B0000]"
                    }`}
                  />

                  {/* Circular cutouts for ticket look */}
                  <div aria-hidden="true" className="absolute left-[-8px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#0a0a0a] border-r border-white/10" />
                  <div aria-hidden="true" className="absolute right-[-8px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#0a0a0a] border-l border-white/10" />

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-6">
                    {/* Column 1: Campaign details */}
                    <div className="md:col-span-2 flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#006828]/25 text-[#4ade80] uppercase tracking-wider">
                            {appointment.jornadaState || "Campaña"}
                          </span>
                          {isCancelled && (
                            <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-500/15 border border-red-500/30 text-red-300 uppercase tracking-wider">
                              Cancelada
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold text-white leading-tight">
                          {appointment.jornadaTitle || "Jornada por la Salud"}
                        </h3>
                        <p className="text-sm text-slate-400 mt-1 flex items-center gap-1.5">
                          <span>📅 Fecha:</span>
                          <strong className="text-white">{appointment.jornadaDate}</strong>
                        </p>

                        {appointment.hour ? (
                          <div className={`mt-3 inline-flex items-center gap-3 rounded-xl px-4 py-2.5 border ${
                            isCancelled
                              ? "bg-white/5 border-white/10"
                              : "bg-[#006828]/15 border-[#006828]/35"
                          }`}>
                            <span className="text-2xl" aria-hidden="true">🕐</span>
                            <div>
                              <p className={`text-xs font-bold uppercase tracking-widest ${isCancelled ? "text-slate-400" : "text-[#4ade80]"}`}>
                                {isCancelled ? "Horario liberado" : "Tu horario"}
                              </p>
                              <p className={`text-base font-bold first-letter:uppercase ${isCancelled ? "text-slate-400 line-through" : "text-white"}`}>
                                {dayKeyToLongLabel(appointment.appointmentDay)
                                  ? `${dayKeyToLongLabel(appointment.appointmentDay)}, `
                                  : ""}
                                {formatHourLabel(appointment.hour)}
                              </p>
                              {appointment.numberOfPatients >= 2 && (
                                <p className="text-xs text-slate-300 mt-0.5">
                                  {describeBooking(appointment.hour, appointment.numberOfPatients).labels
                                    .map((l, i) => `Persona ${i + 1}: ${l}`)
                                    .join(" · ")}
                                </p>
                              )}
                              {!isCancelled && (
                                <p className="text-xs text-slate-400 mt-0.5">Llega 10 minutos antes</p>
                              )}
                            </div>
                          </div>
                        ) : (
                          <p className="text-sm text-slate-400 mt-1 flex items-center gap-1.5">
                            <span>🕐 Horario:</span>
                            <span className="text-slate-300">Llega dentro del horario de la jornada</span>
                          </p>
                        )}
                      </div>

                      <div className="text-xs text-slate-400">
                        <p>Registrado a nombre de: <strong className="text-slate-200">{appointment.name}</strong></p>
                        <p className="mt-0.5">Personas registradas: <strong className="text-slate-200">{appointment.numberOfPatients} {appointment.numberOfPatients === 1 ? "paciente" : "pacientes"}</strong></p>
                      </div>
                    </div>

                    {/* Column 2: Folio code / actions */}
                    <div className="flex flex-col items-center justify-center gap-2.5 bg-[#0a0a0a]/50 rounded-xl p-4 border border-white/5 relative">
                      <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">CÓDIGO DE FOLIO</p>
                      <span
                        className={`text-2xl font-black font-mono tracking-widest select-all mb-1 ${
                          isCancelled ? "text-slate-500 line-through" : "text-[#4ade80]"
                        }`}
                      >
                        {appointment.folioCode || "S/N"}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyFolio(appointment.id, appointment.folioCode)}
                        className="min-h-[44px] w-full px-4 py-2 bg-white/5 hover:bg-[#006828]/20 border border-white/10 hover:border-[#006828] text-xs font-semibold text-slate-200 hover:text-[#4ade80] rounded-lg inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                      >
                        {copiedFolioId === appointment.id ? "✅ ¡Copiado!" : "📋 Copiar Folio"}
                      </button>
                      {!isCancelled && (
                        <button
                          type="button"
                          onClick={() => setAppointmentToCancel(appointment)}
                          aria-label={`Cancelar cita con folio ${appointment.folioCode || ""}`}
                          className="min-h-[44px] w-full px-4 py-2 bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 hover:border-red-500/50 text-xs font-semibold text-red-300 hover:text-red-200 rounded-lg inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                        >
                          Cancelar cita
                        </button>
                      )}
                    </div>

                  </div>
                </div>
                );
              })}

              {/* Persistent Vincular Folio Card */}
              <div className="bg-[#161616]/70 border border-white/10 rounded-2xl p-6 mt-2">
                <div className="flex flex-col gap-4">
                  <div>
                    <h3 className="text-base font-bold text-white">¿Tienes otro código de folio físico?</h3>
                    <p className="text-sm text-slate-400 mt-0.5">
                      Ingresa tu código de folio y el teléfono (o últimos 4 dígitos) registrado para vincularlo a tu cuenta.
                    </p>
                  </div>
                  <form onSubmit={handleLinkFolio} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 items-end">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="link-folio-persistent" className="text-xs text-slate-300 font-medium ml-1">
                        Código de folio
                      </label>
                      <input
                        id="link-folio-persistent"
                        type="text"
                        placeholder="Ej. DEF-1234"
                        value={folioCodeToLink}
                        onChange={(e) => setFolioCodeToLink(e.target.value.toUpperCase())}
                        className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors font-mono uppercase"
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="link-cellphone-persistent" className="text-xs text-slate-300 font-medium ml-1">
                        Teléfono o últimos 4 dígitos
                      </label>
                      <input
                        id="link-cellphone-persistent"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        placeholder="Ej. 5512345678 o 5678"
                        value={cellphoneToLink}
                        onChange={(e) => setCellphoneToLink(e.target.value)}
                        className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={linking}
                      className="min-h-[44px] px-5 py-2.5 bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 text-white rounded-xl font-bold transition-all text-sm shrink-0 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                    >
                      {linking ? "Vinculando..." : "Vincular Folio"}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Cancel Appointment Confirmation Modal */}
      {appointmentToCancel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm font-sans"
          onClick={() => {
            if (!cancelling) setAppointmentToCancel(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-modal-title"
            aria-describedby="cancel-modal-description"
            onClick={(e) => e.stopPropagation()}
            className="bg-[#161616] border border-white/10 w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl shadow-2xl relative"
          >
            <div className="absolute top-0 left-0 w-full h-1.5 bg-[#9B0000]" />
            <div className="p-6 md:p-8">
              <div className="flex items-center justify-between mb-4">
                <h3 id="cancel-modal-title" className="text-xl font-bold text-white">
                  ¿Cancelar esta cita?
                </h3>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => setAppointmentToCancel(null)}
                  aria-label="Cerrar"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div id="cancel-modal-description" className="text-sm text-slate-300 space-y-3">
                <p>
                  Estás por cancelar tu cita en <strong className="text-white">{appointmentToCancel.jornadaTitle || "la jornada"}</strong> (folio <strong className="font-mono text-[#4ade80]">{appointmentToCancel.folioCode}</strong>).
                </p>
                <p className="text-slate-400">
                  Al cancelar, tu horario reservado quedará libre para que otro paciente pueda aprovecharlo. Esta acción no se puede deshacer.
                </p>
              </div>

              <div className="flex gap-3 mt-6">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => setAppointmentToCancel(null)}
                  className="flex-1 min-h-[44px] py-3 border border-white/10 hover:bg-white/5 disabled:opacity-50 text-white rounded-xl font-bold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  Mantener cita
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleConfirmCancel}
                  className="flex-1 min-h-[44px] py-3 bg-[#9B0000] hover:bg-[#7d0000] disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                >
                  {cancelling ? "Cancelando..." : "Sí, cancelar cita"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Profile Modal */}
      {isProfileOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm font-sans"
          onClick={() => setIsProfileOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-[#161616] border border-white/10 w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl shadow-2xl relative"
          >
            <div className="absolute top-0 left-0 w-full h-1.5 bg-[#006828]" />
            <div className="p-6 md:p-8">
              <div className="flex items-center justify-between mb-6">
                <h3 id="profile-modal-title" className="text-xl font-bold text-white">
                  Mi Perfil
                </h3>
                <button
                  type="button"
                  onClick={() => setIsProfileOpen(false)}
                  aria-label="Cerrar"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="profile-name" className="text-xs text-slate-400 ml-1">
                    Nombre
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    autoComplete="given-name"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="profile-lastname" className="text-xs text-slate-400 ml-1">
                    Apellidos (Opcional)
                  </label>
                  <input
                    id="profile-lastname"
                    type="text"
                    autoComplete="family-name"
                    value={profileLastname}
                    onChange={(e) => setProfileLastname(e.target.value)}
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="profile-email" className="text-xs text-slate-400 ml-1">
                    Correo Electrónico (No modificable)
                  </label>
                  <input
                    id="profile-email"
                    type="email"
                    value={user?.email || ""}
                    disabled
                    className="w-full bg-[#0a0a0a] border border-white/5 rounded-xl px-4 py-3 text-base sm:text-sm text-slate-400 cursor-not-allowed"
                  />
                </div>
                
                <div className="flex gap-3 mt-6">
                  <button
                    type="button"
                    onClick={() => setIsProfileOpen(false)}
                    className="flex-1 min-h-[44px] py-3 border border-white/10 hover:bg-white/5 text-white rounded-xl font-bold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="flex-1 min-h-[44px] py-3 bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                  >
                    {savingProfile ? "Guardando..." : "Guardar"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
