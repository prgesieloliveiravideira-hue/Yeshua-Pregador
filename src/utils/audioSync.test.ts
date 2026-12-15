import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustAudioVolume,
  buildAudioStateFromTrack,
  clampAudioVolume,
  formatAudioVolumePercent,
  isValidMp3FileMeta,
  resolveAudioPlaybackUrl,
  sanitizeProjectionAudioState,
  sanitizeSermonAudioTrack,
} from './audioSync';

describe('audioSync MP3 track & Telão playback helpers', () => {
  it('clamps and adjusts volume cleanly between 0.0 and 1.0', () => {
    assert.equal(clampAudioVolume(0.754), 0.75);
    assert.equal(clampAudioVolume(-0.4), 0);
    assert.equal(clampAudioVolume(1.8), 1);
    assert.equal(clampAudioVolume(Number.NaN, 0.7), 0.7);

    assert.equal(adjustAudioVolume(0.7, 0.1), 0.8);
    assert.equal(adjustAudioVolume(0.95, 0.1), 1);
    assert.equal(adjustAudioVolume(0.05, -0.1), 0);
    assert.equal(formatAudioVolumePercent(0.65), '65%');
  });

  it('validates MP3 file extensions and MIME types', () => {
    assert.equal(isValidMp3FileMeta('adoracao-final.mp3', ''), true);
    assert.equal(isValidMp3FileMeta('louvor.MP3', 'application/octet-stream'), true);
    assert.equal(isValidMp3FileMeta('faixa', 'audio/mpeg'), true);
    assert.equal(isValidMp3FileMeta('faixa', 'audio/mp3'), true);
    assert.equal(isValidMp3FileMeta('documento.pdf', 'application/pdf'), false);
    assert.equal(isValidMp3FileMeta('imagem.png', 'image/png'), false);
  });

  it('sanitizes SermonAudioTrack and ProjectionAudioState rejecting unsafe/blob URLs', () => {
    assert.equal(
      sanitizeSermonAudioTrack({
        url: 'blob:http://localhost:3000/123',
        fileName: 'local.mp3',
        defaultVolume: 0.7,
        loop: true,
      }),
      undefined
    );

    const track = sanitizeSermonAudioTrack({
      url: '/api/audio/aud-1700000-abc123.mp3',
      fileName: '  Fundo Instrumental Oração.mp3  ',
      defaultVolume: 1.4,
      loop: true,
    });
    assert.deepEqual(track, {
      url: '/api/audio/aud-1700000-abc123.mp3',
      fileName: 'Fundo Instrumental Oração.mp3',
      defaultVolume: 1,
      loop: true,
    });

    const state = sanitizeProjectionAudioState({
      url: 'https://cdn.example.org/worship.mp3',
      fileName: 'worship.mp3',
      isPlaying: true,
      volume: 0.45,
      loop: false,
      commandSeq: 3.9,
    });
    assert.deepEqual(state, {
      url: 'https://cdn.example.org/worship.mp3',
      fileName: 'worship.mp3',
      isPlaying: true,
      volume: 0.45,
      loop: false,
      commandSeq: 3,
    });
  });

  it('preserves live play/volume state for same track and resets play when sermon track changes', () => {
    const trackA = {
      url: '/api/audio/aud-a.mp3',
      fileName: 'a.mp3',
      defaultVolume: 0.6,
      loop: true,
    };
    const trackB = {
      url: '/api/audio/aud-b.mp3',
      fileName: 'b.mp3',
      defaultVolume: 0.8,
      loop: false,
    };

    const initial = buildAudioStateFromTrack(trackA, null);
    assert.deepEqual(initial, {
      url: '/api/audio/aud-a.mp3',
      fileName: 'a.mp3',
      isPlaying: false,
      volume: 0.6,
      loop: true,
      commandSeq: 1,
    });

    const playingA = { ...initial!, isPlaying: true, volume: 0.4, commandSeq: 2 };
    const sameTrackUpdated = buildAudioStateFromTrack(
      { ...trackA, fileName: 'A Renomeado.mp3' },
      playingA
    );
    assert.equal(sameTrackUpdated?.isPlaying, true);
    assert.equal(sameTrackUpdated?.volume, 0.4);
    assert.equal(sameTrackUpdated?.fileName, 'A Renomeado.mp3');

    const switched = buildAudioStateFromTrack(trackB, playingA);
    assert.deepEqual(switched, {
      url: '/api/audio/aud-b.mp3',
      fileName: 'b.mp3',
      isPlaying: false,
      volume: 0.8,
      loop: false,
      commandSeq: 3,
    });

    assert.equal(buildAudioStateFromTrack(undefined, playingA), null);
  });

  it('resolves relative /api/audio URLs to public origin for standalone/cross-origin Telão', () => {
    assert.equal(
      resolveAudioPlaybackUrl(
        '/api/audio/aud-123.mp3',
        'https://ais-dev-abc123.us-east1.run.app',
        true
      ),
      'https://ais-pre-abc123.us-east1.run.app/api/audio/aud-123.mp3'
    );
    assert.equal(
      resolveAudioPlaybackUrl(
        '/api/audio/aud-123.mp3',
        'http://localhost:3000',
        false
      ),
      'http://localhost:3000/api/audio/aud-123.mp3'
    );
  });
});
