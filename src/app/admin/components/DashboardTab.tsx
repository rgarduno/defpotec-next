"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { useAdmin, DayTrip, DBUser } from "../context/AdminContext";
import CampaignModal from "./CampaignModal";
import PatientsModal from "./PatientsModal";
import NotifyPatientsModal from "./NotifyPatientsModal";
import ConfirmModal from "./ConfirmModal";
import { useSortableData, SortIcon } from "../../../hooks/useSortableData";
import { formatDateStr } from "../../../utils/dateFormatter";
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  getCountFromServer,
  limit 
} from "firebase/firestore";
import { db } from "@/firebase/config";

export default function DashboardTab() {
  const {
    selectedYear,
    handleToggleCampaignStatus,
    handleDeleteCampaign,
    refreshTrigger
  } = useAdmin();

  // Local state for loaded metrics and data
  const [campaigns, setCampaigns] = useState<DayTrip[]>([]);
  const [dbUsers, setDbUsers] = useState<DBUser[]>([]);
  const [foliosCount, setFoliosCount] = useState(0);
  const [subscribersCount, setSubscribersCount] = useState(0);
  const [usersCount, setUsersCount] = useState(0);
  const [monthlyData, setMonthlyData] = useState<number[]>(Array(12).fill(0));
  const [loading, setLoading] = useState(true);

  // Local state for modals
  const [isCampaignModalOpen, setIsCampaignModalOpen] = useState(false);
  const [isPatientsModalOpen, setIsPatientsModalOpen] = useState(false);
  const [isNotifyModalOpen, setIsNotifyModalOpen] = useState(false);
  const [selectedCampaignForModal, setSelectedCampaignForModal] = useState<DayTrip | null>(null);
  const [selectedCampaignForPatients, setSelectedCampaignForPatients] = useState<DayTrip | null>(null);
  const [selectedCampaignForNotify, setSelectedCampaignForNotify] = useState<DayTrip | null>(null);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [campaignToDelete, setCampaignToDelete] = useState<DayTrip | null>(null);

  // Fetch Dashboard Stats and Data
  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      // 1. Fetch campaigns for selected year
      const campaignsSnap = await getDocs(
        query(collection(db, "dayTrip"), where("year", "==", selectedYear))
      );
      const campaignData = campaignsSnap.docs.map(doc => ({ uuid: doc.id, ...doc.data() } as DayTrip));
      setCampaigns(campaignData);

      const campaignIds = campaignData.map(c => c.uuid);

      // 2. Fetch dbUsers (Administrators list)
      const usersSnap = await getDocs(collection(db, "users"));
      const usersData = usersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as DBUser));
      setDbUsers(usersData);
      setUsersCount(usersData.length);

      // 3. Count Subscribers/Newsletters
      const subsCountSnap = await getCountFromServer(collection(db, "newsLetters"));
      setSubscribersCount(subsCountSnap.data().count);

      // 4. Load Folios Count and Monthly Distribution (Chart 1)
      if (campaignIds.length > 0) {
        const activeIds = campaignIds.slice(0, 30); // Firestore limitation of 30 in 'in' queries
        const foliosSnap = await getDocs(
          query(collection(db, "folios"), where("dayTrip", "in", activeIds))
        );
        setFoliosCount(foliosSnap.size);

        // Compute monthly distribution
        const chartData = Array(12).fill(0);
        foliosSnap.docs.forEach(docSnap => {
          const f = docSnap.data();
          const camp = campaignData.find(c => c.uuid === f.dayTrip);
          if (camp && camp.month >= 1 && camp.month <= 12) {
            chartData[camp.month - 1] += 1;
          } else if (f.createdAt) {
            const date = f.createdAt.toDate ? f.createdAt.toDate() : new Date(f.createdAt);
            const m = date.getMonth();
            if (m >= 0 && m < 12) {
              chartData[m] += 1;
            }
          }
        });
        setMonthlyData(chartData);
      } else {
        setFoliosCount(0);
        setMonthlyData(Array(12).fill(0));
      }
    } catch (err) {
      console.error("Error loading dashboard statistics:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [selectedYear, refreshTrigger]);

  // Derived metrics
  const activeCampaigns = campaigns.filter(c => c.status === "active");
  const inactiveCampaigns = campaigns.filter(c => c.status === "inactive");

  const { items: sortedActiveCampaigns, requestSort: requestSortActive, sortConfig: sortConfigActive } = useSortableData(activeCampaigns);
  const { items: sortedInactiveCampaigns, requestSort: requestSortInactive, sortConfig: sortConfigInactive } = useSortableData(inactiveCampaigns);

  // Chart 2: Top States activity
  const stateCounts: { [key: string]: number } = {};
  campaigns.forEach(c => {
    if (c.state) {
      stateCounts[c.state] = (stateCounts[c.state] || 0) + 1;
    }
  });
  const topStates = Object.entries(stateCounts)
    .map(([state, count]) => ({ state, count }))
    .sort((a, b) => b.count - a.count);

  const handleEditClick = (campaign: DayTrip) => {
    setSelectedCampaignForModal(campaign);
    setIsCampaignModalOpen(true);
  };

  const handleCreateClick = () => {
    setSelectedCampaignForModal(null);
    setIsCampaignModalOpen(true);
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-8">
      
      {/* METRIC CARD GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Metric 1 */}
        <div className="bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl relative overflow-hidden flex flex-col justify-between h-32">
          <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-[#006828]/10 rounded-full blur-xl pointer-events-none" />
          <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">Jornadas Activas</p>
          <h2 className="text-3xl font-black text-[#4ade80]">{activeCampaigns.length}</h2>
          <p className="text-[10px] text-slate-500">De un total de {campaigns.length} registradas en {selectedYear}.</p>
        </div>

        {/* Metric 2 */}
        <Link 
          href="/admin/citas" 
          className="bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl relative overflow-hidden flex flex-col justify-between h-32 hover:border-[#006828]/50 hover:bg-white/2 transition-all duration-300 group cursor-pointer"
        >
          <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-white/5 rounded-full blur-xl pointer-events-none group-hover:bg-[#006828]/10 transition-all duration-300" />
          <p className="text-xs text-slate-400 font-bold uppercase tracking-widest group-hover:text-white transition-colors">Total Pacientes</p>
          <h2 className="text-3xl font-black text-white group-hover:text-[#4ade80] transition-colors">{foliosCount}</h2>
          <p className="text-[10px] text-slate-500">Pases generados para las jornadas del año.</p>
        </Link>

        {/* Metric 3 */}
        <Link 
          href="/admin/usuarios" 
          className="bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl relative overflow-hidden flex flex-col justify-between h-32 hover:border-[#9B0000]/50 hover:bg-white/2 transition-all duration-300 group cursor-pointer"
        >
          <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-[#9B0000]/10 rounded-full blur-xl pointer-events-none group-hover:bg-[#9B0000]/20 transition-all duration-300" />
          <p className="text-xs text-slate-400 font-bold uppercase tracking-widest group-hover:text-white transition-colors">Usuarios</p>
          <h2 className="text-3xl font-black text-[#f87171]">{usersCount}</h2>
          <p className="text-[10px] text-slate-500">Usuarios con credenciales de acceso al sistema.</p>
        </Link>

        {/* Metric 4 */}
        <div className="bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl relative overflow-hidden flex flex-col justify-between h-32">
          <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-[#4ade80]/5 rounded-full blur-xl pointer-events-none" />
          <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">Suscriptores Boletín</p>
          <h2 className="text-3xl font-black text-[#a7f3d0]">{subscribersCount}</h2>
          <p className="text-[10px] text-slate-500">Correos registrados para recibir información.</p>
        </div>
      </div>

      {/* CHARTS CONTAINER GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Chart 1: Monthly distribution */}
        <div className="lg:col-span-2 bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl flex flex-col justify-between min-h-[280px]">
          <div>
            <h3 className="font-bold text-white text-sm uppercase tracking-wider mb-1">Distribución Mensual de Pacientes</h3>
            <p className="text-xs text-slate-400">Total de citas registradas por mes. Toca o pasa el cursor sobre una barra para ver el detalle.</p>
          </div>
          
          <div className="flex items-end justify-between gap-1 sm:gap-2 h-44 pt-8 px-1 sm:px-4">
            {monthlyData.map((val, idx) => {
              const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
              const monthShort = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
              const maxMonthlyVal = Math.max(...monthlyData, 5);
              const pctHeight = (val / maxMonthlyVal) * 100;
              const isSelected = hoveredMonth === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  aria-label={`${monthNames[idx]}: ${val} ${val === 1 ? "cita" : "citas"}`}
                  aria-pressed={isSelected}
                  onClick={() => setHoveredMonth(prev => (prev === idx ? null : idx))}
                  onMouseEnter={() => setHoveredMonth(idx)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  onFocus={() => setHoveredMonth(idx)}
                  onBlur={() => setHoveredMonth(null)}
                  className="flex flex-col items-center gap-1 group relative flex-1 bg-transparent border-none p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] rounded-lg"
                >
                  {/* Hover / Tap / Focus Tooltip */}
                  <AnimatePresence>
                    {isSelected && (
                      <motion.div 
                        initial={{ opacity: 0, y: 10, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.9 }}
                        className="absolute bottom-[calc(100%+8px)] bg-[#1c1c1c] border border-[#006828]/50 px-2.5 py-1 rounded-lg text-[10px] font-bold text-white shadow-xl z-20 whitespace-nowrap pointer-events-none"
                      >
                        {monthNames[idx]}: {val} {val === 1 ? "cita" : "citas"}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Value above non-zero bars */}
                  <span className="text-[10px] font-bold text-slate-300 h-4 leading-4">
                    {val > 0 ? val : ""}
                  </span>

                  {/* Bar */}
                  <div className="w-5 sm:w-8 bg-white/5 rounded-t-lg overflow-hidden h-[112px] flex items-end">
                    <motion.div 
                      initial={{ height: 0 }}
                      animate={{ height: `${pctHeight}%` }}
                      transition={{ type: "spring", stiffness: 60, delay: idx * 0.02 }}
                      className={`w-full transition-colors rounded-t-lg ${
                        isSelected ? "bg-[#4ade80]" : "bg-[#006828] group-hover:bg-[#008f37]"
                      }`}
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase mt-1">
                    {monthShort[idx]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Screen-reader accessible data table */}
          <table className="sr-only">
            <caption>Distribución mensual de pacientes en {selectedYear}</caption>
            <thead>
              <tr>
                <th scope="col">Mes</th>
                <th scope="col">Citas</th>
              </tr>
            </thead>
            <tbody>
              {monthlyData.map((val, idx) => (
                <tr key={idx}>
                  <td>{["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"][idx]}</td>
                  <td>{val}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Chart 2: Top States */}
        <div className="bg-[#111] border border-white/10 rounded-2xl p-6 shadow-xl flex flex-col justify-between">
          <div>
            <h3 className="font-bold text-white text-sm uppercase tracking-wider mb-1">Presencia en Estados</h3>
            <p className="text-xs text-slate-500">Estados con mayor número de campañas.</p>
          </div>
          
          <div className="flex flex-col gap-3 py-4 overflow-y-auto max-h-[180px]">
            {topStates.map((item, idx) => {
              const maxVal = topStates[0]?.count || 1;
              const pct = (item.count / maxVal) * 100;
              return (
                <div key={idx} className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-white">{item.state}</span>
                    <span className="text-slate-400">{item.count} {item.count === 1 ? "jornada" : "jornadas"}</span>
                  </div>
                  <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden">
                    <div 
                      style={{ width: `${pct}%` }}
                      className="bg-gradient-to-r from-[#006828] to-[#008f37] h-full rounded-full"
                    />
                  </div>
                </div>
              );
            })}
            {topStates.length === 0 && (
              <p className="text-xs text-slate-500 text-center py-6">No hay datos de ubicación disponibles.</p>
            )}
          </div>
        </div>
      </div>

      {/* CAMPAIGNS LIST TABLES */}
      <div className="bg-[#111] border border-white/10 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-white/5 bg-white/5 flex flex-wrap justify-between items-center gap-3">
          <div>
            <h3 className="font-bold text-white text-sm uppercase tracking-wider">Jornadas de Salud Visual ({selectedYear})</h3>
            <p className="text-xs text-slate-400 mt-1">Directorio y agenda de campañas activas y concluidas.</p>
          </div>
          <button
            type="button"
            onClick={handleCreateClick}
            className="px-4 min-h-[44px] sm:min-h-[36px] bg-[#006828] hover:bg-[#00501f] text-white rounded-xl text-xs font-bold transition-all shadow-[0_0_15px_rgba(0,104,40,0.3)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
          >
            + Crear Jornada
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-400">Cargando jornadas...</div>
        ) : (
          <div className="flex flex-col">
            {/* Active Campaigns */}
            <div className="p-4 bg-white/2 border-b border-white/5">
              <span className="text-[10px] font-black uppercase text-[#4ade80] tracking-widest">Jornadas Activas ({activeCampaigns.length})</span>
            </div>

            {/* Mobile Cards - Active Campaigns */}
            <div className="md:hidden divide-y divide-white/5">
              {sortedActiveCampaigns.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-sm">No hay jornadas activas registradas.</div>
              ) : (
                sortedActiveCampaigns.map((c) => (
                  <div key={c.uuid} className="p-4 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-white text-sm">{c.title}</p>
                        <p className="text-xs text-slate-400">Por: {c.author}</p>
                      </div>
                      <span className="text-xs font-semibold text-[#4ade80] shrink-0">
                        {formatDateStr(c.date)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-300">
                      <p className="font-medium">{c.place}</p>
                      <p className="text-slate-400">{c.municipality}, {c.state}</p>
                    </div>
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCampaignForNotify(c);
                            setIsNotifyModalOpen(true);
                          }}
                          className="w-full px-3 min-h-[44px] bg-[#006828]/15 hover:bg-[#006828] text-xs font-bold text-[#4ade80] hover:text-white rounded-xl transition-all border border-[#006828]/35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          📣 Avisar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCampaignForPatients(c);
                            setIsPatientsModalOpen(true);
                          }}
                          className="w-full px-3 min-h-[44px] bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-200 hover:text-white rounded-xl transition-all border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          Ver Pacientes
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleCampaignStatus(c)}
                          className="flex-1 px-3 min-h-[44px] bg-[#9B0000]/15 hover:bg-[#9B0000] text-xs font-bold text-red-400 hover:text-white rounded-xl transition-all border border-[#9B0000]/30 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          Archivar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEditClick(c)}
                          aria-label={`Editar jornada ${c.title}`}
                          className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center bg-white/5 hover:bg-[#006828] text-slate-300 hover:text-white rounded-xl border border-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          ✏️
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCampaignToDelete(c);
                            setIsConfirmOpen(true);
                          }}
                          aria-label={`Eliminar jornada ${c.title}`}
                          className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-xl border border-[#9B0000]/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table - Active Campaigns */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-slate-400 uppercase tracking-widest bg-white/1">
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortActive("title")}>
                      Campaña / Encargado <SortIcon active={sortConfigActive?.key === "title"} direction={sortConfigActive?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortActive("place")}>
                      Establecimiento <SortIcon active={sortConfigActive?.key === "place"} direction={sortConfigActive?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortActive("state")}>
                      Ubicación <SortIcon active={sortConfigActive?.key === "state"} direction={sortConfigActive?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortActive("day")}>
                      Fecha Jornada <SortIcon active={sortConfigActive?.key === "day"} direction={sortConfigActive?.direction || null} />
                    </th>
                    <th className="p-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedActiveCampaigns.map(c => (
                    <tr key={c.uuid} className="border-b border-white/5 hover:bg-white/2 text-sm text-slate-300">
                      <td className="p-4">
                        <p className="font-semibold text-white">{c.title}</p>
                        <p className="text-xs text-slate-500">Por: {c.author}</p>
                      </td>
                      <td className="p-4 text-slate-300 font-medium">{c.place}</td>
                      <td className="p-4 text-xs">
                        <p>{c.municipality}</p>
                        <p className="text-slate-500 font-bold uppercase text-[10px]">{c.state}</p>
                      </td>
                      <td className="p-4 text-xs font-semibold text-[#4ade80]">
                        {formatDateStr(c.date)}
                      </td>
                      <td className="p-4">
                        <div className="flex gap-2 justify-center items-center">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCampaignForNotify(c);
                              setIsNotifyModalOpen(true);
                            }}
                            className="px-3 py-1.5 bg-[#006828]/15 hover:bg-[#006828] text-xs font-bold text-[#4ade80] hover:text-white rounded-full transition-all border border-[#006828]/35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                            title="Avisar por correo a pacientes anteriores de esta zona"
                          >
                            📣 Avisar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCampaignForPatients(c);
                              setIsPatientsModalOpen(true);
                            }}
                            className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-300 hover:text-white rounded-full transition-all border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                          >
                            Ver Pacientes
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCampaignStatus(c)}
                            className="px-3 py-1.5 bg-[#9B0000]/15 hover:bg-[#9B0000] text-xs font-bold text-red-400 hover:text-white rounded-full transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                            title="Archivar"
                          >
                            Archivar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditClick(c)}
                            aria-label={`Editar jornada ${c.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-white/5 hover:bg-[#006828] text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                            title="Editar"
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCampaignToDelete(c);
                              setIsConfirmOpen(true);
                            }}
                            aria-label={`Eliminar jornada ${c.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                            title="Eliminar"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}

                  {sortedActiveCampaigns.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-500">No hay jornadas activas registradas.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Inactive Campaigns */}
            <div className="p-4 bg-white/2 border-y border-white/5">
              <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Historial / Concluidas ({inactiveCampaigns.length})</span>
            </div>

            {/* Mobile Cards - Inactive Campaigns */}
            <div className="md:hidden divide-y divide-white/5">
              {sortedInactiveCampaigns.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-sm">No hay jornadas archivadas.</div>
              ) : (
                sortedInactiveCampaigns.map((c) => (
                  <div key={c.uuid} className="p-4 flex flex-col gap-3 opacity-85">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-300 text-sm">{c.title}</p>
                        <p className="text-xs text-slate-500">Por: {c.author}</p>
                      </div>
                      <span className="text-xs text-slate-400 shrink-0">
                        {formatDateStr(c.date)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      <p>{c.place}</p>
                      <p className="text-slate-500">{c.municipality}, {c.state}</p>
                    </div>
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCampaignForNotify(c);
                            setIsNotifyModalOpen(true);
                          }}
                          className="w-full px-3 min-h-[44px] bg-[#006828]/15 hover:bg-[#006828] text-xs font-bold text-[#4ade80] hover:text-white rounded-xl transition-all border border-[#006828]/35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          📣 Avisar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCampaignForPatients(c);
                            setIsPatientsModalOpen(true);
                          }}
                          className="w-full px-3 min-h-[44px] bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-200 hover:text-white rounded-xl transition-all border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          Ver Pacientes
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleCampaignStatus(c)}
                          className="flex-1 px-3 min-h-[44px] bg-[#006828]/15 hover:bg-[#006828] text-xs font-bold text-[#4ade80] hover:text-white rounded-xl transition-all border border-[#006828]/35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          Reactivar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCampaignToDelete(c);
                            setIsConfirmOpen(true);
                          }}
                          aria-label={`Eliminar jornada archivada ${c.title}`}
                          className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-xl border border-[#9B0000]/30 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table - Inactive Campaigns */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-slate-500 uppercase tracking-widest bg-white/1">
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortInactive("title")}>
                      Campaña <SortIcon active={sortConfigInactive?.key === "title"} direction={sortConfigInactive?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortInactive("place")}>
                      Establecimiento <SortIcon active={sortConfigInactive?.key === "place"} direction={sortConfigInactive?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortInactive("state")}>
                      Ubicación <SortIcon active={sortConfigInactive?.key === "state"} direction={sortConfigInactive?.direction || null} />
                    </th>
                    <th className="p-4 cursor-pointer hover:bg-white/5" onClick={() => requestSortInactive("day")}>
                      Fecha <SortIcon active={sortConfigInactive?.key === "day"} direction={sortConfigInactive?.direction || null} />
                    </th>
                    <th className="p-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedInactiveCampaigns.map(c => (
                    <tr key={c.uuid} className="border-b border-white/5 hover:bg-white/1 text-sm text-slate-400">
                      <td className="p-4">
                        <p className="font-semibold text-slate-300">{c.title}</p>
                        <p className="text-xs text-slate-500">Por: {c.author}</p>
                      </td>
                      <td className="p-4">{c.place}</td>
                      <td className="p-4 text-xs">
                        <p>{c.municipality}</p>
                        <p className="font-bold uppercase text-[10px]">{c.state}</p>
                      </td>
                      <td className="p-4 text-xs">
                        {formatDateStr(c.date)}
                      </td>
                      <td className="p-4">
                        <div className="flex gap-2 justify-center items-center">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCampaignForNotify(c);
                              setIsNotifyModalOpen(true);
                            }}
                            className="px-3 py-1.5 bg-[#006828]/15 hover:bg-[#006828] text-xs font-bold text-[#4ade80] hover:text-white rounded-full transition-all border border-[#006828]/35 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                            title="Avisar por correo a pacientes anteriores de esta zona"
                          >
                            📣 Avisar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCampaignForPatients(c);
                              setIsPatientsModalOpen(true);
                            }}
                            className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-300 hover:text-white rounded-full transition-all border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                          >
                            Ver Pacientes
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCampaignStatus(c)}
                            className="px-3 py-1.5 bg-[#006828]/15 hover:bg-[#006828] text-xs font-bold text-[#4ade80] hover:text-white rounded-full transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                          >
                            Reactivar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCampaignToDelete(c);
                              setIsConfirmOpen(true);
                            }}
                            aria-label={`Eliminar jornada archivada ${c.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center bg-[#9B0000]/15 hover:bg-[#9B0000] text-red-400 hover:text-white rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                            title="Eliminar"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {sortedInactiveCampaigns.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-500">No hay jornadas archivadas.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {isCampaignModalOpen && (
          <CampaignModal
            isOpen={isCampaignModalOpen}
            onClose={() => {
              setIsCampaignModalOpen(false);
              setSelectedCampaignForModal(null);
            }}
            campaign={selectedCampaignForModal}
          />
        )}
        {isPatientsModalOpen && selectedCampaignForPatients && (
          <PatientsModal
            isOpen={isPatientsModalOpen}
            onClose={() => {
              setIsPatientsModalOpen(false);
              setSelectedCampaignForPatients(null);
            }}
            campaign={selectedCampaignForPatients}
          />
        )}
        {isNotifyModalOpen && selectedCampaignForNotify && (
          <NotifyPatientsModal
            isOpen={isNotifyModalOpen}
            onClose={() => {
              setIsNotifyModalOpen(false);
              setSelectedCampaignForNotify(null);
            }}
            campaign={selectedCampaignForNotify}
          />
        )}
        {isConfirmOpen && campaignToDelete && (
          <ConfirmModal
            isOpen={isConfirmOpen}
            onClose={() => {
              setIsConfirmOpen(false);
              setCampaignToDelete(null);
            }}
            onConfirm={() => handleDeleteCampaign(campaignToDelete.uuid)}
            title="Eliminar Campaña"
            message={`¿Deseas eliminar la jornada "${campaignToDelete.title}" en "${campaignToDelete.place}" de manera permanente? Esta acción borrará la campaña de la base de datos.`}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
