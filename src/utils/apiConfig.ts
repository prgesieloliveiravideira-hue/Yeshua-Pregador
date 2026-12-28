export function normalizeApiBaseUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function resolveApiUrl(path: string, baseUrlRaw?: string | null): string {
  const cleanPath = String(path || '').trim();
  if (!cleanPath) return cleanPath;
  if (/^https?:\/\//i.test(cleanPath)) return cleanPath;
  const base = normalizeApiBaseUrl(baseUrlRaw);
  const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function resolveWsUrl(
  wsPath = '/ws/projection',
  baseUrlRaw?: string | null,
  fallbackLocation?: { protocol: string; host: string }
): string {
  const normalizedPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  const base = normalizeApiBaseUrl(baseUrlRaw);
  if (base) {
    const parsed = new URL(base);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}${normalizedPath}`;
  }
  if (fallbackLocation?.host) {
    const wsProto = fallbackLocation.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${fallbackLocation.host}${normalizedPath}`;
  }
  return `ws://localhost:3000${normalizedPath}`;
}

export function getApiBaseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return normalizeApiBaseUrl(env?.VITE_API_URL);
  } catch {
    return '';
  }
}

export function apiUrl(path: string): string {
  return resolveApiUrl(path, getApiBaseUrl());
}

export function wsUrl(wsPath = '/ws/projection'): string {
  return resolveWsUrl(
    wsPath,
    getApiBaseUrl(),
    typeof window !== 'undefined' ? window.location : undefined
  );
}
