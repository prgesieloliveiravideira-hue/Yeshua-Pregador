import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapFirebaseAuthError,
  validateEmailPasswordAuthForm,
} from './emailAuth.ts';
import {
  buildUserStoragePath,
  inferStorageCategoryFromFile,
  isCloudStorageUrl,
  isVercelBlobUnavailable,
  isVercelBlobUrl,
  mapStorageError,
  resetVercelBlobAvailability,
  sanitizeStorageFileName,
  uploadAudioFileWithFallback,
  validateStorageUploadFile,
} from './firebaseStorageSync.ts';
import { formatReadableError } from './errorFormat.ts';
import {
  isOwnedVercelBlobTarget,
  parseBearerToken,
  prepareDirectVercelBlobUpload,
} from '../../server/blobStorage.ts';

describe('emailAuth validation and error mapping', () => {
  it('validates login form inputs and trims email', () => {
    const emptyEmail = validateEmailPasswordAuthForm({
      mode: 'login',
      email: '   ',
      password: 'secret',
    });
    assert.equal(emptyEmail.ok, false);

    const badEmail = validateEmailPasswordAuthForm({
      mode: 'login',
      email: 'not-an-email',
      password: 'secret',
    });
    assert.equal(badEmail.ok, false);

    const shortPw = validateEmailPasswordAuthForm({
      mode: 'login',
      email: 'pastor@igreja.com',
      password: '123',
    });
    assert.equal(shortPw.ok, false);

    const okLogin = validateEmailPasswordAuthForm({
      mode: 'login',
      email: '  pastor@igreja.com  ',
      password: 'password123',
    });
    assert.equal(okLogin.ok, true);
    if (okLogin.ok) {
      assert.equal(okLogin.email, 'pastor@igreja.com');
    }
  });

  it('validates signup password confirmation and optional display name', () => {
    const mismatch = validateEmailPasswordAuthForm({
      mode: 'signup',
      email: 'pastor@igreja.com',
      password: 'password123',
      confirmPassword: 'password456',
      displayName: 'Pr. Gesiel',
    });
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) {
      assert.match(mismatch.error, /coincidem/i);
    }

    const okSignup = validateEmailPasswordAuthForm({
      mode: 'signup',
      email: 'pastor@igreja.com',
      password: 'password123',
      confirmPassword: 'password123',
      displayName: '  Pastor Gesiel  ',
    });
    assert.equal(okSignup.ok, true);
    if (okSignup.ok) {
      assert.equal(okSignup.displayName, 'Pastor Gesiel');
    }
  });

  it('validates password reset mode without requiring a password', () => {
    const resetRes = validateEmailPasswordAuthForm({
      mode: 'reset',
      email: 'pastor@igreja.com',
      password: '',
    });
    assert.equal(resetRes.ok, true);
  });

  it('maps Firebase Auth error codes into friendly Portuguese messages', () => {
    assert.match(
      mapFirebaseAuthError({ code: 'auth/email-already-in-use' }),
      /já está cadastrado/i
    );
    assert.match(
      mapFirebaseAuthError({ code: 'auth/invalid-credential' }),
      /incorretos/i
    );
    assert.match(
      mapFirebaseAuthError({ code: 'auth/weak-password' }),
      /6 caracteres/i
    );
  });
});

describe('formatReadableError (prevents [object Object] alerts)', () => {
  it('extracts message from Error, plain objects, nested errors, and falls back safely', () => {
    assert.equal(formatReadableError(new Error('Falha real')), 'Falha real');
    assert.equal(formatReadableError({ message: 'Erro de formato' }), 'Erro de formato');
    assert.equal(
      formatReadableError({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Arquivo muito grande' } }),
      'Arquivo muito grande'
    );
    assert.equal(
      formatReadableError({ code: 500, detail: 'Timeout' }),
      '{"code":500,"detail":"Timeout"}'
    );
    assert.equal(formatReadableError('[object Object]', 'Fallback seguro'), 'Fallback seguro');
    assert.equal(formatReadableError({}, 'Fallback seguro'), 'Fallback seguro');
    assert.equal(formatReadableError(null, 'Fallback seguro'), 'Fallback seguro');
  });
});

describe('Vercel Blob path sanitization, validation, ownership, and fallback', () => {
  it('sanitizes filenames against traversal and special characters', () => {
    assert.equal(sanitizeStorageFileName('../../Música Culto (Ao Vivo).mp3'), 'Musica-Culto-Ao-Vivo.mp3');
    assert.equal(sanitizeStorageFileName('   '), 'arquivo');
  });

  it('builds user-scoped storage paths', () => {
    const p = buildUserStoragePath('uid_123', 'audio', 'Fundo Oração.mp3', 'sermon-1');
    assert.match(p, /^users\/uid_123\/audio\/sermon-1-Fundo-Oracao\.mp3$/);
  });

  it('infers storage category accurately for audio, images, and .pptx/.docx documents', () => {
    assert.equal(
      inferStorageCategoryFromFile({ name: 'oracao.mp3', type: 'audio/mpeg' }),
      'audio'
    );
    assert.equal(
      inferStorageCategoryFromFile({ name: 'fundo.webp', type: 'image/webp' }),
      'backgrounds'
    );
    assert.equal(
      inferStorageCategoryFromFile({ name: 'esboco.docx', type: '' }),
      'documents'
    );
    assert.equal(
      inferStorageCategoryFromFile({ name: 'slides.pptx', type: '' }),
      'documents'
    );
  });

  it('rejects blocked executable/html/svg files and oversized payloads', () => {
    assert.equal(
      validateStorageUploadFile({ name: 'payload.html', size: 1024, type: 'text/html' }).ok,
      false
    );
    assert.equal(
      validateStorageUploadFile({ name: 'icon.svg', size: 1024, type: 'image/svg+xml' }).ok,
      false
    );
    assert.equal(
      validateStorageUploadFile({ name: 'foto.png', size: 12 * 1024 * 1024, type: 'image/png' }, 'backgrounds').ok,
      true
    );
    assert.equal(
      validateStorageUploadFile({ name: 'foto.png', size: 26 * 1024 * 1024, type: 'image/png' }, 'backgrounds').ok,
      false
    );
    assert.equal(
      validateStorageUploadFile({ name: 'fundo.mp3', size: 80 * 1024 * 1024, type: 'audio/mpeg' }, 'audio').ok,
      true
    );
    assert.equal(
      validateStorageUploadFile({ name: 'fundo.mp3', size: 110 * 1024 * 1024, type: 'audio/mpeg' }, 'audio').ok,
      false
    );
    assert.equal(
      validateStorageUploadFile({ name: 'pregacao-grande.pptx', size: 120 * 1024 * 1024 }, 'documents').ok,
      true
    );
    assert.equal(
      validateStorageUploadFile({ name: 'pregacao-enorme.pptx', size: 260 * 1024 * 1024 }, 'documents').ok,
      false
    );
    const prepared = prepareDirectVercelBlobUpload({
      uid: 'uid_123',
      fileName: '../77-Tirem-os-Meus-Ossos.pptx',
      fileSize: 120 * 1024 * 1024,
      category: 'documents',
    });
    assert.equal(prepared.ok, true);
    if (prepared.ok) {
      assert.match(prepared.pathname, /^users\/uid_123\/documents\/.*77-Tirem-os-Meus-Ossos\.pptx$/);
      assert.equal(
        prepared.contentType,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
      assert.equal(prepared.maxBytes, 250 * 1024 * 1024);
    }
    const blocked = prepareDirectVercelBlobUpload({
      uid: 'uid_123',
      fileName: 'mal.svg',
      fileSize: 1024,
      category: 'backgrounds',
    });
    assert.equal(blocked.ok, false);
  });

  it('detects Vercel Blob URLs and maps storage error messages', () => {
    const blobUrl =
      'https://yeshua-pregador-g3ps-blob.public.blob.vercel-storage.com/users/uid_123/audio/test.mp3';
    assert.equal(isVercelBlobUrl(blobUrl), true);
    assert.equal(isCloudStorageUrl(blobUrl), true);
    assert.equal(isVercelBlobUrl('https://evil.example.com/users/uid_123/audio/test.mp3'), false);
    assert.match(
      mapStorageError({ message: 'BLOB_READ_WRITE_TOKEN não configurado' }),
      /BLOB_READ_WRITE_TOKEN/i
    );
    assert.match(
      mapStorageError({ message: 'HTTP 401 Faça login' }),
      /Faça login/i
    );
  });

  it('enforces user ownership on Vercel Blob delete targets and parses bearer tokens', () => {
    assert.equal(
      parseBearerToken('Bearer abcdefghijklmnopqrstuvwxyz12345'),
      'abcdefghijklmnopqrstuvwxyz12345'
    );
    assert.equal(parseBearerToken('Basic short'), null);

    assert.equal(
      isOwnedVercelBlobTarget(
        'https://yeshua-pregador-g3ps-blob.public.blob.vercel-storage.com/users/uid_123/audio/test.mp3',
        'uid_123'
      ).ok,
      true
    );
    assert.equal(
      isOwnedVercelBlobTarget(
        'https://yeshua-pregador-g3ps-blob.public.blob.vercel-storage.com/users/other_user/audio/test.mp3',
        'uid_123'
      ).ok,
      false
    );
    assert.equal(
      isOwnedVercelBlobTarget('https://evil.example.com/users/uid_123/audio/test.mp3', 'uid_123').ok,
      false
    );
    assert.equal(isOwnedVercelBlobTarget('users/uid_123/../other/file.mp3', 'uid_123').ok, false);
  });

  it('falls back to /api/audio/upload when Vercel Blob is unavailable and skips it on subsequent uploads', async () => {
    resetVercelBlobAvailability();
    let blobCalls = 0;
    let serverCalls = 0;
    const dummyMp3 = new Blob(['ID3'], { type: 'audio/mpeg' });

    const fakeBlobUpload = async () => {
      blobCalls += 1;
      throw new Error('Armazenamento Vercel Blob não configurado (BLOB_READ_WRITE_TOKEN).');
    };
    const fakeFetch = (async () => {
      serverCalls += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          url: `/api/audio/aud-fallback-${serverCalls}.mp3`,
          fileName: 'louvor.mp3',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const first = await uploadAudioFileWithFallback({
      uid: 'uid-123',
      file: dummyMp3,
      fileName: 'louvor.mp3',
      contentType: 'audio/mpeg',
      blobUploadFn: fakeBlobUpload,
      fetchFn: fakeFetch,
    });
    assert.equal(first.source, 'server');
    assert.equal(first.url, '/api/audio/aud-fallback-1.mp3');
    assert.equal(blobCalls, 1);
    assert.equal(serverCalls, 1);
    assert.equal(isVercelBlobUnavailable(), true);

    const second = await uploadAudioFileWithFallback({
      uid: 'uid-123',
      file: dummyMp3,
      fileName: 'louvor2.mp3',
      contentType: 'audio/mpeg',
      blobUploadFn: fakeBlobUpload,
      fetchFn: fakeFetch,
    });
    assert.equal(second.source, 'server');
    assert.equal(second.url, '/api/audio/aud-fallback-2.mp3');
    assert.equal(blobCalls, 1);
    assert.equal(serverCalls, 2);
    resetVercelBlobAvailability();
  });
});
