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

  it('allows real AI wizard, Flourish, and PowerPoint+Word sermons through sanitizeSermonForFirestore and update diff rules', async () => {
    const {
      sanitizeSermonForFirestore,
      fitSermonPayloadToFirestoreLimit,
      extractMutableSermonUpdateFields,
    } = await import('./src/utils/sermonSync.ts');

    const uid = 'oyyIGhRVgDOwIwgnbcRPWRp0km22';
    const ts1 = { seconds: 1797791237, nanoseconds: 0 };
    const ts2 = { seconds: 1797791299, nanoseconds: 0 };

    const validateSlideRule = (slide: Record<string, unknown>) => {
      const allowed = new Set([
        'topicId', 'layout', 'theme', 'eyebrow', 'headline',
        'subtitle', 'keyPoints', 'scriptureReference', 'scriptureText', 'footerCallout',
        'visualStyle', 'backgroundPreset', 'customBackgroundUrl', 'fontScale',
        'preserveOriginalVisual',
      ]);
      for (const req of ['topicId', 'layout', 'theme', 'headline', 'keyPoints']) {
        assert.ok(req in slide, `slide missing ${req}`);
      }
      for (const k of Object.keys(slide)) {
        assert.ok(allowed.has(k), `slide unexpected key ${k}`);
      }
      assert.ok(['hero', 'scripture', 'points', 'appeal'].includes(String(slide.layout)));
      assert.ok(['noir', 'gold', 'minimal', 'warm'].includes(String(slide.theme)));
      assert.ok(typeof slide.headline === 'string' && slide.headline.length <= 200);
      assert.ok(Array.isArray(slide.keyPoints) && slide.keyPoints.length <= 10);
      if ('visualStyle' in slide) {
        assert.ok(
          ['original', 'cinematic', 'airy', 'dramatic', 'documentary', 'minimal_editorial'].includes(
            String(slide.visualStyle)
          )
        );
      }
      if ('preserveOriginalVisual' in slide) {
        assert.equal(typeof slide.preserveOriginalVisual, 'boolean');
      }
    };

    const validateTopic0Rule = (topic: Record<string, unknown>) => {
      const allowed = new Set([
        'id', 'order', 'title', 'scriptureReference', 'scriptureText',
        'supportingScriptures', 'targetMinutes', 'notes', 'slide',
        'slideHeadline', 'slideSubtitle', 'slideKeyPoints', 'slideVerse',
        'slideLayout', 'slideTheme', 'customBackgroundUrl', 'fontScale', 'completed',
      ]);
      for (const req of ['id', 'order', 'title', 'targetMinutes', 'notes']) {
        assert.ok(req in topic, `topic missing ${req}`);
      }
      for (const k of Object.keys(topic)) {
        assert.ok(allowed.has(k), `topic unexpected key ${k}`);
      }
      assert.ok(ID_REGEX.test(String(topic.id)));
      assert.ok(typeof topic.title === 'string' && topic.title.length >= 1 && topic.title.length <= 240);
      if (topic.slide) {
        validateSlideRule(topic.slide as Record<string, unknown>);
      }
    };

    const pptxWordSermon = {
      id: 'sermon-ai-1797791237845',
      title: 'A Esperança da Glória',
      theme: 'Cruzado PowerPoint + Word',
      mainPassage: 'Romanos 8:18-25',
      targetTotalMinutes: 40,
      createdAt: '2026-12-20',
      updatedAt: '2026-12-20T18:27:17.845Z',
      speakerNotes: 'Cruzado a partir de slides.pptx e mensagem.docx.',
      tags: ['PowerPoint + Word', 'PDF Imagens + Mensagem', 'PowerPoint IA'],
      folder: 'Pregação',
      subFolder: 'Culto',
      presentationAspect: '16:9' as const,
      presentationBackgroundMode: 'single' as const,
      presentationVisualStyle: 'original' as const,
      importAudit: {
        fileName: 'slides.pptx + mensagem.docx',
        fileFormat: 'pptx' as const,
        extractedCharacters: 4200,
        totalBibleVersesDetected: 4,
        totalBibleVersesPreserved: 4,
        reconciledCount: 4,
        verses: [{ reference: 'Romanos 8:18', text: 'Pois considero...' }],
      },
      topics: [
        {
          id: 'top-dualpdf-1797791237845-1',
          order: 1,
          title: '1. ABERTURA DO CULTO',
          scriptureReference: 'Romanos 8:18',
          scriptureText: 'Pois considero que os sofrimentos...',
          targetMinutes: 10,
          notes: ['Primeiro parágrafo do Word preservado.'],
          slide: {
            topicId: 'top-dualpdf-1797791237845-1',
            layout: 'hero' as const,
            theme: 'noir' as const,
            headline: '',
            keyPoints: [],
            scriptureReference: 'Romanos 8:18',
            scriptureText: 'Pois considero que os sofrimentos...',
            visualStyle: 'original' as const,
            preserveOriginalVisual: true,
            customBackgroundUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/slide1.jpg',
          },
          slideHeadline: '',
          slideKeyPoints: [],
          slideVerse: 'Romanos 8:18',
          slideLayout: 'hero' as const,
          slideTheme: 'noir' as const,
          customBackgroundUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/slide1.jpg',
          completed: false,
        },
      ],
    };

    const createdPayload = fitSermonPayloadToFirestoreLimit(
      sanitizeSermonForFirestore(pptxWordSermon, uid, { createdAt: ts1, updatedAt: ts1 })
    );
    assert.equal(
      evaluateSermonWrite({ uid, email_verified: true }, uid, 'sermon-ai-1797791237845', createdPayload, ts1 as unknown as number),
      'ALLOW'
    );
    validateTopic0Rule((createdPayload.topics as Record<string, unknown>[])[0]);
    assert.equal((createdPayload.importAudit as Record<string, unknown>).fileFormat, 'pptx');
    assert.equal(createdPayload.presentationVisualStyle, 'original');

    // Simulate subsequent update via extractMutableSermonUpdateFields & updateDoc merge
    const mutable = extractMutableSermonUpdateFields(
      fitSermonPayloadToFirestoreLimit(
        sanitizeSermonForFirestore(
          { ...pptxWordSermon, title: 'A Esperança da Glória (Editado)', updatedAt: '2026-12-20T18:28:00.000Z' },
          uid,
          { createdAt: ts2, updatedAt: ts2 }
        )
      )
    );
    const mergedAfterUpdate = { ...createdPayload, ...mutable };
    const allowedUpdateKeys = new Set([
      'title', 'theme', 'mainPassage', 'targetTotalMinutes',
      'dateUpdated', 'topics', 'speakerNotes', 'tags', 'folder',
      'subFolder', 'isFavorite', 'importAudit', 'presentationAspect',
      'presentationBackgroundMode', 'presentationVisualStyle', 'audioTrack',
      'audioTracks', 'preachedRecords', 'updatedAt',
    ]);
    for (const k of Object.keys(mutable)) {
      assert.ok(allowedUpdateKeys.has(k), `mutable update key ${k} must be permitted`);
    }
    assert.equal(mergedAfterUpdate.createdAt, createdPayload.createdAt);
    assert.equal(mergedAfterUpdate.dateCreated, createdPayload.dateCreated);
    assert.equal(
      evaluateSermonWrite(
        { uid, email_verified: true },
        uid,
        'sermon-ai-1797791237845',
        mergedAfterUpdate,
        ts2 as unknown as number,
        createdPayload
      ),
      'ALLOW'
    );
  });
});


