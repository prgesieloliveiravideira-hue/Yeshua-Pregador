// Packages the Vite SPA and the Express API (server/app.ts) as a Vercel
// Build Output API v3 deployment: static files + one Node.js function at /api.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(root, '.vercel', 'output');
const staticDir = path.join(outputDir, 'static');
const funcDir = path.join(outputDir, 'functions', 'api.func');
const distDir = path.join(root, 'dist');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('dist/index.html not found. Run "vite build" before this script.');
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(funcDir, { recursive: true });
fs.cpSync(distDir, staticDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'server', 'vercelHandler.ts')],
  outfile: path.join(funcDir, 'index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
  // CommonJS dependencies (express, multer, mammoth...) call require() for Node built-ins.
  banner: {
    js: [
      "import { createRequire as __createRequire } from 'node:module';",
      'const require = __createRequire(import.meta.url);',
    ].join('\n'),
  },
});

for (const asset of ['data/bible', 'firebase-applet-config.json']) {
  const from = path.join(root, asset);
  if (fs.existsSync(from)) {
    fs.cpSync(from, path.join(funcDir, asset), { recursive: true });
  }
}

fs.writeFileSync(
  path.join(funcDir, '.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      maxDuration: 300,
    },
    null,
    2
  )
);

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=63072000',
};

fs.writeFileSync(
  path.join(outputDir, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '/(.*)', headers: securityHeaders, continue: true },
        {
          src: '/(sw\\.js|workbox-.*\\.js|manifest\\.webmanifest)',
          headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' },
          continue: true,
        },
        { src: '/api(/.*)?', dest: '/api' },
        { handle: 'filesystem' },
        { src: '/(.*)', dest: '/index.html' },
      ],
    },
    null,
    2
  )
);

console.log('[build-vercel-output] .vercel/output ready (static + /api function).');
