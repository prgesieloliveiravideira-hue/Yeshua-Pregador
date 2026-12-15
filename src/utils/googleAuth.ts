import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth } from '../firebase';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account',
});

// In-memory only access token cache (never stored in localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export interface GoogleAuthSnapshot {
  user: User | null;
  accessToken: string | null;
  isCheckingAuth: boolean;
}

export function initGoogleAuth(
  onUpdate: (snapshot: GoogleAuthSnapshot) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedAccessToken) {
        onUpdate({ user, accessToken: cachedAccessToken, isCheckingAuth: false });
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onUpdate({ user, accessToken: null, isCheckingAuth: false });
      }
    } else {
      cachedAccessToken = null;
      onUpdate({ user: null, accessToken: null, isCheckingAuth: false });
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Não foi possível obter a permissão de acesso ao Google Drive. Tente novamente e aceite o acesso solicitado.'
      );
    }
    cachedAccessToken = credential.accessToken;
    return {
      user: result.user,
      accessToken: cachedAccessToken,
    };
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'O navegador bloqueou a janela de login do Google. Permita pop-ups para este site e tente novamente.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('O login com o Google foi cancelado antes da conclusão.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Este endereço ainda não está autorizado para login Google no projeto Firebase.'
      );
    }
    throw err instanceof Error
      ? err
      : new Error('Não foi possível conectar com sua conta Google.');
  } finally {
    isSigningIn = false;
  }
}

export function getCachedDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function invalidateCachedDriveAccessToken(): void {
  cachedAccessToken = null;
}

export async function logoutGoogleAccount(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}
