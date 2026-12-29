import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FileUp,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Music,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import type { AppUiTheme } from '../types';
import type {
  LocalStorageHealth,
  RecoveryVaultEntry,
  SafetySnapshotEntry,
} from '../utils/localPersistence';
import type { DriveFileMeta, DriveWorkspaceInspection } from '../utils/googleDriveSync';
import {
  deleteFileFromVercelBlob,
  listUserVercelBlobFiles,
  type StorageUploadCategory,
  type StoredCloudFileItem,
  uploadFileToVercelBlob,
  VERCEL_BLOB_STORE_NAME,
} from '../utils/firebaseStorageSync';
import { formatReadableError } from '../utils/errorFormat';
import { EmailPasswordAuthForm } from './EmailPasswordAuthForm';
import { PWAInstallButton } from './PWAInstallButton';
import {
  isOutlineOnlyMode,
  type PulpitPresentationPrefs,
  setOutlineOnlyMode,
  updatePulpitPref,
} from '../utils/pulpitPreferences';

type SettingsSectionId =
  | 'cloud'
  | 'blob'
  | 'drive'
  | 'local'
  | 'vault'
  | 'install'
  | 'presentation'
  | 'appearance'
  | 'tools'
  | 'exit';

interface AccountViewProps {
  preacherName: string;
  onChangePreacherName: (name: string) => void;
  onExportBackup?: () => void;
  onImportBackupFile?: (file: File) => void | Promise<unknown>;
  backupFeedback?: { type: 'success' | 'error'; message: string } | null;
  uiTheme: AppUiTheme;
  onChangeUiTheme: (theme: AppUiTheme) => void;
  sermonsCount: number;
  foldersCount: number;
  eventsCount: number;
  notesCount: number;
  localHealth?: LocalStorageHealth;
  googleUser?: FirebaseUser | null;
  isCheckingAuth?: boolean;
  isSigningInGoogle?: boolean;
  hasDriveToken?: boolean;
  authNotice?: string | null;
  onSignInGoogle?: () => void;
  onSignInEmailPassword?: (params: { email: string; password: string }) => Promise<void>;
  onSignUpEmailPassword?: (params: {
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<void>;
  onSendPasswordReset?: (email: string) => Promise<void>;
  onSignOutGoogle?: () => void;
  driveInspection?: DriveWorkspaceInspection | null;
  isInspectingDrive?: boolean;
  isSyncingDrive?: boolean;
  driveError?: string | null;
  driveFeedback?: { type: 'success' | 'error'; message: string } | null;
  lastDriveSyncAt?: string | null;
  pendingLocalMp3Count?: number;
  onRefreshDrive?: () => void;
  onRequestUploadBackupToDrive?: () => void;
  onRestoreFromDrive?: () => void;
  onRequestDeleteDriveFile?: (file: DriveFileMeta, isBackupJson: boolean) => void;
  cloudSyncStatus?: 'idle' | 'syncing' | 'synced' | 'quota-paused';
  lastCloudSyncAt?: string | null;
  isSyncingCloudManual?: boolean;
  cloudSyncFeedback?: { type: 'success' | 'error'; message: string } | null;
  onSyncAndAlignNow?: () => void;
  onOpenProjector: () => void;
  onOpenTimer: () => void;
  onOpenImport: () => void;
  onOpenFlourish: () => void;
  onRequestCloseApp?: () => void;
  recoveryVaultEntries?: RecoveryVaultEntry[];
  safetySnapshots?: SafetySnapshotEntry[];
  onRestoreVaultEntry?: (vaultId: string) => void;
  onDeleteVaultEntry?: (vaultId: string) => void;
  onRestoreSafetySnapshot?: (snapshotId: string) => void;
  onCreateManualSafetySnapshot?: () => void;
  presentationPrefs?: PulpitPresentationPrefs;
  onChangePresentationPrefs?: (next: PulpitPresentationPrefs) => void;
}

function formatBytesReadable(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDateTimePt(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const GoogleGLogo: React.FC = () => (
  <svg
    version="1.1"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className="gsi-material-button-icon"
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
);

interface SettingsRowProps {
  id: SettingsSectionId;
  sectionTestId?: string;
  isOpen: boolean;
  onToggle: (id: SettingsSectionId) => void;
  icon: React.ReactNode;
  iconBoxClass?: string;
  title: string;
  subtitle: string;
  summary?: React.ReactNode;
  summaryClass?: string;
  hasAlert?: boolean;
  children: React.ReactNode;
}

const SettingsRow: React.FC<SettingsRowProps> = ({
  id,
  sectionTestId,
  isOpen,
  onToggle,
  icon,
  iconBoxClass = 'border-[#F5B700]/35 bg-[#FDF8EC] dark:bg-amber-500/10 text-[#B8860B] dark:text-[#F5B700]',
  title,
  subtitle,
  summary,
  summaryClass = 'text-stone-500 dark:text-slate-400',
  hasAlert = false,
  children,
}) => (
  <section data-testid={sectionTestId} className="transition-colors">
    <button
      type="button"
      data-testid={`settings-accordion-${id}`}
      aria-expanded={isOpen}
      aria-controls={`settings-panel-${id}`}
      onClick={() => onToggle(id)}
      className={`w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left transition-colors cursor-pointer ${
        isOpen
          ? 'bg-[#FAF8F4]/90 dark:bg-slate-800/45'
          : 'hover:bg-[#FAF8F4]/80 dark:hover:bg-slate-800/35'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${iconBoxClass}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-display text-sm font-bold text-stone-900 dark:text-white truncate leading-snug">
              {title}
            </h2>
            {hasAlert && !isOpen && (
              <span
                className="h-2 w-2 rounded-full bg-rose-500 shrink-0"
                aria-label="Atenção necessária"
              />
            )}
          </div>
          <p className="text-[11px] sm:text-xs text-stone-500 dark:text-slate-400 truncate leading-snug">
            {subtitle}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {summary && (
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold ${summaryClass}`}
          >
            {summary}
          </span>
        )}
        <ChevronDown
          className={`w-4 h-4 text-stone-400 dark:text-slate-500 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[#B8860B] dark:text-[#F5B700]' : ''
          }`}
          aria-hidden="true"
        />
      </div>
    </button>

    {isOpen && (
      <div
        id={`settings-panel-${id}`}
        role="region"
        aria-label={title}
        className="border-t border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4]/55 dark:bg-slate-900/30 px-4 sm:px-5 py-4 space-y-4"
      >
        {children}
      </div>
    )}
  </section>
);

export const AccountView: React.FC<AccountViewProps> = ({
  preacherName,
  onChangePreacherName,
  onExportBackup,
  onImportBackupFile,
  backupFeedback = null,
  uiTheme,
  onChangeUiTheme,
  sermonsCount,
  foldersCount,
  eventsCount,
  notesCount,
  localHealth,
  googleUser = null,
  isCheckingAuth = false,
  isSigningInGoogle = false,
  hasDriveToken = false,
  authNotice = null,
  onSignInGoogle,
  onSignInEmailPassword,
  onSignUpEmailPassword,
  onSendPasswordReset,
  onSignOutGoogle,
  driveInspection = null,
  isInspectingDrive = false,
  isSyncingDrive = false,
  driveError = null,
  driveFeedback = null,
  lastDriveSyncAt = null,
  pendingLocalMp3Count = 0,
  onRefreshDrive,
  onRequestUploadBackupToDrive,
  onRestoreFromDrive,
  onRequestDeleteDriveFile,
  cloudSyncStatus = 'idle',
  lastCloudSyncAt = null,
  isSyncingCloudManual = false,
  cloudSyncFeedback = null,
  onSyncAndAlignNow,
  onOpenProjector,
  onOpenTimer,
  onOpenImport,
  onOpenFlourish,
  onRequestCloseApp,
  recoveryVaultEntries = [],
  safetySnapshots = [],
  onRestoreVaultEntry,
  onDeleteVaultEntry,
  onRestoreSafetySnapshot,
  onCreateManualSafetySnapshot,
  presentationPrefs,
  onChangePresentationPrefs,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const storageFileInputRef = useRef<HTMLInputElement | null>(null);
  const [openSection, setOpenSection] = useState<SettingsSectionId | null>(null);
  const [storageFiles, setStorageFiles] = useState<StoredCloudFileItem[]>([]);
  const [isLoadingStorage, setIsLoadingStorage] = useState(false);
  const [storageUploadProgress, setStorageUploadProgress] = useState<number | null>(null);
  const [isUploadingStorage, setIsUploadingStorage] = useState(false);
  const [storageFeedback, setStorageFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [copiedFileId, setCopiedFileId] = useState<string | null>(null);

  const toggleSection = useCallback((id: SettingsSectionId) => {
    setOpenSection((prev) => (prev === id ? null : id));
  }, []);

  const loadStorageFiles = useCallback(async () => {
    if (!googleUser) {
      setStorageFiles([]);
      return;
    }
    setIsLoadingStorage(true);
    try {
      const files = await listUserVercelBlobFiles(googleUser.uid);
      setStorageFiles(files);
    } catch (err: unknown) {
      setStorageFeedback({
        type: 'error',
        message: formatReadableError(
          err,
          'Não foi possível listar seus arquivos no Vercel Blob.'
        ),
      });
    } finally {
      setIsLoadingStorage(false);
    }
  }, [googleUser]);

  useEffect(() => {
    if (!googleUser) {
      setStorageFiles([]);
      setStorageFeedback(null);
      return;
    }
    void loadStorageFiles();
  }, [googleUser, loadStorageFiles]);

  const handleStorageUploadSelected = async (file: File | undefined) => {
    if (!file || !googleUser) return;
    setStorageFeedback(null);
    setIsUploadingStorage(true);
    setStorageUploadProgress(0);
    try {
      const uploaded = await uploadFileToVercelBlob({
        uid: googleUser.uid,
        file,
        onProgress: (pct) => setStorageUploadProgress(pct),
      });
      setStorageFeedback({
        type: 'success',
        message: `Arquivo "${uploaded.fileName}" enviado com sucesso para o Vercel Blob.`,
      });
      await loadStorageFiles();
    } catch (err: unknown) {
      setStorageFeedback({
        type: 'error',
        message: formatReadableError(
          err,
          'Falha ao enviar arquivo para o Vercel Blob.'
        ),
      });
    } finally {
      setIsUploadingStorage(false);
      setStorageUploadProgress(null);
      if (storageFileInputRef.current) {
        storageFileInputRef.current.value = '';
      }
    }
  };

  const handleDeleteStorageFile = async (item: StoredCloudFileItem) => {
    if (!googleUser) return;
    setStorageFeedback(null);
    try {
      await deleteFileFromVercelBlob(item.url || item.fullPath, googleUser.uid);
      setStorageFiles((prev) => prev.filter((f) => f.id !== item.id));
      setStorageFeedback({
        type: 'success',
        message: `Arquivo "${item.name}" removido do Vercel Blob.`,
      });
    } catch (err: unknown) {
      setStorageFeedback({
        type: 'error',
        message: formatReadableError(
          err,
          'Não foi possível excluir o arquivo do Vercel Blob.'
        ),
      });
    }
  };

  const getCategoryLabel = (cat: StorageUploadCategory): string => {
    switch (cat) {
      case 'audio':
        return 'Áudio MP3';
      case 'backgrounds':
        return 'Imagem / Fundo';
      case 'documents':
        return 'Documento';
      default:
        return 'Arquivo';
    }
  };

  const cloudSummaryText = googleUser
    ? cloudSyncStatus === 'quota-paused'
      ? 'Nuvem em pausa'
      : cloudSyncStatus === 'syncing' || isSyncingCloudManual
      ? 'Sincronizando...'
      : 'Sincronizado'
    : 'Somente local';

  const cloudSummaryClass = googleUser
    ? cloudSyncStatus === 'quota-paused'
      ? 'text-amber-700 dark:text-amber-300'
      : cloudSyncStatus === 'syncing' || isSyncingCloudManual
      ? 'text-sky-700 dark:text-sky-300'
      : 'text-emerald-700 dark:text-emerald-400'
    : 'text-stone-500 dark:text-slate-400';

  const driveSummaryText =
    googleUser && hasDriveToken
      ? 'Conectado'
      : googleUser
      ? 'Opcional'
      : 'Desconectado';

  const driveSummaryClass =
    googleUser && hasDriveToken
      ? 'text-emerald-700 dark:text-emerald-400'
      : googleUser
      ? 'text-amber-700 dark:text-amber-300'
      : 'text-stone-500 dark:text-slate-400';

  const presentationSummaryText = (() => {
    if (!presentationPrefs) return '';
    if (isOutlineOnlyMode(presentationPrefs)) return 'Somente Esboço';
    const activeCount = [
      presentationPrefs.showClockAndTimer,
      presentationPrefs.showSlidePanel,
      presentationPrefs.showBibleControls,
    ].filter(Boolean).length;
    return activeCount === 3 ? 'Tudo ativo' : `${activeCount} de 3 ativos`;
  })();

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-6 sm:py-8 space-y-4">
      <div className="px-0.5">
        <h1 className="font-display text-2xl font-extrabold text-stone-900 dark:text-white">
          Ajustes
        </h1>
        <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400">
          Toque em um item para expandir e configurar
        </p>
      </div>

      <div
        data-testid="settings-accordion-list"
        className="overflow-hidden rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] shadow-sm divide-y divide-[#EFECE4] dark:divide-slate-800"
      >
        {/* 1. Conta Única & Nuvem */}
        <SettingsRow
          id="cloud"
          sectionTestId="unified-cloud-sync-card"
          isOpen={openSection === 'cloud'}
          onToggle={toggleSection}
          icon={
            googleUser?.photoURL ? (
              <img
                src={googleUser.photoURL}
                alt={googleUser.displayName || 'Conta conectada'}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-xl object-cover"
              />
            ) : googleUser ? (
              <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <CloudOff className="w-4 h-4" />
            )
          }
          iconBoxClass={
            googleUser?.photoURL
              ? 'border-[#F5B700]/55 overflow-hidden p-0'
              : googleUser
              ? 'border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400'
              : 'border-[#F5B700]/40 bg-[#FDF8EC] dark:bg-amber-500/10 text-[#B8860B] dark:text-[#F5B700]'
          }
          title={
            googleUser
              ? googleUser.displayName || googleUser.email || 'Conta Conectada'
              : 'Conta Única & Nuvem'
          }
          subtitle={
            googleUser
              ? googleUser.email || 'Sincronização ativa entre PC, tablet e celular'
              : 'Entre com E-mail e Senha ou Google para sincronizar'
          }
          summary={cloudSummaryText}
          summaryClass={cloudSummaryClass}
          hasAlert={Boolean(authNotice || cloudSyncFeedback?.type === 'error')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {googleUser ? (
              <span
                data-testid="cloud-sync-status-badge"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                  cloudSyncStatus === 'quota-paused'
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    : cloudSyncStatus === 'syncing' || isSyncingCloudManual
                    ? 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                    : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                }`}
                title={
                  lastCloudSyncAt
                    ? `Última sincronização na nuvem: ${formatDateTimePt(lastCloudSyncAt)}`
                    : 'Sincronização automática em tempo real'
                }
              >
                <RefreshCw
                  className={`w-3 h-3 shrink-0 ${
                    cloudSyncStatus === 'syncing' || isSyncingCloudManual ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {cloudSyncStatus === 'quota-paused'
                    ? 'Nuvem em pausa (salvo no aparelho)'
                    : cloudSyncStatus === 'syncing' || isSyncingCloudManual
                    ? 'Sincronizando nuvem...'
                    : 'Sincronizado em tempo real'}
                </span>
              </span>
            ) : (
              !isCheckingAuth && (
                <span
                  data-testid="cloud-sync-status-badge"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-stone-600 dark:text-slate-300"
                >
                  <CloudOff className="w-3.5 h-3.5 shrink-0" />
                  <span>Somente neste aparelho</span>
                </span>
              )
            )}
          </div>

          {!googleUser ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
                  <p className="font-semibold text-stone-800 dark:text-slate-100">
                    Acesse seu estoque na nuvem e arquivos no Vercel Blob:
                  </p>
                  <p>
                    Ao entrar com a mesma conta no PC, tablet ou celular, suas{' '}
                    <strong>{sermonsCount} mensagens atuais</strong>, pastas, fundos, áudios MP3 e agenda
                    ficam disponíveis em todos os aparelhos.
                  </p>
                </div>
                {onSignInGoogle && (
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    disabled={isSigningInGoogle || isCheckingAuth}
                    data-testid="google-signin-btn"
                    className="gsi-material-button shrink-0"
                  >
                    <div className="gsi-material-button-content-wrapper">
                      <GoogleGLogo />
                      <span>{isSigningInGoogle ? 'Conectando...' : 'Entrar com Google'}</span>
                    </div>
                  </button>
                )}
              </div>

              {onSignInEmailPassword && onSignUpEmailPassword && onSendPasswordReset && (
                <EmailPasswordAuthForm
                  variant="card"
                  isBusy={isSigningInGoogle || isCheckingAuth}
                  onSignInEmailPassword={onSignInEmailPassword}
                  onSignUpEmailPassword={onSignUpEmailPassword}
                  onSendPasswordReset={onSendPasswordReset}
                />
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 text-xs text-stone-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-stone-900 dark:text-white">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{sermonsCount} mensagem(ns) unificada(s) nesta conta</span>
                </div>
                <p className="text-[11px] text-stone-500 dark:text-slate-400">
                  Qualquer edição, criação ou exclusão feita aqui aparece automaticamente em todos os aparelhos logados com{' '}
                  <strong className="text-stone-700 dark:text-slate-200">
                    {googleUser.email || 'esta conta'}
                  </strong>
                  {lastCloudSyncAt
                    ? ` · Última sincronização: ${formatDateTimePt(lastCloudSyncAt)}`
                    : '.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onSyncAndAlignNow && (
                  <button
                    type="button"
                    onClick={onSyncAndAlignNow}
                    disabled={isSyncingCloudManual}
                    data-testid="cloud-sync-align-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-3.5 py-2 text-xs font-bold text-stone-950 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloudManual ? 'animate-spin' : ''}`} />
                    <span>
                      {isSyncingCloudManual ? 'Alinhando...' : 'Sincronizar & Alinhar Agora'}
                    </span>
                  </button>
                )}

                {onSignOutGoogle && (
                  <button
                    type="button"
                    onClick={onSignOutGoogle}
                    disabled={isSyncingDrive || isSyncingCloudManual}
                    data-testid="google-signout-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-600 dark:text-slate-300 hover:border-rose-400 hover:text-rose-600 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sair</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {authNotice && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200"
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{authNotice}</span>
              </span>
              {onSignInGoogle && (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1 text-[11px] font-bold text-white transition-colors"
                >
                  Tentar novamente
                </button>
              )}
            </div>
          )}

          {cloudSyncFeedback && (
            <div
              role="status"
              data-testid="cloud-sync-feedback"
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                cloudSyncFeedback.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
              }`}
            >
              {cloudSyncFeedback.message}
            </div>
          )}
        </SettingsRow>

        {/* 2. Arquivos na Nuvem (Vercel Blob) */}
        <SettingsRow
          id="blob"
          sectionTestId="firebase-storage-card"
          isOpen={openSection === 'blob'}
          onToggle={toggleSection}
          icon={<CloudUpload className="w-4 h-4" />}
          title="Arquivos na Nuvem (Vercel Blob)"
          subtitle="MP3s, fundos de slides e documentos em alta definição"
          summary={
            googleUser
              ? isLoadingStorage
                ? 'Carregando...'
                : `${storageFiles.length} arquivo${storageFiles.length === 1 ? '' : 's'}`
              : 'Login necessário'
          }
          hasAlert={storageFeedback?.type === 'error'}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-stone-500 dark:text-slate-400">
              Armazenamento público em <span className="font-mono">{VERCEL_BLOB_STORE_NAME}</span>
            </p>
            {googleUser && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={storageFileInputRef}
                  type="file"
                  accept=".mp3,audio/*,image/*,.pdf,.docx,.doc,.pptx,.txt"
                  data-testid="firebase-storage-upload-input"
                  className="hidden"
                  onChange={(e) => void handleStorageUploadSelected(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => void loadStorageFiles()}
                  disabled={isLoadingStorage || isUploadingStorage}
                  data-testid="firebase-storage-refresh-btn"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStorage ? 'animate-spin' : ''}`} />
                  <span>Atualizar</span>
                </button>
                <button
                  type="button"
                  onClick={() => storageFileInputRef.current?.click()}
                  disabled={isUploadingStorage}
                  data-testid="firebase-storage-upload-btn"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-3.5 py-2 text-xs font-bold text-stone-950 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isUploadingStorage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isUploadingStorage
                      ? `Enviando ${storageUploadProgress ?? 0}%`
                      : 'Enviar Arquivo'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {isUploadingStorage && storageUploadProgress !== null && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-stone-600 dark:text-slate-300">
                <span>Enviando para o Vercel Blob...</span>
                <span>{storageUploadProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-slate-800">
                <div
                  className="h-full bg-[#F5B700] transition-all duration-150"
                  style={{ width: `${storageUploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {!googleUser ? (
            <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3 text-xs text-stone-600 dark:text-slate-300">
              Entre com sua conta (E-mail/Senha ou Google) na opção &ldquo;Conta Única &amp; Nuvem&rdquo; para enviar e gerenciar seus MP3s, imagens de fundo e documentos no Vercel Blob.
            </div>
          ) : storageFiles.length > 0 ? (
            <ul
              data-testid="firebase-storage-file-list"
              className="divide-y divide-[#EFECE4] dark:divide-slate-800 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-950/60"
            >
              {storageFiles.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2.5 flex-1">
                    {item.category === 'audio' ? (
                      <Music className="w-4 h-4 text-[#D99B00] shrink-0" />
                    ) : item.category === 'backgrounds' ? (
                      <ImageIcon className="w-4 h-4 text-sky-500 shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-stone-800 dark:text-slate-100">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-slate-400">
                        {getCategoryLabel(item.category)} · {formatBytesReadable(item.sizeBytes)}
                        {item.updatedAt ? ` · ${formatDateTimePt(item.updatedAt)}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(item.url);
                        setCopiedFileId(item.id);
                        setTimeout(
                          () => setCopiedFileId((prev) => (prev === item.id ? null : prev)),
                          1800
                        );
                      }}
                      title="Copiar link do arquivo"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] cursor-pointer"
                    >
                      {copiedFileId === item.id ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedFileId === item.id ? 'Copiado' : 'Link'}</span>
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir ${item.name}`}
                      className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 text-stone-500 hover:border-[#F5B700] hover:text-stone-900 dark:hover:text-white transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleDeleteStorageFile(item)}
                      aria-label={`Excluir ${item.name} do Vercel Blob`}
                      className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3 text-xs text-stone-500 dark:text-slate-400">
              {isLoadingStorage
                ? 'Carregando arquivos salvos no Vercel Blob...'
                : 'Nenhum arquivo enviado ao Vercel Blob ainda. MP3s anexados às pregações, imagens de fundo e documentos aparecerão aqui.'}
            </div>
          )}

          {storageFeedback && (
            <div
              role="status"
              data-testid="firebase-storage-feedback"
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                storageFeedback.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
              }`}
            >
              {storageFeedback.message}
            </div>
          )}
        </SettingsRow>

        {/* 3. Backup Extra no Google Drive */}
        <SettingsRow
          id="drive"
          sectionTestId="google-drive-sync-card"
          isOpen={openSection === 'drive'}
          onToggle={toggleSection}
          icon={<FolderOpen className="w-4 h-4" />}
          title="Backup Extra no Google Drive"
          subtitle="Cópias em JSON e MP3s opcionais na pasta YESHUA"
          summary={driveSummaryText}
          summaryClass={driveSummaryClass}
          hasAlert={Boolean(driveError || driveFeedback?.type === 'error')}
        >
          <div className="flex flex-wrap items-center gap-2">
            {googleUser && hasDriveToken && (
              <span
                data-testid="drive-status-badge"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Google Drive conectado</span>
              </span>
            )}
            {googleUser && !hasDriveToken && (
              <span
                data-testid="drive-status-badge"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Drive opcional desconectado</span>
              </span>
            )}
            {!googleUser && !isCheckingAuth && (
              <span
                data-testid="drive-status-badge"
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-stone-600 dark:text-slate-300"
              >
                <CloudOff className="w-3.5 h-3.5 shrink-0" />
                <span>Desconectado</span>
              </span>
            )}
          </div>

          {googleUser && !hasDriveToken && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/25 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs text-amber-900 dark:text-amber-200 max-w-xl">
                <p className="font-bold">
                  Permissão opcional do Google Drive para backups manuais e MP3
                </p>
                <p className="opacity-90">
                  Suas mensagens já estão sincronizando em tempo real na sua conta única. Conecte o Google Drive apenas se quiser enviar arquivos MP3 ou salvar cópias manuais extras.
                </p>
              </div>
              {onSignInGoogle && (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  disabled={isSigningInGoogle}
                  data-testid="google-reconnect-btn"
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <GoogleGLogo />
                    <span>{isSigningInGoogle ? 'Conectando...' : 'Conectar Google Drive'}</span>
                  </div>
                </button>
              )}
            </div>
          )}

          {googleUser && hasDriveToken && (
            <div className="space-y-3.5">
              {isInspectingDrive && !driveInspection ? (
                <div
                  data-testid="drive-loading-skeleton"
                  className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-4 space-y-2 animate-pulse"
                >
                  <div className="h-3.5 w-48 rounded bg-stone-200 dark:bg-slate-700" />
                  <div className="h-3 w-72 rounded bg-stone-200/80 dark:bg-slate-800" />
                </div>
              ) : (
                <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs">
                      <FolderOpen className="w-4 h-4 text-[#D99B00] shrink-0" />
                      <div>
                        <span className="font-bold text-stone-900 dark:text-white">
                          {driveInspection?.folderName || 'YESHUA - Mensagens e Backup'}
                        </span>
                        <span className="block text-[11px] text-stone-500 dark:text-slate-400">
                          {driveInspection?.backupFile
                            ? `Último backup no Drive: ${formatDateTimePt(
                                driveInspection.backupFile.modifiedTime
                              )} (${formatBytesReadable(driveInspection.backupFile.sizeBytes)})`
                            : 'Nenhum backup enviado para esta pasta ainda.'}
                        </span>
                        {lastDriveSyncAt && (
                          <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                            Último backup manual neste aparelho: {formatDateTimePt(lastDriveSyncAt)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onRefreshDrive && (
                        <button
                          type="button"
                          onClick={onRefreshDrive}
                          disabled={isInspectingDrive || isSyncingDrive}
                          aria-label="Atualizar status do Google Drive"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isInspectingDrive ? 'animate-spin' : ''}`}
                          />
                          <span>Atualizar</span>
                        </button>
                      )}

                      {onRestoreFromDrive && driveInspection?.backupFile && (
                        <button
                          type="button"
                          onClick={onRestoreFromDrive}
                          disabled={isSyncingDrive}
                          data-testid="drive-restore-btn"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          <CloudDownload className="w-3.5 h-3.5 text-[#D99B00]" />
                          <span>Baixar / Mesclar do Drive</span>
                        </button>
                      )}

                      {onRequestUploadBackupToDrive && (
                        <button
                          type="button"
                          onClick={onRequestUploadBackupToDrive}
                          disabled={isSyncingDrive}
                          data-testid="drive-save-backup-btn"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-3.5 py-2 text-xs font-bold text-stone-950 transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          <CloudUpload className="w-3.5 h-3.5" />
                          <span>
                            {isSyncingDrive
                              ? 'Enviando...'
                              : pendingLocalMp3Count > 0
                              ? `Salvar Cópia no Drive (+${pendingLocalMp3Count} MP3)`
                              : 'Salvar Cópia no Drive'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-[#E5E0D5] dark:border-slate-800 pt-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Music className="w-3.5 h-3.5 text-[#D99B00]" />
                        Áudios MP3 salvos no Google Drive ({driveInspection?.audioFiles.length || 0})
                      </span>
                      {driveInspection?.backupFile && onRequestDeleteDriveFile && (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestDeleteDriveFile(driveInspection.backupFile!, true)
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold normal-case tracking-normal text-stone-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remover backup JSON</span>
                        </button>
                      )}
                    </div>

                    {driveInspection && driveInspection.audioFiles.length > 0 ? (
                      <ul className="divide-y divide-[#EFECE4] dark:divide-slate-800 rounded-lg border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50">
                        {driveInspection.audioFiles.map((audioFile) => (
                          <li
                            key={audioFile.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <Music className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                              <span className="truncate font-medium text-stone-800 dark:text-slate-200">
                                {audioFile.name}
                              </span>
                              <span className="text-[11px] text-stone-400 shrink-0">
                                {formatBytesReadable(audioFile.sizeBytes)}
                              </span>
                            </div>
                            {onRequestDeleteDriveFile && (
                              <button
                                type="button"
                                onClick={() => onRequestDeleteDriveFile(audioFile, false)}
                                aria-label={`Excluir ${audioFile.name} do Google Drive`}
                                className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 transition-colors shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-stone-500 dark:text-slate-400">
                        Nenhum arquivo MP3 salvo no Google Drive ainda. Ao anexar um MP3 em uma mensagem, você pode enviá-lo aqui.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {!googleUser && (
            <p className="text-xs text-stone-600 dark:text-slate-300">
              Conecte sua conta Google em &ldquo;Conta Única &amp; Nuvem&rdquo; se desejar salvar cópias extras na pasta{' '}
              <strong>YESHUA - Mensagens e Backup</strong> do Google Drive.
            </p>
          )}

          {driveError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200"
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{driveError}</span>
              </span>
            </div>
          )}

          {driveFeedback && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                driveFeedback.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
              }`}
            >
              {driveFeedback.message}
            </div>
          )}
        </SettingsRow>

        {/* 4. Perfil, Dados Locais & Backup (.json) */}
        <SettingsRow
          id="local"
          isOpen={openSection === 'local'}
          onToggle={toggleSection}
          icon={<HardDrive className="w-4 h-4" />}
          title={preacherName.trim() ? preacherName.trim() : 'Dados Locais & Backup (.json)'}
          subtitle="Nome na tela inicial, IndexedDB offline e exportação manual"
          summary={`${sermonsCount} msgs`}
          hasAlert={backupFeedback?.type === 'error'}
        >
          <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label
              htmlFor="local-preacher-name"
              className="flex items-center gap-2 text-xs font-semibold text-stone-700 dark:text-slate-200 shrink-0"
            >
              <User className="w-3.5 h-3.5 text-[#D99B00]" />
              <span>Nome na tela inicial (opcional):</span>
            </label>
            <input
              id="local-preacher-name"
              type="text"
              value={preacherName}
              maxLength={50}
              onChange={(e) => onChangePreacherName(e.target.value)}
              placeholder="Ex: Pastor Gesiel"
              className="flex-1 sm:max-w-xs rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
            />
          </div>

          <div
            data-testid="account-local-summary"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3 text-xs"
          >
            <span className="flex items-center gap-2 font-medium text-stone-700 dark:text-slate-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {localHealth?.persisted ? 'Persistência garantida' : 'Salvo em IndexedDB'}
                {localHealth?.usageBytes !== null && localHealth?.usageBytes !== undefined
                  ? ` · Uso atual: ${formatBytesReadable(localHealth.usageBytes)}`
                  : ''}
              </span>
            </span>
            <span className="font-mono text-[11px] text-stone-500 dark:text-slate-400 tabular-nums">
              {sermonsCount} mensagens · {foldersCount} pastas · {eventsCount} eventos · {notesCount} anotações
            </span>
          </div>

          {(onExportBackup || onImportBackupFile) && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-xs font-bold text-stone-800 dark:text-slate-100">
                  Backup Manual em Arquivo (.json)
                </div>
                <p className="text-[11px] text-stone-500 dark:text-slate-400">
                  Baixe ou restaure um arquivo único com suas {sermonsCount} mensagens, pastas, agenda, fundos e anotações.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onExportBackup && (
                  <button
                    type="button"
                    data-testid="export-backup-btn"
                    onClick={onExportBackup}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-3.5 py-2 text-xs font-bold text-stone-950 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exportar Todas ({sermonsCount})</span>
                  </button>
                )}
                {onImportBackupFile && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          void onImportBackupFile(f);
                        }
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      data-testid="import-backup-btn"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-stone-800 dark:text-slate-200 hover:border-[#F5B700] transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#D99B00]" />
                      <span>Importar Backup</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {backupFeedback && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                backupFeedback.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
              }`}
            >
              {backupFeedback.message}
            </div>
          )}
        </SettingsRow>

        {/* 5. Cofre de Proteção Local & Recuperação */}
        <SettingsRow
          id="vault"
          sectionTestId="local-recovery-vault-card"
          isOpen={openSection === 'vault'}
          onToggle={toggleSection}
          icon={<Archive className="w-4 h-4" />}
          iconBoxClass="border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400"
          title="Cofre de Proteção & Recuperação"
          subtitle="Cópias automáticas e mensagens removidas protegidas neste aparelho"
          summary={`${recoveryVaultEntries.length} protegida${
            recoveryVaultEntries.length === 1 ? '' : 's'
          } · ${safetySnapshots.length} cópia${safetySnapshots.length === 1 ? '' : 's'}`}
          summaryClass="text-emerald-700 dark:text-emerald-400"
        >
          {onCreateManualSafetySnapshot && (
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="create-safety-snapshot-btn"
                onClick={onCreateManualSafetySnapshot}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Salvar Cópia Protegida</span>
              </button>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
              Mensagens Protegidas no Cofre ({recoveryVaultEntries.length})
            </div>

            {recoveryVaultEntries.length > 0 ? (
              <ul
                data-testid="recovery-vault-list"
                className="divide-y divide-[#EFECE4] dark:divide-slate-800 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-950/60"
              >
                {recoveryVaultEntries.slice(0, 15).map((entry) => {
                  const reasonLabel =
                    entry.reason === 'deleted'
                      ? 'Excluída manualmente'
                      : entry.reason === 'account-switch'
                      ? 'Troca de conta'
                      : entry.reason === 'cloud-conflict'
                      ? 'Protegida de conflito'
                      : 'Cópia pré-sincronização';
                  return (
                    <li
                      key={entry.vaultId}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold text-stone-900 dark:text-white">
                          {entry.sermon.title}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-slate-400">
                          {reasonLabel} · {entry.sermon.topics?.length || 0} tópicos · Salva em{' '}
                          {formatDateTimePt(entry.savedAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onRestoreVaultEntry && (
                          <button
                            type="button"
                            data-testid={`restore-vault-${entry.sermon.id}`}
                            onClick={() => onRestoreVaultEntry(entry.vaultId)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#F5B700] hover:bg-[#E5A900] px-2.5 py-1 text-[11px] font-bold text-stone-950 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restaurar</span>
                          </button>
                        )}
                        {onDeleteVaultEntry && (
                          <button
                            type="button"
                            onClick={() => onDeleteVaultEntry(entry.vaultId)}
                            aria-label={`Remover ${entry.sermon.title} do cofre`}
                            className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 px-3.5 py-2.5 text-xs text-stone-500 dark:text-slate-400">
                Nenhuma mensagem removida ou em conflito no cofre. Se alguma mensagem for apagada ou trocada, uma cópia fica aqui automaticamente.
              </div>
            )}
          </div>

          <div className="border-t border-[#EFECE4] dark:border-slate-800 pt-3 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
              Pontos de Restauração Automática ({safetySnapshots.length})
            </div>

            {safetySnapshots.length > 0 ? (
              <ul
                data-testid="safety-snapshots-list"
                className="divide-y divide-[#EFECE4] dark:divide-slate-800 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-950/60"
              >
                {safetySnapshots.map((snap) => {
                  const triggerLabel =
                    snap.trigger === 'manual'
                      ? 'Manual'
                      : snap.trigger === 'pre-sync'
                      ? 'Antes de sincronizar'
                      : snap.trigger === 'pre-delete'
                      ? 'Antes de excluir'
                      : 'Automática';
                  return (
                    <li
                      key={snap.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-stone-800 dark:text-slate-100">
                          {snap.sermonsCount} mensagem(ns) · {triggerLabel}
                        </div>
                        <div className="truncate text-[11px] text-stone-500 dark:text-slate-400">
                          {formatDateTimePt(new Date(snap.createdAt).toISOString())}
                          {snap.titlesPreview.length > 0
                            ? ` · ${snap.titlesPreview.join(', ')}`
                            : ''}
                        </div>
                      </div>
                      {onRestoreSafetySnapshot && (
                        <button
                          type="button"
                          data-testid={`restore-snapshot-${snap.id}`}
                          onClick={() => onRestoreSafetySnapshot(snap.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors cursor-pointer shrink-0"
                        >
                          <RotateCcw className="w-3 h-3 text-[#D99B00]" />
                          <span>Restaurar Cópia</span>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 px-3.5 py-2.5 text-xs text-stone-500 dark:text-slate-400">
                Os pontos de restauração são criados automaticamente ao salvar ou sincronizar suas mensagens.
              </div>
            )}
          </div>
        </SettingsRow>

        {/* 6. Modo Apresentação */}
        {presentationPrefs && onChangePresentationPrefs && (() => {
          const outlineOnly = isOutlineOnlyMode(presentationPrefs);
          return (
            <SettingsRow
              id="presentation"
              sectionTestId="account-presentation-mode-card"
              isOpen={openSection === 'presentation'}
              onToggle={toggleSection}
              icon={<Monitor className="w-4 h-4" />}
              title="Modo Apresentação"
              subtitle="Relógio, slide, Bíblia e esboço permanente no púlpito"
              summary={presentationSummaryText}
              summaryClass={
                outlineOnly
                  ? 'text-[#8C6413] dark:text-[#F5B700]'
                  : 'text-emerald-700 dark:text-emerald-400'
              }
            >
              <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3 sm:gap-4">
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed min-w-0 flex-1">
                  Escolha o que aparece na tela de apresentação. O esboço é permanente e o Telão continua projetando normalmente.
                </p>
                <button
                  type="button"
                  data-testid="account-pref-outline-only-btn"
                  onClick={() => onChangePresentationPrefs(setOutlineOnlyMode(!outlineOnly))}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors shrink-0 cursor-pointer ${
                    outlineOnly
                      ? 'bg-[#F5B700] text-stone-950 hover:bg-[#E5A900]'
                      : 'border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 text-stone-800 dark:text-slate-100 hover:border-[#F5B700]'
                  }`}
                >
                  {outlineOnly ? 'Mostrar Tudo' : 'Somente Esboço'}
                </button>
              </div>

              <div className="divide-y divide-[#EFECE4] dark:divide-slate-800 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-950/60">
                {(
                  [
                    {
                      key: 'showClockAndTimer',
                      label: 'Relógio e Cronômetro',
                      desc: 'Exibe o horário atual e o tempo da pregação no topo',
                      testId: 'account-pref-clock',
                    },
                    {
                      key: 'showSlidePanel',
                      label: 'Slide',
                      desc: 'Mostra a janela de prévia do slide e controles acima do esboço',
                      testId: 'account-pref-slide',
                    },
                    {
                      key: 'showBibleControls',
                      label: 'Opção da Bíblia',
                      desc: 'Exibe o rodapé da Bíblia, leitura rápida e botões de versículo',
                      testId: 'account-pref-bible',
                    },
                  ] as const
                ).map((item) => {
                  const enabled = presentationPrefs[item.key];
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-stone-900 dark:text-white">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-slate-400">
                          {item.desc}
                        </div>
                      </div>
                      <div className="inline-flex shrink-0 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-0.5 text-[11px] font-mono font-bold">
                        <button
                          type="button"
                          data-testid={`${item.testId}-on`}
                          aria-pressed={enabled}
                          onClick={() =>
                            onChangePresentationPrefs(
                              updatePulpitPref(presentationPrefs, item.key, true)
                            )
                          }
                          className={`rounded-md px-3 py-1 transition-colors cursor-pointer ${
                            enabled
                              ? 'bg-emerald-600 text-white'
                              : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                          }`}
                        >
                          ON
                        </button>
                        <button
                          type="button"
                          data-testid={`${item.testId}-off`}
                          aria-pressed={!enabled}
                          onClick={() =>
                            onChangePresentationPrefs(
                              updatePulpitPref(presentationPrefs, item.key, false)
                            )
                          }
                          className={`rounded-md px-3 py-1 transition-colors cursor-pointer ${
                            !enabled
                              ? 'bg-stone-800 text-white dark:bg-slate-200 dark:text-slate-950'
                              : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                          }`}
                        >
                          OFF
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-900 dark:text-white">
                      Esboço
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">
                      Única área permanente na tela de apresentação
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#F5B700]/45 bg-[#FDF8EC] dark:bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-[#8C6413] dark:text-amber-300">
                    <Lock className="w-3 h-3" />
                    <span>Permanente</span>
                  </span>
                </div>
              </div>
            </SettingsRow>
          );
        })()}

        {/* 7. Aparência do Aplicativo */}
        <SettingsRow
          id="appearance"
          isOpen={openSection === 'appearance'}
          onToggle={toggleSection}
          icon={uiTheme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          title="Aparência do Aplicativo"
          subtitle="Visual claro para estudo ou escuro para pouca luz"
          summary={uiTheme === 'dark' ? 'Modo Escuro' : 'Modo Claro'}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-stone-500 dark:text-slate-400">
              Escolha o tema que prefere usar neste aparelho.
            </p>
            <div className="inline-flex items-center gap-1 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => onChangeUiTheme('light')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  uiTheme === 'light'
                    ? 'bg-[#F5B700] text-stone-950'
                    : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Modo Claro</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeUiTheme('dark')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  uiTheme === 'dark'
                    ? 'bg-[#F5B700] text-stone-950'
                    : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Modo Escuro</span>
              </button>
            </div>
          </div>
        </SettingsRow>

        {/* 8. Instalar App / Atalho */}
        <SettingsRow
          id="install"
          sectionTestId="account-install-card"
          isOpen={openSection === 'install'}
          onToggle={toggleSection}
          icon={<Smartphone className="w-4 h-4" />}
          title="Instalar App / Criar Atalho"
          subtitle="Ícone na Área de Trabalho do PC ou tela inicial do celular"
          summary="PC · Tablet · Celular"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed min-w-0 flex-1">
              Crie um ícone próprio do YESHUA na Área de Trabalho do computador ou na tela inicial do celular e tablet para abrir em janela limpa mesmo sem internet.
            </p>
            <PWAInstallButton variant="card" />
          </div>
        </SettingsRow>

        {/* 9. Ferramentas do Púlpito & IA */}
        <SettingsRow
          id="tools"
          isOpen={openSection === 'tools'}
          onToggle={toggleSection}
          icon={<Sparkles className="w-4 h-4" />}
          title="Ferramentas do Púlpito & IA"
          subtitle="Cronômetro, Telão Público, Importar e Florescer Ideia"
          summary="4 atalhos"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenTimer}
              className="flex items-center gap-3 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3.5 text-left hover:border-[#F5B700] transition-colors cursor-pointer"
            >
              <Clock className="w-4 h-4 text-[#D99B00] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-stone-900 dark:text-white">
                  Cronômetro com Alerta por Cor
                </div>
                <div className="text-[11px] text-stone-500 dark:text-slate-400">
                  Controle o tempo e metas de púlpito
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenProjector}
              className="flex items-center gap-3 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3.5 text-left hover:border-[#F5B700] transition-colors cursor-pointer"
            >
              <Monitor className="w-4 h-4 text-[#D99B00] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-stone-900 dark:text-white">
                  Telão Público (Link, Código ou Bluetooth)
                </div>
                <div className="text-[11px] text-stone-500 dark:text-slate-400">
                  Conecte qualquer navegador ou TV
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenImport}
              className="flex items-center gap-3 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3.5 text-left hover:border-[#F5B700] transition-colors cursor-pointer"
            >
              <FileUp className="w-4 h-4 text-[#D99B00] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-stone-900 dark:text-white">
                  Importar Word / PDF com IA
                </div>
                <div className="text-[11px] text-stone-500 dark:text-slate-400">
                  Transforme esboços em tópicos e slides
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenFlourish}
              className="flex items-center gap-3 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3.5 text-left hover:border-[#F5B700] transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#D99B00] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-stone-900 dark:text-white">
                  Florescer uma Ideia (IA)
                </div>
                <div className="text-[11px] text-stone-500 dark:text-slate-400">
                  Crie esboços completos a partir de um tema
                </div>
              </div>
            </button>
          </div>
        </SettingsRow>

        {/* 10. Encerrar Aplicativo */}
        {onRequestCloseApp && (
          <SettingsRow
            id="exit"
            isOpen={openSection === 'exit'}
            onToggle={toggleSection}
            icon={<LogOut className="w-4 h-4" />}
            iconBoxClass="border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/25 text-rose-600 dark:text-rose-400"
            title="Encerrar Aplicativo"
            subtitle="Salvar tudo e sair com segurança"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-xs text-stone-500 dark:text-slate-400">
                Seus sermões, anotações e preferências ficam salvos antes de sair.
              </p>
              <button
                type="button"
                onClick={onRequestCloseApp}
                data-testid="account-close-app-btn"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/25 hover:bg-rose-100 dark:hover:bg-rose-950/45 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Fechar Aplicativo</span>
              </button>
            </div>
          </SettingsRow>
        )}
      </div>
    </div>
  );
};
