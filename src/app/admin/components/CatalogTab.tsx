"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAdmin, State, Schedule } from "../context/AdminContext";
import ConfirmModal from "./ConfirmModal";
import { useSortableData, SortIcon } from "../../../hooks/useSortableData";
import { 
  collection, 
  query, 
  limit, 
  startAfter, 
  endBefore, 
  limitToLast, 
  getDocs, 
  getCountFromServer, 
  orderBy,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp
} from "firebase/firestore";
import { db } from "@/firebase/config";
import toast from "react-hot-toast";

const defaultStateForm = {
  name: "",
  capital: "",
};

const PAGE_SIZE_SUBS = 5;

export default function CatalogTab() {
  const {
    selectedYear,
    handleStateSubmit,
    handleDeleteState,
    refreshTrigger
  } = useAdmin();

  // Local state for loaded database data
  const [statesList, setStatesList] = useState<State[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [subscribers, setSubscribers] = useState<any[]>([]);
  const [subscribersCount, setSubscribersCount] = useState(0);
  const [subCurrentPage, setSubCurrentPage] = useState(1);
  const [subsPageDocs, setSubsPageDocs] = useState<{ [page: number]: { first: any; last: any } }>({});
  const [loading, setLoading] = useState(true);

  const { items: sortedStates, requestSort, sortConfig } = useSortableData(statesList);

  const [stateForm, setStateForm] = useState(defaultStateForm);
  const [editingStateId, setEditingStateId] = useState("");
  const [submittingState, setSubmittingState] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [stateToDelete, setStateToDelete] = useState<State | null>(null);

  // Schedule Templates state
  const [scheduleName, setScheduleName] = useState("");
  const [editingScheduleId, setEditingScheduleId] = useState("");
  const [scheduleToDelete, setScheduleToDelete] = useState<Schedule | null>(null);
  const [isConfirmScheduleOpen, setIsConfirmScheduleOpen] = useState(false);
  const [submittingSchedule, setSubmittingSchedule] = useState(false);

  // Fetch all catalogs on demand
  const fetchCatalogs = async () => {
    setLoading(true);
    try {
      // 1. Fetch States (Fully fetched since maximum 32 Mexican states)
      const statesSnap = await getDocs(query(collection(db, "states"), orderBy("name", "asc")));
      setStatesList(statesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as State)));

      // 2. Fetch Schedules (Fully fetched since typical size < 5 templates)
      const schedulesSnap = await getDocs(collection(db, "schedules"));
      setSchedules(schedulesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Schedule)));

      // 3. Fetch Subscribers/Newsletters (Paginated)
      await fetchSubscribersPage(1, "init");
    } catch (err) {
      console.error("Error loading catalogs:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchSubscribersPage = async (page: number, direction: "next" | "prev" | "init" = "init") => {
    try {
      const collName = "newsLetters";
      
      // Count total subscribers
      const countSnap = await getCountFromServer(collection(db, collName));
      setSubscribersCount(countSnap.data().count);

      let q;
      const ref = collection(db, collName);

      if (direction === "next" && subsPageDocs[page - 1]?.last) {
        q = query(ref, limit(PAGE_SIZE_SUBS), startAfter(subsPageDocs[page - 1].last));
      } else if (direction === "prev" && subsPageDocs[page + 1]?.first) {
        q = query(ref, limitToLast(PAGE_SIZE_SUBS), endBefore(subsPageDocs[page + 1].first));
      } else {
        q = query(ref, limit(PAGE_SIZE_SUBS));
      }

      const snap = await getDocs(q);
      const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setSubscribers(data);

      if (!snap.empty) {
        setSubsPageDocs(prev => ({
          ...prev,
          [page]: {
            first: snap.docs[0],
            last: snap.docs[snap.docs.length - 1]
          }
        }));
      }
    } catch (err) {
      console.error("Error paginating subscribers:", err);
    }
  };

  useEffect(() => {
    fetchCatalogs();
  }, [refreshTrigger]);

  const handleNextSubsPage = async () => {
    const nextPage = subCurrentPage + 1;
    if (nextPage <= Math.ceil(subscribersCount / PAGE_SIZE_SUBS)) {
      await fetchSubscribersPage(nextPage, "next");
      setSubCurrentPage(nextPage);
    }
  };

  const handlePrevSubsPage = async () => {
    const prevPage = subCurrentPage - 1;
    if (prevPage >= 1) {
      await fetchSubscribersPage(prevPage, "prev");
      setSubCurrentPage(prevPage);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingState(true);
    try {
      const success = await handleStateSubmit(stateForm, editingStateId);
      if (success) {
        setStateForm(defaultStateForm);
        setEditingStateId("");
      }
    } finally {
      setSubmittingState(false);
    }
  };

  const openEditState = (state: State) => {
    setEditingStateId(state.id);
    setStateForm({
      name: state.name || "",
      capital: state.capital || "",
    });
  };

  const cancelEditState = () => {
    setEditingStateId("");
    setStateForm(defaultStateForm);
  };

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleName.trim()) return;
    setSubmittingSchedule(true);
    try {
      if (editingScheduleId) {
        await updateDoc(doc(db, "schedules", editingScheduleId), {
          name: scheduleName.trim(),
        });
        toast.success("Plantilla de horario actualizada.");
      } else {
        await addDoc(collection(db, "schedules"), {
          name: scheduleName.trim(),
          createdAt: serverTimestamp(),
        });
        toast.success("Nueva plantilla de horario agregada.");
      }
      setScheduleName("");
      setEditingScheduleId("");
      await fetchCatalogs();
    } catch (err) {
      console.error("Error saving schedule:", err);
      toast.error("Error al guardar la plantilla de horario.");
    } finally {
      setSubmittingSchedule(false);
    }
  };

  const handleScheduleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, "schedules", id));
      toast.success("Plantilla de horario eliminada.");
      setIsConfirmScheduleOpen(false);
      setScheduleToDelete(null);
      await fetchCatalogs();
    } catch (err) {
      console.error("Error deleting schedule:", err);
      toast.error("Error al eliminar la plantilla de horario.");
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid grid-cols-1 lg:grid-cols-2 gap-8">

      {/* STATES MANAGEMENT */}
      <div className="flex flex-col gap-6">
        <div className="bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl">
          <h3 className="text-lg font-bold text-white mb-6 border-b border-white/5 pb-2">
            {editingStateId ? "Editar Estado de la República" : "Registrar Estado de la República"}
          </h3>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-4 sm:items-end">
            <div className="flex-1 flex flex-col gap-1">
              <label htmlFor="catalog-state-name" className="text-xs text-slate-400">Nombre del Estado</label>
              <input
                id="catalog-state-name"
                type="text"
                placeholder="Ej. Puebla"
                value={stateForm.name}
                onChange={e => setStateForm({ ...stateForm, name: e.target.value })}
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-slate-600 text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                required
              />
            </div>
            <div className="flex-1 flex flex-col gap-1">
              <label htmlFor="catalog-state-capital" className="text-xs text-slate-400">Capital</label>
              <input
                id="catalog-state-capital"
                type="text"
                placeholder="Ej. Puebla de Zaragoza"
                value={stateForm.capital}
                onChange={e => setStateForm({ ...stateForm, capital: e.target.value })}
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-slate-600 text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                required
              />
            </div>
            <div className="flex gap-2">
              {editingStateId && (
                <button
                  type="button"
                  onClick={cancelEditState}
                  className="bg-white/5 hover:bg-white/10 text-white font-bold px-4 min-h-[44px] sm:min-h-[40px] rounded-xl border border-white/10 transition-colors text-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={submittingState}
                className="w-full sm:w-auto bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 text-white font-bold px-6 min-h-[44px] sm:min-h-[40px] rounded-xl transition-colors text-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                {submittingState ? "Guardando..." : editingStateId ? "Guardar" : "Registrar"}
              </button>
            </div>
          </form>
        </div>

        <div className="bg-[#111] border border-white/10 rounded-2xl overflow-hidden shadow-xl">
          <div className="p-5 border-b border-white/5 bg-white/5">
            <h3 className="font-bold text-white text-sm uppercase tracking-wider">Catálogo de Estados</h3>
          </div>
          <div className="overflow-y-auto max-h-[400px]">
            {loading ? (
              <div className="p-8 text-center text-slate-400">Cargando estados...</div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-slate-400 uppercase tracking-widest bg-white/2">
                    <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("id")}>
                      UID <SortIcon active={sortConfig?.key === "id"} direction={sortConfig?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("name")}>
                      Nombre <SortIcon active={sortConfig?.key === "name"} direction={sortConfig?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("capital")}>
                      Capital <SortIcon active={sortConfig?.key === "capital"} direction={sortConfig?.direction || null} />
                    </th>
                    <th className="p-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedStates.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-slate-500 text-sm">
                        No hay estados registrados.
                      </td>
                    </tr>
                  ) : (
                    sortedStates.map((state) => (
                      <tr key={state.id} className="border-b border-white/5 hover:bg-white/2 text-sm text-slate-300">
                        <td className="p-4 text-xs font-mono text-slate-500 max-w-[120px] truncate">{state.id}</td>
                        <td className="p-4 font-semibold text-white">{state.name}</td>
                        <td className="p-4 text-slate-400">{state.capital}</td>
                        <td className="p-4 text-center">
                          <div className="flex gap-2 justify-center">
                            <button
                              type="button"
                              onClick={() => openEditState(state)}
                              aria-label={`Editar estado ${state.name}`}
                              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-white/5 hover:bg-[#006828] text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                              title="Editar"
                            >
                              ✏️
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setStateToDelete(state);
                                setIsConfirmOpen(true);
                              }}
                              aria-label={`Eliminar estado ${state.name}`}
                              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                              title="Eliminar"
                            >
                              🗑️
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* SCHEDULES, SERVICES AND SUBSCRIBERS INFO */}
      <div className="bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl flex flex-col gap-6">
        <h3 className="text-lg font-bold text-white mb-2 border-b border-white/5 pb-2">Catálogos Auxiliares</h3>

        <div className="p-5 rounded-xl border border-white/10 bg-white/2 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-white/5 pb-2">
            <h4 className="font-bold text-white flex items-center gap-2">
              🕐 Plantillas de Horarios ({schedules.length})
            </h4>
          </div>

          {/* Formulario para agregar / editar plantilla de horario */}
          <form onSubmit={handleScheduleSubmit} className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <input
              type="text"
              aria-label="Nombre de plantilla de horario"
              placeholder="Ej. 10:00 Hrs. a 18:00 Hrs."
              value={scheduleName}
              onChange={(e) => setScheduleName(e.target.value)}
              className="flex-1 bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2.5 text-white placeholder-slate-600 text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              required
            />
            <div className="flex gap-2">
              {editingScheduleId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingScheduleId("");
                    setScheduleName("");
                  }}
                  className="bg-white/5 hover:bg-white/10 text-white font-bold px-3 min-h-[44px] sm:min-h-[38px] rounded-xl text-xs transition-colors border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={submittingSchedule}
                className="flex-1 sm:flex-none bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 text-white font-bold px-4 min-h-[44px] sm:min-h-[38px] rounded-xl text-xs transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                {editingScheduleId ? "Guardar" : "Agregar +"}
              </button>
            </div>
          </form>

          {/* Lista editable de plantillas de horario */}
          <div className="flex flex-col gap-2 max-h-[220px] overflow-y-auto pr-1">
            {loading ? (
              <p className="text-xs text-slate-500">Cargando horarios...</p>
            ) : schedules.length === 0 ? (
              <p className="text-xs text-slate-500">No hay plantillas registradas. Agrega una arriba.</p>
            ) : (
              schedules.map(sch => (
                <div key={sch.id} className="flex items-center justify-between border-b border-white/5 pb-2 pt-1 text-xs text-slate-300 gap-2">
                  <span className="font-medium text-white">{sch.name}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingScheduleId(sch.id);
                        setScheduleName(sch.name);
                      }}
                      aria-label={`Editar plantilla ${sch.name}`}
                      className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-white/5 hover:bg-[#006828] text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                      title="Editar plantilla"
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleToDelete(sch);
                        setIsConfirmScheduleOpen(true);
                      }}
                      aria-label={`Eliminar plantilla ${sch.name}`}
                      className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                      title="Eliminar plantilla"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-white/10 bg-white/2 flex flex-col justify-between min-h-[220px]">
          <div>
            <h4 className="font-bold text-white mb-2 flex items-center gap-2">
              😊 Suscriptores Boletín ({subscribersCount})
            </h4>
            <div className="overflow-y-auto max-h-[150px] flex flex-col gap-1.5 mt-2">
              {loading ? (
                <p className="text-xs text-slate-500">Cargando suscriptores...</p>
              ) : (
                subscribers.map((sub, idx) => (
                  <div key={sub.id || idx} className="flex items-center justify-between border-b border-white/5 pb-1 text-xs text-slate-400">
                    <span className="truncate max-w-[200px]" title={sub.newsLetterEmail || sub.email}>
                      {sub.newsLetterEmail || sub.email || "Sin correo"}
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono select-all truncate max-w-[80px]">
                      {sub.id}
                    </span>
                  </div>
                ))
              )}
              {!loading && subscribers.length === 0 && (
                <p className="text-xs text-slate-500">No hay suscriptores registrados.</p>
              )}
            </div>
          </div>

          {/* SUBSCRIBERS PAGINATION CONTROLS */}
          {subscribersCount > PAGE_SIZE_SUBS && (
            <div className="flex justify-between items-center mt-4 border-t border-white/5 pt-2 text-xs text-slate-400">
              <span>Pág {subCurrentPage} de {Math.ceil(subscribersCount / PAGE_SIZE_SUBS)}</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handlePrevSubsPage}
                  disabled={subCurrentPage === 1 || loading}
                  aria-label="Página anterior de suscriptores"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 text-white font-bold rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  ◀
                </button>
                <button
                  type="button"
                  onClick={handleNextSubsPage}
                  disabled={subCurrentPage >= Math.ceil(subscribersCount / PAGE_SIZE_SUBS) || loading}
                  aria-label="Página siguiente de suscriptores"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 text-white font-bold rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  ▶
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 rounded-xl border border-white/10 bg-white/2">
          <h4 className="font-bold text-white mb-2 flex items-center gap-2">❓ FAQs del Sistema</h4>
          <p className="text-xs text-slate-400 leading-relaxed">
            Las preguntas frecuentes mostradas en la landing page y en los formularios están ligadas a la colección <code className="bg-[#0a0a0a] px-1 py-0.5 rounded text-white font-mono">faqs</code> en Firestore. Se administran mediante la base de datos central.
          </p>
        </div>
      </div>
      <AnimatePresence>
        {isConfirmOpen && stateToDelete && (
          <ConfirmModal
            isOpen={isConfirmOpen}
            onClose={() => {
              setIsConfirmOpen(false);
              setStateToDelete(null);
            }}
            onConfirm={() => handleDeleteState(stateToDelete.id)}
            title="Eliminar Estado"
            message={`¿Deseas eliminar el estado "${stateToDelete.name}" del catálogo permanentemente?`}
          />
        )}
        {isConfirmScheduleOpen && scheduleToDelete && (
          <ConfirmModal
            isOpen={isConfirmScheduleOpen}
            onClose={() => {
              setIsConfirmScheduleOpen(false);
              setScheduleToDelete(null);
            }}
            onConfirm={() => handleScheduleDelete(scheduleToDelete.id)}
            title="Eliminar Plantilla de Horario"
            message={`¿Deseas eliminar la plantilla de horario "${scheduleToDelete.name}" permanentemente?`}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
