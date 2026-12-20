import React from 'react';
import { createPortal } from 'react-dom';
import { LogOut, Smartphone, X } from 'lucide-react';

interface ExitAppConfirmModalProps {
  isOpen: boolean;
  onStay: () => void;
  onConfirmExit: () => void;
}

export const ExitAppConfirmModal: React.FC<ExitAppConfirmModalProps> = ({
  isOpen,
  onStay,
  onConfirmExit,
}) => {
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="exit-app-confirm-title"
      data-testid="exit-app-confirm-modal"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-[#EFECE4] dark:border-slate-800 px-5 py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-[#B8860B] dark:text-[#F5B700] shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="exit-app-confirm-title"
                className="font-display text-base font-extrabold text-stone-900 dark:text-white leading-snug"
              >
                Fechar o aplicativo?
              </h2>
              <p className="mt-1 text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
                Suas mensagens, anotações e configurações já estão salvas com segurança. Deseja realmente sair do YESHUA agora?
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onStay}
            aria-label="Continuar no aplicativo"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 flex items-center justify-end gap-2.5 bg-[#FAF8F4]/60 dark:bg-slate-900/40">
          <button
            type="button"
            onClick={onStay}
            data-testid="exit-app-stay-btn"
            className="rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-xs transition-colors cursor-pointer"
          >
            Continuar no App
          </button>
          <button
            type="button"
            onClick={onConfirmExit}
            data-testid="exit-app-confirm-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Fechar App</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
