"use client";

import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useAdmin, DayTrip, Contact, DBUser, Schedule } from "../context/AdminContext";
import { collection, getDocs, query, orderBy } from "firebase/firestore";
import { db } from "@/firebase/config";
import SearchablePlaceSelect from "./SearchablePlaceSelect";
import TouchDatePicker from "./TouchDatePicker";

interface CampaignModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaign: DayTrip | null;
}

const defaultForm = {
  title: "Jornada por la Salud",
  author: "",
  selectedPlaceId: "",
  selectedScheduleId: "",
  picture: "",
  startDateStr: "",
  endDateStr: "",
};

export default function CampaignModal({ isOpen, onClose, campaign }: CampaignModalProps) {
  const { handleCampaignSubmit } = useAdmin();
  
  const [dbUsers, setDbUsers] = useState<DBUser[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState(defaultForm);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        if (document.querySelector('[data-nested-dialog="true"]')) return;
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, submitting, onClose]);

  // Fetch selection options under demand when modal opens
  useEffect(() => {
    if (isOpen) {
      const loadOptions = async () => {
        setLoading(true);
        try {
          const usersSnap = await getDocs(collection(db, "users"));
          setDbUsers(usersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as DBUser)));

          const contactsSnap = await getDocs(query(collection(db, "contacts"), orderBy("place", "asc")));
          setContacts(contactsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Contact)));

          const schedulesSnap = await getDocs(collection(db, "schedules"));
          setSchedules(schedulesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Schedule)));
        } catch (err) {
          console.error("Error loading options for campaign creation:", err);
        } finally {
          setLoading(false);
        }
      };
      loadOptions();
    }
  }, [isOpen]);

  useEffect(() => {
    if (campaign && contacts.length > 0) {
      const matchedPlace = contacts.find(c => c.place === campaign.place || c.contactName === campaign.place);
      const matchedSchedule = schedules.find(s => s.name === campaign.time);
      
      const startStr = campaign.year 
        ? `${campaign.year}-${String(campaign.month).padStart(2, "0")}-${String(campaign.day).padStart(2, "0")}`
        : "";
      const endStr = campaign.endYear 
        ? `${campaign.endYear}-${String(campaign.endMonth || campaign.month).padStart(2, "0")}-${String(campaign.endDay || campaign.day).padStart(2, "0")}`
        : (campaign.year ? `${campaign.year}-${String(campaign.month).padStart(2, "0")}-${String(campaign.day).padStart(2, "0")}` : "");

      setForm({
        title: campaign.title || "Jornada por la Salud",
        author: campaign.author || "",
        selectedPlaceId: matchedPlace?.id || "",
        selectedScheduleId: matchedSchedule?.id || "",
        picture: campaign.picture || "",
        startDateStr: startStr,
        endDateStr: endStr,
      });
    } else {
      setForm(defaultForm);
    }
  }, [campaign, contacts, schedules, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const success = await handleCampaignSubmit(
        form,
        !!campaign,
        campaign?.uuid || ""
      );
      if (success) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="campaign-modal-title"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-[#161616] border border-white/10 w-full max-w-2xl rounded-3xl p-6 md:p-8 shadow-2xl relative flex flex-col max-h-[90dvh] overflow-y-auto"
      >
        <div className="absolute top-0 left-0 w-full h-1 bg-[#006828]" />
        
        <div className="flex items-center justify-between gap-4 mb-6">
          <h3 id="campaign-modal-title" className="text-xl font-bold text-white">
            {campaign ? "Editar Datos de la Jornada" : "Crear Nueva Jornada de Salud"}
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Cerrar modal"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-50 text-slate-400 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] shrink-0"
          >
            ✕
          </button>
        </div>
        
        {loading ? (
          <div className="text-center py-12 text-slate-400">Cargando opciones de formulario...</div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <label htmlFor="campaign-title" className="text-xs text-slate-400">Título / Nombre de Campaña <span className="text-red-400">*</span></label>
              <input
                id="campaign-title"
                type="text"
                placeholder="Ej. Jornada por la Salud Visual"
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-slate-600 text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                required
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="flex flex-col gap-1">
                <label htmlFor="campaign-author" className="text-xs text-slate-400">Responsable (Encargado) <span className="text-red-400">*</span></label>
                <select
                  id="campaign-author"
                  value={form.author}
                  onChange={e => setForm({ ...form, author: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-white text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] appearance-none"
                  required
                >
                  <option value="">Selecciona encargado</option>
                  {dbUsers.map(usr => (
                    <option key={usr.id} value={`${usr.name} ${usr.lastname || ""}`.trim()}>
                      {usr.name} {usr.lastname || ""} ({usr.email})
                    </option>
                  ))}
                  {dbUsers.length === 0 && (
                    <option value="Lic. Opt. Guillermo Osornio">
                      Lic. Opt. Guillermo Osornio (Predeterminado)
                    </option>
                  )}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">
                  Establecimiento (Directorio) <span className="text-red-400">*</span>
                </span>
                <SearchablePlaceSelect
                  contacts={contacts}
                  selectedPlaceId={form.selectedPlaceId}
                  onSelect={(contactId) => setForm({ ...form, selectedPlaceId: contactId })}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="flex flex-col gap-1">
                <label htmlFor="campaign-schedule" className="text-xs text-slate-400">Horario de Atención</label>
                <select
                  id="campaign-schedule"
                  value={form.selectedScheduleId}
                  onChange={e => setForm({ ...form, selectedScheduleId: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-white text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] appearance-none"
                >
                  <option value="">Selecciona plantilla horario</option>
                  {schedules.map(sch => (
                    <option key={sch.id} value={sch.id}>{sch.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="campaign-picture" className="text-xs text-slate-400">URL Imagen Banner</label>
                <input
                  id="campaign-picture"
                  type="text"
                  placeholder="https://..."
                  value={form.picture}
                  onChange={e => setForm({ ...form, picture: e.target.value })}
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-slate-600 text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <TouchDatePicker
                label="Fecha de Inicio"
                type="start"
                placeholder="¿Qué día arranca la jornada?"
                subtitle="Toca para definir la fecha de inicio"
                value={form.startDateStr}
                onChange={(newStart) => {
                  if (!form.endDateStr || form.endDateStr < newStart) {
                    setForm({ ...form, startDateStr: newStart, endDateStr: newStart });
                  } else {
                    setForm({ ...form, startDateStr: newStart });
                  }
                }}
                required
              />

              <TouchDatePicker
                label="Fecha de Cierre"
                type="end"
                placeholder="¿Qué día concluyen las consultas?"
                subtitle={
                  form.startDateStr
                    ? "Mismo día por defecto (o extiende la fecha)"
                    : "Primero elige el inicio o define el cierre"
                }
                value={form.endDateStr}
                onChange={(newEnd) => setForm({ ...form, endDateStr: newEnd })}
                minDate={form.startDateStr}
                referenceStartDate={form.startDateStr}
                required
              />
            </div>

            <div className="flex gap-4 justify-end mt-4">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-6 min-h-[44px] border border-white/10 hover:border-white/20 disabled:opacity-50 rounded-full text-sm font-bold text-slate-300 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-6 min-h-[44px] bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 text-white rounded-full font-bold text-sm shadow-[0_0_15px_rgba(0,104,40,0.3)] transition-colors cursor-pointer flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                {submitting && <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                {submitting ? "Guardando..." : campaign ? "Guardar Cambios" : "Crear Jornada"}
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}
