import type { IncomingMessage, ServerResponse } from 'http';
import { verifyOptionalAccessKey } from '../server/messagesDb';
import { formatReadableError } from '../src/utils/errorFormat';

export interface VercelLikeRequest extends IncomingMessage {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
}

export interface VercelLikeResponse extends ServerResponse {
  status?: (code: number) => VercelLikeResponse;
  json?: (payload: unknown) => VercelLikeResponse;
  send?: (body: unknown) => VercelLikeResponse;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://yeshua-pregador.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];

function isAllowedOrigin(origin: string): boolean {
  const clean = origin.trim().replace(/\/+$/, '');
  const envOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (DEFAULT_ALLOWED_ORIGINS.includes(clean) || envOrigins.includes(clean)) {
    return true;
  }
  if (
    process.env.ALLOW_VERCEL_PREVIEWS === 'true' &&
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)
  ) {
    return true;
  }
  return false;
}

export function applyCorsAndSecurityHeaders(
  req: VercelLikeRequest,
  res: VercelLikeResponse
): boolean {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rawOrigin = req.headers.origin;
  const origin = Array.isArray(rawOrigin) ? rawOrigin[0] || '' : rawOrigin || '';
  if (origin) {
    res.setHeader('Vary', 'Origin');
    if (isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Accept, X-Access-Key'
      );
      res.setHeader('Access-Control-Max-Age', '86400');
    } else if (req.method === 'OPTIONS') {
      res.statusCode = 403;
      res.end();
      return true;
    }
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function sendJson(res: VercelLikeResponse, statusCode: number, payload: unknown): void {
  const statusFn = res.status;
  const jsonFn = res.json;
  if (typeof statusFn === 'function' && typeof jsonFn === 'function') {
    const nextRes = statusFn.call(res, statusCode);
    if (typeof nextRes?.json === 'function') {
      nextRes.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function checkOptionalAuth(req: VercelLikeRequest, res: VercelLikeResponse): boolean {
  const authHeader = req.headers.authorization || req.headers['x-access-key'];
  const value = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!verifyOptionalAccessKey(value)) {
    sendJson(res, 401, {
      ok: false,
      error: 'Chave de acesso inválida ou ausente para este servidor.',
    });
    return false;
  }
  return true;
}

export async function readJsonBody(req: VercelLikeRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    const parsed = JSON.parse(req.body);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
}

export function sendApiError(res: VercelLikeResponse, err: unknown, fallbackMessage: string): void {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const message = formatReadableError(err, fallbackMessage);
  if (code === 'DATABASE_NOT_CONFIGURED' || /DATABASE_URL/i.test(message)) {
    sendJson(res, 503, {
      ok: false,
      code: 'DATABASE_NOT_CONFIGURED',
      error:
        'Banco Neon Postgres não configurado. Defina a variável DATABASE_URL nas variáveis de ambiente da Vercel.',
    });
    return;
  }
  sendJson(res, 500, { ok: false, error: message });
}

export function queryParam(
  req: VercelLikeRequest,
  key: string
): string {
  const val = req.query?.[key];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  if (typeof val === 'string') return val.trim();
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return String(parsed.searchParams.get(key) || '').trim();
    } catch {
      return '';
    }
  }
  return '';
}
