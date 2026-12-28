export function formatReadableError(
  err: unknown,
  fallback = 'Ocorreu um erro inesperado. Tente novamente.'
): string {
  if (typeof err === 'string') {
    const trimmed = err.trim();
    if (trimmed && trimmed !== '[object Object]') {
      return trimmed;
    }
    return fallback;
  }

  if (err instanceof Error) {
    const msg = String(err.message || '').trim();
    if (msg && msg !== '[object Object]') {
      return msg;
    }
    const nestedErr = (err as { error?: unknown }).error;
    if (nestedErr !== undefined) {
      return formatReadableError(nestedErr, fallback);
    }
    return fallback;
  }

  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    if (typeof record.message === 'string') {
      const msg = record.message.trim();
      if (msg && msg !== '[object Object]') {
        return msg;
      }
    }
    if (record.error !== undefined && record.error !== err) {
      const nested = formatReadableError(record.error, '');
      if (nested) return nested;
    }
    if (typeof record.details === 'string' && record.details.trim()) {
      return record.details.trim();
    }
    try {
      const json = JSON.stringify(err);
      if (json && json !== '{}' && json !== '[]') {
        return json.length > 360 ? `${json.slice(0, 357)}...` : json;
      }
    } catch {
      // Fall through to fallback
    }
  }

  return fallback;
}
