import { useEffect, useState, useCallback } from 'react';

export type InstallPlatform = 'desktop' | 'android' | 'ios';

export interface PlatformDetectionResult {
  platform: InstallPlatform;
  isTablet: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isDesktop: boolean;
  isLegacyAndroid: boolean;
  androidVersion: number | null;
  chromeVersion: number | null;
  browser: 'chrome-edge' | 'safari' | 'samsung' | 'firefox' | 'other';
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PlatformInstallGuide {
  platform: InstallPlatform;
  tabLabel: string;
  title: string;
  subtitle: string;
  steps: Array<{
    title: string;
    detail: string;
  }>;
  tip: string;
  legacyAndroidNote?: string;
}

function parseVersionNumber(ua: string, regex: RegExp): number | null {
  const match = ua.match(regex);
  if (!match || !match[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function detectInstallPlatform(
  userAgent: string,
  navigatorPlatform = '',
  maxTouchPoints = 0
): PlatformDetectionResult {
  const ua = (userAgent || '').toLowerCase();
  const plat = (navigatorPlatform || '').toLowerCase();

  const isIPadOS =
    /ipad/.test(ua) ||
    ((plat === 'macintel' || /macintosh/.test(ua)) && Number(maxTouchPoints) > 1);
  const isIPhoneOrIPod = /iphone|ipod/.test(ua);
  const isIOS = isIPadOS || isIPhoneOrIPod;
  const isAndroid = !isIOS && /android/.test(ua);

  const platform: InstallPlatform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  const isTablet =
    isIPadOS ||
    (isAndroid && !/mobile/.test(ua)) ||
    /tablet/.test(ua);

  let browser: PlatformDetectionResult['browser'] = 'other';
  if (/samsungbrowser/.test(ua)) {
    browser = 'samsung';
  } else if (/edg|chrome|chromium|crios|brave/.test(ua) && !/opr|opera/.test(ua)) {
    browser = 'chrome-edge';
  } else if (/firefox|fxios/.test(ua)) {
    browser = 'firefox';
  } else if (/safari/.test(ua)) {
    browser = 'safari';
  }

  const androidVersion = isAndroid ? parseVersionNumber(ua, /android\s+(\d+)/i) : null;
  const chromeVersion =
    browser === 'chrome-edge' ? parseVersionNumber(ua, /(?:chrome|chromium)\/(\d+)/i) : null;

  const isLegacyAndroid = Boolean(
    isAndroid &&
      ((androidVersion !== null && androidVersion <= 10) ||
        (chromeVersion !== null && chromeVersion < 88))
  );

  return {
    platform,
    isTablet,
    isIOS,
    isAndroid,
    isDesktop: platform === 'desktop',
    isLegacyAndroid,
    androidVersion,
    chromeVersion,
    browser,
  };
}

export function isStandaloneDisplayMode(
  matchesStandaloneMedia: boolean,
  navigatorStandalone?: boolean
): boolean {
  return Boolean(matchesStandaloneMedia || navigatorStandalone === true);
}

export function getInstallPlatformLabel(platform: InstallPlatform): string {
  switch (platform) {
    case 'ios':
      return 'iPhone / iPad';
    case 'android':
      return 'Android / Tablet';
    case 'desktop':
    default:
      return 'Computador (PC)';
  }
}

export function getInstallInstructionsByPlatform(
  platform: InstallPlatform,
  options?: {
    browser?: PlatformDetectionResult['browser'];
    isTablet?: boolean;
    isLegacyAndroid?: boolean;
  }
): PlatformInstallGuide {
  if (platform === 'ios') {
    return {
      platform: 'ios',
      tabLabel: 'iPhone / iPad',
      title: 'Instalar no iPhone ou iPad (Safari)',
      subtitle: 'Adicione o ícone do YESHUA na Tela de Início para abrir em tela cheia sem barra do navegador.',
      steps: [
        {
          title: 'Abra este link no Safari',
          detail: 'Se estiver dentro de uma prévia ou outro navegador, abra o link direto no Safari.',
        },
        {
          title: 'Toque no botão Compartilhar',
          detail: 'É o ícone de quadrado com uma seta apontando para cima na barra do Safari.',
        },
        {
          title: 'Escolha "Adicionar à Tela de Início"',
          detail: 'Role as opções para baixo, toque em Adicionar à Tela de Início e confirme em "Adicionar".',
        },
      ],
      tip: 'No iPad, o ícone abre como aplicativo independente ideal para usar no púlpito.',
    };
  }

  if (platform === 'android') {
    const isSamsung = options?.browser === 'samsung';
    return {
      platform: 'android',
      tabLabel: 'Celular / Tablet',
      title: options?.isTablet
        ? 'Instalar no Tablet Android (inclusive modelos mais antigos)'
        : 'Instalar no Celular ou Tablet Android',
      subtitle:
        'Crie o ícone do YESHUA direto na tela inicial do tablet — funciona mesmo se o botão automático não aparecer.',
      steps: [
        {
          title: 'Abra este link no Google Chrome (ou Samsung Internet)',
          detail:
            'Se abriu pelo WhatsApp, prévia ou navegador embutido, use o botão acima para copiar ou abrir direto no Chrome do tablet.',
        },
        {
          title: isSamsung
            ? 'Toque no menu ≡ do navegador Samsung'
            : 'Toque nos 3 pontinhos (⋮) no canto superior direito',
          detail: isSamsung
            ? 'No menu inferior ou superior do Samsung Internet, toque nas três linhas (≡) ou no ícone "+" na barra.'
            : 'Em tablets Android mais antigos (Android 6 a 10), o botão automático não aparece — a instalação fica dentro do menu ⋮.',
        },
        {
          title: 'Escolha "Adicionar à tela inicial" (ou "Instalar app")',
          detail:
            'Confirme em "Adicionar" e depois "Adicionar automaticamente". O ícone do YESHUA ficará na tela inicial do tablet.',
        },
      ],
      tip: 'No Samsung Internet, também funciona em Menu (≡) → Adicionar página a → Tela inicial.',
      legacyAndroidNote:
        'Tablets com Android 6 a 10 ou Chrome antigo criam o aplicativo pela opção "Adicionar à tela inicial" no menu ⋮ do navegador.',
    };
  }

  return {
    platform: 'desktop',
    tabLabel: 'PC (Windows / Mac)',
    title: 'Instalar no Computador (Área de Trabalho)',
    subtitle: 'Fixe o YESHUA como aplicativo na Área de Trabalho, Menu Iniciar ou Dock do Mac.',
    steps: [
      {
        title: 'Abra no Google Chrome ou Microsoft Edge',
        detail: 'Se você estiver dentro da janela de prévia, abra o app em uma aba normal do navegador.',
      },
      {
        title: 'Clique no ícone de Instalar na barra de endereço',
        detail: 'Procure o ícone de computador com seta (ou "+" / "Instalar YESHUA") no canto direito da barra de endereços.',
      },
      {
        title: 'Ou use Menu (⋮) → Salvar e compartilhar → Criar atalho / Instalar',
        detail: 'Marque "Abrir como janela" se usar Criar atalho para abrir o YESHUA limpo sem abas extras.',
      },
    ],
    tip: 'Perfeito para deixar na Área de Trabalho do computador da igreja ou do seu notebook.',
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isEmbedded, setIsEmbedded] = useState(false);
  const [detection, setDetection] = useState<PlatformDetectionResult>(() => ({
    platform: 'desktop',
    isTablet: false,
    isIOS: false,
    isAndroid: false,
    isDesktop: true,
    isLegacyAndroid: false,
    androidVersion: null,
    chromeVersion: null,
    browser: 'chrome-edge',
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const navStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone;
    setIsInstalled(isStandaloneDisplayMode(mediaQuery.matches, navStandalone));

    try {
      setIsEmbedded(window.self !== window.top);
    } catch {
      setIsEmbedded(true);
    }

    setDetection(
      detectInstallPlatform(
        window.navigator.userAgent,
        window.navigator.platform,
        window.navigator.maxTouchPoints || 0
      )
    );

    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      const currentNavStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone;
      setIsInstalled(isStandaloneDisplayMode(e.matches, currentNavStandalone));
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    mediaQuery.addEventListener('change', handleDisplayModeChange);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mediaQuery.removeEventListener('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isEmbedded,
    isIOS: detection.isIOS,
    isAndroid: detection.isAndroid,
    isDesktop: detection.isDesktop,
    isTablet: detection.isTablet,
    isLegacyAndroid: detection.isLegacyAndroid,
    androidVersion: detection.androidVersion,
    chromeVersion: detection.chromeVersion,
    detectedPlatform: detection.platform,
    browser: detection.browser,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
