import type { CustomVerseSlide, Sermon, SlideTheme } from '../types';

export const IDE_BT_SERVICE_UUID = '7b4e0001-9c3a-4f1e-a5d2-6b9e84001000';
export const IDE_BT_SLIDE_CHAR_UUID = '7b4e0002-9c3a-4f1e-a5d2-6b9e84001001';
export const IDE_BT_CONTROL_CHAR_UUID = '7b4e0003-9c3a-4f1e-a5d2-6b9e84001002';

export const BLE_FRAME_MAGIC = 0x49; // 'I' for IDE APP
export const BLE_HEADER_BYTES = 4; // [magic, frameId, chunkIndex, totalChunks]

export interface BluetoothSlidePayload {
  v: 1;
  code: string;
  sermonTitle: string;
  topicIndex: number;
  topicsCount: number;
  headline: string;
  reference?: string;
  text?: string;
  theme: SlideTheme;
  blackout: boolean;
  customVerse?: CustomVerseSlide | null;
  fontScale?: number;
  ts: number;
}

export function buildBluetoothSlidePayload(params: {
  code: string;
  sermon: Sermon;
  currentTopicIndex: number;
  slideTheme: SlideTheme;
  isBlackout: boolean;
  customVerseSlide: CustomVerseSlide | null;
  timestamp?: number;
}): BluetoothSlidePayload {
  const { sermon, currentTopicIndex, slideTheme, isBlackout, customVerseSlide, code } = params;
  const safeIndex = Math.min(
    Math.max(0, currentTopicIndex),
    Math.max(0, sermon.topics.length - 1)
  );
  const topic = sermon.topics[safeIndex];
  const fontScale = customVerseSlide?.fontScale ?? topic?.slide?.fontScale ?? topic?.fontScale;

  return {
    v: 1,
    code: code || '000000',
    sermonTitle: sermon.title,
    topicIndex: safeIndex,
    topicsCount: sermon.topics.length,
    headline: customVerseSlide
      ? customVerseSlide.reference
      : topic?.slideHeadline || topic?.title || sermon.title,
    reference: customVerseSlide ? customVerseSlide.reference : topic?.scriptureReference,
    text: customVerseSlide
      ? customVerseSlide.text
      : topic?.scriptureText || topic?.slideVerse,
    theme: slideTheme,
    blackout: isBlackout,
    customVerse: customVerseSlide,
    ...(typeof fontScale === 'number' && Number.isFinite(fontScale) ? { fontScale } : {}),
    ts: params.timestamp ?? Date.now(),
  };
}

/**
 * Encodes a slide payload as UTF-8 JSON split into BLE MTU-safe chunks.
 * Default packetSize=20 ensures compatibility with base BLE 4.0 ATT_MTU=23 (3 bytes ATT overhead).
 */
export function encodeBleFrameChunks(
  payload: BluetoothSlidePayload,
  packetSize = 20,
  frameId = 1
): Uint8Array[] {
  const safePacketSize = Math.max(BLE_HEADER_BYTES + 4, Math.min(packetSize, 512));
  const payloadPerChunk = safePacketSize - BLE_HEADER_BYTES;
  const encoder = new TextEncoder();
  const bodyBytes = encoder.encode(JSON.stringify(payload));

  const totalChunks = Math.max(1, Math.ceil(bodyBytes.length / payloadPerChunk));
  if (totalChunks > 255) {
    throw new Error('Slide payload exceeds maximum 255 BLE chunks.');
  }

  const safeFrameId = frameId & 0xff;
  const chunks: Uint8Array[] = [];

  for (let i = 0; i < totalChunks; i++) {
    const start = i * payloadPerChunk;
    const end = Math.min(start + payloadPerChunk, bodyBytes.length);
    const slice = bodyBytes.subarray(start, end);
    const packet = new Uint8Array(BLE_HEADER_BYTES + slice.length);
    packet[0] = BLE_FRAME_MAGIC;
    packet[1] = safeFrameId;
    packet[2] = i;
    packet[3] = totalChunks;
    packet.set(slice, BLE_HEADER_BYTES);
    chunks.push(packet);
  }

  return chunks;
}

export class BleFrameAssembler {
  private pending = new Map<number, { totalChunks: number; parts: Map<number, Uint8Array> }>();
  private decoder = new TextDecoder();

  public pushChunk(chunk: Uint8Array): BluetoothSlidePayload | null {
    if (!chunk || chunk.length < BLE_HEADER_BYTES) {
      return null;
    }
    if (chunk[0] !== BLE_FRAME_MAGIC) {
      return null;
    }

    const frameId = chunk[1];
    const chunkIndex = chunk[2];
    const totalChunks = chunk[3];
    if (totalChunks === 0 || chunkIndex >= totalChunks) {
      return null;
    }

    let entry = this.pending.get(frameId);
    if (!entry || entry.totalChunks !== totalChunks) {
      entry = { totalChunks, parts: new Map() };
      this.pending.set(frameId, entry);
    }

    entry.parts.set(chunkIndex, chunk.slice(BLE_HEADER_BYTES));

    if (entry.parts.size < totalChunks) {
      return null;
    }

    // Reassemble complete frame
    let totalLen = 0;
    for (let i = 0; i < totalChunks; i++) {
      const part = entry.parts.get(i);
      if (!part) return null;
      totalLen += part.length;
    }

    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (let i = 0; i < totalChunks; i++) {
      const part = entry.parts.get(i)!;
      combined.set(part, offset);
      offset += part.length;
    }

    this.pending.delete(frameId);

    try {
      const jsonStr = this.decoder.decode(combined);
      const parsed = JSON.parse(jsonStr) as BluetoothSlidePayload;
      if (!parsed || parsed.v !== 1) return null;
      return parsed;
    } catch {
      return null;
    }
  }
}

export function evaluateBluetoothEnvironment(env: {
  hasBluetoothApi: boolean;
  isSecureContext: boolean;
}): {
  supported: boolean;
  reason?: string;
} {
  if (!env.isSecureContext) {
    return {
      supported: false,
      reason:
        'O Web Bluetooth exige conexão segura (HTTPS ou localhost).',
    };
  }
  if (!env.hasBluetoothApi) {
    return {
      supported: false,
      reason:
        'Este navegador não possui API Web Bluetooth (use Chrome/Edge no Android, Windows ou macOS).',
    };
  }
  return { supported: true };
}
