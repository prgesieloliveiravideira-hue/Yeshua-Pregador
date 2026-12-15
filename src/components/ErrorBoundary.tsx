import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getQuotaUpgradeUrl, isQuotaExceededError } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isQuota: false,
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const rawMsg = error instanceof Error ? error.message : String(error || 'Erro inesperado');
    return {
      hasError: true,
      errorMessage: rawMsg,
      isQuota: isQuotaExceededError(error),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Aplicação capturou erro crítico:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070A10] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl border border-rose-500/40 bg-[#0E131E] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-white">
                  {this.state.isQuota
                    ? 'Limite diário da sala pública atingido'
                    : 'Ocorreu um erro inesperado no aplicativo'}
                </h1>
                <p className="text-xs text-slate-400">
                  Suas mensagens locais permanecem salvas neste aparelho.
                </p>
              </div>
            </div>

            {this.state.isQuota ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200 space-y-2">
                <p>
                  A cota gratuita diária do Firestore foi excedida. Ela é renovada automaticamente no dia seguinte.
                </p>
                <a
                  href={getQuotaUpgradeUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-semibold text-amber-300 underline hover:text-amber-200"
                >
                  Ver detalhes da cota no Console Firebase
                </a>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs font-mono text-slate-300 break-words max-h-40 overflow-y-auto">
                {this.state.errorMessage}
              </div>
            )}

            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '', isQuota: false })}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Tentar novamente</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
