const OBJECT_TO_STRING_PATTERN = /^\[object \w+\]$/;

function cleanText(value: string): string | null {
  const text = value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || OBJECT_TO_STRING_PATTERN.test(text)) return null;
  return text.length > 300 ? `${text.slice(0, 297)}...` : text;
}

/** Pulls a human-readable message out of anything a server or SDK might return as an "error". */
export function extractErrorText(value: unknown, depth = 0): string | null {
  if (value == null || depth > 4) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return extractErrorText(JSON.parse(trimmed), depth + 1) ?? cleanText(trimmed);
      } catch {
        return cleanText(trimmed);
      }
    }
    return cleanText(trimmed);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = extractErrorText(item, depth + 1);
      if (text) return text;
    }
    return null;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['error', 'message', 'details', 'detail', 'reason', 'statusText']) {
      const text = extractErrorText(record[key], depth + 1);
      if (text) return text;
    }
  }
  return null;
}

/** Message suitable for showing to the user; never returns "[object Object]". */
export function toErrorMessage(err: unknown, fallback: string): string {
  return extractErrorText(err) ?? fallback;
}

/** Readable message for a failed API response, including when the route is missing (e.g. 404 HTML). */
export function describeApiFailure(
  status: number,
  payload: unknown,
  rawText: string | null | undefined,
  fallback: string
): string {
  const fromPayload = extractErrorText(payload);
  if (fromPayload) return fromPayload;
  if (status === 404 || status === 405) {
    return 'O servidor da aplicação não respondeu a esta função (rota da API indisponível). Atualize a página e tente novamente; se persistir, a publicação precisa ser refeita.';
  }
  if (status === 413) {
    return 'Os arquivos enviados são grandes demais para o servidor. Reduza o tamanho e tente novamente.';
  }
  if (status === 504) {
    return 'O servidor demorou demais para responder. Tente novamente em instantes.';
  }
  const preview = rawText ? cleanText(rawText)?.slice(0, 140) : null;
  return preview ? `${fallback} (HTTP ${status}: ${preview})` : `${fallback} (HTTP ${status})`;
}
