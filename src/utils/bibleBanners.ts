import type { CustomVerseSlide } from '../types';

export type BibleBannerKind = 'color' | 'image';
export type BibleBannerTextMode = 'light' | 'dark';

export interface BibleBannerItem {
  id: string;
  label: string;
  kind: BibleBannerKind;
  value: string;
  textMode: BibleBannerTextMode;
  isDefault?: boolean;
}

export interface BibleBannerState {
  enabled: boolean;
  activeBannerId: string | null;
  customBanners: BibleBannerItem[];
}

export const BIBLE_BANNER_STORAGE_KEY = 'ide_app_bible_banner_state';
export const MAX_CUSTOM_BIBLE_BANNERS = 20;
export const MAX_BIBLE_BANNER_DATA_URL_LENGTH = 215_000;
export const MAX_BIBLE_BANNER_REMOTE_URL_LENGTH = 1000;

export const DEFAULT_BIBLE_BANNERS: readonly BibleBannerItem[] = [
  {
    id: 'bible-color-navy',
    label: 'Azul Noite',
    kind: 'color',
    value: '#0B1D3A',
    textMode: 'light',
    isDefault: true,
  },
  {
    id: 'bible-color-olive',
    label: 'Verde Oliveira',
    kind: 'color',
    value: '#172B24',
    textMode: 'light',
    isDefault: true,
  },
  {
    id: 'bible-color-burgundy',
    label: 'Vinho Sacro',
    kind: 'color',
    value: '#3B1422',
    textMode: 'light',
    isDefault: true,
  },
  {
    id: 'bible-color-obsidian',
    label: 'Grafite Obsidiana',
    kind: 'color',
    value: '#1A1814',
    textMode: 'light',
    isDefault: true,
  },
  {
    id: 'bible-color-parchment',
    label: 'Creme Pergaminho',
    kind: 'color',
    value: '#F6F1E3',
    textMode: 'dark',
    isDefault: true,
  },
];

export const DEFAULT_BIBLE_BANNER_STATE: Readonly<BibleBannerState> = {
  enabled: false,
  activeBannerId: DEFAULT_BIBLE_BANNERS[0].id,
  customBanners: [],
};

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$/;

export function sanitizeBibleBannerHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

export function sanitizeBibleBannerImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length <= MAX_BIBLE_BANNER_DATA_URL_LENGTH ? trimmed : undefined;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trimmed.length <= MAX_BIBLE_BANNER_REMOTE_URL_LENGTH ? trimmed : undefined;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.length <= MAX_BIBLE_BANNER_REMOTE_URL_LENGTH ? trimmed : undefined;
  }
  return undefined;
}

export function sanitizeBibleBannerTextMode(value: unknown): BibleBannerTextMode | undefined {
  if (value === 'light' || value === 'dark') return value;
  return undefined;
}

function sanitizeCustomBannerItem(raw: unknown): BibleBannerItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 60) : '';
  const kind = obj.kind === 'color' || obj.kind === 'image' ? obj.kind : null;
  if (!id || !kind) return null;

  const textMode: BibleBannerTextMode = obj.textMode === 'dark' ? 'dark' : 'light';

  if (kind === 'color') {
    const color = sanitizeBibleBannerHexColor(obj.value);
    if (!color) return null;
    return {
      id,
      label: label || color,
      kind: 'color',
      value: color,
      textMode,
      isDefault: false,
    };
  }

  const imageUrl = sanitizeBibleBannerImageUrl(obj.value);
  if (!imageUrl) return null;
  return {
    id,
    label: label || 'Imagem personalizada',
    kind: 'image',
    value: imageUrl,
    textMode,
    isDefault: false,
  };
}

export function getAllBibleBanners(state: BibleBannerState): BibleBannerItem[] {
  return [...DEFAULT_BIBLE_BANNERS, ...state.customBanners];
}

export function loadBibleBannerState(raw: string | null | undefined): BibleBannerState {
  if (!raw || typeof raw !== 'string') {
    return {
      enabled: DEFAULT_BIBLE_BANNER_STATE.enabled,
      activeBannerId: DEFAULT_BIBLE_BANNER_STATE.activeBannerId,
      customBanners: [],
    };
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return {
        enabled: DEFAULT_BIBLE_BANNER_STATE.enabled,
        activeBannerId: DEFAULT_BIBLE_BANNER_STATE.activeBannerId,
        customBanners: [],
      };
    }

    const customBanners: BibleBannerItem[] = [];
    const seenIds = new Set(DEFAULT_BIBLE_BANNERS.map((b) => b.id));
    if (Array.isArray(parsed.customBanners)) {
      for (const item of parsed.customBanners) {
        if (customBanners.length >= MAX_CUSTOM_BIBLE_BANNERS) break;
        const clean = sanitizeCustomBannerItem(item);
        if (clean && !seenIds.has(clean.id)) {
          seenIds.add(clean.id);
          customBanners.push(clean);
        }
      }
    }

    const allIds = new Set([
      ...DEFAULT_BIBLE_BANNERS.map((b) => b.id),
      ...customBanners.map((b) => b.id),
    ]);
    const requestedId =
      typeof parsed.activeBannerId === 'string' ? parsed.activeBannerId.trim() : '';
    const activeBannerId = allIds.has(requestedId)
      ? requestedId
      : DEFAULT_BIBLE_BANNERS[0].id;

    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : false,
      activeBannerId,
      customBanners,
    };
  } catch {
    return {
      enabled: DEFAULT_BIBLE_BANNER_STATE.enabled,
      activeBannerId: DEFAULT_BIBLE_BANNER_STATE.activeBannerId,
      customBanners: [],
    };
  }
}

export function serializeBibleBannerState(state: BibleBannerState): string {
  return JSON.stringify({
    enabled: Boolean(state.enabled),
    activeBannerId: state.activeBannerId || DEFAULT_BIBLE_BANNERS[0].id,
    customBanners: state.customBanners.slice(0, MAX_CUSTOM_BIBLE_BANNERS),
  });
}

export function resolveActiveBibleBanner(state: BibleBannerState): BibleBannerItem | null {
  if (!state.enabled || !state.activeBannerId) return null;
  const all = getAllBibleBanners(state);
  return all.find((b) => b.id === state.activeBannerId) || null;
}

export function selectBibleBanner(
  state: BibleBannerState,
  bannerId: string
): BibleBannerState {
  const all = getAllBibleBanners(state);
  if (!all.some((b) => b.id === bannerId)) return state;
  return {
    ...state,
    enabled: true,
    activeBannerId: bannerId,
  };
}

export function setBibleBannerEnabled(
  state: BibleBannerState,
  enabled: boolean
): BibleBannerState {
  const all = getAllBibleBanners(state);
  const validActiveId =
    state.activeBannerId && all.some((b) => b.id === state.activeBannerId)
      ? state.activeBannerId
      : DEFAULT_BIBLE_BANNERS[0].id;
  return {
    ...state,
    enabled: Boolean(enabled),
    activeBannerId: validActiveId,
  };
}

export function addCustomBibleBanner(
  state: BibleBannerState,
  banner: BibleBannerItem
): BibleBannerState {
  const clean = sanitizeCustomBannerItem(banner);
  if (!clean) return state;
  const deduped = state.customBanners.filter((b) => b.id !== clean.id);
  return {
    enabled: true,
    activeBannerId: clean.id,
    customBanners: [clean, ...deduped].slice(0, MAX_CUSTOM_BIBLE_BANNERS),
  };
}

export function removeCustomBibleBanner(
  state: BibleBannerState,
  bannerId: string
): BibleBannerState {
  const nextCustom = state.customBanners.filter((b) => b.id !== bannerId);
  const nextActiveId =
    state.activeBannerId === bannerId
      ? nextCustom[0]?.id || DEFAULT_BIBLE_BANNERS[0].id
      : state.activeBannerId;
  return {
    ...state,
    activeBannerId: nextActiveId,
    customBanners: nextCustom,
  };
}

export function applyBibleBannerToVerseSlide(
  slide: CustomVerseSlide,
  banner: BibleBannerItem | null
): CustomVerseSlide {
  const base: CustomVerseSlide = {
    reference: slide.reference,
    text: slide.text,
    version: slide.version,
    ...(slide.fontScale !== undefined ? { fontScale: slide.fontScale } : {}),
  };

  if (!banner) return base;

  if (banner.kind === 'color') {
    const color = sanitizeBibleBannerHexColor(banner.value);
    if (!color) return base;
    return {
      ...base,
      backgroundColor: color,
      textMode: banner.textMode,
    };
  }

  const imageUrl = sanitizeBibleBannerImageUrl(banner.value);
  if (!imageUrl) return base;
  return {
    ...base,
    backgroundImageUrl: imageUrl,
    textMode: banner.textMode,
  };
}

export function getBibleBannerVisualKey(
  slide: CustomVerseSlide | null | undefined
): string {
  if (!slide) return '';
  if (slide.backgroundImageUrl) {
    const url = slide.backgroundImageUrl;
    const shortUrl = url.length > 120 ? `len:${url.length}:${url.slice(-24)}` : url;
    return `img:${shortUrl}:${slide.textMode || 'light'}`;
  }
  if (slide.backgroundColor) {
    return `clr:${slide.backgroundColor}:${slide.textMode || 'light'}`;
  }
  return 'default';
}
