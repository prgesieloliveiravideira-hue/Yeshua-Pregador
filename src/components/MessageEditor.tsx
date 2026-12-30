import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Edit2,
  Sparkles,
  Presentation,
  Play,
  Pause,
  Clock,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Check,
  FileUp,
  ShieldCheck,
  Loader2,
  AlertCircle,
  Tv,
  Search,
  Folder,
  FolderPlus,
  Star,
  ArrowDownCircle,
  MoreVertical,
  ArrowLeft,
  FolderOpen,
  Palette,
  Minus,
  FileImage,
  Music,
  Volume2,
  VolumeX,
  Repeat,
  Cloud,
  CalendarCheck,
  MapPin,
  Church,
  HardDrive,
  Download,
  Share2,
  Maximize2,
  GripVertical,
} from 'lucide-react';
import {
  type DropPosition,
  type RowMenuPlacement,
  computeRowMenuPlacement,
  loadSavedSermonOrder,
  reorderSermonIds,
  saveSermonOrder,
  sortSermonsByOrder,
} from '../utils/sermonOrdering';
import { apiUrl } from '../utils/apiConfig';
import {
  BibleVersion,
  Sermon,
  SermonAudioTrack,
  SermonPreachedRecord,
  SermonSlide,
  SermonTopic,
  SlideBackgroundAsset,
  SlideLayoutType,
  SlideTheme,
} from '../types';
import {
  parseRichInlineStyledRuns,
  stripFormattingMarkers,
} from '../utils/sermonFormatting';
import {
  getSlideLayoutLabel,
  mergeSlidesIntoTopics,
  resolveTopicSlide,
  shiftTopicNoteLine,
  shiftTopicPrimaryScripture,
  shiftTopicSupportingScripture,
} from '../utils/slideUtils';
import { clampSlideFontScale } from '../utils/versePagination';
import {
  DEFAULT_AUDIO_VOLUME,
  MAX_MP3_TRACKS_PER_SERMON,
  MAX_MP3_UPLOAD_BYTES,
  addSermonAudioTrack,
  adjustAudioVolume,
  buildAudioFieldsUpdate,
  clampAudioVolume,
  evaluateAudioTrackSwitch,
  formatAudioVolumePercent,
  getSermonAudioTracks,
  isValidMp3FileMeta,
  removeSermonAudioTrackAt,
  updateSermonAudioTrackAt,
} from '../utils/audioSync';
import type { AudioSwitchEvaluation } from '../utils/audioSync';
import { loadAudioBlobLocally, saveAudioBlobLocally } from '../utils/localPersistence';
import { auth } from '../firebase';
import { uploadAudioFileWithFallback } from '../utils/firebaseStorageSync';
import { fetchBibleChapter } from '../utils/bibleClient';
import { parseScriptureReference } from '../data/bibleData';
import { SlideCanvas } from './SlideCanvas';
import { SlideStyleModal } from './SlideStyleModal';
import { PreachedRecordsModal } from './PreachedRecordsModal';
import { RichNotesEditor } from './RichNotesEditor';
import { SwitchMp3ConfirmModal } from './SwitchMp3ConfirmModal';
import type { WizardStartMode } from './AiPresentationWizardModal';
import type { FolderHeaderConfig } from './Header';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';

export type MessagesScreenView = 'folders' | 'folder' | 'favorites' | 'editor';

interface MessageEditorProps {
  sermons: Sermon[];
  folders: string[];
  preachingThemes: string[];
  activeSermonId: string;
  screenView: MessagesScreenView;
  selectedFolder: string;
  selectedPreachingTheme: string | null;
  onChangeScreenView: (view: MessagesScreenView) => void;
  onSelectFolder: (folderName: string) => void;
  onSelectPreachingTheme: (themeName: string | null) => void;
  onCreateFolder: (folderName: string) => void;
  onDeleteFolder: (folderName: string) => void;
  onCreatePreachingTheme: (themeName: string) => void;
  onDeletePreachingTheme: (themeName: string) => void;
  onSelectSermon: (id: string) => void;
  onUpdateSermon: (sermon: Sermon) => void;
  onCreateSermon: (folderName?: string, subFolderName?: string) => string;
  onDeleteSermon: (id: string) => void;
  onToggleFavoriteSermon: (id: string) => void;
  onMoveSermonToFolder: (id: string, folderName: string) => void;
  onMoveSermonToSubFolder: (id: string, subFolderName: string) => void;
  onReorderSermons?: (orderedIds: string[]) => void;
  onEnterPulpitWithSermon: (sermon: Sermon) => void;
  onOpenFlourish: () => void;
  onOpenImport: () => void;
  onOpenProjection: () => void;
  onOpenSlideFullscreen?: (topicIndex: number) => void;
  onOpenAiPresentationWizard?: (source?: WizardStartMode) => void;
  onOpenBibleForTopic: (topic: SermonTopic) => void;
  onUpdateFolderHeader?: (cfg: FolderHeaderConfig | null) => void;
  bibleVersion?: BibleVersion;
  slideTheme?: SlideTheme;
  backgroundAssets?: SlideBackgroundAsset[];
  onAddBackgroundAssets?: (assets: SlideBackgroundAsset[]) => void;
  onRenameBackgroundAsset?: (id: string, name: string) => void;
  onDeleteBackgroundAsset?: (id: string) => void;
  hasDriveToken?: boolean;
  onRequestUploadAudioToDrive?: (sermon: Sermon, trackIndex?: number) => void;
  onEnsurePlayableAudioUrl?: (
    track: NonNullable<Sermon['audioTrack']>,
    sermonId: string,
    trackIndex?: number
  ) => Promise<string>;
  onExportSingleSermonBackup?: (sermon: Sermon) => {
    ok: boolean;
    fileName?: string;
    message: string;
  };
  onShareSingleSermonBackup?: (sermon: Sermon) => Promise<{
    ok: boolean;
    fileName?: string;
    message: string;
  }>;
  onImportBackupFile?: (file: File) => Promise<{
    ok: boolean;
    message: string;
    scope?: 'full' | 'single-sermon';
    importedSermonId?: string;
  }>;
}

function downloadSermonOutlineTxt(sermon: Sermon) {
  const lines: string[] = [
    sermon.title.toUpperCase(),
    sermon.theme ? `Tema: ${sermon.theme}` : '',
    sermon.mainPassage ? `Passagem Base: ${sermon.mainPassage}` : '',
    `Duração Prevista: ${sermon.targetTotalMinutes} min`,
    '',
    '========================================',
    '',
  ];

  for (const topic of sermon.topics) {
    lines.push(`${topic.title} (${topic.targetMinutes} min)`);
    if (topic.scriptureReference) {
      lines.push(`Texto: ${topic.scriptureReference}`);
    }
    if (topic.scriptureText) {
      lines.push(`"${topic.scriptureText}"`);
    }
    for (const note of topic.notes || []) {
      lines.push(`• ${stripFormattingMarkers(note)}`);
    }
    lines.push('');
  }

  const blob = new Blob([lines.filter((l) => l !== undefined).join('\n')], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName =
    sermon.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'esboco';
  a.href = url;
  a.download = `${safeName}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const MessageEditor: React.FC<MessageEditorProps> = ({
  sermons,
  folders,
  preachingThemes,
  activeSermonId,
  screenView,
  selectedFolder,
  selectedPreachingTheme,
  onChangeScreenView,
  onSelectFolder,
  onSelectPreachingTheme,
  onCreateFolder,
  onDeleteFolder,
  onCreatePreachingTheme,
  onDeletePreachingTheme,
  onSelectSermon,
  onUpdateSermon,
  onCreateSermon,
  onDeleteSermon,
  onToggleFavoriteSermon,
  onMoveSermonToFolder,
  onMoveSermonToSubFolder,
  onReorderSermons,
  onEnterPulpitWithSermon,
  onOpenFlourish,
  onOpenImport,
  onOpenProjection,
  onOpenSlideFullscreen,
  onOpenAiPresentationWizard,
  onOpenBibleForTopic,
  onUpdateFolderHeader,
  bibleVersion = 'NVI',
  slideTheme = 'noir',
  backgroundAssets = [],
  onAddBackgroundAssets,
  onRenameBackgroundAsset,
  onDeleteBackgroundAsset,
  hasDriveToken = false,
  onRequestUploadAudioToDrive,
  onEnsurePlayableAudioUrl,
  onExportSingleSermonBackup,
  onShareSingleSermonBackup,
  onImportBackupFile,
}) => {
  const activeSermon = sermons.find((s) => s.id === activeSermonId) || sermons[0];
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [resolvingScriptureTopicId, setResolvingScriptureTopicId] = useState<string | null>(null);
  const [scriptureLookupError, setScriptureLookupError] = useState<string | null>(null);
  const [isGeneratingSlides, setIsGeneratingSlides] = useState(false);
  const [slideGenError, setSlideGenError] = useState<string | null>(null);
  const [slideGenSuccess, setSlideGenSuccess] = useState<string | null>(null);
  const [expandedSlideTopicIds, setExpandedSlideTopicIds] = useState<Record<string, boolean>>({});
  const [styleModalTopicIndex, setStyleModalTopicIndex] = useState<number | null>(null);
  const [isUploadingAudio, setIsUploadingAudio] = useState(false);
  const [audioUploadProgress, setAudioUploadProgress] = useState<number | null>(null);
  const [audioUploadError, setAudioUploadError] = useState<string | null>(null);
  const [previewPlayingIndex, setPreviewPlayingIndex] = useState<number | null>(null);
  const [pendingPreviewSwitch, setPendingPreviewSwitch] = useState<
    Extract<AudioSwitchEvaluation, { action: 'confirm-switch' }> | null
  >(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const audioReplaceIndexRef = useRef<number | null>(null);

  // Folder & List controls
  const [folderSearchQuery, setFolderSearchQuery] = useState('');
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [rowMenuPlacement, setRowMenuPlacement] = useState<RowMenuPlacement>({
    placement: 'down',
    maxHeightPx: 360,
  });
  const [customSermonOrder, setCustomSermonOrder] = useState<string[]>(() =>
    loadSavedSermonOrder()
  );
  const [draggingSermonId, setDraggingSermonId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: DropPosition;
  } | null>(null);
  const suppressClickAfterDragRef = useRef(false);
  const openRowMenuContainerRef = useRef<HTMLDivElement | null>(null);
  const [confirmDeleteSermonId, setConfirmDeleteSermonId] = useState<string | null>(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState(false);
  const [confirmDeleteThemeFolder, setConfirmDeleteThemeFolder] = useState(false);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isCreatingThemeFolder, setIsCreatingThemeFolder] = useState(false);
  const [newThemeFolderName, setNewThemeFolderName] = useState('');

  // Preached records ("Já Ministrei") states
  const [isPreachedModalOpen, setIsPreachedModalOpen] = useState(false);
  const [modalSermon, setModalSermon] = useState<Sermon | null>(null);

  useEffect(() => {
    if (!openRowMenuId) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        openRowMenuContainerRef.current &&
        !openRowMenuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenRowMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenRowMenuId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openRowMenuId]);

  useBackButtonHandler(showAddMenu, () => setShowAddMenu(false));
  useBackButtonHandler(openRowMenuId !== null, () => setOpenRowMenuId(null));
  useBackButtonHandler(isCreatingFolder, () => setIsCreatingFolder(false));
  useBackButtonHandler(isCreatingThemeFolder, () => setIsCreatingThemeFolder(false));
  useBackButtonHandler(confirmDeleteFolder, () => setConfirmDeleteFolder(false));
  useBackButtonHandler(confirmDeleteThemeFolder, () => setConfirmDeleteThemeFolder(false));
  useBackButtonHandler(confirmDeleteSermonId !== null, () => setConfirmDeleteSermonId(null));
  useBackButtonHandler(isPreachedModalOpen, () => {
    setIsPreachedModalOpen(false);
    setModalSermon(null);
  });
  useBackButtonHandler(styleModalTopicIndex !== null, () => setStyleModalTopicIndex(null));

  // Inline editor state for active sermon
  const [isInlineAddingPreached, setIsInlineAddingPreached] = useState(false);
  const [inlineEditingPreachedId, setInlineEditingPreachedId] = useState<string | null>(null);
  const [inlinePreachedDate, setInlinePreachedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [inlinePreachedNotes, setInlinePreachedNotes] = useState('');

  // Individual sermon backup & .json restore state
  const backupImportInputRef = useRef<HTMLInputElement | null>(null);
  const [sermonBackupNotice, setSermonBackupNotice] = useState<{
    type: 'success' | 'error';
    message: string;
    sermonId?: string;
  } | null>(null);

  const canShareSingleBackup =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleExportIndividualBackup = (targetSermon: Sermon) => {
    if (!onExportSingleSermonBackup) return;
    const res = onExportSingleSermonBackup(targetSermon);
    setSermonBackupNotice({
      type: res.ok ? 'success' : 'error',
      message: res.message,
      sermonId: targetSermon.id,
    });
  };

  const handleShareIndividualBackup = async (targetSermon: Sermon) => {
    if (!onShareSingleSermonBackup) return;
    const res = await onShareSingleSermonBackup(targetSermon);
    setSermonBackupNotice({
      type: res.ok ? 'success' : 'error',
      message: res.message,
      sermonId: targetSermon.id,
    });
  };

  const handleBackupImportFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackupFile) return;
    const res = await onImportBackupFile(file);
    setSermonBackupNotice({
      type: res.ok ? 'success' : 'error',
      message: res.message,
      sermonId: res.importedSermonId,
    });
    if (res.ok && res.importedSermonId) {
      onSelectSermon(res.importedSermonId);
    }
  };

  const defaultThemeName = preachingThemes.includes('Culto')
    ? 'Culto'
    : preachingThemes[0] || 'Culto';

  const getSermonThemeFolder = (s: Sermon): string => {
    const raw = s.subFolder?.trim();
    if (raw) return raw;
    return defaultThemeName;
  };

  // Sync top Header bar when inside Folder Detail view
  useEffect(() => {
    if (!onUpdateFolderHeader) return;
    if (screenView === 'folder') {
      if (selectedFolder === 'Pregação' && selectedPreachingTheme) {
        onUpdateFolderHeader({
          folderName: `Pregação · ${selectedPreachingTheme}`,
          canDelete: preachingThemes.length > 1,
          onBack: () => {
            setConfirmDeleteThemeFolder(false);
            onSelectPreachingTheme(null);
          },
          onDeleteFolder: () => setConfirmDeleteThemeFolder(true),
        });
      } else {
        onUpdateFolderHeader({
          folderName: selectedFolder,
          canDelete: folders.length > 1 && selectedFolder !== 'Pregação',
          onBack: () => {
            setConfirmDeleteFolder(false);
            onSelectPreachingTheme(null);
            onChangeScreenView('folders');
          },
          onDeleteFolder: () => setConfirmDeleteFolder(true),
        });
      }
    } else if (screenView === 'favorites') {
      onUpdateFolderHeader({
        folderName: 'Favoritas',
        canDelete: false,
        onBack: () => onChangeScreenView('folders'),
      });
    } else {
      onUpdateFolderHeader(null);
    }
    return () => {
      onUpdateFolderHeader(null);
    };
  }, [
    screenView,
    selectedFolder,
    selectedPreachingTheme,
    folders.length,
    preachingThemes.length,
    onChangeScreenView,
    onSelectPreachingTheme,
    onUpdateFolderHeader,
  ]);

  useEffect(() => {
    setSlideGenError(null);
    setSlideGenSuccess(null);
    setScriptureLookupError(null);
    setAudioUploadError(null);
    setEditingTopicId(null);
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      audioPreviewRef.current = null;
      setPreviewPlayingIndex(null);
    }
    setPendingPreviewSwitch(null);
    if (
      activeSermon &&
      (activeSermon.importAudit ||
        activeSermon.tags?.includes('PowerPoint Original') ||
        activeSermon.topics.some((t) => Boolean(t.slide?.preserveOriginalVisual))) &&
      activeSermon.topics.some((t) => Boolean(t.slide))
    ) {
      const autoExpanded: Record<string, boolean> = {};
      for (const t of activeSermon.topics) {
        if (t.slide) autoExpanded[t.id] = true;
      }
      setExpandedSlideTopicIds(autoExpanded);
    } else {
      setExpandedSlideTopicIds({});
    }
  }, [activeSermonId]);

  useEffect(() => {
    return () => {
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current = null;
      }
    };
  }, []);

  const sermonAudioTracks = useMemo(
    () => getSermonAudioTracks(activeSermon),
    [activeSermon]
  );

  const folderSermons = useMemo(() => {
    const q = folderSearchQuery.trim().toLowerCase();
    const filtered = sermons.filter((s) => {
      const sFolder = s.folder?.trim() || 'Pregação';
      if (screenView === 'favorites') {
        if (!s.isFavorite) return false;
      } else if (screenView === 'folder') {
        if (sFolder !== selectedFolder) return false;
      }
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.theme || '').toLowerCase().includes(q) ||
        (s.mainPassage || '').toLowerCase().includes(q) ||
        (s.subFolder || '').toLowerCase().includes(q)
      );
    });
    return sortSermonsByOrder(filtered, customSermonOrder);
  }, [sermons, screenView, selectedFolder, folderSearchQuery, customSermonOrder]);

  // =========================================================================
  // VIEW 1: FOLDERS OVERVIEW ("Pastas Organizadas")
  // =========================================================================
  if (screenView === 'folders') {
    const favoriteCount = sermons.filter((s) => s.isFavorite).length;

    return (
      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-stone-900 dark:text-white">
              Suas Pastas & Mensagens
            </h1>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400">
              Organize seus esboços por série, ministério ou tema
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCreatingFolder((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors whitespace-nowrap"
            >
              <FolderPlus className="w-4 h-4 text-[#D99B00]" />
              <span>Nova Pasta</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const createdId = onCreateSermon(selectedFolder || folders[0] || 'Pregação');
                if (createdId) {
                  onChangeScreenView('editor');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-sm transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar mensagem</span>
            </button>
          </div>
        </div>

        {isCreatingFolder && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newFolderName.trim()) return;
              onCreateFolder(newFolderName.trim());
              setNewFolderName('');
              setIsCreatingFolder(false);
            }}
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#F5B700]/60 bg-white dark:bg-[#111722] p-4 shadow-sm"
          >
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Nome da nova pasta (ex: Conferência, Família, Jovens)..."
              autoFocus
              className="flex-1 min-w-[200px] rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950"
            >
              Criar Pasta
            </button>
            <button
              type="button"
              onClick={() => setIsCreatingFolder(false)}
              className="rounded-xl px-3 py-2 text-xs font-semibold text-stone-500 hover:text-stone-900 dark:hover:text-white"
            >
              Cancelar
            </button>
          </form>
        )}

        {/* Folders Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {folders.map((folderName) => {
            const count = sermons.filter(
              (s) => (s.folder?.trim() || 'Pregação') === folderName
            ).length;
            return (
              <button
                key={folderName}
                type="button"
                onClick={() => {
                  onSelectFolder(folderName);
                  onChangeScreenView('folder');
                }}
                className="group flex items-center justify-between rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 text-left shadow-sm hover:border-[#F5B700] transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FDF8EC] dark:bg-amber-500/10 text-[#D99B00] shrink-0">
                    <Folder className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-stone-900 dark:text-white truncate">
                      {folderName}
                    </h2>
                    <p className="text-xs text-stone-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {count} {count === 1 ? 'mensagem' : 'mensagens'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#B8860B] dark:text-[#F5B700] group-hover:underline shrink-0">
                  Abrir
                </span>
              </button>
            );
          })}

          {/* Favoritas Folder Shortcut */}
          <button
            type="button"
            onClick={() => onChangeScreenView('favorites')}
            className="group flex items-center justify-between rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 text-left shadow-sm hover:border-[#F5B700] transition-all cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FDF8EC] dark:bg-amber-500/10 text-[#D99B00] shrink-0">
                <Star className="w-5 h-5 fill-[#F5B700] text-[#D99B00]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-stone-900 dark:text-white truncate">
                  Favoritas
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 tabular-nums mt-0.5">
                  {favoriteCount} {favoriteCount === 1 ? 'mensagem' : 'mensagens'}
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#B8860B] dark:text-[#F5B700] group-hover:underline shrink-0">
              Abrir
            </span>
          </button>
        </div>

        {/* Quick AI tools strip */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] px-4 py-2.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
          >
            <FileUp className="w-4 h-4 text-[#D99B00]" />
            <span>Importar Word / PDF (IA)</span>
          </button>
          <button
            type="button"
            onClick={onOpenFlourish}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] px-4 py-2.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
          >
            <Sparkles className="w-4 h-4 text-[#D99B00]" />
            <span>Florescer uma Ideia (IA)</span>
          </button>
          {onOpenAiPresentationWizard && (
            <>
              <button
                type="button"
                onClick={() => onOpenAiPresentationWizard('dual-pdf')}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] px-4 py-2.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
              >
                <FileImage className="w-4 h-4 text-[#D99B00]" />
                <span>PowerPoint + Word</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAiPresentationWizard('new-idea')}
                className="inline-flex items-center gap-2 rounded-xl border border-[#F5B700]/60 bg-[#FEF8E3] dark:bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-[#8C5B00] dark:text-[#F5B700] hover:border-[#F5B700] transition-colors"
              >
                <Presentation className="w-4 h-4" />
                <span>Criar Apresentação por IA</span>
              </button>
            </>
          )}
          {onImportBackupFile && (
            <button
              type="button"
              data-testid="folders-import-backup-btn"
              onClick={() => backupImportInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] px-4 py-2.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
            >
              <HardDrive className="w-4 h-4 text-[#D99B00]" />
              <span>Importar Backup (.json)</span>
            </button>
          )}
        </div>

        <input
          ref={backupImportInputRef}
          type="file"
          accept=".json,application/json"
          data-testid="message-backup-import-input"
          className="hidden"
          onChange={(e) => void handleBackupImportFileSelected(e)}
        />

        {sermonBackupNotice && (
          <div
            role="status"
            data-testid="sermon-backup-feedback"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
              sermonBackupNotice.type === 'success'
                ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                : 'border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {sermonBackupNotice.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              )}
              <span>{sermonBackupNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setSermonBackupNotice(null)}
              className="font-semibold underline shrink-0"
            >
              Fechar
            </button>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: FOLDER DETAIL / FAVORITES LIST (Faithful to Screenshot 3!)
  // =========================================================================
  if (screenView === 'folder' || screenView === 'favorites') {
    const isPreachingFolder = screenView === 'folder' && selectedFolder === 'Pregação';
    const allPreachingSermons = sermons.filter(
      (s) => (s.folder?.trim() || 'Pregação') === 'Pregação'
    );

    const orderedThemeNames = Array.from(
      new Set([
        ...preachingThemes,
        ...allPreachingSermons.map((s) => getSermonThemeFolder(s)),
      ])
    );

    const visibleSermons =
      isPreachingFolder && selectedPreachingTheme
        ? folderSermons.filter((s) => getSermonThemeFolder(s) === selectedPreachingTheme)
        : folderSermons;

    const groupedByTheme: { themeName: string; items: Sermon[] }[] = orderedThemeNames
      .map((themeName) => ({
        themeName,
        items: folderSermons.filter((s) => getSermonThemeFolder(s) === themeName),
      }))
      .filter((g) => g.items.length > 0);

    const commitSermonReorder = (
      draggedId: string,
      targetId: string,
      position: DropPosition
    ) => {
      const nextOrder = reorderSermonIds(
        sermons,
        customSermonOrder,
        draggedId,
        targetId,
        position
      );
      setCustomSermonOrder(nextOrder);
      saveSermonOrder(nextOrder);
      onReorderSermons?.(nextOrder);
    };

    const renderSermonRow = (s: Sermon) => {
      const showSubtitle =
        Boolean(s.theme?.trim()) &&
        s.theme.trim().toLowerCase() !== s.title.trim().toLowerCase();
      const isRowMenuOpen = openRowMenuId === s.id;
      const isConfirmDelete = confirmDeleteSermonId === s.id;
      const isDragging = draggingSermonId === s.id;
      const isDropBefore = dropTarget?.id === s.id && dropTarget.position === 'before';
      const isDropAfter = dropTarget?.id === s.id && dropTarget.position === 'after';
      const sermonFolder = s.folder?.trim() || 'Pregação';
      const currentTheme = getSermonThemeFolder(s);
      const isDraggable = !isConfirmDelete && !isRowMenuOpen;
      const draggedSermon = draggingSermonId
        ? sermons.find((item) => item.id === draggingSermonId)
        : undefined;
      const canAcceptDrop =
        Boolean(draggedSermon) &&
        draggedSermon!.id !== s.id &&
        (!isPreachingFolder ||
          Boolean(selectedPreachingTheme) ||
          getSermonThemeFolder(draggedSermon!) === currentTheme);

      return (
        <div
          key={s.id}
          data-testid={`sermon-row-${s.id}`}
          draggable={isDraggable}
          onDragStart={(e) => {
            if (!isDraggable) {
              e.preventDefault();
              return;
            }
            setOpenRowMenuId(null);
            setDraggingSermonId(s.id);
            setDropTarget(null);
            e.dataTransfer.effectAllowed = 'move';
            try {
              e.dataTransfer.setData('text/plain', s.id);
            } catch {
              // Ignore restricted dataTransfer environments
            }
          }}
          onDragOver={(e) => {
            if (!canAcceptDrop) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const rect = e.currentTarget.getBoundingClientRect();
            const position: DropPosition =
              e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
            if (
              !dropTarget ||
              dropTarget.id !== s.id ||
              dropTarget.position !== position
            ) {
              setDropTarget({ id: s.id, position });
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDropTarget((prev) => (prev?.id === s.id ? null : prev));
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            const draggedId =
              draggingSermonId ||
              (() => {
                try {
                  return e.dataTransfer.getData('text/plain');
                } catch {
                  return '';
                }
              })();
            if (draggedId && draggedId !== s.id && canAcceptDrop) {
              const rect = e.currentTarget.getBoundingClientRect();
              const position: DropPosition =
                e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
              commitSermonReorder(draggedId, s.id, position);
              suppressClickAfterDragRef.current = true;
              window.setTimeout(() => {
                suppressClickAfterDragRef.current = false;
              }, 120);
            }
            setDraggingSermonId(null);
            setDropTarget(null);
          }}
          onDragEnd={() => {
            setDraggingSermonId(null);
            setDropTarget(null);
            suppressClickAfterDragRef.current = true;
            window.setTimeout(() => {
              suppressClickAfterDragRef.current = false;
            }, 120);
          }}
          onClick={() => {
            if (suppressClickAfterDragRef.current || draggingSermonId) return;
            onSelectSermon(s.id);
            onChangeScreenView('editor');
          }}
          title="Arraste para cima ou para baixo para reordenar"
          className={`group relative rounded-xl border bg-white dark:bg-[#111722] px-4 sm:px-5 py-4 shadow-2xs transition-all select-none ${
            isRowMenuOpen ? 'z-40' : 'z-0'
          } ${
            isDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
          } ${
            isDragging
              ? 'opacity-45 scale-[0.99] border-[#F5B700] shadow-md'
              : 'border-[#E5E0D5] dark:border-slate-800 hover:border-[#F5B700]/80'
          }`}
        >
          {isDropBefore && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-2 left-3 right-3 h-1 rounded-full bg-[#F5B700] shadow-xs"
            />
          )}
          {isDropAfter && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-2 left-3 right-3 h-1 rounded-full bg-[#F5B700] shadow-xs"
            />
          )}

          <div className="flex items-center justify-between gap-3 sm:gap-4">
            <div
              aria-hidden="true"
              className="hidden sm:flex items-center justify-center shrink-0 text-stone-300 dark:text-slate-600 group-hover:text-[#D99B00] transition-colors"
            >
              <GripVertical className="w-4 h-4" />
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="font-display text-sm sm:text-[15px] font-bold text-stone-900 dark:text-white truncate">
                {s.title}
              </h3>
              {showSubtitle && (
                <p className="text-xs text-stone-500 dark:text-slate-400 truncate">
                  {s.theme}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3.5 text-[11px] text-stone-400 dark:text-slate-500 font-medium tabular-nums pt-0.5">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{s.targetTotalMinutes} min</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Folder className="w-3 h-3 shrink-0" />
                  <span>{s.topics.length} tópicos</span>
                </span>
                {Array.isArray(s.preachedRecords) && s.preachedRecords.length > 0 && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      setModalSermon(s);
                      setIsPreachedModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-500/25 transition-colors cursor-pointer"
                    title={`Ministrado ${s.preachedRecords.length} vez(es). Clique para gerenciar datas.`}
                  >
                    <CalendarCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Já Ministrei ({s.preachedRecords.length}x)</span>
                  </span>
                )}
              </div>
            </div>

            {/* Right actions: Download, Favorite Star, 3-dot Menu */}
            <div
              className="flex items-center gap-1.5 sm:gap-2 shrink-0 cursor-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => downloadSermonOutlineTxt(s)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:text-slate-400 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Baixar esboço (.txt)"
                aria-label={`Baixar ${s.title}`}
              >
                <ArrowDownCircle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onToggleFavoriteSermon(s.id)}
                className="p-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title={s.isFavorite ? 'Remover dos favoritos' : 'Marcar como favorita'}
                aria-label={s.isFavorite ? 'Desfavoritar mensagem' : 'Favoritar mensagem'}
              >
                <Star
                  className={`w-4 h-4 ${
                    s.isFavorite
                      ? 'fill-[#F5B700] text-[#D99B00]'
                      : 'text-stone-400 dark:text-slate-500'
                  }`}
                />
              </button>

              <div
                className="relative"
                ref={isRowMenuOpen ? openRowMenuContainerRef : undefined}
              >
                <button
                  type="button"
                  data-testid={`row-menu-btn-${s.id}`}
                  onClick={(e) => {
                    if (isRowMenuOpen) {
                      setOpenRowMenuId(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    setRowMenuPlacement(
                      computeRowMenuPlacement({
                        buttonTop: rect.top,
                        buttonBottom: rect.bottom,
                        viewportHeight: window.innerHeight,
                        topReservedPx: 72,
                        bottomReservedPx: 88,
                        preferredHeightPx: 380,
                      })
                    );
                    setOpenRowMenuId(s.id);
                  }}
                  className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:text-slate-400 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Mais ações"
                  aria-label={`Ações para ${s.title}`}
                  aria-expanded={isRowMenuOpen}
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {isRowMenuOpen && (
                  <div
                    data-testid={`row-menu-popover-${s.id}`}
                    style={{ maxHeight: `${rowMenuPlacement.maxHeightPx}px` }}
                    className={`absolute right-0 z-50 w-56 flex flex-col rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] shadow-2xl text-xs overflow-hidden ${
                      rowMenuPlacement.placement === 'up'
                        ? 'bottom-full mb-2'
                        : 'top-full mt-2'
                    }`}
                  >
                    <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenRowMenuId(null);
                          onSelectSermon(s.id);
                          onChangeScreenView('editor');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-[#D99B00]" />
                        <span>Editar Esboço</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenRowMenuId(null);
                          onEnterPulpitWithSermon(s);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 text-[#D99B00]" />
                        <span>Iniciar Pregação</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenRowMenuId(null);
                          onSelectSermon(s.id);
                          onOpenProjection();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Tv className="w-3.5 h-3.5 text-[#D99B00]" />
                        <span>Projetar no Telão</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenRowMenuId(null);
                          setModalSermon(s);
                          setIsPreachedModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <CalendarCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Já Ministrei (Datas)</span>
                      </button>

                      {onExportSingleSermonBackup && (
                        <button
                          type="button"
                          data-testid={`row-menu-backup-${s.id}`}
                          onClick={() => {
                            setOpenRowMenuId(null);
                            handleExportIndividualBackup(s);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <HardDrive className="w-3.5 h-3.5 text-[#D99B00]" />
                          <span>Backup da Mensagem (.json)</span>
                        </button>
                      )}

                      {sermonFolder === 'Pregação' && orderedThemeNames.length > 1 && (
                        <div className="border-t border-[#EFECE4] dark:border-slate-800 pt-1 mt-1">
                          <span className="block px-2.5 py-1 text-[10px] font-mono uppercase text-stone-400">
                            Tema em Pregação:
                          </span>
                          {orderedThemeNames
                            .filter((themeOpt) => themeOpt !== currentTheme)
                            .map((themeOpt) => (
                              <button
                                key={themeOpt}
                                type="button"
                                onClick={() => {
                                  onMoveSermonToSubFolder(s.id, themeOpt);
                                  setOpenRowMenuId(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-stone-700 dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Folder className="w-3 h-3 text-[#D99B00] shrink-0" />
                                <span className="truncate">{themeOpt}</span>
                              </button>
                            ))}
                        </div>
                      )}

                      {folders.length > 1 && (
                        <div className="border-t border-[#EFECE4] dark:border-slate-800 pt-1 mt-1">
                          <span className="block px-2.5 py-1 text-[10px] font-mono uppercase text-stone-400">
                            Mover para pasta:
                          </span>
                          {folders
                            .filter((f) => f !== sermonFolder)
                            .map((targetF) => (
                              <button
                                key={targetF}
                                type="button"
                                onClick={() => {
                                  onMoveSermonToFolder(s.id, targetF);
                                  setOpenRowMenuId(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-stone-700 dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Folder className="w-3 h-3 text-[#D99B00] shrink-0" />
                                <span className="truncate">{targetF}</span>
                              </button>
                            ))}
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 border-t border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-[#111722] p-1.5">
                      <button
                        type="button"
                        data-testid={`row-menu-delete-${s.id}`}
                        onClick={() => {
                          setOpenRowMenuId(null);
                          setConfirmDeleteSermonId(s.id);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Excluir Mensagem</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {isConfirmDelete && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-900 dark:text-rose-200 cursor-auto"
            >
              <span>Excluir esta mensagem permanentemente?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteSermon(s.id);
                    setConfirmDeleteSermonId(null);
                  }}
                  className="rounded-lg bg-rose-600 px-3 py-1 font-bold text-white cursor-pointer"
                >
                  Excluir
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSermonId(null)}
                  className="px-2 py-1 font-semibold text-stone-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      );
    };

    return (
      <div
        data-testid="sermon-list-container"
        className="mx-auto max-w-5xl px-4 sm:px-6 pt-5 pb-40 sm:pb-48 space-y-4"
      >
        {/* Inline confirmation banner if user clicked delete main folder */}
        {confirmDeleteFolder && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-900 dark:text-rose-200">
            <span>
              Excluir a pasta <strong>{selectedFolder}</strong>? As mensagens serão movidas para a primeira pasta restante.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onDeleteFolder(selectedFolder);
                  setConfirmDeleteFolder(false);
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-500"
              >
                Confirmar Exclusão
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteFolder(false)}
                className="rounded-lg px-2.5 py-1.5 font-semibold text-stone-600 dark:text-slate-300"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Inline confirmation banner if user clicked delete theme subfolder inside Pregação */}
        {confirmDeleteThemeFolder && selectedPreachingTheme && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-900 dark:text-rose-200">
            <span>
              Excluir a pasta de tema <strong>{selectedPreachingTheme}</strong>? As mensagens serão movidas para outro tema em Pregação.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onDeletePreachingTheme(selectedPreachingTheme);
                  setConfirmDeleteThemeFolder(false);
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-500"
              >
                Confirmar Exclusão
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteThemeFolder(false)}
                className="rounded-lg px-2.5 py-1.5 font-semibold text-stone-600 dark:text-slate-300"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        <input
          ref={backupImportInputRef}
          type="file"
          accept=".json,application/json"
          data-testid="message-backup-import-input"
          className="hidden"
          onChange={(e) => void handleBackupImportFileSelected(e)}
        />

        {sermonBackupNotice && (
          <div
            role="status"
            data-testid="sermon-backup-feedback"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
              sermonBackupNotice.type === 'success'
                ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                : 'border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {sermonBackupNotice.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              )}
              <span>{sermonBackupNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setSermonBackupNotice(null)}
              className="font-semibold underline shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Search bar: "Buscar nesta pasta..." */}
        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-4 top-3" />
          <input
            type="text"
            value={folderSearchQuery}
            onChange={(e) => setFolderSearchQuery(e.target.value)}
            placeholder={
              screenView === 'favorites'
                ? 'Buscar nas favoritas...'
                : isPreachingFolder && selectedPreachingTheme
                ? `Buscar em ${selectedPreachingTheme}...`
                : 'Buscar nesta pasta...'
            }
            aria-label="Buscar nesta pasta"
            className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] pl-10 pr-4 py-2.5 text-sm text-stone-900 dark:text-white placeholder-stone-400 shadow-2xs focus:border-[#F5B700] focus:outline-none"
          />
        </div>

        {/* Actions row: "+ Nova Pasta" (inside Pregação) + Gold "+ Adicionar mensagem" */}
        <div className="relative flex flex-wrap items-center justify-between gap-2.5">
          {isPreachingFolder ? (
            selectedPreachingTheme ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteThemeFolder(false);
                  onSelectPreachingTheme(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Todos os temas</span>
              </button>
            ) : (
              <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-stone-500 dark:text-slate-400">
                Temas de Pregação
              </span>
            )
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {isPreachingFolder && (
              <button
                type="button"
                onClick={() => setIsCreatingThemeFolder((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4 text-[#D99B00]" />
                <span>Nova Pasta</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAddMenu((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-sm active:scale-[0.98] transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar mensagem</span>
            </button>
          </div>

          {showAddMenu && (
            <div className="absolute right-0 top-11 z-20 w-56 rounded-2xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] p-1.5 shadow-xl space-y-1">
              <button
                type="button"
                onClick={() => {
                  setShowAddMenu(false);
                  const createdId = onCreateSermon(
                    screenView === 'folder' ? selectedFolder : folders[0] || 'Pregação',
                    isPreachingFolder ? selectedPreachingTheme || defaultThemeName : undefined
                  );
                  if (createdId) {
                    onChangeScreenView('editor');
                  }
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5 text-[#D99B00]" />
                <span>
                  {isPreachingFolder && selectedPreachingTheme
                    ? `Criar em ${selectedPreachingTheme}`
                    : 'Criar Mensagem em Branco'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddMenu(false);
                  onOpenImport();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800"
              >
                <FileUp className="w-3.5 h-3.5 text-[#D99B00]" />
                <span>Importar Word / PDF (IA)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddMenu(false);
                  onOpenFlourish();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D99B00]" />
                <span>Florescer Ideia (IA)</span>
              </button>
              {onOpenAiPresentationWizard && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddMenu(false);
                      onOpenAiPresentationWizard('dual-pdf');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800"
                  >
                    <FileImage className="w-3.5 h-3.5 text-[#D99B00]" />
                    <span>PowerPoint + Word</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddMenu(false);
                      onOpenAiPresentationWizard('new-idea');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#8C5B00] dark:text-[#F5B700] hover:bg-[#FEF8E3] dark:hover:bg-slate-800"
                  >
                    <Presentation className="w-3.5 h-3.5 text-[#D99B00]" />
                    <span>Criar Apresentação por IA</span>
                  </button>
                </>
              )}
              {onImportBackupFile && (
                <button
                  type="button"
                  data-testid="folder-import-backup-btn"
                  onClick={() => {
                    setShowAddMenu(false);
                    backupImportInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 border-t border-[#EFECE4] dark:border-slate-800 mt-1"
                >
                  <HardDrive className="w-3.5 h-3.5 text-[#D99B00]" />
                  <span>Importar Backup (.json)</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Inline create theme folder form inside Pregação */}
        {isPreachingFolder && isCreatingThemeFolder && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = newThemeFolderName.trim();
              if (!clean) return;
              onCreatePreachingTheme(clean);
              onSelectPreachingTheme(clean);
              setNewThemeFolderName('');
              setIsCreatingThemeFolder(false);
            }}
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#F5B700]/60 bg-white dark:bg-[#111722] p-4 shadow-sm"
          >
            <input
              type="text"
              value={newThemeFolderName}
              onChange={(e) => setNewThemeFolderName(e.target.value)}
              placeholder="Nome do tema / pasta (ex: Santa Ceia, Jovens, Conferência)..."
              autoFocus
              className="flex-1 min-w-[200px] rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950"
            >
              Criar Pasta
            </button>
            <button
              type="button"
              onClick={() => setIsCreatingThemeFolder(false)}
              className="rounded-xl px-3 py-2 text-xs font-semibold text-stone-500 hover:text-stone-900 dark:hover:text-white"
            >
              Cancelar
            </button>
          </form>
        )}

        {/* Theme Folders Grid inside Pregação (visible at Pregação overview level) */}
        {isPreachingFolder && !selectedPreachingTheme && (
          <div
            data-testid="preaching-themes-grid"
            className="grid grid-cols-2 sm:grid-cols-4 gap-3"
          >
            {orderedThemeNames.map((themeName) => {
              const count = allPreachingSermons.filter(
                (s) => getSermonThemeFolder(s) === themeName
              ).length;
              return (
                <button
                  key={themeName}
                  type="button"
                  onClick={() => onSelectPreachingTheme(themeName)}
                  className="group flex items-center gap-3 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-3.5 text-left shadow-2xs hover:border-[#F5B700] transition-all cursor-pointer"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FDF8EC] dark:bg-amber-500/10 text-[#D99B00] shrink-0">
                    <Folder className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-xs sm:text-sm font-bold text-stone-900 dark:text-white truncate">
                      {themeName}
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400 tabular-nums">
                      {count} {count === 1 ? 'mensagem' : 'mensagens'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Clean List of Sermon Cards (Grouped by theme in Pregação overview, or filtered when inside a theme) */}
        {visibleSermons.length === 0 ? (
          <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-10 text-center space-y-2">
            <FolderOpen className="w-7 h-7 text-[#D99B00] mx-auto" />
            <p className="text-sm font-semibold text-stone-800 dark:text-white">
              {isPreachingFolder && selectedPreachingTheme
                ? `Nenhuma mensagem na pasta "${selectedPreachingTheme}"`
                : 'Nenhuma mensagem encontrada aqui'}
            </p>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              Clique em <strong>+ Adicionar mensagem</strong> para criar ou importar um esboço.
            </p>
          </div>
        ) : isPreachingFolder && !selectedPreachingTheme ? (
          <div className="space-y-6 pt-1">
            {groupedByTheme.map((group) => (
              <section key={group.themeName} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => onSelectPreachingTheme(group.themeName)}
                    className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-slate-200 hover:text-[#B8860B] dark:hover:text-[#F5B700] transition-colors"
                  >
                    <Folder className="w-3.5 h-3.5 text-[#D99B00]" />
                    <span>{group.themeName}</span>
                    <span className="font-mono text-[11px] font-medium text-stone-400 dark:text-slate-500 tabular-nums">
                      ({group.items.length})
                    </span>
                  </button>
                </div>
                <div className="space-y-3">{group.items.map(renderSermonRow)}</div>
              </section>
            ))}
          </div>
        ) : (
          <div className="space-y-3">{visibleSermons.map(renderSermonRow)}</div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: FULL TOPIC & AI SLIDE EDITOR (Dual-Theme Retrofitted)
  // =========================================================================
  if (!activeSermon) {
    return (
      <div className="p-8 text-center text-stone-500 dark:text-slate-400">
        Nenhuma mensagem cadastrada.
        <button
          onClick={() => onCreateSermon(selectedFolder)}
          className="mt-4 rounded-xl bg-[#F5B700] px-4 py-2 text-stone-950 font-bold"
        >
          Criar Nova Mensagem
        </button>
      </div>
    );
  }

  const handleUpdateTopic = (updatedTopic: SermonTopic) => {
    const updatedTopics = activeSermon.topics.map((t) =>
      t.id === updatedTopic.id ? updatedTopic : t
    );
    onUpdateSermon({
      ...activeSermon,
      topics: updatedTopics,
      updatedAt: new Date().toISOString(),
    });
  };

  const renderFormattedNoteLine = (text: string): React.ReactNode => {
    const runs = parseRichInlineStyledRuns(text);
    return runs.map((run, idx) => {
      const cls = [
        run.bold ? 'font-bold text-stone-950 dark:text-white' : '',
        run.underline ? 'underline decoration-stone-800 dark:decoration-amber-400/80 decoration-2 underline-offset-4' : '',
      ]
        .filter(Boolean)
        .join(' ');

      if (run.highlight) {
        return (
          <mark
            key={idx}
            className={`bg-[#FEF000] dark:bg-amber-400/90 text-stone-950 px-1 py-0.5 rounded-[3px] font-semibold ${cls}`.trim()}
          >
            {run.content}
          </mark>
        );
      }
      if (cls) {
        return (
          <span key={idx} className={cls}>
            {run.content}
          </span>
        );
      }
      return <React.Fragment key={idx}>{run.content}</React.Fragment>;
    });
  };

  const handleLookupScriptureForTopic = async (topic: SermonTopic, index: number) => {
    const rawRef = (topic.scriptureReference || '').trim();
    if (!rawRef) {
      setScriptureLookupError('Digite uma referência bíblica (ex: João 3:16) para buscar.');
      return;
    }
    const parsed = parseScriptureReference(rawRef);
    if (!parsed) {
      setScriptureLookupError(
        'Referência não reconhecida. Use o formato "Livro capítulo:versículo" (ex: João 3:16 ou Romanos 8:28-30).'
      );
      return;
    }

    setResolvingScriptureTopicId(topic.id);
    setScriptureLookupError(null);
    try {
      const chapterData = await fetchBibleChapter(
        bibleVersion,
        parsed.book.number,
        parsed.chapter
      );
      const startVerse = parsed.verseStart;
      const endVerse = parsed.verseEnd ?? startVerse;
      const selectedVerses =
        startVerse !== undefined
          ? chapterData.verses.filter(
              (v) => v.verse >= startVerse && v.verse <= (endVerse ?? startVerse)
            )
          : chapterData.verses.slice(0, 5);

      if (selectedVerses.length === 0) {
        setScriptureLookupError(
          `Versículo não encontrado em ${parsed.book.name} ${parsed.chapter} (${bibleVersion}).`
        );
        return;
      }

      const formattedRef = `${parsed.book.name} ${parsed.chapter}${
        startVerse !== undefined
          ? `:${startVerse}${endVerse && endVerse !== startVerse ? `-${endVerse}` : ''}`
          : ''
      }`;
      const formattedText =
        selectedVerses.length === 1
          ? selectedVerses[0].text
          : selectedVerses.map((v) => `${v.verse} ${v.text}`).join('\n');

      const resolved = resolveTopicSlide(topic, index, slideTheme);
      handleUpdateTopic({
        ...topic,
        scriptureReference: formattedRef,
        scriptureText: formattedText,
        slide: {
          ...resolved,
          scriptureReference: formattedRef,
          scriptureText: formattedText,
        },
      });
    } catch {
      setScriptureLookupError('Não foi possível buscar o texto bíblico agora.');
    } finally {
      setResolvingScriptureTopicId(null);
    }
  };

  const isOriginalDeckSermon =
    activeSermon.topics.length > 0 &&
    activeSermon.topics.every((t) => Boolean(t.slide?.preserveOriginalVisual));

  const handleShiftNoteLine = (topicId: string, noteIndex: number, direction: 'prev' | 'next') => {
    const updatedTopics = shiftTopicNoteLine(activeSermon.topics, topicId, noteIndex, direction);
    onUpdateSermon({
      ...activeSermon,
      topics: updatedTopics,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleShiftPrimaryScripture = (topicId: string, direction: 'prev' | 'next') => {
    const updatedTopics = shiftTopicPrimaryScripture(activeSermon.topics, topicId, direction);
    onUpdateSermon({
      ...activeSermon,
      topics: updatedTopics,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleShiftSupportingScripture = (
    topicId: string,
    supIndex: number,
    direction: 'prev' | 'next'
  ) => {
    const updatedTopics = shiftTopicSupportingScripture(
      activeSermon.topics,
      topicId,
      supIndex,
      direction
    );
    onUpdateSermon({
      ...activeSermon,
      topics: updatedTopics,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddTopic = () => {
    const newTopic: SermonTopic = {
      id: `top-${Date.now()}`,
      order: activeSermon.topics.length + 1,
      title: `Novo Tópico ${activeSermon.topics.length + 1}`,
      scriptureReference: activeSermon.mainPassage,
      targetMinutes: 8,
      notes: ['Adicione os pontos principais a compartilhar com a congregação.'],
      slideHeadline: `Novo Tópico ${activeSermon.topics.length + 1}`,
      slideVerse: activeSermon.mainPassage,
      slideTheme: 'noir',
    };
    onUpdateSermon({
      ...activeSermon,
      topics: [...activeSermon.topics, newTopic],
    });
  };

  const handleDeleteTopic = (id: string) => {
    if (activeSermon.topics.length <= 1) return;
    const remaining = activeSermon.topics.filter((t) => t.id !== id);
    onUpdateSermon({
      ...activeSermon,
      topics: remaining.map((t, idx) => ({ ...t, order: idx + 1 })),
    });
  };

  const moveTopic = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= activeSermon.topics.length) return;
    const newTopics = [...activeSermon.topics];
    const temp = newTopics[index];
    newTopics[index] = newTopics[targetIndex];
    newTopics[targetIndex] = temp;
    onUpdateSermon({
      ...activeSermon,
      topics: newTopics.map((t, idx) => ({ ...t, order: idx + 1 })),
    });
  };

  const totalCalculatedMinutes = activeSermon.topics.reduce(
    (acc, t) => acc + (t.targetMinutes || 0),
    0
  );

  const handleToggleSlidePreview = (topicId: string) => {
    setExpandedSlideTopicIds((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  };

  const stopAudioPreview = () => {
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      audioPreviewRef.current = null;
    }
    setPreviewPlayingIndex(null);
  };

  const handleAudioFilesUpload = async (fileList: FileList | null | undefined) => {
    if (!fileList || fileList.length === 0 || !activeSermon) return;
    setAudioUploadError(null);

    const replaceIdx = audioReplaceIndexRef.current;
    audioReplaceIndexRef.current = null;

    const currentTracks = getSermonAudioTracks(activeSermon);
    const remainingSlots =
      replaceIdx !== null ? 1 : Math.max(0, MAX_MP3_TRACKS_PER_SERMON - currentTracks.length);

    if (remainingSlots <= 0) {
      setAudioUploadError(
        `Limite de ${MAX_MP3_TRACKS_PER_SERMON} arquivos MP3 por mensagem atingido.`
      );
      if (audioInputRef.current) audioInputRef.current.value = '';
      return;
    }

    const incomingFiles = Array.from(fileList).slice(0, remainingSlots);
    if (fileList.length > remainingSlots && replaceIdx === null) {
      setAudioUploadError(
        `Limite de ${MAX_MP3_TRACKS_PER_SERMON} MP3 por mensagem: apenas os primeiros ${remainingSlots} arquivo(s) foram considerados.`
      );
    }

    for (const file of incomingFiles) {
      if (!isValidMp3FileMeta(file.name, file.type)) {
        setAudioUploadError('Envie arquivos de áudio no formato .mp3 válido.');
        if (audioInputRef.current) audioInputRef.current.value = '';
        return;
      }
      if (file.size > MAX_MP3_UPLOAD_BYTES) {
        setAudioUploadError(
          `Cada arquivo MP3 deve ter no máximo ${Math.round(MAX_MP3_UPLOAD_BYTES / (1024 * 1024))} MB.`
        );
        if (audioInputRef.current) audioInputRef.current.value = '';
        return;
      }
    }

    setIsUploadingAudio(true);
    setAudioUploadProgress(null);
    let workingSermon = activeSermon;

    try {
      for (const file of incomingFiles) {
        let uploadedUrl = '';
        let uploadedFileName = file.name;

        setAudioUploadProgress(auth.currentUser ? 0 : null);
        const uploaded = await uploadAudioFileWithFallback({
          uid: auth.currentUser?.uid,
          file,
          fileName: file.name,
          contentType: file.type || 'audio/mpeg',
          prefixId: activeSermon.id,
          onProgress: (pct) => setAudioUploadProgress(pct),
        });
        uploadedUrl = uploaded.url;
        uploadedFileName = uploaded.fileName;

        // Cache MP3 locally in IndexedDB so it never disappears on app close / offline / restart
        await saveAudioBlobLocally({
          key: uploadedUrl,
          blob: file,
          fileName: uploadedFileName,
          mimeType: file.type || 'audio/mpeg',
          updatedAt: Date.now(),
        });

        let nextTracks: SermonAudioTrack[];
        if (replaceIdx !== null && replaceIdx >= 0 && replaceIdx < getSermonAudioTracks(workingSermon).length) {
          const existingTrack = getSermonAudioTracks(workingSermon)[replaceIdx];
          nextTracks = updateSermonAudioTrackAt(workingSermon, replaceIdx, {
            url: uploadedUrl,
            fileName: uploadedFileName,
            defaultVolume: existingTrack?.defaultVolume ?? DEFAULT_AUDIO_VOLUME,
            loop: existingTrack?.loop ?? true,
            driveFileId: undefined,
          });
          if (previewPlayingIndex === replaceIdx) {
            stopAudioPreview();
          }
        } else {
          const added = addSermonAudioTrack(workingSermon, {
            id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            url: uploadedUrl,
            fileName: uploadedFileName,
            defaultVolume: DEFAULT_AUDIO_VOLUME,
            loop: true,
          });
          nextTracks = added.tracks;
        }

        const audioUpdate = buildAudioFieldsUpdate(nextTracks);
        workingSermon = {
          ...workingSermon,
          ...audioUpdate,
          updatedAt: new Date().toISOString(),
        };
      }

      onUpdateSermon(workingSermon);
    } catch (err: unknown) {
      setAudioUploadError(
        err instanceof Error ? err.message : 'Erro ao enviar o arquivo MP3.'
      );
    } finally {
      setIsUploadingAudio(false);
      setAudioUploadProgress(null);
      if (audioInputRef.current) {
        audioInputRef.current.value = '';
      }
    }
  };

  const startAudioPreviewTrack = async (trackIndex: number, track: SermonAudioTrack) => {
    if (!activeSermon) return;
    stopAudioPreview();

    let playableSrc = track.url.startsWith('/api/') ? apiUrl(track.url) : track.url;
    try {
      const localCached = await loadAudioBlobLocally(track.url);
      if (localCached?.blob) {
        playableSrc = URL.createObjectURL(localCached.blob);
      } else if (onEnsurePlayableAudioUrl) {
        playableSrc = await onEnsurePlayableAudioUrl(track, activeSermon.id, trackIndex);
      }
    } catch {}

    const audio = new Audio(playableSrc);
    audio.dataset.trackUrl = track.url;
    audio.dataset.trackIndex = String(trackIndex);
    audio.volume = clampAudioVolume(track.defaultVolume);
    audio.loop = Boolean(track.loop);
    audio.onended = () => {
      setPreviewPlayingIndex((curr) => (curr === trackIndex ? null : curr));
    };
    audioPreviewRef.current = audio;

    audio
      .play()
      .then(() => setPreviewPlayingIndex(trackIndex))
      .catch(() => {
        setPreviewPlayingIndex(null);
        setAudioUploadError('Não foi possível reproduzir a prévia deste MP3 neste navegador.');
      });
  };

  const handleRequestPreviewTrack = async (trackIndex: number) => {
    const targetTrack = sermonAudioTracks[trackIndex];
    if (!targetTrack || !activeSermon) return;

    const currentTrack =
      previewPlayingIndex !== null ? sermonAudioTracks[previewPlayingIndex] : undefined;

    const decision = evaluateAudioTrackSwitch({
      isCurrentlyPlaying: previewPlayingIndex !== null,
      currentTrackIndex: previewPlayingIndex,
      currentUrl: currentTrack?.url,
      currentFileName: currentTrack?.fileName,
      targetIndex: trackIndex,
      targetTrack,
    });

    if (decision.action === 'pause-current') {
      stopAudioPreview();
      return;
    }

    if (decision.action === 'confirm-switch') {
      setPendingPreviewSwitch(decision);
      return;
    }

    await startAudioPreviewTrack(trackIndex, targetTrack);
  };

  const handleConfirmPreviewSwitch = async () => {
    const pending = pendingPreviewSwitch;
    setPendingPreviewSwitch(null);
    if (!pending) return;
    await startAudioPreviewTrack(pending.targetIndex, pending.targetTrack);
  };

  const handleUpdateAudioVolume = (trackIndex: number, nextVolume: number) => {
    if (!activeSermon) return;
    const clamped = clampAudioVolume(nextVolume);
    if (audioPreviewRef.current && previewPlayingIndex === trackIndex) {
      audioPreviewRef.current.volume = clamped;
    }
    const nextTracks = updateSermonAudioTrackAt(activeSermon, trackIndex, {
      defaultVolume: clamped,
    });
    onUpdateSermon({
      ...activeSermon,
      ...buildAudioFieldsUpdate(nextTracks),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleAudioTrackLoop = (trackIndex: number) => {
    const target = sermonAudioTracks[trackIndex];
    if (!activeSermon || !target) return;
    const nextLoop = !target.loop;
    if (audioPreviewRef.current && previewPlayingIndex === trackIndex) {
      audioPreviewRef.current.loop = nextLoop;
    }
    const nextTracks = updateSermonAudioTrackAt(activeSermon, trackIndex, {
      loop: nextLoop,
    });
    onUpdateSermon({
      ...activeSermon,
      ...buildAudioFieldsUpdate(nextTracks),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRemoveAudioTrack = (trackIndex: number) => {
    if (!activeSermon) return;
    if (previewPlayingIndex === trackIndex) {
      stopAudioPreview();
    } else if (previewPlayingIndex !== null && previewPlayingIndex > trackIndex) {
      setPreviewPlayingIndex(previewPlayingIndex - 1);
    }
    setAudioUploadError(null);
    const nextTracks = removeSermonAudioTrackAt(activeSermon, trackIndex);
    onUpdateSermon({
      ...activeSermon,
      ...buildAudioFieldsUpdate(nextTracks),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleGenerateAISlides = async () => {
    if (!activeSermon || activeSermon.topics.length === 0 || isGeneratingSlides) return;

    setIsGeneratingSlides(true);
    setSlideGenError(null);
    setSlideGenSuccess(null);

    try {
      const response = await fetch(apiUrl('/api/slides/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sermonTitle: activeSermon.title,
          theme: activeSermon.theme,
          mainPassage: activeSermon.mainPassage,
          bibleVersion,
          preferredTheme: slideTheme,
          topics: activeSermon.topics.map((t, idx) => ({
            id: t.id,
            order: t.order || idx + 1,
            title: t.title,
            scriptureReference: t.scriptureReference,
            scriptureText: t.scriptureText,
            supportingScriptures: t.supportingScriptures,
            notes: t.notes,
          })),
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        slides?: SermonSlide[];
        error?: string;
      } | null;

      if (!response.ok || !data?.ok || !Array.isArray(data.slides)) {
        throw new Error(
          data?.error || 'Não foi possível gerar os slides PowerPoint com IA.'
        );
      }

      const mergedTopics = mergeSlidesIntoTopics(activeSermon.topics, data.slides);
      onUpdateSermon({
        ...activeSermon,
        topics: mergedTopics,
        updatedAt: new Date().toISOString(),
      });

      const expandedMap: Record<string, boolean> = {};
      for (const t of mergedTopics) {
        expandedMap[t.id] = true;
      }
      setExpandedSlideTopicIds((prev) => ({ ...prev, ...expandedMap }));
      setSlideGenSuccess(
        `${data.slides.length} slides PowerPoint de alta legibilidade gerados para "${activeSermon.title}".`
      );
    } catch (err: unknown) {
      setSlideGenError(
        err instanceof Error
          ? err.message
          : 'Erro de comunicação ao gerar os slides com IA.'
      );
    } finally {
      setIsGeneratingSlides(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-5">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D5] dark:border-slate-800 pb-5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onChangeScreenView('folder')}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors shrink-0"
            aria-label="Voltar para lista da pasta"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#B8860B] dark:text-[#F5B700]">
              <span>
                {(activeSermon.folder || selectedFolder) === 'Pregação'
                  ? `Pregação · ${getSermonThemeFolder(activeSermon)}`
                  : activeSermon.folder || selectedFolder}
              </span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-stone-900 dark:text-white truncate">
              {activeSermon.title}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenImport}
            className="flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors whitespace-nowrap shrink-0"
          >
            <FileUp className="w-4 h-4 text-[#D99B00] shrink-0" />
            <span>Importar Word / PDF</span>
          </button>

          <button
            type="button"
            onClick={onOpenFlourish}
            className="flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4 text-[#D99B00] shrink-0" />
            <span>Florescer (IA)</span>
          </button>

          <button
            type="button"
            data-testid="open-ai-presentation-wizard-btn"
            onClick={() =>
              onOpenAiPresentationWizard
                ? onOpenAiPresentationWizard('active-sermon')
                : void handleGenerateAISlides()
            }
            disabled={isGeneratingSlides || activeSermon.topics.length === 0}
            className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {isGeneratingSlides ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Presentation className="w-4 h-4 shrink-0" />
            )}
            <span>{isGeneratingSlides ? 'Gerando Slides IA...' : 'Gerar Slides IA'}</span>
          </button>

          {!isOriginalDeckSermon && (
            <button
              type="button"
              onClick={() => setStyleModalTopicIndex(0)}
              disabled={activeSermon.topics.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Palette className="w-4 h-4 text-[#D99B00] shrink-0" />
              <span>Fundos &amp; Texto</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onEnterPulpitWithSermon(activeSermon)}
            className="flex items-center gap-2 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-5 py-2 text-xs font-bold text-stone-950 shadow-sm active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current shrink-0" />
            <span>Iniciar Pregação</span>
          </button>
        </div>
      </div>

      {/* Feedback banners for AI Slide Generation */}
      {slideGenError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{slideGenError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSlideGenError(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {slideGenSuccess && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 px-4 py-3 text-xs text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{slideGenSuccess}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenProjection}
              className="flex items-center gap-1.5 rounded-lg bg-[#F5B700] px-3 py-1.5 text-xs font-bold text-stone-950 hover:bg-[#E5A900] transition-colors"
            >
              <Tv className="w-3.5 h-3.5" />
              <span>Abrir no Telão</span>
            </button>
            <button
              type="button"
              onClick={() => setSlideGenSuccess(null)}
              className="text-xs font-semibold px-2 py-1"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Sermon Metadata Card */}
      <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div className={(activeSermon.folder || 'Pregação') === 'Pregação' ? 'sm:col-span-5' : 'sm:col-span-6'}>
            <label className="block text-[11px] font-semibold text-stone-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Título da Mensagem
            </label>
            <input
              type="text"
              value={activeSermon.title}
              onChange={(e) => onUpdateSermon({ ...activeSermon, title: e.target.value })}
              className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2 text-sm sm:text-base font-bold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
            />
          </div>

          <div className={(activeSermon.folder || 'Pregação') === 'Pregação' ? 'sm:col-span-3' : 'sm:col-span-3'}>
            <label className="block text-[11px] font-semibold text-stone-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Pasta
            </label>
            <select
              value={activeSermon.folder || 'Pregação'}
              onChange={(e) => onMoveSermonToFolder(activeSermon.id, e.target.value)}
              className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-800 dark:text-white focus:border-[#F5B700] focus:outline-none"
            >
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          {(activeSermon.folder || 'Pregação') === 'Pregação' && (
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-stone-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                Tema
              </label>
              <select
                aria-label="Tema de Pregação"
                value={getSermonThemeFolder(activeSermon)}
                onChange={(e) => onMoveSermonToSubFolder(activeSermon.id, e.target.value)}
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-800 dark:text-white focus:border-[#F5B700] focus:outline-none"
              >
                {Array.from(new Set([...preachingThemes, getSermonThemeFolder(activeSermon)])).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={(activeSermon.folder || 'Pregação') === 'Pregação' ? 'sm:col-span-2' : 'sm:col-span-3'}>
            <label className="block text-[11px] font-semibold text-stone-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Tempo Total (min)
            </label>
            <input
              type="number"
              min={5}
              max={180}
              value={activeSermon.targetTotalMinutes}
              onChange={(e) =>
                onUpdateSermon({
                  ...activeSermon,
                  targetTotalMinutes: parseInt(e.target.value, 10) || 30,
                })
              }
              className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-sm font-mono font-bold text-[#9C6F00] dark:text-[#F5B700] focus:border-[#F5B700] focus:outline-none tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-semibold text-stone-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Passagem Base
            </label>
            <input
              type="text"
              value={activeSermon.mainPassage}
              onChange={(e) =>
                onUpdateSermon({ ...activeSermon, mainPassage: e.target.value })
              }
              className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-stone-500 dark:text-slate-400 uppercase tracking-wider mb-1">
              Tema Central / Resumo
            </label>
            <input
              type="text"
              value={activeSermon.theme}
              onChange={(e) => onUpdateSermon({ ...activeSermon, theme: e.target.value })}
              className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
            />
          </div>
        </div>

        {/* Time budget summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-stone-600 dark:text-slate-400 bg-[#FAF8F4] dark:bg-slate-900/50 p-3 rounded-xl border border-[#EFECE4] dark:border-slate-800">
          <span className="flex items-center gap-1.5 tabular-nums">
            <Clock className="w-3.5 h-3.5 text-[#D99B00]" />
            <span>
              Soma dos tópicos: {totalCalculatedMinutes} min / Meta: {activeSermon.targetTotalMinutes} min
            </span>
          </span>
          <span
            className={
              totalCalculatedMinutes === activeSermon.targetTotalMinutes
                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                : 'text-[#B8860B] dark:text-[#F5B700] font-semibold'
            }
          >
            {totalCalculatedMinutes === activeSermon.targetTotalMinutes
              ? 'Ritmo perfeito'
              : `Diferença: ${totalCalculatedMinutes - activeSermon.targetTotalMinutes}m`}
          </span>
        </div>

        {/* MP3 Audio Track for Final da Palavra / Background Music on Telão */}
        <div
          data-testid="sermon-audio-card"
          className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50 p-3.5 space-y-3"
        >
          <input
            ref={audioInputRef}
            type="file"
            accept=".mp3,audio/mpeg,audio/mp3"
            multiple
            data-testid="sermon-audio-upload-input"
            className="hidden"
            onChange={(e) => void handleAudioFilesUpload(e.target.files)}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FDF8EC] dark:bg-amber-500/15 text-[#D99B00] shrink-0">
                <Music className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs font-bold text-stone-900 dark:text-white">
                    Áudio MP3 da Mensagem (até 3 opções)
                  </h3>
                  <span
                    data-testid="sermon-audio-count-badge"
                    className="rounded-md border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-stone-600 dark:text-slate-300 tabular-nums"
                  >
                    {sermonAudioTracks.length}/{MAX_MP3_TRACKS_PER_SERMON}
                  </span>
                </div>
                <p className="text-[11px] text-stone-500 dark:text-slate-400">
                  Toca apenas 1 MP3 por vez no Telão mantendo o slide visível.
                </p>
              </div>
            </div>

            {sermonAudioTracks.length < MAX_MP3_TRACKS_PER_SERMON ? (
              <button
                type="button"
                data-testid="sermon-audio-attach-btn"
                disabled={isUploadingAudio}
                onClick={() => {
                  audioReplaceIndexRef.current = null;
                  audioInputRef.current?.click();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-3.5 py-2 text-xs font-bold text-stone-950 shadow-2xs disabled:opacity-50 transition-colors shrink-0"
              >
                {isUploadingAudio ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileUp className="w-3.5 h-3.5" />
                )}
                <span>
                  {isUploadingAudio
                    ? audioUploadProgress !== null
                      ? `Enviando MP3 (${audioUploadProgress}%)...`
                      : 'Enviando MP3...'
                    : sermonAudioTracks.length === 0
                    ? 'Anexar MP3'
                    : `Adicionar MP3 (${sermonAudioTracks.length}/${MAX_MP3_TRACKS_PER_SERMON})`}
                </span>
              </button>
            ) : (
              <span
                data-testid="sermon-audio-limit-badge"
                className="inline-flex items-center rounded-xl border border-amber-500/40 bg-[#FDF8EC] dark:bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-[#9C6F00] dark:text-amber-300 shrink-0"
              >
                Limite de 3 MP3 atingido
              </span>
            )}
          </div>

          {audioUploadError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"
            >
              <span>{audioUploadError}</span>
              <button
                type="button"
                onClick={() => setAudioUploadError(null)}
                className="font-semibold underline shrink-0"
              >
                Fechar
              </button>
            </div>
          )}

          {sermonAudioTracks.length > 0 && (
            <div className="space-y-2">
              {sermonAudioTracks.map((track, trackIdx) => {
                const isPlayingThis = previewPlayingIndex === trackIdx;
                return (
                  <div
                    key={`${track.id || track.url}-${trackIdx}`}
                    data-testid={`editor-audio-track-row-${trackIdx}`}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                      isPlayingThis
                        ? 'border-emerald-500/60 bg-emerald-50/70 dark:bg-emerald-950/25'
                        : 'border-[#E5E0D5] dark:border-slate-700/80 bg-white dark:bg-[#0D131D]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                          isPlayingThis
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#FDF8EC] dark:bg-amber-500/15 text-[#9C6F00] dark:text-amber-300 border border-[#F5B700]/40'
                        }`}
                      >
                        Opção {trackIdx + 1}
                      </span>

                      <button
                        type="button"
                        data-testid={`editor-audio-preview-toggle-${trackIdx}`}
                        onClick={() => void handleRequestPreviewTrack(trackIdx)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                          isPlayingThis
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#F5B700] hover:bg-[#E5A900] text-stone-950'
                        }`}
                      >
                        {isPlayingThis ? (
                          <Pause className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                        <span>{isPlayingThis ? 'Pausar MP3' : 'Testar MP3'}</span>
                      </button>

                      <span
                        data-testid={`editor-audio-filename-${trackIdx}`}
                        className="text-xs font-semibold text-stone-800 dark:text-slate-100 truncate max-w-[200px]"
                        title={track.fileName}
                      >
                        {track.fileName}
                      </span>

                      <button
                        type="button"
                        data-testid={`editor-audio-loop-toggle-${trackIdx}`}
                        onClick={() => handleToggleAudioTrackLoop(trackIdx)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          track.loop
                            ? 'border-amber-500/60 bg-amber-50 dark:bg-amber-500/15 text-[#9C6F00] dark:text-amber-300'
                            : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                        }`}
                        title="Alternar entre repetir continuamente (plano de fundo) ou tocar 1 vez ao final"
                      >
                        <Repeat className="w-3 h-3" />
                        <span>
                          {track.loop ? 'Plano de fundo (loop)' : 'Tocar 1x no final'}
                        </span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-2 py-1 text-xs">
                        {track.defaultVolume <= 0 ? (
                          <VolumeX className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                        )}
                        <button
                          type="button"
                          data-testid={`editor-audio-vol-down-${trackIdx}`}
                          onClick={() =>
                            handleUpdateAudioVolume(
                              trackIdx,
                              adjustAudioVolume(track.defaultVolume, -0.1)
                            )
                          }
                          className="p-0.5 rounded hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200"
                          aria-label={`Diminuir volume da Opção ${trackIdx + 1}`}
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          aria-label={`Volume do MP3 Opção ${trackIdx + 1}`}
                          value={Math.round(clampAudioVolume(track.defaultVolume) * 100)}
                          onChange={(e) =>
                            handleUpdateAudioVolume(trackIdx, Number(e.target.value) / 100)
                          }
                          className="w-20 accent-[#F5B700] cursor-pointer"
                        />
                        <button
                          type="button"
                          data-testid={`editor-audio-vol-up-${trackIdx}`}
                          onClick={() =>
                            handleUpdateAudioVolume(
                              trackIdx,
                              adjustAudioVolume(track.defaultVolume, 0.1)
                            )
                          }
                          className="p-0.5 rounded hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200"
                          aria-label={`Aumentar volume da Opção ${trackIdx + 1}`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <span
                          data-testid={`editor-audio-vol-pct-${trackIdx}`}
                          className="font-mono text-[11px] font-bold text-[#9C6F00] dark:text-[#F5B700] min-w-[34px] text-right tabular-nums"
                        >
                          {formatAudioVolumePercent(track.defaultVolume)}
                        </span>
                      </div>

                      {track.driveFileId ? (
                        <span
                          data-testid={`editor-audio-drive-saved-${trackIdx}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                          title="Este MP3 já está salvo na pasta YESHUA do Google Drive"
                        >
                          <Cloud className="w-3 h-3" />
                          <span>No Drive</span>
                        </span>
                      ) : (
                        hasDriveToken &&
                        onRequestUploadAudioToDrive && (
                          <button
                            type="button"
                            data-testid={`editor-audio-upload-drive-btn-${trackIdx}`}
                            onClick={() => onRequestUploadAudioToDrive(activeSermon, trackIdx)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#F5B700]/50 bg-[#FDF8EC] dark:bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#9C6F00] dark:text-[#F5B700] hover:bg-[#F5B700]/20 transition-colors"
                            title="Salvar este MP3 na sua pasta do Google Drive"
                          >
                            <Cloud className="w-3 h-3" />
                            <span>Salvar no Drive</span>
                          </button>
                        )
                      )}

                      <button
                        type="button"
                        disabled={isUploadingAudio}
                        onClick={() => {
                          audioReplaceIndexRef.current = trackIdx;
                          audioInputRef.current?.click();
                        }}
                        className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700]"
                      >
                        {isUploadingAudio ? 'Enviando...' : 'Trocar'}
                      </button>
                      <button
                        type="button"
                        data-testid={`editor-audio-remove-btn-${trackIdx}`}
                        onClick={() => handleRemoveAudioTrack(trackIdx)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20"
                        title={`Remover MP3 Opção ${trackIdx + 1}`}
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remover</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <SwitchMp3ConfirmModal
          isOpen={pendingPreviewSwitch !== null}
          currentFileName={pendingPreviewSwitch?.currentFileName || ''}
          currentSlotLabel={
            pendingPreviewSwitch ? `Opção ${pendingPreviewSwitch.currentIndex + 1}` : undefined
          }
          targetFileName={pendingPreviewSwitch?.targetFileName || ''}
          targetSlotLabel={
            pendingPreviewSwitch ? `Opção ${pendingPreviewSwitch.targetIndex + 1}` : undefined
          }
          onConfirm={() => void handleConfirmPreviewSwitch()}
          onCancel={() => setPendingPreviewSwitch(null)}
        />

        {/* "Já Ministrei" - Histórico de Ministrações Card */}
        <div
          data-testid="sermon-preached-card"
          className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50 p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                <CalendarCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xs font-bold text-stone-900 dark:text-white">
                    Já Ministrei (Histórico de Ministrações)
                  </h3>
                  {activeSermon.preachedRecords && activeSermon.preachedRecords.length > 0 ? (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                      {activeSermon.preachedRecords.length} {activeSermon.preachedRecords.length === 1 ? 'vez' : 'vezes'}
                    </span>
                  ) : (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-200/70 dark:bg-slate-800 text-stone-500 dark:text-slate-400">
                      Não ministrada ainda
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-stone-500 dark:text-slate-400">
                  Salve onde e quando você ministrou esta mensagem (pode ter várias datas e locais).
                </p>
              </div>
            </div>

            {!isInlineAddingPreached && !inlineEditingPreachedId && (
              <button
                type="button"
                data-testid="sermon-preached-add-btn"
                onClick={() => {
                  setInlinePreachedDate(new Date().toISOString().split('T')[0]);
                  setInlinePreachedNotes('');
                  setInlineEditingPreachedId(null);
                  setIsInlineAddingPreached(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition-colors shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Já Ministrei</span>
              </button>
            )}
          </div>

          {/* Form for adding / editing inline */}
          {(isInlineAddingPreached || inlineEditingPreachedId) && (
            <div className="rounded-xl border border-emerald-500/30 bg-white dark:bg-slate-900 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                  {inlineEditingPreachedId ? 'Editar Data de Ministração' : 'Registrar Ministração'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsInlineAddingPreached(false);
                    setInlineEditingPreachedId(null);
                  }}
                  className="text-xs text-stone-400 hover:text-stone-600 dark:hover:text-stone-200"
                >
                  Cancelar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 dark:text-slate-400 mb-1">
                    Data em que Ministrou <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={inlinePreachedDate}
                    onChange={(e) => setInlinePreachedDate(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-950 px-3 py-2 text-xs text-stone-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 dark:text-slate-400 mb-1">
                    Onde Ministrou / Obs. (não obrigatório)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Igreja Videira Sede, Congresso de Homens..."
                    value={inlinePreachedNotes}
                    onChange={(e) => setInlinePreachedNotes(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-950 px-3 py-2 text-xs text-stone-900 dark:text-white placeholder:text-stone-400 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsInlineAddingPreached(false);
                    setInlineEditingPreachedId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  data-testid="sermon-preached-save-btn"
                  onClick={() => {
                    if (!inlinePreachedDate.trim()) return;
                    const existing = Array.isArray(activeSermon.preachedRecords)
                      ? [...activeSermon.preachedRecords]
                      : [];
                    let updatedList: SermonPreachedRecord[];
                    if (inlineEditingPreachedId) {
                      updatedList = existing.map((r) =>
                        r.id === inlineEditingPreachedId
                          ? {
                              ...r,
                              date: inlinePreachedDate.trim(),
                              locationNotes: inlinePreachedNotes.trim() || undefined,
                            }
                          : r
                      );
                    } else {
                      const newRecord: SermonPreachedRecord = {
                        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        date: inlinePreachedDate.trim(),
                        locationNotes: inlinePreachedNotes.trim() || undefined,
                        createdAt: new Date().toISOString(),
                      };
                      updatedList = [newRecord, ...existing];
                    }
                    onUpdateSermon({
                      ...activeSermon,
                      preachedRecords: updatedList,
                      updatedAt: new Date().toISOString(),
                    });
                    setIsInlineAddingPreached(false);
                    setInlineEditingPreachedId(null);
                    setInlinePreachedNotes('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{inlineEditingPreachedId ? 'Salvar Alteração' : 'Confirmar'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Display records list */}
          {activeSermon.preachedRecords && activeSermon.preachedRecords.length > 0 && (
            <div className="divide-y divide-[#EFECE4] dark:divide-slate-800 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden">
              {[...activeSermon.preachedRecords]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((rec) => (
                  <div
                    key={rec.id}
                    className="p-2.5 sm:px-3 sm:py-2.5 flex items-center justify-between gap-3 hover:bg-[#FAF8F4] dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                        <CalendarCheck className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-bold text-stone-900 dark:text-white">
                          {(() => {
                            const [y, m, d] = rec.date.split('-');
                            return y && m && d ? `${d}/${m}/${y}` : rec.date;
                          })()}
                        </span>
                        {rec.locationNotes ? (
                          <span className="text-stone-600 dark:text-slate-300 flex items-center gap-1 text-[11px]">
                            <span className="text-stone-300 dark:text-slate-600">•</span>
                            <MapPin className="w-3 h-3 text-stone-400 shrink-0" />
                            <span className="truncate">{rec.locationNotes}</span>
                          </span>
                        ) : (
                          <span className="text-stone-400 dark:text-slate-500 text-[11px] italic">
                            (Sem observação de local)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setInlineEditingPreachedId(rec.id);
                          setInlinePreachedDate(rec.date);
                          setInlinePreachedNotes(rec.locationNotes || '');
                          setIsInlineAddingPreached(false);
                        }}
                        className="p-1 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                        title="Editar data ou observação"
                      >
                        <Edit2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const existing = Array.isArray(activeSermon.preachedRecords)
                            ? activeSermon.preachedRecords
                            : [];
                          const updated = existing.filter((r) => r.id !== rec.id);
                          onUpdateSermon({
                            ...activeSermon,
                            preachedRecords: updated.length > 0 ? updated : undefined,
                            updatedAt: new Date().toISOString(),
                          });
                          if (inlineEditingPreachedId === rec.id) {
                            setInlineEditingPreachedId(null);
                          }
                        }}
                        className="p-1 rounded-md text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                        title="Excluir data"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>

        {onExportSingleSermonBackup && (
          <div
            data-testid="sermon-individual-backup-card"
            className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50 p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FDF8EC] dark:bg-amber-500/15 text-[#D99B00] shrink-0">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-stone-900 dark:text-white">
                    Backup da Mensagem (Individual)
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400">
                    Gera um arquivo só desta mensagem (.json) com tópicos, slides e fundos para enviar a outro aparelho.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canShareSingleBackup && onShareSingleSermonBackup && (
                  <button
                    type="button"
                    data-testid="sermon-individual-share-btn"
                    onClick={() => void handleShareIndividualBackup(activeSermon)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] hover:border-[#F5B700] px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#D99B00]" />
                    <span>Enviar</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="sermon-individual-backup-btn"
                  onClick={() => handleExportIndividualBackup(activeSermon)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5B700]/60 bg-[#FEF8E3] dark:bg-amber-500/15 hover:bg-[#F5B700]/25 px-3.5 py-1.5 text-xs font-bold text-[#8C5B00] dark:text-[#F5B700] transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Backup da Mensagem</span>
                </button>
              </div>
            </div>

            {sermonBackupNotice && sermonBackupNotice.sermonId === activeSermon.id && (
              <div
                role="status"
                data-testid="editor-sermon-backup-feedback"
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                  sermonBackupNotice.type === 'success'
                    ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                    : 'border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {sermonBackupNotice.type === 'success' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  )}
                  <span>{sermonBackupNotice.message}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSermonBackupNotice(null)}
                  className="font-semibold underline shrink-0"
                >
                  Fechar
                </button>
              </div>
            )}
          </div>
        )}

        {activeSermon.importAudit && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] dark:border-slate-800 pt-3 text-xs text-stone-700 dark:text-slate-300">
            <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-medium">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Importado de {activeSermon.importAudit.fileName}</span>
            </span>
            <span className="font-mono text-[#B8860B] dark:text-[#F5B700] tabular-nums">
              {activeSermon.importAudit.totalBibleVersesPreserved}/
              {activeSermon.importAudit.totalBibleVersesDetected} versículos bíblicos preservados
            </span>
          </div>
        )}
      </div>

      {/* Topics List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-slate-400">
            Tópicos da Pregação ({activeSermon.topics.length})
          </span>
          <button
            type="button"
            onClick={handleAddTopic}
            className="flex items-center gap-1 text-xs font-bold text-[#B8860B] dark:text-[#F5B700] hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar Tópico</span>
          </button>
        </div>

        {activeSermon.topics.map((topic, index) => {
          const isEditing = editingTopicId === topic.id;
          const resolvedTopicSlide = resolveTopicSlide(topic, index, slideTheme);
          const isOriginalPreservedTopic = Boolean(resolvedTopicSlide.preserveOriginalVisual);
          const nonEmptyNotes = (topic.notes || []).filter((n) => n.trim().length > 0);

          return (
            <div
              key={topic.id}
              className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 sm:p-5 transition-all shadow-2xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FDF8EC] dark:bg-slate-800 font-mono text-xs font-bold text-[#B8860B] dark:text-[#F5B700] mt-0.5 tabular-nums">
                    {index + 1}
                  </div>

                  <div className="flex-1 min-w-0">
                    {isEditing ? (
                      <div className="space-y-3">
                        <input
                          type="text"
                          aria-label="Título do tópico"
                          value={topic.title}
                          onChange={(e) =>
                            handleUpdateTopic({ ...topic, title: e.target.value })
                          }
                          className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2.5 text-sm font-bold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="sm:col-span-2 flex gap-2">
                            <input
                              type="text"
                              aria-label="Referência Bíblica"
                              placeholder="Referência Bíblica (ex: João 3:16)"
                              value={topic.scriptureReference || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setScriptureLookupError(null);
                                handleUpdateTopic({
                                  ...topic,
                                  scriptureReference: val,
                                  ...(topic.slide
                                    ? { slide: { ...topic.slide, scriptureReference: val || undefined } }
                                    : {}),
                                });
                              }}
                              className="flex-1 min-w-0 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handleLookupScriptureForTopic(topic, index)}
                              disabled={resolvingScriptureTopicId === topic.id}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5B700]/60 bg-[#FDF8EC] dark:bg-amber-500/10 px-3 py-2 text-xs font-bold text-[#9C6F00] dark:text-[#F5B700] hover:bg-[#F5B700]/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              {resolvingScriptureTopicId === topic.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <BookOpen className="w-3.5 h-3.5" />
                              )}
                              <span>Buscar texto</span>
                            </button>
                            {topic.scriptureReference && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={index === 0}
                                  onClick={() => handleShiftPrimaryScripture(topic.id, 'prev')}
                                  className="px-2 py-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                  title="Mover esta passagem bíblica para o slide anterior"
                                >
                                  ◀ Slide Ant.
                                </button>
                                <button
                                  type="button"
                                  disabled={index === activeSermon.topics.length - 1}
                                  onClick={() => handleShiftPrimaryScripture(topic.id, 'next')}
                                  className="px-2 py-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                  title="Mover esta passagem bíblica para o próximo slide"
                                >
                                  Slide Próx. ▶
                                </button>
                              </div>
                            )}
                          </div>
                          <input
                            type="number"
                            aria-label="Minutos do tópico"
                            placeholder="Minutos"
                            value={topic.targetMinutes}
                            onChange={(e) =>
                              handleUpdateTopic({
                                ...topic,
                                targetMinutes: parseInt(e.target.value, 10) || 5,
                              })
                            }
                            className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-[#9C6F00] dark:text-[#F5B700] font-mono focus:border-[#F5B700] focus:outline-none"
                          />
                        </div>

                        {scriptureLookupError && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-400">
                            {scriptureLookupError}
                          </p>
                        )}

                        <textarea
                          rows={2}
                          aria-label="Texto da passagem bíblica"
                          value={topic.scriptureText || ''}
                          onChange={(e) => {
                            const text = e.target.value;
                            handleUpdateTopic({
                              ...topic,
                              scriptureText: text,
                              ...(topic.slide
                                ? { slide: { ...topic.slide, scriptureText: text || undefined } }
                                : {}),
                            });
                          }}
                          placeholder={`Texto bíblico (${bibleVersion}) — clique em "Buscar texto" ou cole o versículo...`}
                          className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs italic text-stone-700 dark:text-slate-200 focus:border-[#F5B700] focus:outline-none"
                        />

                        {isOriginalPreservedTopic ? (
                          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Slide PowerPoint original 100% preservado (visual protegido — adicione suas notas e passagens abaixo).
                            </span>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              placeholder="Título do Slide (PowerPoint)"
                              value={topic.slide?.headline || topic.slideHeadline || ''}
                              onChange={(e) => {
                                const headline = e.target.value;
                                const resolved = resolveTopicSlide(topic, index, slideTheme);
                                handleUpdateTopic({
                                  ...topic,
                                  slideHeadline: headline,
                                  slide: { ...resolved, headline },
                                });
                              }}
                              className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                            />
                            <select
                              aria-label="Layout do slide"
                              value={topic.slide?.layout || topic.slideLayout || 'points'}
                              onChange={(e) => {
                                const layout = e.target.value as SlideLayoutType;
                                const resolved = resolveTopicSlide(topic, index, slideTheme);
                                handleUpdateTopic({
                                  ...topic,
                                  slideLayout: layout,
                                  slide: { ...resolved, layout },
                                });
                              }}
                              className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-[#9C6F00] dark:text-[#F5B700] focus:border-[#F5B700] focus:outline-none"
                            >
                              <option value="hero">Layout: Abertura (Hero)</option>
                              <option value="points">Layout: Tópicos Visuais</option>
                              <option value="scripture">Layout: Destaque Bíblico</option>
                              <option value="appeal">Layout: Aplicação & Apelo</option>
                            </select>
                          </div>
                        )}
                        <RichNotesEditor
                          topicId={topic.id}
                          notes={topic.notes || []}
                          onChangeNotes={(nextNotes) =>
                            handleUpdateTopic({
                              ...topic,
                              notes: nextNotes,
                            })
                          }
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setScriptureLookupError(null);
                            setEditingTopicId(null);
                          }}
                          className="rounded-xl bg-[#F5B700] px-4 py-1.5 text-xs font-bold text-stone-950"
                        >
                          Salvar Alterações
                        </button>
                      </div>
                    ) : (
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                            {topic.title}
                          </h4>
                          <span className="font-mono text-xs text-stone-500 dark:text-slate-400 shrink-0 tabular-nums">
                            {topic.targetMinutes} min
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleSlidePreview(topic.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors shrink-0"
                          >
                            <Presentation className="w-3 h-3" />
                            <span>
                              {expandedSlideTopicIds[topic.id]
                                ? 'Ocultar Slide'
                                : isOriginalPreservedTopic
                                ? 'Slide · Original 100%'
                                : `Slide · ${getSlideLayoutLabel(resolvedTopicSlide.layout)}`}
                            </span>
                          </button>

                          {!isOriginalPreservedTopic && (
                            <button
                              type="button"
                              onClick={() => setStyleModalTopicIndex(index)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800/80 px-2 py-0.5 text-[11px] font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors shrink-0"
                              title="Trocar fundo deste slide individual ou escolher do banco de fundos"
                            >
                              <Palette className="w-3 h-3 text-[#D99B00]" />
                              <span>Fundo</span>
                            </button>
                          )}

                          {(() => {
                            const resolved = resolvedTopicSlide;
                            const currentScale = clampSlideFontScale(
                              topic.fontScale ?? resolved.fontScale ?? 1.0
                            );
                            const updateScale = (delta: number) => {
                              const nextScale = clampSlideFontScale(currentScale + delta);
                              handleUpdateTopic({
                                ...topic,
                                fontScale: nextScale,
                                slide: { ...resolved, fontScale: nextScale },
                              });
                            };
                            return (
                              <div
                                className="inline-flex items-center rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800/80 text-[11px] font-mono font-bold tabular-nums shrink-0"
                                title="Aumentar ou diminuir o tamanho do texto neste slide"
                              >
                                <button
                                  type="button"
                                  onClick={() => updateScale(-0.05)}
                                  disabled={currentScale <= 0.75}
                                  className="px-1.5 py-0.5 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white disabled:opacity-35"
                                  aria-label={`Diminuir texto do slide ${index + 1}`}
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="px-1 text-[#9C6F00] dark:text-[#F5B700]">
                                  {Math.round(currentScale * 100)}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateScale(0.05)}
                                  disabled={currentScale >= 1.5}
                                  className="px-1.5 py-0.5 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white disabled:opacity-35"
                                  aria-label={`Aumentar texto do slide ${index + 1}`}
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })()}
                        </div>

                        {topic.scriptureReference && (
                          <div className="mt-1 space-y-1 group/scripture">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onOpenBibleForTopic(topic)}
                                className="flex items-center gap-1.5 text-xs text-[#9C6F00] dark:text-[#F5B700] hover:underline cursor-pointer font-semibold"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>{topic.scriptureReference}</span>
                                <span className="text-[10px] text-stone-400 dark:text-slate-500 font-normal">
                                  (Ver na Bíblia)
                                </span>
                              </button>
                              <div className="flex items-center gap-1 opacity-90 sm:opacity-0 group-hover/scripture:opacity-100 transition-opacity shrink-0">
                                <button
                                  type="button"
                                  disabled={index === 0}
                                  onClick={() => handleShiftPrimaryScripture(topic.id, 'prev')}
                                  className="px-1.5 py-0.5 rounded border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                  title="Mover esta passagem bíblica para o slide anterior"
                                >
                                  ◀ Slide Ant.
                                </button>
                                <button
                                  type="button"
                                  disabled={index === activeSermon.topics.length - 1}
                                  onClick={() => handleShiftPrimaryScripture(topic.id, 'next')}
                                  className="px-1.5 py-0.5 rounded border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                  title="Mover esta passagem bíblica para o próximo slide"
                                >
                                  Slide Próx. ▶
                                </button>
                              </div>
                            </div>
                            {topic.scriptureText && (
                              <p className="text-xs italic text-stone-600 dark:text-slate-300 border-l-2 border-[#F5B700]/60 pl-2.5 whitespace-pre-line">
                                “{topic.scriptureText}”
                              </p>
                            )}
                          </div>
                        )}

                        {topic.supportingScriptures && topic.supportingScriptures.length > 0 && (
                          <div className="mt-2 space-y-1.5 border-t border-[#EFECE4] dark:border-slate-800/80 pt-2">
                            <span className="text-[11px] font-mono uppercase tracking-wider text-stone-400 block font-semibold">
                              Versículos complementares ({topic.supportingScriptures.length}):
                            </span>
                            <div className="space-y-1">
                              {topic.supportingScriptures.map((sup, supIdx) => (
                                <div
                                  key={`${sup.reference}-${supIdx}`}
                                  className="flex items-center justify-between gap-2 group/sup rounded-lg hover:bg-stone-50 dark:hover:bg-slate-900/60 px-2 py-0.5"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenBibleForTopic({
                                        ...topic,
                                        scriptureReference: sup.reference,
                                        scriptureText: sup.text,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-xs text-[#9C6F00] dark:text-amber-300 hover:underline text-left font-medium"
                                    title={sup.text}
                                  >
                                    <BookOpen className="w-3 h-3 shrink-0" />
                                    <span>{sup.reference}</span>
                                  </button>
                                  <div className="flex items-center gap-1 opacity-90 sm:opacity-0 group-hover/sup:opacity-100 transition-opacity shrink-0">
                                    <button
                                      type="button"
                                      disabled={index === 0}
                                      onClick={() => handleShiftSupportingScripture(topic.id, supIdx, 'prev')}
                                      className="px-1.5 py-0.5 rounded border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                      title="Mover este versículo para o slide anterior"
                                    >
                                      ◀ Slide Ant.
                                    </button>
                                    <button
                                      type="button"
                                      disabled={index === activeSermon.topics.length - 1}
                                      onClick={() => handleShiftSupportingScripture(topic.id, supIdx, 'next')}
                                      className="px-1.5 py-0.5 rounded border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                      title="Mover este versículo para o próximo slide"
                                    >
                                      Slide Próx. ▶
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {nonEmptyNotes.length > 0 ? (
                          <ul className="mt-2 space-y-1.5 text-xs text-stone-600 dark:text-slate-300">
                            {nonEmptyNotes.map((n, i) => (
                              <li
                                key={i}
                                className="flex items-center justify-between gap-2 group/note rounded-lg hover:bg-stone-50 dark:hover:bg-slate-900/60 px-2 py-1"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-stone-400 dark:bg-slate-500 shrink-0" />
                                  <span className="break-words">{renderFormattedNoteLine(n)}</span>
                                </div>
                                <div className="flex items-center gap-1 opacity-90 sm:opacity-0 group-hover/note:opacity-100 transition-opacity shrink-0">
                                  <button
                                    type="button"
                                    disabled={index === 0}
                                    onClick={() => handleShiftNoteLine(topic.id, i, 'prev')}
                                    className="px-1.5 py-0.5 rounded border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                    title="Deslocar parágrafo para o slide anterior"
                                  >
                                    ◀ Slide Ant.
                                  </button>
                                  <button
                                    type="button"
                                    disabled={index === activeSermon.topics.length - 1}
                                    onClick={() => handleShiftNoteLine(topic.id, i, 'next')}
                                    className="px-1.5 py-0.5 rounded border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                                    title="Deslocar parágrafo para o próximo slide"
                                  >
                                    Slide Próx. ▶
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setScriptureLookupError(null);
                                setEditingTopicId(topic.id);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[#F5B700]/70 bg-[#FDF8EC]/70 dark:bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-[#9C6F00] dark:text-[#F5B700] hover:bg-[#F5B700]/20 transition-colors"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>Escrever notas / Adicionar passagem</span>
                            </button>
                          </div>
                        )}

                        {expandedSlideTopicIds[topic.id] && (
                          <div className="mt-3 pt-3 border-t border-[#EFECE4] dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                            <div className="md:col-span-6">
                              <SlideCanvas
                                compact
                                respectSlideTheme
                                aspectRatio={activeSermon.presentationAspect}
                                sermonTitle={activeSermon.title}
                                mainPassage={activeSermon.mainPassage}
                                topics={activeSermon.topics}
                                currentTopicIndex={index}
                                isBlackout={false}
                                slideTheme={slideTheme}
                              />
                            </div>
                            <div className="md:col-span-6 space-y-1.5 text-xs">
                              {(() => {
                                const s = resolvedTopicSlide;
                                return (
                                  <>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#B8860B] dark:text-[#F5B700] font-bold">
                                        {s.preserveOriginalVisual
                                          ? 'SLIDE ORIGINAL 100% PRESERVADO'
                                          : `${s.eyebrow} · ${getSlideLayoutLabel(s.layout)}`}
                                      </span>
                                      <div className="flex items-center gap-2.5">
                                        {!s.preserveOriginalVisual && (
                                          <button
                                            type="button"
                                            onClick={() => setStyleModalTopicIndex(index)}
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9C6F00] dark:text-amber-300 underline"
                                          >
                                            <Palette className="w-3 h-3" />
                                            <span>Trocar Fundo</span>
                                          </button>
                                        )}
                                        {onOpenSlideFullscreen && (
                                          <button
                                            type="button"
                                            data-testid={`editor-slide-fullscreen-btn-${index}`}
                                            onClick={() => onOpenSlideFullscreen(index)}
                                            aria-label={`Abrir slide ${index + 1} em tela cheia`}
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9C6F00] dark:text-amber-300 underline"
                                          >
                                            <Maximize2 className="w-3 h-3" />
                                            <span>Tela cheia</span>
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={onOpenProjection}
                                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9C6F00] dark:text-amber-300 underline"
                                        >
                                          <Tv className="w-3 h-3" />
                                          <span>Telão</span>
                                        </button>
                                      </div>
                                    </div>
                                    {s.headline ? (
                                      <p className="font-display font-bold text-stone-900 dark:text-white text-sm leading-snug">
                                        {s.headline}
                                      </p>
                                    ) : s.preserveOriginalVisual ? (
                                      <p className="text-xs text-stone-500 dark:text-slate-400 leading-snug">
                                        Imagem original do slide preservada sem alterações. Use “Editar tópico” para escrever suas notas e adicionar passagens bíblicas.
                                      </p>
                                    ) : null}
                                    {s.subtitle && (
                                      <p className="text-stone-600 dark:text-slate-300 text-xs leading-snug">
                                        {s.subtitle}
                                      </p>
                                    )}
                                    {s.keyPoints.length > 0 && (
                                      <ul className="space-y-0.5 text-[11px] text-stone-600 dark:text-slate-300 pt-1">
                                        {s.keyPoints.map((kp, kpIdx) => (
                                          <li key={kpIdx} className="flex items-start gap-1.5">
                                            <span className="font-mono text-[#B8860B] dark:text-[#F5B700] font-bold tabular-nums">
                                              0{kpIdx + 1}
                                            </span>
                                            <span>{kp}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                    {s.footerCallout && (
                                      <p className="text-[11px] italic text-[#9C6F00] dark:text-amber-300 pt-1">
                                        “{s.footerCallout}”
                                      </p>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveTopic(index, 'up')}
                    disabled={index === 0}
                    className="p-1 text-stone-400 hover:text-stone-900 dark:hover:text-white disabled:opacity-30"
                    title="Subir"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveTopic(index, 'down')}
                    disabled={index === activeSermon.topics.length - 1}
                    className="p-1 text-stone-400 hover:text-stone-900 dark:hover:text-white disabled:opacity-30"
                    title="Descer"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTopicId(isEditing ? null : topic.id)}
                    className="p-1 text-stone-400 hover:text-[#D99B00]"
                    title="Editar tópico"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  {activeSermon.topics.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteTopic(topic.id)}
                      className="p-1 text-stone-400 hover:text-rose-500"
                      title="Excluir tópico"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <SlideStyleModal
        isOpen={styleModalTopicIndex !== null}
        onClose={() => setStyleModalTopicIndex(null)}
        sermon={activeSermon}
        initialTopicIndex={styleModalTopicIndex ?? 0}
        slideTheme={slideTheme}
        onUpdateSermon={onUpdateSermon}
        backgroundAssets={backgroundAssets}
        onAddBackgroundAssets={onAddBackgroundAssets || (() => {})}
        onRenameBackgroundAsset={onRenameBackgroundAsset || (() => {})}
        onDeleteBackgroundAsset={onDeleteBackgroundAsset || (() => {})}
      />

      <PreachedRecordsModal
        isOpen={isPreachedModalOpen}
        onClose={() => {
          setIsPreachedModalOpen(false);
          setModalSermon(null);
        }}
        sermon={modalSermon || activeSermon}
        onUpdateSermon={(updated) => {
          onUpdateSermon(updated);
          if (modalSermon && modalSermon.id === updated.id) {
            setModalSermon(updated);
          }
        }}
      />
    </div>
  );
};
