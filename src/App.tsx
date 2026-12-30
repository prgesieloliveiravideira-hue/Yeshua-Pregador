/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { User } from 'firebase/auth';
import { Header, ActiveTab, FolderHeaderConfig } from './components/Header';
import { HomeDashboard } from './components/HomeDashboard';
import { PreacherTimer } from './components/PreacherTimer';
import { PulpitView } from './components/PulpitView';
import { MessageEditor, MessagesScreenView } from './components/MessageEditor';
import { SlideProjectionModal } from './components/SlideProjectionModal';
import { SlideCanvas } from './components/SlideCanvas';
import { SlideFullscreenOverlay } from './components/SlideFullscreenOverlay';
import { SlideStyleModal } from './components/SlideStyleModal';
import { resolveSlideOverlayTopicIndex } from './utils/slideFullscreen';
import { apiUrl } from './utils/apiConfig';
import { FlourishModal } from './components/FlourishModal';
import {
  AiPresentationWizardModal,
  WizardStartMode,
} from './components/AiPresentationWizardModal';
import { ImportOutlineModal } from './components/ImportOutlineModal';
import { BibleDrawer } from './components/BibleDrawer';
import { BibleView, HighlightEntry } from './components/BibleView';
import { ScheduleView } from './components/ScheduleView';
import { NotesView } from './components/NotesView';
import { AccountView } from './components/AccountView';
import { DriveConfirmModal, type DriveConfirmAction } from './components/DriveConfirmModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProjectorReceiverView } from './components/ProjectorReceiverView';
import { PresentationLaunchModal } from './components/PresentationLaunchModal';
import { DuplicateSermonModal } from './components/DuplicateSermonModal';
import { ExitAppConfirmModal } from './components/ExitAppConfirmModal';
import { SwitchMp3ConfirmModal } from './components/SwitchMp3ConfirmModal';
import {
  type AppNavLocation,
  readActivePulpitSession,
  readActiveReceiverSession,
  ROOT_HOME_LOCATION,
  recordNavTransition,
  resolveBackNavigation,
  saveActivePulpitSession,
  saveActiveReceiverSession,
} from './utils/appNavigation';
import {
  hasRegisteredBackHandler,
  invokeTopBackHandler,
} from './utils/backNavigationRegistry';
import {
  buildFreshSermonCopy,
  findDuplicateSermon,
  type DuplicateSermonMatch,
} from './utils/sermonDuplicates';
import { DEFAULT_SERMONS } from './data/defaultSermons';
import { parseScriptureReference } from './data/bibleData';
import { fetchBibleChapter } from './utils/bibleClient';
import { useProjectionHost } from './utils/projectionClient';
import {
  formatFixedOccupancyTimeLabel,
  shouldDisconnectOnExitPulpit,
  shouldOpenModalBeforePresenting,
  summarizeRoomStatus,
  type FixedRoomOccupancyInfo,
} from './utils/projectionSessionRules';
import {
  isValidProjectionRoomCode,
  normalizeProjectionCode,
} from './utils/projectionSync';
import { useBluetoothProjectionHost } from './utils/bluetoothClient';
import {
  loadPulpitPrefs,
  PULPIT_PREFS_STORAGE_KEY,
  type PulpitPresentationPrefs,
  serializePulpitPrefs,
} from './utils/pulpitPreferences';
import {
  BIBLE_BANNER_STORAGE_KEY,
  type BibleBannerItem,
  type BibleBannerState,
  addCustomBibleBanner,
  applyBibleBannerToVerseSlide,
  loadBibleBannerState,
  removeCustomBibleBanner,
  resolveActiveBibleBanner,
  selectBibleBanner,
  serializeBibleBannerState,
  setBibleBannerEnabled,
} from './utils/bibleBanners';
import {
  buildSermonBackupBundle,
  buildSingleSermonBackupBundle,
  buildSingleSermonBackupFilename,
  compareRevisionDates,
  mergeCloudAndLocalSermons,
  mergeImportedSermonBackup,
  parseSermonBackupBundle,
  parseStoredSermons,
  reconcileAccountSermons,
  sanitizeId,
  shouldMigrateLocalSermonsForAccount,
} from './utils/sermonSync';
import {
  loadStoredBackgrounds,
  MAX_STORED_BACKGROUNDS,
  mergeCloudAndLocalBackgrounds,
  saveStoredBackgrounds,
} from './utils/backgroundLibrary';
import {
  LOCAL_UPDATED_AT_KEY,
  createRecoveryVaultEntry,
  evaluateSafeSermonSyncReplacement,
  loadAudioBlobLocally,
  loadLastNonEmptySnapshotFromIndexedDb,
  loadRecoveryVaultFromIndexedDb,
  loadSafetySnapshotsFromIndexedDb,
  loadSnapshotFromIndexedDb,
  pickHydratedLocalSnapshot,
  readCompactSafetyMirror,
  readLocalStorageSnapshotFallback,
  readPersistedUnsyncedSermonIds,
  recordSafetySnapshotInIndexedDb,
  requestPersistentBrowserStorage,
  safeLocalStorageSetItem,
  saveAudioBlobLocally,
  saveRecoveryVaultToIndexedDb,
  saveSnapshotToIndexedDb,
  vaultSermonsInIndexedDb,
  writeCompactSafetyMirror,
  writePersistedUnsyncedSermonIds,
  type LocalAppSnapshot,
  type LocalStorageHealth,
  type RecoveryVaultEntry,
  type SafetySnapshotEntry,
} from './utils/localPersistence';
import {
  initGoogleAuth,
  invalidateCachedDriveAccessToken,
  logoutGoogleAccount,
  signInWithGoogleDrive,
} from './utils/googleAuth';
import {
  DriveAuthExpiredError,
  buildDriveBundleFromState,
  deleteDriveFile,
  downloadDriveAudioBlob,
  downloadDriveBackupBundle,
  inspectYeshuaDriveState,
  mergeDriveBundleWithLocalState,
  saveBackupBundleToDrive,
  uploadMp3ToDrive,
  type DriveFileMeta,
  type DriveWorkspaceInspection,
} from './utils/googleDriveSync';
import {
  clearKnownCloudSyncCache,
  deleteBackgroundFromFirestore,
  deleteEventFromFirestore,
  deleteSermonFromFirestore,
  ensureUserAccountDocs,
  fetchUserCloudStateFromFirestore,
  type FirestoreWriteResult,
  pushBackgroundToFirestore,
  pushEventToFirestore,
  pushPreferencesToFirestore,
  pushSermonToFirestore,
  subscribeUserEvents,
  subscribeUserPreferences,
  subscribeUserSermons,
} from './utils/firestoreUserSync';
import { isFirestoreQuotaPaused } from './firebase';
import { sortSermonsByOrder } from './utils/sermonOrdering';
import { EmailPasswordAuthForm } from './components/EmailPasswordAuthForm';
import {
  sendPasswordReset,
  signInWithEmailPassword,
  signUpWithEmailPassword,
} from './utils/emailAuth';
import {
  deleteFileFromFirebaseStorage,
  isCloudStorageUrl,
  isFirebaseStorageUnavailable,
  isFirebaseStorageUrl,
  uploadAudioFileWithFallback,
  uploadFileToFirebaseStorage,
} from './utils/firebaseStorageSync';
import { clampSlideFontScale, clampVersesPerScreen } from './utils/versePagination';
import {
  adjustAudioVolume,
  addSermonAudioTrack,
  buildAudioFieldsUpdate,
  buildAudioStateFromTrack,
  clampAudioVolume,
  evaluateAudioTrackSwitch,
  findAudioTrackIndex,
  formatAudioVolumePercent,
  getSermonAudioTracks,
  isValidMp3FileMeta,
  MAX_MP3_TRACKS_PER_SERMON,
  MAX_MP3_UPLOAD_BYTES,
  updateSermonAudioTrackAt,
  type AudioSwitchEvaluation,
} from './utils/audioSync';
import { IDE_BT_SERVICE_UUID } from './utils/bluetoothProtocol';
import {
  AppUiTheme,
  Sermon,
  SermonTopic,
  BibleVerse,
  ScheduleEvent,
  BibleVersion,
  SlideBackgroundAsset,
  SlideTheme,
  CustomVerseSlide,
  ProjectionAudioState,
  QuickNote,
  VersesPerTelaoScreen,
} from './types';
import {
  Presentation,
  BookOpen,
  Sparkles,
  Clock,
  Tv,
  ChevronRight,
  Copy,
  Check,
  RefreshCw,
  Wifi,
  Link as LinkIcon,
  MonitorPlay,
  ExternalLink,
  Eye,
  EyeOff,
  X,
  Bluetooth,
  Send,
  FileUp,
  AlertCircle,
  Download,
  ArrowLeft,
  HardDrive,
  Palette,
  Minus,
  Plus,
  Music,
  Play,
  Pause,
  Volume2,
  Repeat,
  Hash,
  Power,
  ChevronDown,
  Loader2,
  Maximize2,
} from 'lucide-react';

function readUrlReceiverParams(): { isReceiver: boolean; code: string } {
  if (typeof window === 'undefined') return { isReceiver: false, code: '' };
  const params = new URLSearchParams(window.location.search);
  const telaoFlag = (params.get('telao') || params.get('mode') || '').trim().toLowerCase();
  const codeParam =
    params.get('codigo') || params.get('code') || params.get('sala') || params.get('room') || '';
  const cleanCode = normalizeProjectionCode(codeParam);
  const resolvedCode =
    cleanCode || (telaoFlag === 'fixo' ? 'FIXO' : '');
  const isReceiver =
    telaoFlag === '1' ||
    telaoFlag === 'true' ||
    telaoFlag === 'telao' ||
    telaoFlag === 'fixo' ||
    isValidProjectionRoomCode(cleanCode);
  return { isReceiver, code: resolvedCode };
}

const LAST_CLOUD_UID_KEY = 'ide_app_last_cloud_uid';

function readLastCloudOwnerUid(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(LAST_CLOUD_UID_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writeLastCloudOwnerUid(uid: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (!uid) {
      window.localStorage.removeItem(LAST_CLOUD_UID_KEY);
    } else {
      safeLocalStorageSetItem(window.localStorage, LAST_CLOUD_UID_KEY, uid);
    }
  } catch {}
}

function getSyncedIdsStorageKey(kind: 'sermons' | 'events', uid: string): string {
  return kind === 'sermons'
    ? `ide_app_synced_sermon_ids_${uid}`
    : `ide_app_synced_event_ids_${uid}`;
}

function readSyncedIdsForUid(kind: 'sermons' | 'events', uid: string): Set<string> {
  try {
    if (typeof window === 'undefined') return new Set();
    const raw = window.localStorage.getItem(getSyncedIdsStorageKey(kind, uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch {
    return new Set();
  }
}

const EMPTY_PROJECTION_SERMON: Sermon = {
  id: '__empty__',
  title: 'Nenhuma mensagem selecionada',
  theme: 'Crie ou baixe uma mensagem para projetar',
  mainPassage: 'Salmos 23:1',
  targetTotalMinutes: 35,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  topics: [
    {
      id: '__empty-topic__',
      order: 1,
      title: 'Crie ou selecione uma mensagem',
      targetMinutes: 10,
      notes: ['Abra a aba Mensagens para criar sua primeira pregação.'],
    },
  ],
};

function writeSyncedIdsForUid(
  kind: 'sermons' | 'events',
  uid: string,
  ids: Iterable<string>
): void {
  try {
    if (typeof window === 'undefined') return;
    const list = Array.from(new Set(ids)).slice(0, 500);
    safeLocalStorageSetItem(
      window.localStorage,
      getSyncedIdsStorageKey(kind, uid),
      JSON.stringify(list)
    );
  } catch {}
}

function getPendingDeleteSermonsStorageKey(uid: string): string {
  return `ide_app_pending_delete_sermon_ids_${uid}`;
}

function readPendingDeleteSermonIdsForUid(uid: string): Set<string> {
  try {
    if (typeof window === 'undefined' || !uid) return new Set();
    const raw = window.localStorage.getItem(getPendingDeleteSermonsStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch {
    return new Set();
  }
}

function writePendingDeleteSermonIdsForUid(uid: string, ids: Iterable<string>): void {
  try {
    if (typeof window === 'undefined' || !uid) return;
    const list = Array.from(new Set(ids)).slice(0, 500);
    if (list.length === 0) {
      window.localStorage.removeItem(getPendingDeleteSermonsStorageKey(uid));
      return;
    }
    safeLocalStorageSetItem(
      window.localStorage,
      getPendingDeleteSermonsStorageKey(uid),
      JSON.stringify(list)
    );
  } catch {}
}

function isNavGuardState(state: unknown): boolean {
  return Boolean(
    state && typeof state === 'object' && (state as Record<string, unknown>).__yeshuaNavGuard === true
  );
}

function isNavRootState(state: unknown): boolean {
  return Boolean(
    state && typeof state === 'object' && (state as Record<string, unknown>).__yeshuaRoot === true
  );
}

function armSingleHistoryGuard(): void {
  if (typeof window === 'undefined' || !window.history) return;
  try {
    const currentState = window.history.state;
    if (isNavGuardState(currentState)) return;
    const url = window.location.href;
    if (!isNavRootState(currentState)) {
      window.history.replaceState({ __yeshuaRoot: true }, '', url);
    }
    window.history.pushState({ __yeshuaNavGuard: true }, '', url);
  } catch {
    // Ignore restricted history API environments
  }
}

export default function App() {
  const initialParams = useMemo(() => {
    const urlParams = readUrlReceiverParams();
    if (urlParams.isReceiver) return urlParams;
    if (typeof window !== 'undefined') {
      const savedReceiver = readActiveReceiverSession(window.sessionStorage);
      if (savedReceiver?.isReceiverMode) {
        return { isReceiver: true, code: savedReceiver.code };
      }
    }
    return urlParams;
  }, []);
  const [isReceiverMode, setIsReceiverMode] = useState<boolean>(initialParams.isReceiver);
  const [initialReceiverCode, setInitialReceiverCode] = useState<string>(initialParams.code);
  const [receiverExitConfirmNonce, setReceiverExitConfirmNonce] = useState<number>(0);

  const handleExitReceiverMode = useCallback(() => {
    if (typeof window !== 'undefined') {
      saveActiveReceiverSession(window.sessionStorage, null);
    }
    setIsReceiverMode(false);
    setInitialReceiverCode('');
    if (typeof window !== 'undefined' && window.location.search) {
      try {
        window.history.replaceState({ __yeshuaRoot: true }, '', window.location.pathname);
      } catch {}
    }
  }, []);

  useEffect(() => {
    if (!isReceiverMode || typeof window === 'undefined') return undefined;
    armSingleHistoryGuard();

    const handleGesture = () => {
      armSingleHistoryGuard();
    };

    const handleReceiverPopState = () => {
      armSingleHistoryGuard();
      setReceiverExitConfirmNonce((n) => n + 1);
    };

    window.addEventListener('pointerdown', handleGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleGesture, { capture: true, passive: true });
    window.addEventListener('popstate', handleReceiverPopState);
    return () => {
      window.removeEventListener('pointerdown', handleGesture, true);
      window.removeEventListener('keydown', handleGesture, true);
      window.removeEventListener('popstate', handleReceiverPopState);
    };
  }, [isReceiverMode]);

  if (isReceiverMode) {
    return (
      <ProjectorReceiverView
        initialCode={initialReceiverCode}
        exitConfirmNonce={receiverExitConfirmNonce}
        onExitReceiverMode={handleExitReceiverMode}
      />
    );
  }

  return (
    <PreacherConsoleApp
      onEnterReceiverMode={(prefillCode = '') => {
        setInitialReceiverCode(prefillCode);
        setIsReceiverMode(true);
      }}
    />
  );
}

const DEFAULT_FOLDERS = ['Pregação', 'Estudos Bíblicos', 'Discipulado'];
const DEFAULT_PREACHING_THEMES = ['Oferta', 'Culto', 'Encontro', 'Imersão'];

function PreacherConsoleApp({
  onEnterReceiverMode,
}: {
  onEnterReceiverMode: (prefillCode?: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [uiTheme, setUiTheme] = useState<AppUiTheme>(() => {
    try {
      const saved = localStorage.getItem('ide_app_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {}
    return 'light';
  });

  const [sermons, setSermons] = useState<Sermon[]>(() => {
    try {
      const raw = localStorage.getItem('ide_app_sermons');
      if (raw) {
        const parsed = parseStoredSermons(raw, DEFAULT_SERMONS);
        if (parsed.length > 0) return parsed;
      }
      const mirror = readCompactSafetyMirror(localStorage);
      if (mirror && mirror.sermons.length > 0) {
        return mirror.sermons;
      }
    } catch {}
    return DEFAULT_SERMONS;
  });

  const [folders, setFolders] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_folders');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_FOLDERS;
  });

  const [preachingThemes, setPreachingThemes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_preaching_themes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_PREACHING_THEMES;
  });

  const [quickNotes, setQuickNotes] = useState<QuickNote[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_quick_notes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [messagesView, setMessagesView] = useState<MessagesScreenView>('folders');
  const [selectedFolder, setSelectedFolder] = useState<string>('Pregação');
  const [selectedPreachingTheme, setSelectedPreachingTheme] = useState<string | null>(null);
  const [folderHeader, setFolderHeader] = useState<FolderHeaderConfig | null>(null);
  const [requestedBiblePassage, setRequestedBiblePassage] = useState<{
    book: string;
    chapter: number;
    verse?: number;
    nonce: number;
  } | null>(null);

  const [activeSermonId, setActiveSermonId] = useState<string>(() => {
    try {
      return localStorage.getItem('ide_app_active_sermon_id') || DEFAULT_SERMONS[0].id;
    } catch {
      return DEFAULT_SERMONS[0].id;
    }
  });
  const activeSermonIdRef = useRef(activeSermonId);
  activeSermonIdRef.current = activeSermonId;

  const [preacherName, setPreacherName] = useState<string>(() => {
    try {
      return localStorage.getItem('ide_app_preacher_name') || '';
    } catch {
      return '';
    }
  });

  const [isPulpitActive, setIsPulpitActive] = useState(false);
  const [currentTopicIndex, setCurrentTopicIndex] = useState(0);

  const activeSermon = useMemo(
    () => sermons.find((s) => s.id === activeSermonId) || sermons[0] || null,
    [sermons, activeSermonId]
  );

  const lastActivePulpitSermonRef = useRef<Sermon | null>(null);
  if (activeSermon) {
    lastActivePulpitSermonRef.current = activeSermon;
  }
  const effectivePulpitSermon = activeSermon || lastActivePulpitSermonRef.current;

  const [totalSeconds, setTotalSeconds] = useState((activeSermon?.targetTotalMinutes || 35) * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [bibleVersion, setBibleVersion] = useState<BibleVersion>(() => {
    try {
      const saved = localStorage.getItem('ide_app_bible_version');
      if (saved === 'NVI' || saved === 'ARA' || saved === 'NVT') return saved;
    } catch {}
    return 'NVI';
  });

  const [savedHighlights, setSavedHighlights] = useState<HighlightEntry[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_bible_highlights');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const highlightedVerses = useMemo(() => {
    const map: Record<string, string> = {};
    for (const entry of savedHighlights) {
      map[`${entry.book}:${entry.chapter}:${entry.verse}`] = '#FEF000';
    }
    return map;
  }, [savedHighlights]);

  const [isBlackout, setIsBlackout] = useState(false);
  const [slideTheme, setSlideTheme] = useState<SlideTheme>(() => {
    try {
      const saved = localStorage.getItem('ide_app_slide_theme');
      if (saved === 'noir' || saved === 'gold' || saved === 'minimal' || saved === 'warm') {
        return saved;
      }
    } catch {}
    return 'noir';
  });
  const [customVerseSlide, setCustomVerseSlide] = useState<CustomVerseSlide | null>(null);
  const [bibleBannerState, setBibleBannerState] = useState<BibleBannerState>(() => {
    try {
      return loadBibleBannerState(localStorage.getItem(BIBLE_BANNER_STORAGE_KEY));
    } catch {
      return loadBibleBannerState(null);
    }
  });
  const activeBibleBanner = useMemo(
    () => resolveActiveBibleBanner(bibleBannerState),
    [bibleBannerState]
  );

  useEffect(() => {
    try {
      localStorage.setItem(BIBLE_BANNER_STORAGE_KEY, serializeBibleBannerState(bibleBannerState));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [bibleBannerState]);

  const handleToggleBibleBannerEnabled = useCallback((enabled: boolean) => {
    setBibleBannerState((prev) => setBibleBannerEnabled(prev, enabled));
  }, []);

  const handleSelectBibleBanner = useCallback((bannerId: string) => {
    setBibleBannerState((prev) => selectBibleBanner(prev, bannerId));
  }, []);

  const handleAddCustomBibleBanner = useCallback((banner: BibleBannerItem) => {
    setBibleBannerState((prev) => addCustomBibleBanner(prev, banner));
  }, []);

  const handleRemoveCustomBibleBanner = useCallback((bannerId: string) => {
    setBibleBannerState((prev) => removeCustomBibleBanner(prev, bannerId));
  }, []);

  useEffect(() => {
    setCustomVerseSlide((prev) =>
      prev ? applyBibleBannerToVerseSlide(prev, activeBibleBanner) : null
    );
  }, [activeBibleBanner]);

  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | 'fixed-link' | null>(null);
  const [showAdvancedTelaoTools, setShowAdvancedTelaoTools] = useState(false);

  const [slideFullscreenState, setSlideFullscreenState] = useState<{
    isOpen: boolean;
    topicIndex: number;
    previewOnly?: boolean;
  }>({ isOpen: false, topicIndex: 0 });

  const [launchModalState, setLaunchModalState] = useState<{
    isOpen: boolean;
    mode: 'choose' | 'fixed-conflict';
    sermon: Sermon | null;
    conflict: FixedRoomOccupancyInfo | null;
    allowSkipTelao: boolean;
  }>({
    isOpen: false,
    mode: 'choose',
    sermon: null,
    conflict: null,
    allowSkipTelao: true,
  });

  const [backgroundAssets, setBackgroundAssets] = useState<SlideBackgroundAsset[]>(() =>
    loadStoredBackgrounds()
  );
  const [versesPerScreen, setVersesPerScreen] = useState<VersesPerTelaoScreen>(() => {
    try {
      return clampVersesPerScreen(Number(localStorage.getItem('ide_app_verses_per_screen') || '2'));
    } catch {
      return 2;
    }
  });
  const [verseFontScale, setVerseFontScale] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem('ide_app_verse_font_scale'));
      return Number.isFinite(raw) && raw > 0 ? clampSlideFontScale(raw) : 1.0;
    } catch {
      return 1.0;
    }
  });
  const [pulpitPrefs, setPulpitPrefs] = useState<PulpitPresentationPrefs>(() => {
    try {
      return loadPulpitPrefs(localStorage.getItem(PULPIT_PREFS_STORAGE_KEY));
    } catch {
      return loadPulpitPrefs(null);
    }
  });

  const handleChangePulpitPrefs = useCallback((next: PulpitPresentationPrefs) => {
    setPulpitPrefs(next);
    try {
      safeLocalStorageSetItem(localStorage, PULPIT_PREFS_STORAGE_KEY, serializePulpitPrefs(next));
    } catch {}
  }, []);

  const [slideStyleModalIndex, setSlideStyleModalIndex] = useState<number | null>(null);
  const [projectionAudioState, setProjectionAudioState] = useState<ProjectionAudioState | null>(() => {
    const initialSermon = activeSermon;
    const tracks = getSermonAudioTracks(initialSermon);
    return buildAudioStateFromTrack(tracks[0]);
  });
  const [pendingTelaoAudioSwitch, setPendingTelaoAudioSwitch] = useState<{
    sermon: Sermon;
    trackIndex: number;
    evaluation: Extract<AudioSwitchEvaluation, { action: 'confirm-switch' }>;
  } | null>(null);
  const trackDefaultsSigRef = useRef<string>('');

  const [isProjectionOpen, setIsProjectionOpen] = useState(false);
  const [isFlourishOpen, setIsFlourishOpen] = useState(false);
  const [isAiWizardOpen, setIsAiWizardOpen] = useState(false);
  const [aiWizardSource, setAiWizardSource] = useState<WizardStartMode>('active-sermon');
  const [aiWizardInitialStep, setAiWizardInitialStep] = useState<1 | 2>(1);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExitConfirmOpen, setIsExitConfirmOpen] = useState(false);
  const [exitFallbackNotice, setExitFallbackNotice] = useState(false);
  const [pendingDuplicateSermon, setPendingDuplicateSermon] = useState<{
    incoming: Sermon;
    match: DuplicateSermonMatch;
    source: 'ai-wizard' | 'import';
    openProjectionAfter?: boolean;
  } | null>(null);
  const [isBibleDrawerOpen, setIsBibleDrawerOpen] = useState(false);
  const [bibleDrawerTarget, setBibleDrawerTarget] = useState<{
    topicId?: string;
    book: string;
    chapter: number;
    verse?: number;
  }>({ book: 'Romanos', chapter: 8 });

  const [events, setEvents] = useState<ScheduleEvent[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_schedule_events');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [
      {
        id: 'ev-1',
        title: 'Culto de Celebração Dominical',
        churchOrLocation: 'Igreja Sede Central',
        date: '2026-11-15',
        time: '19:30',
        durationMinutes: 35,
        sermonId: DEFAULT_SERMONS[0].id,
        status: 'scheduled',
      },
      {
        id: 'ev-2',
        title: 'Quarta-feira de Ensino e Oração',
        churchOrLocation: 'Templo Betel',
        date: '2026-11-18',
        time: '20:00',
        durationMinutes: 40,
        sermonId: DEFAULT_SERMONS[1].id,
        status: 'scheduled',
      },
    ];
  });

  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isHydratingLocalStore, setIsHydratingLocalStore] = useState(true);
  const [localStorageQuotaHit, setLocalStorageQuotaHit] = useState(false);
  const [storageHealthMeta, setStorageHealthMeta] = useState<{
    persisted: boolean;
    usageBytes: number | null;
    quotaBytes: number | null;
  }>({ persisted: false, usageBytes: null, quotaBytes: null });

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [dismissedLoginPrompt, setDismissedLoginPrompt] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ide_app_dismissed_login') === '1';
    } catch {
      return false;
    }
  });
  const [hasEverSignedIn, setHasEverSignedIn] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ide_app_has_logged_in') === '1';
    } catch {
      return false;
    }
  });

  const [driveInspection, setDriveInspection] = useState<DriveWorkspaceInspection | null>(null);
  const [isInspectingDrive, setIsInspectingDrive] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveFeedback, setDriveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lastDriveSyncAt, setLastDriveSyncAt] = useState<string | null>(null);
  const [lastDriveFileId, setLastDriveFileId] = useState<string | null>(null);
  const [pendingDriveAction, setPendingDriveAction] = useState<DriveConfirmAction | null>(null);

  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'quota-paused'
  >('idle');
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const [isSyncingCloudManual, setIsSyncingCloudManual] = useState(false);
  const [cloudSyncFeedback, setCloudSyncFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isLoadingInitialCloudStock, setIsLoadingInitialCloudStock] = useState(false);
  const [isRefreshingCloudStock, setIsRefreshingCloudStock] = useState(false);
  const [recoveryVaultEntries, setRecoveryVaultEntries] = useState<RecoveryVaultEntry[]>([]);
  const [safetySnapshots, setSafetySnapshots] = useState<SafetySnapshotEntry[]>([]);

  const sermonsRef = useRef(sermons);
  sermonsRef.current = sermons;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const backgroundAssetsRef = useRef(backgroundAssets);
  backgroundAssetsRef.current = backgroundAssets;
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const preachingThemesRef = useRef(preachingThemes);
  preachingThemesRef.current = preachingThemes;
  const quickNotesRef = useRef(quickNotes);
  quickNotesRef.current = quickNotes;
  const savedHighlightsRef = useRef(savedHighlights);
  savedHighlightsRef.current = savedHighlights;
  const bibleVersionRef = useRef(bibleVersion);
  bibleVersionRef.current = bibleVersion;
  const slideThemeRef = useRef(slideTheme);
  slideThemeRef.current = slideTheme;
  const uiThemeRef = useRef(uiTheme);
  uiThemeRef.current = uiTheme;

  const isHydratingFromCloudRef = useRef(false);
  const cloudSyncBootstrappedUidRef = useRef<string | null>(null);
  const lastCloudRefreshAtRef = useRef<number>(0);
  const cloudRefreshInFlightRef = useRef<boolean>(false);
  const cloudRefreshTimerRef = useRef<number | null>(null);
  const lastCloudSermonSigRef = useRef<Map<string, string>>(new Map());
  const lastCloudEventSigRef = useRef<Map<string, string>>(new Map());
  const lastCloudBgSigRef = useRef<Map<string, string>>(new Map());
  const pendingCloudSermonIdsRef = useRef<Set<string>>(
    new Set(
      readPersistedUnsyncedSermonIds(
        typeof window !== 'undefined' ? window.localStorage : null
      )
    )
  );
  const pendingDeleteSermonIdsRef = useRef<Set<string>>(new Set());
  const syncedSermonIdsRef = useRef<Set<string>>(new Set());
  const syncedEventIdsRef = useRef<Set<string>>(new Set());
  const lastCloudPrefsSigRef = useRef<string>('');
  const driveSyncTimeoutRef = useRef<number | null>(null);
  const lastUploadedBundleHashRef = useRef<string>('');
  const resolvedBlobUrlsRef = useRef<Map<string, string>>(new Map());
  const restoredPulpitSessionRef = useRef(false);

  const defaultSermonIds = useMemo(() => new Set(DEFAULT_SERMONS.map((s) => s.id)), []);

  const markLocalSermonPending = useCallback((id: string) => {
    const cleanId = sanitizeId(id, 'sermon');
    pendingCloudSermonIdsRef.current.add(cleanId);
    writePersistedUnsyncedSermonIds(
      typeof window !== 'undefined' ? window.localStorage : null,
      pendingCloudSermonIdsRef.current
    );
  }, []);

  const clearLocalSermonPending = useCallback((id: string) => {
    const cleanId = sanitizeId(id, 'sermon');
    if (pendingCloudSermonIdsRef.current.delete(cleanId)) {
      writePersistedUnsyncedSermonIds(
        typeof window !== 'undefined' ? window.localStorage : null,
        pendingCloudSermonIdsRef.current
      );
    }
  }, []);

  const projectionHost = useProjectionHost({
    sermon: isPulpitActive
      ? effectivePulpitSermon || EMPTY_PROJECTION_SERMON
      : activeSermon || EMPTY_PROJECTION_SERMON,
    currentTopicIndex,
    isBlackout,
    slideTheme,
    customVerseSlide,
    audioState: projectionAudioState,
    hostIdentityUid: googleUser?.uid || null,
  });

  const btHost = useBluetoothProjectionHost({
    code: projectionHost.pairingCode,
    sermon: isPulpitActive
      ? effectivePulpitSermon || EMPTY_PROJECTION_SERMON
      : activeSermon || EMPTY_PROJECTION_SERMON,
    currentTopicIndex,
    slideTheme,
    isBlackout,
    customVerseSlide,
  });

  useEffect(() => {
    const root = document.documentElement;
    if (uiTheme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('ide_app_theme', uiTheme);
    } catch {}
  }, [uiTheme]);

  useEffect(() => {
    if (activeTab !== 'sermons') {
      setFolderHeader(null);
    }
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined' || isPulpitActive) return;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab, messagesView, selectedFolder, selectedPreachingTheme, isPulpitActive]);

  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      try {
        const [
          idbSnapshot,
          lastNonEmptySnapshot,
          vaultList,
          snapshotHistory,
          storageInfo,
        ] = await Promise.all([
          loadSnapshotFromIndexedDb(),
          loadLastNonEmptySnapshotFromIndexedDb(),
          loadRecoveryVaultFromIndexedDb(),
          loadSafetySnapshotsFromIndexedDb(),
          requestPersistentBrowserStorage(),
        ]);
        if (cancelled) return;
        setStorageHealthMeta(storageInfo);
        setRecoveryVaultEntries(vaultList);
        setSafetySnapshots(snapshotHistory);

        const lsSnapshot = readLocalStorageSnapshotFallback(localStorage, DEFAULT_SERMONS);
        const picked = pickHydratedLocalSnapshot({
          indexedDbSnapshot: idbSnapshot,
          lastNonEmptySnapshot,
          localStorageSnapshot: lsSnapshot,
          defaultSermonIds,
        });

        if (picked) {
          if (Array.isArray(picked.sermons) && picked.sermons.length > 0) {
            setSermons(picked.sermons);
          }
          if (Array.isArray(picked.folders) && picked.folders.length > 0) {
            setFolders(picked.folders);
          }
          if (Array.isArray(picked.preachingThemes) && picked.preachingThemes.length > 0) {
            setPreachingThemes(picked.preachingThemes);
          }
          if (Array.isArray(picked.quickNotes)) {
            setQuickNotes(picked.quickNotes);
          }
          if (Array.isArray(picked.events) && picked.events.length > 0) {
            setEvents(picked.events);
          }
          if (Array.isArray(picked.backgroundAssets) && picked.backgroundAssets.length > 0) {
            setBackgroundAssets(picked.backgroundAssets);
          }
          if (Array.isArray(picked.savedHighlights)) {
            setSavedHighlights(picked.savedHighlights);
          }
          if (typeof picked.preacherName === 'string' && picked.preacherName) {
            setPreacherName(picked.preacherName);
          }
          if (picked.activeSermonId) {
            setActiveSermonId(picked.activeSermonId);
          }
          if (picked.bibleVersion) {
            setBibleVersion(picked.bibleVersion);
          }
          if (picked.slideTheme) {
            setSlideTheme(picked.slideTheme);
          }
          if (picked.versesPerScreen) {
            setVersesPerScreen(clampVersesPerScreen(picked.versesPerScreen));
          }
          if (typeof picked.verseFontScale === 'number') {
            setVerseFontScale(clampSlideFontScale(picked.verseFontScale));
          }
          if (picked.lastDriveSyncAt) {
            setLastDriveSyncAt(picked.lastDriveSyncAt);
          }
          if (picked.lastDriveFileId) {
            setLastDriveFileId(picked.lastDriveFileId);
          }
        }
      } catch (err) {
        console.warn('Local snapshot hydration failed:', err);
      } finally {
        if (!cancelled) {
          setIsHydratingLocalStore(false);
        }
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [defaultSermonIds]);

  const buildLocalSnapshotPayload = useCallback(
    (): LocalAppSnapshot => ({
      version: 1,
      updatedAt: Date.now(),
      sermons,
      folders,
      preachingThemes,
      quickNotes,
      events,
      backgroundAssets,
      savedHighlights,
      preacherName,
      activeSermonId,
      bibleVersion,
      slideTheme,
      uiTheme,
      versesPerScreen,
      verseFontScale,
      ...(lastDriveSyncAt ? { lastDriveSyncAt } : {}),
      ...(lastDriveFileId ? { lastDriveFileId } : {}),
    }),
    [
      sermons,
      folders,
      preachingThemes,
      quickNotes,
      events,
      backgroundAssets,
      savedHighlights,
      preacherName,
      activeSermonId,
      bibleVersion,
      slideTheme,
      uiTheme,
      versesPerScreen,
      verseFontScale,
      lastDriveSyncAt,
      lastDriveFileId,
    ]
  );

  useEffect(() => {
    if (isHydratingLocalStore) return;
    let quotaHit = false;
    const storeWrite = (k: string, v: string) => {
      const res = safeLocalStorageSetItem(localStorage, k, v);
      if (res.quotaExceeded) quotaHit = true;
    };
    const nowTs = Date.now();
    storeWrite('ide_app_sermons', JSON.stringify(sermons));
    storeWrite(LOCAL_UPDATED_AT_KEY, String(nowTs));
    storeWrite('ide_app_folders', JSON.stringify(folders));
    storeWrite('ide_app_preaching_themes', JSON.stringify(preachingThemes));
    storeWrite('ide_app_quick_notes', JSON.stringify(quickNotes));
    storeWrite('ide_app_schedule_events', JSON.stringify(events));
    storeWrite('ide_app_bible_highlights', JSON.stringify(savedHighlights));
    storeWrite('ide_app_active_sermon_id', activeSermonId);
    storeWrite('ide_app_preacher_name', preacherName);
    storeWrite('ide_app_bible_version', bibleVersion);
    storeWrite('ide_app_slide_theme', slideTheme);
    storeWrite('ide_app_verses_per_screen', String(versesPerScreen));
    storeWrite('ide_app_verse_font_scale', String(verseFontScale));
    writeCompactSafetyMirror(localStorage, sermons);
    if (!saveStoredBackgrounds(backgroundAssets)) {
      quotaHit = true;
    }
    setLocalStorageQuotaHit(quotaHit);

    const snapshotPayload = buildLocalSnapshotPayload();
    const timer = window.setTimeout(() => {
      void saveSnapshotToIndexedDb(snapshotPayload);
      void recordSafetySnapshotInIndexedDb(snapshotPayload, 'auto').then((nextSnaps) => {
        setSafetySnapshots(nextSnaps);
      });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    isHydratingLocalStore,
    sermons,
    folders,
    preachingThemes,
    quickNotes,
    events,
    backgroundAssets,
    savedHighlights,
    activeSermonId,
    preacherName,
    bibleVersion,
    slideTheme,
    versesPerScreen,
    verseFontScale,
    buildLocalSnapshotPayload,
  ]);

  useEffect(() => {
    if (isHydratingLocalStore || typeof window === 'undefined') return;
    const flushLocal = () => {
      try {
        const snap = buildLocalSnapshotPayload();
        void saveSnapshotToIndexedDb(snap);
      } catch {}
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushLocal();
    };
    window.addEventListener('pagehide', flushLocal);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushLocal);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isHydratingLocalStore, buildLocalSnapshotPayload]);

  useEffect(() => {
    if (isHydratingLocalStore || typeof window === 'undefined') return;
    if (!restoredPulpitSessionRef.current) {
      restoredPulpitSessionRef.current = true;
      const saved = readActivePulpitSession(window.sessionStorage);
      if (saved?.isPulpitActive) {
        const found = sermonsRef.current.find((s) => s.id === saved.sermonId);
        if (found) {
          setActiveSermonId(found.id);
          setCurrentTopicIndex(
            Math.max(0, Math.min(saved.currentTopicIndex || 0, Math.max(0, found.topics.length - 1)))
          );
          setTotalSeconds((found.targetTotalMinutes || 35) * 60);
          setIsPulpitActive(true);
        }
      }
      return;
    }

    if (isPulpitActive && effectivePulpitSermon) {
      saveActivePulpitSession(window.sessionStorage, {
        isPulpitActive: true,
        sermonId: effectivePulpitSermon.id,
        currentTopicIndex,
        updatedAt: Date.now(),
      });
    } else {
      saveActivePulpitSession(window.sessionStorage, null);
    }
  }, [isHydratingLocalStore, isPulpitActive, effectivePulpitSermon, currentTopicIndex]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isPulpitActive || isRunning) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isPulpitActive, isRunning]);

  const applyReconciledCloudSermons = useCallback(
    (
      uid: string,
      cloudSermons: Sermon[],
      options: {
        fromCache: boolean;
        nonDestructiveMode?: boolean;
        preserveCustomLocalOnEmptyCloud?: boolean;
      }
    ) => {
      const prevIds = syncedSermonIdsRef.current;
      const lastOwnerUid = readLastCloudOwnerUid();
      const result = reconcileAccountSermons({
        cloudSermons,
        localSermons: sermonsRef.current,
        defaultSermons: DEFAULT_SERMONS,
        defaultSermonIds,
        previouslySyncedIds: prevIds,
        lastCloudOwnerUid: lastOwnerUid,
        currentUid: uid,
        fromCache: options.fromCache,
        protectedIds: pendingCloudSermonIdsRef.current,
        pendingDeleteIds: pendingDeleteSermonIdsRef.current,
        nonDestructiveMode: options.nonDestructiveMode,
        preserveCustomLocalOnEmptyCloud: options.preserveCustomLocalOnEmptyCloud,
      });

      const safety = evaluateSafeSermonSyncReplacement({
        previousSermons: sermonsRef.current,
        incomingSermons: result.sermons,
        defaultSermonIds,
        allowEmptyResult: false,
      });

      if (!safety.blocked && safety.safeSermons.length > 0) {
        isHydratingFromCloudRef.current = true;
        setSermons(safety.safeSermons);
        window.setTimeout(() => {
          isHydratingFromCloudRef.current = false;
        }, 0);
      }

      if (result.displacedSermons.length > 0) {
        const vaultEntries = result.displacedSermons.map((d) =>
          createRecoveryVaultEntry(
            d.sermon,
            d.reason === 'account-switch' ? 'account-switch' : 'cloud-conflict',
            d.reason === 'account-switch' ? 'Salvo ao trocar conta' : 'Conflito na nuvem'
          )
        );
        void vaultSermonsInIndexedDb(vaultEntries).then(setRecoveryVaultEntries);
      }

      syncedSermonIdsRef.current = result.nextSyncedIds;
      writeSyncedIdsForUid('sermons', uid, result.nextSyncedIds);
      writeLastCloudOwnerUid(uid);

      for (const s of result.sermonsToUpload) {
        markLocalSermonPending(s.id);
        void pushSermonToFirestore(uid, s).then((res) => {
          if (res.ok) clearLocalSermonPending(s.id);
        });
      }

      for (const cs of cloudSermons) {
        lastCloudSermonSigRef.current.set(sanitizeId(cs.id, 'sermon'), JSON.stringify(cs));
      }

      return result;
    },
    [defaultSermonIds, markLocalSermonPending, clearLocalSermonPending]
  );

  const loadCloudStock = useCallback(
    async (user: User, mode: 'initial' | 'refresh' = 'refresh') => {
      if (isFirestoreQuotaPaused()) {
        setCloudSyncStatus('quota-paused');
        return;
      }
      if (cloudRefreshInFlightRef.current) return;
      cloudRefreshInFlightRef.current = true;
      lastCloudRefreshAtRef.current = Date.now();
      if (mode === 'initial') setIsLoadingInitialCloudStock(true);
      else setIsRefreshingCloudStock(true);
      setCloudSyncStatus('syncing');

      try {
        await ensureUserAccountDocs(user);
        const cloud = await fetchUserCloudStateFromFirestore(user.uid);
        if (!cloud) {
          setCloudSyncStatus(isFirestoreQuotaPaused() ? 'quota-paused' : 'idle');
          return;
        }

        const pendingDel = readPendingDeleteSermonIdsForUid(user.uid);
        pendingDeleteSermonIdsRef.current = pendingDel;
        for (const delId of Array.from(pendingDel)) {
          const delRes = await deleteSermonFromFirestore(user.uid, delId);
          if (delRes.ok) {
            pendingDel.delete(delId);
          }
        }
        writePendingDeleteSermonIdsForUid(user.uid, pendingDel);

        applyReconciledCloudSermons(user.uid, cloud.sermons, {
          fromCache: cloud.sermonsFromCache,
          preserveCustomLocalOnEmptyCloud: true,
        });

        if (cloud.events.length > 0) {
          isHydratingFromCloudRef.current = true;
          setEvents((prev) => {
            const byId = new Map(prev.map((e) => [sanitizeId(e.id, 'event'), e]));
            for (const ce of cloud.events) {
              byId.set(sanitizeId(ce.id, 'event'), ce);
              lastCloudEventSigRef.current.set(sanitizeId(ce.id, 'event'), JSON.stringify(ce));
            }
            return Array.from(byId.values());
          });
          window.setTimeout(() => {
            isHydratingFromCloudRef.current = false;
          }, 0);
        }

        if (cloud.backgroundAssets.length > 0) {
          setBackgroundAssets((prev) =>
            mergeCloudAndLocalBackgrounds({
              cloudAssets: cloud.backgroundAssets,
              localAssets: prev,
              fromCache: cloud.sermonsFromCache,
            })
          );
          for (const bg of cloud.backgroundAssets) {
            lastCloudBgSigRef.current.set(sanitizeId(bg.id, 'bg'), JSON.stringify(bg));
          }
        }

        if (cloud.preferences) {
          const prefs = cloud.preferences;
          isHydratingFromCloudRef.current = true;
          if (prefs.bibleVersion) setBibleVersion(prefs.bibleVersion);
          if (prefs.slideTheme) setSlideTheme(prefs.slideTheme);
          if (prefs.uiTheme) setUiTheme(prefs.uiTheme);
          if (prefs.folders && prefs.folders.length > 0) setFolders(prefs.folders);
          if (prefs.preachingThemes && prefs.preachingThemes.length > 0) {
            setPreachingThemes(prefs.preachingThemes);
          }
          if (prefs.quickNotes) setQuickNotes(prefs.quickNotes);
          if (prefs.savedHighlights) setSavedHighlights(prefs.savedHighlights);
          if (prefs.activeSermonId && !pendingCloudSermonIdsRef.current.size) {
            setActiveSermonId(prefs.activeSermonId);
          }
          window.setTimeout(() => {
            isHydratingFromCloudRef.current = false;
          }, 0);
        }

        setCloudSyncStatus('synced');
        setLastCloudSyncAt(new Date().toISOString());
      } catch (err) {
        console.warn('Cloud stock load failed:', err);
        setCloudSyncStatus(isFirestoreQuotaPaused() ? 'quota-paused' : 'idle');
      } finally {
        cloudRefreshInFlightRef.current = false;
        setIsLoadingInitialCloudStock(false);
        setIsRefreshingCloudStock(false);
      }
    },
    [applyReconciledCloudSermons]
  );

  const scheduleThrottledCloudRefresh = useCallback(
    (user: User) => {
      const elapsed = Date.now() - lastCloudRefreshAtRef.current;
      if (elapsed > 25000) {
        void loadCloudStock(user, 'refresh');
        return;
      }
      if (cloudRefreshTimerRef.current) window.clearTimeout(cloudRefreshTimerRef.current);
      cloudRefreshTimerRef.current = window.setTimeout(() => {
        void loadCloudStock(user, 'refresh');
      }, Math.max(1500, 25000 - elapsed));
    },
    [loadCloudStock]
  );

  const refreshDriveInspection = useCallback(async (token: string | null) => {
    if (!token) {
      setDriveInspection(null);
      return;
    }
    setIsInspectingDrive(true);
    setDriveError(null);
    try {
      const info = await inspectYeshuaDriveState(token);
      setDriveInspection(info);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        invalidateCachedDriveAccessToken();
        setDriveAccessToken(null);
      }
      setDriveError(err instanceof Error ? err.message : 'Erro ao verificar Google Drive.');
    } finally {
      setIsInspectingDrive(false);
    }
  }, []);

  useEffect(() => {
    const unsub = initGoogleAuth((snapshot) => {
      setGoogleUser(snapshot.user);
      setDriveAccessToken(snapshot.accessToken);
      setIsCheckingAuth(snapshot.isCheckingAuth);
      if (snapshot.user) {
        setHasEverSignedIn(true);
        try {
          safeLocalStorageSetItem(localStorage, 'ide_app_has_logged_in', '1');
        } catch {}
        syncedSermonIdsRef.current = readSyncedIdsForUid('sermons', snapshot.user.uid);
        syncedEventIdsRef.current = readSyncedIdsForUid('events', snapshot.user.uid);
        pendingDeleteSermonIdsRef.current = readPendingDeleteSermonIdsForUid(snapshot.user.uid);
      } else {
        cloudSyncBootstrappedUidRef.current = null;
        clearKnownCloudSyncCache();
        setCloudSyncStatus('idle');
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!googleUser) return;
    if (cloudSyncBootstrappedUidRef.current !== googleUser.uid) {
      cloudSyncBootstrappedUidRef.current = googleUser.uid;
      void loadCloudStock(googleUser, 'initial');
    }

    const unsubSermons = subscribeUserSermons(googleUser.uid, ({ sermons: cloudSermons, fromCache }) => {
      applyReconciledCloudSermons(googleUser.uid, cloudSermons, {
        fromCache,
        nonDestructiveMode: true,
        preserveCustomLocalOnEmptyCloud: true,
      });
    });

    const unsubEvents = subscribeUserEvents(googleUser.uid, ({ events: cloudEvents }) => {
      if (cloudEvents.length === 0) return;
      isHydratingFromCloudRef.current = true;
      setEvents((prev) => {
        const byId = new Map(prev.map((e) => [sanitizeId(e.id, 'event'), e]));
        for (const ce of cloudEvents) {
          byId.set(sanitizeId(ce.id, 'event'), ce);
        }
        return Array.from(byId.values());
      });
      window.setTimeout(() => {
        isHydratingFromCloudRef.current = false;
      }, 0);
    });

    const unsubPrefs = subscribeUserPreferences(googleUser.uid, ({ preferences }) => {
      if (!preferences) return;
      isHydratingFromCloudRef.current = true;
      if (preferences.bibleVersion) setBibleVersion(preferences.bibleVersion);
      if (preferences.slideTheme) setSlideTheme(preferences.slideTheme);
      if (preferences.uiTheme) setUiTheme(preferences.uiTheme);
      if (preferences.folders && preferences.folders.length > 0) setFolders(preferences.folders);
      if (preferences.preachingThemes && preferences.preachingThemes.length > 0) {
        setPreachingThemes(preferences.preachingThemes);
      }
      if (preferences.quickNotes) setQuickNotes(preferences.quickNotes);
      if (preferences.savedHighlights) setSavedHighlights(preferences.savedHighlights);
      window.setTimeout(() => {
        isHydratingFromCloudRef.current = false;
      }, 0);
    });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleThrottledCloudRefresh(googleUser);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      unsubSermons();
      unsubEvents();
      unsubPrefs();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [googleUser, loadCloudStock, applyReconciledCloudSermons, scheduleThrottledCloudRefresh]);

  useEffect(() => {
    if (driveAccessToken) {
      void refreshDriveInspection(driveAccessToken);
    }
  }, [driveAccessToken, refreshDriveInspection]);

  useEffect(() => {
    if (!googleUser || isHydratingLocalStore || isHydratingFromCloudRef.current) return;
    if (isFirestoreQuotaPaused()) {
      setCloudSyncStatus('quota-paused');
      return;
    }

    const uid = googleUser.uid;
    const syncTimer = window.setTimeout(() => {
      for (const s of sermons) {
        const cleanId = sanitizeId(s.id, 'sermon');
        if (defaultSermonIds.has(s.id) && !shouldMigrateLocalSermonsForAccount(readLastCloudOwnerUid(), uid)) {
          continue;
        }
        const sig = JSON.stringify(s);
        if (lastCloudSermonSigRef.current.get(cleanId) !== sig) {
          lastCloudSermonSigRef.current.set(cleanId, sig);
          markLocalSermonPending(s.id);
          void pushSermonToFirestore(uid, s).then((res) => {
            if (res.ok) {
              clearLocalSermonPending(s.id);
              syncedSermonIdsRef.current.add(cleanId);
              writeSyncedIdsForUid('sermons', uid, syncedSermonIdsRef.current);
              setCloudSyncStatus('synced');
              setLastCloudSyncAt(new Date().toISOString());
            } else if (res.quotaPaused) {
              setCloudSyncStatus('quota-paused');
            }
          });
        }
      }

      for (const ev of events) {
        const cleanId = sanitizeId(ev.id, 'event');
        const sig = JSON.stringify(ev);
        if (lastCloudEventSigRef.current.get(cleanId) !== sig) {
          lastCloudEventSigRef.current.set(cleanId, sig);
          void pushEventToFirestore(uid, ev);
        }
      }

      for (const bg of backgroundAssets) {
        const cleanId = sanitizeId(bg.id, 'bg');
        const sig = JSON.stringify(bg);
        if (lastCloudBgSigRef.current.get(cleanId) !== sig) {
          lastCloudBgSigRef.current.set(cleanId, sig);
          void pushBackgroundToFirestore(uid, bg);
        }
      }

      const prefsPayload = {
        bibleVersion,
        slideTheme,
        activeSermonId,
        savedHighlights,
        folders,
        preachingThemes,
        quickNotes,
        uiTheme,
      };
      const prefsSig = JSON.stringify(prefsPayload);
      if (lastCloudPrefsSigRef.current !== prefsSig) {
        lastCloudPrefsSigRef.current = prefsSig;
        void pushPreferencesToFirestore(uid, prefsPayload);
      }
    }, 900);

    return () => window.clearTimeout(syncTimer);
  }, [
    googleUser,
    isHydratingLocalStore,
    sermons,
    events,
    backgroundAssets,
    bibleVersion,
    slideTheme,
    activeSermonId,
    savedHighlights,
    folders,
    preachingThemes,
    quickNotes,
    uiTheme,
    defaultSermonIds,
    markLocalSermonPending,
    clearLocalSermonPending,
  ]);

  useEffect(() => {
    const sermon = isPulpitActive ? effectivePulpitSermon : activeSermon;
    const tracks = getSermonAudioTracks(sermon);
    const sig = `${sermon?.id || ''}::${tracks
      .map((t) => `${t.url}|${t.fileName}|${t.defaultVolume}|${t.loop}`)
      .join(';')}`;
    if (trackDefaultsSigRef.current === sig) return;
    trackDefaultsSigRef.current = sig;

    setProjectionAudioState((prev) => {
      if (tracks.length === 0) return null;
      const idx = findAudioTrackIndex(tracks, prev?.url);
      return buildAudioStateFromTrack(tracks[idx >= 0 ? idx : 0], prev);
    });
  }, [isPulpitActive, effectivePulpitSermon, activeSermon]);

  useEffect(() => {
    if (!isRunning) return undefined;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning]);

  const handleTogglePlay = useCallback(() => setIsRunning((r) => !r), []);
  const handleResetTimer = useCallback(() => {
    setIsRunning(false);
    setElapsedSeconds(0);
  }, []);
  const handleAddMinutes = useCallback((minutes: number) => {
    setTotalSeconds((prev) => Math.max(60, prev + minutes * 60));
  }, []);
  const handleSetTotalMinutes = useCallback((minutes: number) => {
    setTotalSeconds(Math.max(60, minutes * 60));
  }, []);

  const handleChangeUiTheme = useCallback((theme: AppUiTheme) => {
    setUiTheme(theme);
  }, []);

  const launchPulpitNow = useCallback((sermon: Sermon) => {
    setActiveSermonId(sermon.id);
    setCurrentTopicIndex(0);
    setTotalSeconds((sermon.targetTotalMinutes || 35) * 60);
    setElapsedSeconds(0);
    setIsRunning(false);
    setIsBlackout(false);
    setCustomVerseSlide(null);
    setIsPulpitActive(true);
  }, []);

  const handleRequestFixedTransmission = useCallback(async () => {
    const occupancy = await projectionHost.checkFixedRoomOccupancy();
    if (occupancy.occupiedByOtherDevice) {
      setLaunchModalState((prev) => ({
        ...prev,
        isOpen: true,
        mode: 'fixed-conflict',
        conflict: occupancy,
      }));
      return;
    }
    await projectionHost.startFixedTransmission(false);
    if (launchModalState.sermon) {
      const targetSermon = launchModalState.sermon;
      setLaunchModalState((prev) => ({ ...prev, isOpen: false, sermon: null }));
      launchPulpitNow(targetSermon);
    } else {
      setLaunchModalState((prev) => ({ ...prev, isOpen: false }));
    }
  }, [projectionHost, launchModalState.sermon, launchPulpitNow]);

  const handleConfirmFixedTakeover = useCallback(async () => {
    await projectionHost.startFixedTransmission(true);
    const targetSermon = launchModalState.sermon;
    setLaunchModalState((prev) => ({ ...prev, isOpen: false, sermon: null, conflict: null }));
    if (targetSermon) launchPulpitNow(targetSermon);
  }, [projectionHost, launchModalState.sermon, launchPulpitNow]);

  const handleConfirmCodeTransmission = useCallback(() => {
    projectionHost.startCodeTransmission();
    const targetSermon = launchModalState.sermon;
    setLaunchModalState((prev) => ({ ...prev, isOpen: false, sermon: null, conflict: null }));
    if (targetSermon) launchPulpitNow(targetSermon);
  }, [projectionHost, launchModalState.sermon, launchPulpitNow]);

  const handleEnterPulpitWithSermon = useCallback(
    (sermon: Sermon) => {
      if (shouldOpenModalBeforePresenting(projectionHost.transmissionTarget)) {
        setLaunchModalState({
          isOpen: true,
          mode: 'choose',
          sermon,
          conflict: null,
          allowSkipTelao: true,
        });
        return;
      }
      launchPulpitNow(sermon);
    },
    [projectionHost.transmissionTarget, launchPulpitNow]
  );

  const commitFreshSermonRecord = useCallback(
    (incoming: Sermon, options?: { openProjectionAfter?: boolean; openEditor?: boolean }) => {
      const fresh = buildFreshSermonCopy(incoming, sermonsRef.current);
      setSermons((prev) => [fresh, ...prev]);
      setActiveSermonId(fresh.id);
      markLocalSermonPending(fresh.id);
      if (options?.openEditor) {
        setActiveTab('sermons');
        setMessagesView('editor');
      }
      if (options?.openProjectionAfter) {
        setIsProjectionOpen(true);
      }
      return fresh;
    },
    [markLocalSermonPending]
  );

  const enqueueSermonWithDuplicateCheck = useCallback(
    (
      incoming: Sermon,
      source: 'ai-wizard' | 'import',
      openProjectionAfter = false
    ) => {
      const match = findDuplicateSermon(sermonsRef.current, incoming);
      if (match) {
        setPendingDuplicateSermon({ incoming, match, source, openProjectionAfter });
        return;
      }
      commitFreshSermonRecord(incoming, {
        openProjectionAfter,
        openEditor: true,
      });
    },
    [commitFreshSermonRecord]
  );

  const handleResolveDuplicateReplace = useCallback(() => {
    if (!pendingDuplicateSermon) return;
    const { incoming, match, openProjectionAfter } = pendingDuplicateSermon;
    const targetId = match.existing.id;
    const updated: Sermon = {
      ...incoming,
      id: targetId,
      createdAt: match.existing.createdAt || incoming.createdAt,
      updatedAt: new Date().toISOString(),
      folder: match.existing.folder || incoming.folder,
      subFolder: match.existing.subFolder || incoming.subFolder,
      isFavorite: match.existing.isFavorite ?? incoming.isFavorite,
    };
    setSermons((prev) => prev.map((s) => (s.id === targetId ? updated : s)));
    setActiveSermonId(targetId);
    markLocalSermonPending(targetId);
    setPendingDuplicateSermon(null);
    setActiveTab('sermons');
    setMessagesView('editor');
    if (openProjectionAfter) setIsProjectionOpen(true);
  }, [pendingDuplicateSermon, markLocalSermonPending]);

  const handleResolveDuplicateKeepBoth = useCallback(() => {
    if (!pendingDuplicateSermon) return;
    const { incoming, openProjectionAfter } = pendingDuplicateSermon;
    setPendingDuplicateSermon(null);
    commitFreshSermonRecord(incoming, {
      openProjectionAfter,
      openEditor: true,
    });
  }, [pendingDuplicateSermon, commitFreshSermonRecord]);

  const handleCreateSermon = useCallback(
    (folderName?: string, subFolderName?: string): string => {
      const nowIso = new Date().toISOString();
      const targetFolder = folderName || selectedFolder || folders[0] || 'Pregação';
      const newSermon: Sermon = {
        id: `sermon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: 'Nova Mensagem Sem Título',
        theme: '',
        mainPassage: 'Salmos 23:1',
        targetTotalMinutes: 35,
        createdAt: nowIso,
        updatedAt: nowIso,
        folder: targetFolder,
        ...(subFolderName ? { subFolder: subFolderName } : {}),
        topics: [
          {
            id: `topic-${Date.now()}-1`,
            order: 1,
            title: 'Introdução e Texto Base',
            targetMinutes: 10,
            notes: [''],
          },
          {
            id: `topic-${Date.now()}-2`,
            order: 2,
            title: 'Desenvolvimento da Palavra',
            targetMinutes: 15,
            notes: [''],
          },
          {
            id: `topic-${Date.now()}-3`,
            order: 3,
            title: 'Conclusão e Apelo',
            targetMinutes: 10,
            notes: [''],
          },
        ],
      };
      setSermons((prev) => [newSermon, ...prev]);
      setActiveSermonId(newSermon.id);
      markLocalSermonPending(newSermon.id);
      return newSermon.id;
    },
    [selectedFolder, folders, markLocalSermonPending]
  );

  const handleUpdateSermon = useCallback(
    (updated: Sermon) => {
      const stamped: Sermon = {
        ...updated,
        updatedAt: new Date().toISOString(),
      };
      setSermons((prev) => prev.map((s) => (s.id === stamped.id ? stamped : s)));
      markLocalSermonPending(stamped.id);
      if (stamped.id === activeSermonIdRef.current) {
        setTotalSeconds((stamped.targetTotalMinutes || 35) * 60);
      }
    },
    [markLocalSermonPending]
  );

  const handleDeleteSermon = useCallback(
    (id: string) => {
      const target = sermonsRef.current.find((s) => s.id === id);
      if (target) {
        const entry = createRecoveryVaultEntry(target, 'deleted', 'Excluída pelo usuário');
        void vaultSermonsInIndexedDb([entry]).then(setRecoveryVaultEntries);
      }
      const snapshot = buildLocalSnapshotPayload();
      void recordSafetySnapshotInIndexedDb(snapshot, 'pre-delete', 0).then(setSafetySnapshots);

      setSermons((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (activeSermonIdRef.current === id) {
          setActiveSermonId(next[0]?.id || '');
        }
        return next;
      });
      clearLocalSermonPending(id);

      const cleanId = sanitizeId(id, 'sermon');
      if (googleUser) {
        pendingDeleteSermonIdsRef.current.add(cleanId);
        writePendingDeleteSermonIdsForUid(googleUser.uid, pendingDeleteSermonIdsRef.current);
        void deleteSermonFromFirestore(googleUser.uid, id).then((res) => {
          if (res.ok) {
            pendingDeleteSermonIdsRef.current.delete(cleanId);
            writePendingDeleteSermonIdsForUid(googleUser.uid, pendingDeleteSermonIdsRef.current);
          }
        });
      }
    },
    [buildLocalSnapshotPayload, clearLocalSermonPending, googleUser]
  );

  const handleRestoreVaultEntry = useCallback(
    (vaultId: string) => {
      const entry = recoveryVaultEntries.find((v) => v.vaultId === vaultId);
      if (!entry) return;
      const restored = buildFreshSermonCopy(entry.sermon, sermonsRef.current);
      setSermons((prev) => [restored, ...prev]);
      setActiveSermonId(restored.id);
      markLocalSermonPending(restored.id);
      const nextVault = recoveryVaultEntries.filter((v) => v.vaultId !== vaultId);
      setRecoveryVaultEntries(nextVault);
      void saveRecoveryVaultToIndexedDb(nextVault);
      setBackupFeedback({
        type: 'success',
        message: `Mensagem "${entry.sermon.title}" restaurada com sucesso.`,
      });
    },
    [recoveryVaultEntries, markLocalSermonPending]
  );

  const handleDeleteVaultEntry = useCallback(
    (vaultId: string) => {
      const nextVault = recoveryVaultEntries.filter((v) => v.vaultId !== vaultId);
      setRecoveryVaultEntries(nextVault);
      void saveRecoveryVaultToIndexedDb(nextVault);
    },
    [recoveryVaultEntries]
  );

  const handleRestoreSafetySnapshot = useCallback(
    (snapshotId: string) => {
      const found = safetySnapshots.find((s) => s.id === snapshotId);
      if (!found?.snapshot) return;
      const snap = found.snapshot;
      if (Array.isArray(snap.sermons) && snap.sermons.length > 0) {
        setSermons(snap.sermons);
        for (const s of snap.sermons) {
          markLocalSermonPending(s.id);
        }
        setActiveSermonId(snap.activeSermonId || snap.sermons[0].id);
      }
      if (Array.isArray(snap.folders) && snap.folders.length > 0) setFolders(snap.folders);
      if (Array.isArray(snap.preachingThemes) && snap.preachingThemes.length > 0) {
        setPreachingThemes(snap.preachingThemes);
      }
      if (Array.isArray(snap.quickNotes)) setQuickNotes(snap.quickNotes);
      if (Array.isArray(snap.events)) setEvents(snap.events);
      setBackupFeedback({
        type: 'success',
        message: `Ponto de restauração com ${snap.sermons.length} mensagens aplicado.`,
      });
    },
    [safetySnapshots, markLocalSermonPending]
  );

  const handleCreateManualSafetySnapshot = useCallback(() => {
    const snap = buildLocalSnapshotPayload();
    void recordSafetySnapshotInIndexedDb(snap, 'manual', 0).then((nextSnaps) => {
      setSafetySnapshots(nextSnaps);
      setBackupFeedback({
        type: 'success',
        message: `Ponto de restauração manual salvo (${snap.sermons.length} mensagens).`,
      });
    });
  }, [buildLocalSnapshotPayload]);

  const handleCreateFolder = useCallback((folderName: string) => {
    const clean = folderName.trim();
    if (!clean) return;
    setFolders((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  }, []);

  const handleDeleteFolder = useCallback((folderName: string) => {
    setFolders((prev) => prev.filter((f) => f !== folderName));
    setSermons((prev) =>
      prev.map((s) => (s.folder === folderName ? { ...s, folder: DEFAULT_FOLDERS[0] } : s))
    );
  }, []);

  const handleToggleFavoriteSermon = useCallback(
    (id: string) => {
      setSermons((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, isFavorite: !s.isFavorite, updatedAt: new Date().toISOString() } : s
        )
      );
      markLocalSermonPending(id);
    },
    [markLocalSermonPending]
  );

  const handleMoveSermonToFolder = useCallback(
    (id: string, folderName: string) => {
      setSermons((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, folder: folderName, updatedAt: new Date().toISOString() } : s
        )
      );
      markLocalSermonPending(id);
    },
    [markLocalSermonPending]
  );

  const handleCreatePreachingTheme = useCallback((themeName: string) => {
    const clean = themeName.trim();
    if (!clean) return;
    setPreachingThemes((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  }, []);

  const handleDeletePreachingTheme = useCallback((themeName: string) => {
    setPreachingThemes((prev) => prev.filter((t) => t !== themeName));
    setSermons((prev) =>
      prev.map((s) => (s.subFolder === themeName ? { ...s, subFolder: undefined } : s))
    );
  }, []);

  const handleMoveSermonToSubFolder = useCallback(
    (id: string, subFolderName: string) => {
      setSermons((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, subFolder: subFolderName, updatedAt: new Date().toISOString() } : s
        )
      );
      markLocalSermonPending(id);
    },
    [markLocalSermonPending]
  );

  const handleReorderSermons = useCallback((orderedIds: string[]) => {
    setSermons((prev) => sortSermonsByOrder(prev, orderedIds));
  }, []);

  const handleSaveNotes = useCallback((notes: QuickNote[]) => {
    setQuickNotes(notes);
  }, []);

  const handleApplyFlourishOutline = useCallback(
    (sermon: Sermon) => {
      commitFreshSermonRecord(sermon, { openEditor: true });
      setIsFlourishOpen(false);
    },
    [commitFreshSermonRecord]
  );

  const openAiWizard = useCallback((source: WizardStartMode = 'active-sermon', step: 1 | 2 = 1) => {
    setAiWizardSource(source);
    setAiWizardInitialStep(step);
    setIsAiWizardOpen(true);
  }, []);

  const handleImportAndOpenAiWizard = useCallback(
    (sermon: Sermon) => {
      setIsImportOpen(false);
      const match = findDuplicateSermon(sermonsRef.current, sermon);
      if (match) {
        setPendingDuplicateSermon({
          incoming: sermon,
          match,
          source: 'ai-wizard',
          openProjectionAfter: false,
        });
        return;
      }
      commitFreshSermonRecord(sermon, { openEditor: false });
      openAiWizard('active-sermon', 2);
    },
    [commitFreshSermonRecord, openAiWizard]
  );

  const handleApplyWizardToActiveSermon = useCallback(
    (updatedSermon: Sermon, openProjectionAfter = false) => {
      handleUpdateSermon(updatedSermon);
      setIsAiWizardOpen(false);
      setActiveTab('sermons');
      setMessagesView('editor');
      if (openProjectionAfter) setIsProjectionOpen(true);
    },
    [handleUpdateSermon]
  );

  const handleCreateNewSermonFromWizard = useCallback(
    (newSermon: Sermon, openProjectionAfter = false) => {
      setIsAiWizardOpen(false);
      enqueueSermonWithDuplicateCheck(newSermon, 'ai-wizard', openProjectionAfter);
    },
    [enqueueSermonWithDuplicateCheck]
  );

  const handleSelectSermon = useCallback((id: string) => {
    setActiveSermonId(id);
    const found = sermonsRef.current.find((s) => s.id === id);
    if (found) {
      setTotalSeconds((found.targetTotalMinutes || 35) * 60);
    }
    setCurrentTopicIndex(0);
  }, []);

  const handleChangeBibleVersion = useCallback((v: BibleVersion) => setBibleVersion(v), []);
  const handleChangeSlideTheme = useCallback((t: SlideTheme) => setSlideTheme(t), []);

  const handleOpenBibleForTopic = useCallback((topic: SermonTopic) => {
    const parsed = topic.scriptureReference
      ? parseScriptureReference(topic.scriptureReference)
      : null;
    setBibleDrawerTarget({
      topicId: topic.id,
      book: parsed?.book.name || 'Romanos',
      chapter: parsed?.chapter || 8,
      verse: parsed?.verseStart,
    });
    setIsBibleDrawerOpen(true);
  }, []);

  const handleToggleBibleHighlight = useCallback(
    (verse: BibleVerse) => {
      setSavedHighlights((prev) => {
        const exists = prev.some(
          (h) => h.book === verse.book && h.chapter === verse.chapter && h.verse === verse.verse
        );
        if (exists) {
          return prev.filter(
            (h) =>
              !(h.book === verse.book && h.chapter === verse.chapter && h.verse === verse.verse)
          );
        }
        return [
          {
            key: `${verse.book}:${verse.chapter}:${verse.verse}`,
            book: verse.book,
            chapter: verse.chapter,
            verse: verse.verse,
            text: verse.text,
            version: verse.version,
          },
          ...prev,
        ];
      });
    },
    []
  );

  const handleToggleDrawerHighlight = useCallback(
    (book: string, chapter: number, verseNum: number) => {
      setSavedHighlights((prev) => {
        const exists = prev.some(
          (h) => h.book === book && h.chapter === chapter && h.verse === verseNum
        );
        if (exists) {
          return prev.filter(
            (h) => !(h.book === book && h.chapter === chapter && h.verse === verseNum)
          );
        }
        void fetchBibleChapter(bibleVersionRef.current, book, chapter).then((res) => {
          const found = res.verses.find((v) => v.verse === verseNum);
          if (!found) return;
          setSavedHighlights((cur) => {
            if (cur.some((h) => h.book === book && h.chapter === chapter && h.verse === verseNum)) {
              return cur;
            }
            return [
              {
                key: `${book}:${chapter}:${verseNum}`,
                book,
                chapter,
                verse: verseNum,
                text: found.text,
                version: found.version,
              },
              ...cur,
            ];
          });
        });
        return prev;
      });
    },
    []
  );

  const handleUpdateTopicScripture = useCallback(
    (topicId: string, scriptureRef: string, scriptureText: string) => {
      const current = sermonsRef.current.find((s) => s.id === activeSermonIdRef.current);
      if (!current) return;
      const updatedTopics = current.topics.map((t) =>
        t.id === topicId
          ? { ...t, scriptureReference: scriptureRef, scriptureText }
          : t
      );
      handleUpdateSermon({ ...current, topics: updatedTopics });
    },
    [handleUpdateSermon]
  );

  const handleProjectBibleVerse = useCallback(
    (verse: BibleVerse) => {
      setCustomVerseSlide(
        applyBibleBannerToVerseSlide(
          {
            reference: verse.reference || `${verse.book} ${verse.chapter}:${verse.verse}`,
            text: verse.text,
            version: verse.version,
            fontScale: verseFontScale,
          },
          activeBibleBanner
        )
      );
      setIsBlackout(false);
    },
    [verseFontScale, activeBibleBanner]
  );

  const activeSlideFontScale = useMemo(() => {
    if (customVerseSlide) {
      return clampSlideFontScale(customVerseSlide.fontScale ?? verseFontScale);
    }
    const targetSermon = isPulpitActive ? effectivePulpitSermon : activeSermon;
    const topic = targetSermon?.topics[currentTopicIndex];
    return clampSlideFontScale(topic?.slide?.fontScale ?? topic?.fontScale ?? 1.0);
  }, [
    customVerseSlide,
    verseFontScale,
    isPulpitActive,
    effectivePulpitSermon,
    activeSermon,
    currentTopicIndex,
  ]);

  const handleAdjustActiveFontScale = useCallback(
    (delta: number) => {
      if (customVerseSlide) {
        const nextScale = clampSlideFontScale(
          (customVerseSlide.fontScale ?? verseFontScale) + delta
        );
        setVerseFontScale(nextScale);
        setCustomVerseSlide((prev) => (prev ? { ...prev, fontScale: nextScale } : null));
        return;
      }
      const targetSermon = isPulpitActive ? effectivePulpitSermon : activeSermon;
      if (!targetSermon) return;
      const topic = targetSermon.topics[currentTopicIndex];
      if (!topic) return;
      const nextScale = clampSlideFontScale((topic.slide?.fontScale ?? topic.fontScale ?? 1.0) + delta);
      const nextTopics = targetSermon.topics.map((t, idx) =>
        idx === currentTopicIndex
          ? {
              ...t,
              fontScale: nextScale,
              ...(t.slide ? { slide: { ...t.slide, fontScale: nextScale } } : {}),
            }
          : t
      );
      handleUpdateSermon({ ...targetSermon, topics: nextTopics });
    },
    [
      customVerseSlide,
      verseFontScale,
      isPulpitActive,
      effectivePulpitSermon,
      activeSermon,
      currentTopicIndex,
      handleUpdateSermon,
    ]
  );

  const handleAddBackgroundAssets = useCallback((assets: SlideBackgroundAsset[]) => {
    setBackgroundAssets((prev) => {
      const existingIds = new Set(prev.map((a) => a.id));
      const merged = [...assets.filter((a) => !existingIds.has(a.id)), ...prev];
      return merged.slice(0, MAX_STORED_BACKGROUNDS);
    });
  }, []);

  const handleRenameBackgroundAsset = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setBackgroundAssets((prev) =>
      prev.map((a) => (a.id === id ? { ...a, name: clean, updatedAt: new Date().toISOString() } : a))
    );
  }, []);

  const handleDeleteBackgroundAsset = useCallback(
    (id: string) => {
      setBackgroundAssets((prev) => prev.filter((a) => a.id !== id));
      if (googleUser) {
        void deleteBackgroundFromFirestore(googleUser.uid, id);
      }
    },
    [googleUser]
  );

  const handleCopyPairingValue = useCallback(
    async (text: string, key: 'code' | 'link' | 'fixed-link') => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        window.setTimeout(() => {
          setCopiedKey((cur) => (cur === key ? null : cur));
        }, 2000);
      } catch {}
    },
    []
  );

  const handleSelectTopicAndClearVerse = useCallback((index: number) => {
    setCustomVerseSlide(null);
    setCurrentTopicIndex(index);
  }, []);

  const ensurePlayableAudioUrl = useCallback(
    async (
      track: NonNullable<Sermon['audioTrack']>,
      sermonId: string,
      _trackIndex?: number
    ): Promise<string> => {
      const rawUrl = track.url || '';
      if (rawUrl.startsWith('/api/')) {
        return apiUrl(rawUrl);
      }
      if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
        return rawUrl;
      }
      if (rawUrl.startsWith('blob:')) {
        return rawUrl;
      }
      const cacheKey = `${sermonId}::${track.id || track.fileName}`;
      const cached = resolvedBlobUrlsRef.current.get(cacheKey);
      if (cached) return cached;

      const localRec = await loadAudioBlobLocally(track.id || cacheKey);
      if (localRec?.blob) {
        const objectUrl = URL.createObjectURL(localRec.blob);
        resolvedBlobUrlsRef.current.set(cacheKey, objectUrl);
        return objectUrl;
      }
      if (track.driveFileId && driveAccessToken) {
        try {
          const blob = await downloadDriveAudioBlob(driveAccessToken, track.driveFileId);
          await saveAudioBlobLocally({
            key: track.id || cacheKey,
            blob,
            fileName: track.fileName,
            mimeType: blob.type || 'audio/mpeg',
            driveFileId: track.driveFileId,
            updatedAt: Date.now(),
          });
          const objectUrl = URL.createObjectURL(blob);
          resolvedBlobUrlsRef.current.set(cacheKey, objectUrl);
          return objectUrl;
        } catch {}
      }
      return rawUrl;
    },
    [driveAccessToken]
  );

  const activateTelaoAudioTrack = useCallback(
    async (sermon: Sermon, trackIndex: number, isPlaying: boolean) => {
      const tracks = getSermonAudioTracks(sermon);
      const track = tracks[trackIndex];
      if (!track) return;
      const playableUrl = await ensurePlayableAudioUrl(track, sermon.id, trackIndex);
      setProjectionAudioState((prev) => ({
        url: playableUrl || track.url,
        fileName: track.fileName,
        isPlaying,
        volume: clampAudioVolume(prev?.volume ?? track.defaultVolume, track.defaultVolume),
        loop: track.loop,
        commandSeq: (prev?.commandSeq ?? 0) + 1,
      }));
    },
    [ensurePlayableAudioUrl]
  );

  const handleToggleAudioPlay = useCallback(
    (trackIndex?: number) => {
      const sermon = isPulpitActive ? effectivePulpitSermon : activeSermon;
      if (!sermon) return;
      const tracks = getSermonAudioTracks(sermon);
      if (tracks.length === 0) return;

      const currentIdx = findAudioTrackIndex(tracks, projectionAudioState?.url);
      const targetIdx =
        typeof trackIndex === 'number' && trackIndex >= 0 && trackIndex < tracks.length
          ? trackIndex
          : currentIdx >= 0
          ? currentIdx
          : 0;
      const targetTrack = tracks[targetIdx];
      if (!targetTrack) return;

      const evaluation = evaluateAudioTrackSwitch({
        isCurrentlyPlaying: Boolean(projectionAudioState?.isPlaying),
        currentTrackIndex: currentIdx,
        currentUrl: projectionAudioState?.url,
        currentFileName: projectionAudioState?.fileName,
        targetIndex: targetIdx,
        targetTrack,
      });

      if (evaluation.action === 'pause-current') {
        setProjectionAudioState((prev) =>
          prev ? { ...prev, isPlaying: false, commandSeq: (prev.commandSeq ?? 0) + 1 } : null
        );
        return;
      }

      if (evaluation.action === 'confirm-switch') {
        setPendingTelaoAudioSwitch({ sermon, trackIndex: targetIdx, evaluation });
        return;
      }

      void activateTelaoAudioTrack(sermon, targetIdx, true);
    },
    [isPulpitActive, effectivePulpitSermon, activeSermon, projectionAudioState, activateTelaoAudioTrack]
  );

  const handleConfirmTelaoAudioSwitch = useCallback(() => {
    if (!pendingTelaoAudioSwitch) return;
    const { sermon, trackIndex } = pendingTelaoAudioSwitch;
    setPendingTelaoAudioSwitch(null);
    void activateTelaoAudioTrack(sermon, trackIndex, true);
  }, [pendingTelaoAudioSwitch, activateTelaoAudioTrack]);

  const handleQuickUploadPresentationAudio = useCallback(
    async (file: File) => {
      const sermon = isPulpitActive ? effectivePulpitSermon : activeSermon;
      if (!sermon) return;
      if (!isValidMp3FileMeta(file.name, file.type) || file.size > MAX_MP3_UPLOAD_BYTES) return;
      const uploaded = await uploadAudioFileWithFallback({
        uid: googleUser?.uid || null,
        file,
        fileName: file.name,
        contentType: file.type || 'audio/mpeg',
        prefixId: sermon.id,
      });
      const newTrack = {
        id: `mp3-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url: uploaded.url,
        fileName: uploaded.fileName,
        defaultVolume: 0.7,
        loop: true,
      };
      await saveAudioBlobLocally({
        key: newTrack.id,
        blob: file,
        fileName: uploaded.fileName,
        mimeType: file.type || 'audio/mpeg',
        updatedAt: Date.now(),
      });
      const res = addSermonAudioTrack(sermon, newTrack);
      const updatedFields = buildAudioFieldsUpdate(res.tracks);
      handleUpdateSermon({ ...sermon, ...updatedFields });
    },
    [isPulpitActive, effectivePulpitSermon, activeSermon, googleUser, handleUpdateSermon]
  );

  const handleAdjustAudioVolume = useCallback((delta: number) => {
    setProjectionAudioState((prev) =>
      prev ? { ...prev, volume: adjustAudioVolume(prev.volume, delta), commandSeq: (prev.commandSeq ?? 0) + 1 } : null
    );
  }, []);

  const handleSetAudioVolume = useCallback((volume: number) => {
    setProjectionAudioState((prev) =>
      prev ? { ...prev, volume: clampAudioVolume(volume), commandSeq: (prev.commandSeq ?? 0) + 1 } : null
    );
  }, []);

  const handleToggleAudioLoop = useCallback(() => {
    setProjectionAudioState((prev) =>
      prev ? { ...prev, loop: !prev.loop, commandSeq: (prev.commandSeq ?? 0) + 1 } : null
    );
  }, []);

  const triggerJsonFileDownload = useCallback((payload: unknown, fileName: string) => {
    const serialized = JSON.stringify(payload, null, 2);
    const blob = new Blob([serialized], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const handleExportBackup = useCallback(() => {
    try {
      const bundle = buildSermonBackupBundle({
        sermons,
        folders,
        preachingThemes,
        quickNotes,
        events,
        backgroundAssets,
        savedHighlights,
        preacherName,
        bibleVersion,
        slideTheme,
      });
      const dateSlug = new Date().toISOString().slice(0, 10);
      triggerJsonFileDownload(bundle, `yeshua-backup-${dateSlug}.json`);
      setBackupFeedback({
        type: 'success',
        message: `Backup exportado com ${sermons.length} mensagens.`,
      });
    } catch (err) {
      setBackupFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao exportar backup.',
      });
    }
  }, [
    sermons,
    folders,
    preachingThemes,
    quickNotes,
    events,
    backgroundAssets,
    savedHighlights,
    preacherName,
    bibleVersion,
    slideTheme,
    triggerJsonFileDownload,
  ]);

  const handleExportSingleSermonBackup = useCallback(
    (sermon: Sermon) => {
      try {
        const bundle = buildSingleSermonBackupBundle({
          sermon,
          backgroundAssets,
        });
        const fileName = buildSingleSermonBackupFilename(sermon.title);
        triggerJsonFileDownload(bundle, fileName);
        return {
          ok: true,
          fileName,
          message: `Arquivo "${fileName}" baixado com sucesso.`,
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Erro ao exportar mensagem.',
        };
      }
    },
    [backgroundAssets, triggerJsonFileDownload]
  );

  const handleShareSingleSermonBackup = useCallback(
    async (sermon: Sermon) => {
      try {
        const bundle = buildSingleSermonBackupBundle({ sermon, backgroundAssets });
        const fileName = buildSingleSermonBackupFilename(sermon.title);
        const file = new File([JSON.stringify(bundle, null, 2)], fileName, {
          type: 'application/json',
        });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: sermon.title });
          return { ok: true, fileName, message: 'Mensagem compartilhada.' };
        }
        triggerJsonFileDownload(bundle, fileName);
        return { ok: true, fileName, message: `Arquivo "${fileName}" baixado.` };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Compartilhamento cancelado.',
        };
      }
    },
    [backgroundAssets, triggerJsonFileDownload]
  );

  const handleImportBackupFile = useCallback(
    async (file: File) => {
      try {
        const raw = await file.text();
        const parsed = parseSermonBackupBundle(raw);
        if (!parsed) {
          const msg = 'Arquivo de backup inválido ou incompatível.';
          setBackupFeedback({ type: 'error', message: msg });
          return { ok: false, message: msg };
        }
        const merged = mergeImportedSermonBackup({
          existingSermons: sermonsRef.current,
          incomingSermons: parsed.sermons,
          scope: parsed.scope,
        });
        setSermons(merged.sermons);
        for (const id of merged.touchedSermonIds) {
          markLocalSermonPending(id);
        }
        if (parsed.folders.length > 0) {
          setFolders((prev) => Array.from(new Set([...prev, ...parsed.folders])));
        }
        if (parsed.preachingThemes.length > 0) {
          setPreachingThemes((prev) => Array.from(new Set([...prev, ...parsed.preachingThemes])));
        }
        if (parsed.backgroundAssets.length > 0) {
          setBackgroundAssets((prev) => {
            const byId = new Map(prev.map((b) => [b.id, b]));
            for (const b of parsed.backgroundAssets) byId.set(b.id, b);
            return Array.from(byId.values()).slice(0, MAX_STORED_BACKGROUNDS);
          });
        }
        const msg =
          parsed.scope === 'single-sermon'
            ? `Mensagem "${parsed.sermons[0]?.title || 'importada'}" carregada com sucesso.`
            : `Backup restaurado: ${merged.addedCount} adicionadas, ${merged.updatedCount} atualizadas.`;
        setBackupFeedback({ type: 'success', message: msg });
        return {
          ok: true,
          message: msg,
          scope: parsed.scope,
          importedSermonId: merged.touchedSermonIds[0],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao importar arquivo.';
        setBackupFeedback({ type: 'error', message: msg });
        return { ok: false, message: msg };
      }
    },
    [markLocalSermonPending]
  );

  const applyMergedDriveState = useCallback(
    (incoming: NonNullable<ReturnType<typeof parseSermonBackupBundle>>) => {
      const { merged, addedSermons, updatedSermons } = mergeDriveBundleWithLocalState(
        {
          sermons: sermonsRef.current,
          folders: foldersRef.current,
          preachingThemes: preachingThemesRef.current,
          quickNotes: quickNotesRef.current,
          events: eventsRef.current,
          backgroundAssets: backgroundAssetsRef.current,
          savedHighlights: savedHighlightsRef.current,
          preacherName,
          bibleVersion: bibleVersionRef.current,
          slideTheme: slideThemeRef.current,
        },
        incoming,
        defaultSermonIds
      );
      setSermons(merged.sermons);
      for (const s of merged.sermons) markLocalSermonPending(s.id);
      setFolders(merged.folders);
      setPreachingThemes(merged.preachingThemes);
      setQuickNotes(merged.quickNotes);
      setEvents(merged.events);
      setBackgroundAssets(merged.backgroundAssets);
      setSavedHighlights(merged.savedHighlights);
      return { addedSermons, updatedSermons };
    },
    [preacherName, defaultSermonIds, markLocalSermonPending]
  );

  const handleSignInGoogle = useCallback(async () => {
    setIsSigningInGoogle(true);
    setAuthNotice(null);
    try {
      const res = await signInWithGoogleDrive();
      setGoogleUser(res.user);
      setDriveAccessToken(res.accessToken);
      setDismissedLoginPrompt(false);
      safeLocalStorageSetItem(localStorage, 'ide_app_dismissed_login', '0');
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Falha ao entrar com Google.');
    } finally {
      setIsSigningInGoogle(false);
    }
  }, []);

  const handleSignInEmailPassword = useCallback(
    async ({ email, password }: { email: string; password: string }) => {
      setAuthNotice(null);
      await signInWithEmailPassword({ email, password });
    },
    []
  );

  const handleSignUpEmailPassword = useCallback(
    async ({ email, password, displayName }: { email: string; password: string; displayName?: string }) => {
      setAuthNotice(null);
      await signUpWithEmailPassword({ email, password, displayName });
    },
    []
  );

  const handleSendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordReset(email);
  }, []);

  const handleSignOutGoogle = useCallback(async () => {
    await logoutGoogleAccount();
    setDriveAccessToken(null);
    setDriveInspection(null);
    setAuthNotice(null);
  }, []);

  const handleSyncAndAlignNow = useCallback(async () => {
    if (!googleUser) return;
    setIsSyncingCloudManual(true);
    setCloudSyncFeedback(null);
    try {
      const uid = googleUser.uid;
      for (const s of sermonsRef.current) {
        if (!defaultSermonIds.has(s.id) || pendingCloudSermonIdsRef.current.has(sanitizeId(s.id, 'sermon'))) {
          const res = await pushSermonToFirestore(uid, s);
          if (res.ok) clearLocalSermonPending(s.id);
        }
      }
      await loadCloudStock(googleUser, 'refresh');
      setCloudSyncFeedback({
        type: 'success',
        message: 'Sincronização com a nuvem concluída e alinhada.',
      });
    } catch (err) {
      setCloudSyncFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao sincronizar na nuvem.',
      });
    } finally {
      setIsSyncingCloudManual(false);
    }
  }, [googleUser, defaultSermonIds, clearLocalSermonPending, loadCloudStock]);

  const handleRestoreFromDrive = useCallback(async () => {
    if (!driveAccessToken || !driveInspection?.backupFile) return;
    setIsSyncingDrive(true);
    setDriveFeedback(null);
    try {
      const bundle = await downloadDriveBackupBundle(driveAccessToken, driveInspection.backupFile.id);
      if (!bundle) throw new Error('Backup no Drive está vazio ou inválido.');
      const { addedSermons, updatedSermons } = applyMergedDriveState(bundle);
      setDriveFeedback({
        type: 'success',
        message: `Drive restaurado: ${addedSermons} novas, ${updatedSermons} atualizadas.`,
      });
    } catch (err) {
      setDriveFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao restaurar do Drive.',
      });
    } finally {
      setIsSyncingDrive(false);
    }
  }, [driveAccessToken, driveInspection, applyMergedDriveState]);

  const pendingLocalMp3Uploads = useMemo(() => {
    const out: Array<{ sermonId: string; sermonTitle: string; fileName: string }> = [];
    for (const s of sermons) {
      for (const t of getSermonAudioTracks(s)) {
        if (!t.driveFileId && !isCloudStorageUrl(t.url)) {
          out.push({ sermonId: s.id, sermonTitle: s.title, fileName: t.fileName });
        }
      }
    }
    return out;
  }, [sermons]);

  const handleRequestUploadBackupToDrive = useCallback(() => {
    setPendingDriveAction({
      type: 'upload-backup',
      isOverwrite: Boolean(driveInspection?.backupFile),
      existingModifiedAt: driveInspection?.backupFile?.modifiedTime,
      sermonsCount: sermons.length,
      foldersCount: folders.length,
      eventsCount: events.length,
      notesCount: quickNotes.length,
      backgroundsCount: backgroundAssets.length,
      pendingAudioUploads: pendingLocalMp3Uploads,
    });
  }, [
    driveInspection,
    sermons.length,
    folders.length,
    events.length,
    quickNotes.length,
    backgroundAssets.length,
    pendingLocalMp3Uploads,
  ]);

  const handleRequestUploadAudioToDrive = useCallback((sermon: Sermon, trackIndex = 0) => {
    const tracks = getSermonAudioTracks(sermon);
    const track = tracks[trackIndex];
    if (!track) return;
    setPendingDriveAction({
      type: 'upload-audio',
      sermonId: sermon.id,
      sermonTitle: sermon.title,
      fileName: track.fileName,
      trackIndex,
    });
  }, []);

  const handleRequestDeleteDriveFile = useCallback(
    (file: DriveFileMeta, isBackupJson: boolean) => {
      setPendingDriveAction({
        type: 'delete-drive-file',
        fileId: file.id,
        fileName: file.name,
        isBackupJson,
      });
    },
    []
  );

  const handleExecuteConfirmedDriveAction = useCallback(async () => {
    if (!pendingDriveAction || !driveAccessToken) return;
    setIsSyncingDrive(true);
    setDriveFeedback(null);
    try {
      if (pendingDriveAction.type === 'upload-backup') {
        const bundle = buildDriveBundleFromState({
          sermons,
          folders,
          preachingThemes,
          quickNotes,
          events,
          backgroundAssets,
          savedHighlights,
          preacherName,
          bibleVersion,
          slideTheme,
        });
        const res = await saveBackupBundleToDrive(driveAccessToken, {
          bundle,
          folderId: driveInspection?.folderId,
          existingFileId: driveInspection?.backupFile?.id,
        });
        setLastDriveSyncAt(new Date().toISOString());
        setLastDriveFileId(res.file.id);
        setDriveFeedback({ type: 'success', message: 'Backup salvo no Google Drive.' });
        await refreshDriveInspection(driveAccessToken);
      } else if (pendingDriveAction.type === 'upload-audio') {
        const sermon = sermons.find((s) => s.id === pendingDriveAction.sermonId);
        const tracks = getSermonAudioTracks(sermon);
        const idx = pendingDriveAction.trackIndex ?? 0;
        const track = tracks[idx];
        if (sermon && track) {
          const localRec = await loadAudioBlobLocally(track.id || `${sermon.id}::${track.fileName}`);
          let blob: Blob | null = localRec?.blob || null;
          if (!blob && track.url) {
            const resp = await fetch(track.url.startsWith('/api/') ? apiUrl(track.url) : track.url);
            if (resp.ok) blob = await resp.blob();
          }
          if (!blob) throw new Error('Arquivo MP3 local não encontrado para envio.');
          const uploaded = await uploadMp3ToDrive(driveAccessToken, {
            file: blob,
            fileName: track.fileName,
            folderId: driveInspection?.folderId,
            sermonId: sermon.id,
          });
          const nextTracks = updateSermonAudioTrackAt(sermon, idx, { driveFileId: uploaded.file.id });
          handleUpdateSermon({ ...sermon, ...buildAudioFieldsUpdate(nextTracks) });
          setDriveFeedback({ type: 'success', message: `Áudio "${track.fileName}" enviado ao Drive.` });
          await refreshDriveInspection(driveAccessToken);
        }
      } else if (pendingDriveAction.type === 'delete-drive-file') {
        await deleteDriveFile(driveAccessToken, pendingDriveAction.fileId);
        setDriveFeedback({
          type: 'success',
          message: `Arquivo "${pendingDriveAction.fileName}" removido do Drive.`,
        });
        await refreshDriveInspection(driveAccessToken);
      }
      setPendingDriveAction(null);
    } catch (err) {
      setDriveFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro na operação com Google Drive.',
      });
    } finally {
      setIsSyncingDrive(false);
    }
  }, [
    pendingDriveAction,
    driveAccessToken,
    sermons,
    folders,
    preachingThemes,
    quickNotes,
    events,
    backgroundAssets,
    savedHighlights,
    preacherName,
    bibleVersion,
    slideTheme,
    driveInspection,
    refreshDriveInspection,
    handleUpdateSermon,
  ]);

  const currentNavLoc: AppNavLocation = useMemo(
    () => ({
      isReceiverMode: false,
      isPulpitActive,
      activeTab,
      messagesView,
      selectedFolder,
      selectedPreachingTheme,
    }),
    [isPulpitActive, activeTab, messagesView, selectedFolder, selectedPreachingTheme]
  );

  const navStackRef = useRef<AppNavLocation[]>([]);
  const prevNavLocRef = useRef<AppNavLocation>(currentNavLoc);
  const suppressStackRecordRef = useRef(false);

  useEffect(() => {
    if (suppressStackRecordRef.current) {
      suppressStackRecordRef.current = false;
      prevNavLocRef.current = currentNavLoc;
      return;
    }
    navStackRef.current = recordNavTransition(navStackRef.current, prevNavLocRef.current, currentNavLoc);
    prevNavLocRef.current = currentNavLoc;
  }, [currentNavLoc]);

  const backNavContextRef = useRef({
    currentNavLoc,
    hasActiveSermon: Boolean(activeSermon),
    overlays: {
      hasRegisteredSubModal: false,
      isExitConfirmOpen,
      isPendingDriveConfirmOpen: Boolean(pendingDriveAction),
      isPendingDuplicateOpen: Boolean(pendingDuplicateSermon),
      isSlideStyleModalOpen: slideStyleModalIndex !== null,
      isBibleDrawerOpen,
      isAiWizardOpen,
      isImportOpen,
      isFlourishOpen,
      isLaunchModalOpen: launchModalState.isOpen,
      isProjectionOpen,
    },
  });
  backNavContextRef.current = {
    currentNavLoc,
    hasActiveSermon: Boolean(activeSermon),
    overlays: {
      hasRegisteredSubModal: hasRegisteredBackHandler(),
      isExitConfirmOpen,
      isPendingDriveConfirmOpen: Boolean(pendingDriveAction),
      isPendingDuplicateOpen: Boolean(pendingDuplicateSermon),
      isSlideStyleModalOpen: slideStyleModalIndex !== null,
      isBibleDrawerOpen,
      isAiWizardOpen,
      isImportOpen,
      isFlourishOpen,
      isLaunchModalOpen: launchModalState.isOpen,
      isProjectionOpen,
    },
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    armSingleHistoryGuard();
    const onGesture = () => armSingleHistoryGuard();
    const onPopState = () => {
      armSingleHistoryGuard();
      const ctx = backNavContextRef.current;
      const action = resolveBackNavigation({
        currentLocation: ctx.currentNavLoc,
        stack: navStackRef.current,
        overlays: ctx.overlays,
        hasActiveSermon: ctx.hasActiveSermon,
      });
      if (action.type === 'close-sub-modal') {
        invokeTopBackHandler();
      } else if (action.type === 'close-exit-confirm') {
        setIsExitConfirmOpen(false);
      } else if (action.type === 'close-overlay') {
        switch (action.overlay) {
          case 'isPendingDriveConfirmOpen':
            setPendingDriveAction(null);
            break;
          case 'isPendingDuplicateOpen':
            setPendingDuplicateSermon(null);
            break;
          case 'isSlideStyleModalOpen':
            setSlideStyleModalIndex(null);
            break;
          case 'isBibleDrawerOpen':
            setIsBibleDrawerOpen(false);
            break;
          case 'isAiWizardOpen':
            setIsAiWizardOpen(false);
            break;
          case 'isImportOpen':
            setIsImportOpen(false);
            break;
          case 'isFlourishOpen':
            setIsFlourishOpen(false);
            break;
          case 'isLaunchModalOpen':
            setLaunchModalState((prev) => ({ ...prev, isOpen: false }));
            break;
          case 'isProjectionOpen':
            setIsProjectionOpen(false);
            break;
        }
      } else if (action.type === 'navigate') {
        suppressStackRecordRef.current = true;
        navStackRef.current = action.nextStack;
        setIsPulpitActive(action.target.isPulpitActive);
        setActiveTab(action.target.activeTab as ActiveTab);
        setMessagesView(action.target.messagesView as MessagesScreenView);
        setSelectedFolder(action.target.selectedFolder);
        setSelectedPreachingTheme(action.target.selectedPreachingTheme);
      } else if (action.type === 'prompt-exit') {
        setIsExitConfirmOpen(true);
      }
    };

    window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onGesture, { capture: true, passive: true });
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const handleConfirmExitApp = useCallback(() => {
    setIsExitConfirmOpen(false);
    setExitFallbackNotice(true);
    window.setTimeout(() => setExitFallbackNotice(false), 4500);
  }, []);

  const handleExitPulpit = useCallback(() => {
    setIsPulpitActive(false);
    setIsRunning(false);
    if (shouldDisconnectOnExitPulpit(projectionHost.transmissionTarget)) {
      projectionHost.stopTransmission();
    }
  }, [projectionHost]);

  const handleOpenTelaoProjectionModal = useCallback(() => {
    setIsProjectionOpen(true);
  }, []);

  if (isPulpitActive && effectivePulpitSermon) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] dark:bg-[#0B0F17] text-stone-900 dark:text-slate-100">
        <PulpitView
          sermon={effectivePulpitSermon}
          currentTopicIndex={currentTopicIndex}
          onSelectTopicIndex={handleSelectTopicAndClearVerse}
          onExitPulpit={handleExitPulpit}
          elapsedSeconds={elapsedSeconds}
          totalSeconds={totalSeconds}
          isRunning={isRunning}
          onTogglePlay={handleTogglePlay}
          onResetTimer={handleResetTimer}
          onAddMinutes={handleAddMinutes}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((s) => !s)}
          onOpenProjection={handleOpenTelaoProjectionModal}
          onOpenSlideFullscreen={() =>
            setSlideFullscreenState({
              isOpen: true,
              topicIndex: resolveSlideOverlayTopicIndex({
                mode: 'live',
                liveTopicIndex: currentTopicIndex,
                previewTopicIndex: currentTopicIndex,
                totalTopics: effectivePulpitSermon.topics.length,
              }),
              previewOnly: false,
            })
          }
          onUpdateTopicScripture={handleUpdateTopicScripture}
          bibleVersion={bibleVersion}
          onChangeBibleVersion={handleChangeBibleVersion}
          highlightedVerses={highlightedVerses}
          onToggleBibleHighlight={handleToggleDrawerHighlight}
          pairingCode={
            projectionHost.transmissionTarget === 'fixed'
              ? projectionHost.fixedChurchCode
              : projectionHost.pairingCode
          }
          connectedDisplays={projectionHost.connectedDisplays}
          isBlackout={isBlackout}
          onToggleBlackout={() => setIsBlackout((b) => !b)}
          onProjectVerse={handleProjectBibleVerse}
          customVerseSlide={customVerseSlide}
          onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
          btDeviceName={btHost.deviceName}
          versesPerScreen={versesPerScreen}
          onChangeVersesPerScreen={setVersesPerScreen}
          audioState={projectionAudioState}
          onToggleAudioPlay={handleToggleAudioPlay}
          onAdjustAudioVolume={handleAdjustAudioVolume}
          onSetAudioVolume={handleSetAudioVolume}
          onToggleAudioLoop={handleToggleAudioLoop}
          transmissionTarget={projectionHost.transmissionTarget}
          onStartFixedTransmission={handleRequestFixedTransmission}
          onStartCodeTransmission={() => {
            setLaunchModalState({
              isOpen: true,
              mode: 'choose',
              sermon: null,
              conflict: null,
              allowSkipTelao: true,
            });
          }}
          onStopTransmission={projectionHost.stopTransmission}
          presentationPrefs={pulpitPrefs}
          onChangePresentationPrefs={handleChangePulpitPrefs}
        />

        <SlideProjectionModal
          isOpen={isProjectionOpen}
          onClose={() => setIsProjectionOpen(false)}
          sermon={effectivePulpitSermon}
          currentTopicIndex={currentTopicIndex}
          onSelectTopicIndex={handleSelectTopicAndClearVerse}
          pairingCode={projectionHost.pairingCode}
          connectedDisplays={projectionHost.connectedDisplays}
          isSocketConnected={projectionHost.isSocketConnected}
          isHttpFallbackActive={projectionHost.isHttpFallbackActive}
          cloudRelayActive={projectionHost.cloudRelayActive}
          cloudRelayError={projectionHost.cloudRelayError}
          receiverBaseUrl={projectionHost.receiverBaseUrl}
          receiverDirectUrl={projectionHost.receiverDirectUrl}
          publicReceiverDirectUrl={projectionHost.publicReceiverDirectUrl}
          fixedChurchCode={projectionHost.fixedChurchCode}
          fixedChurchReceiverUrl={projectionHost.fixedChurchReceiverUrl}
          publicFixedChurchReceiverUrl={projectionHost.publicFixedChurchReceiverUrl}
          isDevHost={projectionHost.isDevHost}
          publicUrlReachable={projectionHost.publicUrlReachable}
          onDownloadStandaloneHtml={projectionHost.downloadStandaloneTelaoFile}
          onRetryCloudSync={projectionHost.retryCloudSync}
          onRegenerateCode={projectionHost.regenerateCode}
          isBlackout={isBlackout}
          onToggleBlackout={() => setIsBlackout((b) => !b)}
          slideTheme={slideTheme}
          onChangeSlideTheme={handleChangeSlideTheme}
          customVerseSlide={customVerseSlide}
          onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
          btSupported={btHost.status !== 'unsupported'}
          btStatus={btHost.status}
          btDeviceName={btHost.deviceName}
          onConnectBluetooth={btHost.connectDevice}
          onDisconnectBluetooth={btHost.disconnectDevice}
          versesPerScreen={versesPerScreen}
          activeFontScale={activeSlideFontScale}
          onAdjustActiveFontScale={handleAdjustActiveFontScale}
          onOpenSlideStyleModal={() => setSlideStyleModalIndex(currentTopicIndex)}
          onOpenSlideFullscreen={() =>
            setSlideFullscreenState({
              isOpen: true,
              topicIndex: currentTopicIndex,
              previewOnly: false,
            })
          }
          audioState={projectionAudioState}
          onToggleAudioPlay={handleToggleAudioPlay}
          onAdjustAudioVolume={handleAdjustAudioVolume}
          onSetAudioVolume={handleSetAudioVolume}
          onToggleAudioLoop={handleToggleAudioLoop}
          onQuickUploadAudio={handleQuickUploadPresentationAudio}
          transmissionTarget={projectionHost.transmissionTarget}
          fixedRoomOccupancy={projectionHost.fixedRoomOccupancy}
          onStartFixedTransmission={handleRequestFixedTransmission}
          onStartCodeTransmission={projectionHost.startCodeTransmission}
          onStopTransmission={projectionHost.stopTransmission}
        />

        <SlideFullscreenOverlay
          isOpen={slideFullscreenState.isOpen}
          onClose={() => setSlideFullscreenState((prev) => ({ ...prev, isOpen: false }))}
          sermon={effectivePulpitSermon}
          currentTopicIndex={slideFullscreenState.topicIndex}
          onSelectTopicIndex={(idx) => {
            setSlideFullscreenState((prev) => ({ ...prev, topicIndex: idx }));
            handleSelectTopicAndClearVerse(idx);
          }}
          isBlackout={isBlackout}
          onToggleBlackout={() => setIsBlackout((b) => !b)}
          slideTheme={slideTheme}
          customVerseSlide={customVerseSlide}
          onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
          versesPerScreen={versesPerScreen}
          slideFontScale={activeSlideFontScale}
          onAdjustSlideFontScale={handleAdjustActiveFontScale}
          isPreviewOnly={Boolean(slideFullscreenState.previewOnly)}
        />

        <PresentationLaunchModal
          isOpen={launchModalState.isOpen}
          mode={launchModalState.mode}
          sermon={launchModalState.sermon}
          conflict={launchModalState.conflict}
          fixedRoomOccupancy={projectionHost.fixedRoomOccupancy}
          allowSkipTelao={launchModalState.allowSkipTelao}
          onChooseFixed={handleRequestFixedTransmission}
          onConfirmFixedTakeover={handleConfirmFixedTakeover}
          onChooseCode={handleConfirmCodeTransmission}
          onChooseNone={() => {
            const s = launchModalState.sermon;
            setLaunchModalState((prev) => ({ ...prev, isOpen: false, sermon: null }));
            if (s) launchPulpitNow(s);
          }}
          onBackToChoose={() =>
            setLaunchModalState((prev) => ({ ...prev, mode: 'choose', conflict: null }))
          }
          onCancel={() =>
            setLaunchModalState((prev) => ({ ...prev, isOpen: false, sermon: null, conflict: null }))
          }
        />

        {slideStyleModalIndex !== null && (
          <SlideStyleModal
            isOpen
            onClose={() => setSlideStyleModalIndex(null)}
            sermon={effectivePulpitSermon}
            initialTopicIndex={slideStyleModalIndex}
            slideTheme={slideTheme}
            onUpdateSermon={handleUpdateSermon}
            backgroundAssets={backgroundAssets}
            onAddBackgroundAssets={handleAddBackgroundAssets}
            onRenameBackgroundAsset={handleRenameBackgroundAsset}
            onDeleteBackgroundAsset={handleDeleteBackgroundAsset}
          />
        )}

        <SwitchMp3ConfirmModal
          isOpen={Boolean(pendingTelaoAudioSwitch)}
          currentFileName={pendingTelaoAudioSwitch?.evaluation.currentFileName || ''}
          targetFileName={pendingTelaoAudioSwitch?.evaluation.targetFileName || ''}
          onConfirm={handleConfirmTelaoAudioSwitch}
          onCancel={() => setPendingTelaoAudioSwitch(null)}
          isDark={uiTheme === 'dark'}
        />
      </div>
    );
  }

  const shouldShowFreshLoginGate =
    !isCheckingAuth && !googleUser && !hasEverSignedIn && !dismissedLoginPrompt;

  const projectionSummary = summarizeRoomStatus({
    target: projectionHost.transmissionTarget,
    pairingCode: projectionHost.pairingCode,
    connectedDisplays: projectionHost.connectedDisplays,
    cloudRelayActive: projectionHost.cloudRelayActive,
    isSocketConnected: projectionHost.isSocketConnected,
    fixedOccupiedByOther: projectionHost.fixedRoomOccupancy.occupiedByOtherDevice,
  });

  const currentProjectionSermon = activeSermon || EMPTY_PROJECTION_SERMON;
  const currentProjectionTopic =
    currentProjectionSermon.topics[currentTopicIndex] || currentProjectionSermon.topics[0];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] dark:bg-[#0B0F17] text-stone-900 dark:text-slate-100 transition-colors">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        uiTheme={uiTheme}
        onChangeUiTheme={handleChangeUiTheme}
        preacherName={preacherName}
        folderHeader={activeTab === 'sermons' ? folderHeader : null}
        googleAccountState={{
          isSignedIn: Boolean(googleUser),
          hasDriveToken: Boolean(driveAccessToken),
          isGoogleProvider: googleUser?.providerData.some((p) => p.providerId === 'google.com'),
          photoUrl: googleUser?.photoURL,
          displayName: googleUser?.displayName,
        }}
      />

      {isRefreshingCloudStock && (
        <div
          data-testid="refreshing-stock-indicator"
          className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-1.5 text-center text-xs font-medium text-amber-800 dark:text-amber-200 flex items-center justify-center gap-2"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Atualizando estoque de mensagens na nuvem...
        </div>
      )}

      {projectionHost.fixedRoomTakenOverNotice && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-900 dark:text-amber-100 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {projectionHost.fixedRoomTakenOverNotice}
          </span>
          <button
            type="button"
            onClick={projectionHost.clearFixedRoomTakenOverNotice}
            className="p-1 rounded hover:bg-amber-500/20"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <main className="flex-1 pb-24">
        {activeTab === 'home' && (
          <HomeDashboard
            userName={preacherName || googleUser?.displayName}
            activeSermon={activeSermon}
            sermonsCount={sermons.length}
            events={events}
            foldersCount={folders.length}
            notes={quickNotes}
            onStartPreaching={(s) => handleEnterPulpitWithSermon(s)}
            onEditActiveSermon={(s) => {
              setActiveSermonId(s.id);
              setActiveTab('sermons');
              setMessagesView('editor');
            }}
            onOpenSchedule={() => setActiveTab('schedule')}
            onOpenMessages={(opts) => {
              setActiveTab('sermons');
              if (opts?.view === 'favorites') {
                setMessagesView('favorites');
              } else if (opts?.folderName) {
                setSelectedFolder(opts.folderName);
                setMessagesView('folder');
              } else {
                setMessagesView('folders');
              }
            }}
            onOpenNotes={() => setActiveTab('notes')}
            onOpenProjector={() => setActiveTab('projection')}
            onOpenTimer={() => setActiveTab('pulpit')}
            onOpenImport={() => setIsImportOpen(true)}
            onOpenFlourish={() => setIsFlourishOpen(true)}
            onOpenAiPresentation={(source) => openAiWizard(source || 'active-sermon', 1)}
            onCreateBlankSermon={() => {
              const id = handleCreateSermon();
              setActiveSermonId(id);
              setActiveTab('sermons');
              setMessagesView('editor');
            }}
            onOpenBiblePassage={(book, chapter, verse) => {
              setRequestedBiblePassage({ book, chapter, verse, nonce: Date.now() });
              setActiveTab('bible');
            }}
          />
        )}

        {activeTab === 'pulpit' && (
          <div className="mx-auto max-w-4xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-stone-900 dark:text-white flex items-center gap-2.5">
                  <Clock className="w-6 h-6 text-[#D99B00]" />
                  Cronômetro de Pregação
                </h1>
                <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 mt-1">
                  Controle o ritmo da ministração ou entre no Modo Púlpito completo.
                </p>
              </div>
              {activeSermon && (
                <button
                  type="button"
                  onClick={() => handleEnterPulpitWithSermon(activeSermon)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#D99B00] hover:bg-[#B8860B] text-white px-4 py-2.5 text-sm font-bold shadow-sm transition-colors"
                >
                  <Presentation className="w-4 h-4" />
                  Abrir Modo Púlpito
                </button>
              )}
            </div>

            <PreacherTimer
              elapsedSeconds={elapsedSeconds}
              totalSeconds={totalSeconds}
              isRunning={isRunning}
              onTogglePlay={handleTogglePlay}
              onReset={handleResetTimer}
              onAddMinutes={handleAddMinutes}
              onSetTotalMinutes={handleSetTotalMinutes}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled((s) => !s)}
            />
          </div>
        )}

        {activeTab === 'sermons' && (
          <MessageEditor
            sermons={sermons}
            folders={folders}
            preachingThemes={preachingThemes}
            activeSermonId={activeSermonId}
            screenView={messagesView}
            selectedFolder={selectedFolder}
            selectedPreachingTheme={selectedPreachingTheme}
            onChangeScreenView={setMessagesView}
            onSelectFolder={setSelectedFolder}
            onSelectPreachingTheme={setSelectedPreachingTheme}
            onCreateFolder={handleCreateFolder}
            onDeleteFolder={handleDeleteFolder}
            onCreatePreachingTheme={handleCreatePreachingTheme}
            onDeletePreachingTheme={handleDeletePreachingTheme}
            onSelectSermon={handleSelectSermon}
            onUpdateSermon={handleUpdateSermon}
            onCreateSermon={handleCreateSermon}
            onDeleteSermon={handleDeleteSermon}
            onToggleFavoriteSermon={handleToggleFavoriteSermon}
            onMoveSermonToFolder={handleMoveSermonToFolder}
            onMoveSermonToSubFolder={handleMoveSermonToSubFolder}
            onReorderSermons={handleReorderSermons}
            onEnterPulpitWithSermon={handleEnterPulpitWithSermon}
            onOpenFlourish={() => setIsFlourishOpen(true)}
            onOpenImport={() => setIsImportOpen(true)}
            onOpenProjection={() => setIsProjectionOpen(true)}
            onOpenSlideFullscreen={(topicIdx) =>
              setSlideFullscreenState({
                isOpen: true,
                topicIndex: topicIdx,
                previewOnly: false,
              })
            }
            onOpenAiPresentationWizard={(src) => openAiWizard(src || 'active-sermon', 1)}
            onOpenBibleForTopic={handleOpenBibleForTopic}
            onUpdateFolderHeader={setFolderHeader}
            bibleVersion={bibleVersion}
            slideTheme={slideTheme}
            backgroundAssets={backgroundAssets}
            onAddBackgroundAssets={handleAddBackgroundAssets}
            onRenameBackgroundAsset={handleRenameBackgroundAsset}
            onDeleteBackgroundAsset={handleDeleteBackgroundAsset}
            hasDriveToken={Boolean(driveAccessToken)}
            onRequestUploadAudioToDrive={handleRequestUploadAudioToDrive}
            onEnsurePlayableAudioUrl={ensurePlayableAudioUrl}
            onExportSingleSermonBackup={handleExportSingleSermonBackup}
            onShareSingleSermonBackup={handleShareSingleSermonBackup}
            onImportBackupFile={handleImportBackupFile}
          />
        )}

        {activeTab === 'bible' && (
          <BibleView
            version={bibleVersion}
            onChangeVersion={handleChangeBibleVersion}
            highlightedVerses={highlightedVerses}
            savedHighlightsList={savedHighlights}
            onToggleHighlight={handleToggleBibleHighlight}
            onOpenPulpitDrawer={(book, chapter, verse) => {
              setBibleDrawerTarget({ book, chapter, verse });
              setIsBibleDrawerOpen(true);
            }}
            onUseVerseInActiveSermon={(verse) => {
              if (!activeSermon) return;
              const targetIdx = Math.min(currentTopicIndex, Math.max(0, activeSermon.topics.length - 1));
              const topic = activeSermon.topics[targetIdx];
              if (!topic) return;
              handleUpdateTopicScripture(
                topic.id,
                `${verse.book} ${verse.chapter}:${verse.verse}`,
                verse.text
              );
              setBackupFeedback({
                type: 'success',
                message: `Versículo ${verse.book} ${verse.chapter}:${verse.verse} adicionado à mensagem ativa.`,
              });
            }}
            onProjectVerse={handleProjectBibleVerse}
            activeSermonTitle={activeSermon?.title}
            requestedPassage={requestedBiblePassage}
            versesPerScreen={versesPerScreen}
            onChangeVersesPerScreen={setVersesPerScreen}
            bibleBannerState={bibleBannerState}
            onToggleBibleBannerEnabled={handleToggleBibleBannerEnabled}
            onSelectBibleBanner={handleSelectBibleBanner}
            onAddCustomBibleBanner={handleAddCustomBibleBanner}
            onRemoveCustomBibleBanner={handleRemoveCustomBibleBanner}
          />
        )}

        {activeTab === 'projection' && (
          <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-stone-900 dark:text-white flex items-center gap-2.5">
                  <Tv className="w-6 h-6 text-[#D99B00]" />
                  Controle do Telão
                </h1>
                <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 mt-0.5">
                  {projectionSummary.label}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsProjectionOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#D99B00] hover:bg-[#B8860B] text-white px-4 py-2 text-xs sm:text-sm font-bold shadow-sm transition-colors"
                >
                  <MonitorPlay className="w-4 h-4" />
                  Conectar / Ajustar Telão
                </button>
                <button
                  type="button"
                  onClick={() => onEnterReceiverMode('')}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-semibold hover:bg-stone-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  Abrir Modo Receptor
                </button>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                    Slide ao Vivo — {currentProjectionSermon.title}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAdjustActiveFontScale(-0.1)}
                      className="h-8 px-2.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 text-xs font-bold"
                      aria-label="Diminuir fonte do slide"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustActiveFontScale(0.1)}
                      className="h-8 px-2.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 text-xs font-bold"
                      aria-label="Aumentar fonte do slide"
                    >
                      A+
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsBlackout((b) => !b)}
                      className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                        isBlackout
                          ? 'bg-rose-600 text-white'
                          : 'border border-[#E5E0D5] dark:border-slate-700'
                      }`}
                    >
                      {isBlackout ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {isBlackout ? 'Tela Escura' : 'Escurecer'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSlideFullscreenState({
                          isOpen: true,
                          topicIndex: currentTopicIndex,
                          previewOnly: false,
                        })
                      }
                      className="h-8 px-2.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      Tela Cheia
                    </button>
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-slate-800 aspect-video bg-black">
                  <SlideCanvas
                    sermonTitle={currentProjectionSermon.title}
                    mainPassage={currentProjectionSermon.mainPassage}
                    topics={currentProjectionSermon.topics}
                    currentTopicIndex={currentTopicIndex}
                    isBlackout={isBlackout}
                    slideTheme={slideTheme}
                    aspectRatio={currentProjectionSermon.presentationAspect}
                    customVerseSlide={customVerseSlide}
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  {currentProjectionSermon.topics.map((t, idx) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTopicAndClearVerse(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        idx === currentTopicIndex && !customVerseSlide
                          ? 'bg-[#D99B00] text-white'
                          : 'bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {idx + 1}. {t.title}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 space-y-4">
                <h2 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                  Conexão Rápida do Telão
                </h2>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleRequestFixedTransmission}
                    className="w-full flex items-center justify-between rounded-xl border border-[#E5E0D5] dark:border-slate-700 p-3 text-left hover:border-[#D99B00] transition-colors"
                  >
                    <div>
                      <div className="text-xs font-bold text-stone-900 dark:text-white">
                        Telão Fixo da Igreja
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-slate-400">
                        Código fixo: {projectionHost.fixedChurchCode}
                      </div>
                    </div>
                    <Tv className="w-4 h-4 text-[#D99B00]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => projectionHost.startCodeTransmission()}
                    className="w-full flex items-center justify-between rounded-xl border border-[#E5E0D5] dark:border-slate-700 p-3 text-left hover:border-[#D99B00] transition-colors"
                  >
                    <div>
                      <div className="text-xs font-bold text-stone-900 dark:text-white">
                        Sala Temporária ({projectionHost.pairingCode || 'Gerar 6 dígitos'})
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-slate-400">
                        Ideal para eventos ou igrejas visitantes
                      </div>
                    </div>
                    <Hash className="w-4 h-4 text-[#D99B00]" />
                  </button>

                  {projectionHost.transmissionTarget !== 'none' && (
                    <button
                      type="button"
                      onClick={projectionHost.stopTransmission}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 py-2 text-xs font-bold hover:bg-rose-500/20"
                    >
                      <Power className="w-3.5 h-3.5" />
                      Encerrar Transmissão
                    </button>
                  )}
                </div>

                {projectionHost.pairingCode && (
                  <div className="rounded-xl bg-stone-50 dark:bg-slate-900 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-stone-500 dark:text-slate-400">
                        Link direto do receptor
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyPairingValue(projectionHost.receiverDirectUrl, 'link')
                        }
                        className="text-xs font-semibold text-[#D99B00] inline-flex items-center gap-1"
                      >
                        {copiedKey === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'link' ? 'Copiado' : 'Copiar link'}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowAdvancedTelaoTools((v) => !v)}
                  className="text-xs font-semibold text-stone-500 dark:text-slate-400 flex items-center gap-1"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${showAdvancedTelaoTools ? 'rotate-180' : ''}`}
                  />
                  Opções avançadas de projeção
                </button>

                {showAdvancedTelaoTools && (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => projectionHost.downloadStandaloneTelaoFile('fixed')}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#E5E0D5] dark:border-slate-700 py-2 text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Baixar Telão Fixo Offline (.html)
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'schedule' && (
          <ScheduleView
            events={events}
            sermons={sermons}
            onAddEvent={(ev) => setEvents((prev) => [ev, ...prev])}
            onDeleteEvent={(id) => {
              setEvents((prev) => prev.filter((e) => e.id !== id));
              if (googleUser) void deleteEventFromFirestore(googleUser.uid, id);
            }}
            onSelectSermonToPreach={(sermonId) => {
              const found = sermons.find((s) => s.id === sermonId);
              if (found) handleEnterPulpitWithSermon(found);
            }}
          />
        )}

        {activeTab === 'notes' && (
          <NotesView
            notes={quickNotes}
            onSaveNotes={handleSaveNotes}
            onBackHome={() => setActiveTab('home')}
          />
        )}

        {activeTab === 'account' && (
          <AccountView
            preacherName={preacherName}
            onChangePreacherName={setPreacherName}
            onExportBackup={handleExportBackup}
            onImportBackupFile={handleImportBackupFile}
            backupFeedback={backupFeedback}
            uiTheme={uiTheme}
            onChangeUiTheme={handleChangeUiTheme}
            sermonsCount={sermons.length}
            foldersCount={folders.length}
            eventsCount={events.length}
            notesCount={quickNotes.length}
            localHealth={{
              indexedDbSupported: typeof window !== 'undefined' && 'indexedDB' in window,
              persisted: storageHealthMeta.persisted,
              usageBytes: storageHealthMeta.usageBytes,
              quotaBytes: storageHealthMeta.quotaBytes,
              localStorageQuotaHit,
            }}
            googleUser={googleUser}
            isCheckingAuth={isCheckingAuth}
            isSigningInGoogle={isSigningInGoogle}
            hasDriveToken={Boolean(driveAccessToken)}
            authNotice={authNotice}
            onSignInGoogle={handleSignInGoogle}
            onSignInEmailPassword={handleSignInEmailPassword}
            onSignUpEmailPassword={handleSignUpEmailPassword}
            onSendPasswordReset={handleSendPasswordReset}
            onSignOutGoogle={handleSignOutGoogle}
            driveInspection={driveInspection}
            isInspectingDrive={isInspectingDrive}
            isSyncingDrive={isSyncingDrive}
            driveError={driveError}
            driveFeedback={driveFeedback}
            lastDriveSyncAt={lastDriveSyncAt}
            pendingLocalMp3Count={pendingLocalMp3Uploads.length}
            onRefreshDrive={() => void refreshDriveInspection(driveAccessToken)}
            onRequestUploadBackupToDrive={handleRequestUploadBackupToDrive}
            onRestoreFromDrive={handleRestoreFromDrive}
            onRequestDeleteDriveFile={handleRequestDeleteDriveFile}
            cloudSyncStatus={cloudSyncStatus}
            lastCloudSyncAt={lastCloudSyncAt}
            isSyncingCloudManual={isSyncingCloudManual}
            cloudSyncFeedback={cloudSyncFeedback}
            onSyncAndAlignNow={handleSyncAndAlignNow}
            onOpenProjector={() => setActiveTab('projection')}
            onOpenTimer={() => setActiveTab('pulpit')}
            onOpenImport={() => setIsImportOpen(true)}
            onOpenFlourish={() => setIsFlourishOpen(true)}
            onRequestCloseApp={() => setIsExitConfirmOpen(true)}
            recoveryVaultEntries={recoveryVaultEntries}
            safetySnapshots={safetySnapshots}
            onRestoreVaultEntry={handleRestoreVaultEntry}
            onDeleteVaultEntry={handleDeleteVaultEntry}
            onRestoreSafetySnapshot={handleRestoreSafetySnapshot}
            onCreateManualSafetySnapshot={handleCreateManualSafetySnapshot}
            presentationPrefs={pulpitPrefs}
            onChangePresentationPrefs={handleChangePulpitPrefs}
          />
        )}
      </main>

      <SlideProjectionModal
        isOpen={isProjectionOpen}
        onClose={() => setIsProjectionOpen(false)}
        sermon={currentProjectionSermon}
        currentTopicIndex={currentTopicIndex}
        onSelectTopicIndex={handleSelectTopicAndClearVerse}
        pairingCode={projectionHost.pairingCode}
        connectedDisplays={projectionHost.connectedDisplays}
        isSocketConnected={projectionHost.isSocketConnected}
        isHttpFallbackActive={projectionHost.isHttpFallbackActive}
        cloudRelayActive={projectionHost.cloudRelayActive}
        cloudRelayError={projectionHost.cloudRelayError}
        receiverBaseUrl={projectionHost.receiverBaseUrl}
        receiverDirectUrl={projectionHost.receiverDirectUrl}
        publicReceiverDirectUrl={projectionHost.publicReceiverDirectUrl}
        fixedChurchCode={projectionHost.fixedChurchCode}
        fixedChurchReceiverUrl={projectionHost.fixedChurchReceiverUrl}
        publicFixedChurchReceiverUrl={projectionHost.publicFixedChurchReceiverUrl}
        isDevHost={projectionHost.isDevHost}
        publicUrlReachable={projectionHost.publicUrlReachable}
        onDownloadStandaloneHtml={projectionHost.downloadStandaloneTelaoFile}
        onRetryCloudSync={projectionHost.retryCloudSync}
        onRegenerateCode={projectionHost.regenerateCode}
        isBlackout={isBlackout}
        onToggleBlackout={() => setIsBlackout((b) => !b)}
        slideTheme={slideTheme}
        onChangeSlideTheme={handleChangeSlideTheme}
        customVerseSlide={customVerseSlide}
        onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
        btSupported={btHost.status !== 'unsupported'}
        btStatus={btHost.status}
        btDeviceName={btHost.deviceName}
        onConnectBluetooth={btHost.connectDevice}
        onDisconnectBluetooth={btHost.disconnectDevice}
        versesPerScreen={versesPerScreen}
        activeFontScale={activeSlideFontScale}
        onAdjustActiveFontScale={handleAdjustActiveFontScale}
        onOpenSlideStyleModal={() => setSlideStyleModalIndex(currentTopicIndex)}
        onOpenSlideFullscreen={() =>
          setSlideFullscreenState({
            isOpen: true,
            topicIndex: currentTopicIndex,
            previewOnly: false,
          })
        }
        audioState={projectionAudioState}
        onToggleAudioPlay={handleToggleAudioPlay}
        onAdjustAudioVolume={handleAdjustAudioVolume}
        onSetAudioVolume={handleSetAudioVolume}
        onToggleAudioLoop={handleToggleAudioLoop}
        onQuickUploadAudio={handleQuickUploadPresentationAudio}
        transmissionTarget={projectionHost.transmissionTarget}
        fixedRoomOccupancy={projectionHost.fixedRoomOccupancy}
        onStartFixedTransmission={handleRequestFixedTransmission}
        onStartCodeTransmission={projectionHost.startCodeTransmission}
        onStopTransmission={projectionHost.stopTransmission}
      />

      <SlideFullscreenOverlay
        isOpen={slideFullscreenState.isOpen}
        onClose={() => setSlideFullscreenState((prev) => ({ ...prev, isOpen: false }))}
        sermon={currentProjectionSermon}
        currentTopicIndex={slideFullscreenState.topicIndex}
        onSelectTopicIndex={(idx) => {
          setSlideFullscreenState((prev) => ({ ...prev, topicIndex: idx }));
          handleSelectTopicAndClearVerse(idx);
        }}
        isBlackout={isBlackout}
        onToggleBlackout={() => setIsBlackout((b) => !b)}
        slideTheme={slideTheme}
        customVerseSlide={customVerseSlide}
        onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
        versesPerScreen={versesPerScreen}
        slideFontScale={activeSlideFontScale}
        onAdjustSlideFontScale={handleAdjustActiveFontScale}
        isPreviewOnly={Boolean(slideFullscreenState.previewOnly)}
      />

      <FlourishModal
        isOpen={isFlourishOpen}
        onClose={() => setIsFlourishOpen(false)}
        onApplyOutline={handleApplyFlourishOutline}
        defaultBibleVersion={bibleVersion}
      />

      <AiPresentationWizardModal
        isOpen={isAiWizardOpen}
        onClose={() => setIsAiWizardOpen(false)}
        activeSermon={activeSermon}
        defaultSource={aiWizardSource}
        initialStep={aiWizardInitialStep}
        defaultBibleVersion={bibleVersion}
        defaultSlideTheme={slideTheme}
        onApplyToActiveSermon={handleApplyWizardToActiveSermon}
        onCreateNewSermonFromPresentation={handleCreateNewSermonFromWizard}
      />

      <ImportOutlineModal
        isOpen={isImportOpen}
        defaultBibleVersion={bibleVersion}
        onClose={() => setIsImportOpen(false)}
        onImportComplete={(sermon) => {
          setIsImportOpen(false);
          enqueueSermonWithDuplicateCheck(sermon, 'import');
        }}
        onImportAndOpenAiWizard={handleImportAndOpenAiWizard}
      />

      <DuplicateSermonModal
        isOpen={Boolean(pendingDuplicateSermon)}
        match={pendingDuplicateSermon?.match || null}
        incomingTitle={pendingDuplicateSermon?.incoming.title || ''}
        onReplace={handleResolveDuplicateReplace}
        onKeepBoth={handleResolveDuplicateKeepBoth}
        onCancel={() => setPendingDuplicateSermon(null)}
      />

      <BibleDrawer
        isOpen={isBibleDrawerOpen}
        onClose={() => setIsBibleDrawerOpen(false)}
        initialBook={bibleDrawerTarget.book}
        initialChapter={bibleDrawerTarget.chapter}
        initialVerse={bibleDrawerTarget.verse}
        defaultVersion={bibleVersion}
        onChangeVersion={handleChangeBibleVersion}
        highlightedVerses={highlightedVerses}
        onToggleHighlight={handleToggleDrawerHighlight}
        onInsertVerseToSermon={(verse) => {
          if (bibleDrawerTarget.topicId) {
            handleUpdateTopicScripture(
              bibleDrawerTarget.topicId,
              `${verse.book} ${verse.chapter}:${verse.verse}`,
              verse.text
            );
          }
        }}
        onProjectVerse={handleProjectBibleVerse}
        activeProjectedReference={customVerseSlide?.reference}
        versesPerScreen={versesPerScreen}
        onChangeVersesPerScreen={setVersesPerScreen}
      />

      <PresentationLaunchModal
        isOpen={launchModalState.isOpen}
        mode={launchModalState.mode}
        sermon={launchModalState.sermon}
        conflict={launchModalState.conflict}
        fixedRoomOccupancy={projectionHost.fixedRoomOccupancy}
        allowSkipTelao={launchModalState.allowSkipTelao}
        onChooseFixed={handleRequestFixedTransmission}
        onConfirmFixedTakeover={handleConfirmFixedTakeover}
        onChooseCode={handleConfirmCodeTransmission}
        onChooseNone={() => {
          const s = launchModalState.sermon;
          setLaunchModalState((prev) => ({ ...prev, isOpen: false, sermon: null }));
          if (s) launchPulpitNow(s);
        }}
        onBackToChoose={() =>
          setLaunchModalState((prev) => ({ ...prev, mode: 'choose', conflict: null }))
        }
        onCancel={() =>
          setLaunchModalState((prev) => ({ ...prev, isOpen: false, sermon: null, conflict: null }))
        }
      />

      {slideStyleModalIndex !== null && activeSermon && (
        <SlideStyleModal
          isOpen
          onClose={() => setSlideStyleModalIndex(null)}
          sermon={activeSermon}
          initialTopicIndex={slideStyleModalIndex}
          slideTheme={slideTheme}
          onUpdateSermon={handleUpdateSermon}
          backgroundAssets={backgroundAssets}
          onAddBackgroundAssets={handleAddBackgroundAssets}
          onRenameBackgroundAsset={handleRenameBackgroundAsset}
          onDeleteBackgroundAsset={handleDeleteBackgroundAsset}
        />
      )}

      <DriveConfirmModal
        action={pendingDriveAction}
        isBusy={isSyncingDrive}
        onCancel={() => setPendingDriveAction(null)}
        onConfirm={() => void handleExecuteConfirmedDriveAction()}
      />

      {isLoadingInitialCloudStock && (
        <div
          data-testid="initial-stock-loading-screen"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#FAF8F5]/95 dark:bg-[#0B0F17]/95 backdrop-blur-sm p-6"
        >
          <div className="max-w-xs w-full text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#D99B00] mx-auto" />
            <h2 className="font-display text-base font-extrabold text-stone-900 dark:text-white">
              Carregando suas mensagens
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              Sincronizando esboços, histórico e preferências com segurança...
            </p>
          </div>
        </div>
      )}

      {shouldShowFreshLoginGate && (
        <div
          data-testid="fresh-install-login-gate"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-6 shadow-2xl space-y-5">
            <div className="text-center space-y-1.5">
              <h2 className="font-display text-lg font-extrabold text-stone-900 dark:text-white">
                Bem-vindo ao YESHUA
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                Entre para sincronizar suas mensagens entre computador, tablet e celular, ou continue offline neste aparelho.
              </p>
            </div>

            {authNotice && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {authNotice}
              </div>
            )}

            <button
              type="button"
              disabled={isSigningInGoogle}
              onClick={() => void handleSignInGoogle()}
              className="w-full rounded-xl bg-[#D99B00] hover:bg-[#B8860B] text-white py-2.5 text-sm font-bold shadow-sm transition-colors disabled:opacity-60"
            >
              {isSigningInGoogle ? 'Conectando...' : 'Entrar com Google'}
            </button>

            <EmailPasswordAuthForm
              onSignInEmailPassword={handleSignInEmailPassword}
              onSignUpEmailPassword={handleSignUpEmailPassword}
              onSendPasswordReset={handleSendPasswordReset}
            />

            <button
              type="button"
              onClick={() => {
                setDismissedLoginPrompt(true);
                safeLocalStorageSetItem(localStorage, 'ide_app_dismissed_login', '1');
              }}
              className="w-full text-center text-xs font-semibold text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200 py-1.5"
            >
              Continuar neste aparelho sem conta
            </button>
          </div>
        </div>
      )}

      <ExitAppConfirmModal
        isOpen={isExitConfirmOpen}
        onStay={() => setIsExitConfirmOpen(false)}
        onConfirmExit={handleConfirmExitApp}
      />

      <SwitchMp3ConfirmModal
        isOpen={Boolean(pendingTelaoAudioSwitch)}
        currentFileName={pendingTelaoAudioSwitch?.evaluation.currentFileName || ''}
        targetFileName={pendingTelaoAudioSwitch?.evaluation.targetFileName || ''}
        onConfirm={handleConfirmTelaoAudioSwitch}
        onCancel={() => setPendingTelaoAudioSwitch(null)}
        isDark={uiTheme === 'dark'}
      />

      {exitFallbackNotice && (
        <div
          data-testid="exit-app-fallback-notice"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[95] rounded-xl bg-stone-900 dark:bg-slate-800 text-white px-4 py-2.5 text-xs font-semibold shadow-xl"
        >
          Para fechar o aplicativo, use o botão Início ou deslize para cima no aparelho.
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}