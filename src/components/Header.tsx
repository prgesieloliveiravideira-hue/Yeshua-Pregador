import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Folder,
  Home,
  MessageSquare,
  Moon,
  Settings,
  Sun,
  Trash2,
} from 'lucide-react';
import type { AppUiTheme } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { GoogleDriveSyncButton } from './GoogleDriveSyncButton';


export type ActiveTab =
  | 'home'
  | 'bible'
  | 'schedule'
  | 'sermons'
  | 'account'
  | 'pulpit'
  | 'projection'
  | 'notes';

export interface FolderHeaderConfig {
  folderName: string;
  onBack: () => void;
  onDeleteFolder?: () => void;
  canDelete?: boolean;
}

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  uiTheme: AppUiTheme;
  onChangeUiTheme: (theme: AppUiTheme) => void;
  preacherName?: string;
  folderHeader?: FolderHeaderConfig | null;
  googleAccountState?: {
    isSignedIn: boolean;
    hasDriveToken: boolean;
    isGoogleProvider?: boolean;
    photoUrl?: string | null;
    displayName?: string | null;
  };
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  uiTheme,
  onChangeUiTheme,
  preacherName,
  folderHeader = null,
  googleAccountState,
}) => {
  const cleanName = preacherName?.trim() || googleAccountState?.displayName?.trim();
  const initialLetter = cleanName ? cleanName.charAt(0).toUpperCase() : null;

  return (
    <>
      {/* Top Bar */}
      <header className="sticky top-0 z-40 w-full border-b border-[#E5E0D5] dark:border-slate-800 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-md transition-colors">
        {folderHeader ? (
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={folderHeader.onBack}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                aria-label="Voltar para pastas"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <Folder className="w-4 h-4 text-[#D99B00] shrink-0" />
                <span className="font-display text-sm sm:text-base font-bold text-stone-900 dark:text-white truncate">
                  {folderHeader.folderName}
                </span>
              </div>
            </div>

            {folderHeader.onDeleteFolder && folderHeader.canDelete && (
              <button
                type="button"
                onClick={folderHeader.onDeleteFolder}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors shrink-0"
                title={`Excluir pasta "${folderHeader.folderName}"`}
                aria-label={`Excluir pasta ${folderHeader.folderName}`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
            {/* Left: YESHUA brand emblem + wordmark */}
            <button
              type="button"
              onClick={() => onSelectTab('home')}
              className="flex items-center gap-2.5 text-left group cursor-pointer shrink-0"
              aria-label="Ir para o início"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1A1814] dark:bg-slate-800 text-white shadow-xs leading-none">
                <span className="font-display text-base font-extrabold tracking-tight text-[#F5B700]">
                  Y
                </span>
              </div>
              <span className="font-display text-base font-extrabold tracking-tight text-stone-900 dark:text-white whitespace-nowrap">
                YESHUA
              </span>
            </button>

            {/* Right: Install Shortcut + Light/Dark Pill Toggle + Google Drive & Account Shortcut */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <PWAInstallButton variant="header" />
              <GoogleDriveSyncButton />
              <div
                role="group"
                aria-label="Alternar tema claro ou escuro"
                className="inline-flex items-center rounded-full border border-[#E5E0D5] dark:border-slate-700 bg-[#F7F4EC] dark:bg-slate-900 p-0.5 shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => onChangeUiTheme('dark')}
                  data-testid="theme-dark-btn"
                  aria-label="Modo escuro"
                  aria-pressed={uiTheme === 'dark'}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-all ${
                    uiTheme === 'dark'
                      ? 'bg-[#F5B700] text-stone-950 shadow-xs'
                      : 'text-stone-400 hover:text-stone-700 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onChangeUiTheme('light')}
                  data-testid="theme-light-btn"
                  aria-label="Modo claro"
                  aria-pressed={uiTheme === 'light'}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-all ${
                    uiTheme === 'light'
                      ? 'bg-[#F5B700] text-stone-950 shadow-xs'
                      : 'text-stone-400 hover:text-stone-700 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => onSelectTab('account')}
                data-testid="header-account-btn"
                title={
                  googleAccountState?.isSignedIn
                    ? googleAccountState.isGoogleProvider === false
                      ? 'Conta conectada na nuvem · Abrir ajustes'
                      : googleAccountState.hasDriveToken
                      ? 'Conta e Drive conectados · Abrir ajustes'
                      : 'Conta Google conectada · Abrir ajustes'
                    : 'Entrar na conta, nuvem e backup'
                }
                aria-label="Abrir conta, arquivos na nuvem e backup"
                className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#F5B700]/60 bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 shadow-2xs hover:border-[#F5B700] transition-colors shrink-0"
              >
                <span className="flex h-full w-full items-center justify-center rounded-full overflow-hidden">
                  {googleAccountState?.photoUrl ? (
                    <img
                      src={googleAccountState.photoUrl}
                      alt={googleAccountState.displayName || 'Conta conectada'}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : initialLetter ? (
                    <span className="font-display text-xs font-extrabold text-amber-700 dark:text-amber-300">
                      {initialLetter}
                    </span>
                  ) : (
                    <Settings className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                  )}
                </span>
                {googleAccountState?.isSignedIn && (
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#0B0F17] ${
                      googleAccountState.hasDriveToken || googleAccountState.isGoogleProvider === false
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                    }`}
                  />
                )}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Fixed Bottom Navigation Bar (5 tabs) */}
      <nav
        aria-label="Navegação principal"
        className="fixed bottom-0 left-0 right-0 z-40 h-14 border-t border-[#E5E0D5] dark:border-slate-800 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-md transition-colors"
      >
        <div className="mx-auto grid h-full max-w-lg grid-cols-5 items-center px-2">
          <button
            type="button"
            onClick={() => onSelectTab('bible')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              activeTab === 'bible'
                ? 'text-[#D99B00] dark:text-[#F5B700] font-semibold'
                : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Bíblia</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('schedule')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              activeTab === 'schedule'
                ? 'text-[#D99B00] dark:text-[#F5B700] font-semibold'
                : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Calendar className="w-4 h-4 shrink-0" />
            <span>Agenda</span>
          </button>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => onSelectTab('home')}
              aria-label="Início"
              className={`-mt-5 flex h-12 w-12 items-center justify-center rounded-full border-4 border-white dark:border-[#0B0F17] shadow-md transition-all active:scale-95 ${
                activeTab === 'home'
                  ? 'bg-[#F5B700] text-stone-950'
                  : 'bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 ring-1 ring-[#E5E0D5] dark:ring-slate-700 hover:ring-[#F5B700]'
              }`}
            >
              <Home className="w-5 h-5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSelectTab('sermons')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              activeTab === 'sermons'
                ? 'text-[#D99B00] dark:text-[#F5B700] font-semibold'
                : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span>Mensagens</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('account')}
            className={`flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
              activeTab === 'account'
                ? 'text-[#D99B00] dark:text-[#F5B700] font-semibold'
                : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Ajustes</span>
          </button>
        </div>
      </nav>
    </>
  );
};
