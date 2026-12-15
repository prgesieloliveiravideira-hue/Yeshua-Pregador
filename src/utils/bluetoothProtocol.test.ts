import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLE_FRAME_MAGIC,
  BleFrameAssembler,
  buildBluetoothSlidePayload,
  encodeBleFrameChunks,
  evaluateBluetoothEnvironment,
} from './bluetoothProtocol';
import { DEFAULT_SERMONS } from '../data/defaultSermons';

test('buildBluetoothSlidePayload builds compact slide state with topic and custom verse overrides', () => {
  const sermon = DEFAULT_SERMONS[0];
  const normal = buildBluetoothSlidePayload({
    code: '482915',
    sermon,
    currentTopicIndex: 1,
    slideTheme: 'gold',
    isBlackout: false,
    customVerseSlide: null,
    timestamp: 1700000000000,
  });

  assert.equal(normal.v, 1);
  assert.equal(normal.code, '482915');
  assert.equal(normal.topicIndex, 1);
  assert.equal(normal.theme, 'gold');
  assert.equal(normal.blackout, false);
  assert.equal(normal.headline, sermon.topics[1].slideHeadline);

  const withVerse = buildBluetoothSlidePayload({
    code: '482915',
    sermon,
    currentTopicIndex: 1,
    slideTheme: 'noir',
    isBlackout: true,
    customVerseSlide: {
      reference: 'João 3:16',
      text: 'Porque Deus tanto amou o mundo...',
      version: 'NVI',
    },
    timestamp: 1700000001000,
  });

  assert.equal(withVerse.blackout, true);
  assert.equal(withVerse.reference, 'João 3:16');
  assert.equal(withVerse.customVerse?.version, 'NVI');
});

test('encodeBleFrameChunks and BleFrameAssembler round-trip Portuguese UTF-8 text across 20-byte MTU chunks', () => {
  const sermon = DEFAULT_SERMONS[0];
  const payload = buildBluetoothSlidePayload({
    code: '123456',
    sermon,
    currentTopicIndex: 0,
    slideTheme: 'noir',
    isBlackout: false,
    customVerseSlide: null,
    timestamp: 1700000000000,
  });

  const chunks = encodeBleFrameChunks(payload, 20, 7);
  assert.ok(chunks.length > 5, 'Should split JSON across multiple 20-byte BLE packets');
  for (const c of chunks) {
    assert.ok(c.length <= 20, 'Each chunk must fit BLE 4.0 20-byte ATT payload limit');
    assert.equal(c[0], BLE_FRAME_MAGIC);
  }

  // Feed chunks out of order to verify frame assembly robustness
  const reversed = [...chunks].reverse();
  const assembler = new BleFrameAssembler();
  let decoded = null;
  for (const chunk of reversed) {
    const maybe = assembler.pushChunk(chunk);
    if (maybe) decoded = maybe;
  }

  assert.deepEqual(decoded, payload);
});

test('BleFrameAssembler rejects invalid magic header', () => {
  const assembler = new BleFrameAssembler();
  const bad = new Uint8Array([0x00, 1, 0, 1, 123, 125]);
  assert.equal(assembler.pushChunk(bad), null);
});

test('evaluateBluetoothEnvironment validates HTTPS and navigator.bluetooth availability', () => {
  assert.equal(
    evaluateBluetoothEnvironment({ hasBluetoothApi: true, isSecureContext: true }).supported,
    true
  );
  assert.equal(
    evaluateBluetoothEnvironment({ hasBluetoothApi: false, isSecureContext: true }).supported,
    false
  );
  assert.equal(
    evaluateBluetoothEnvironment({ hasBluetoothApi: true, isSecureContext: false }).supported,
    false
  );
});
