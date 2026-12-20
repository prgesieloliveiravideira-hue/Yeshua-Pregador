import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CopyPlus, RefreshCw, X } from 'lucide-react';
import type { DuplicateSermonMatch } from '../utils/sermonDuplicates';

interface DuplicateSermonModalProps {
  isOpen: boolean;
  match: DuplicateSermonMatch | null;
  incomingTitle: string;
  onReplace: () => void;
  onKeepBoth: () => void;
  onCancel: () => void;
}

export const DuplicateSermonModal: React.FC<DuplicateSermonModalProps> = ({
  isOpen,
  match,
  incomingTitle,
  onReplace,
  onKeepBoth,
  onCancel,
}) => {
  if (!isOpen || !match || typeof document === 'undefined') return null;

  const isFileOnly = match.reason === 'file';
  const isBoth = match.reason === 'both';

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="duplicate-sermon-modal-title"
      data-testid="duplicate-sermon-modal"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#EFECE4] dark:border-slate-800 px-5 py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-[#B8860B] dark:text-[#F5B700] shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="duplicate-sermon-modal-title"
                className="font-display text-base font-extrabold text-stone-900 dark:text-white leading-snug"
              >
                Mensagem com este nome já existente
              </h2>
              <p className="mt-1 text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
                {isFileOnly && match.matchedFileName ? (
                  <>
                    Já existe uma mensagem criada com o arquivo{' '}
                    <strong className="text-stone-900 dark:text-white">
                      {match.matchedFileName}
                    </strong>{' '}
                    (salva como “{match.existing.title}”).
                  </>
                ) : isBoth && match.matchedFileName ? (
                  <>
                    Já existe uma mensagem com o nome{' '}
                    <strong className="text-stone-900 dark:text-white">
                      “{match.existing.title}”
                    </strong>{' '}
                    e arquivo{' '}
                    <strong className="text-stone-900 dark:text-white">
                      {match.matchedFileName}
                    </strong>
                    .
                  </>
                ) : (
                  <>
                    Já existe uma mensagem salva com o nome{' '}
                    <strong className="text-stone-900 dark:text-white">
                      “{incomingTitle || match.existing.title}”
                    </strong>
                    .
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancelar"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-3">
          <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3.5 space-y-2 text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
            <p>
              <strong className="text-stone-900 dark:text-white">Substituir:</strong> apaga a
              mensagem antiga e cria uma nova do zero, 100% fiel ao novo conteúdo (sem trazer nada
              do antigo).
            </p>
            <p>
              <strong className="text-stone-900 dark:text-white">Manter:</strong> mantém a antiga
              intacta e cria uma nova do zero como{' '}
              <strong className="text-[#B8860B] dark:text-[#F5B700]">
                “{match.nextVersionTitle}”
              </strong>
              .
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="border-t border-[#EFECE4] dark:border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            data-testid="duplicate-cancel-btn"
            className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-stone-400 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onReplace}
            data-testid="duplicate-replace-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>Substituir</span>
          </button>
          <button
            type="button"
            onClick={onKeepBoth}
            data-testid="duplicate-keep-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-xs transition-colors"
          >
            <CopyPlus className="w-3.5 h-3.5 shrink-0" />
            <span>Manter (versão {match.nextVersionNumber})</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
