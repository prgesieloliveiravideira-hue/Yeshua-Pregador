import React from 'react';
import { AlertTriangle, CloudUpload, HardDrive, Music, Trash2, X } from 'lucide-react';

export type DriveConfirmAction =
  | {
      type: 'upload-backup';
      isOverwrite: boolean;
      existingModifiedAt?: string;
      sermonsCount: number;
      foldersCount: number;
      eventsCount: number;
      notesCount: number;
      backgroundsCount: number;
      pendingAudioUploads: Array<{ sermonId: string; sermonTitle: string; fileName: string }>;
    }
  | {
      type: 'upload-audio';
      sermonId: string;
      sermonTitle: string;
      fileName: string;
      trackIndex?: number;
      sizeBytes?: number;
    }
  | {
      type: 'delete-drive-file';
      fileId: string;
      fileName: string;
      isBackupJson: boolean;
    };

interface DriveConfirmModalProps {
  action: DriveConfirmAction | null;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DriveConfirmModal: React.FC<DriveConfirmModalProps> = ({
  action,
  isBusy,
  onCancel,
  onConfirm,
}) => {
  if (!action) return null;

  const isDelete = action.type === 'delete-drive-file';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-confirm-title"
      data-testid="drive-confirm-modal"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl shrink-0 ${
                isDelete
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  : 'bg-[#F5B700]/15 text-[#B8860B] dark:text-[#F5B700]'
              }`}
            >
              {isDelete ? (
                <Trash2 className="w-5 h-5" />
              ) : action.type === 'upload-audio' ? (
                <Music className="w-5 h-5" />
              ) : (
                <CloudUpload className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2
                id="drive-confirm-title"
                className="font-display text-base font-bold text-stone-900 dark:text-white"
              >
                {action.type === 'upload-backup' &&
                  (action.isOverwrite
                    ? 'Atualizar backup no Google Drive?'
                    : 'Salvar novo backup no Google Drive?')}
                {action.type === 'upload-audio' && 'Enviar áudio MP3 para o Google Drive?'}
                {action.type === 'delete-drive-file' && 'Excluir arquivo do Google Drive?'}
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                Pasta: YESHUA - Mensagens e Backup
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            aria-label="Fechar confirmação"
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-stone-700 dark:hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {action.type === 'upload-backup' && (
          <div className="space-y-2.5 text-xs text-stone-700 dark:text-slate-300 leading-relaxed">
            <p>
              {action.isOverwrite
                ? 'O arquivo "yeshua-sync-data.json" existente no seu Google Drive será atualizado com os dados atuais deste aparelho:'
                : 'Será criado o arquivo "yeshua-sync-data.json" dentro da pasta YESHUA no seu Google Drive com:'}
            </p>
            <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3 space-y-1 font-medium">
              <div className="flex items-center gap-2">
                <HardDrive className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                <span>
                  {action.sermonsCount} mensagens · {action.foldersCount} pastas ·{' '}
                  {action.eventsCount} eventos · {action.notesCount} anotações ·{' '}
                  {action.backgroundsCount} fundos
                </span>
              </div>
              {action.pendingAudioUploads.length > 0 && (
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                  <Music className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    + {action.pendingAudioUploads.length} arquivo(s) MP3 anexado(s) serão enviados para o Drive
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {action.type === 'upload-audio' && (
          <div className="space-y-2 text-xs text-stone-700 dark:text-slate-300 leading-relaxed">
            <p>
              O arquivo MP3 <strong>{action.fileName}</strong>
              {action.sizeBytes ? ` (${formatBytes(action.sizeBytes)})` : ''} vinculado à mensagem{' '}
              <strong>{action.sermonTitle}</strong> será salvo na pasta do aplicativo no seu Google
              Drive para tocar no PC e no tablet.
            </p>
          </div>
        )}

        {action.type === 'delete-drive-file' && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-50/70 dark:bg-rose-950/30 p-3 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              Tem certeza que deseja excluir permanentemente{' '}
              <strong>{action.fileName}</strong> do seu Google Drive?{' '}
              {action.isBackupJson
                ? 'Os dados locais deste aparelho continuarão salvos, mas a cópia na nuvem será removida.'
                : 'Esta ação remove o arquivo MP3 do Google Drive e não pode ser desfeita.'}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            data-testid="drive-confirm-submit-btn"
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
              isDelete
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-[#F5B700] hover:bg-[#E5A900] text-stone-950'
            }`}
          >
            {isBusy
              ? 'Processando...'
              : isDelete
              ? 'Excluir do Drive'
              : 'Confirmar e Enviar'}
          </button>
        </div>
      </div>
    </div>
  );
};
