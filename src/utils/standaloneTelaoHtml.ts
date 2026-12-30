import { normalizeProjectionCode } from './projectionSync';

export interface StandaloneTelaoFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export function buildStandaloneTelaoHtml(options: {
  initialCode?: string;
  autoConnectInitialCode?: boolean;
  appOrigin?: string;
  firebaseConfig: StandaloneTelaoFirebaseConfig;
}): string {
  const safeCode = normalizeProjectionCode(options.initialCode || '');
  const autoConnectFlag = Boolean(options.autoConnectInitialCode);
  const safeAppOrigin = String(options.appOrigin || '').trim().replace(/\/+$/, '');

  const safeConfigJson = JSON.stringify({
    apiKey: options.firebaseConfig.apiKey,
    authDomain: options.firebaseConfig.authDomain,
    projectId: options.firebaseConfig.projectId,
    storageBucket: options.firebaseConfig.storageBucket || '',
    messagingSenderId: options.firebaseConfig.messagingSenderId || '',
    appId: options.firebaseConfig.appId,
  }).replace(/</g, '\\u003c');

  const safeDbIdJson = JSON.stringify(
    options.firebaseConfig.firestoreDatabaseId
  ).replace(/</g, '\\u003c');

  const safeInitialCodeJson = JSON.stringify(safeCode).replace(/</g, '\\u003c');
  const safeAppOriginJson = JSON.stringify(safeAppOrigin).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>YESHUA · Receptor de Telão</title>
    <style>
      :root {
        color-scheme: dark;
      }
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }
      html, body {
        width: 100%;
        height: 100%;
        background: #070A10;
        color: #f8fafc;
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        overflow: hidden;
      }
      .hidden { display: none !important; }

      /* Pairing View */
      .pairing-shell {
        min-height: 100vh;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: radial-gradient(circle at top right, rgba(245, 158, 11, 0.12), transparent 42%), #070A10;
      }
      .pairing-card {
        width: 100%;
        max-width: 460px;
        background: #0E131E;
        border: 1px solid #1E293B;
        border-radius: 24px;
        padding: 32px;
        box-shadow: 0 25px 60px rgba(0,0,0,0.65);
        text-align: center;
      }
      .badge {
        display: inline-block;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: #fbbf24;
        margin-bottom: 12px;
      }
      .pairing-card h1 {
        font-size: 24px;
        font-weight: 800;
        margin-bottom: 8px;
      }
      .pairing-card p {
        font-size: 13px;
        color: #94a3b8;
        line-height: 1.5;
        margin-bottom: 22px;
      }
      .code-input {
        width: 100%;
        background: #05080F;
        border: 1px solid #334155;
        border-radius: 16px;
        padding: 16px;
        text-align: center;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 34px;
        font-weight: 800;
        letter-spacing: 0.25em;
        color: #fbbf24;
        outline: none;
        margin-bottom: 16px;
      }
      .code-input:focus {
        border-color: #f59e0b;
      }
      .btn-primary {
        width: 100%;
        border: none;
        border-radius: 14px;
        padding: 14px 20px;
        background: linear-gradient(90deg, #f59e0b, #d97706);
        color: #090d16;
        font-size: 14px;
        font-weight: 800;
        cursor: pointer;
      }
      .btn-primary:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .alert-box {
        margin-bottom: 14px;
        padding: 12px 14px;
        border-radius: 12px;
        border: 1px solid rgba(244, 63, 94, 0.4);
        background: rgba(244, 63, 94, 0.1);
        color: #fda4af;
        font-size: 12.5px;
        line-height: 1.45;
        text-align: left;
      }
      .btn-secondary {
        width: 100%;
        margin-top: 10px;
        border: 1px solid #334155;
        border-radius: 12px;
        padding: 10px 16px;
        background: rgba(15, 23, 42, 0.8);
        color: #fcd34d;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
      }
      .btn-secondary:hover {
        background: #1e293b;
        border-color: rgba(245, 158, 11, 0.5);
      }
      .hint-footer {
        margin-top: 18px;
        padding-top: 14px;
        border-top: 1px solid rgba(30, 41, 59, 0.8);
        font-size: 11.5px;
        color: #94a3b8;
      }

      /* Live Stage View */
      .stage-backdrop {
        width: 100vw;
        height: 100vh;
        background: #020306;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .stage-root {
        position: relative;
        width: 100%;
        height: 100%;
        max-width: 100vw;
        max-height: 100vh;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: clamp(24px, 4.2vh, 58px) clamp(24px, 4.8vw, 68px);
        transition: none;
        overflow: hidden;
      }
      .stage-root.ratio-4-3 { aspect-ratio: 4 / 3; width: auto; height: 100vh; max-width: 100vw; }
      .stage-root.ratio-1-1 { aspect-ratio: 1 / 1; width: auto; height: 100vh; max-width: 100vw; }
      .stage-root.ratio-21-9 { aspect-ratio: 21 / 9; width: 100vw; height: auto; max-height: 100vh; }
      .stage-root.ratio-16-10 { aspect-ratio: 16 / 10; width: 100vw; height: auto; max-height: 100vh; }
      .stage-root.ratio-9-16 { aspect-ratio: 9 / 16; width: auto; height: 100vh; max-width: 100vw; }
      .theme-noir {
        background: radial-gradient(circle at 90% 8%, rgba(245,158,11,0.14), transparent 45%),
                    radial-gradient(circle at 10% 95%, rgba(245,158,11,0.06), transparent 45%),
                    linear-gradient(135deg, #0B1019, #06090F 55%, #020306);
        color: #f1f5f9;
      }
      .theme-gold {
        background: radial-gradient(circle at 90% 8%, rgba(245,158,11,0.18), transparent 45%),
                    linear-gradient(135deg, #23190B, #120D06 55%, #070503);
        color: #fffbeb;
      }
      .theme-minimal {
        background: radial-gradient(circle at 90% 8%, rgba(56,189,248,0.14), transparent 45%),
                    linear-gradient(135deg, #0F172A, #09101E 55%, #04070E);
        color: #f8fafc;
      }
      .theme-warm {
        background: radial-gradient(circle at 90% 8%, rgba(251,146,60,0.16), transparent 45%),
                    linear-gradient(135deg, #241814, #140D0B 55%, #080504);
        color: #fff7ed;
      }
      .theme-light-airy {
        background: radial-gradient(circle at 85% 12%, rgba(245,183,0,0.16), transparent 46%),
                    linear-gradient(135deg, #FFFDF9, #FAF5EA 55%, #F2EBDA);
        color: #1c1917;
      }
      .theme-light-airy .slide-header, .theme-light-airy .slide-footer { border-color: rgba(28,25,23,0.12); color: #57534e; }
      .theme-light-airy .accent-text, .theme-light-airy .eyebrow, .theme-light-airy .point-num, .theme-light-airy .scripture-ref { color: #8c5b00; }
      .theme-light-airy .headline { color: #1c1917; }
      .theme-light-airy .subtitle { color: #44403c; }
      .theme-light-airy .point-card { background: rgba(255,255,255,0.82); border-color: #d8d0c0; border-top-color: #d99b00; }
      .theme-light-airy .point-text { color: #1c1917; }
      .theme-light-airy .scripture-box { background: rgba(255,255,255,0.85); border-color: rgba(217,155,0,0.35); }
      .theme-light-airy .scripture-quote { color: #1c1917; }
      .theme-bible-videira {
        background: #ffffff !important;
        color: #0b2545 !important;
      }
      .theme-bible-videira .slide-header, .theme-bible-videira .slide-footer {
        border-color: rgba(11,37,69,0.2) !important;
        color: #0b2545 !important;
        font-weight: 700;
      }
      .theme-bible-videira .eyebrow, .theme-bible-videira .accent-text, .theme-bible-videira .scripture-ref {
        color: #0b2545 !important;
        font-weight: 800;
      }
      .theme-bible-videira .scripture-quote {
        color: #0b2545 !important;
        font-weight: 600;
      }
      .theme-bible-videira sup {
        color: #103d87 !important;
        font-weight: 900;
      }
      .theme-bible-videira .stage-bg-scrim {
        display: none !important;
      }
      .theme-bible-custom-light {
        background: #0b1d3a !important;
        color: #ffffff !important;
      }
      .theme-bible-custom-light .slide-header, .theme-bible-custom-light .slide-footer {
        border-color: rgba(255,255,255,0.2) !important;
        color: rgba(255,255,255,0.85) !important;
        font-weight: 700;
      }
      .theme-bible-custom-light .eyebrow, .theme-bible-custom-light .accent-text, .theme-bible-custom-light .scripture-ref {
        color: #ffffff !important;
        font-weight: 800;
      }
      .theme-bible-custom-light .scripture-quote {
        color: #ffffff !important;
        font-weight: 600;
      }
      .theme-bible-custom-light sup {
        color: #fcd34d !important;
        font-weight: 900;
      }
      .theme-bible-custom-light .stage-bg-scrim {
        background: linear-gradient(to top, rgba(0,0,0,0.68), rgba(0,0,0,0.48), rgba(0,0,0,0.58)) !important;
      }
      .theme-bible-custom-dark {
        background: #f6f1e3 !important;
        color: #1c1917 !important;
      }
      .theme-bible-custom-dark .slide-header, .theme-bible-custom-dark .slide-footer {
        border-color: rgba(28,25,23,0.16) !important;
        color: rgba(28,25,23,0.8) !important;
        font-weight: 700;
      }
      .theme-bible-custom-dark .eyebrow, .theme-bible-custom-dark .accent-text, .theme-bible-custom-dark .scripture-ref {
        color: #1c1917 !important;
        font-weight: 800;
      }
      .theme-bible-custom-dark .scripture-quote {
        color: #1c1917 !important;
        font-weight: 600;
      }
      .theme-bible-custom-dark sup {
        color: #8c5b00 !important;
        font-weight: 900;
      }
      .theme-bible-custom-dark .stage-bg-scrim {
        background: linear-gradient(135deg, rgba(255,253,249,0.80), rgba(250,245,234,0.70), rgba(245,238,219,0.66)) !important;
      }
      .theme-blackout {
        background: #000000 !important;
        color: #000000 !important;
      }
      .stage-bg-img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: center;
        pointer-events: none;
        z-index: 0;
      }
      .stage-bg-scrim {
        position: absolute;
        inset: 0;
        pointer-events: none;
        z-index: 1;
        background: linear-gradient(180deg, rgba(5,8,15,0.62) 0%, rgba(7,11,20,0.56) 50%, rgba(5,8,15,0.82) 100%);
      }
      .theme-light-airy .stage-bg-scrim {
        background: linear-gradient(135deg, rgba(255,253,249,0.84) 0%, rgba(250,245,234,0.74) 50%, rgba(242,235,218,0.70) 100%);
      }
      .top-accent {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 4px;
        background: linear-gradient(90deg, transparent, rgba(251, 191, 36, 0.8), transparent);
        z-index: 2;
      }
      .slide-header, .slide-footer {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        font-size: 13px;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        border-bottom: 1px solid rgba(255,255,255,0.1);
        padding-bottom: 14px;
      }
      .slide-footer {
        border-bottom: none;
        border-top: 1px solid rgba(255,255,255,0.1);
        padding-bottom: 0;
        padding-top: 14px;
        text-transform: none;
        letter-spacing: 0.02em;
        opacity: 0.8;
      }
      .accent-text { color: #fbbf24; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .slide-body {
        position: relative;
        z-index: 2;
        margin: auto 0;
        width: 100%;
        max-width: 1120px;
        align-self: center;
      }
      .layout-center { text-align: center; }
      .eyebrow {
        display: inline-block;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.22em;
        text-transform: uppercase;
        color: #fbbf24;
        margin-bottom: 14px;
      }
      .headline {
        font-size: calc(clamp(30px, 4.4vw, 60px) * var(--fs, 1));
        font-weight: 800;
        line-height: 1.08;
        letter-spacing: -0.02em;
        color: #ffffff;
        margin-bottom: 18px;
      }
      .headline-compact {
        font-size: calc(clamp(22px, 2.8vw, 40px) * var(--fs, 1));
      }
      .subtitle {
        font-size: calc(clamp(16px, 1.9vw, 24px) * var(--fs, 1));
        color: rgba(254, 243, 199, 0.88);
        line-height: 1.35;
        margin-bottom: 24px;
      }
      .points-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
        margin-bottom: 24px;
      }
      .point-card {
        border: 1px solid rgba(255,255,255,0.12);
        border-top: 2px solid rgba(251,191,36,0.65);
        background: rgba(255,255,255,0.04);
        border-radius: 14px;
        padding: 18px 20px;
        text-align: left;
      }
      .point-num {
        display: block;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
        font-weight: 700;
        color: #fbbf24;
        margin-bottom: 8px;
      }
      .point-text {
        font-size: calc(clamp(15px, 1.45vw, 19px) * var(--fs, 1));
        font-weight: 600;
        line-height: 1.35;
        color: #f1f5f9;
      }
      .scripture-box {
        border: 1px solid rgba(251,191,36,0.28);
        background: rgba(0,0,0,0.34);
        border-radius: 18px;
        padding: 28px 34px;
        text-align: center;
        margin-bottom: 20px;
      }
      .scripture-quote {
        font-family: Georgia, Cambria, 'Times New Roman', serif;
        font-style: italic;
        font-size: calc(clamp(21px, 2.6vw, 36px) * var(--fs, 1));
        line-height: 1.45;
        color: #fffbeb;
      }
      .scripture-quote-compact {
        font-size: calc(clamp(17px, 1.8vw, 25px) * var(--fs, 1));
      }
      .scripture-line {
        display: block;
        margin-bottom: 8px;
      }
      .scripture-line:last-child {
        margin-bottom: 0;
      }
      .verse-sup {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-style: normal;
        font-weight: 800;
        font-size: 0.58em;
        vertical-align: super;
        margin-right: 4px;
        color: #fbbf24;
      }
      .scripture-ref {
        display: block;
        margin-top: 16px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: calc(clamp(13px, 1.3vw, 19px) * var(--fs, 1));
        font-weight: 700;
        color: #fbbf24;
      }
      .floating-bar {
        position: fixed;
        top: 12px;
        right: 14px;
        left: auto;
        transform: none;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.12);
        background: rgba(2,6,23,0.42);
        backdrop-filter: blur(8px);
        opacity: 0.3;
        transition: opacity 0.25s ease, background 0.25s ease;
        z-index: 40;
        white-space: nowrap;
      }
      .floating-bar:hover,
      .floating-bar:focus-within {
        opacity: 1;
        background: rgba(2,6,23,0.88);
      }
      :fullscreen .floating-bar {
        opacity: 0;
      }
      :fullscreen .floating-bar:hover,
      :fullscreen .floating-bar:focus-within {
        opacity: 1;
        background: rgba(2,6,23,0.88);
      }
      .bar-btn {
        border: 1px solid rgba(255,255,255,0.12);
        background: rgba(255,255,255,0.08);
        color: #e2e8f0;
        font-size: 11px;
        font-weight: 600;
        padding: 4px 8px;
        border-radius: 6px;
        cursor: pointer;
        transition: background 0.2s ease, color 0.2s ease;
      }
      .bar-btn:hover {
        background: rgba(255,255,255,0.18);
        color: #ffffff;
      }
    </style>
  </head>
  <body>
    <section id="pairing-view" class="pairing-shell">
      <div class="pairing-card">
        <span class="badge">YESHUA · Receptor Universal do Telão</span>
        <h1>Parear Telão com Celular ou Tablet</h1>
        <p>Funciona em qualquer computador ou e-mail, sem precisar de login. Digite o código de 6 dígitos exibido no Celular ou Tablet do pregador.</p>
        <form id="pairing-form">
          <input id="code-input" class="code-input" type="text" inputmode="numeric" maxlength="6" placeholder="000000" autofocus />
          <div id="waiting-box" class="alert-box hidden" style="border-color:rgba(245,158,11,0.45);background:rgba(245,158,11,0.12);color:#fde68a;"></div>
          <div id="error-box" class="alert-box hidden"></div>
          <button id="connect-btn" class="btn-primary" type="submit">Parear e Projetar Slides</button>
          <button id="quick-code-btn" class="btn-secondary hidden" type="button"></button>
        </form>
        <div class="hint-footer">
          Assim que parear, os slides e versículos avançados no celular ou tablet do púlpito aparecerão aqui ao vivo.
        </div>
      </div>
    </section>

    <div id="stage-backdrop" class="stage-backdrop hidden">
      <main id="stage-view" class="stage-root theme-noir">
        <img id="slide-bg-img" class="stage-bg-img hidden" alt="" />
        <div id="slide-bg-scrim" class="stage-bg-scrim hidden"></div>
        <div id="top-accent" class="top-accent"></div>
        <header id="slide-header" class="slide-header">
          <span id="hdr-title">YESHUA</span>
          <span id="hdr-counter" class="accent-text">Slide 1 / 1</span>
        </header>
        <div id="slide-body" class="slide-body"></div>
        <footer id="slide-footer" class="slide-footer">
          <span id="ftr-left">YESHUA · Projeção PowerPoint</span>
          <span id="ftr-right"></span>
        </footer>

        <div class="floating-bar">
          <span id="bar-room" class="accent-text" style="font-size:12px;padding-right:8px;border-right:1px solid #334155;">Sala ------</span>
          <button id="unlock-audio-btn" class="bar-btn hidden" type="button" style="border-color:rgba(251,191,36,0.5);color:#fde68a;">Liberar Áudio</button>
          <button id="fullscreen-btn" class="bar-btn" type="button">Tela Cheia</button>
          <button id="change-code-btn" class="bar-btn" type="button">Parear Celular / Tablet</button>
        </div>
        <audio id="telao-audio" preload="auto" style="display:none;"></audio>
      </main>
    </div>

    <script type="module">
      import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
      import { getFirestore, doc, onSnapshot } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

      const firebaseConfig = ${safeConfigJson};
      const databaseId = ${safeDbIdJson};
      const initialCode = ${safeInitialCodeJson};
      const autoConnectInitialCode = ${autoConnectFlag};
      const appOrigin = ${safeAppOriginJson};

      const app = initializeApp(firebaseConfig);
      const db = getFirestore(app, databaseId);

      const pairingView = document.getElementById('pairing-view');
      const stageBackdrop = document.getElementById('stage-backdrop');
      const stageView = document.getElementById('stage-view');
      const codeInput = document.getElementById('code-input');
      const waitingBox = document.getElementById('waiting-box');
      const errorBox = document.getElementById('error-box');
      const connectBtn = document.getElementById('connect-btn');
      const quickCodeBtn = document.getElementById('quick-code-btn');
      const hdrTitle = document.getElementById('hdr-title');
      const hdrCounter = document.getElementById('hdr-counter');
      const slideBody = document.getElementById('slide-body');
      const slideHeader = document.getElementById('slide-header');
      const slideFooter = document.getElementById('slide-footer');
      const topAccent = document.getElementById('top-accent');
      const ftrLeft = document.getElementById('ftr-left');
      const ftrRight = document.getElementById('ftr-right');
      const barRoom = document.getElementById('bar-room');
      const slideBgImg = document.getElementById('slide-bg-img');
      const slideBgScrim = document.getElementById('slide-bg-scrim');
      const telaoAudio = document.getElementById('telao-audio');
      const unlockAudioBtn = document.getElementById('unlock-audio-btn');

      let unsub = null;
      let wsConn = null;
      let wsReconnectTimer = null;
      let bcChannel = null;
      let activeRoomCode = '';
      let lastAppliedState = null;
      let lastAppliedTransport = '';
      let lastFastTransportAt = 0;
      let loadedAudioUrl = '';
      let lastBgSrc = '';
      let activeFallbackBgSrc = '';
      const preloadedBgCache = new Map();
      const isHttpOrigin = window.location.protocol === 'http:' || window.location.protocol === 'https:';
      const DEFAULT_BIBLE_BG_PATH = '/assets/aistudio/Gemini_Generated_Image_7l3dsm7l3dsm7l3d_2058cbf8.jpeg';
      const PRESET_BG_PATHS = {
        cinematic: '/api/projection/preset-bg/cinematic',
        airy: '/api/projection/preset-bg/airy',
        dramatic: '/api/projection/preset-bg/dramatic',
        documentary: '/api/projection/preset-bg/documentary',
        minimal: '/api/projection/preset-bg/minimal',
        horizon: '/api/projection/preset-bg/horizon',
      };

      function resolveAssetUrl(rawUrl) {
        const trimmed = String(rawUrl || '').trim();
        if (!trimmed || trimmed === 'none' || trimmed === 'solid') return '';
        if (/^(data:|blob:|https?:\\/\\/)/i.test(trimmed)) return trimmed;
        if (trimmed.startsWith('/')) {
          if (isHttpOrigin) return trimmed;
          return appOrigin ? (appOrigin + trimmed) : trimmed;
        }
        return trimmed;
      }

      function resolvePresetBgUrl(preset, visualStyle) {
        if (preset && PRESET_BG_PATHS[preset]) {
          return resolveAssetUrl(PRESET_BG_PATHS[preset]);
        }
        if (visualStyle === 'airy') return resolveAssetUrl(PRESET_BG_PATHS.airy);
        if (visualStyle === 'dramatic') return resolveAssetUrl(PRESET_BG_PATHS.dramatic);
        if (visualStyle === 'documentary') return resolveAssetUrl(PRESET_BG_PATHS.documentary);
        if (visualStyle === 'minimal_editorial') return resolveAssetUrl(PRESET_BG_PATHS.minimal);
        if (visualStyle === 'cinematic') return resolveAssetUrl(PRESET_BG_PATHS.cinematic);
        return '';
      }

      function retainDecodedBg(url) {
        const resolved = resolveAssetUrl(url);
        if (!resolved) return;
        const existing = preloadedBgCache.get(resolved);
        if (existing) {
          preloadedBgCache.delete(resolved);
          preloadedBgCache.set(resolved, existing);
          return;
        }
        const preImg = new Image();
        preImg.referrerPolicy = 'no-referrer';
        preImg.decoding = 'async';
        preImg.src = resolved;
        if (typeof preImg.decode === 'function') {
          preImg.decode().catch(() => {});
        }
        preloadedBgCache.set(resolved, preImg);
        if (preloadedBgCache.size > 60) {
          const oldest = preloadedBgCache.keys().next().value;
          if (oldest) preloadedBgCache.delete(oldest);
        }
      }

      function preloadAdjacentSlideImages(topics, activeIdx) {
        if (!Array.isArray(topics)) return;
        const candidates = [activeIdx + 1, activeIdx + 2, activeIdx + 3, activeIdx - 1];
        for (const cIdx of candidates) {
          if (cIdx < 0 || cIdx >= topics.length || cIdx === activeIdx) continue;
          const t = topics[cIdx];
          const emb = (t && t.slide) || {};
          const rawCustom = String(emb.customBackgroundUrl || (t && t.customBackgroundUrl) || '').trim();
          const isOrig = Boolean(emb.preserveOriginalVisual || emb.visualStyle === 'original');
          if (rawCustom && rawCustom !== 'none' && rawCustom !== 'solid') {
            retainDecodedBg(rawCustom);
          } else if (!isOrig && rawCustom !== 'none' && rawCustom !== 'solid') {
            const presetUrl = resolvePresetBgUrl(emb.backgroundPreset, emb.visualStyle);
            if (presetUrl) retainDecodedBg(presetUrl);
          }
        }
        if (isHttpOrigin || appOrigin) {
          retainDecodedBg(resolveAssetUrl(DEFAULT_BIBLE_BG_PATH));
        }
      }

      function normalizeCode(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed) return '';
        if (/^fixo$/i.test(trimmed)) return 'FIXO';
        if (/^fixo_/i.test(trimmed)) {
          const suf = trimmed.slice(5).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
          return suf.length >= 4 ? 'FIXO_' + suf : '';
        }
        return trimmed.toUpperCase().replace(/^IDE-?/i, '').replace(/[^0-9]/g, '').slice(0, 6);
      }

      function isFixedCode(code) {
        return code === 'FIXO' || /^FIXO_[a-zA-Z0-9_-]{4,64}$/.test(code);
      }

      function esc(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function stripQuotes(text) {
        return String(text || '').trim().replace(/^["“”']+/, '').replace(/["“”']+$/, '').trim();
      }

      function showWaiting(msg) {
        if (waitingBox) {
          waitingBox.textContent = msg;
          waitingBox.classList.remove('hidden');
        }
      }

      function hideWaiting() {
        if (waitingBox) {
          waitingBox.textContent = '';
          waitingBox.classList.add('hidden');
        }
      }

      function showError(msg) {
        hideWaiting();
        errorBox.textContent = msg;
        errorBox.classList.remove('hidden');
      }

      function hideError() {
        errorBox.textContent = '';
        errorBox.classList.add('hidden');
      }

      function formatScriptureHtml(raw, compact) {
        const cleaned = stripQuotes(raw);
        const lines = cleaned.split(/\\n+/).map((l) => l.trim()).filter(Boolean);
        const cls = 'scripture-quote' + (compact ? ' scripture-quote-compact' : '');
        if (lines.length <= 1) {
          const singleMatch = cleaned.match(/^(\\d{1,3})\\s+(.+)$/);
          if (singleMatch) {
            return '<p class="' + cls + '"><sup class="verse-sup">' + esc(singleMatch[1]) + '</sup>' + esc(singleMatch[2]) + '</p>';
          }
          return '<p class="' + cls + '">“' + esc(cleaned) + '”</p>';
        }
        return '<div class="' + cls + '">' + lines.map((line) => {
          const m = line.match(/^(\\d{1,3})\\s+(.+)$/);
          if (m) {
            return '<span class="scripture-line"><sup class="verse-sup">' + esc(m[1]) + '</sup>' + esc(m[2]) + '</span>';
          }
          return '<span class="scripture-line">' + esc(line) + '</span>';
        }).join('') + '</div>';
      }

      slideBgImg.onerror = () => {
        if (activeFallbackBgSrc && lastBgSrc !== activeFallbackBgSrc) {
          const fallback = activeFallbackBgSrc;
          activeFallbackBgSrc = '';
          lastBgSrc = fallback;
          slideBgImg.src = fallback;
          slideBgImg.classList.remove('hidden');
          return;
        }
        slideBgImg.classList.add('hidden');
        slideBgScrim.classList.add('hidden');
      };

      function syncTelaoAudio(audioState) {
        if (!telaoAudio) return;
        if (!audioState || !audioState.url) {
          telaoAudio.pause();
          if (loadedAudioUrl) {
            loadedAudioUrl = '';
            telaoAudio.removeAttribute('src');
            telaoAudio.load();
          }
          if (unlockAudioBtn) unlockAudioBtn.classList.add('hidden');
          return;
        }

        const nextUrl = String(audioState.url || '').trim();
        if (!nextUrl) return;
        if (loadedAudioUrl !== nextUrl) {
          loadedAudioUrl = nextUrl;
          telaoAudio.src = nextUrl;
          telaoAudio.load();
        }

        const rawVol = Number(audioState.volume);
        telaoAudio.volume = Math.min(1, Math.max(0, Number.isFinite(rawVol) ? rawVol : 0.7));
        telaoAudio.loop = Boolean(audioState.loop);

        if (audioState.isPlaying) {
          if (telaoAudio.ended && !telaoAudio.loop) {
            telaoAudio.currentTime = 0;
          }
          const p = telaoAudio.play();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              if (unlockAudioBtn) unlockAudioBtn.classList.add('hidden');
            }).catch(() => {
              if (unlockAudioBtn) unlockAudioBtn.classList.remove('hidden');
            });
          } else if (unlockAudioBtn) {
            unlockAudioBtn.classList.add('hidden');
          }
        } else {
          telaoAudio.pause();
          if (unlockAudioBtn) unlockAudioBtn.classList.add('hidden');
        }
      }

      function extractUpdatedAtMs(val) {
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        if (val && typeof val === 'object') {
          if (typeof val.toMillis === 'function') return val.toMillis();
          if (typeof val.seconds === 'number') return val.seconds * 1000;
        }
        return Date.now();
      }

      function shouldAcceptStandaloneState(data, transport) {
        if (!data) return false;
        if (transport === 'bc' || transport === 'ws') {
          lastFastTransportAt = Date.now();
        }
        if (!lastAppliedState) return true;
        if (data.sermonId === 'waiting-fixed' && lastAppliedState.sermonId !== 'waiting-fixed') {
          return false;
        }
        if (lastAppliedState.sermonId === 'waiting-fixed' && data.sermonId !== 'waiting-fixed') {
          return true;
        }
        const incSeq = typeof data.syncSeq === 'number' && Number.isFinite(data.syncSeq) ? data.syncSeq : undefined;
        const curSeq = typeof lastAppliedState.syncSeq === 'number' && Number.isFinite(lastAppliedState.syncSeq) ? lastAppliedState.syncSeq : undefined;
        const sameDevice = !lastAppliedState.activeDeviceId || !data.activeDeviceId || lastAppliedState.activeDeviceId === data.activeDeviceId;
        const incTs = extractUpdatedAtMs(data.updatedAt);
        const curTs = extractUpdatedAtMs(lastAppliedState.updatedAt);
        const isSessionRestart = incSeq !== undefined && curSeq !== undefined && incSeq <= 2 && curSeq > 2 && incTs > curTs + 2500;
        if (incSeq !== undefined && curSeq !== undefined && lastAppliedState.sermonId === data.sermonId && sameDevice && !isSessionRestart) {
          if (incSeq < curSeq) return false;
          if (incSeq > curSeq) return true;
        } else if (transport === 'firestore') {
          const sinceFast = Date.now() - lastFastTransportAt;
          if (sinceFast >= 0 && sinceFast < 1800 && lastAppliedState.sermonId === data.sermonId) {
            if (incTs <= curTs + 2500) return false;
          }
        }
        return true;
      }

      function renderRoom(data, transport = 'firestore') {
        if (!shouldAcceptStandaloneState(data, transport)) return;
        lastAppliedState = data;
        lastAppliedTransport = transport;
        pairingView.classList.add('hidden');
        stageBackdrop.classList.remove('hidden');
        syncTelaoAudio(data && data.audioState ? data.audioState : null);

        const isBlackout = Boolean(data.isBlackout);
        const topics = Array.isArray(data.topics) ? data.topics : [];
        const idx = Math.min(Math.max(0, Number(data.currentTopicIndex) || 0), Math.max(0, topics.length - 1));
        const topic = topics[idx];
        const embedded = (topic && topic.slide) || {};

        const fallbackTheme = ['noir', 'gold', 'minimal', 'warm'].includes(data.slideTheme) ? data.slideTheme : 'noir';
        const slideThemeVal = ['noir', 'gold', 'minimal', 'warm'].includes(embedded.theme) ? embedded.theme : fallbackTheme;
        const visualStyleVal = embedded.visualStyle || '';
        const customVerse = data.customVerseSlide;
        const hasCustomVerse = Boolean(customVerse && customVerse.reference && customVerse.text);
        const isOriginalSlide = Boolean(!isBlackout && !hasCustomVerse && (embedded.preserveOriginalVisual || visualStyleVal === 'original'));
        const isLightStyle = !isOriginalSlide && (visualStyleVal === 'airy' || visualStyleVal === 'minimal_editorial');
        const aspect = String(data.presentationAspect || '16:9');
        const ratioClass = aspect === '4:3' ? 'ratio-4-3'
          : aspect === '1:1' ? 'ratio-1-1'
          : aspect === '21:9' ? 'ratio-21-9'
          : aspect === '16:10' ? 'ratio-16-10'
          : aspect === '9:16' ? 'ratio-9-16'
          : '';

        const rawScale = (customVerse && typeof customVerse.fontScale === 'number')
          ? customVerse.fontScale
          : (typeof embedded.fontScale === 'number'
            ? embedded.fontScale
            : (topic && typeof topic.fontScale === 'number' ? topic.fontScale : 1));
        const fontScale = Math.min(1.5, Math.max(0.75, Number.isFinite(rawScale) ? rawScale : 1));
        stageView.style.setProperty('--fs', String(fontScale));

        const cvBgImage = (hasCustomVerse && typeof customVerse.backgroundImageUrl === 'string') ? customVerse.backgroundImageUrl.trim() : '';
        const cvBgColor = (hasCustomVerse && !cvBgImage && typeof customVerse.backgroundColor === 'string') ? customVerse.backgroundColor.trim() : '';
        const hasCvCustomBanner = Boolean(cvBgImage || cvBgColor);
        const cvLightInk = hasCvCustomBanner && customVerse.textMode !== 'dark';

        stageView.style.background = cvBgColor ? cvBgColor : '';
        stageView.className = 'stage-root ' + ratioClass + ' ' + (
          isBlackout
            ? 'theme-blackout'
            : hasCustomVerse
            ? hasCvCustomBanner
              ? (cvLightInk ? 'theme-bible-custom-light' : 'theme-bible-custom-dark')
              : 'theme-bible-videira'
            : isOriginalSlide
            ? 'theme-noir'
            : isLightStyle
            ? 'theme-light-airy'
            : 'theme-' + slideThemeVal
        );
        slideHeader.classList.toggle('hidden', isBlackout || isOriginalSlide);
        slideFooter.classList.toggle('hidden', isBlackout || isOriginalSlide);
        topAccent.classList.toggle('hidden', isBlackout || isOriginalSlide || (hasCustomVerse && !cvBgColor));
        slideBody.classList.toggle('hidden', isBlackout);
        barRoom.textContent = isFixedCode(data.code || '') ? 'Telão Fixo da Igreja' : ('Sala ' + (data.code || ''));

        const liveBg = (typeof data.liveSlideBg === 'string' && data.liveSlideBg.trim()) ? data.liveSlideBg.trim() : '';
        const liveBgIdx = (typeof data.liveSlideBgIndex === 'number' && Number.isFinite(data.liveSlideBgIndex)) ? Math.floor(data.liveSlideBgIndex) : -1;
        const waitingBg = (data.sermonId === 'waiting-fixed' && typeof data.waitingBackgroundUrl === 'string') ? data.waitingBackgroundUrl.trim() : '';
        const explicitTopicBg = String((topic && topic.customBackgroundUrl) || embedded.customBackgroundUrl || waitingBg || '').trim();
        const hasExplicitNoPhoto = explicitTopicBg === 'none' || explicitTopicBg === 'solid';
        const presetBgUrl = (!isOriginalSlide && !hasExplicitNoPhoto)
          ? resolvePresetBgUrl(embedded.backgroundPreset, visualStyleVal)
          : '';
        const customBg = (liveBg && liveBgIdx === idx)
          ? resolveAssetUrl(liveBg)
          : (!hasExplicitNoPhoto ? resolveAssetUrl(explicitTopicBg) : '');
        const nextBgSrc = isBlackout
          ? ''
          : hasCustomVerse
          ? (cvBgImage ? resolveAssetUrl(cvBgImage) : cvBgColor ? '' : resolveAssetUrl(DEFAULT_BIBLE_BG_PATH))
          : (customBg || presetBgUrl);
        activeFallbackBgSrc = (!isBlackout && !hasCustomVerse && !isOriginalSlide && customBg && presetBgUrl && customBg !== presetBgUrl)
          ? presetBgUrl
          : '';
        const hasImageBg = Boolean(nextBgSrc);
        if (hasImageBg) {
          if (lastBgSrc !== nextBgSrc) {
            lastBgSrc = nextBgSrc;
            slideBgImg.referrerPolicy = 'no-referrer';
            slideBgImg.decoding = 'sync';
            slideBgImg.src = nextBgSrc;
          }
          slideBgImg.style.objectFit = isOriginalSlide ? 'contain' : 'cover';
          slideBgImg.style.background = isOriginalSlide ? '#000' : (hasCustomVerse && !hasCvCustomBanner) ? '#fff' : '';
          slideBgImg.classList.remove('hidden');
          slideBgScrim.classList.toggle('hidden', isOriginalSlide || (hasCustomVerse && !cvBgImage));
        } else {
          if (lastBgSrc) {
            lastBgSrc = '';
            slideBgImg.removeAttribute('src');
          }
          activeFallbackBgSrc = '';
          slideBgImg.classList.add('hidden');
          slideBgScrim.classList.add('hidden');
        }
        preloadAdjacentSlideImages(topics, idx);

        if (isBlackout) return;

        if (hasCustomVerse) {
          hdrTitle.textContent = data.sermonTitle || 'YESHUA';
          hdrCounter.textContent = 'Palavra no Telão · ' + (customVerse.version || 'NVI');
          ftrLeft.textContent = 'YESHUA · Bíblia Sagrada no Telão';
          ftrRight.textContent = data.mainPassage || customVerse.reference;
          const refColor = cvLightInk ? '#ffffff' : hasCvCustomBanner ? '#1c1917' : '#0b2545';
          slideBody.innerHTML =
            '<div class="scripture-box" style="background:transparent;border:none;box-shadow:none;">' +
              formatScriptureHtml(customVerse.text, false) +
              '<span class="scripture-ref" style="display:block;margin-top:20px;font-size:calc(clamp(18px,2.4vw,32px)*var(--fs));color:' + refColor + ';font-weight:800;">— ' + esc(customVerse.reference) + ' (' + esc(customVerse.version || 'NVI') + ')</span>' +
            '</div>';
          return;
        }

        if (!topic) {
          slideBody.innerHTML = '<div class="layout-center"><p class="subtitle">Aguardando slide do pregador...</p></div>';
          return;
        }

        const keyPoints = (embedded.keyPoints || topic.slideKeyPoints || []).map((p) => String(p || '').trim()).filter(Boolean).slice(0, isOriginalSlide ? 6 : 3);
        const headline = isOriginalSlide
          ? String(embedded.headline ?? topic.slideHeadline ?? '').trim()
          : (embedded.headline || topic.slideHeadline || topic.title || '');
        const subtitle = embedded.subtitle || topic.slideSubtitle || '';
        const ref = embedded.scriptureReference || topic.scriptureReference || '';
        const quote = embedded.scriptureText || topic.scriptureText || topic.slideVerse || ref;

        if (isOriginalSlide) {
          if (hasImageBg && !headline && keyPoints.length === 0) {
            slideBody.classList.add('hidden');
            slideBody.innerHTML = '';
            return;
          }
          slideBody.classList.remove('hidden');
          const origPointsHtml = keyPoints.length
            ? '<ul style="list-style:disc;padding-left:24px;margin:18px 0 0;text-align:left;color:#f1f5f9;font-size:calc(clamp(16px,2vw,26px) * var(--fs));line-height:1.5;">' +
                keyPoints.map((pt) => '<li style="margin-bottom:8px;">' + esc(pt) + '</li>').join('') +
              '</ul>'
            : '';
          const origRefHtml = ref
            ? '<div style="margin-top:20px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.12);color:#cbd5e1;font-size:calc(16px * var(--fs));font-style:italic;">— ' + esc(ref) + '</div>'
            : '';
          slideBody.innerHTML =
            '<div style="max-width:1000px;margin:auto;width:100%;text-align:' + (keyPoints.length ? 'left' : 'center') + ';">' +
              (headline ? '<h2 class="headline" style="color:#fff;">' + esc(headline) + '</h2>' : '') +
              (subtitle ? '<p class="subtitle" style="color:#e2e8f0;">' + esc(subtitle) + '</p>' : '') +
              origPointsHtml +
              origRefHtml +
            '</div>';
          return;
        }

        const layout = ['hero', 'scripture', 'points', 'appeal'].includes(embedded.layout || topic.slideLayout)
          ? (embedded.layout || topic.slideLayout)
          : (keyPoints.length > 0 ? 'points' : 'scripture');
        const eyebrow = embedded.eyebrow || ('TÓPICO ' + String(topic.order || idx + 1).padStart(2, '0'));

        hdrTitle.textContent = data.sermonTitle || 'YESHUA';
        hdrCounter.textContent = 'Slide ' + (idx + 1) + ' / ' + topics.length;
        ftrLeft.textContent = embedded.footerCallout || 'YESHUA · Projeção PowerPoint';
        ftrRight.textContent = data.mainPassage || '';

        let html = '';
        if (layout === 'scripture' && ref) {
          html =
            '<div class="layout-center">' +
              '<span class="eyebrow">' + esc(eyebrow) + '</span>' +
              '<h2 class="headline headline-compact">' + esc(headline) + '</h2>' +
              '<div class="scripture-box">' +
                formatScriptureHtml(quote, false) +
                '<span class="scripture-ref">— ' + esc(ref) + '</span>' +
              '</div>' +
            '</div>';
        } else {
          const pointsHtml = keyPoints.length
            ? '<div class="points-grid">' +
                keyPoints.map((pt, pIdx) =>
                  '<div class="point-card"><span class="point-num">0' + (pIdx + 1) + '</span><p class="point-text">' + esc(pt) + '</p></div>'
                ).join('') +
              '</div>'
            : '';
          const refHtml = ref
            ? '<div class="scripture-box" style="padding:18px 24px;">' + formatScriptureHtml(quote, true) + '<span class="scripture-ref" style="margin-top:8px;">— ' + esc(ref) + '</span></div>'
            : '';
          html =
            '<div class="' + (layout === 'hero' || layout === 'appeal' ? 'layout-center' : '') + '">' +
              '<span class="eyebrow">' + esc(eyebrow) + '</span>' +
              '<h2 class="headline">' + esc(headline) + '</h2>' +
              (subtitle ? '<p class="subtitle">' + esc(subtitle) + '</p>' : '') +
              pointsHtml +
              refHtml +
            '</div>';
        }
        slideBody.innerHTML = html;
      }

      function cleanupTransports() {
        if (unsub) { unsub(); unsub = null; }
        if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
        if (wsConn) {
          try { wsConn.close(); } catch {}
          wsConn = null;
        }
        if (bcChannel) {
          try { bcChannel.close(); } catch {}
          bcChannel = null;
        }
      }

      function attachSameOriginWs(code) {
        if (!isHttpOrigin || typeof WebSocket === 'undefined' || activeRoomCode !== code) return;
        try {
          const wsProto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
          const ws = new WebSocket(wsProto + window.location.host + '/ws/projection');
          wsConn = ws;
          ws.onopen = () => {
            if (activeRoomCode !== code) return;
            ws.send(JSON.stringify({ type: 'session:join', code: code, supportsDelta: true }));
          };
          ws.onmessage = (evt) => {
            if (activeRoomCode !== code) return;
            try {
              const msg = JSON.parse(String(evt.data || '{}'));
              const incomingState = msg.state || msg.session;
              if ((msg.type === 'session:state' || msg.type === 'session:snapshot') && incomingState && incomingState.code === code) {
                connectBtn.disabled = false;
                connectBtn.textContent = 'Parear e Projetar Slides';
                hideError();
                hideWaiting();
                renderRoom(incomingState, 'ws');
              } else if (msg.type === 'session:delta' && msg.delta && msg.delta.code === code) {
                if (lastAppliedState && lastAppliedState.code === code && lastAppliedTransport !== 'firestore') {
                  const merged = Object.assign({}, lastAppliedState, msg.delta);
                  connectBtn.disabled = false;
                  connectBtn.textContent = 'Parear e Projetar Slides';
                  hideError();
                  hideWaiting();
                  renderRoom(merged, 'ws');
                } else {
                  ws.send(JSON.stringify({ type: 'session:join', code: code, supportsDelta: true }));
                }
              }
            } catch {}
          };
          ws.onclose = () => {
            if (wsConn === ws) wsConn = null;
            if (activeRoomCode === code) {
              wsReconnectTimer = setTimeout(() => attachSameOriginWs(code), 3000);
            }
          };
          ws.onerror = () => {};
        } catch {}
      }

      function connectRoom(raw) {
        const code = normalizeCode(raw);
        const fixedMode = isFixedCode(code);
        if (!fixedMode && code.length !== 6) {
          showError('Digite o código completo de 6 dígitos exibido no Celular ou Tablet do pregador.');
          return;
        }
        hideError();
        if (fixedMode) {
          showWaiting('⛪ Telão Fixo da Igreja Local conectado. Aguardando o pregador iniciar os slides no celular ou tablet...');
          connectBtn.disabled = false;
          connectBtn.textContent = 'Parear e Projetar Slides';
        } else {
          hideWaiting();
          connectBtn.disabled = true;
          connectBtn.textContent = 'Pareando com Celular/Tablet...';
        }
        cleanupTransports();
        activeRoomCode = code;
        lastAppliedState = null;
        lastAppliedTransport = '';
        lastFastTransportAt = 0;

        if (code === 'FIXO') {
          showWaiting('Abra este arquivo baixado do painel Telão Fixo ou use o Link Fixo com identificador da igreja.');
          return;
        }

        if (typeof BroadcastChannel !== 'undefined') {
          try {
            bcChannel = new BroadcastChannel('ide_app_projection_v1');
            bcChannel.onmessage = (evt) => {
              const msg = evt && evt.data;
              if (!msg || msg.code !== code) return;
              const incomingState = msg.state || msg.session;
              if ((msg.type === 'session:state' || msg.type === 'projection:state') && incomingState) {
                connectBtn.disabled = false;
                connectBtn.textContent = 'Parear e Projetar Slides';
                hideError();
                hideWaiting();
                renderRoom(incomingState, 'bc');
              } else if (msg.type === 'session:delta' && msg.delta) {
                if (lastAppliedState && lastAppliedState.code === code && lastAppliedTransport !== 'firestore') {
                  const merged = Object.assign({}, lastAppliedState, msg.delta);
                  connectBtn.disabled = false;
                  connectBtn.textContent = 'Parear e Projetar Slides';
                  hideError();
                  hideWaiting();
                  renderRoom(merged, 'bc');
                } else {
                  try { bcChannel.postMessage({ type: 'session:request-state', code: code }); } catch {}
                }
              }
            };
            try { bcChannel.postMessage({ type: 'session:request-state', code: code }); } catch {}
          } catch {}
        }

        attachSameOriginWs(code);

        unsub = onSnapshot(
          doc(db, 'projectionRooms', code),
          (snap) => {
            connectBtn.disabled = false;
            connectBtn.textContent = 'Parear e Projetar Slides';
            if (!snap.exists()) {
              if (lastAppliedState) return;
              stageBackdrop.classList.add('hidden');
              pairingView.classList.remove('hidden');
              if (fixedMode) {
                showWaiting('⛪ Telão Fixo da Igreja Local conectado. Os slides aparecerão automaticamente assim que o pregador abrir o aplicativo.');
              } else {
                showError('Sala ' + code + ' não encontrada no momento. Confira se o aparelho do pregador está com a apresentação aberta.');
              }
              return;
            }
            hideError();
            hideWaiting();
            renderRoom(snap.data());
          },
          (err) => {
            if (lastAppliedState) return;
            connectBtn.disabled = false;
            connectBtn.textContent = 'Parear e Projetar Slides';
            stageBackdrop.classList.add('hidden');
            pairingView.classList.remove('hidden');
            showError('Erro ao conectar à sala pública: ' + (err && err.message ? err.message : 'tente novamente.'));
          }
        );
      }

      document.getElementById('pairing-form').addEventListener('submit', (e) => {
        e.preventDefault();
        connectRoom(codeInput.value);
      });

      document.getElementById('change-code-btn').addEventListener('click', () => {
        activeRoomCode = '';
        lastAppliedState = null;
        cleanupTransports();
        syncTelaoAudio(null);
        hideError();
        hideWaiting();
        codeInput.value = '';
        stageBackdrop.classList.add('hidden');
        pairingView.classList.remove('hidden');
        codeInput.focus();
      });

      if (unlockAudioBtn) {
        unlockAudioBtn.addEventListener('click', () => {
          if (!telaoAudio) return;
          const p = telaoAudio.play();
          if (p && typeof p.then === 'function') {
            p.then(() => unlockAudioBtn.classList.add('hidden')).catch(() => {});
          } else {
            unlockAudioBtn.classList.add('hidden');
          }
        });
      }

      document.getElementById('fullscreen-btn').addEventListener('click', () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      });

      const params = new URLSearchParams(window.location.search);
      const queryCode = normalizeCode(params.get('codigo') || params.get('code') || params.get('sala') || params.get('room') || '');

      if (queryCode.length === 6 || isFixedCode(queryCode)) {
        if (!isFixedCode(queryCode)) codeInput.value = queryCode;
        connectRoom(queryCode);
      } else if (autoConnectInitialCode && initialCode && (initialCode.length === 6 || isFixedCode(initialCode))) {
        if (!isFixedCode(initialCode)) codeInput.value = initialCode;
        connectRoom(initialCode);
      } else if (initialCode && (initialCode.length === 6 || isFixedCode(initialCode)) && quickCodeBtn) {
        quickCodeBtn.textContent = isFixedCode(initialCode)
          ? 'Conectar ao Telão Fixo da Igreja Local'
          : 'Parear rápido com código ' + initialCode;
        quickCodeBtn.classList.remove('hidden');
        quickCodeBtn.addEventListener('click', () => {
          if (!isFixedCode(initialCode)) codeInput.value = initialCode;
          connectRoom(initialCode);
        });
      }
    </script>
  </body>
</html>`;
}
