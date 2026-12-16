import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { ProjectionHub } from './server/projectionHub';
import { createApiApp } from './server/app';

dotenv.config({ path: ['.env.local', '.env.development.local', '.env'] });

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
  const httpServer = http.createServer(app);
  const projectionHub = new ProjectionHub();
  const PORT = resolvePort();
  const HOST = '0.0.0.0';

  app.use(createApiApp({ projectionHub }));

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
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  // Real-time WebSocket server for Tablet -> PC Telão pairing (/ws/projection)
  const wss = new WebSocketServer({ noServer: true });
  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/ws/projection')) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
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
