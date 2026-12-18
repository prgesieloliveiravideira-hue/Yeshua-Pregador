import {
  User,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../firebase';

export type EmailPasswordAuthMode = 'login' | 'signup' | 'reset';

export interface EmailPasswordFormInput {
  mode: EmailPasswordAuthMode;
  email: string;
  password: string;
  confirmPassword?: string;
  displayName?: string;
}

export type EmailPasswordValidationResult =
  | { ok: true; email: string; password: string; displayName: string }
  | { ok: false; error: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmailPasswordAuthForm(
  input: EmailPasswordFormInput
): EmailPasswordValidationResult {
  const email = String(input.email || '').trim();
  const password = String(input.password || '');
  const confirmPassword = String(input.confirmPassword || '');
  const displayName = String(input.displayName || '').trim().slice(0, 120);

  if (!email) {
    return { ok: false, error: 'Informe seu endereço de e-mail.' };
  }
  if (!EMAIL_PATTERN.test(email)) {
    return { ok: false, error: 'Informe um endereço de e-mail válido.' };
  }

  if (input.mode === 'reset') {
    return { ok: true, email, password: '', displayName };
  }

  if (!password) {
    return { ok: false, error: 'Informe sua senha.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'A senha deve ter no mínimo 6 caracteres.' };
  }

  if (input.mode === 'signup') {
    if (!confirmPassword) {
      return { ok: false, error: 'Confirme sua senha para concluir o cadastro.' };
    }
    if (password !== confirmPassword) {
      return { ok: false, error: 'As senhas digitadas não coincidem.' };
    }
  }

  return { ok: true, email, password, displayName };
}

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/email-already-in-use':
      return 'Este e-mail já está cadastrado. Use a aba Entrar para acessar sua conta.';
    case 'auth/invalid-email':
      return 'O endereço de e-mail informado não é válido.';
    case 'auth/weak-password':
      return 'A senha é muito fraca. Utilize pelo menos 6 caracteres.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'E-mail ou senha incorretos. Verifique seus dados e tente novamente.';
    case 'auth/user-disabled':
      return 'Esta conta foi desativada no Firebase Authentication.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.';
    case 'auth/operation-not-allowed':
      return 'O login por E-mail/Senha não está ativado neste projeto Firebase.';
    case 'auth/network-request-failed':
      return 'Sem conexão com a internet para autenticar agora.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela de login do Google. Permita pop-ups e tente novamente.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'O login com o Google foi cancelado antes da conclusão.';
    case 'auth/unauthorized-domain':
      return 'Este endereço ainda não está autorizado no Firebase Authentication (Authorized domains).';
    default:
      if (err instanceof Error && err.message.trim()) {
        return err.message;
      }
      return 'Não foi possível concluir a autenticação. Tente novamente.';
  }
}

export async function signUpWithEmailPassword(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ user: User }> {
  const validation = validateEmailPasswordAuthForm({
    mode: 'signup',
    email: params.email,
    password: params.password,
    confirmPassword: params.password,
    displayName: params.displayName,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      validation.email,
      validation.password
    );
    const desiredName =
      validation.displayName || validation.email.split('@')[0]?.slice(0, 120) || 'Pregador';
    if (desiredName && credential.user.displayName !== desiredName) {
      await updateProfile(credential.user, { displayName: desiredName }).catch(() => {});
    }
    return { user: credential.user };
  } catch (err: unknown) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function signInWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<{ user: User }> {
  const validation = validateEmailPasswordAuthForm({
    mode: 'login',
    email: params.email,
    password: params.password,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      validation.email,
      validation.password
    );
    return { user: credential.user };
  } catch (err: unknown) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function sendPasswordReset(emailRaw: string): Promise<void> {
  const validation = validateEmailPasswordAuthForm({
    mode: 'reset',
    email: emailRaw,
    password: '',
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  try {
    await sendPasswordResetEmail(auth, validation.email);
  } catch (err: unknown) {
    throw new Error(mapFirebaseAuthError(err));
  }
}
