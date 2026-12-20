import type { SlideBackgroundAsset } from '../types';

export const BACKGROUND_LIBRARY_STORAGE_KEY = 'ide_app_slide_backgrounds';
export const MAX_BACKGROUND_DATA_URL_LENGTH = 210_000;
export const MAX_STORED_BACKGROUNDS = 50;

export function parseStoredBackgrounds(raw: string | null): SlideBackgroundAsset[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SlideBackgroundAsset =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.name === 'string' &&
              typeof item.dataUrl === 'string' &&
              item.dataUrl.length > 0 &&
              item.dataUrl.length <= MAX_BACKGROUND_DATA_URL_LENGTH
          )
      )
      .slice(0, MAX_STORED_BACKGROUNDS);
  } catch {
    return [];
  }
}

export function loadStoredBackgrounds(): SlideBackgroundAsset[] {
  try {
    return parseStoredBackgrounds(localStorage.getItem(BACKGROUND_LIBRARY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveStoredBackgrounds(assets: SlideBackgroundAsset[]): boolean {
  try {
    localStorage.setItem(
      BACKGROUND_LIBRARY_STORAGE_KEY,
      JSON.stringify(assets.slice(0, MAX_STORED_BACKGROUNDS))
    );
    return true;
  } catch {
    return false;
  }
}

export function mergeCloudAndLocalBackgrounds(params: {
  cloudAssets: SlideBackgroundAsset[];
  localAssets: SlideBackgroundAsset[];
  fromCache?: boolean;
  previouslySyncedIds?: Set<string>;
}): SlideBackgroundAsset[] {
  const {
    cloudAssets,
    localAssets,
    fromCache = false,
    previouslySyncedIds = new Set<string>(),
  } = params;

  const byId = new Map<string, SlideBackgroundAsset>();
  for (const c of cloudAssets) {
    byId.set(c.id, c);
  }

  for (const l of localAssets) {
    const existing = byId.get(l.id);
    if (!existing) {
      if (!fromCache && previouslySyncedIds.has(l.id)) {
        continue;
      }
      byId.set(l.id, l);
      continue;
    }
    if (l.updatedAt && existing.updatedAt && l.updatedAt > existing.updatedAt) {
      byId.set(l.id, l);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
    .slice(0, MAX_STORED_BACKGROUNDS);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao abrir o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses an uploaded image file cleanly via Canvas so it remains sharp on 16:9 Telão
 * while staying compact enough for localStorage, Firestore, and live room projection (< 180 KB).
 */
export async function compressImageFileToBackgroundAsset(
  file: File,
  customName?: string
): Promise<SlideBackgroundAsset> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`"${file.name}" não é uma imagem válida.`);
  }

  const rawDataUrl = await fileToDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const dimensionSteps = [
    { maxW: 1280, maxH: 720 },
    { maxW: 960, maxH: 540 },
    { maxW: 800, maxH: 450 },
  ];
  const qualitySteps = [0.8, 0.68, 0.54, 0.42];
  const targetMaxLength = 175_000;

  let chosenDataUrl = '';
  let chosenMime = 'image/jpeg';

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto gráfico indisponível para processar imagem.');
  }

  outer: for (const dims of dimensionSteps) {
    const ratio = Math.min(dims.maxW / img.width, dims.maxH / img.height, 1);
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const mime of ['image/webp', 'image/jpeg']) {
      for (const quality of qualitySteps) {
        const candidate = canvas.toDataURL(mime, quality);
        if (!chosenDataUrl || candidate.length < chosenDataUrl.length) {
          chosenDataUrl = candidate;
          chosenMime = candidate.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
        }
        if (candidate.length <= targetMaxLength) {
          chosenDataUrl = candidate;
          chosenMime = candidate.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
          break outer;
        }
      }
    }
  }

  if (!chosenDataUrl || chosenDataUrl.length > MAX_BACKGROUND_DATA_URL_LENGTH) {
    throw new Error(
      `A imagem "${file.name}" ficou muito pesada para sincronização. Escolha outra imagem ou recorte antes de anexar.`
    );
  }

  const nowIso = new Date().toISOString();
  const baseName = (customName || file.name.replace(/\.[^.]+$/, '') || 'Fundo personalizado')
    .trim()
    .slice(0, 80);
  const rand = Math.random().toString(36).slice(2, 7);

  return {
    id: `bg-${Date.now()}-${rand}`,
    name: baseName || 'Fundo personalizado',
    dataUrl: chosenDataUrl,
    mimeType: chosenMime,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function createBackgroundAssetFromUrl(url: string, name?: string): SlideBackgroundAsset {
  const cleanedUrl = url.trim();
  if (!/^https?:\/\/\S+$/i.test(cleanedUrl)) {
    throw new Error('Informe uma URL válida iniciando com http:// ou https://');
  }
  if (cleanedUrl.length > 1000) {
    throw new Error('URL muito longa para salvar no banco de fundos.');
  }

  const nowIso = new Date().toISOString();
  const inferredName =
    (name || '').trim() ||
    cleanedUrl.split('/').pop()?.split('?')[0]?.slice(0, 40) ||
    'Fundo por Link';
  const rand = Math.random().toString(36).slice(2, 7);

  return {
    id: `bg-${Date.now()}-${rand}`,
    name: inferredName.slice(0, 80),
    dataUrl: cleanedUrl,
    mimeType: 'text/uri-list',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

const compressedProjectionBgCache = new Map<string, string>();
const inflightProjectionBgCache = new Map<string, Promise<string | null>>();

function fastProjectionBgKey(dataUrl: string, targetMaxLength: number): string {
  let hash = 0x811c9dc5;
  const step = Math.max(1, Math.floor(dataUrl.length / 2048));
  for (let i = 0; i < dataUrl.length; i += step) {
    hash ^= dataUrl.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${targetMaxLength}:${dataUrl.length}:${(hash >>> 0).toString(36)}`;
}

/**
 * Ensures any inline `data:image/...` background fits within Firestore's per-field
 * 215 KB limit for live `liveSlideBg` delivery without dropping the image.
 * Results are cached in memory by fast hash so repeated slide jumps cost 0 ms.
 */
export async function compressDataUrlForProjection(
  rawUrl: string,
  targetMaxLength = 195_000
): Promise<string | null> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'solid') return null;
  if (!trimmed.startsWith('data:image/')) {
    return trimmed.length <= 215_000 ? trimmed : null;
  }
  if (trimmed.length <= Math.min(targetMaxLength, 210_000)) {
    return trimmed;
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  const cacheKey = fastProjectionBgKey(trimmed, targetMaxLength);
  const cached = compressedProjectionBgCache.get(cacheKey);
  if (cached) {
    compressedProjectionBgCache.delete(cacheKey);
    compressedProjectionBgCache.set(cacheKey, cached);
    return cached;
  }

  const inflight = inflightProjectionBgCache.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const work = (async (): Promise<string | null> => {
    try {
      const img = await loadImageElement(trimmed);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      const dimensionSteps = [
        { maxW: 1280, maxH: 720 },
        { maxW: 1024, maxH: 576 },
        { maxW: 854, maxH: 480 },
        { maxW: 640, maxH: 360 },
      ];
      const qualitySteps = [0.76, 0.62, 0.48, 0.36];
      let best = '';

      outer: for (const dims of dimensionSteps) {
        const ratio = Math.min(dims.maxW / img.width, dims.maxH / img.height, 1);
        const width = Math.max(1, Math.round(img.width * ratio));
        const height = Math.max(1, Math.round(img.height * ratio));
        canvas.width = width;
        canvas.height = height;
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        for (const mime of ['image/webp', 'image/jpeg']) {
          for (const quality of qualitySteps) {
            const candidate = canvas.toDataURL(mime, quality);
            if (!best || candidate.length < best.length) {
              best = candidate;
            }
            if (candidate.length <= targetMaxLength) {
              best = candidate;
              break outer;
            }
          }
        }
      }

      if (best && best.length <= 215_000) {
        compressedProjectionBgCache.set(cacheKey, best);
        if (compressedProjectionBgCache.size > 60) {
          const oldest = compressedProjectionBgCache.keys().next().value;
          if (oldest) compressedProjectionBgCache.delete(oldest);
        }
        return best;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightProjectionBgCache.delete(cacheKey);
    }
  })();

  inflightProjectionBgCache.set(cacheKey, work);
  return work;
}

