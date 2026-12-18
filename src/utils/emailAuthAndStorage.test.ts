import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapFirebaseAuthError,
  validateEmailPasswordAuthForm,
} from './emailAuth.ts';
import {
  buildUserStoragePath,
  inferStorageCategoryFromFile,
  isFirebaseStorageUrl,
  mapFirebaseStorageError,
  sanitizeStorageFileName,
  validateStorageUploadFile,
} from './firebaseStorageSync.ts';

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

describe('firebaseStorageSync path sanitization, validation, and URL checks', () => {
  it('sanitizes filenames against traversal and special characters', () => {
    assert.equal(sanitizeStorageFileName('../../Música Culto (Ao Vivo).mp3'), 'Musica-Culto-Ao-Vivo.mp3');
    assert.equal(sanitizeStorageFileName('   '), 'arquivo');
  });

  it('builds user-scoped storage paths matching storage.rules', () => {
    const path = buildUserStoragePath('uid_123', 'audio', 'Fundo Oração.mp3', 'sermon-1');
    assert.match(path, /^users\/uid_123\/audio\/sermon-1-Fundo-Oracao\.mp3$/);
  });

  it('infers storage category accurately from file metadata', () => {
    assert.equal(
      inferStorageCategoryFromFile({ name: 'oracao.mp3', type: 'audio/mpeg' }),
      'audio'
    );
    assert.equal(
      inferStorageCategoryFromFile({ name: 'celta.webp', type: 'image/webp' }),
      'backgrounds'
    );
    assert.equal(
      inferStorageCategoryFromFile({ name: 'esboco.docx', type: '' }),
      'documents'
    );
  });

  it('rejects blocked executable/html files and oversized payloads', () => {
    const blocked = validateStorageUploadFile({
      name: 'payload.html',
      size: 1024,
      type: 'text/html',
    });
    assert.equal(blocked.ok, false);

    const tooBigBg = validateStorageUploadFile(
      {
        name: 'foto.png',
        size: 12 * 1024 * 1024,
        type: 'image/png',
      },
      'backgrounds'
    );
    assert.equal(tooBigBg.ok, false);

    const validMp3 = validateStorageUploadFile(
      {
        name: 'fundo.mp3',
        size: 2 * 1024 * 1024,
        type: 'audio/mpeg',
      },
      'audio'
    );
    assert.equal(validMp3.ok, true);
  });

  it('detects Firebase Storage URLs and maps storage error codes', () => {
    assert.equal(
      isFirebaseStorageUrl(
        'https://firebasestorage.googleapis.com/v0/b/studied-vortex-pbcxw.firebasestorage.app/o/users%2F123%2Faudio%2Ftest.mp3?alt=media'
      ),
      true
    );
    assert.equal(isFirebaseStorageUrl('data:image/jpeg;base64,abc'), false);
    assert.match(
      mapFirebaseStorageError({ code: 'storage/unauthorized' }),
      /Permissão negada no Firebase Storage/i
    );
  });
});
