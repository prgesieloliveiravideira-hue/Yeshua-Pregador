export const DEFAULT_GEMINI_TIMEOUT_MS = 35_000;

export async function executeWithTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs = DEFAULT_GEMINI_TIMEOUT_MS,
  label = 'Gemini'
): Promise<T> {
  const safeTimeout = Math.max(50, Math.round(timeoutMs));
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(
        `TIMEOUT: ${label} não respondeu em ${Math.max(1, Math.round(safeTimeout / 1000))}s.`
      );
      controller.abort(err);
      reject(err);
    }, safeTimeout);
  });

  try {
    return await Promise.race([task(controller.signal), timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /TIMEOUT|ABORTED|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed|500|502|503|504|DEADLINE_EXCEEDED|UNAVAILABLE|429|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(
    msg
  );
}

export interface GeminiAttemptConfig {
  model: string;
  timeoutMs?: number;
  delayBeforeMs?: number;
}

export const DEFAULT_GEMINI_ATTEMPTS: GeminiAttemptConfig[] = [
  { model: 'gemini-3.5-flash-lite', timeoutMs: 26_000, delayBeforeMs: 0 },
  { model: 'gemini-2.5-flash', timeoutMs: 26_000, delayBeforeMs: 200 },
  { model: 'gemini-2.0-flash', timeoutMs: 24_000, delayBeforeMs: 300 },
  { model: 'gemini-4-hydrogen', timeoutMs: 32_000, delayBeforeMs: 400 },
];

export async function executeGeminiWithFallback<T>(params: {
  attempts?: GeminiAttemptConfig[];
  invoke: (model: string, signal: AbortSignal) => Promise<T>;
  onFallback?: (failedModel: string, nextModel: string, err: unknown) => void;
  isRetryable?: (err: unknown) => boolean;
}): Promise<T> {
  const attempts = params.attempts && params.attempts.length > 0 ? params.attempts : DEFAULT_GEMINI_ATTEMPTS;
  const { invoke, onFallback, isRetryable = isTransientGeminiError } = params;

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    if (attempt.delayBeforeMs && attempt.delayBeforeMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayBeforeMs));
    }
    try {
      return await executeWithTimeout(
        (signal) => invoke(attempt.model, signal),
        attempt.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS,
        attempt.model
      );
    } catch (err: unknown) {
      lastError = err;
      const hasNext = i < attempts.length - 1;
      const msg = err instanceof Error ? err.message : String(err || '');
      const isOverloadOr503 = /503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|high demand|overloaded|TIMEOUT|504/i.test(msg);
      if (!hasNext || (!isRetryable(err) && !isOverloadOr503)) {
        throw err;
      }
      onFallback?.(attempt.model, attempts[i + 1].model, err);
    }
  }

  const finalMsg = lastError instanceof Error ? lastError.message : String(lastError || '');
  if (/503|UNAVAILABLE|high demand|overloaded|TIMEOUT/i.test(finalMsg)) {
    throw new Error(
      'Os servidores de IA estão momentaneamente sobrecarregados (alta demanda). O YESHUA alternou entre vários modelos mas todos retornaram alta demanda. Tente novamente em alguns segundos ou use a importação manual.'
    );
  }
  throw lastError instanceof Error ? lastError : new Error('Falha ao consultar o modelo de IA.');
}
