import React, { useState } from 'react';
import { Tv, Hash, Clock, AlertTriangle, ArrowRight, Loader2, X, Check } from 'lucide-react';
import type { Sermon } from '../types';
import type { FixedRoomOccupancyInfo } from '../utils/projectionSessionRules';

export interface PresentationLaunchModalProps {
  isOpen: boolean;
  mode: 'choose' | 'fixed-conflict';
  sermon: Sermon | null;
  conflict: FixedRoomOccupancyInfo | null;
  fixedRoomOccupancy?: FixedRoomOccupancyInfo;
  allowSkipTelao?: boolean;
  onChooseFixed: () => Promise<void>;
  onConfirmFixedTakeover: () => Promise<void>;
  onChooseCode: () => void;
  onChooseNone?: () => void;
  onBackToChoose?: () => void;
  onCancel: () => void;
}

export const PresentationLaunchModal: React.FC<PresentationLaunchModalProps> = ({
  isOpen,
  mode,
  sermon,
  conflict,
  fixedRoomOccupancy,
  allowSkipTelao = true,
  onChooseFixed,
  onConfirmFixedTakeover,
  onChooseCode,
  onChooseNone,
  onBackToChoose,
  onCancel,
}) => {
  const [busyAction, setBusyAction] = useState<'fixed' | 'takeover' | null>(null);

  if (!isOpen) return null;

  const handlePickFixed = async () => {
    if (busyAction) return;
    setBusyAction('fixed');
    try {
      await onChooseFixed();
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmTakeover = async () => {
    if (busyAction) return;
    setBusyAction('takeover');
    try {
      await onConfirmFixedTakeover();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="launch-modal-title"
      data-testid="presentation-launch-modal"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#EFECE4] dark:border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#B8860B] dark:text-[#F5B700]">
              {mode === 'fixed-conflict' ? 'Telão Fixo em Uso' : 'Iniciar Apresentação'}
            </span>
            <h2
              id="launch-modal-title"
              className="font-display text-base font-bold text-stone-900 dark:text-white truncate mt-0.5"
            >
              {mode === 'fixed-conflict'
                ? 'Já existe transmissão no Telão Fixo'
                : sermon?.title || 'Como deseja transmitir?'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={busyAction !== null}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-stone-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-stone-700 dark:hover:text-white transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {mode === 'choose' ? (
          <div className="p-5 space-y-3">
            <p className="text-xs text-stone-500 dark:text-slate-400">
              Escolha onde esta apresentação será exibida:
            </p>

            <button
              type="button"
              data-testid="launch-choice-fixed"
              onClick={() => void handlePickFixed()}
              disabled={busyAction !== null}
              className="w-full text-left rounded-xl border border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/25 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 px-4 py-3.5 transition-all flex items-center justify-between gap-3 group disabled:opacity-60"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                  {busyAction === 'fixed' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Tv className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-stone-900 dark:text-white">
                      Telão Fixo da Igreja
                    </span>
                    {fixedRoomOccupancy?.occupiedByOtherDevice && (
                      <span className="rounded bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        Em uso em outro aparelho
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-stone-600 dark:text-slate-300 mt-0.5">
                    {busyAction === 'fixed'
                      ? 'Verificando se o telão fixo está livre...'
                      : fixedRoomOccupancy?.occupiedByOtherDevice
                      ? 'Outro aparelho está conectado (1/1). Toque para assumir ou use código.'
                      : 'Conecta 1 aparelho por vez e continua ativo ao trocar de palavra.'}
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform" />
            </button>

            <button
              type="button"
              data-testid="launch-choice-code"
              onClick={onChooseCode}
              disabled={busyAction !== null}
              className="w-full text-left rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900/80 hover:border-[#F5B700] px-4 py-3.5 transition-all flex items-center justify-between gap-3 group disabled:opacity-60"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F5B700]/20 text-[#9C6F00] dark:text-[#F5B700]">
                  <Hash className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-stone-900 dark:text-white">
                    Por Código (Mesa de Transmissão)
                  </div>
                  <p className="text-xs text-stone-600 dark:text-slate-300 mt-0.5">
                    Gera um código exclusivo agora para informar à mesa de projeção.
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 shrink-0 text-[#B8860B] dark:text-[#F5B700] group-hover:translate-x-0.5 transition-transform" />
            </button>

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-[#EFECE4] dark:border-slate-800">
              {allowSkipTelao && onChooseNone ? (
                <button
                  type="button"
                  data-testid="launch-choice-none"
                  onClick={onChooseNone}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Apenas cronômetro (sem telão)</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                data-testid="launch-cancel-btn"
                onClick={onCancel}
                disabled={busyAction !== null}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4" data-testid="fixed-takeover-prompt">
            <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3.5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-stone-900 dark:text-white">
                  Outro aparelho está transmitindo no Telão Fixo neste momento.
                </p>
                {conflict?.sermonTitle && (
                  <p className="text-stone-600 dark:text-slate-300">
                    Em exibição: <strong className="text-stone-900 dark:text-white">{conflict.sermonTitle}</strong>
                  </p>
                )}
                <p className="text-stone-600 dark:text-slate-300">
                  Deseja trocar a transmissão fixa por este aparelho?
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                data-testid="confirm-fixed-takeover"
                onClick={() => void handleConfirmTakeover()}
                disabled={busyAction !== null}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-xs font-bold text-white transition-colors disabled:opacity-60"
              >
                {busyAction === 'takeover' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>Sim, trocar transmissão fixa por este aparelho</span>
              </button>

              <button
                type="button"
                data-testid="conflict-fallback-code"
                onClick={onChooseCode}
                disabled={busyAction !== null}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 hover:border-[#F5B700] px-4 py-2.5 text-xs font-semibold text-stone-800 dark:text-slate-100 transition-colors disabled:opacity-60"
              >
                <Hash className="w-3.5 h-3.5 text-[#B8860B] dark:text-[#F5B700]" />
                <span>Gerar um código separado para esta sala</span>
              </button>
            </div>

            <div className="pt-2 flex items-center justify-between border-t border-[#EFECE4] dark:border-slate-800">
              {onBackToChoose ? (
                <button
                  type="button"
                  onClick={onBackToChoose}
                  disabled={busyAction !== null}
                  className="text-xs font-semibold text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white"
                >
                  Voltar
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={onCancel}
                disabled={busyAction !== null}
                className="text-xs font-semibold text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
