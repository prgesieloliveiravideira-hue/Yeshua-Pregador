import React, { useState } from 'react';
import { CheckCircle2, Download } from 'lucide-react';
import {
  getInstallPlatformLabel,
  usePWAInstall,
} from '../utils/pwaInstall';
import { PWAInstallModal } from './PWAInstallModal';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
}) => {
  const {
    isInstallable,
    isInstalled,
    isEmbedded,
    isTablet,
    isLegacyAndroid,
    androidVersion,
    browser,
    detectedPlatform,
    install,
  } = usePWAInstall();
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Automatically suppress install button when already running in standalone PWA mode
  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div
          data-testid="pwa-installed-status"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Atalho instalado neste aparelho</span>
        </div>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setIsModalOpen(true);
      }
      return;
    }
    setIsModalOpen(true);
  };

  const buttonLabel = 'Instalar App';

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          data-testid="header-install-btn"
          title={`Instalar aplicativo para ${getInstallPlatformLabel(detectedPlatform)}`}
          aria-label="Instalar aplicativo ou criar atalho no dispositivo"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] hover:bg-[#FDF8EC] dark:hover:bg-amber-500/10 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[#D99B00] dark:text-[#F5B700] shrink-0" />
          <span>{buttonLabel}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          data-testid="settings-install-btn"
          className="inline-flex items-center gap-2 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-xs transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{isInstallable ? 'Instalar Agora' : 'Instalar Aplicativo'}</span>
        </button>
      )}

      <PWAInstallModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialPlatform={detectedPlatform}
        isInstallable={isInstallable}
        isEmbedded={isEmbedded}
        isTablet={isTablet}
        isLegacyAndroid={isLegacyAndroid}
        androidVersion={androidVersion}
        browser={browser}
        onNativeInstall={install}
      />
    </>
  );
};
