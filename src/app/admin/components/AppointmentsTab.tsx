"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAdmin, Folio, DayTrip } from "../context/AdminContext";
import ConfirmModal from "./ConfirmModal";
import { useSortableData, SortIcon } from "../../../hooks/useSortableData";
import { 
  collection, 
  query, 
  where, 
  limit, 
  startAfter, 
  endBefore, 
  limitToLast, 
  getDocs, 
  getCountFromServer,
  doc,
  getDoc
} from "firebase/firestore";
import { db } from "@/firebase/config";
import toast from "react-hot-toast";
import { formatDateStr } from "../../../utils/dateFormatter";
import { exportFoliosToCsv } from "@/utils/exportToCsv";

function formatAppointmentTime(folio: Folio): string {
  if (folio.hour && folio.hour.trim()) {
    return folio.hourEnd ? `${folio.hour} – ${folio.hourEnd}` : folio.hour;
  }
  if (folio.createdAt) {
    try {
      const date = typeof folio.createdAt.toDate === "function" 
        ? folio.createdAt.toDate() 
        : new Date(folio.createdAt);
      if (!isNaN(date.getTime())) {
        return date.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true });
      }
    } catch (e) {
      // ignore
    }
  }
  return "Sin hora";
}

const PAGE_SIZE = 10;

export default function AppointmentsTab() {
  const {
    selectedYear,
    handleToggleFolioActive,
    handleDeleteFolio,
    refreshTrigger
  } = useAdmin();

  const [folios, setFolios] = useState<Folio[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [pageDocs, setPageDocs] = useState<{ [page: number]: { first: any; last: any } }>({});
  const [folioSearch, setFolioSearch] = useState("");
  const [activeSearch, setActiveSearch] = useState("");

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [folioToDelete, setFolioToDelete] = useState<any | null>(null);

  // States for campaign details modal
  const [selectedCampaign, setSelectedCampaign] = useState<DayTrip | null>(null);
  const [loadingCampaign, setLoadingCampaign] = useState(false);
  const [isCampaignDetailsOpen, setIsCampaignDetailsOpen] = useState(false);

  const { items: sortedFolios, requestSort, sortConfig } = useSortableData(folios);

  // Count total folios for selected year
  const fetchCount = async () => {
    try {
      const campSnap = await getDocs(
        query(collection(db, "dayTrip"), where("year", "==", selectedYear))
      );
      const campaignIds = campSnap.docs.map(doc => doc.id);
      
      if (campaignIds.length === 0) {
        setTotalCount(0);
        return;
      }

      // Count folios belonging to those campaigns (chunked to 30)
      const q = query(
        collection(db, "folios"),
        where("dayTrip", "in", campaignIds.slice(0, 30))
      );
      const snap = await getCountFromServer(q);
      setTotalCount(snap.data().count);
    } catch (err) {
      console.error("Error counting folios:", err);
    }
  };

  // Fetch folios
  const fetchFolios = async (page: number, direction: "next" | "prev" | "init" = "init", searchStr = "") => {
    setLoading(true);
    try {
      let q;
      const foliosRef = collection(db, "folios");

      if (searchStr.trim() !== "") {
        const s = searchStr.trim();
        if (s.length === 5 || s.length === 6) {
          // Exact folio code
          q = query(foliosRef, where("code", "==", s.toUpperCase()), limit(PAGE_SIZE));
        } else if (s.includes("@")) {
          // Exact email
          q = query(foliosRef, where("email", "==", s.toLowerCase()), limit(PAGE_SIZE));
        } else {
          // Name prefix
          const formattedSearch = s.charAt(0).toUpperCase() + s.slice(1);
          q = query(
            foliosRef,
            where("name", ">=", formattedSearch),
            where("name", "<=", formattedSearch + "\uf8ff"),
            limit(PAGE_SIZE)
          );
        }

        const snap = await getDocs(q);
        const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Folio));
        setFolios(data);
        setTotalCount(data.length);
        return;
      }

      // Regular list mode
      const campSnap = await getDocs(
        query(collection(db, "dayTrip"), where("year", "==", selectedYear))
      );
      const campaignIds = campSnap.docs.map(doc => doc.id);
      
      if (campaignIds.length === 0) {
        setFolios([]);
        setLoading(false);
        return;
      }

      const activeCampaignIds = campaignIds.slice(0, 30);

      if (direction === "next" && pageDocs[page - 1]?.last) {
        q = query(
          foliosRef,
          where("dayTrip", "in", activeCampaignIds),
          startAfter(pageDocs[page - 1].last),
          limit(PAGE_SIZE)
        );
      } else if (direction === "prev" && pageDocs[page + 1]?.first) {
        q = query(
          foliosRef,
          where("dayTrip", "in", activeCampaignIds),
          endBefore(pageDocs[page + 1].first),
          limitToLast(PAGE_SIZE)
        );
      } else {
        q = query(
          foliosRef,
          where("dayTrip", "in", activeCampaignIds),
          limit(PAGE_SIZE)
        );
      }

      const snap = await getDocs(q);
      const data = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Folio));
      setFolios(data);

      if (!snap.empty) {
        setPageDocs(prev => ({
          ...prev,
          [page]: {
            first: snap.docs[0],
            last: snap.docs[snap.docs.length - 1]
          }
        }));
      }
    } catch (err) {
      console.error("Error fetching folios:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCount();
    fetchFolios(1, "init", folioSearch);
    setCurrentPage(1);
  }, [selectedYear, refreshTrigger]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveSearch(folioSearch);
    setCurrentPage(1);
    fetchFolios(1, "init", folioSearch);
  };

  const handleClearSearch = () => {
    setFolioSearch("");
    setActiveSearch("");
    setCurrentPage(1);
    fetchFolios(1, "init", "");
  };

  const handleNextPage = () => {
    const nextPage = currentPage + 1;
    if (nextPage <= Math.ceil(totalCount / PAGE_SIZE)) {
      fetchFolios(nextPage, "next", activeSearch);
      setCurrentPage(nextPage);
    }
  };

  const handlePrevPage = () => {
    const prevPage = currentPage - 1;
    if (prevPage >= 1) {
      fetchFolios(prevPage, "prev", activeSearch);
      setCurrentPage(prevPage);
    }
  };

  const handleViewCampaign = async (campaignId: string) => {
    if (!campaignId) return;
    setLoadingCampaign(true);
    setIsCampaignDetailsOpen(true);
    try {
      const campDoc = await getDoc(doc(db, "dayTrip", campaignId));
      if (campDoc.exists()) {
        setSelectedCampaign({ uuid: campDoc.id, ...campDoc.data() } as unknown as DayTrip);
      } else {
        setSelectedCampaign(null);
        toast.error("No se encontró la información de la campaña.");
      }
    } catch (err) {
      console.error("Error fetching campaign details:", err);
      toast.error("Error al cargar la información de la campaña.");
    } finally {
      setLoadingCampaign(false);
    }
  };

  useEffect(() => {
    if (!isCampaignDetailsOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsCampaignDetailsOpen(false);
        setSelectedCampaign(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isCampaignDetailsOpen]);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-6">
      
      {/* SEARCH AND BAR HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl">
        <div>
          <h3 className="font-bold text-white">Control de Citas & Folios</h3>
          <p className="text-xs text-slate-400 mt-1">Busca folios por código exacto, correo o iniciales del nombre.</p>
        </div>
        
        <form onSubmit={handleSearchSubmit} className="w-full sm:w-auto flex gap-2">
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              aria-label="Buscar por Folio, Nombre o Email"
              placeholder="Buscar por Folio, Nombre o Email..."
              value={folioSearch}
              onChange={e => setFolioSearch(e.target.value)}
              className="w-full sm:w-80 bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 pr-11 text-white placeholder-slate-600 text-base sm:text-sm focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80]"
            />
            {folioSearch && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Limpiar búsqueda"
                className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center text-slate-400 hover:text-white text-xs font-bold cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                ✕
              </button>
            )}
          </div>
          <button 
            type="submit" 
            className="bg-[#006828] hover:bg-[#00501f] text-white px-5 min-h-[44px] sm:min-h-[40px] rounded-xl font-bold text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] shrink-0"
          >
            Buscar
          </button>
        </form>
      </div>

      {/* APPOINTMENTS FOLIO LIST TABLE */}
      <div className="bg-[#111] border border-white/10 rounded-2xl overflow-hidden shadow-xl flex flex-col justify-between">
        <div>
          <div className="p-5 border-b border-white/5 bg-white/5 flex flex-wrap justify-between items-center gap-3">
            <h3 className="font-bold text-white text-sm uppercase tracking-wider">
              {activeSearch ? `Resultados de Búsqueda: "${activeSearch}"` : `Listado General de Pacientes (${selectedYear})`}
            </h3>
            {folios.length > 0 && (
              <button
                type="button"
                onClick={() => exportFoliosToCsv(folios, `Control_de_Citas_${selectedYear}.csv`)}
                className="px-3.5 min-h-[44px] sm:min-h-[36px] bg-[#006828] hover:bg-[#00501f] text-white rounded-xl font-bold transition-all text-xs flex items-center gap-2 shadow-[0_0_15px_rgba(0,104,40,0.3)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Exportar a Excel (.csv)
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-8 text-center text-slate-400">Cargando citas...</div>
          ) : (
            <>
              {/* Mobile Stacked Cards */}
              <div className="md:hidden divide-y divide-white/5">
                {sortedFolios.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 text-sm">
                    No se encontraron citas o folios registrados.
                  </div>
                ) : (
                  sortedFolios.map((folio) => (
                    <div key={folio.id} className="p-4 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-base font-black text-[#4ade80] tracking-wider select-all">
                          {folio.code || folio.id}
                        </span>
                        <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                          folio.active
                            ? "bg-[#006828]/20 text-[#4ade80]"
                            : "bg-white/5 text-slate-400"
                        }`}>
                          {folio.active ? "Activo" : "Completado"}
                        </span>
                      </div>
                      <p className="font-semibold text-white text-sm">{folio.name}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 border border-white/10">
                          <span aria-hidden="true">🕐</span> {formatAppointmentTime(folio)}
                        </span>
                        <span className="text-slate-400">
                          {folio.campaignDate || (folio.day && folio.month && folio.year ? `${folio.day}/${folio.month}/${folio.year}` : "-")}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 space-y-0.5">
                        {folio.email && <p className="truncate">{folio.email}</p>}
                        {folio.cellphone && <p>{folio.cellphone}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleViewCampaign(folio.dayTrip)}
                        className="text-xs text-slate-400 hover:text-[#4ade80] underline text-left w-max cursor-pointer"
                      >
                        {folio.campaignTitle || folio.dayTrip}
                      </button>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleToggleFolioActive(folio)}
                          className={`flex-1 min-h-[44px] rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            folio.active
                              ? "bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white"
                              : "bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white"
                          }`}
                        >
                          {folio.active ? "Completar" : "Reactivar"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFolioToDelete(folio);
                            setIsConfirmOpen(true);
                          }}
                          aria-label={`Eliminar cita de ${folio.name}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-xl transition-colors cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 text-xs text-slate-400 uppercase tracking-widest bg-white/2">
                      <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("code")}>
                        Folio / Status <SortIcon active={sortConfig?.key === "code"} direction={sortConfig?.direction || null} />
                      </th>
                      <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("hour")}>
                        Hora Cita <SortIcon active={sortConfig?.key === "hour"} direction={sortConfig?.direction || null} />
                      </th>
                      <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("name")}>
                        Paciente <SortIcon active={sortConfig?.key === "name"} direction={sortConfig?.direction || null} />
                      </th>
                      <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("email")}>
                        Correo <SortIcon active={sortConfig?.key === "email"} direction={sortConfig?.direction || null} />
                      </th>
                      <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("cellphone")}>
                        Celular <SortIcon active={sortConfig?.key === "cellphone"} direction={sortConfig?.direction || null} />
                      </th>
                      <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("campaignTitle")}>
                        Campaña <SortIcon active={sortConfig?.key === "campaignTitle"} direction={sortConfig?.direction || null} />
                      </th>
                      <th className="p-4 cursor-pointer hover:bg-white/5 transition-colors" onClick={() => requestSort("day")}>
                        Fecha Campaña <SortIcon active={sortConfig?.key === "day"} direction={sortConfig?.direction || null} />
                      </th>
                      <th className="p-4 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedFolios.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-slate-500 text-sm">
                          No se encontraron citas o folios registrados.
                        </td>
                      </tr>
                    ) : (
                      sortedFolios.map((folio) => (
                        <tr key={folio.id} className="border-b border-white/5 hover:bg-white/2 text-sm text-slate-300">
                          <td className="p-4">
                            <span className="font-mono text-base font-black text-[#4ade80] tracking-wider select-all">
                              {folio.code || folio.id}
                            </span>
                            <span className={`ml-3 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              folio.active 
                                ? "bg-[#006828]/20 text-[#4ade80]" 
                                : "bg-white/5 text-slate-500"
                            }`}>
                              {folio.active ? "Activo" : "Completado"}
                            </span>
                          </td>
                          <td className="p-4">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-xs font-bold text-slate-200 whitespace-nowrap">
                              <span aria-hidden="true">🕐</span>
                              <span>{formatAppointmentTime(folio)}</span>
                            </span>
                          </td>
                          <td className="p-4 font-semibold text-white">{folio.name}</td>
                          <td className="p-4 text-xs text-slate-400">{folio.email}</td>
                          <td className="p-4 text-xs text-slate-400">{folio.cellphone}</td>
                          <td className="p-4 text-xs max-w-[150px] truncate" title={folio.campaignTitle || folio.dayTrip}>
                            <button
                              type="button"
                              onClick={() => handleViewCampaign(folio.dayTrip)}
                              className="text-slate-400 hover:text-[#4ade80] underline cursor-pointer text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] rounded"
                            >
                              {folio.campaignTitle || folio.dayTrip}
                            </button>
                          </td>
                          <td className="p-4 text-xs text-slate-400 font-semibold">
                            {folio.campaignDate || (folio.day && folio.month && folio.year ? `${folio.day}/${folio.month}/${folio.year}` : "-")}
                          </td>
                          <td className="p-4">
                            <div className="flex gap-2 justify-center items-center">
                              <button
                                type="button"
                                onClick={() => handleToggleFolioActive(folio)}
                                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] ${
                                  folio.active 
                                    ? "bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white" 
                                    : "bg-white/5 hover:bg-white/15 text-slate-400 hover:text-white"
                                }`}
                              >
                                {folio.active ? "Completar" : "Reactivar"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setFolioToDelete(folio);
                                  setIsConfirmOpen(true);
                                }}
                                aria-label={`Eliminar cita de ${folio.name}`}
                                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                                title="Eliminar permanentemente"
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
              </div>
            </>
          )}
        </div>

        {/* PAGINATION CONTROLS */}
        {!activeSearch && (
          <div className="p-4 border-t border-white/5 bg-white/2 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <div>
              Mostrando {folios.length > 0 ? (currentPage - 1) * PAGE_SIZE + 1 : 0} - {Math.min(currentPage * PAGE_SIZE, totalCount)} de {totalCount} citas
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handlePrevPage}
                disabled={currentPage === 1 || loading}
                className="px-4 min-h-[44px] sm:min-h-[36px] bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 text-white font-bold rounded-lg border border-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={handleNextPage}
                disabled={currentPage >= Math.ceil(totalCount / PAGE_SIZE) || loading}
                className="px-4 min-h-[44px] sm:min-h-[36px] bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 text-white font-bold rounded-lg border border-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>

      {/* CONFIRMATION DELETE MODAL */}
      <AnimatePresence>
        {isConfirmOpen && folioToDelete && (
          <ConfirmModal
            isOpen={isConfirmOpen}
            onClose={() => {
              setIsConfirmOpen(false);
              setFolioToDelete(null);
            }}
            onConfirm={() => handleDeleteFolio(folioToDelete.code || folioToDelete.id)}
            title="Eliminar Cita"
            message={`¿Estás seguro de que quieres eliminar la cita con folio ${folioToDelete.code || folioToDelete.id} a nombre de "${folioToDelete.name}" permanentemente? Esta acción no se puede deshacer.`}
          />
        )}
      </AnimatePresence>

      {/* CAMPAIGN DETAILS MODAL */}
      <AnimatePresence>
        {isCampaignDetailsOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm"
            onClick={() => {
              setIsCampaignDetailsOpen(false);
              setSelectedCampaign(null);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="campaign-details-modal-title"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#161616] border border-white/10 w-full max-w-lg rounded-3xl overflow-hidden shadow-2xl relative flex flex-col max-h-[85dvh]"
            >
              <div className="absolute top-0 left-0 w-full h-1 bg-[#006828]" />
              
              <div className="p-6 md:p-8 flex justify-between items-center border-b border-white/5 shrink-0 gap-3">
                <div className="min-w-0">
                  <span className="text-[10px] bg-[#006828]/25 text-[#4ade80] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider">
                    Detalles de la Jornada
                  </span>
                  <h3 id="campaign-details-modal-title" className="text-xl font-bold text-white mt-1 font-sans truncate">
                    {loadingCampaign ? "Cargando..." : selectedCampaign?.title || "Jornada de Salud"}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsCampaignDetailsOpen(false);
                    setSelectedCampaign(null);
                  }}
                  aria-label="Cerrar detalles de la jornada"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] shrink-0"
                >
                  ✕
                </button>
              </div>

              <div className="p-6 md:p-8 overflow-y-auto flex-1 flex flex-col gap-4 text-sm text-slate-300 font-sans">
                {loadingCampaign ? (
                  <div className="py-12 text-center text-slate-400 flex flex-col items-center gap-3">
                    <div className="w-8 h-8 border-4 border-[#006828] border-t-transparent rounded-full animate-spin" />
                    <span>Obteniendo información de Firestore...</span>
                  </div>
                ) : selectedCampaign ? (
                  <div className="flex flex-col gap-4">
                    {selectedCampaign.picture && (
                      <div className="relative w-full h-40 rounded-xl overflow-hidden mb-2">
                        <img 
                          src={selectedCampaign.picture} 
                          alt={selectedCampaign.title}
                          loading="lazy"
                          className="object-cover w-full h-full"
                        />
                      </div>
                    )}
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-slate-500 font-bold uppercase">Establecimiento</span>
                        <span className="text-white font-semibold">{selectedCampaign.place}</span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-slate-500 font-bold uppercase">Responsable</span>
                        <span className="text-white font-semibold">{selectedCampaign.author}</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-slate-500 font-bold uppercase">Dirección Física</span>
                      <span className="text-white font-medium">{selectedCampaign.address}</span>
                      {selectedCampaign.maps && (
                        <a 
                          href={selectedCampaign.maps} 
                          target="_blank" 
                          rel="noreferrer" 
                          className="text-[#4ade80] hover:underline text-xs mt-1 w-max"
                        >
                          📍 Ver en Google Maps
                        </a>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-slate-500 font-bold uppercase">Ubicación</span>
                        <span className="text-white font-medium">
                          {selectedCampaign.municipality}, {selectedCampaign.state}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-slate-500 font-bold uppercase">Horario</span>
                        <span className="text-white font-medium">{selectedCampaign.time}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-slate-500 font-bold uppercase">Inicio</span>
                        <span className="text-[#4ade80] font-bold">{formatDateStr(selectedCampaign.date)}</span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-slate-500 font-bold uppercase">Cierre</span>
                        <span className="text-[#4ade80] font-bold">{formatDateStr(selectedCampaign.endDate)}</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-slate-500 font-bold uppercase">Estado de la Jornada</span>
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full w-max mt-1 ${
                        selectedCampaign.status === "active" 
                          ? "bg-[#006828]/20 text-[#4ade80]" 
                          : "bg-white/5 text-slate-500"
                      }`}>
                        {selectedCampaign.status === "active" ? "Activa / En Curso" : "Concluida / Archivada"}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-6 text-slate-500">
                    No se pudieron cargar los datos de la campaña.
                  </div>
                )}
              </div>

              <div className="p-6 md:p-8 bg-white/2 border-t border-white/5 shrink-0 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setIsCampaignDetailsOpen(false);
                    setSelectedCampaign(null);
                  }}
                  className="px-6 py-2 bg-white/5 hover:bg-white/10 text-white rounded-full font-bold transition-all border border-white/10 text-sm cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
