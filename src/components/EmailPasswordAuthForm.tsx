import React, { useId, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  User as UserIcon,
} from 'lucide-react';
import {
  type EmailPasswordAuthMode,
  validateEmailPasswordAuthForm,
} from '../utils/emailAuth';

interface EmailPasswordAuthFormProps {
  variant?: 'gate' | 'card';
  isBusy?: boolean;
  onSignInEmailPassword: (params: { email: string; password: string }) => Promise<void>;
  onSignUpEmailPassword: (params: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
}

export const EmailPasswordAuthForm: React.FC<EmailPasswordAuthFormProps> = ({
  variant = 'gate',
  isBusy = false,
  onSignInEmailPassword,
  onSignUpEmailPassword,
  onSendPasswordReset,
}) => {
  const idPrefix = useId();
  const [mode, setMode] = useState<EmailPasswordAuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const busy = isBusy || submitting;

  const switchMode = (nextMode: EmailPasswordAuthMode) => {
    setMode(nextMode);
    setLocalError(null);
    setSuccessMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setLocalError(null);
    setSuccessMsg(null);

    const validation = validateEmailPasswordAuthForm({
      mode,
      email,
      password,
      confirmPassword,
      displayName,
    });
    if (!validation.ok) {
      setLocalError(validation.error);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'reset') {
        await onSendPasswordReset(validation.email);
        setSuccessMsg(
          `Enviamos um link de redefinição de senha para ${validation.email}. Verifique sua caixa de entrada ou spam.`
        );
      } else if (mode === 'signup') {
        await onSignUpEmailPassword({
          email: validation.email,
          password: validation.password,
          displayName: validation.displayName || undefined,
        });
      } else {
        await onSignInEmailPassword({
          email: validation.email,
          password: validation.password,
        });
      }
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error ? err.message : 'Não foi possível autenticar com E-mail e Senha.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isGate = variant === 'gate';

  return (
    <div
      data-testid={`email-password-auth-form-${variant}`}
      className={
        isGate
          ? 'w-full text-left space-y-3.5'
          : 'w-full rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50 p-4 space-y-3.5 text-left'
      }
    >
      {/* Mode selector tabs */}
      {mode !== 'reset' ? (
        <div
          role="tablist"
          aria-label="Modo de acesso por e-mail"
          className="grid grid-cols-2 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#F7F4EC] dark:bg-slate-900 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            data-testid="email-auth-tab-login"
            onClick={() => switchMode('login')}
            className={`rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              mode === 'login'
                ? 'bg-[#F5B700] text-stone-950 shadow-2xs'
                : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            data-testid="email-auth-tab-signup"
            onClick={() => switchMode('signup')}
            className={`rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer ${
              mode === 'signup'
                ? 'bg-[#F5B700] text-stone-950 shadow-2xs'
                : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            Criar Conta
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 pb-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800 dark:text-slate-100">
            <KeyRound className="w-3.5 h-3.5 text-[#D99B00]" />
            <span>Redefinir senha</span>
          </div>
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="text-xs font-semibold text-[#B8860B] dark:text-[#F5B700] hover:underline cursor-pointer"
          >
            Voltar ao login
          </button>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-2.5">
        {mode === 'signup' && (
          <div>
            <label
              htmlFor={`${idPrefix}-name`}
              className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300 mb-1"
            >
              Nome do Pregador (opcional)
            </label>
            <div className="relative">
              <UserIcon className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id={`${idPrefix}-name`}
                data-testid="email-auth-name-input"
                type="text"
                autoComplete="name"
                value={displayName}
                maxLength={120}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ex: Pastor Gesiel"
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-stone-900 dark:text-white placeholder:text-stone-400 focus:border-[#F5B700] focus:outline-none"
              />
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor={`${idPrefix}-email`}
            className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300 mb-1"
          >
            E-mail
          </label>
          <div className="relative">
            <Mail className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id={`${idPrefix}-email`}
              data-testid="email-auth-email-input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-stone-900 dark:text-white placeholder:text-stone-400 focus:border-[#F5B700] focus:outline-none"
            />
          </div>
        </div>

        {mode !== 'reset' && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor={`${idPrefix}-password`}
                className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300"
              >
                Senha
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  data-testid="email-auth-forgot-btn"
                  onClick={() => switchMode('reset')}
                  className="text-[11px] font-semibold text-[#B8860B] dark:text-[#F5B700] hover:underline cursor-pointer"
                >
                  Esqueci minha senha
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id={`${idPrefix}-password`}
                data-testid="email-auth-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-9 py-2 text-xs text-stone-900 dark:text-white placeholder:text-stone-400 focus:border-[#F5B700] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}

        {mode === 'signup' && (
          <div>
            <label
              htmlFor={`${idPrefix}-confirm-password`}
              className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300 mb-1"
            >
              Confirmar senha
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id={`${idPrefix}-confirm-password`}
                data-testid="email-auth-confirm-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Digite a senha novamente"
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-stone-900 dark:text-white placeholder:text-stone-400 focus:border-[#F5B700] focus:outline-none"
              />
            </div>
          </div>
        )}

        {localError && (
          <div
            role="alert"
            data-testid="email-auth-error"
            className="flex items-start gap-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{localError}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            data-testid="email-auth-success"
            className="flex items-start gap-2 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          data-testid="email-auth-submit-btn"
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2.5 text-xs font-bold text-stone-950 shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
        >
          {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>
            {mode === 'signup'
              ? submitting
                ? 'Criando conta...'
                : 'Criar Conta e Entrar'
              : mode === 'reset'
              ? submitting
                ? 'Enviando e-mail...'
                : 'Enviar link de redefinição'
              : submitting
              ? 'Entrando...'
              : 'Entrar com E-mail e Senha'}
          </span>
        </button>
      </form>
    </div>
  );
};
