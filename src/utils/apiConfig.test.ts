import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeApiBaseUrl, resolveApiUrl, resolveWsUrl } from './apiConfig.ts';

describe('apiConfig (VITE_API_URL resolution for Vercel + Render)', () => {
  it('normalizes valid http/https base URLs and strips trailing slashes', () => {
    assert.equal(
      normalizeApiBaseUrl('https://yeshua-backend.onrender.com///'),
      'https://yeshua-backend.onrender.com'
    );
    assert.equal(normalizeApiBaseUrl('  http://localhost:3000/  '), 'http://localhost:3000');
    assert.equal(normalizeApiBaseUrl(''), '');
    assert.equal(normalizeApiBaseUrl('javascript:alert(1)'), '');
    assert.equal(normalizeApiBaseUrl('not-a-url'), '');
  });

  it('keeps relative /api/* paths when VITE_API_URL is unset and prefixes them when set', () => {
    assert.equal(resolveApiUrl('/api/health', ''), '/api/health');
    assert.equal(
      resolveApiUrl('/api/upload', 'https://yeshua-api.onrender.com/'),
      'https://yeshua-api.onrender.com/api/upload'
    );
    assert.equal(
      resolveApiUrl('api/bible/chapter?v=NVI', 'https://yeshua-api.onrender.com'),
      'https://yeshua-api.onrender.com/api/bible/chapter?v=NVI'
    );
    assert.equal(
      resolveApiUrl('https://other.example.com/file.mp3', 'https://yeshua-api.onrender.com'),
      'https://other.example.com/file.mp3'
    );
  });

  it('converts VITE_API_URL to wss/ws for /ws/projection and falls back to window location', () => {
    assert.equal(
      resolveWsUrl('/ws/projection', 'https://yeshua-api.onrender.com/'),
      'wss://yeshua-api.onrender.com/ws/projection'
    );
    assert.equal(
      resolveWsUrl('/ws/projection', 'http://localhost:4000'),
      'ws://localhost:4000/ws/projection'
    );
    assert.equal(
      resolveWsUrl('/ws/projection', '', { protocol: 'https:', host: 'yeshua-pregador.vercel.app' }),
      'wss://yeshua-pregador.vercel.app/ws/projection'
    );
    assert.equal(
      resolveWsUrl('/ws/projection', ''),
      'ws://localhost:3000/ws/projection'
    );
  });
});
