import React, { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  MapPin,
  Plus,
  Trash2,
  X,
  Edit2,
  CalendarCheck,
  Church,
} from 'lucide-react';
import { Sermon, SermonPreachedRecord } from '../types';

interface PreachedRecordsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sermon: Sermon;
  onUpdateSermon: (updated: Sermon) => void;
}

export const PreachedRecordsModal: React.FC<PreachedRecordsModalProps> = ({
  isOpen,
  onClose,
  sermon,
  onUpdateSermon,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form states for new / edit
  const todayIso = new Date().toISOString().split('T')[0];
  const [dateInput, setDateInput] = useState(todayIso);
  const [locationNotesInput, setLocationNotesInput] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  if (!isOpen) return null;

  const records = Array.isArray(sermon.preachedRecords)
    ? [...sermon.preachedRecords].sort((a, b) => b.date.localeCompare(a.date))
    : [];

  const handleStartAdd = () => {
    setEditingId(null);
    setDateInput(todayIso);
    setLocationNotesInput('');
    setErrorMessage('');
    setIsAdding(true);
  };

  const handleStartEdit = (rec: SermonPreachedRecord) => {
    setIsAdding(false);
    setEditingId(rec.id);
    setDateInput(rec.date || todayIso);
    setLocationNotesInput(rec.locationNotes || '');
    setErrorMessage('');
  };

  const handleCancelForm = () => {
    setIsAdding(false);
    setEditingId(null);
    setErrorMessage('');
  };

  const handleSave = () => {
    const trimmedDate = dateInput.trim();
    if (!trimmedDate) {
      setErrorMessage('Por favor, selecione ou digite a data.');
      return;
    }

    const cleanLocation = locationNotesInput.trim();

    if (editingId) {
      // Update existing record
      const updatedRecords = records.map((r) =>
        r.id === editingId
          ? {
              ...r,
              date: trimmedDate,
              locationNotes: cleanLocation || undefined,
            }
          : r
      );
      onUpdateSermon({
        ...sermon,
        preachedRecords: updatedRecords,
        updatedAt: new Date().toISOString(),
      });
      setEditingId(null);
    } else {
      // Add new record
      const newRecord: SermonPreachedRecord = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: trimmedDate,
        locationNotes: cleanLocation || undefined,
        createdAt: new Date().toISOString(),
      };
      const updatedRecords = [newRecord, ...records];
      onUpdateSermon({
        ...sermon,
        preachedRecords: updatedRecords,
        updatedAt: new Date().toISOString(),
      });
      setIsAdding(false);
    }

    setLocationNotesInput('');
    setDateInput(todayIso);
    setErrorMessage('');
  };

  const handleDelete = (id: string) => {
    const updatedRecords = records.filter((r) => r.id !== id);
    onUpdateSermon({
      ...sermon,
      preachedRecords: updatedRecords.length > 0 ? updatedRecords : undefined,
      updatedAt: new Date().toISOString(),
    });
    if (editingId === id) {
      setEditingId(null);
    }
  };

  const formatDisplayDate = (isoDate: string) => {
    try {
      const [year, month, day] = isoDate.split('-');
      if (year && month && day) {
        return `${day}/${month}/${year}`;
      }
      return isoDate;
    } catch {
      return isoDate;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 sm:p-6 shadow-2xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E5E0D5] dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <span>Já Ministrei</span>
                {records.length > 0 && (
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                    {records.length} {records.length === 1 ? 'vez' : 'vezes'}
                  </span>
                )}
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400 truncate max-w-xs sm:max-w-sm">
                {sermon.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:text-slate-400 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
            title="Fechar"
            aria-label="Fechar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content body */}
        <div className="flex-1 overflow-y-auto py-4 space-y-4">
          <p className="text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
            Registre onde e quando você ministrou esta mensagem. Você pode salvar várias datas e locais (por exemplo, cultos em igrejas diferentes).
          </p>

          {/* Add / Edit Form */}
          {(isAdding || editingId) ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3 animate-in fade-in duration-150">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
                  {editingId ? 'Editar Ministração' : 'Nova Ministração'}
                </span>
                <button
                  type="button"
                  onClick={handleCancelForm}
                  className="text-xs text-stone-400 hover:text-stone-600 dark:hover:text-stone-200"
                >
                  Cancelar
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-slate-400 mb-1">
                  Data da Ministração <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="date"
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-stone-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-slate-400 mb-1">
                  Onde Ministrou / Observações (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Igreja Videira Sede - Culto de Celebração, Congresso em Anápolis..."
                  value={locationNotesInput}
                  onChange={(e) => setLocationNotesInput(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white placeholder:text-stone-400 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {errorMessage && (
                <p className="text-xs text-red-500 dark:text-red-400">{errorMessage}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCancelForm}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{editingId ? 'Atualizar' : 'Salvar Ministração'}</span>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStartAdd}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border-2 border-dashed border-emerald-500/40 hover:border-emerald-500 hover:bg-emerald-500/5 text-emerald-700 dark:text-emerald-400 text-xs font-bold transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Data em que Ministrou</span>
            </button>
          )}

          {/* List of recorded ministrations */}
          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between text-xs font-bold text-stone-700 dark:text-slate-300">
              <span>Histórico de Datas ({records.length})</span>
            </div>

            {records.length === 0 ? (
              <div className="text-center py-8 rounded-xl border border-dashed border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4]/50 dark:bg-slate-900/20 p-6">
                <Church className="w-8 h-8 text-stone-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-xs font-medium text-stone-500 dark:text-slate-400">
                  Esta mensagem ainda não tem registros de ministração.
                </p>
                <p className="text-[11px] text-stone-400 dark:text-slate-500 mt-1">
                  Clique no botão acima quando ministrar para manter seu histórico de igrejas e datas organizado.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EFECE4] dark:divide-slate-800 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4]/40 dark:bg-slate-900/40 overflow-hidden">
                {records.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3.5 flex items-start justify-between gap-3 hover:bg-[#FAF8F4] dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                        <Calendar className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-stone-900 dark:text-white">
                            {formatDisplayDate(rec.date)}
                          </span>
                        </div>
                        {rec.locationNotes ? (
                          <p className="text-xs text-stone-600 dark:text-slate-300 flex items-start gap-1">
                            <MapPin className="w-3.5 h-3.5 text-stone-400 dark:text-slate-500 shrink-0 mt-0.5" />
                            <span className="break-words">{rec.locationNotes}</span>
                          </p>
                        ) : (
                          <p className="text-[11px] text-stone-400 dark:text-slate-500 italic">
                            Sem observações de local
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(rec)}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:text-slate-400 dark:hover:text-white hover:bg-stone-200 dark:hover:bg-slate-800 transition-colors"
                        title="Editar data ou observação"
                        aria-label="Editar ministração"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(rec.id)}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                        title="Excluir do histórico"
                        aria-label="Excluir ministração"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-[#E5E0D5] dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs text-stone-500 dark:text-slate-400">
            {records.length === 0
              ? 'Nenhuma ministração registrada'
              : `${records.length} ${records.length === 1 ? 'ministração registrada' : 'ministrações registradas'}`}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-800 dark:text-white text-xs font-bold transition-colors"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
};
