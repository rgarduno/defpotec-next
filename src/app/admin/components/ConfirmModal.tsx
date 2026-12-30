"use client";

import React, { useEffect, useId } from "react";
import { motion } from "framer-motion";

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  loading?: boolean;
}

export default function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  loading = false,
}: ConfirmModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm"
      onClick={() => {
        if (!loading) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-[#161616] border border-white/10 w-full max-w-md rounded-3xl p-6 md:p-8 shadow-2xl relative flex flex-col gap-5"
      >
        <div className="absolute top-0 left-0 w-full h-1 bg-[#9B0000]" />
        
        <div>
          <h3 id={titleId} className="text-xl font-bold text-white">{title}</h3>
          <p className="text-sm text-slate-400 mt-2 leading-relaxed">{message}</p>
        </div>

        <div className="flex gap-4 justify-end mt-2">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="px-6 min-h-[44px] border border-white/10 hover:border-white/20 disabled:opacity-50 rounded-full text-sm font-bold text-slate-300 hover:text-white transition-colors cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              onConfirm();
              if (!loading) onClose();
            }}
            className="px-6 min-h-[44px] bg-[#9B0000] hover:bg-[#800000] disabled:opacity-50 text-white rounded-full font-bold text-sm shadow-[0_0_15px_rgba(155,0,0,0.3)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80] flex items-center gap-2"
          >
            {loading && <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
            {loading ? "Eliminando..." : "Eliminar"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
