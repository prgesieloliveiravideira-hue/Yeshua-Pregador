import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  exportCompactVersionPack,
  getBooksOverview,
  getChapterComparison,
  getChapterVerses,
  isValidBibleVersion,
  searchBibleVerses,
} from './server/bibleService';
import {
  ProjectionHub,
  isFixedChurchCode,
  normalizePairingCode,
} from './server/projectionHub';
import fs from 'fs';
import crypto from 'crypto';
import {
  AUDIO_ID_FILENAME_PATTERN,
  isValidMp3FileMeta,
  MAX_MP3_UPLOAD_BYTES,
} from './src/utils/audioSync';
import {
  type DualPdfRenderedPageImage,
  extractBibleReferencesFromText,
  extractTextFromDocumentBuffer,
  structureDualPdfMessageWithAI,
  structureUploadedOutlineManually,
  structureUploadedOutlineWithAI,
  structureUploadedPhotosWithAI,
} from './server/outlineImporter';
import { generateSlidesWithAI } from './server/slideGenerator';
import { buildStandaloneTelaoHtml } from './src/utils/standaloneTelaoHtml';
import { createDualPdfJobStore } from './server/dualPdfJobs';
import { executeGeminiWithFallback } from './server/geminiTimeout';
import {
  createDirectVercelBlobUploadToken,
  DEFAULT_BLOB_WORKSPACE_UID,
  deleteUserVercelBlob,
  isVercelBlobConfigured,
  listUserVercelBlobs,
  MAX_VERCEL_BLOB_UPLOAD_BYTES,
  putFileToVercelBlob,
  VERCEL_BLOB_STORE_NAME,
} from './server/blobStorage';
import {
  deleteBackground,
  fetchWorkspaceSnapshot,
  getDatabaseConfigDiagnostic,
  getMessageById,
  getWorkspaceId,
  isDatabaseConfigured,
  listMessages,
  sanitizeDatabaseErrorMessage,
  softDeleteEvent,
  softDeleteMessage,
  upsertBackgrounds,
  upsertEvents,
  upsertMessages,
  upsertPreferences,
  verifyOptionalAccessKey,
} from './server/messagesDb';
import { formatReadableError } from './src/utils/errorFormat';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolvePort(): number {
  const portFlagIndex = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (portFlagIndex !== -1 && process.argv[portFlagIndex + 1]) {
    const parsed = parseInt(process.argv[portFlagIndex + 1], 10);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  const portEqArg = process.argv.find((arg) => arg.startsWith('--port='));
  if (portEqArg) {
    const parsed = parseInt(portEqArg.split('=')[1], 10);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }

  const defaultPort = process.env.DEFAULT_APP_PORT
    ? parseInt(process.env.DEFAULT_APP_PORT, 10)
    : 3000;
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : undefined;
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : undefined;

  if (envPort && !Number.isNaN(envPort) && envPort !== nginxPort) {
    return envPort;
  }
  return !Number.isNaN(defaultPort) ? defaultPort : 3000;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const DEFAULT_ALLOWED_ORIGINS = [
    'https://yeshua-pregador.vercel.app',
  ];
  const DEV_ALLOWED_ORIGINS =
    process.env.NODE_ENV !== 'production'
      ? [
          'http://localhost:3000',
          'http://localhost:5173',
          'http://127.0.0.1:3000',
          'http://127.0.0.1:5173',
        ]
      : [];
  const envAllowedOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowedOriginsSet = new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...DEV_ALLOWED_ORIGINS,
    ...envAllowedOrigins,
  ]);
  const allowVercelPreviews = process.env.ALLOW_VERCEL_PREVIEWS === 'true';

  const isAllowedCorsOrigin = (origin: string): boolean => {
    const clean = origin.trim().replace(/\/+$/, '');
    if (allowedOriginsSet.has(clean)) return true;
    if (allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) {
      return true;
    }
    return false;
  };

  // Explicit CORS allowlist for /api (never uses wildcard '*' on authenticated endpoints)
  app.use('/api', (req, res, next) => {
    const originHeader = req.headers.origin;
    const origin = typeof originHeader === 'string' ? originHeader.trim() : '';

    if (origin) {
      res.setHeader('Vary', 'Origin');
      if (isAllowedCorsOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader(
          'Access-Control-Allow-Methods',
          'GET, POST, PUT, PATCH, DELETE, OPTIONS'
        );
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, Accept, X-Async-Job, X-Access-Key'
        );
        res.setHeader('Access-Control-Max-Age', '86400');
        if (req.method === 'OPTIONS') {
          return res.sendStatus(204);
        }
      } else if (req.method === 'OPTIONS') {
        return res.sendStatus(403);
      }
    } else if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }

    return next();
  });

  const httpServer = http.createServer(app);
  const projectionHub = new ProjectionHub();
  const PORT = resolvePort();
  const HOST = '0.0.0.0';

  const MAX_OUTLINE_BYTES = 250 * 1024 * 1024;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_OUTLINE_BYTES,
      files: 1,
    },
  });

  const uploadAudio = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_MP3_UPLOAD_BYTES,
      files: 1,
    },
  });

  const audioStorageDir = path.resolve(__dirname, '.data', 'audio');
  fs.mkdirSync(audioStorageDir, { recursive: true });

  const waitingPhotoStorageDir = path.resolve(__dirname, '.data', 'waiting-photos');
  fs.mkdirSync(waitingPhotoStorageDir, { recursive: true });
  const uploadWaitingImage = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 15 * 1024 * 1024,
      files: 1,
    },
  });

  app.post('/api/projection/waiting-photo/upload', uploadWaitingImage.single('file'), (req, res) => {
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ ok: false, error: 'Selecione uma imagem válida (.jpg, .png, .webp).' });
    }
    const ext = path.extname(req.file.originalname || '.jpg').toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      return res.status(400).json({ ok: false, error: 'Formato de imagem não suportado. Use JPG, PNG ou WebP.' });
    }
    const fileId = `wait-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    const targetPath = path.resolve(waitingPhotoStorageDir, fileId);
    fs.writeFileSync(targetPath, req.file.buffer);
    return res.json({
      ok: true,
      url: `/api/projection/waiting-photo/${fileId}`,
      fileId,
    });
  });

  app.get('/api/projection/waiting-photo/:fileId', (req, res) => {
    const fileId = String(req.params.fileId || '').trim();
    if (!/^wait-\d+-[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(fileId)) {
      return res.status(400).json({ ok: false, error: 'Identificador de imagem inválido.' });
    }
    const targetPath = path.resolve(waitingPhotoStorageDir, fileId);
    if (!targetPath.startsWith(waitingPhotoStorageDir + path.sep) || !fs.existsSync(targetPath)) {
      return res.status(404).json({ ok: false, error: 'Imagem de espera não encontrada.' });
    }
    const ext = path.extname(targetPath).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
    };
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', mimeMap[ext] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(targetPath);
  });

  const presetBgFileMap: Record<string, string> = {
    cinematic: 'slide_bg_cinematic_1796850931956.jpg',
    airy: 'slide_bg_airy_1796850931661.jpg',
    dramatic: 'slide_bg_dramatic_1796850931882.jpg',
    documentary: 'slide_bg_documentary_1796850932255.jpg',
    minimal: 'slide_bg_minimal_1796850933307.jpg',
    horizon: 'slide_bg_horizon_1796850933517.jpg',
  };
  const presetBgDir = path.resolve(__dirname, 'src', 'assets', 'images');

  app.get('/api/projection/preset-bg/:preset', (req, res) => {
    const presetKey = String(req.params.preset || '').trim().toLowerCase();
    const fileName = presetBgFileMap[presetKey];
    if (!fileName) {
      return res.status(404).json({ ok: false, error: 'Imagem de tema não encontrada.' });
    }
    const targetPath = path.resolve(presetBgDir, fileName);
    if (!targetPath.startsWith(presetBgDir + path.sep) || !fs.existsSync(targetPath)) {
      return res.status(404).json({ ok: false, error: 'Arquivo de tema não encontrado.' });
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.sendFile(targetPath);
  });

  app.use(express.json({ limit: '80mb' }));

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'YESHUA', timestamp: new Date().toISOString() });
  });

  // MP3 Audio Upload & Range Streaming for Sermon End / Background Worship Playback on Telão

  app.post('/api/audio/upload', (req, res) => {
    const contentType = String(req.headers['content-type'] || '');
    const isMultipart =
      req.is('multipart/form-data') || contentType.toLowerCase().includes('multipart/form-data');

    const saveAudioBuffer = (buffer: Buffer, rawFileName: string, mimeType: string) => {
      if (!buffer || buffer.length === 0) {
        return res.status(400).json({ ok: false, error: 'O arquivo MP3 está vazio.' });
      }
      if (buffer.length > MAX_MP3_UPLOAD_BYTES) {
        return res
          .status(400)
          .json({ ok: false, error: 'O áudio MP3 excede o limite máximo de 100 MB.' });
      }
      const cleanName = path.basename(rawFileName || 'audio-mensagem.mp3').slice(0, 160);
      if (!isValidMp3FileMeta(cleanName, mimeType)) {
        return res.status(400).json({
          ok: false,
          error: 'Formato não suportado. Selecione um arquivo de áudio .mp3 válido.',
        });
      }

      const fileId = `aud-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp3`;
      const targetPath = path.resolve(audioStorageDir, fileId);
      fs.writeFileSync(targetPath, buffer);

      return res.json({
        ok: true,
        url: `/api/audio/${fileId}`,
        fileName: cleanName,
        sizeBytes: buffer.length,
      });
    };

    if (!isMultipart && req.is('application/json') && req.body && typeof req.body === 'object') {
      const b = req.body as Record<string, unknown>;
      const rawBase64 = typeof b.fileBase64 === 'string' ? b.fileBase64.trim() : '';
      const fileName = typeof b.fileName === 'string' ? b.fileName.trim() : 'audio-mensagem.mp3';
      const mimeType = typeof b.mimeType === 'string' ? b.mimeType.trim() : 'audio/mpeg';
      if (!rawBase64) {
        return res.status(400).json({ ok: false, error: 'Nenhum arquivo MP3 enviado.' });
      }
      const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
      const buf = Buffer.from(cleanBase64, 'base64');
      return saveAudioBuffer(buf, fileName, mimeType);
    }

    uploadAudio.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'O áudio MP3 excede o limite máximo de 100 MB.'
            : 'Falha ao enviar o arquivo MP3.';
        return res.status(400).json({ ok: false, error: msg });
      }
      if (!req.file) {
        return res.status(400).json({ ok: false, error: 'Selecione um arquivo .mp3 para anexar.' });
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const decodedName = decodeMultipartFilename(req.file.originalname, body.fileName);
      return saveAudioBuffer(req.file.buffer, decodedName, req.file.mimetype || 'audio/mpeg');
    });
  });

  app.get('/api/audio/:fileId', (req, res) => {
    const fileId = String(req.params.fileId || '').trim();
    if (!AUDIO_ID_FILENAME_PATTERN.test(fileId)) {
      return res.status(400).json({ ok: false, error: 'Identificador de áudio inválido.' });
    }
    const targetPath = path.resolve(audioStorageDir, fileId);
    if (!targetPath.startsWith(audioStorageDir + path.sep) || !fs.existsSync(targetPath)) {
      return res.status(404).json({ ok: false, error: 'Áudio MP3 não encontrado no servidor.' });
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(targetPath);
  });

  // Projection Session REST Endpoints (Lookup & HTTP fallback creation + lightweight delta updates)

  app.post('/api/projection/session', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const snapshot = projectionHub.createRestRoom(body as any);
    const { topics: _omittedTopics, ...lightState } = snapshot;
    res.json({
      ok: true,
      state: body.lightweightAck ? lightState : snapshot,
    });
  });

  app.patch('/api/projection/session/:code', (req, res) => {
    const updated = projectionHub.updateRestRoom(req.params.code, req.body || {});
    if (!updated) {
      return res.status(404).json({
        ok: false,
        error: 'Sala não encontrada para atualização incremental.',
      });
    }
    const { topics: _omittedTopics, ...lightState } = updated;
    return res.json({ ok: true, state: lightState });
  });

  app.delete('/api/projection/session/:code', (req, res) => {
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : undefined;
    const stopped = projectionHub.stopRoom(req.params.code, deviceId);
    res.json({ ok: true, deleted: stopped, code: req.params.code });
  });

  app.get('/api/projection/session/:code', (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const displayClientId =
      typeof req.query.clientId === 'string' && req.query.clientId.trim()
        ? req.query.clientId.trim().slice(0, 64)
        : undefined;
    const knownSig =
      typeof req.query.knownSig === 'string' && req.query.knownSig.trim()
        ? req.query.knownSig.trim().slice(0, 128)
        : undefined;
    const snapshot = projectionHub.getRoomSnapshot(req.params.code, {
      displayClientId,
      knownSig,
    });
    if (!snapshot) {
      return res.status(404).json({
        ok: false,
        error: 'Código de projeção não encontrado ou sessão encerrada.',
      });
    }
    return res.json({ ok: true, state: snapshot });
  });

  // Probes whether the Shared App URL (ais-pre-*) is actually live (not 404) before handing it out
  app.get('/api/projection/public-status', async (req, res) => {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    const rawProto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim() || 'https';
    const envAppUrl = String(process.env.APP_URL || '').trim();
    const headerOrigin = rawHost ? `${rawProto}://${rawHost}` : '';
    const isHeaderAiStudioHost = /^ais-(dev|pre)-/i.test(rawHost);
    const currentOrigin = isHeaderAiStudioHost ? headerOrigin : envAppUrl || headerOrigin;

    let isDevOrigin = false;
    let publicUrl = currentOrigin;
    try {
      const parsed = new URL(currentOrigin);
      if (parsed.hostname.toLowerCase().startsWith('ais-dev-')) {
        isDevOrigin = true;
        parsed.hostname = `ais-pre-${parsed.hostname.slice('ais-dev-'.length)}`;
        publicUrl = `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // keep raw
    }

    if (!isDevOrigin || !publicUrl) {
      return res.json({
        ok: true,
        isDevOrigin: false,
        publicUrl,
        publicUrlReachable: true,
        statusCode: 200,
      });
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const probe = await fetch(publicUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);
      const reachable = probe.status !== 404 && probe.status < 500;
      return res.json({
        ok: true,
        isDevOrigin: true,
        publicUrl,
        publicUrlReachable: reachable,
        statusCode: probe.status,
      });
    } catch {
      return res.json({
        ok: true,
        isDevOrigin: true,
        publicUrl,
        publicUrlReachable: false,
        statusCode: 0,
      });
    }
  });

  // Serves a self-contained HTML Telão receiver file usable on any PC/email even before AI Studio Share/Deploy
  app.get('/api/projection/telao-html', (req, res) => {
    const rawCodigo = String(req.query.codigo || req.query.sala || '');
    const code = normalizePairingCode(rawCodigo);
    const autoConnectInitialCode = req.query.auto === '1' || isFixedChurchCode(code);
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    const rawProto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim() || 'https';
    const envAppUrl = String(process.env.APP_URL || '').trim();
    const headerOrigin = rawHost ? `${rawProto}://${rawHost}` : '';
    let appOrigin = /^ais-(dev|pre)-/i.test(rawHost) ? headerOrigin : envAppUrl || headerOrigin;
    try {
      const parsed = new URL(appOrigin);
      if (parsed.hostname.toLowerCase().startsWith('ais-dev-')) {
        parsed.hostname = `ais-pre-${parsed.hostname.slice('ais-dev-'.length)}`;
      }
      appOrigin = `${parsed.protocol}//${parsed.host}`;
    } catch {
      // keep raw
    }
    const html = buildStandaloneTelaoHtml({
      initialCode: code,
      autoConnectInitialCode,
      appOrigin,
    });
    const fileName = isFixedChurchCode(code)
      ? 'IDE-Telao-Fixo-Igreja.html'
      : autoConnectInitialCode && code
      ? `IDE-Telao-Sala-${code}.html`
      : 'IDE-Telao-Parear.html';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.send(html);
  });

  // Bible API: 66 books metadata & available versions (NVI, ARA, NVT)
  app.get('/api/bible/books', (_req, res) => {
    res.json(getBooksOverview());
  });

  // Bible API: Fetch single chapter for NVI, ARA, or NVT
  app.get('/api/bible/chapter', (req, res) => {
    const versionParam = String(req.query.version || 'NVI').toUpperCase();
    const version = isValidBibleVersion(versionParam) ? versionParam : 'NVI';
    const bookQuery = String(req.query.book || '1');
    const chapterNum = parseInt(String(req.query.chapter || '1'), 10) || 1;

    const result = getChapterVerses(version, bookQuery, chapterNum);
    if (!result) {
      return res.status(404).json({ error: 'Livro bíblico não encontrado.' });
    }
    return res.json(result);
  });

  // Bible API: Parallel comparison across NVI, ARA, and NVT
  app.get('/api/bible/compare', (req, res) => {
    const bookQuery = String(req.query.book || '1');
    const chapterNum = parseInt(String(req.query.chapter || '1'), 10) || 1;

    const result = getChapterComparison(bookQuery, chapterNum);
    if (!result) {
      return res.status(404).json({ error: 'Livro bíblico não encontrado.' });
    }
    return res.json(result);
  });

  // Bible API: Search across all 66 books in chosen version
  app.get('/api/bible/search', (req, res) => {
    const versionParam = String(req.query.version || 'NVI').toUpperCase();
    const version = isValidBibleVersion(versionParam) ? versionParam : 'NVI';
    const q = String(req.query.q || '');
    const testamentParam = String(req.query.testament || 'ALL').toUpperCase();
    const testament =
      testamentParam === 'AT' || testamentParam === 'NT' ? testamentParam : 'ALL';
    const limit = parseInt(String(req.query.limit || '60'), 10) || 60;

    return res.json(searchBibleVerses(version, q, { testament, limit }));
  });

  // Bible API: Compact full-version pack for offline browser IndexedDB caching
  app.get('/api/bible/version-pack', (req, res) => {
    const versionParam = String(req.query.version || 'NVI').toUpperCase();
    const version = isValidBibleVersion(versionParam) ? versionParam : 'NVI';
    return res.json(exportCompactVersionPack(version));
  });

  interface UploadedOutlineInput {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    body: Record<string, unknown>;
    transport: 'formdata' | 'json';
  }

  function decodeMultipartFilename(rawOriginalName: string, bodyFileName?: unknown): string {
    if (typeof bodyFileName === 'string' && bodyFileName.trim()) {
      return path.basename(bodyFileName.trim());
    }
    try {
      const utf8Recovered = Buffer.from(rawOriginalName, 'latin1').toString('utf8');
      if (utf8Recovered && !utf8Recovered.includes('\uFFFD')) {
        return path.basename(utf8Recovered);
      }
    } catch {
      // keep raw name
    }
    return path.basename(rawOriginalName || 'esboco');
  }

  const parseOutlineRequestPayload = (
    req: express.Request,
    res: express.Response
  ): Promise<UploadedOutlineInput | null> =>
    new Promise((resolve) => {
      const contentType = String(req.headers['content-type'] || '');
      const isMultipart = req.is('multipart/form-data') || contentType.toLowerCase().includes('multipart/form-data');

      if (!isMultipart && req.is('application/json') && req.body && typeof req.body === 'object') {
        const rawBase64 = typeof req.body.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
        const fileName = typeof req.body.fileName === 'string' ? req.body.fileName.trim() : '';
        const mimeType = typeof req.body.mimeType === 'string' ? req.body.mimeType.trim() : '';

        if (!rawBase64 || !fileName) {
          res.status(400).json({
            ok: false,
            error: 'Selecione um arquivo Word (.docx, .doc) ou PDF (.pdf) para continuar.',
          });
          resolve(null);
          return;
        }

        const cleanedBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
        const buffer = Buffer.from(cleanedBase64, 'base64');
        if (buffer.length === 0) {
          res.status(400).json({ ok: false, error: 'O arquivo enviado está vazio ou inválido.' });
          resolve(null);
          return;
        }
        if (buffer.length > MAX_OUTLINE_BYTES) {
          res.status(400).json({ ok: false, error: 'O arquivo excede o limite máximo de 250 MB.' });
          resolve(null);
          return;
        }

        console.log('[IDE APP][OutlineUpload] Recebido via JSON fallback:', {
          endpoint: req.path,
          fileName,
          mimeType: mimeType || '(vazio)',
          bytes: buffer.length,
        });

        resolve({
          buffer,
          fileName,
          mimeType,
          body: req.body as Record<string, unknown>,
          transport: 'json',
        });
        return;
      }

      upload.single('file')(req, res, (uploadErr: unknown) => {
        if (uploadErr) {
          console.error('[IDE APP][OutlineUpload] Erro no processamento FormData/multer:', {
            endpoint: req.path,
            contentType,
            error: uploadErr instanceof Error ? uploadErr.message : String(uploadErr),
          });
          const msg =
            uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
              ? 'O arquivo excede o limite máximo de 250 MB.'
              : 'Falha ao ler o arquivo enviado via FormData.';
          res.status(400).json({ ok: false, error: msg });
          resolve(null);
          return;
        }

        if (!req.file) {
          console.warn('[IDE APP][OutlineUpload] FormData sem campo file:', {
            endpoint: req.path,
            contentType,
            bodyKeys: Object.keys((req.body || {}) as Record<string, unknown>),
          });
          res.status(400).json({
            ok: false,
            error: 'Nenhum arquivo Word ou PDF foi anexado no formulário.',
          });
          resolve(null);
          return;
        }

        const body = (req.body || {}) as Record<string, unknown>;
        const resolvedFileName = decodeMultipartFilename(req.file.originalname, body.fileName);
        const rawMime = req.file.mimetype || '';
        const resolvedMimeType =
          (!rawMime || rawMime === 'application/octet-stream') && typeof body.mimeType === 'string' && body.mimeType.trim()
            ? body.mimeType.trim()
            : rawMime;

        console.log('[IDE APP][OutlineUpload] Recebido via FormData:', {
          endpoint: req.path,
          originalname: req.file.originalname,
          resolvedFileName,
          multerMime: req.file.mimetype || '(vazio)',
          resolvedMimeType: resolvedMimeType || '(vazio)',
          bytes: req.file.buffer.length,
        });

        resolve({
          buffer: req.file.buffer,
          fileName: resolvedFileName,
          mimeType: resolvedMimeType,
          body,
          transport: 'formdata',
        });
      });
    });

  // Document Outline Preview (Instant local text + Bible verse detection before AI structuring)
  app.post('/api/outline/preview-extract', async (req, res) => {
    const payload = await parseOutlineRequestPayload(req, res);
    if (!payload) return;

    try {
      const versionRaw = String(payload.body?.bibleVersion || 'NVI').toUpperCase();
      const bibleVersion = isValidBibleVersion(versionRaw) ? versionRaw : 'NVI';

      const extraction = await extractTextFromDocumentBuffer(
        payload.buffer,
        payload.fileName,
        payload.mimeType
      );
      const detectedRefs = extractBibleReferencesFromText(extraction.text, bibleVersion);

      return res.json({
        ok: true,
        transport: payload.transport,
        fileName: extraction.fileName,
        format: extraction.format,
        pageCount: extraction.pageCount,
        extractedCharacters: extraction.text.length,
        textExcerpt: extraction.text.slice(0, 600),
        detectedVerses: detectedRefs.map((r) => ({
          reference: r.canonicalRef,
          text: r.verseText,
        })),
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível ler o conteúdo do documento.';
      console.error('[IDE APP][OutlineUpload] Falha na extração de prévia:', {
        fileName: payload.fileName,
        transport: payload.transport,
        error: message,
      });
      return res.status(400).json({ ok: false, error: message });
    }
  });

  // Document Outline Import (Word / PDF -> Manual or AI structuring preserving 100% of Bible verses)
  app.post('/api/outline/import', async (req, res) => {
    const payload = await parseOutlineRequestPayload(req, res);
    if (!payload) return;

    const creationPath =
      String(payload.body?.creationPath || 'ai').toLowerCase() === 'manual' ? 'manual' : 'ai';

    try {
      const rawMinutes = parseInt(String(payload.body?.targetMinutes || '35'), 10);
      const targetMinutes = Number.isFinite(rawMinutes)
        ? Math.min(Math.max(rawMinutes, 5), 180)
        : 35;

      const versionRaw = String(payload.body?.bibleVersion || 'NVI').toUpperCase();
      const bibleVersion = isValidBibleVersion(versionRaw) ? versionRaw : 'NVI';

      const fidelityMode =
        String(payload.body?.fidelityMode || 'integral') === 'pulpit' ? 'pulpit' : 'integral';

      if (creationPath === 'manual') {
        const result = await structureUploadedOutlineManually({
          buffer: payload.buffer,
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          targetMinutes,
          bibleVersion,
          fidelityMode,
        });
        return res.json({
          ok: true,
          creationPath: 'manual',
          sermon: result.sermon,
          audit: result.audit,
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || !apiKey.trim()) {
        const result = await structureUploadedOutlineManually({
          buffer: payload.buffer,
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          targetMinutes,
          bibleVersion,
          fidelityMode,
        });
        return res.json({
          ok: true,
          creationPath: 'ai',
          sermon: result.sermon,
          audit: result.audit,
        });
      }

      try {
        const result = await structureUploadedOutlineWithAI({
          buffer: payload.buffer,
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          targetMinutes,
          bibleVersion,
          fidelityMode,
          apiKey,
        });

        return res.json({
          ok: true,
          creationPath: 'ai',
          sermon: result.sermon,
          audit: result.audit,
        });
      } catch (aiErr: unknown) {
        console.warn('[IDE APP][OutlineImport] Falha na IA, ativando fallback local robusto:', aiErr);
        const result = await structureUploadedOutlineManually({
          buffer: payload.buffer,
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          targetMinutes,
          bibleVersion,
          fidelityMode,
        });
        return res.json({
          ok: true,
          creationPath: 'ai',
          sermon: result.sermon,
          audit: result.audit,
        });
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Falha ao estruturar o esboço enviado.';
      const isClientFormatError =
        /não suportado|vazio|inválido|corrompido|estrutura Word|legível|imagens escaneadas/i.test(
          message
        );
      if (isClientFormatError) {
        return res.status(400).json({
          ok: false,
          error: message,
        });
      }
      try {
        const result = await structureUploadedOutlineManually({
          buffer: payload.buffer,
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          targetMinutes: 35,
          bibleVersion: 'NVI',
          fidelityMode: 'integral',
        });
        return res.json({
          ok: true,
          creationPath: 'ai',
          sermon: result.sermon,
          audit: result.audit,
        });
      } catch (fallbackErr: unknown) {
        const fallbackMsg = fallbackErr instanceof Error ? fallbackErr.message : message;
        return res.status(400).json({
          ok: false,
          error: fallbackMsg,
        });
      }
    }
  });

  const uploadPhotos = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 15 * 1024 * 1024,
      files: 10,
    },
  });

  app.post('/api/outline/import-photos', uploadPhotos.array('photos', 10), async (req, res) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      const body = (req.body || {}) as Record<string, unknown>;

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || !apiKey.trim()) {
        return res.status(503).json({
          ok: false,
          code: 'MISSING_API_KEY',
          error: 'Chave GEMINI_API_KEY não configurada no servidor. Configure sua chave em Settings > Secrets.',
        });
      }

      const rawMinutes = parseInt(String(body.targetMinutes || '35'), 10);
      const targetMinutes = Number.isFinite(rawMinutes) ? Math.min(Math.max(rawMinutes, 5), 180) : 35;
      const versionRaw = String(body.bibleVersion || 'NVI').toUpperCase();
      const bibleVersion = isValidBibleVersion(versionRaw) ? versionRaw : 'NVI';
      const optionalIdea = String(body.idea || body.optionalIdea || '').trim();

      const imageItems: Array<{ buffer: Buffer; mimeType: string; fileName: string }> = [];
      if (files.length > 0) {
        for (const f of files) {
          imageItems.push({
            buffer: f.buffer,
            mimeType: f.mimetype || 'image/jpeg',
            fileName: f.originalname || 'foto.jpg',
          });
        }
      } else {
        const jsonImages = (body.images as Array<{ base64: string; mimeType?: string; fileName?: string }>) || [];
        for (const img of jsonImages.slice(0, 10)) {
          const cleanB64 = img.base64.includes(',') ? img.base64.split(',').pop() || '' : img.base64;
          const buf = Buffer.from(cleanB64, 'base64');
          if (buf.length > 0) {
            imageItems.push({
              buffer: buf,
              mimeType: img.mimeType || 'image/jpeg',
              fileName: img.fileName || 'foto.jpg',
            });
          }
        }
      }

      if (imageItems.length === 0) {
        return res.status(400).json({ ok: false, error: 'Anexe de 1 a 10 fotos para criar a mensagem.' });
      }

      const result = await structureUploadedPhotosWithAI({
        images: imageItems,
        targetMinutes,
        bibleVersion,
        optionalIdea,
        apiKey,
      });

      return res.json({
        ok: true,
        sermon: result.sermon,
        audit: result.audit,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Falha ao estruturar mensagem pelas fotos.';
      return res.status(502).json({ ok: false, error: message });
    }
  });

  const MAX_DUAL_PDF_BYTES = 250 * 1024 * 1024;
  const uploadDualPdf = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_DUAL_PDF_BYTES,
      files: 2,
    },
  });

  const parseRenderedPageImages = (raw: unknown, maxItems = 40): DualPdfRenderedPageImage[] => {
    if (!Array.isArray(raw)) return [];
    const parsed: DualPdfRenderedPageImage[] = [];
    for (const item of raw.slice(0, maxItems)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const dataBase64 = typeof rec.dataBase64 === 'string' ? rec.dataBase64.trim() : '';
      if (!dataBase64) continue;
      const mimeType =
        typeof rec.mimeType === 'string' && rec.mimeType.trim()
          ? rec.mimeType.trim()
          : 'image/jpeg';
      const pageNumber = Number(rec.pageNumber) || parsed.length + 1;
      parsed.push({ pageNumber, mimeType, dataBase64 });
    }
    return parsed;
  };

  const dualPdfJobs = createDualPdfJobStore();

  app.get('/api/outline/import-dual-pdf/status/:jobId', (req, res) => {
    const jobId = String(req.params.jobId || '').trim();
    if (!jobId) {
      return res.status(400).json({ ok: false, status: 'failed', error: 'Identificador da tarefa ausente.' });
    }
    const job = dualPdfJobs.getJob(jobId);
    if (!job) {
      return res.status(404).json({
        ok: false,
        status: 'not_found',
        error: 'Tarefa de cruzamento não encontrada ou expirada. Tente enviar os arquivos novamente.',
      });
    }
    if (job.status === 'processing') {
      return res.json({
        ok: true,
        jobId: job.id,
        status: 'processing',
        stageLabel: job.stageLabel,
      });
    }
    if (job.status === 'completed' && job.sermon && job.audit) {
      return res.json({
        ok: true,
        jobId: job.id,
        status: 'completed',
        stageLabel: job.stageLabel,
        sermon: job.sermon,
        audit: job.audit,
      });
    }
    return res.json({
      ok: false,
      jobId: job.id,
      status: 'failed',
      statusCode: job.statusCode || 502,
      error: job.error || 'Falha ao cruzar a apresentação de slides com o esboço da mensagem.',
    });
  });

  app.post('/api/outline/import-dual-pdf', (req, res) => {
    const contentType = String(req.headers['content-type'] || '');
    const isMultipart =
      req.is('multipart/form-data') || contentType.toLowerCase().includes('multipart/form-data');

    const handleDualPdf = async (input: {
      slidesPdfBuffer?: Buffer;
      slidesFileName: string;
      slidesMimeType: string;
      slidesPageCount?: number;
      slidesExtractedText?: string;
      pptxSlidesBreakdown?: string;
      slidePageImages?: DualPdfRenderedPageImage[];
      messagePdfBuffer?: Buffer;
      messageFileName: string;
      messageMimeType: string;
      messagePageCount?: number;
      messageExtractedText?: string;
      messagePageImages?: DualPdfRenderedPageImage[];
      body: Record<string, unknown>;
    }) => {
      try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || !apiKey.trim()) {
          return res.status(503).json({
            ok: false,
            code: 'MISSING_API_KEY',
            error:
              'Chave GEMINI_API_KEY não configurada no servidor. Configure sua chave em Settings > Secrets.',
          });
        }

        const rawMinutes = parseInt(String(input.body.targetMinutes || '35'), 10);
        const targetMinutes = Number.isFinite(rawMinutes)
          ? Math.min(Math.max(rawMinutes, 5), 180)
          : 35;
        const versionRaw = String(input.body.bibleVersion || 'NVI').toUpperCase();
        const bibleVersion = isValidBibleVersion(versionRaw) ? versionRaw : 'NVI';
        const fidelityMode =
          String(input.body.fidelityMode || 'integral') === 'pulpit' ? 'pulpit' : 'integral';
        const optionalInstruction =
          typeof input.body.optionalInstruction === 'string'
            ? input.body.optionalInstruction.trim()
            : typeof input.body.idea === 'string'
            ? input.body.idea.trim()
            : '';
        const preserveOriginalDeck =
          input.body.preserveOriginalDeck !== false &&
          input.body.preserveOriginalDeck !== 'false';

        const wantsAsyncJob =
          req.query.async === '1' ||
          req.headers['x-async-job'] === '1' ||
          input.body.asyncJob === true ||
          input.body.asyncJob === 'true';

        const mapDualPdfError = (err: unknown): { message: string; status: number } => {
          const message =
            err instanceof Error
              ? err.message
              : 'Falha ao cruzar a apresentação de slides com o esboço da mensagem.';
          const isClientError =
            /PDF válido|estrutura válida|PowerPoint|vazio|inválido|assinatura|ausente|encontrar texto legível/i.test(
              message
            );
          const status = isClientError
            ? 400
            : /429|Limite de requisições/i.test(message)
            ? 429
            : /401|403|Chave GEMINI_API_KEY|UNAUTHENTICATED|PERMISSION_DENIED/i.test(message)
            ? 403
            : 502;
          return { message, status };
        };

        if (wantsAsyncJob) {
          const job = dualPdfJobs.createJob('Cruzando slides e mensagem com a IA...');
          res.status(202).json({
            ok: true,
            async: true,
            jobId: job.id,
            status: job.status,
            stageLabel: job.stageLabel,
          });

          void (async () => {
            try {
              const result = await structureDualPdfMessageWithAI({
                slidesPdfBuffer: input.slidesPdfBuffer,
                slidesFileName: input.slidesFileName,
                slidesMimeType: input.slidesMimeType,
                slidesPageCount: input.slidesPageCount,
                slidesExtractedText: input.slidesExtractedText,
                pptxSlidesBreakdown: input.pptxSlidesBreakdown,
                slidePageImages: input.slidePageImages,
                messagePdfBuffer: input.messagePdfBuffer,
                messageFileName: input.messageFileName,
                messageMimeType: input.messageMimeType,
                messagePageCount: input.messagePageCount,
                messageExtractedText: input.messageExtractedText,
                messagePageImages: input.messagePageImages,
                targetMinutes,
                bibleVersion,
                fidelityMode,
                preserveOriginalDeck,
                optionalInstruction,
                apiKey,
                onStageChange: (stageLabel) => dualPdfJobs.updateStage(job.id, stageLabel),
              });
              dualPdfJobs.completeJob(job.id, {
                sermon: result.sermon,
                audit: result.audit,
              });
            } catch (err: unknown) {
              const { message, status } = mapDualPdfError(err);
              dualPdfJobs.failJob(job.id, message, status);
            }
          })();
          return;
        }

        const result = await structureDualPdfMessageWithAI({
          slidesPdfBuffer: input.slidesPdfBuffer,
          slidesFileName: input.slidesFileName,
          slidesMimeType: input.slidesMimeType,
          slidesPageCount: input.slidesPageCount,
          slidesExtractedText: input.slidesExtractedText,
          pptxSlidesBreakdown: input.pptxSlidesBreakdown,
          slidePageImages: input.slidePageImages,
          messagePdfBuffer: input.messagePdfBuffer,
          messageFileName: input.messageFileName,
          messageMimeType: input.messageMimeType,
          messagePageCount: input.messagePageCount,
          messageExtractedText: input.messageExtractedText,
          messagePageImages: input.messagePageImages,
          targetMinutes,
          bibleVersion,
          fidelityMode,
          preserveOriginalDeck,
          optionalInstruction,
          apiKey,
        });

        return res.json({
          ok: true,
          sermon: result.sermon,
          audit: result.audit,
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Falha ao cruzar a apresentação de slides com o esboço da mensagem.';
        const isClientError =
          /PDF válido|estrutura válida|PowerPoint|vazio|inválido|assinatura|ausente|encontrar texto legível/i.test(
            message
          );
        const status = isClientError
          ? 400
          : /429|Limite de requisições/i.test(message)
          ? 429
          : /401|403|Chave GEMINI_API_KEY|UNAUTHENTICATED|PERMISSION_DENIED/i.test(message)
          ? 403
          : 502;
        return res.status(status).json({ ok: false, error: message });
      }
    };

    if (!isMultipart && req.is('application/json') && req.body && typeof req.body === 'object') {
      const b = req.body as Record<string, unknown>;
      const rawSlides =
        typeof b.slidesPdfBase64 === 'string'
          ? b.slidesPdfBase64.trim()
          : typeof b.slidesDeckBase64 === 'string'
          ? b.slidesDeckBase64.trim()
          : '';
      const rawMessage =
        typeof b.messagePdfBase64 === 'string'
          ? b.messagePdfBase64.trim()
          : typeof b.messageDocBase64 === 'string'
          ? b.messageDocBase64.trim()
          : '';

      const slidePageImages = parseRenderedPageImages(b.slidePageImages, 40);
      const messagePageImages = parseRenderedPageImages(b.messagePageImages, 32);
      const slidesExtractedText =
        typeof b.slidesExtractedText === 'string' ? b.slidesExtractedText : '';
      const pptxSlidesBreakdown =
        typeof b.pptxSlidesBreakdown === 'string' ? b.pptxSlidesBreakdown : '';
      const messageExtractedText =
        typeof b.messageExtractedText === 'string' ? b.messageExtractedText : '';
      const slidesPageCount = Number(b.slidesPageCount) || undefined;
      const messagePageCount = Number(b.messagePageCount) || undefined;

      if (!rawSlides && slidePageImages.length === 0 && !pptxSlidesBreakdown.trim() && !slidesExtractedText.trim()) {
        return res.status(400).json({
          ok: false,
          error: 'Anexe o arquivo de apresentação (PowerPoint .pptx ou PDF de Slides).',
        });
      }

      if (!rawMessage && messagePageImages.length === 0 && !messageExtractedText.trim()) {
        return res.status(400).json({
          ok: false,
          error: 'Anexe o arquivo do esboço (Word .docx/.doc ou PDF da Mensagem).',
        });
      }

      const slidesB64 = rawSlides
        ? rawSlides.includes(',')
          ? rawSlides.split(',').pop() || ''
          : rawSlides
        : '';
      const msgB64 = rawMessage
        ? rawMessage.includes(',')
          ? rawMessage.split(',').pop() || ''
          : rawMessage
        : '';
      const slidesPdfBuffer = slidesB64 ? Buffer.from(slidesB64, 'base64') : undefined;
      const messagePdfBuffer = msgB64 ? Buffer.from(msgB64, 'base64') : undefined;

      if (
        (slidesPdfBuffer && slidesPdfBuffer.length > MAX_DUAL_PDF_BYTES) ||
        (messagePdfBuffer && messagePdfBuffer.length > MAX_DUAL_PDF_BYTES)
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Cada arquivo enviado deve ter no máximo 250 MB.',
        });
      }

      void handleDualPdf({
        slidesPdfBuffer,
        slidesFileName:
          typeof b.slidesFileName === 'string' && b.slidesFileName.trim()
            ? path.basename(b.slidesFileName.trim())
            : 'slides-imagens.pdf',
        slidesMimeType:
          typeof b.slidesMimeType === 'string' && b.slidesMimeType.trim()
            ? b.slidesMimeType.trim()
            : 'application/pdf',
        slidesPageCount,
        slidesExtractedText,
        pptxSlidesBreakdown,
        slidePageImages,
        messagePdfBuffer,
        messageFileName:
          typeof b.messageFileName === 'string' && b.messageFileName.trim()
            ? path.basename(b.messageFileName.trim())
            : 'mensagem-esboco.pdf',
        messageMimeType:
          typeof b.messageMimeType === 'string' && b.messageMimeType.trim()
            ? b.messageMimeType.trim()
            : 'application/pdf',
        messagePageCount,
        messageExtractedText,
        messagePageImages,
        body: b,
      });
      return;
    }

    uploadDualPdf.fields([
      { name: 'slidesPdf', maxCount: 1 },
      { name: 'slidesDeck', maxCount: 1 },
      { name: 'messagePdf', maxCount: 1 },
      { name: 'messageDoc', maxCount: 1 },
    ])(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'Um dos arquivos excede o limite máximo de 250 MB.'
            : 'Falha ao ler os dois arquivos enviados.';
        return res.status(400).json({ ok: false, error: msg });
      }

      const filesMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
      const slidesFile = filesMap.slidesPdf?.[0] || filesMap.slidesDeck?.[0];
      const messageFile = filesMap.messagePdf?.[0] || filesMap.messageDoc?.[0];
      if (!slidesFile || !messageFile) {
        return res.status(400).json({
          ok: false,
          error:
            'Selecione os dois arquivos obrigatórios: Apresentação (PowerPoint .pptx ou PDF) e Esboço da Mensagem (Word ou PDF).',
        });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      void handleDualPdf({
        slidesPdfBuffer: slidesFile.buffer,
        slidesFileName: decodeMultipartFilename(slidesFile.originalname, body.slidesFileName),
        slidesMimeType: slidesFile.mimetype || 'application/pdf',
        messagePdfBuffer: messageFile.buffer,
        messageFileName: decodeMultipartFilename(messageFile.originalname, body.messageFileName),
        messageMimeType: messageFile.mimetype || 'application/pdf',
        body,
      });
    });
  });

  // AI "Florescer uma Ideia" - High-quality homiletical & PowerPoint slide generator
  app.post('/api/flourish', async (req, res) => {
    try {
      const { idea, passage, targetMinutes, audience, bibleVersion: rawVersion } = req.body || {};
      const apiKey = process.env.GEMINI_API_KEY;
      const versionRaw = String(rawVersion || 'NVI').toUpperCase();
      const bibleVersion = isValidBibleVersion(versionRaw) ? versionRaw : 'NVI';
      const totalMins = Math.min(Math.max(parseInt(String(targetMinutes || '35'), 10) || 35, 10), 120);

      if (!apiKey || !apiKey.trim()) {
        return res.status(200).json({
          success: false,
          fallback: true,
          message: 'Chave GEMINI_API_KEY não configurada no servidor. Usando gerador estruturado inteligente.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = `Você é um mentor sênior de homilética cristã, exegese bíblica e diretor criativo de slides PowerPoint para igrejas no aplicativo YESHUA.
Crie uma mensagem completa, profunda, pastoral, fiel às Escrituras e estruturada para leitura confortável no púlpito + slides PowerPoint de altíssima qualidade no telão.

DIRETRIZES DE EXCELÊNCIA:
1. ESTILO DE LEITURA DO PÚLPITO: Em "notes", escreva de 2 a 4 parágrafos fluidos e pastorais por tópico (não apenas frases soltas), prontos para o pregador ler ao vivo. Use ==destaque== para destacar de 1 a 2 expressões-chave de alto impacto em amarelo, e __sublinhado__ para enfatizar 1 verdade prática conclusiva por tópico.
2. FIDELIDADE BÍBLICA: Forneça referências reais em "scripture" e em "supportingScriptures" (versículos complementares relevantes ao tópico). Use a versão ${bibleVersion}.
3. SLIDES POWERPOINT DE QUALIDADE: Para cada tópico crie:
   - "slideHeadline": título de impacto de slide executivo/editorial (máx. 8 palavras, claro à distância).
   - "slideSubtitle": subtítulo complementar elegante (máx. 14 palavras).
   - "slideKeyPoints": 2 a 3 pontos visuais curtos e memoráveis para compor o slide PowerPoint (máx. 10 palavras cada).
   - "slideVerse": referência curta ou frase-âncora para o telão.
   - "slideLayout": escolha estrategicamente entre "hero" (abertura), "points" (tópico com bullets visuais), "scripture" (foco na Palavra) ou "appeal" (conclusão/apelo).
4. DIVISÃO DE TEMPO: Crie de 4 a 5 tópicos (Introdução, Tópicos 1..3 e Conclusão & Apelo) somando exatamente ${totalMins} minutos.`;

      const prompt = `Crie uma mensagem de pregação completa e slides PowerPoint de alta qualidade para:
- Ideia central / Tema: ${idea || 'Graça e Fidelidade Divina'}
- Passagem base sugerida: ${passage || 'Escolha a passagem bíblica mais apropriada'}
- Versão bíblica: ${bibleVersion}
- Tempo total da pregação: ${totalMins} minutos
- Público / Ocasião: ${audience || 'Culto de Celebração'}`;

      const invokeFlourishModel = async (modelId: string, signal: AbortSignal) =>
        ai.models.generateContent({
          model: modelId,
          contents: prompt,
          config: {
            abortSignal: signal,
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: 'Título forte e claro da mensagem.' },
                theme: { type: Type.STRING, description: 'Resumo do tema em 1 frase.' },
                mainScripture: { type: Type.STRING, description: 'Referência bíblica principal.' },
                totalEstimatedMinutes: { type: Type.INTEGER },
                conclusionAction: { type: Type.STRING, description: 'Apelo pastoral e oração final.' },
                topics: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      title: { type: Type.STRING, description: 'Ex: 1. O PODER DA FÉ' },
                      scripture: { type: Type.STRING, description: 'Referência principal do tópico (ex: Hebreus 11:1).' },
                      scriptureText: { type: Type.STRING, description: `Texto bíblico na versão ${bibleVersion}.` },
                      supportingScriptures: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            reference: { type: Type.STRING },
                            text: { type: Type.STRING },
                          },
                          required: ['reference'],
                        },
                      },
                      estimatedMinutes: { type: Type.INTEGER },
                      notes: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: 'Parágrafos ricos de pregação usando ==destaque== e __sublinhado__.',
                      },
                      slideHeadline: { type: Type.STRING },
                      slideSubtitle: { type: Type.STRING },
                      slideKeyPoints: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      slideVerse: { type: Type.STRING },
                      slideLayout: { type: Type.STRING },
                    },
                    required: ['title', 'scripture', 'estimatedMinutes', 'notes', 'slideHeadline', 'slideKeyPoints'],
                  },
                },
              },
              required: ['title', 'theme', 'mainScripture', 'topics'],
            },
          },
        });

      const response = await executeGeminiWithFallback({
        invoke: invokeFlourishModel,
      });

      const text = (response.text || '').trim();
      const parsed = JSON.parse(text);

      // Hydrate canonical Scripture texts from local 66-book Bible store so every verse is 100% accurate
      if (Array.isArray(parsed.topics)) {
        for (const t of parsed.topics) {
          if (t.scripture) {
            const matched = extractBibleReferencesFromText(String(t.scripture), bibleVersion)[0];
            if (matched) {
              t.scripture = matched.canonicalRef;
              t.scriptureText = matched.verseText;
            }
          }
          if (Array.isArray(t.supportingScriptures)) {
            t.supportingScriptures = t.supportingScriptures.map((sup: { reference?: string; text?: string }) => {
              if (!sup?.reference) return sup;
              const matched = extractBibleReferencesFromText(String(sup.reference), bibleVersion)[0];
              return matched
                ? { reference: matched.canonicalRef, text: matched.verseText }
                : sup;
            });
          }
        }
      }

      return res.json({ success: true, outline: parsed });
    } catch (err: any) {
      console.warn('[IDE APP] Aviso no Florescer Ideia (ativando fallback inteligente):', err.message);
      return res.status(200).json({
        success: false,
        fallback: true,
        error: err.message || 'Erro ao processar Florescer Ideia',
      });
    }
  });

  // AI PowerPoint Slide Generator per sermon topic
  app.post('/api/slides/generate', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !apiKey.trim()) {
      return res.status(503).json({
        ok: false,
        code: 'MISSING_API_KEY',
        error:
          'Chave GEMINI_API_KEY não configurada no servidor. Configure sua chave no painel Settings > Secrets para gerar slides com IA.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawTopics = Array.isArray(body.topics) ? body.topics : [];
    if (rawTopics.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'Adicione pelo menos um tópico à mensagem antes de gerar os slides com IA.',
      });
    }

    const versionRaw = String(body.bibleVersion || 'NVI').toUpperCase();
    const bibleVersion = isValidBibleVersion(versionRaw) ? versionRaw : 'NVI';
    const rawTheme = String(body.preferredTheme || 'noir').toLowerCase();
    const preferredTheme =
      rawTheme === 'gold' || rawTheme === 'minimal' || rawTheme === 'warm' ? rawTheme : 'noir';
    const rawAspect = String(body.aspectRatio || '16:9');
    const aspectRatio =
      rawAspect === '4:3' ||
      rawAspect === '1:1' ||
      rawAspect === '21:9' ||
      rawAspect === '16:10' ||
      rawAspect === '9:16'
        ? rawAspect
        : '16:9';
    const backgroundMode =
      body.backgroundMode === 'per-topic' || body.backgroundMode === 'ai-8k'
        ? 'per-topic'
        : 'single';
    const rawVisualStyle = String(body.visualStyle || 'ai');
    const visualStyle =
      rawVisualStyle === 'cinematic' ||
      rawVisualStyle === 'airy' ||
      rawVisualStyle === 'dramatic' ||
      rawVisualStyle === 'documentary' ||
      rawVisualStyle === 'minimal_editorial'
        ? rawVisualStyle
        : 'ai';

    try {
      const slides = await generateSlidesWithAI({
        request: {
          sermonTitle: String(body.sermonTitle || 'Mensagem de Púlpito'),
          theme: typeof body.theme === 'string' ? body.theme : '',
          mainPassage: typeof body.mainPassage === 'string' ? body.mainPassage : '',
          bibleVersion,
          preferredTheme,
          aspectRatio,
          backgroundMode,
          visualStyle,
          topics: rawTopics.map((item: unknown, idx: number) => {
            const t = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
            return {
              id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `topic-${idx + 1}`,
              order: Number(t.order) || idx + 1,
              title: String(t.title || `Tópico ${idx + 1}`),
              scriptureReference:
                typeof t.scriptureReference === 'string' ? t.scriptureReference : undefined,
              scriptureText: typeof t.scriptureText === 'string' ? t.scriptureText : undefined,
              supportingScriptures: Array.isArray(t.supportingScriptures)
                ? (t.supportingScriptures as Array<{ reference: string; text: string }>)
                : undefined,
              notes: Array.isArray(t.notes) ? t.notes.map((n) => String(n || '')) : [],
            };
          }),
        },
        apiKey,
      });

      return res.json({ ok: true, slides });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Falha ao gerar os slides PowerPoint com IA.';
      const status = /429|RESOURCE_EXHAUSTED|quota/i.test(message)
        ? 429
        : /403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(message)
        ? 403
        : /503|UNAVAILABLE|overloaded|high demand/i.test(message)
        ? 503
        : /tópico/i.test(message)
        ? 400
        : 502;
      console.error('[IDE APP][SlideGen] Falha ao gerar slides com IA:', {
        status,
        error: message,
      });
      return res.status(status).json({
        ok: false,
        error: message,
      });
    }
  });

  const requireOptionalAccessKey = (
    req: express.Request,
    res: express.Response
  ): boolean => {
    const authHeader = req.headers.authorization || req.headers['x-access-key'];
    if (!verifyOptionalAccessKey(authHeader)) {
      res.status(401).json({
        ok: false,
        error: 'Chave de acesso inválida ou ausente para este servidor.',
      });
      return false;
    }
    return true;
  };

  const ensureNeonConfigured = (res: express.Response): boolean => {
    if (!isDatabaseConfigured()) {
      const diag = getDatabaseConfigDiagnostic();
      const detail = diag.hasNonPostgresValue
        ? 'A variável encontrada não começa com postgres:// ou postgresql://.'
        : `Nenhuma variável encontrada neste servidor (${diag.checkedVars.join(', ')}).`;
      res.status(503).json({
        ok: false,
        code: 'DATABASE_NOT_CONFIGURED',
        checkedVars: diag.checkedVars,
        error: `Banco Neon Postgres não configurado neste servidor. ${detail}`,
      });
      return false;
    }
    return true;
  };

  const sendNeonError = (res: express.Response, err: unknown, fallback: string) => {
    const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
    const code = errObj && errObj.code != null ? String(errObj.code) : '';
    const message = sanitizeDatabaseErrorMessage(formatReadableError(err, fallback));
    if (code === 'DATABASE_NOT_CONFIGURED') {
      ensureNeonConfigured(res);
      return;
    }
    return res.status(500).json({
      ok: false,
      ...(code ? { code } : {}),
      status: 500,
      error: message || fallback,
    });
  };

  // Neon Postgres Messages & Sync API (mirrors Vercel Serverless Functions in /api)
  app.get('/api/sync', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      const snapshot = await fetchWorkspaceSnapshot(workspaceId);
      return res.json({ ok: true, ...snapshot });
    } catch (err) {
      return sendNeonError(res, err, 'Erro ao sincronizar dados com o Neon Postgres.');
    }
  });

  app.post('/api/sync', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const results: Record<string, unknown> = { ok: true, workspaceId };

      if (Array.isArray(body.messages) && body.messages.length > 0) {
        const up = await upsertMessages(body.messages, workspaceId);
        results.savedMessages = up.saved.length;
        results.skippedMessages = up.skipped;
      }
      if (Array.isArray(body.deletedMessageIds) && body.deletedMessageIds.length > 0) {
        let deletedCount = 0;
        for (const id of body.deletedMessageIds.slice(0, 100)) {
          if (typeof id === 'string' && (await softDeleteMessage(id, workspaceId))) {
            deletedCount += 1;
          }
        }
        results.deletedMessages = deletedCount;
      }
      if (Array.isArray(body.events) && body.events.length > 0) {
        results.savedEvents = await upsertEvents(body.events, workspaceId);
      }
      if (Array.isArray(body.deletedEventIds) && body.deletedEventIds.length > 0) {
        let deletedEvents = 0;
        for (const id of body.deletedEventIds.slice(0, 100)) {
          if (typeof id === 'string' && (await softDeleteEvent(id, workspaceId))) {
            deletedEvents += 1;
          }
        }
        results.deletedEvents = deletedEvents;
      }
      if (Array.isArray(body.backgroundAssets) && body.backgroundAssets.length > 0) {
        results.savedBackgrounds = await upsertBackgrounds(body.backgroundAssets, workspaceId);
      }
      if (Array.isArray(body.deletedBackgroundIds) && body.deletedBackgroundIds.length > 0) {
        for (const id of body.deletedBackgroundIds.slice(0, 100)) {
          if (typeof id === 'string') {
            await deleteBackground(id, workspaceId);
          }
        }
      }
      if (body.preferences && typeof body.preferences === 'object') {
        const savedPrefs = await upsertPreferences(body.preferences, workspaceId);
        results.savedPreferences = Boolean(savedPrefs);
      }
      results.serverTime = new Date().toISOString();
      return res.json(results);
    } catch (err) {
      return sendNeonError(res, err, 'Erro ao gravar alterações no Neon Postgres.');
    }
  });

  app.get('/api/messages', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      if (req.query.includeAll === '1') {
        const snapshot = await fetchWorkspaceSnapshot(workspaceId);
        return res.json({ ok: true, ...snapshot });
      }
      const { messages, deletedMessageIds } = await listMessages(workspaceId);
      return res.json({
        ok: true,
        workspaceId,
        messages,
        deletedMessageIds,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      return sendNeonError(res, err, 'Erro ao carregar mensagens do Neon Postgres.');
    }
  });

  const handleUpsertMessages = async (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const list = Array.isArray(body.messages)
        ? body.messages
        : body.message && typeof body.message === 'object'
        ? [body.message]
        : body.id
        ? [body]
        : [];
      if (list.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'Informe uma mensagem válida (ou lista "messages") para salvar.',
        });
      }
      const result = await upsertMessages(list, workspaceId);
      return res.json({
        ok: true,
        savedCount: result.saved.length,
        skippedCount: result.skipped,
        messages: result.saved,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      return sendNeonError(res, err, 'Erro ao salvar mensagem no Neon Postgres.');
    }
  };
  app.post('/api/messages', handleUpsertMessages);
  app.put('/api/messages', handleUpsertMessages);

  app.delete('/api/messages', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const targetId = String(req.query.id || body.id || '').trim();
      if (!targetId) {
        return res.status(400).json({ ok: false, error: 'Informe o ID da mensagem para excluir.' });
      }
      const deleted = await softDeleteMessage(targetId, workspaceId);
      if (!deleted) {
        return res.status(400).json({ ok: false, error: 'ID de mensagem inválido.' });
      }
      return res.json({ ok: true, id: targetId, serverTime: new Date().toISOString() });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: formatReadableError(err, 'Erro ao excluir mensagem no Neon Postgres.'),
      });
    }
  });

  app.get('/api/messages/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      const message = await getMessageById(req.params.id, workspaceId);
      if (!message) {
        return res.status(404).json({ ok: false, error: 'Mensagem não encontrada.' });
      }
      return res.json({ ok: true, message });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: formatReadableError(err, 'Erro ao ler mensagem no Neon Postgres.'),
      });
    }
  });

  const handleSaveSingleMessage = async (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const payload = { ...body, id: req.params.id };
      const result = await upsertMessages([payload], workspaceId);
      if (result.saved.length === 0) {
        return res.status(400).json({ ok: false, error: 'Dados da mensagem inválidos.' });
      }
      return res.json({
        ok: true,
        message: result.saved[0],
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: formatReadableError(err, 'Erro ao atualizar mensagem no Neon Postgres.'),
      });
    }
  };
  app.put('/api/messages/:id', handleSaveSingleMessage);
  app.patch('/api/messages/:id', handleSaveSingleMessage);
  app.post('/api/messages/:id', handleSaveSingleMessage);

  app.delete('/api/messages/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!requireOptionalAccessKey(req, res)) return;
    if (!ensureNeonConfigured(res)) return;
    try {
      const workspaceId = getWorkspaceId(req.query.workspaceId);
      const deleted = await softDeleteMessage(req.params.id, workspaceId);
      if (!deleted) {
        return res.status(400).json({ ok: false, error: 'ID de mensagem inválido.' });
      }
      return res.json({ ok: true, id: req.params.id, serverTime: new Date().toISOString() });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: formatReadableError(err, 'Erro ao excluir mensagem no Neon Postgres.'),
      });
    }
  });

  // Vercel Blob Public Storage API (yeshua-pregador-g3ps-blob)
  const uploadBlobMulter = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_VERCEL_BLOB_UPLOAD_BYTES,
      files: 1,
    },
  });

  app.get('/api/blob/status', (_req, res) => {
    res.json({
      ok: true,
      configured: isVercelBlobConfigured(),
      store: VERCEL_BLOB_STORE_NAME,
      access: 'public',
      directUpload: true,
      maxDocumentBytes: 250 * 1024 * 1024,
    });
  });

  app.post('/api/blob/upload-token', async (req, res) => {
    if (!requireOptionalAccessKey(req, res)) return;
    if (!isVercelBlobConfigured()) {
      return res.status(503).json({
        ok: false,
        code: 'BLOB_NOT_CONFIGURED',
        error:
          'Armazenamento Vercel Blob não configurado. Defina a variável BLOB_READ_WRITE_TOKEN nas variáveis de ambiente.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const fileSize = Number(body.fileSize);
    const contentType = typeof body.contentType === 'string' ? body.contentType.trim() : undefined;
    const rawCategory = typeof body.category === 'string' ? body.category.trim() : undefined;
    const prefixId = typeof body.prefixId === 'string' ? body.prefixId.trim() : undefined;
    const validCategories = new Set(['audio', 'backgrounds', 'documents', 'uploads']);
    const category =
      rawCategory && validCategories.has(rawCategory)
        ? (rawCategory as 'audio' | 'backgrounds' | 'documents' | 'uploads')
        : undefined;

    try {
      const issued = await createDirectVercelBlobUploadToken({
        uid: DEFAULT_BLOB_WORKSPACE_UID,
        fileName,
        fileSize,
        contentType,
        category,
        prefixId,
      });
      return res.json({
        ok: true,
        store: VERCEL_BLOB_STORE_NAME,
        access: 'public',
        ...issued,
      });
    } catch (err: unknown) {
      const message = formatReadableError(
        err,
        'Falha ao gerar token de envio direto para o Vercel Blob.'
      );
      const status = /excede o limite|não são permitidos|vazio|válid|Selecione/i.test(message)
        ? 400
        : /BLOB_READ_WRITE_TOKEN|não configurado/i.test(message)
        ? 503
        : 502;
      return res.status(status).json({ ok: false, error: message });
    }
  });

  app.post('/api/upload', (req, res) => {
    const contentTypeHeader = String(req.headers['content-type'] || '');
    const isMultipart =
      req.is('multipart/form-data') || contentTypeHeader.toLowerCase().includes('multipart/form-data');

    const handleUploadWithAuth = async (params: {
      buffer: Buffer;
      fileName: string;
      contentType?: string;
      category?: string;
      prefixId?: string;
    }) => {
      if (!requireOptionalAccessKey(req, res)) return;
      if (!isVercelBlobConfigured()) {
        return res.status(503).json({
          ok: false,
          code: 'BLOB_NOT_CONFIGURED',
          error:
            'Armazenamento Vercel Blob não configurado. Defina a variável BLOB_READ_WRITE_TOKEN nas variáveis de ambiente.',
        });
      }

      const validCategories = new Set(['audio', 'backgrounds', 'documents', 'uploads']);
      const normalizedCategory =
        params.category && validCategories.has(params.category)
          ? (params.category as 'audio' | 'backgrounds' | 'documents' | 'uploads')
          : undefined;

      try {
        const result = await putFileToVercelBlob({
          uid: DEFAULT_BLOB_WORKSPACE_UID,
          buffer: params.buffer,
          fileName: params.fileName,
          contentType: params.contentType,
          category: normalizedCategory,
          prefixId: params.prefixId,
        });
        return res.json({
          ok: true,
          store: VERCEL_BLOB_STORE_NAME,
          access: 'public',
          ...result,
        });
      } catch (err: unknown) {
        const message = formatReadableError(err, 'Falha ao gravar o arquivo no Vercel Blob.');
        const status = /excede o limite|não são permitidos|vazio|válid|Selecione/i.test(message)
          ? 400
          : /BLOB_READ_WRITE_TOKEN|não configurado/i.test(message)
          ? 503
          : 502;
        return res.status(status).json({ ok: false, error: message });
      }
    };

    if (!isMultipart && req.is('application/json') && req.body && typeof req.body === 'object') {
      const b = req.body as Record<string, unknown>;
      const rawBase64 = typeof b.fileBase64 === 'string' ? b.fileBase64.trim() : '';
      const fileName = typeof b.fileName === 'string' ? b.fileName.trim() : 'arquivo.bin';
      const contentType =
        typeof b.contentType === 'string'
          ? b.contentType.trim()
          : typeof b.mimeType === 'string'
          ? b.mimeType.trim()
          : undefined;
      const category = typeof b.category === 'string' ? b.category.trim() : undefined;
      const prefixId = typeof b.prefixId === 'string' ? b.prefixId.trim() : undefined;
      if (!rawBase64) {
        return res.status(400).json({ ok: false, error: 'Nenhum arquivo enviado.' });
      }
      const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
      const buffer = Buffer.from(cleanBase64, 'base64');
      void handleUploadWithAuth({ buffer, fileName, contentType, category, prefixId });
      return;
    }

    uploadBlobMulter.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'O arquivo excede o limite máximo permitido de 250 MB no envio direto pelo servidor.'
            : formatReadableError(uploadErr, 'Falha ao processar o envio do arquivo.');
        return res.status(400).json({ ok: false, error: msg });
      }
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        return res.status(400).json({ ok: false, error: 'Selecione um arquivo válido para enviar.' });
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const decodedName = decodeMultipartFilename(req.file.originalname, body.fileName);
      const category = typeof body.category === 'string' ? body.category.trim() : undefined;
      const prefixId = typeof body.prefixId === 'string' ? body.prefixId.trim() : undefined;
      const contentType =
        typeof body.contentType === 'string' && body.contentType.trim()
          ? body.contentType.trim()
          : req.file.mimetype;
      void handleUploadWithAuth({
        buffer: req.file.buffer,
        fileName: decodedName,
        contentType,
        category,
        prefixId,
      });
    });
  });

  app.get('/api/blob/list', async (req, res) => {
    if (!requireOptionalAccessKey(req, res)) return;
    if (!isVercelBlobConfigured()) {
      return res.status(503).json({
        ok: false,
        code: 'BLOB_NOT_CONFIGURED',
        error:
          'Armazenamento Vercel Blob não configurado. Defina a variável BLOB_READ_WRITE_TOKEN nas variáveis de ambiente.',
      });
    }

    try {
      const files = await listUserVercelBlobs(DEFAULT_BLOB_WORKSPACE_UID);
      return res.json({
        ok: true,
        store: VERCEL_BLOB_STORE_NAME,
        access: 'public',
        files,
      });
    } catch (err: unknown) {
      return res.status(502).json({
        ok: false,
        error: formatReadableError(err, 'Não foi possível listar seus arquivos no Vercel Blob.'),
      });
    }
  });

  app.delete('/api/blob/delete', async (req, res) => {
    if (!requireOptionalAccessKey(req, res)) return;
    if (!isVercelBlobConfigured()) {
      return res.status(503).json({
        ok: false,
        code: 'BLOB_NOT_CONFIGURED',
        error:
          'Armazenamento Vercel Blob não configurado. Defina a variável BLOB_READ_WRITE_TOKEN nas variáveis de ambiente.',
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const target = String(
      body.url || body.pathname || body.path || req.query.url || req.query.pathname || ''
    ).trim();

    if (!target) {
      return res.status(400).json({ ok: false, error: 'Informe a URL ou caminho do arquivo para excluir.' });
    }

    try {
      await deleteUserVercelBlob(target, DEFAULT_BLOB_WORKSPACE_UID);
      return res.json({ ok: true });
    } catch (err: unknown) {
      const message = formatReadableError(err, 'Não foi possível excluir o arquivo do Vercel Blob.');
      const status = /própria conta|inválid|Apenas arquivos/i.test(message) ? 403 : 502;
      return res.status(status).json({ ok: false, error: message });
    }
  });

  // Guarantee /api/* always returns JSON errors rather than falling through to HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Rota de API não encontrada.' });
  });

  app.use(
    '/api',
    (
      err: { status?: number; type?: string; message?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err?.type === 'entity.too.large') {
        return res.status(413).json({
          ok: false,
          error: 'O arquivo enviado excede o tamanho máximo aceito diretamente pelo servidor (use envio direto para arquivos maiores).',
        });
      }
      return res.status(err?.status || 500).json({
        ok: false,
        error: formatReadableError(err, 'Erro interno ao processar requisição na API.'),
      });
    }
  );

  // Vite development middleware (initialized in parallel so port opens immediately)
  if (process.env.NODE_ENV !== 'production') {
    const isHmrDisabled = process.env.DISABLE_HMR === 'true';
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          hmr: isHmrDisabled ? false : { overlay: true },
          ws: {
            server: httpServer,
            path: '/__vite_ws',
          },
          watch: isHmrDisabled ? null : undefined,
        },
        appType: 'spa',
      })
    );

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });

    vitePromise.catch((err) => {
      console.error('[IDE APP] Falha ao inicializar Vite:', err);
      process.exit(1);
    });
  } else {
    // Production static serving
    app.use(
      express.static(path.resolve(__dirname, 'dist'), {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  // Real-time WebSocket server for Tablet -> PC Telão pairing (/ws/projection)
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
  });
  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/ws/projection')) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  const wsAliveMap = new WeakMap<object, boolean>();
  const wsKeepaliveInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (wsAliveMap.get(client) === false) {
        try {
          client.terminate();
        } catch {}
        projectionHub.disconnect(client);
        continue;
      }
      wsAliveMap.set(client, false);
      try {
        client.ping();
      } catch {}
    }
  }, 15_000);
  wsKeepaliveInterval.unref?.();

  wss.on('close', () => {
    clearInterval(wsKeepaliveInterval);
  });

  wss.on('connection', (ws) => {
    wsAliveMap.set(ws, true);
    ws.on('pong', () => {
      wsAliveMap.set(ws, true);
    });
    ws.on('message', (data) => {
      wsAliveMap.set(ws, true);
      projectionHub.handleMessage(ws, data.toString());
    });
    ws.on('close', () => {
      projectionHub.disconnect(ws);
    });
    ws.on('error', () => {
      projectionHub.disconnect(ws);
    });
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`[IDE APP] Servidor rodando na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[IDE APP] Falha ao iniciar servidor:', err);
  process.exit(1);
});
