import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Share,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import {
  getInstallInstructionsByPlatform,
  type InstallPlatform,
  type PlatformDetectionResult,
} from '../utils/pwaInstall';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlatform: InstallPlatform;
  isInstallable: boolean;
  isEmbedded: boolean;
  isTablet?: boolean;
  isLegacyAndroid?: boolean;
  androidVersion?: number | null;
  browser?: PlatformDetectionResult['browser'];
  onNativeInstall: () => Promise<boolean>;
}

const PLATFORM_TABS: Array<{
  id: InstallPlatform;
  label: string;
  mobileLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'desktop', label: 'PC / Notebook', mobileLabel: 'PC', Icon: Laptop },
  { id: 'android', label: 'Android / Tablet', mobileLabel: 'Android', Icon: Tablet },
  { id: 'ios', label: 'iPhone / iPad', mobileLabel: 'iPhone / iPad', Icon: Smartphone },
];

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  isOpen,
  onClose,
  initialPlatform,
  isInstallable,
  isEmbedded,
  isTablet = false,
  isLegacyAndroid = false,
  androidVersion = null,
  browser = 'chrome-edge',
  onNativeInstall,
}) => {
  const [selectedPlatform, setSelectedPlatform] = useState<InstallPlatform>(initialPlatform);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [installing, setInstalling] = useState(false);

  useBackButtonHandler(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setSelectedPlatform(initialPlatform);
      setCopiedUrl(false);
    }
  }, [isOpen, initialPlatform]);

  if (!isOpen || typeof document === 'undefined') return null;

  const guide = getInstallInstructionsByPlatform(selectedPlatform, {
    browser,
    isTablet,
    isLegacyAndroid,
  });
  const appUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/` : '/';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Fallback copy for older Android WebViews without Clipboard API
      try {
        const tempInput = document.createElement('input');
        tempInput.value = appUrl;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2500);
      } catch {
        // Ignore clipboard errors
      }
    }
  };

  const handleDirectInstall = async () => {
    setInstalling(true);
    try {
      const accepted = await onNativeInstall();
      if (accepted) {
        onClose();
      }
    } finally {
      setInstalling(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-modal-title"
      data-testid="pwa-install-modal"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#EFECE4] dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Ícone YESHUA"
              className="h-10 w-10 rounded-xl shadow-xs shrink-0"
            />
            <div className="min-w-0">
              <h2
                id="pwa-install-modal-title"
                className="font-display text-base font-extrabold text-stone-900 dark:text-white truncate"
              >
                Instalar YESHUA / Criar Atalho
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400 truncate">
                Acesso rápido na tela inicial do PC, tablet ou celular
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de instalação"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* One-click native prompt banner when browser supports beforeinstallprompt */}
          {isInstallable && (
            <div className="rounded-xl border border-[#F5B700]/60 bg-[#FDF8EC] dark:bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-bold text-stone-900 dark:text-white">
                  Instalação rápida disponível neste aparelho
                </p>
                <p className="text-[11px] text-stone-600 dark:text-slate-300">
                  Clique ao lado para criar o atalho e abrir o YESHUA como aplicativo próprio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDirectInstall()}
                disabled={installing}
                data-testid="pwa-native-install-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-xs transition-colors shrink-0 disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{installing ? 'Instalando...' : 'Instalar Agora'}</span>
              </button>
            </div>
          )}

          {/* Embedded iframe notice (e.g. AI Studio preview wrapper) */}
          {isEmbedded && !isInstallable && (
            <div className="rounded-xl border border-amber-500/35 bg-[#FAF8F4] dark:bg-slate-900/70 p-3.5 space-y-2.5">
              <p className="text-xs text-stone-700 dark:text-slate-200 leading-relaxed">
                Você está vendo o app dentro de uma janela de prévia. Para o navegador liberar o botão de instalação e criar o atalho, abra o link direto em uma aba normal:
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={appUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B700] hover:bg-[#E5A900] px-3 py-1.5 text-xs font-bold text-stone-950 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>Abrir em Aba Própria</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                >
                  {copiedUrl ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{copiedUrl ? 'Link Copiado!' : 'Copiar Link'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Platform selector tabs */}
          <div
            role="tablist"
            aria-label="Escolha o tipo de dispositivo"
            className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 p-1"
          >
            {PLATFORM_TABS.map(({ id, label, mobileLabel, Icon }) => {
              const active = selectedPlatform === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedPlatform(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-1.5 sm:px-2 py-2 text-[11px] sm:text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#F5B700] text-stone-950 shadow-2xs'
                      : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden whitespace-nowrap">{mobileLabel}</span>
                  <span className="hidden sm:inline truncate">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Guide content for active platform */}
          <div className="space-y-3">
            <div>
              <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                {guide.title}
              </h3>
              <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                {guide.subtitle}
              </p>
            </div>

            {selectedPlatform === 'android' && (
              <div
                data-testid="legacy-android-tablet-guide"
                className="rounded-xl border border-amber-500/40 bg-[#FDF8EC] dark:bg-amber-500/10 p-3.5 space-y-2.5"
              >
                <div className="space-y-1">
                  <p className="text-xs font-bold text-stone-900 dark:text-amber-200">
                    Tablet Android antigo{androidVersion ? ` (Android ${androidVersion})` : ''} ou sem botão automático?
                  </p>
                  <p className="text-[11px] text-stone-700 dark:text-slate-200 leading-relaxed">
                    Em tablets Android mais antigos (ou quando o navegador não mostra o aviso automático), abra este link direto no <strong>Google Chrome</strong> e toque em{' '}
                    <strong>⋮ → Adicionar à tela inicial</strong> (ou no Samsung Internet:{' '}
                    <strong>≡ → Adicionar página a → Tela inicial</strong>).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={appUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B700] hover:bg-[#E5A900] px-3 py-1.5 text-xs font-bold text-stone-950 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Abrir Direto no Navegador</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    data-testid="pwa-android-copy-link-btn"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                  >
                    {copiedUrl ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedUrl ? 'Link Copiado!' : 'Copiar Link para Chrome'}</span>
                  </button>
                </div>
              </div>
            )}

            <ol className="space-y-2.5">
              {guide.steps.map((step, index) => (
                <li
                  key={step.title}
                  className="flex items-start gap-3 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#1A1814] dark:bg-slate-800 text-xs font-extrabold text-[#F5B700] shrink-0">
                    {index + 1}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                      <span>{step.title}</span>
                      {selectedPlatform === 'ios' && index === 1 && (
                        <Share className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-stone-600 dark:text-slate-300 leading-relaxed">
                      {step.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <p className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-[11px] text-stone-600 dark:text-slate-300 leading-relaxed">
              <strong className="text-[#B8860B] dark:text-[#F5B700]">Dica:</strong> {guide.tip}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-[#EFECE4] dark:border-slate-800 px-5 py-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
          >
            Entendi
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
