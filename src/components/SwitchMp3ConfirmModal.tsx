import React, { useEffect } from 'react';
import { ArrowRightLeft, Music, X } from 'lucide-react';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';

interface SwitchMp3ConfirmModalProps {
  isOpen: boolean;
  currentFileName: string;
  currentSlotLabel?: string;
  targetFileName: string;
  targetSlotLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDark?: boolean;
}

export const SwitchMp3ConfirmModal: React.FC<SwitchMp3ConfirmModalProps> = ({
  isOpen,
  currentFileName,
  currentSlotLabel,
  targetFileName,
  targetSlotLabel,
  onConfirm,
  onCancel,
  isDark = false,
}) => {
  useBackButtonHandler(isOpen, onCancel);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="switch-mp3-modal-title"
        data-testid="switch-mp3-modal"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl border shadow-2xl p-5 space-y-4 ${
          isDark
            ? 'border-slate-700 bg-[#111722] text-slate-100'
            : 'border-[#E5E0D5] bg-white text-stone-900'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-[#D99B00] shrink-0">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="switch-mp3-modal-title"
                className="font-display text-base font-bold leading-snug"
              >
                Trocar MP3 ?
              </h3>
              <p
                className={`text-xs ${
                  isDark ? 'text-slate-400' : 'text-stone-500'
                }`}
              >
                Apenas um MP3 pode tocar por vez.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Fechar confirmação"
            className={`rounded-lg p-1.5 transition-colors ${
              isDark
                ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                : 'text-stone-400 hover:bg-stone-100 hover:text-stone-800'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`rounded-xl border p-3.5 space-y-2 text-xs ${
            isDark
              ? 'border-slate-800 bg-slate-900/70'
              : 'border-[#EAE2D0] bg-[#FAF8F4]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={isDark ? 'text-slate-400' : 'text-stone-500'}>
              Tocando agora{currentSlotLabel ? ` (${currentSlotLabel})` : ''}:
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 truncate max-w-[210px]">
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{currentFileName}</span>
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-current/10">
            <span className={isDark ? 'text-slate-400' : 'text-stone-500'}>
              Trocar para{targetSlotLabel ? ` (${targetSlotLabel})` : ''}:
            </span>
            <span className="inline-flex items-center gap-1 font-bold text-[#B8860B] dark:text-[#F5B700] truncate max-w-[210px]">
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{targetFileName}</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid="switch-mp3-cancel-btn"
            onClick={onCancel}
            className={`rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-[#E5E0D5] bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            Manter atual
          </button>
          <button
            type="button"
            data-testid="switch-mp3-confirm-btn"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-xs transition-colors"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Trocar MP3</span>
          </button>
        </div>
      </div>
    </div>
  );
};
