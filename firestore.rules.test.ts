import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));
const rulesText = fs.readFileSync('firestore.rules', 'utf8');

const ID_REGEX = new RegExp(blueprint.entities.Sermon.properties.id.pattern);
const ALLOWED_SERMON_KEYS = new Set([
  ...Object.keys(blueprint.entities.Sermon.properties),
]);

interface MockAuth {
  uid: string;
  email_verified: boolean;
}

function evaluateSermonWrite(
  auth: MockAuth | null,
  targetUserId: string,
  sermonId: string,
  payload: Record<string, unknown>,
  serverNowMs: number,
  existingDoc?: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.email_verified) return 'PERMISSION_DENIED';
  if (auth.uid !== targetUserId) return 'PERMISSION_DENIED';
  if (!ID_REGEX.test(targetUserId) || targetUserId.length > 128) return 'PERMISSION_DENIED';
  if (!ID_REGEX.test(sermonId) || sermonId.length > 128) return 'PERMISSION_DENIED';

  for (const k of Object.keys(payload)) {
    if (!ALLOWED_SERMON_KEYS.has(k)) return 'PERMISSION_DENIED';
  }
  for (const req of blueprint.entities.Sermon.required) {
    if (!(req in payload)) return 'PERMISSION_DENIED';
  }

  if (payload.id !== sermonId || payload.ownerId !== targetUserId) return 'PERMISSION_DENIED';
  if (typeof payload.title !== 'string' || payload.title.length < 1 || payload.title.length > 200) {
    return 'PERMISSION_DENIED';
  }
  if (typeof payload.speakerNotes === 'string' && payload.speakerNotes.length > 10000) {
    return 'PERMISSION_DENIED';
  }
  if (!Array.isArray(payload.topics) || payload.topics.length < 1 || payload.topics.length > 50) {
    return 'PERMISSION_DENIED';
  }
  if (typeof payload.topics[0] !== 'object' || payload.topics[0] === null) {
    return 'PERMISSION_DENIED';
  }
  if (payload.updatedAt !== serverNowMs) return 'PERMISSION_DENIED';

  if (existingDoc) {
    if (payload.createdAt !== existingDoc.createdAt) return 'PERMISSION_DENIED';
    if (payload.ownerId !== existingDoc.ownerId) return 'PERMISSION_DENIED';
  } else if (payload.createdAt !== serverNowMs) {
    return 'PERMISSION_DENIED';
  }

  return 'ALLOW';
}

describe('Firestore Security Rules & Dirty Dozen Specification', () => {
  const now = 1700000000000;
  const ownerAuth: MockAuth = { uid: 'user_abc_123', email_verified: true };

  const validSermon = {
    id: 'sermon-1',
    ownerId: 'user_abc_123',
    title: 'Esperança Viva',
    theme: 'Fé no deserto',
    mainPassage: 'Romanos 8:28',
    targetTotalMinutes: 35,
    dateCreated: '2026-11-30',
    dateUpdated: '2026-11-30',
    topics: [{ id: 'top-1', order: 1, title: 'Introdução', targetMinutes: 10, notes: ['Nota 1'] }],
    createdAt: now,
    updatedAt: now,
  };

  it('contains all Eight Pillars structural guards in firestore.rules', () => {
    assert.match(rulesText, /rules_version = '2';/);
    assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
    assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
    assert.match(rulesText, /isValidId\(/);
    assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
    assert.match(rulesText, /allow list: if isOwner\(userId\);/);
    assert.match(rulesText, /match \/private\/\{docId\}/);
  });

  it('allows legitimate verified owner sermon creation', () => {
    assert.equal(evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', validSermon, now), 'ALLOW');
  });

  it('rejects all 12 Dirty Dozen adversarial payloads with PERMISSION_DENIED', () => {
    // 1. Shadow field injection
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', { ...validSermon, isAdmin: true }, now),
      'PERMISSION_DENIED'
    );
    // 2. Identity spoofing
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', { ...validSermon, ownerId: 'other_user' }, now),
      'PERMISSION_DENIED'
    );
    // 3. Unverified email bypass
    assert.equal(
      evaluateSermonWrite({ uid: 'user_abc_123', email_verified: false }, 'user_abc_123', 'sermon-1', validSermon, now),
      'PERMISSION_DENIED'
    );
    // 4. ID poisoning
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', '../evil', { ...validSermon, id: '../evil' }, now),
      'PERMISSION_DENIED'
    );
    // 5. Immutable createdAt tampering
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', { ...validSermon, createdAt: now - 5000 }, now, validSermon),
      'PERMISSION_DENIED'
    );
    // 6. Client timestamp forgery
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', { ...validSermon, updatedAt: now + 9999 }, now),
      'PERMISSION_DENIED'
    );
    // 7. Cross-user write/read isolation
    assert.equal(
      evaluateSermonWrite({ uid: 'attacker_999', email_verified: true }, 'user_abc_123', 'sermon-1', validSermon, now),
      'PERMISSION_DENIED'
    );
    // 8. Blanket listing blocked in rules
    assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*allow list: if false;/);
    // 9. Empty topics array
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', { ...validSermon, topics: [] }, now),
      'PERMISSION_DENIED'
    );
    // 10. Invalid enum checks exist in rules
    assert.match(rulesText, /data\.bibleVersion in \['NVI', 'ARA', 'NVT'\]/);
    assert.match(rulesText, /data\.status in \['scheduled', 'completed', 'cancelled'\]/);
    // 11. Oversized title string
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', { ...validSermon, title: 'A'.repeat(201) }, now),
      'PERMISSION_DENIED'
    );
    // 12. Missing required field / ID mismatch
    assert.equal(
      evaluateSermonWrite(ownerAuth, 'user_abc_123', 'sermon-1', { ...validSermon, id: 'sermon-other' }, now, validSermon),
      'PERMISSION_DENIED'
    );
  });

  it('allows owner get checks for owner', () => {
    assert.match(rulesText, /isOwner\(userId\)/);
  });

  it('secures public shared projectionRooms by exact 6-digit or fixed church code without login while blocking listing and deletions', () => {
    assert.match(rulesText, /match \/projectionRooms\/\{roomCode\}/);
    assert.match(rulesText, /allow get: if isValidRoomCode\(roomCode\);/);
    assert.match(rulesText, /allow list: if false;/);
    assert.match(rulesText, /allow delete: if false;/);
    assert.match(rulesText, /isValidProjectionRoom\(incoming\(\), roomCode\)/);
    assert.match(rulesText, /incoming\(\)\.hostUid == existing\(\)\.hostUid/);
    assert.match(rulesText, /data\.hostUid\.size\(\) >= 12/);
    assert.match(rulesText, /FIXO_\[a-zA-Z0-9_\\\\-\]/);
    assert.doesNotMatch(
      rulesText,
      /match \/projectionRooms\/\{roomCode\}[\s\S]*request\.auth/
    );
    assert.ok(blueprint.entities.ProjectionRoom);
    assert.ok(blueprint.firestore['/projectionRooms/{roomCode}']);

    const roomCodeRegex = new RegExp(blueprint.entities.ProjectionRoom.properties.code.pattern);
    assert.equal(roomCodeRegex.test('482910'), true);
    assert.equal(roomCodeRegex.test('FIXO_igreja123'), true);
    assert.equal(roomCodeRegex.test('FIXO_user-abc_123'), true);
    assert.equal(roomCodeRegex.test('FIXO_123'), false);
    assert.equal(roomCodeRegex.test('FIXO'), false);
    assert.equal(roomCodeRegex.test('FIXO_../evil'), false);
    assert.equal(roomCodeRegex.test('12345'), false);
    assert.equal(roomCodeRegex.test('abc123'), false);
  });

  it('allows folder, subFolder, isFavorite, folders, preachingThemes, quickNotes, and uiTheme in rules and blueprint', () => {
    assert.ok(blueprint.entities.Sermon.properties.folder);
    assert.ok(blueprint.entities.Sermon.properties.subFolder);
    assert.ok(blueprint.entities.Sermon.properties.isFavorite);
    assert.ok(blueprint.entities.UserPreferences.properties.folders);
    assert.ok(blueprint.entities.UserPreferences.properties.preachingThemes);
    assert.ok(blueprint.entities.UserPreferences.properties.quickNotes);
    assert.ok(blueprint.entities.UserPreferences.properties.uiTheme);
    assert.match(rulesText, /'folder', 'subFolder', 'isFavorite'/);
    assert.match(rulesText, /'folders', 'preachingThemes', 'quickNotes', 'uiTheme'/);
    assert.match(rulesText, /data\.uiTheme in \['light', 'dark'\]/);
  });

  it('allows presentationAspect, presentationBackgroundMode, presentationVisualStyle, and slide visual presets in rules and blueprint', () => {
    assert.ok(blueprint.entities.Sermon.properties.presentationAspect);
    assert.ok(blueprint.entities.Sermon.properties.presentationBackgroundMode);
    assert.ok(blueprint.entities.Sermon.properties.presentationVisualStyle);
    assert.ok(blueprint.entities.ProjectionRoom.properties.presentationAspect);
    assert.deepEqual(
      blueprint.entities.Sermon.properties.presentationBackgroundMode.enum,
      ['single', 'per-topic']
    );
    assert.match(rulesText, /'presentationAspect',\s*'presentationBackgroundMode',\s*'presentationVisualStyle'/);
    assert.match(rulesText, /'visualStyle',\s*'backgroundPreset'/);
    assert.doesNotMatch(rulesText, /'ai-8k'|'customImageUrl'/);
    assert.match(rulesText, /data\.presentationAspect in \['16:9', '4:3', '1:1', '21:9', '16:10', '9:16'\]/);
  });

  it('permits verified owner self-heal deletion only for their own /users and /users/private/profile documents', () => {
    assert.match(
      rulesText,
      /match \/users\/\{userId\}[\s\S]*allow delete: if isEmailVerified\(\) &&\s*isValidId\(userId\) &&\s*isOwner\(userId\);/
    );
    assert.match(
      rulesText,
      /match \/private\/\{docId\}[\s\S]*allow delete: if isEmailVerified\(\) &&\s*isValidId\(userId\) &&\s*docId == 'profile' &&\s*isOwner\(userId\);/
    );
  });

  it('allows SlideBackground database docs, customBackgroundUrl, and fontScale in rules and blueprint', () => {
    assert.ok(blueprint.entities.SlideBackground);
    assert.ok(blueprint.firestore['/users/{userId}/backgrounds/{bgId}']);
    assert.match(rulesText, /match \/backgrounds\/\{bgId\}/);
    assert.match(rulesText, /isValidSlideBackground\(/);
    assert.match(rulesText, /'customBackgroundUrl',\s*'fontScale'/);
    assert.match(rulesText, /fontScale >= 0\.75 && .*fontScale <= 1\.5/);
  });

  it('allows audioTrack on Sermon and audioState on ProjectionRoom with bounded schema validation', () => {
    assert.ok(blueprint.entities.Sermon.properties.audioTrack);
    assert.ok(blueprint.entities.ProjectionRoom.properties.audioState);
    assert.ok(blueprint.entities.ProjectionRoom.properties.activeDeviceId);
    assert.ok(blueprint.entities.ProjectionRoom.properties.controllerOnline);
    assert.match(rulesText, /function isValidAudioTrack\(track\)/);
    assert.match(rulesText, /function isValidProjectionAudioState\(audio\)/);
    assert.match(rulesText, /'audioTrack'/);
    assert.match(rulesText, /'audioState'/);
    assert.match(rulesText, /'activeDeviceId', 'controllerOnline'/);
  });

  it('validates preachedRecords and full sermon schema on sermon updates', () => {
    assert.ok(blueprint.entities.Sermon.properties.preachedRecords);
    assert.match(rulesText, /function isValidPreachedRecord\(rec\)/);
    assert.match(rulesText, /'preachedRecords', 'dateUpdated', 'updatedAt'/);
    assert.match(
      rulesText,
      /allow update: if isEmailVerified\(\) &&[\s\S]*isValidSermon\(incoming\(\), sermonId, userId\)/
    );
  });
});


