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
import { SlideStyleModal } from './components/SlideStyleModal';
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
import {
  type AppNavLocation,
  ROOT_HOME_LOCATION,
  recordNavTransition,
  resolveBackNavigation,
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
  loadAudioBlobLocally,
  loadSnapshotFromIndexedDb,
  pickHydratedLocalSnapshot,
  readLocalStorageSnapshotFallback,
  requestPersistentBrowserStorage,
  safeLocalStorageSetItem,
  saveAudioBlobLocally,
  saveSnapshotToIndexedDb,
  type LocalAppSnapshot,
  type LocalStorageHealth,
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
import { EmailPasswordAuthForm } from './components/EmailPasswordAuthForm';
import {
  sendPasswordReset,
  signInWithEmailPassword,
  signUpWithEmailPassword,
} from './utils/emailAuth';
import {
  deleteFileFromFirebaseStorage,
  isFirebaseStorageUrl,
  uploadFileToFirebaseStorage,
} from './utils/firebaseStorageSync';
import { clampSlideFontScale, clampVersesPerScreen } from './utils/versePagination';
import {
  adjustAudioVolume,
  buildAudioStateFromTrack,
  clampAudioVolume,
  formatAudioVolumePercent,
  isValidMp3FileMeta,
  MAX_MP3_UPLOAD_BYTES,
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
  const initialParams = useMemo(() => readUrlReceiverParams(), []);
  const [isReceiverMode, setIsReceiverMode] = useState<boolean>(initialParams.isReceiver);
  const [initialReceiverCode, setInitialReceiverCode] = useState<string>(initialParams.code);

  const handleExitReceiverMode = useCallback(() => {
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
      handleExitReceiverMode();
    };

    window.addEventListener('pointerdown', handleGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleGesture, { capture: true, passive: true });
    window.addEventListener('popstate', handleReceiverPopState);
    return () => {
      window.removeEventListener('pointerdown', handleGesture, true);
      window.removeEventListener('keydown', handleGesture, true);
      window.removeEventListener('popstate', handleReceiverPopState);
    };
  }, [isReceiverMode, handleExitReceiverMode]);

  if (isReceiverMode) {
    return (
      <ProjectorReceiverView
        initialCode={initialReceiverCode}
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

function PreacherConsoleApp({
  onEnterReceiverMode,
}: {
  onEnterReceiverMode: (prefillCode?: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [uiTheme, setUiTheme] = useState<AppUiTheme>(() => {
    try {
      return localStorage.getItem('ide_app_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [sermons, setSermons] = useState<Sermon[]>(() => {
    try {
      return parseStoredSermons(localStorage.getItem('ide_app_sermons'), []);
    } catch {
      return [];
    }
  });
  const [folders, setFolders] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_folders');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((f): f is string => typeof f === 'string' && f.trim().length > 0);
        }
      }
    } catch {}
    return ['Pregação', 'Estudos Bíblicos', 'Discipulado'];
  });
  const [preachingThemes, setPreachingThemes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_preaching_themes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
        }
      }
    } catch {}
    return ['Oferta', 'Culto', 'Encontro', 'Imersão'];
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
      const savedId = localStorage.getItem('ide_app_active_sermon_id');
      if (savedId && sermons.some((s) => s.id === savedId)) {
        return savedId;
      }
    } catch {}
    return sermons[0]?.id || '';
  });
  const activeSermonIdRef = useRef<string>(activeSermonId);
  activeSermonIdRef.current = activeSermonId;
  const [preacherName, setPreacherName] = useState<string>(() => {
    try {
      return localStorage.getItem('ide_app_preacher_name') || '';
    } catch {
      return '';
    }
  });
  const [isPulpitActive, setIsPulpitActive] = useState<boolean>(false);
  const [currentTopicIndex, setCurrentTopicIndex] = useState<number>(0);

  // Timer Core State
  const activeSermon: Sermon | null =
    sermons.find((s) => s.id === activeSermonId) || sermons[0] || null;
  const [totalSeconds, setTotalSeconds] = useState<number>((activeSermon?.targetTotalMinutes || 35) * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  // Bible Version & Highlights State (persisted)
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
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const highlightedVerses = useMemo(() => {
    const map: Record<string, string> = {};
    for (const h of savedHighlights) {
      map[h.key] = '#E5A93C';
    }
    return map;
  }, [savedHighlights]);

  // Live Telão Sync State (Public Shared Room via Firestore / WebSocket / Bluetooth)
  const [isBlackout, setIsBlackout] = useState<boolean>(false);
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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showAdvancedTelaoTools, setShowAdvancedTelaoTools] = useState(false);
  const [launchModalState, setLaunchModalState] = useState<{
    mode: 'choose' | 'fixed-conflict';
    sermon: Sermon | null;
    enterPulpitAfter: boolean;
    conflict: FixedRoomOccupancyInfo | null;
  } | null>(null);

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch {}
  }, [activeTab]);
  const [backgroundAssets, setBackgroundAssets] = useState<SlideBackgroundAsset[]>(() =>
    loadStoredBackgrounds()
  );
  const [versesPerScreen, setVersesPerScreen] = useState<VersesPerTelaoScreen>(() => {
    try {
      return clampVersesPerScreen(localStorage.getItem('ide_app_verses_per_screen'));
    } catch {
      return 2;
    }
  });
  const [verseFontScale, setVerseFontScale] = useState<number>(() => {
    try {
      return clampSlideFontScale(localStorage.getItem('ide_app_verse_font_scale'));
    } catch {
      return 1.0;
    }
  });
  const [slideStyleModalIndex, setSlideStyleModalIndex] = useState<number | null>(null);
  const [projectionAudioState, setProjectionAudioState] = useState<ProjectionAudioState | null>(() =>
    buildAudioStateFromTrack(activeSermon?.audioTrack)
  );
  const trackDefaultsSigRef = useRef<string>('');

  // Modals & Drawers
  const [isProjectionOpen, setIsProjectionOpen] = useState(false);
  const [isFlourishOpen, setIsFlourishOpen] = useState(false);
  const [isAiWizardOpen, setIsAiWizardOpen] = useState(false);
  const [aiWizardSource, setAiWizardSource] = useState<WizardStartMode>('active-sermon');
  const [aiWizardInitialStep, setAiWizardInitialStep] = useState<1 | 2>(1);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExitConfirmOpen, setIsExitConfirmOpen] = useState(false);
  const [exitFallbackNotice, setExitFallbackNotice] = useState<string | null>(null);
  const [pendingDuplicateSermon, setPendingDuplicateSermon] = useState<{
    sermon: Sermon;
    match: DuplicateSermonMatch;
    afterCommit?: (savedSermon: Sermon) => void;
  } | null>(null);
  const [isBibleDrawerOpen, setIsBibleDrawerOpen] = useState(false);
  const [bibleDrawerTarget, setBibleDrawerTarget] = useState<{
    book: string;
    chapter: number;
    verse?: number;
  }>({
    book: 'Romanos',
    chapter: 8,
    verse: 28,
  });

  // Schedule Events (persisted locally)
  const [events, setEvents] = useState<ScheduleEvent[]>(() => {
    try {
      const saved = localStorage.getItem('ide_app_schedule_events');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Local IndexedDB Persistence & Health State
  const hasHydratedLocalDbRef = useRef<boolean>(false);
  const [hasHydratedLocalDb, setHasHydratedLocalDb] = useState<boolean>(false);
  const lastPersistedSermonsRef = useRef<Sermon[] | null>(null);
  const lastPersistedEventsRef = useRef<ScheduleEvent[] | null>(null);
  const lastPersistedBackgroundsRef = useRef<SlideBackgroundAsset[] | null>(null);
  const [localStorageHealth, setLocalStorageHealth] = useState<LocalStorageHealth>({
    indexedDbSupported: typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined',
    persisted: false,
    usageBytes: null,
    quotaBytes: null,
    localStorageQuotaHit: false,
  });

  // Google Auth & Google Drive Sync State
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState<boolean>(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [driveInspection, setDriveInspection] = useState<DriveWorkspaceInspection | null>(null);
  const [isInspectingDrive, setIsInspectingDrive] = useState<boolean>(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState<boolean>(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveFeedback, setDriveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lastDriveSyncAt, setLastDriveSyncAt] = useState<string | null>(null);
  const [lastDriveFileId, setLastDriveFileId] = useState<string | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'quota-paused'
  >('idle');
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const [isSyncingCloudManual, setIsSyncingCloudManual] = useState<boolean>(false);
  const [cloudSyncFeedback, setCloudSyncFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingDriveConfirmAction, setPendingDriveConfirmAction] =
    useState<DriveConfirmAction | null>(null);

  const [isInitialStockLoading, setIsInitialStockLoading] = useState<boolean>(false);
  const [initialStockError, setInitialStockError] = useState<string | null>(null);
  const [isRefreshingStock, setIsRefreshingStock] = useState<boolean>(false);
  const [hasDismissedLoginGate, setHasDismissedLoginGate] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') return true;
      }
      return localStorage.getItem('ide_app_dismissed_login') === 'true';
    } catch {
      return false;
    }
  });

  const hasExistingAccount = useMemo(() => {
    try {
      if (typeof window === 'undefined') return false;
      const logged = localStorage.getItem('ide_app_has_logged_in') === 'true';
      const storedSermons = localStorage.getItem('ide_app_sermons');
      const hasSermons = Boolean(storedSermons && JSON.parse(storedSermons).length > 0);
      return logged || hasSermons;
    } catch {
      return false;
    }
  }, []);

  const showLoginGate =
    !isCheckingAuth &&
    !isInitialStockLoading &&
    !googleUser &&
    !hasExistingAccount &&
    sermons.length === 0 &&
    !hasDismissedLoginGate;

  const sermonsRef = useRef<Sermon[]>(sermons);
  sermonsRef.current = sermons;
  const eventsRef = useRef<ScheduleEvent[]>(events);
  eventsRef.current = events;
  const backgroundAssetsRef = useRef<SlideBackgroundAsset[]>(backgroundAssets);
  backgroundAssetsRef.current = backgroundAssets;

  const firestorePulledUidRef = useRef<string | null>(null);
  const [cloudPullSeq, setCloudPullSeq] = useState<number>(0);
  const pendingAuthUserRef = useRef<User | null>(null);
  const lastCloudPullAtRef = useRef<number>(0);
  const activeCloudLoadRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);
  const isApplyingRemoteSyncRef = useRef<boolean>(false);
  const syncedSermonRefsRef = useRef<Map<string, Sermon>>(new Map());
  const syncedEventRefsRef = useRef<Map<string, ScheduleEvent>>(new Map());
  const syncedBgRefsRef = useRef<Map<string, SlideBackgroundAsset>>(new Map());
  const syncedPrefsSigRef = useRef<string>('');
  const pendingLocalSermonIdsRef = useRef<Map<string, number>>(new Map());
  const unsyncedLocalSermonIdsRef = useRef<Set<string>>(new Set());
  const pendingDeleteSermonIdsRef = useRef<Set<string>>(new Set());
  const pendingDeleteEventIdsRef = useRef<Set<string>>(new Set());
  const syncedSermonIdsRef = useRef<Set<string>>(new Set());
  const syncedEventIdsRef = useRef<Set<string>>(new Set());
  const defaultSermonIds = useMemo(() => new Set(DEFAULT_SERMONS.map((s) => s.id)), []);

  const markLocalSermonPending = useCallback((sermonId: string) => {
    const cleanId = sanitizeId(sermonId, 'sermon');
    const now = Date.now();
    pendingLocalSermonIdsRef.current.set(cleanId, now);
    pendingLocalSermonIdsRef.current.set(sermonId, now);
    unsyncedLocalSermonIdsRef.current.add(cleanId);
    unsyncedLocalSermonIdsRef.current.add(sermonId);
    const removedDelete =
      pendingDeleteSermonIdsRef.current.delete(cleanId) ||
      pendingDeleteSermonIdsRef.current.delete(sermonId);
    if (removedDelete) {
      const ownerUid = pendingAuthUserRef.current?.uid || readLastCloudOwnerUid();
      if (ownerUid) {
        writePendingDeleteSermonIdsForUid(
          sanitizeId(ownerUid, 'user'),
          pendingDeleteSermonIdsRef.current
        );
      }
    }
  }, []);

  const clearLocalSermonPending = useCallback((sermonId: string) => {
    const cleanId = sanitizeId(sermonId, 'sermon');
    pendingLocalSermonIdsRef.current.delete(cleanId);
    pendingLocalSermonIdsRef.current.delete(sermonId);
    unsyncedLocalSermonIdsRef.current.delete(cleanId);
    unsyncedLocalSermonIdsRef.current.delete(sermonId);
  }, []);

  const getActiveProtectedSermonIds = useCallback(() => {
    const now = Date.now();
    const active = new Set<string>(unsyncedLocalSermonIdsRef.current);
    for (const [id, ts] of pendingLocalSermonIdsRef.current.entries()) {
      if (now - ts < 15000) {
        active.add(id);
      } else {
        pendingLocalSermonIdsRef.current.delete(id);
      }
    }
    return active;
  }, []);

  const commitLocalSermons = useCallback((updater: (prev: Sermon[]) => Sermon[]): Sermon[] => {
    const next = updater(sermonsRef.current);
    sermonsRef.current = next;
    setSermons(next);
    return next;
  }, []);

  const flushCreatedSermonImmediately = useCallback(
    (uidRaw: string | null | undefined, targetSermon: Sermon) => {
      if (!uidRaw || isFirestoreQuotaPaused()) return;
      const uid = sanitizeId(uidRaw, 'user');
      const cleanId = sanitizeId(targetSermon.id, 'sermon');
      syncedSermonRefsRef.current.delete(cleanId);
      setCloudSyncStatus('syncing');
      void pushSermonToFirestore(uid, targetSermon).then((res) => {
        if (res.ok) {
          syncedSermonRefsRef.current.set(cleanId, targetSermon);
          syncedSermonIdsRef.current.add(cleanId);
          clearLocalSermonPending(targetSermon.id);
          writeSyncedIdsForUid('sermons', uid, syncedSermonIdsRef.current);
          setCloudSyncStatus('synced');
          setLastCloudSyncAt(new Date().toISOString());
        } else {
          syncedSermonRefsRef.current.delete(cleanId);
          setCloudSyncStatus(
            res.quotaPaused || isFirestoreQuotaPaused() ? 'quota-paused' : 'idle'
          );
        }
      });
    },
    [clearLocalSermonPending]
  );

  const {
    transmissionTarget,
    pairingCode,
    fixedChurchCode,
    isSocketConnected,
    isHttpFallbackActive,
    connectedDisplays,
    cloudRelayActive,
    cloudRelayError,
    fixedRoomOccupancy,
    fixedRoomTakenOverNotice,
    clearFixedRoomTakenOverNotice,
    isDevHost,
    publicUrlReachable,
    checkingPublicUrl,
    recheckPublicUrl,
    retryCloudSync,
    downloadStandaloneTelaoFile,
    startFixedTransmission,
    startCodeTransmission,
    stopTransmission,
    regenerateCode,
    receiverBaseUrl,
    receiverDirectUrl,
    publicReceiverDirectUrl,
    localPreviewBaseUrl,
    fixedChurchReceiverUrl,
    publicFixedChurchReceiverUrl,
  } = useProjectionHost({
    sermon: activeSermon || EMPTY_PROJECTION_SERMON,
    currentTopicIndex,
    isBlackout,
    slideTheme,
    customVerseSlide,
    audioState: projectionAudioState,
    hostIdentityUid: googleUser?.uid || null,
  });

  const bluetooth = useBluetoothProjectionHost({
    code: transmissionTarget === 'fixed' ? fixedChurchCode : pairingCode,
    sermon: activeSermon || EMPTY_PROJECTION_SERMON,
    currentTopicIndex,
    slideTheme,
    isBlackout,
    customVerseSlide,
  });

  // Hydrate full persistent snapshot from IndexedDB on mount (fixes 5 MB localStorage overflow & PWA reset)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [idbSnap, persistInfo] = await Promise.all([
        loadSnapshotFromIndexedDb(),
        requestPersistentBrowserStorage(),
      ]);
      if (cancelled) return;

      const lsFallback = readLocalStorageSnapshotFallback(
        typeof window !== 'undefined' ? window.localStorage : null,
        []
      );
      const hydrated = pickHydratedLocalSnapshot({
        indexedDbSnapshot: idbSnap,
        localStorageSnapshot: lsFallback,
        defaultSermonIds,
      });

      if (hydrated) {
        isApplyingRemoteSyncRef.current = true;
        if (hydrated.sermons.length > 0 && !firestorePulledUidRef.current) {
          const ownerUid = pendingAuthUserRef.current?.uid || readLastCloudOwnerUid();
          const persistedDeletes = ownerUid
            ? readPendingDeleteSermonIdsForUid(sanitizeId(ownerUid, 'user'))
            : new Set<string>();
          for (const dId of persistedDeletes) {
            pendingDeleteSermonIdsRef.current.add(dId);
          }
          const visibleHydratedSermons = hydrated.sermons.filter((s) => {
            const cleanId = sanitizeId(s.id, 'sermon');
            return (
              !pendingDeleteSermonIdsRef.current.has(cleanId) &&
              !pendingDeleteSermonIdsRef.current.has(s.id)
            );
          });
          const protectedIds = getActiveProtectedSermonIds();
          commitLocalSermons((current) => {
            if (protectedIds.size === 0) return visibleHydratedSermons;
            const hydratedIds = new Set(
              visibleHydratedSermons.map((s) => sanitizeId(s.id, 'sermon'))
            );
            const extras = current.filter(
              (s) =>
                protectedIds.has(s.id) &&
                !hydratedIds.has(sanitizeId(s.id, 'sermon')) &&
                !pendingDeleteSermonIdsRef.current.has(sanitizeId(s.id, 'sermon'))
            );
            return extras.length > 0 ? [...extras, ...visibleHydratedSermons] : visibleHydratedSermons;
          });
        }
        if (Array.isArray(hydrated.folders) && hydrated.folders.length > 0) {
          setFolders(hydrated.folders);
        }
        if (Array.isArray(hydrated.preachingThemes) && hydrated.preachingThemes.length > 0) {
          setPreachingThemes(hydrated.preachingThemes);
        }
        if (Array.isArray(hydrated.quickNotes)) {
          setQuickNotes(hydrated.quickNotes);
        }
        if (Array.isArray(hydrated.events)) {
          setEvents(hydrated.events);
        }
        if (Array.isArray(hydrated.backgroundAssets)) {
          setBackgroundAssets(hydrated.backgroundAssets);
        }
        if (Array.isArray(hydrated.savedHighlights)) {
          setSavedHighlights(hydrated.savedHighlights);
        }
        if (typeof hydrated.preacherName === 'string') {
          setPreacherName(hydrated.preacherName);
        }
        if (hydrated.activeSermonId) {
          setActiveSermonId(hydrated.activeSermonId);
        }
        if (hydrated.bibleVersion) {
          setBibleVersion(hydrated.bibleVersion);
        }
        if (hydrated.slideTheme) {
          setSlideTheme(hydrated.slideTheme);
        }
        if (hydrated.uiTheme) {
          setUiTheme(hydrated.uiTheme);
        }
        if (hydrated.versesPerScreen) {
          setVersesPerScreen(clampVersesPerScreen(hydrated.versesPerScreen));
        }
        if (hydrated.verseFontScale) {
          setVerseFontScale(clampSlideFontScale(hydrated.verseFontScale));
        }
        if (hydrated.lastDriveSyncAt) {
          setLastDriveSyncAt(hydrated.lastDriveSyncAt);
        }
        if (hydrated.lastDriveFileId) {
          setLastDriveFileId(hydrated.lastDriveFileId);
        }
        setTimeout(() => {
          isApplyingRemoteSyncRef.current = false;
        }, 50);
      }

      hasHydratedLocalDbRef.current = true;
      setHasHydratedLocalDb(true);
      setLocalStorageHealth((prev) => ({
        ...prev,
        persisted: persistInfo.persisted,
        usageBytes: persistInfo.usageBytes,
        quotaBytes: persistInfo.quotaBytes,
      }));
    })();

    return () => {
      cancelled = true;
    };
  }, [defaultSermonIds]);

  const buildCurrentLocalSnapshot = useCallback(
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

  // Persist complete state to IndexedDB + quota-safe localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', uiTheme === 'dark');

    if (typeof window !== 'undefined') {
      const storage = window.localStorage;
      safeLocalStorageSetItem(storage, 'ide_app_theme', uiTheme);
      safeLocalStorageSetItem(storage, 'ide_app_folders', JSON.stringify(folders));
      safeLocalStorageSetItem(storage, 'ide_app_preaching_themes', JSON.stringify(preachingThemes));
      safeLocalStorageSetItem(storage, 'ide_app_quick_notes', JSON.stringify(quickNotes));
      safeLocalStorageSetItem(storage, 'ide_app_bible_version', bibleVersion);
      safeLocalStorageSetItem(storage, 'ide_app_bible_highlights', JSON.stringify(savedHighlights));
      safeLocalStorageSetItem(storage, 'ide_app_active_sermon_id', activeSermonId);
      safeLocalStorageSetItem(storage, 'ide_app_slide_theme', slideTheme);
      safeLocalStorageSetItem(storage, 'ide_app_preacher_name', preacherName);
      safeLocalStorageSetItem(storage, 'ide_app_verses_per_screen', String(versesPerScreen));
      safeLocalStorageSetItem(storage, 'ide_app_verse_font_scale', String(verseFontScale));

      if (lastPersistedEventsRef.current !== events) {
        lastPersistedEventsRef.current = events;
        safeLocalStorageSetItem(storage, 'ide_app_schedule_events', JSON.stringify(events));
      }

      if (hasHydratedLocalDbRef.current && lastPersistedSermonsRef.current !== sermons) {
        const hadPriorPersistedRef = lastPersistedSermonsRef.current !== null;
        lastPersistedSermonsRef.current = sermons;
        const sermonsRes = safeLocalStorageSetItem(
          storage,
          'ide_app_sermons',
          JSON.stringify(sermons)
        );
        if (sermonsRes.ok && hadPriorPersistedRef) {
          safeLocalStorageSetItem(storage, LOCAL_UPDATED_AT_KEY, String(Date.now()));
        }
        if (sermonsRes.quotaExceeded) {
          setLocalStorageHealth((prev) =>
            prev.localStorageQuotaHit ? prev : { ...prev, localStorageQuotaHit: true }
          );
        }
      }

      if (lastPersistedBackgroundsRef.current !== backgroundAssets) {
        lastPersistedBackgroundsRef.current = backgroundAssets;
        const bgOk = saveStoredBackgrounds(backgroundAssets);
        if (!bgOk) {
          setLocalStorageHealth((prev) =>
            prev.localStorageQuotaHit ? prev : { ...prev, localStorageQuotaHit: true }
          );
        }
      }
    }

    if (!hasHydratedLocalDbRef.current) return;

    const snapshot = buildCurrentLocalSnapshot();
    const timer = setTimeout(() => {
      void saveSnapshotToIndexedDb(snapshot);
    }, 180);

    const flushOnHide = () => {
      if (document.visibilityState === 'hidden') {
        void saveSnapshotToIndexedDb(snapshot);
      }
    };
    const flushOnPageHide = () => {
      void saveSnapshotToIndexedDb(snapshot);
    };

    document.addEventListener('visibilitychange', flushOnHide);
    window.addEventListener('pagehide', flushOnPageHide);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', flushOnHide);
      window.removeEventListener('pagehide', flushOnPageHide);
    };
  }, [
    uiTheme,
    sermons,
    folders,
    preachingThemes,
    quickNotes,
    bibleVersion,
    savedHighlights,
    activeSermonId,
    slideTheme,
    preacherName,
    events,
    backgroundAssets,
    versesPerScreen,
    verseFontScale,
    buildCurrentLocalSnapshot,
  ]);

  const refreshDriveInspection = useCallback(async (tokenToUse: string) => {
    setIsInspectingDrive(true);
    setDriveError(null);
    try {
      const inspection = await inspectYeshuaDriveState(tokenToUse);
      setDriveInspection(inspection);
      return inspection;
    } catch (err: unknown) {
      if (err instanceof DriveAuthExpiredError) {
        invalidateCachedDriveAccessToken();
        setDriveAccessToken(null);
        setDriveError(err.message);
      } else {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Não foi possível verificar sua pasta no Google Drive.'
        );
      }
      return null;
    } finally {
      setIsInspectingDrive(false);
    }
  }, []);

  const loadCloudStock = useCallback(
    async (user: User, isFirstLoad = false) => {
      const uid = sanitizeId(user.uid, 'user');
      if (!isFirstLoad && typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      if (activeCloudLoadRef.current && activeCloudLoadRef.current.uid === uid) {
        return activeCloudLoadRef.current.promise;
      }

      const runLoad = async () => {
        if (isFirstLoad) {
          setIsInitialStockLoading(true);
          setInitialStockError(null);
        } else {
          setIsRefreshingStock(true);
        }
        setCloudSyncStatus('syncing');

        let keepBlockingLoadingScreen = false;
        try {
          if (isFirstLoad && typeof navigator !== 'undefined' && navigator.onLine === false) {
            keepBlockingLoadingScreen = true;
            setInitialStockError(
              'Você está sem internet agora. Conecte-se para baixar seu estoque completo da nuvem.'
            );
            setCloudSyncStatus('idle');
            return;
          }

          await ensureUserAccountDocs(user);
          const cloud = await fetchUserCloudStateFromFirestore(uid);
          if (!cloud) {
            if (isFirstLoad) {
              keepBlockingLoadingScreen = true;
              setInitialStockError(
                isFirestoreQuotaPaused()
                  ? 'Limite diário temporário do servidor atingido. Tente novamente mais tarde ou entre em modo offline.'
                  : 'Não foi possível buscar seu estoque na nuvem. Verifique sua internet e tente novamente.'
              );
            }
            setCloudSyncStatus(isFirestoreQuotaPaused() ? 'quota-paused' : 'idle');
            return;
          }

          const persistedDeletes = readPendingDeleteSermonIdsForUid(uid);
          for (const dId of persistedDeletes) {
            pendingDeleteSermonIdsRef.current.add(dId);
          }

          const lastOwnerUid = readLastCloudOwnerUid();
          const canMigrateLocal = shouldMigrateLocalSermonsForAccount(lastOwnerUid, uid);
          const previouslySyncedSermons = canMigrateLocal
            ? syncedSermonIdsRef.current.size > 0
              ? syncedSermonIdsRef.current
              : readSyncedIdsForUid('sermons', uid)
            : new Set<string>();

          isApplyingRemoteSyncRef.current = true;
          const reconciled = reconcileAccountSermons({
            cloudSermons: cloud.sermons,
            localSermons: sermonsRef.current,
            defaultSermons: [],
            defaultSermonIds,
            previouslySyncedIds: previouslySyncedSermons,
            lastCloudOwnerUid: lastOwnerUid,
            currentUid: uid,
            fromCache: cloud.sermonsFromCache,
            protectedIds: getActiveProtectedSermonIds(),
            pendingDeleteIds: pendingDeleteSermonIdsRef.current,
          });

          const uploadIdSet = new Set(
            reconciled.sermonsToUpload.map((s) => sanitizeId(s.id, 'sermon'))
          );
          for (const item of reconciled.sermons) {
            const cleanId = sanitizeId(item.id, 'sermon');
            if (!uploadIdSet.has(cleanId)) {
              syncedSermonRefsRef.current.set(cleanId, item);
            }
          }

          sermonsRef.current = reconciled.sermons;
          setSermons(reconciled.sermons);

          const currentActiveId = activeSermonIdRef.current;
          let resolvedActiveId = currentActiveId;
          if (reconciled.sermons.length > 0) {
            const activeStillValid = reconciled.sermons.some((s) => s.id === currentActiveId);
            if (!activeStillValid) {
              const prefActive = cloud.preferences?.activeSermonId;
              resolvedActiveId =
                prefActive && reconciled.sermons.some((s) => s.id === prefActive)
                  ? prefActive
                  : reconciled.sermons[0].id;
              setActiveSermonId(resolvedActiveId);
            }
          } else {
            resolvedActiveId = '';
            setActiveSermonId('');
          }

          const nowMs = Date.now();
          if (typeof window !== 'undefined') {
            const sermonsSaveRes = safeLocalStorageSetItem(
              window.localStorage,
              'ide_app_sermons',
              JSON.stringify(reconciled.sermons)
            );
            if (sermonsSaveRes.ok) {
              safeLocalStorageSetItem(window.localStorage, LOCAL_UPDATED_AT_KEY, String(nowMs));
              lastPersistedSermonsRef.current = reconciled.sermons;
            }
            safeLocalStorageSetItem(window.localStorage, 'ide_app_has_logged_in', 'true');
            safeLocalStorageSetItem(window.localStorage, 'ide_app_active_sermon_id', resolvedActiveId);
          }
          if (hasHydratedLocalDbRef.current) {
            void saveSnapshotToIndexedDb({
              ...buildCurrentLocalSnapshot(),
              updatedAt: nowMs,
              sermons: reconciled.sermons,
              activeSermonId: resolvedActiveId,
            });
          }

          const nextSyncedSermonIds = new Set(reconciled.nextSyncedIds);
          syncedSermonIdsRef.current = nextSyncedSermonIds;
          writeSyncedIdsForUid('sermons', uid, nextSyncedSermonIds);

          // Apply cloud preferences
          if (cloud.preferences) {
            const p = cloud.preferences;
            if (Array.isArray(p.folders) && p.folders.length > 0) {
              setFolders(p.folders);
            }
            if (Array.isArray(p.preachingThemes) && p.preachingThemes.length > 0) {
              setPreachingThemes(p.preachingThemes);
            }
            if (Array.isArray(p.quickNotes)) {
              setQuickNotes(p.quickNotes);
            }
            if (Array.isArray(p.savedHighlights)) {
              setSavedHighlights(p.savedHighlights);
            }
            if (p.bibleVersion) setBibleVersion(p.bibleVersion);
            if (p.slideTheme) setSlideTheme(p.slideTheme);
            if (p.uiTheme) setUiTheme(p.uiTheme);
          }

          // Retry pending tombstoned deletes against authoritative server list
          if (!isFirestoreQuotaPaused() && !cloud.sermonsFromCache && pendingDeleteSermonIdsRef.current.size > 0) {
            const cloudIdSet = new Set(cloud.sermons.map((s) => sanitizeId(s.id, 'sermon')));
            const pendingList = Array.from(pendingDeleteSermonIdsRef.current);
            for (const delId of pendingList) {
              const cleanDelId = sanitizeId(delId, 'sermon');
              if (!cloudIdSet.has(cleanDelId)) {
                pendingDeleteSermonIdsRef.current.delete(delId);
                pendingDeleteSermonIdsRef.current.delete(cleanDelId);
                continue;
              }
              void deleteSermonFromFirestore(uid, cleanDelId).then((res) => {
                if (res.ok) {
                  pendingDeleteSermonIdsRef.current.delete(delId);
                  pendingDeleteSermonIdsRef.current.delete(cleanDelId);
                  writePendingDeleteSermonIdsForUid(uid, pendingDeleteSermonIdsRef.current);
                }
              });
            }
            writePendingDeleteSermonIdsForUid(uid, pendingDeleteSermonIdsRef.current);
          }

          if (!cloud.sermonsFromCache) {
            writeLastCloudOwnerUid(uid);
            firestorePulledUidRef.current = uid;
            lastCloudPullAtRef.current = Date.now();
            setCloudPullSeq((n) => n + 1);
          }

          if (!isFirestoreQuotaPaused() && reconciled.sermonsToUpload.length > 0) {
            void Promise.all(
              reconciled.sermonsToUpload.map((s) => {
                const cleanId = sanitizeId(s.id, 'sermon');
                syncedSermonRefsRef.current.delete(cleanId);
                return pushSermonToFirestore(uid, s).then((res) => {
                  if (res.ok) {
                    syncedSermonRefsRef.current.set(cleanId, s);
                    syncedSermonIdsRef.current.add(cleanId);
                    clearLocalSermonPending(s.id);
                    return true;
                  }
                  return false;
                });
              })
            ).then((results) => {
              if (results.some(Boolean)) {
                writeSyncedIdsForUid('sermons', uid, syncedSermonIdsRef.current);
              }
            });
          }

          setCloudSyncStatus(cloud.sermonsFromCache ? 'idle' : 'synced');
          if (!cloud.sermonsFromCache) {
            setLastCloudSyncAt(new Date().toISOString());
          }
        } catch (err) {
          console.warn('Error loading cloud stock:', err);
          if (isFirstLoad) {
            keepBlockingLoadingScreen = true;
            setInitialStockError(
              'Falha ao carregar seu estoque da nuvem. Verifique sua conexão e tente novamente.'
            );
          }
          setCloudSyncStatus('idle');
        } finally {
          if (!keepBlockingLoadingScreen) {
            setIsInitialStockLoading(false);
            setInitialStockError(null);
          }
          setIsRefreshingStock(false);
          setTimeout(() => {
            isApplyingRemoteSyncRef.current = false;
          }, 120);
        }
      };

      const promise = runLoad().finally(() => {
        if (activeCloudLoadRef.current?.promise === promise) {
          activeCloudLoadRef.current = null;
        }
      });
      activeCloudLoadRef.current = { uid, promise };
      return promise;
    },
    [
      defaultSermonIds,
      getActiveProtectedSermonIds,
      clearLocalSermonPending,
      buildCurrentLocalSnapshot,
    ]
  );

  // Google Auth State Listener + Firestore Account Cloud Sync (strictly gated on IndexedDB hydration)
  useEffect(() => {
    const unsubscribe = initGoogleAuth(({ user, accessToken, isCheckingAuth: checking }) => {
      pendingAuthUserRef.current = user;
      setGoogleUser(user);
      setDriveAccessToken(accessToken);
      setIsCheckingAuth(checking);
      if (!user) {
        firestorePulledUidRef.current = null;
        lastCloudPullAtRef.current = 0;
        pendingDeleteSermonIdsRef.current.clear();
        setDriveInspection(null);
      } else {
        try {
          localStorage.setItem('ide_app_has_logged_in', 'true');
        } catch {}
        const uid = sanitizeId(user.uid, 'user');
        const persistedDeletes = readPendingDeleteSermonIdsForUid(uid);
        for (const dId of persistedDeletes) {
          pendingDeleteSermonIdsRef.current.add(dId);
        }
        if (!hasHydratedLocalDbRef.current) {
          return;
        }
        if (firestorePulledUidRef.current === uid) return;
        const hasSermonsLocally = sermonsRef.current.length > 0;
        if (!hasSermonsLocally && !firestorePulledUidRef.current) {
          void loadCloudStock(user, true);
        } else {
          void loadCloudStock(user, false);
        }
      }
    });
    return unsubscribe;
  }, [loadCloudStock]);

  // Trigger initial cloud pull once IndexedDB hydration completes so sermonsRef always has local data
  useEffect(() => {
    if (!hasHydratedLocalDb) return;
    const pendingUser = pendingAuthUserRef.current;
    if (!pendingUser) return;
    const uid = sanitizeId(pendingUser.uid, 'user');
    if (firestorePulledUidRef.current === uid) return;
    if (activeCloudLoadRef.current?.uid === uid) return;
    const hasSermonsLocally = sermonsRef.current.length > 0;
    void loadCloudStock(pendingUser, !hasSermonsLocally && !firestorePulledUidRef.current);
  }, [hasHydratedLocalDb, loadCloudStock]);

  useEffect(() => {
    if (!driveAccessToken) return;
    void refreshDriveInspection(driveAccessToken);
  }, [driveAccessToken, refreshDriveInspection]);

  // Automatic throttled cloud refresh when returning to app, regaining internet, or opening messages
  useEffect(() => {
    if (!googleUser || !hasHydratedLocalDb) return;
    const uid = sanitizeId(googleUser.uid, 'user');

    const triggerRefreshIfDue = (minElapsedMs: number) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (
        firestorePulledUidRef.current === uid &&
        unsyncedLocalSermonIdsRef.current.size > 0
      ) {
        return;
      }
      if (Date.now() - lastCloudPullAtRef.current < minElapsedMs) return;
      void loadCloudStock(googleUser, false);
    };

    if ((activeTab === 'sermons' || activeTab === 'home') && messagesView === 'folders') {
      triggerRefreshIfDue(15000);
    }

    const onOnline = () => triggerRefreshIfDue(1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        triggerRefreshIfDue(15000);
      }
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeTab, messagesView, googleUser, hasHydratedLocalDb, loadCloudStock]);



  // Background Firestore sync for sermons, events, and backgrounds (only after authoritative pull for this UID)
  useEffect(() => {
    if (!googleUser || !hasHydratedLocalDb) return;
    const uid = sanitizeId(googleUser.uid, 'user');
    if (firestorePulledUidRef.current !== uid) return;
    if (activeCloudLoadRef.current?.uid === uid || isApplyingRemoteSyncRef.current) return;
    if (isFirestoreQuotaPaused()) {
      setCloudSyncStatus('quota-paused');
      return;
    }

    const timer = setTimeout(() => {
      const pendingTasks: Array<Promise<FirestoreWriteResult>> = [];
      let uploadedSermonIdsChanged = false;
      let uploadedEventIdsChanged = false;

      for (const s of sermons) {
        const cleanId = sanitizeId(s.id, 'sermon');
        const needsUpload =
          syncedSermonRefsRef.current.get(cleanId) !== s ||
          unsyncedLocalSermonIdsRef.current.has(cleanId) ||
          unsyncedLocalSermonIdsRef.current.has(s.id);
        if (needsUpload) {
          pendingTasks.push(
            pushSermonToFirestore(uid, s).then((res) => {
              if (res.ok) {
                syncedSermonRefsRef.current.set(cleanId, s);
                syncedSermonIdsRef.current.add(cleanId);
                uploadedSermonIdsChanged = true;
                clearLocalSermonPending(s.id);
              } else {
                syncedSermonRefsRef.current.delete(cleanId);
              }
              return res;
            })
          );
        }
      }

      for (const ev of events) {
        const cleanId = sanitizeId(ev.id, 'event');
        if (syncedEventRefsRef.current.get(cleanId) !== ev) {
          pendingTasks.push(
            pushEventToFirestore(uid, ev).then((res) => {
              if (res.ok) {
                syncedEventRefsRef.current.set(cleanId, ev);
                syncedEventIdsRef.current.add(cleanId);
                uploadedEventIdsChanged = true;
              } else {
                syncedEventRefsRef.current.delete(cleanId);
              }
              return res;
            })
          );
        }
      }

      for (const bg of backgroundAssets) {
        const cleanId = sanitizeId(bg.id, 'bg');
        if (syncedBgRefsRef.current.get(cleanId) !== bg) {
          pendingTasks.push(
            pushBackgroundToFirestore(uid, bg).then((res) => {
              if (res.ok) {
                syncedBgRefsRef.current.set(cleanId, bg);
              } else {
                syncedBgRefsRef.current.delete(cleanId);
              }
              return res;
            })
          );
        }
      }

      if (pendingTasks.length === 0) return;

      setCloudSyncStatus('syncing');
      void Promise.all(pendingTasks).then((results) => {
        if (uploadedSermonIdsChanged) {
          writeSyncedIdsForUid('sermons', uid, syncedSermonIdsRef.current);
        }
        if (uploadedEventIdsChanged) {
          writeSyncedIdsForUid('events', uid, syncedEventIdsRef.current);
        }
        const hitQuota = results.some((r) => r?.quotaPaused) || isFirestoreQuotaPaused();
        const allOk = results.every((r) => r?.ok);
        setCloudSyncStatus(hitQuota ? 'quota-paused' : allOk ? 'synced' : 'idle');
        if (!hitQuota && allOk) {
          setLastCloudSyncAt(new Date().toISOString());
        }
      });
    }, 500);

    return () => clearTimeout(timer);
  }, [
    googleUser,
    hasHydratedLocalDb,
    cloudPullSeq,
    sermons,
    events,
    backgroundAssets,
    clearLocalSermonPending,
  ]);

  // Lightweight Preferences Firestore sync (isolated from multi-MB sermons)
  useEffect(() => {
    if (!googleUser || !hasHydratedLocalDb) return;
    if (firestorePulledUidRef.current !== sanitizeId(googleUser.uid, 'user')) return;
    if (isFirestoreQuotaPaused()) return;
    const uid = sanitizeId(googleUser.uid, 'user');

    const timer = setTimeout(() => {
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
      if (syncedPrefsSigRef.current !== prefsSig) {
        void pushPreferencesToFirestore(uid, prefsPayload).then((res) => {
          if (res.ok) {
            syncedPrefsSigRef.current = prefsSig;
            setCloudSyncStatus('synced');
            setLastCloudSyncAt(new Date().toISOString());
          } else if (res?.quotaPaused || isFirestoreQuotaPaused()) {
            setCloudSyncStatus('quota-paused');
          } else {
            setCloudSyncStatus('idle');
          }
        });
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [
    googleUser,
    hasHydratedLocalDb,
    bibleVersion,
    slideTheme,
    activeSermonId,
    savedHighlights,
    folders,
    preachingThemes,
    quickNotes,
    uiTheme,
  ]);

  // Sync total seconds when active sermon changes (if timer not running)
  useEffect(() => {
    if (!isRunning && elapsedSeconds === 0 && activeSermon) {
      setTotalSeconds((activeSermon.targetTotalMinutes || 35) * 60);
    }
  }, [activeSermonId, isRunning, elapsedSeconds, activeSermon]);

  // Keep Telão MP3 state synchronized with active sermon audioTrack
  useEffect(() => {
    const track = activeSermon?.audioTrack;
    if (!track) {
      trackDefaultsSigRef.current = '';
      setProjectionAudioState(null);
      return;
    }

    const nextDefaultsSig = `${activeSermon.id}|${track.url}|${track.fileName}|${track.defaultVolume}|${track.loop}`;
    setProjectionAudioState((prev) => {
      if (!prev || prev.url !== track.url || trackDefaultsSigRef.current.split('|')[0] !== activeSermon.id) {
        trackDefaultsSigRef.current = nextDefaultsSig;
        return buildAudioStateFromTrack(track);
      }
      if (trackDefaultsSigRef.current !== nextDefaultsSig) {
        trackDefaultsSigRef.current = nextDefaultsSig;
        return {
          ...prev,
          fileName: track.fileName,
          volume: clampAudioVolume(track.defaultVolume),
          loop: Boolean(track.loop),
        };
      }
      return prev;
    });
  }, [
    activeSermon?.id,
    activeSermon?.audioTrack?.url,
    activeSermon?.audioTrack?.fileName,
    activeSermon?.audioTrack?.defaultVolume,
    activeSermon?.audioTrack?.loop,
  ]);

  // Timer ticker loop
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  // Actions
  const handleTogglePlay = () => {
    setIsRunning((prev) => !prev);
  };

  const handleResetTimer = () => {
    setIsRunning(false);
    setElapsedSeconds(0);
  };

  const handleAddMinutes = (mins: number) => {
    setTotalSeconds((prev) => prev + mins * 60);
  };

  const handleSetTotalMinutes = (mins: number) => {
    setTotalSeconds(mins * 60);
  };

  const handleRequestFixedTransmission = async (opts?: {
    enterPulpitOnSuccess?: boolean;
    targetSermon?: Sermon | null;
    forceTakeover?: boolean;
  }) => {
    const result = await startFixedTransmission(Boolean(opts?.forceTakeover));
    if (result.ok) {
      if (opts?.enterPulpitOnSuccess) {
        const target = opts.targetSermon || activeSermon;
        if (target) {
          setActiveSermonId(target.id);
          setTotalSeconds((target.targetTotalMinutes || 35) * 60);
          setCurrentTopicIndex(0);
        }
        setIsPulpitActive(true);
      }
      setLaunchModalState(null);
      return;
    }

    setLaunchModalState({
      mode: 'fixed-conflict',
      sermon: opts?.targetSermon ?? activeSermon ?? null,
      enterPulpitAfter: Boolean(opts?.enterPulpitOnSuccess),
      conflict: result.conflict,
    });
  };

  const handleConfirmCodeTransmission = (
    enterPulpitAfter: boolean,
    targetSermon?: Sermon | null
  ) => {
    startCodeTransmission();
    if (enterPulpitAfter) {
      const target = targetSermon || activeSermon;
      if (target) {
        setActiveSermonId(target.id);
        setTotalSeconds((target.targetTotalMinutes || 35) * 60);
        setCurrentTopicIndex(0);
      }
      setIsPulpitActive(true);
    }
    setLaunchModalState(null);
  };

  const handleEnterPulpitWithSermon = (sermon: Sermon) => {
    setActiveSermonId(sermon.id);
    setTotalSeconds((sermon.targetTotalMinutes || 35) * 60);
    setCurrentTopicIndex(0);

    if (shouldOpenModalBeforePresenting(transmissionTarget)) {
      setLaunchModalState({
        mode: 'choose',
        sermon,
        enterPulpitAfter: true,
        conflict: null,
      });
      return;
    }

    setIsPulpitActive(true);
  };

  const handleChangeUiTheme = (nextTheme: AppUiTheme) => {
    setUiTheme(nextTheme);
  };

  const commitFreshSermonRecord = useCallback(
    (
      incoming: Sermon,
      options?: {
        replaceId?: string;
        overrideTitle?: string;
        afterCommit?: (savedSermon: Sermon) => void;
      }
    ): Sermon => {
      const currentList = sermonsRef.current;
      const fresh = buildFreshSermonCopy(incoming, currentList, {
        overrideTitle: options?.overrideTitle,
      });

      let replaceCleanId: string | null = null;
      if (options?.replaceId) {
        replaceCleanId = sanitizeId(options.replaceId, 'sermon');
        pendingDeleteSermonIdsRef.current.add(replaceCleanId);
        pendingDeleteSermonIdsRef.current.add(options.replaceId);
        clearLocalSermonPending(options.replaceId);
        syncedSermonIdsRef.current.delete(replaceCleanId);
        syncedSermonRefsRef.current.delete(replaceCleanId);
        if (googleUser) {
          const uid = sanitizeId(googleUser.uid, 'user');
          writeSyncedIdsForUid('sermons', uid, syncedSermonIdsRef.current);
          writePendingDeleteSermonIdsForUid(uid, pendingDeleteSermonIdsRef.current);
          const targetOldId = options.replaceId;
          const targetCleanId = replaceCleanId;
          void deleteSermonFromFirestore(uid, targetOldId).then((res) => {
            if (res.ok) {
              pendingDeleteSermonIdsRef.current.delete(targetCleanId);
              pendingDeleteSermonIdsRef.current.delete(targetOldId);
              writePendingDeleteSermonIdsForUid(uid, pendingDeleteSermonIdsRef.current);
            }
          });
        }
      }

      markLocalSermonPending(fresh.id);
      const nextSermonsList = commitLocalSermons((prev) => {
        const filtered = replaceCleanId
          ? prev.filter(
              (s) =>
                s.id !== options?.replaceId &&
                sanitizeId(s.id, 'sermon') !== replaceCleanId
            )
          : prev;
        return [fresh, ...filtered];
      });

      const nowMs = Date.now();
      if (typeof window !== 'undefined') {
        const saveRes = safeLocalStorageSetItem(
          window.localStorage,
          'ide_app_sermons',
          JSON.stringify(nextSermonsList)
        );
        if (saveRes.ok) {
          safeLocalStorageSetItem(window.localStorage, LOCAL_UPDATED_AT_KEY, String(nowMs));
          safeLocalStorageSetItem(window.localStorage, 'ide_app_active_sermon_id', fresh.id);
          lastPersistedSermonsRef.current = nextSermonsList;
        }
      }
      if (hasHydratedLocalDbRef.current) {
        void saveSnapshotToIndexedDb({
          ...buildCurrentLocalSnapshot(),
          updatedAt: nowMs,
          sermons: nextSermonsList,
          activeSermonId: fresh.id,
        });
      }

      flushCreatedSermonImmediately(googleUser?.uid, fresh);
      setActiveSermonId(fresh.id);
      setCurrentTopicIndex(0);
      if (fresh.folder && !folders.includes(fresh.folder)) {
        setFolders((prev) => (prev.includes(fresh.folder!) ? prev : [...prev, fresh.folder!]));
      }
      options?.afterCommit?.(fresh);
      return fresh;
    },
    [
      googleUser,
      folders,
      buildCurrentLocalSnapshot,
      clearLocalSermonPending,
      commitLocalSermons,
      flushCreatedSermonImmediately,
      markLocalSermonPending,
    ]
  );

  const enqueueSermonWithDuplicateCheck = useCallback(
    (incoming: Sermon, afterCommit?: (savedSermon: Sermon) => void): string => {
      const match = findDuplicateSermon(sermonsRef.current, incoming);
      if (match) {
        setPendingDuplicateSermon({
          sermon: incoming,
          match,
          afterCommit,
        });
        return '';
      }
      const saved = commitFreshSermonRecord(incoming, { afterCommit });
      return saved.id;
    },
    [commitFreshSermonRecord]
  );

  const handleResolveDuplicateReplace = useCallback(() => {
    if (!pendingDuplicateSermon) return;
    const { sermon, match, afterCommit } = pendingDuplicateSermon;
    setPendingDuplicateSermon(null);
    commitFreshSermonRecord(sermon, {
      replaceId: match.existing.id,
      afterCommit,
    });
  }, [pendingDuplicateSermon, commitFreshSermonRecord]);

  const handleResolveDuplicateKeepBoth = useCallback(() => {
    if (!pendingDuplicateSermon) return;
    const { sermon, match, afterCommit } = pendingDuplicateSermon;
    setPendingDuplicateSermon(null);
    commitFreshSermonRecord(sermon, {
      overrideTitle: match.nextVersionTitle,
      afterCommit,
    });
  }, [pendingDuplicateSermon, commitFreshSermonRecord]);

  const handleCreateSermon = (folderName?: string, subFolderName?: string): string => {
    const targetFolder = (folderName || selectedFolder || folders[0] || 'Pregação').trim();
    const targetSubFolder =
      targetFolder === 'Pregação'
        ? (subFolderName || selectedPreachingTheme || preachingThemes[0] || 'Culto').trim()
        : undefined;
    const nowIso = new Date().toISOString();
    const newS: Sermon = {
      id: `sermon-${Date.now()}`,
      title: 'Nova Mensagem Inspiradora',
      theme: 'Tema central a ser desenvolvido na presença de Deus',
      mainPassage: 'Salmos 23:1',
      targetTotalMinutes: 30,
      createdAt: nowIso.split('T')[0],
      updatedAt: nowIso,
      speakerNotes: '',
      tags: ['Palavra', 'Púlpito'],
      folder: targetFolder,
      ...(targetSubFolder ? { subFolder: targetSubFolder } : {}),
      isFavorite: false,
      topics: [
        {
          id: `top-${Date.now()}-1`,
          order: 1,
          title: '1. INTRODUÇÃO: DESPERTANDO A ATENÇÃO',
          scriptureReference: 'Salmos 23:1',
          scriptureText: 'O Senhor é o meu pastor; de nada terei falta.',
          targetMinutes: 5,
          notes: [
            'Ao iniciarmos esta mensagem, conduza a congregação a descansar na verdade central: ==O Senhor é o nosso pastor presente em cada estação==.',
            '__Quando o cuidado de Deus governa o coração, a falta dá lugar à confiança.__',
          ],
          slideHeadline: 'O Senhor é o Meu Pastor',
          slideSubtitle: 'Descanso e provisão na direção do Bom Pastor',
          slideKeyPoints: [
            'Relacionamento pessoal com o Pastor',
            'Suficiência em Deus acima das circunstâncias',
          ],
          slideVerse: 'Salmos 23:1',
          slideLayout: 'hero',
          slideTheme: 'noir',
          completed: false,
        },
        {
          id: `top-${Date.now()}-2`,
          order: 2,
          title: '2. A SUFICIÊNCIA DO CUIDADO DIVINO',
          scriptureReference: 'Salmos 23:2-3',
          scriptureText: 'Em verdes pastagens me faz repousar e me conduz a águas tranquilas.',
          targetMinutes: 12,
          notes: [
            'Explicar como Deus guia nossos passos com mansidão mesmo em dias turbulentos. ==Ele refrigera a nossa alma==.',
            '__O pastoreio divino se revela nas decisões práticas da semana.__',
          ],
          slideHeadline: 'Águas Tranquilas e Restauração',
          slideSubtitle: 'Direção segura para a mente e o coração',
          slideKeyPoints: [
            'Repouso verdadeiro na presença do Pai',
            'Renovação interior pela Palavra',
          ],
          slideVerse: 'Salmos 23:2-3',
          slideLayout: 'points',
          slideTheme: 'gold',
          completed: false,
        },
        {
          id: `top-${Date.now()}-3`,
          order: 3,
          title: '3. CONCLUSÃO E ORAÇÃO: SEGURANÇA ETERNA',
          scriptureReference: 'Salmos 23:6',
          scriptureText: 'A bondade e a fidelidade me acompanharão todos os dias da minha vida.',
          targetMinutes: 8,
          notes: [
            'Encerre ministrando paz sobre as famílias e declarando ==a bondade e a fidelidade do Senhor todos os dias==.',
            '__Orar entregando cada preocupação nas mãos do Bom Pastor.__',
          ],
          slideHeadline: 'Bondade e Misericórdia Para Sempre',
          slideSubtitle: 'Oração de consagração e paz',
          slideKeyPoints: [
            'Certeza da companhia de Deus todos os dias',
            'Oração final pelas famílias presentes',
          ],
          slideVerse: 'Salmos 23:6',
          slideLayout: 'appeal',
          slideTheme: 'gold',
          completed: false,
        },
      ],
    };
    return enqueueSermonWithDuplicateCheck(newS, (saved) => {
      setTotalSeconds((saved.targetTotalMinutes || 30) * 60);
      setMessagesView('editor');
      setActiveTab('sermons');
    });
  };

  const handleUpdateSermon = (updated: Sermon) => {
    const withUpdatedDate: Sermon = {
      ...updated,
      updatedAt: new Date().toISOString(),
    };
    markLocalSermonPending(withUpdatedDate.id);
    commitLocalSermons((prev) => prev.map((s) => (s.id === withUpdatedDate.id ? withUpdatedDate : s)));
  };

  const handleDeleteSermon = (id: string) => {
    const remaining = sermons.filter((s) => s.id !== id);
    const cleanId = sanitizeId(id, 'sermon');
    pendingDeleteSermonIdsRef.current.add(cleanId);
    pendingDeleteSermonIdsRef.current.add(id);
    clearLocalSermonPending(id);
    syncedSermonIdsRef.current.delete(cleanId);
    syncedSermonRefsRef.current.delete(cleanId);
    if (googleUser) {
      const uid = sanitizeId(googleUser.uid, 'user');
      writeSyncedIdsForUid('sermons', uid, syncedSermonIdsRef.current);
      writePendingDeleteSermonIdsForUid(uid, pendingDeleteSermonIdsRef.current);
      void deleteSermonFromFirestore(uid, id).then((res) => {
        if (res.ok) {
          pendingDeleteSermonIdsRef.current.delete(cleanId);
          pendingDeleteSermonIdsRef.current.delete(id);
          writePendingDeleteSermonIdsForUid(uid, pendingDeleteSermonIdsRef.current);
        }
      });
    }
    const nextActiveId = activeSermonId === id ? remaining[0]?.id || '' : activeSermonId;
    commitLocalSermons(() => remaining);
    if (activeSermonId === id) {
      setActiveSermonId(nextActiveId);
    }
    const nowMs = Date.now();
    if (typeof window !== 'undefined') {
      const saveRes = safeLocalStorageSetItem(
        window.localStorage,
        'ide_app_sermons',
        JSON.stringify(remaining)
      );
      if (saveRes.ok) {
        safeLocalStorageSetItem(window.localStorage, LOCAL_UPDATED_AT_KEY, String(nowMs));
        safeLocalStorageSetItem(window.localStorage, 'ide_app_active_sermon_id', nextActiveId);
      }
    }
    if (hasHydratedLocalDbRef.current) {
      void saveSnapshotToIndexedDb({
        ...buildCurrentLocalSnapshot(),
        updatedAt: nowMs,
        sermons: remaining,
        activeSermonId: nextActiveId,
      });
    }
  };

  const handleCreateFolder = (folderName: string) => {
    const clean = folderName.trim().slice(0, 60);
    if (!clean || folders.includes(clean)) return;
    const nextFolders = [...folders, clean];
    setFolders(nextFolders);
  };

  const handleDeleteFolder = (folderName: string) => {
    if (folders.length <= 1) return;
    const nextFolders = folders.filter((f) => f !== folderName);
    const fallbackFolder = nextFolders[0] || 'Pregação';
    setFolders(nextFolders);
    setSelectedFolder(fallbackFolder);
    const nowIso = new Date().toISOString();
    commitLocalSermons((prev) =>
      prev.map((s) => {
        if ((s.folder || 'Pregação') === folderName) {
          markLocalSermonPending(s.id);
          return { ...s, folder: fallbackFolder, updatedAt: nowIso };
        }
        return s;
      })
    );
  };

  const handleToggleFavoriteSermon = (id: string) => {
    const nowIso = new Date().toISOString();
    markLocalSermonPending(id);
    commitLocalSermons((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        return { ...s, isFavorite: !s.isFavorite, updatedAt: nowIso };
      })
    );
  };

  const handleMoveSermonToFolder = (id: string, folderName: string) => {
    const targetFolder = folderName.trim() || 'Pregação';
    const nowIso = new Date().toISOString();
    markLocalSermonPending(id);
    commitLocalSermons((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        return {
          ...s,
          folder: targetFolder,
          subFolder:
            targetFolder === 'Pregação'
              ? s.subFolder || preachingThemes[0] || 'Culto'
              : s.subFolder,
          updatedAt: nowIso,
        };
      })
    );
  };

  const handleCreatePreachingTheme = (themeName: string) => {
    const clean = themeName.trim().slice(0, 60);
    if (!clean || preachingThemes.includes(clean)) return;
    const nextThemes = [...preachingThemes, clean];
    setPreachingThemes(nextThemes);
  };

  const handleDeletePreachingTheme = (themeName: string) => {
    if (preachingThemes.length <= 1) return;
    const nextThemes = preachingThemes.filter((t) => t !== themeName);
    const fallbackTheme = nextThemes[0] || 'Culto';
    setPreachingThemes(nextThemes);
    if (selectedPreachingTheme === themeName) {
      setSelectedPreachingTheme(null);
    }
    const nowIso = new Date().toISOString();
    commitLocalSermons((prev) =>
      prev.map((s) => {
        if ((s.folder || 'Pregação') === 'Pregação' && s.subFolder === themeName) {
          markLocalSermonPending(s.id);
          return { ...s, subFolder: fallbackTheme, updatedAt: nowIso };
        }
        return s;
      })
    );
  };

  const handleMoveSermonToSubFolder = (id: string, subFolderName: string) => {
    const targetSub = subFolderName.trim() || 'Culto';
    const nowIso = new Date().toISOString();
    markLocalSermonPending(id);
    commitLocalSermons((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        return { ...s, folder: 'Pregação', subFolder: targetSub, updatedAt: nowIso };
      })
    );
  };

  const handleSaveNotes = (nextNotes: QuickNote[]) => {
    setQuickNotes(nextNotes);
  };

  const handleApplyFlourishOutline = (newSermon: Sermon) => {
    const targetFolder = newSermon.folder || selectedFolder || folders[0] || 'Pregação';
    const targetSubFolder =
      targetFolder === 'Pregação'
        ? newSermon.subFolder || selectedPreachingTheme || preachingThemes[0] || 'Culto'
        : newSermon.subFolder;
    const enriched: Sermon = {
      ...newSermon,
      updatedAt: new Date().toISOString(),
      folder: targetFolder,
      ...(targetSubFolder ? { subFolder: targetSubFolder } : {}),
    };
    enqueueSermonWithDuplicateCheck(enriched, (saved) => {
      setTotalSeconds((saved.targetTotalMinutes || 35) * 60);
      setMessagesView('editor');
      setActiveTab('sermons');
    });
  };

  const openAiWizard = (source: WizardStartMode = 'active-sermon', initialStep: 1 | 2 = 1) => {
    setAiWizardSource(source);
    setAiWizardInitialStep(initialStep);
    setIsAiWizardOpen(true);
  };

  const handleImportAndOpenAiWizard = (importedSermon: Sermon) => {
    const targetFolder = importedSermon.folder || selectedFolder || folders[0] || 'Pregação';
    const targetSubFolder =
      targetFolder === 'Pregação'
        ? importedSermon.subFolder || selectedPreachingTheme || preachingThemes[0] || 'Culto'
        : importedSermon.subFolder;
    const enriched: Sermon = {
      ...importedSermon,
      updatedAt: new Date().toISOString(),
      folder: targetFolder,
      ...(targetSubFolder ? { subFolder: targetSubFolder } : {}),
    };
    enqueueSermonWithDuplicateCheck(enriched, (saved) => {
      setTotalSeconds((saved.targetTotalMinutes || 35) * 60);
      setMessagesView('editor');
      setActiveTab('sermons');
      setAiWizardSource('active-sermon');
      setAiWizardInitialStep(2);
      setIsAiWizardOpen(true);
    });
  };

  const handleApplyWizardToActiveSermon = (
    updatedSermon: Sermon,
    openProjectionAfter = false
  ) => {
    const withUpdatedDate: Sermon = {
      ...updatedSermon,
      updatedAt: new Date().toISOString(),
    };
    markLocalSermonPending(withUpdatedDate.id);
    const nextSermonsList = commitLocalSermons((prev) =>
      prev.map((s) => (s.id === withUpdatedDate.id ? withUpdatedDate : s))
    );
    const nowMs = Date.now();
    if (typeof window !== 'undefined') {
      const saveRes = safeLocalStorageSetItem(
        window.localStorage,
        'ide_app_sermons',
        JSON.stringify(nextSermonsList)
      );
      if (saveRes.ok) {
        safeLocalStorageSetItem(window.localStorage, LOCAL_UPDATED_AT_KEY, String(nowMs));
      }
    }
    if (hasHydratedLocalDbRef.current) {
      void saveSnapshotToIndexedDb({
        ...buildCurrentLocalSnapshot(),
        updatedAt: nowMs,
        sermons: nextSermonsList,
      });
    }
    flushCreatedSermonImmediately(googleUser?.uid, withUpdatedDate);
    setCurrentTopicIndex(0);
    if (openProjectionAfter) {
      setIsProjectionOpen(true);
    }
  };

  const handleCreateNewSermonFromWizard = (
    newSermon: Sermon,
    openProjectionAfter = false
  ) => {
    const targetFolder = newSermon.folder || selectedFolder || folders[0] || 'Pregação';
    const targetSubFolder =
      targetFolder === 'Pregação'
        ? newSermon.subFolder || selectedPreachingTheme || preachingThemes[0] || 'Culto'
        : newSermon.subFolder;
    const enriched: Sermon = {
      ...newSermon,
      updatedAt: new Date().toISOString(),
      folder: targetFolder,
      ...(targetSubFolder ? { subFolder: targetSubFolder } : {}),
    };
    enqueueSermonWithDuplicateCheck(enriched, (saved) => {
      setTotalSeconds((saved.targetTotalMinutes || 35) * 60);
      setCurrentTopicIndex(0);
      setMessagesView('editor');
      setActiveTab('sermons');
      if (openProjectionAfter) {
        setIsProjectionOpen(true);
      }
    });
  };

  const handleSelectSermon = (id: string) => {
    setActiveSermonId(id);
  };

  const handleChangeBibleVersion = (nextVersion: BibleVersion) => {
    setBibleVersion(nextVersion);
  };

  const handleChangeSlideTheme = (nextTheme: SlideTheme) => {
    setSlideTheme(nextTheme);
  };

  const handleOpenBibleForTopic = (topic: SermonTopic) => {
    if (topic.scriptureReference) {
      const parsed = parseScriptureReference(topic.scriptureReference);
      if (parsed) {
        setBibleDrawerTarget({
          book: parsed.book.name,
          chapter: parsed.chapter,
          verse: parsed.verseStart,
        });
      }
    }
    setIsBibleDrawerOpen(true);
  };

  const handleToggleBibleHighlight = (verse: BibleVerse) => {
    const key = `${verse.book}_${verse.chapter}_${verse.verse}`;
    const exists = savedHighlights.some((h) => h.key === key);
    const nextHighlights = exists
      ? savedHighlights.filter((h) => h.key !== key)
      : [
          {
            key,
            book: verse.book,
            chapter: verse.chapter,
            verse: verse.verse,
            text: verse.text,
            version: verse.version,
          },
          ...savedHighlights,
        ];
    setSavedHighlights(nextHighlights);
  };

  const handleToggleDrawerHighlight = async (book: string, chapter: number, verseNum: number) => {
    const key = `${book}_${chapter}_${verseNum}`;
    const alreadyExists = savedHighlights.some((h) => h.key === key);
    if (alreadyExists) {
      const nextHighlights = savedHighlights.filter((h) => h.key !== key);
      setSavedHighlights(nextHighlights);
      return;
    }

    let text = '';
    try {
      const chapterRes = await fetchBibleChapter(bibleVersion, book, chapter);
      text = chapterRes.verses.find((v) => v.verse === verseNum)?.text || '';
    } catch {}

    setSavedHighlights((prev) => {
      if (prev.some((h) => h.key === key)) return prev;
      return [
        {
          key,
          book,
          chapter,
          verse: verseNum,
          text,
          version: bibleVersion,
        },
        ...prev,
      ];
    });
  };

  const handleUpdateTopicScripture = (topicId: string, scriptureRef: string, scriptureText: string) => {
    if (!activeSermon) return;
    const updatedTopics = activeSermon.topics.map((t) =>
      t.id === topicId ? { ...t, scriptureReference: scriptureRef, scriptureText } : t
    );
    handleUpdateSermon({ ...activeSermon, topics: updatedTopics });
  };

  const handleProjectBibleVerse = (verse: BibleVerse) => {
    setIsBlackout(false);
    setCustomVerseSlide({
      reference: verse.reference || `${verse.book} ${verse.chapter}:${verse.verse}`,
      text: verse.text,
      version: verse.version,
      fontScale: verseFontScale,
    });
  };

  const activeSlideFontScale = customVerseSlide
    ? clampSlideFontScale(customVerseSlide.fontScale ?? verseFontScale)
    : clampSlideFontScale(
        activeSermon?.topics[currentTopicIndex]?.slide?.fontScale ??
          activeSermon?.topics[currentTopicIndex]?.fontScale ??
          1.0
      );

  const handleAdjustActiveFontScale = (delta: number) => {
    if (customVerseSlide) {
      const next = clampSlideFontScale((customVerseSlide.fontScale ?? verseFontScale) + delta);
      setVerseFontScale(next);
      setCustomVerseSlide((prev) => (prev ? { ...prev, fontScale: next } : null));
      return;
    }
    if (!activeSermon) return;
    const targetTopic = activeSermon.topics[currentTopicIndex];
    if (!targetTopic) return;
    const baseScale = targetTopic.slide?.fontScale ?? targetTopic.fontScale ?? 1.0;
    const next = clampSlideFontScale(baseScale + delta);
    const updatedTopics = activeSermon.topics.map((t, idx) =>
      idx === currentTopicIndex
        ? {
            ...t,
            fontScale: next,
            ...(t.slide ? { slide: { ...t.slide, fontScale: next } } : {}),
          }
        : t
    );
    handleUpdateSermon({ ...activeSermon, topics: updatedTopics });
  };

  const handleAddBackgroundAssets = (added: SlideBackgroundAsset[]) => {
    if (added.length === 0) return;
    setBackgroundAssets((prev) => [...added, ...prev].slice(0, MAX_STORED_BACKGROUNDS));
  };

  const handleRenameBackgroundAsset = (id: string, name: string) => {
    const cleaned = name.trim().slice(0, 80);
    if (!cleaned) return;
    const nowIso = new Date().toISOString();
    setBackgroundAssets((prev) =>
      prev.map((bg) => (bg.id === id ? { ...bg, name: cleaned, updatedAt: nowIso } : bg))
    );
  };

  const handleDeleteBackgroundAsset = (id: string) => {
    const cleanId = sanitizeId(id, 'bg');
    const targetBg = backgroundAssets.find((bg) => bg.id === id);
    syncedBgRefsRef.current.delete(cleanId);
    setBackgroundAssets((prev) => prev.filter((bg) => bg.id !== id));
    if (googleUser) {
      void deleteBackgroundFromFirestore(googleUser.uid, id);
      if (targetBg && isFirebaseStorageUrl(targetBg.dataUrl)) {
        void deleteFileFromFirebaseStorage(targetBg.dataUrl, googleUser.uid).catch(() => {});
      }
    }
  };

  const handleCopyPairingValue = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSelectTopicAndClearVerse = (idx: number) => {
    setCustomVerseSlide(null);
    setCurrentTopicIndex(idx);
  };

  const ensurePlayableAudioUrl = useCallback(
    async (
      track: NonNullable<Sermon['audioTrack']>,
      sermonId: string
    ): Promise<string> => {
      if (!track.url) return '';
      try {
        const probe = await fetch(track.url, { method: 'HEAD' });
        if (probe.ok) return track.url;
      } catch {}

      let blob: Blob | null = null;
      const localCached = await loadAudioBlobLocally(track.url);
      if (localCached?.blob) {
        blob = localCached.blob;
      } else if (track.driveFileId && driveAccessToken) {
        try {
          blob = await downloadDriveAudioBlob(driveAccessToken, track.driveFileId);
          await saveAudioBlobLocally({
            key: track.url,
            blob,
            fileName: track.fileName,
            mimeType: 'audio/mpeg',
            driveFileId: track.driveFileId,
            updatedAt: Date.now(),
          });
        } catch {}
      }

      if (!blob) return track.url;

      if (googleUser && !isFirebaseStorageUrl(track.url)) {
        try {
          const uploaded = await uploadFileToFirebaseStorage({
            uid: googleUser.uid,
            file: blob,
            fileName: track.fileName || 'audio-mensagem.mp3',
            contentType: 'audio/mpeg',
            category: 'audio',
            prefixId: sermonId,
          });
          await saveAudioBlobLocally({
            key: uploaded.url,
            blob,
            fileName: track.fileName,
            mimeType: 'audio/mpeg',
            driveFileId: track.driveFileId,
            updatedAt: Date.now(),
          });
          commitLocalSermons((prev) =>
            prev.map((s) =>
              s.id === sermonId && s.audioTrack
                ? { ...s, audioTrack: { ...s.audioTrack, url: uploaded.url } }
                : s
            )
          );
          return uploaded.url;
        } catch {}
      }

      try {
        const formData = new FormData();
        formData.append(
          'file',
          new File([blob], track.fileName || 'audio-mensagem.mp3', { type: 'audio/mpeg' })
        );
        const upRes = await fetch('/api/audio/upload', { method: 'POST', body: formData });
        const upData = (await upRes.json().catch(() => null)) as {
          ok?: boolean;
          url?: string;
        } | null;
        if (upRes.ok && upData?.ok && upData.url) {
          const freshUrl = upData.url;
          await saveAudioBlobLocally({
            key: freshUrl,
            blob,
            fileName: track.fileName,
            mimeType: 'audio/mpeg',
            driveFileId: track.driveFileId,
            updatedAt: Date.now(),
          });
          commitLocalSermons((prev) =>
            prev.map((s) =>
              s.id === sermonId && s.audioTrack
                ? { ...s, audioTrack: { ...s.audioTrack, url: freshUrl } }
                : s
            )
          );
          return freshUrl;
        }
      } catch {}

      return URL.createObjectURL(blob);
    },
    [commitLocalSermons, driveAccessToken, googleUser]
  );

  // Telão MP3 Audio Controls — never alter currentTopicIndex, isBlackout, or customVerseSlide
  const handleToggleAudioPlay = () => {
    const activeTrack = activeSermon?.audioTrack;
    const willPlay = !(projectionAudioState?.isPlaying ?? false);

    if (willPlay && activeTrack && activeSermon) {
      void ensurePlayableAudioUrl(activeTrack, activeSermon.id).then((resolvedUrl) => {
        if (resolvedUrl && resolvedUrl !== activeTrack.url && !resolvedUrl.startsWith('blob:')) {
          setProjectionAudioState((prev) =>
            prev
              ? {
                  ...prev,
                  url: resolvedUrl,
                  commandSeq: (prev.commandSeq ?? 0) + 1,
                }
              : prev
          );
        }
      });
    }

    setProjectionAudioState((prev) => {
      const base = prev || buildAudioStateFromTrack(activeSermon?.audioTrack);
      if (!base) return null;
      return {
        ...base,
        isPlaying: !base.isPlaying,
        commandSeq: (base.commandSeq ?? 0) + 1,
      };
    });
  };

  const handleQuickUploadPresentationAudio = (file: File) => {
    if (!activeSermon) return;
    if (!isValidMp3FileMeta(file.name, file.type) || file.size > MAX_MP3_UPLOAD_BYTES) {
      return;
    }
    const targetSermonId = activeSermon.id;
    const tempObjectUrl = URL.createObjectURL(file);
    const initialTrack = {
      url: tempObjectUrl,
      fileName: file.name,
      defaultVolume: 0.7,
      loop: true,
    };
    const nowIso = new Date().toISOString();
    markLocalSermonPending(targetSermonId);
    commitLocalSermons((prev) =>
      prev.map((s) =>
        s.id === targetSermonId ? { ...s, audioTrack: initialTrack, updatedAt: nowIso } : s
      )
    );
    setProjectionAudioState({
      url: tempObjectUrl,
      fileName: file.name,
      volume: 0.7,
      loop: true,
      isPlaying: true,
      commandSeq: 1,
    });

    void (async () => {
      try {
        await saveAudioBlobLocally({
          key: tempObjectUrl,
          blob: file,
          fileName: file.name,
          mimeType: file.type || 'audio/mpeg',
          updatedAt: Date.now(),
        });

        let persistedUrl = '';
        if (googleUser) {
          const stored = await uploadFileToFirebaseStorage({
            uid: googleUser.uid,
            file,
            fileName: file.name,
            contentType: file.type || 'audio/mpeg',
            category: 'audio',
            prefixId: targetSermonId,
          });
          persistedUrl = stored.url;
        } else {
          const formData = new FormData();
          formData.append('file', file);
          const res = await fetch('/api/audio/upload', { method: 'POST', body: formData });
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            url?: string;
          } | null;
          if (res.ok && data?.ok && data.url) {
            persistedUrl = data.url;
          }
        }

        if (persistedUrl) {
          await saveAudioBlobLocally({
            key: persistedUrl,
            blob: file,
            fileName: file.name,
            mimeType: file.type || 'audio/mpeg',
            updatedAt: Date.now(),
          });
          const updatedAt = new Date().toISOString();
          markLocalSermonPending(targetSermonId);
          commitLocalSermons((prev) =>
            prev.map((s) =>
              s.id === targetSermonId && s.audioTrack
                ? {
                    ...s,
                    audioTrack: { ...s.audioTrack, url: persistedUrl },
                    updatedAt,
                  }
                : s
            )
          );
          setProjectionAudioState((prev) =>
            prev && prev.url === tempObjectUrl
              ? { ...prev, url: persistedUrl, commandSeq: (prev.commandSeq ?? 0) + 1 }
              : prev
          );
        }
      } catch (err) {
        console.warn('Quick MP3 cloud upload error:', err);
      }
    })();
  };

  const handleAdjustAudioVolume = (delta: number) => {
    setProjectionAudioState((prev) => {
      const base = prev || buildAudioStateFromTrack(activeSermon?.audioTrack);
      if (!base) return null;
      return {
        ...base,
        volume: adjustAudioVolume(base.volume, delta),
      };
    });
  };

  const handleSetAudioVolume = (volume: number) => {
    setProjectionAudioState((prev) => {
      const base = prev || buildAudioStateFromTrack(activeSermon?.audioTrack);
      if (!base) return null;
      return {
        ...base,
        volume: clampAudioVolume(volume),
      };
    });
  };

  const handleToggleAudioLoop = () => {
    setProjectionAudioState((prev) => {
      const base = prev || buildAudioStateFromTrack(activeSermon?.audioTrack);
      if (!base) return null;
      return {
        ...base,
        loop: !base.loop,
      };
    });
  };

  const handleExportBackup = () => {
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
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().split('T')[0];
      a.href = url;
      a.download = `YESHUA-Backup-${today}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupFeedback({
        type: 'success',
        message: `Backup exportado com ${sermons.length} mensagem(ns), ${events.length} evento(s) e ${backgroundAssets.length} fundo(s). Abra este arquivo no outro aparelho em Ajustes > Importar Backup.`,
      });
    } catch {
      setBackupFeedback({
        type: 'error',
        message: 'Não foi possível gerar o arquivo de backup.',
      });
    }
  };

  const triggerJsonFileDownload = (jsonText: string, fileName: string) => {
    const blob = new Blob([jsonText], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportSingleSermonBackup = (
    targetSermon: Sermon
  ): { ok: boolean; fileName?: string; message: string } => {
    try {
      const bundle = buildSingleSermonBackupBundle({
        sermon: targetSermon,
        backgroundAssets,
        preacherName,
        bibleVersion,
        slideTheme,
      });
      const fileName = buildSingleSermonBackupFilename(targetSermon.title);
      const jsonText = JSON.stringify(bundle, null, 2);
      triggerJsonFileDownload(jsonText, fileName);
      const msg = `Backup individual de "${targetSermon.title}" baixado (${fileName}). Envie para outro aparelho e abra em Mensagens > Importar Backup (.json) ou Ajustes > Importar Backup.`;
      setBackupFeedback({
        type: 'success',
        message: msg,
      });
      return { ok: true, fileName, message: msg };
    } catch {
      const errMsg = 'Não foi possível gerar o backup individual desta mensagem.';
      setBackupFeedback({
        type: 'error',
        message: errMsg,
      });
      return { ok: false, message: errMsg };
    }
  };

  const handleShareSingleSermonBackup = async (
    targetSermon: Sermon
  ): Promise<{ ok: boolean; fileName?: string; message: string }> => {
    try {
      const bundle = buildSingleSermonBackupBundle({
        sermon: targetSermon,
        backgroundAssets,
        preacherName,
        bibleVersion,
        slideTheme,
      });
      const fileName = buildSingleSermonBackupFilename(targetSermon.title);
      const jsonText = JSON.stringify(bundle, null, 2);
      const file = new File([jsonText], fileName, {
        type: 'application/json',
      });

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (!navigator.canShare || navigator.canShare({ files: [file] }))
      ) {
        try {
          await navigator.share({
            title: `Mensagem: ${targetSermon.title}`,
            text: `Backup individual da mensagem "${targetSermon.title}" (YESHUA)`,
            files: [file],
          });
          return {
            ok: true,
            fileName,
            message: `Backup individual "${fileName}" pronto para envio.`,
          };
        } catch (shareErr: unknown) {
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return {
              ok: false,
              message: 'Compartilhamento cancelado.',
            };
          }
        }
      }

      triggerJsonFileDownload(jsonText, fileName);
      return {
        ok: true,
        fileName,
        message: `Backup individual "${fileName}" baixado neste aparelho para você enviar.`,
      };
    } catch {
      return {
        ok: false,
        message: 'Não foi possível preparar o envio do backup desta mensagem.',
      };
    }
  };

  const handleImportBackupFile = async (
    file: File
  ): Promise<{
    ok: boolean;
    message: string;
    scope?: 'full' | 'single-sermon';
    importedSermonId?: string;
  }> => {
    try {
      const raw = await file.text();
      const parsed = parseSermonBackupBundle(raw);
      if (!parsed) {
        const errMsg = 'Arquivo inválido. Selecione um backup .json exportado pelo YESHUA.';
        setBackupFeedback({
          type: 'error',
          message: errMsg,
        });
        return { ok: false, message: errMsg };
      }

      const mergedResult = mergeImportedSermonBackup({
        existingSermons: sermons,
        incomingSermons: parsed.sermons,
        scope: parsed.scope,
      });

      for (const touchedId of mergedResult.touchedSermonIds) {
        markLocalSermonPending(touchedId);
      }

      const nextSermons = mergedResult.sermons;
      const nextFolders = Array.from(new Set([...folders, ...parsed.folders]));
      const nextThemes = Array.from(new Set([...preachingThemes, ...parsed.preachingThemes]));
      const existingNoteIds = new Set(quickNotes.map((n) => n.id));
      const nextNotes = [
        ...quickNotes,
        ...parsed.quickNotes.filter((n) => !existingNoteIds.has(n.id)),
      ];
      const existingEventIds = new Set(events.map((ev) => ev.id));
      const nextEvents = [
        ...events,
        ...parsed.events.filter((ev) => !existingEventIds.has(ev.id)),
      ];
      const existingBgIds = new Set(backgroundAssets.map((bg) => bg.id));
      const nextBackgrounds = [
        ...backgroundAssets,
        ...parsed.backgroundAssets.filter((bg) => !existingBgIds.has(bg.id)),
      ].slice(0, MAX_STORED_BACKGROUNDS);
      const existingHighlightKeys = new Set(savedHighlights.map((h) => h.key));
      const nextHighlights = [
        ...savedHighlights,
        ...parsed.savedHighlights.filter((h) => !existingHighlightKeys.has(h.key)),
      ];

      commitLocalSermons(() => nextSermons);
      setFolders(nextFolders);
      setPreachingThemes(nextThemes);
      setQuickNotes(nextNotes);
      setEvents(nextEvents);
      setBackgroundAssets(nextBackgrounds);
      setSavedHighlights(nextHighlights);
      if (!preacherName.trim() && parsed.preacherName) {
        setPreacherName(parsed.preacherName);
      }

      const singleSermon =
        parsed.scope === 'single-sermon' && parsed.sermons.length === 1
          ? parsed.sermons[0]
          : null;
      const successMsg = singleSermon
        ? `Mensagem "${singleSermon.title}" restaurada com sucesso (${
            mergedResult.addedCount > 0
              ? 'adicionada'
              : mergedResult.updatedCount > 0
              ? 'atualizada'
              : 'já atualizada neste aparelho'
          }). Total neste aparelho: ${nextSermons.length} mensagem(ns).`
        : `Importação concluída: ${mergedResult.addedCount} nova(s), ${mergedResult.updatedCount} atualizada(s). Total neste aparelho: ${nextSermons.length} mensagem(ns).`;

      setBackupFeedback({
        type: 'success',
        message: successMsg,
      });
      return {
        ok: true,
        message: successMsg,
        scope: parsed.scope,
        importedSermonId: singleSermon?.id,
      };
    } catch {
      const errMsg = 'Não foi possível ler o arquivo selecionado.';
      setBackupFeedback({
        type: 'error',
        message: errMsg,
      });
      return { ok: false, message: errMsg };
    }
  };

  const applyMergedDriveState = useCallback(
    (parsed: NonNullable<ReturnType<typeof parseSermonBackupBundle>>) => {
      const { merged, addedSermons, updatedSermons } = mergeDriveBundleWithLocalState(
        {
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
        },
        parsed,
        defaultSermonIds
      );
      const prevSermonMap = new Map(
        sermonsRef.current.map((s) => [sanitizeId(s.id, 'sermon'), s])
      );
      for (const nextSermon of merged.sermons) {
        const cleanId = sanitizeId(nextSermon.id, 'sermon');
        const prevSermon = prevSermonMap.get(cleanId);
        if (!prevSermon || compareRevisionDates(nextSermon.updatedAt, prevSermon.updatedAt) > 0) {
          markLocalSermonPending(nextSermon.id);
        }
      }
      commitLocalSermons(() => merged.sermons);
      setFolders(merged.folders);
      setPreachingThemes(merged.preachingThemes);
      setQuickNotes(merged.quickNotes);
      setEvents(merged.events);
      setBackgroundAssets(merged.backgroundAssets);
      setSavedHighlights(merged.savedHighlights);
      if (!preacherName.trim() && merged.preacherName) {
        setPreacherName(merged.preacherName);
      }
      return { addedSermons, updatedSermons, total: merged.sermons.length };
    },
    [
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
      defaultSermonIds,
      commitLocalSermons,
      markLocalSermonPending,
    ]
  );

  const handleSignInGoogle = async () => {
    setIsSigningInGoogle(true);
    setAuthNotice(null);
    setDriveError(null);
    setDriveFeedback(null);
    setCloudSyncFeedback(null);
    try {
      const { user, accessToken } = await signInWithGoogleDrive();
      setGoogleUser(user);
      setDriveAccessToken(accessToken);
      try {
        localStorage.setItem('ide_app_has_logged_in', 'true');
      } catch {}
      if (accessToken) {
        void refreshDriveInspection(accessToken);
      }
      await loadCloudStock(user, true);
    } catch (err: unknown) {
      setAuthNotice(
        err instanceof Error ? err.message : 'Não foi possível conectar ao Google.'
      );
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const handleSignInEmailPassword = async (params: { email: string; password: string }) => {
    setAuthNotice(null);
    setDriveError(null);
    setDriveFeedback(null);
    setCloudSyncFeedback(null);
    const { user } = await signInWithEmailPassword(params);
    setGoogleUser(user);
    setDriveAccessToken(null);
    try {
      localStorage.setItem('ide_app_has_logged_in', 'true');
    } catch {}
    await loadCloudStock(user, true);
  };

  const handleSignUpEmailPassword = async (params: {
    email: string;
    password: string;
    displayName?: string;
  }) => {
    setAuthNotice(null);
    setDriveError(null);
    setDriveFeedback(null);
    setCloudSyncFeedback(null);
    const { user } = await signUpWithEmailPassword(params);
    if (!preacherName.trim() && params.displayName) {
      setPreacherName(params.displayName);
    }
    setGoogleUser(user);
    setDriveAccessToken(null);
    try {
      localStorage.setItem('ide_app_has_logged_in', 'true');
    } catch {}
    await loadCloudStock(user, true);
  };

  const handleSendPasswordReset = async (email: string) => {
    setAuthNotice(null);
    await sendPasswordReset(email);
  };

  const handleSignOutGoogle = async () => {
    await logoutGoogleAccount();
    clearKnownCloudSyncCache();
    firestorePulledUidRef.current = null;
    syncedSermonRefsRef.current.clear();
    syncedEventRefsRef.current.clear();
    syncedBgRefsRef.current.clear();
    syncedPrefsSigRef.current = '';
    pendingLocalSermonIdsRef.current.clear();
    unsyncedLocalSermonIdsRef.current.clear();
    pendingDeleteSermonIdsRef.current.clear();
    pendingDeleteEventIdsRef.current.clear();
    syncedSermonIdsRef.current.clear();
    syncedEventIdsRef.current.clear();
    setGoogleUser(null);
    setDriveAccessToken(null);
    setDriveInspection(null);
    setDriveError(null);
    setDriveFeedback(null);
    setCloudSyncFeedback(null);
    setCloudSyncStatus('idle');
    setLastCloudSyncAt(null);
  };

  const handleSyncAndAlignNow = async () => {
    if (!googleUser) return;
    const uid = sanitizeId(googleUser.uid, 'user');
    setIsSyncingCloudManual(true);
    setCloudSyncFeedback(null);
    setCloudSyncStatus(isFirestoreQuotaPaused() ? 'quota-paused' : 'syncing');

    try {
      await ensureUserAccountDocs(googleUser);
      const cloud = await fetchUserCloudStateFromFirestore(uid);
      if (!cloud) {
        setCloudSyncStatus(isFirestoreQuotaPaused() ? 'quota-paused' : 'idle');
        setCloudSyncFeedback({
          type: 'error',
          message:
            'Não foi possível acessar o armazenamento na nuvem agora. Suas mensagens continuam salvas com segurança neste aparelho.',
        });
        return;
      }

      const persistedDeletes = readPendingDeleteSermonIdsForUid(uid);
      for (const dId of persistedDeletes) {
        pendingDeleteSermonIdsRef.current.add(dId);
      }

      const lastOwnerUid = readLastCloudOwnerUid();
      const canMigrateLocal = shouldMigrateLocalSermonsForAccount(lastOwnerUid, uid);
      const previouslySynced = canMigrateLocal
        ? syncedSermonIdsRef.current.size > 0
          ? syncedSermonIdsRef.current
          : readSyncedIdsForUid('sermons', uid)
        : new Set<string>();

      isApplyingRemoteSyncRef.current = true;
      const reconciled = reconcileAccountSermons({
        cloudSermons: cloud.sermons,
        localSermons: sermonsRef.current,
        defaultSermons: [],
        defaultSermonIds,
        previouslySyncedIds: previouslySynced,
        lastCloudOwnerUid: lastOwnerUid,
        currentUid: uid,
        fromCache: cloud.sermonsFromCache,
        protectedIds: getActiveProtectedSermonIds(),
        pendingDeleteIds: pendingDeleteSermonIdsRef.current,
      });

      const uploadIds = new Set(
        reconciled.sermonsToUpload.map((s) => sanitizeId(s.id, 'sermon'))
      );
      for (const item of reconciled.sermons) {
        const cleanId = sanitizeId(item.id, 'sermon');
        if (!uploadIds.has(cleanId)) {
          syncedSermonRefsRef.current.set(cleanId, item);
          clearLocalSermonPending(item.id);
        }
      }
      sermonsRef.current = reconciled.sermons;
      setSermons(reconciled.sermons);

      const nowMs = Date.now();
      const resolvedActiveId =
        reconciled.sermons.length > 0 &&
        reconciled.sermons.some((s) => s.id === activeSermonIdRef.current)
          ? activeSermonIdRef.current
          : reconciled.sermons[0]?.id || '';
      if (resolvedActiveId !== activeSermonIdRef.current) {
        setActiveSermonId(resolvedActiveId);
      }
      if (typeof window !== 'undefined') {
        const sermonsSaveRes = safeLocalStorageSetItem(
          window.localStorage,
          'ide_app_sermons',
          JSON.stringify(reconciled.sermons)
        );
        if (sermonsSaveRes.ok) {
          safeLocalStorageSetItem(window.localStorage, LOCAL_UPDATED_AT_KEY, String(nowMs));
          lastPersistedSermonsRef.current = reconciled.sermons;
        }
        safeLocalStorageSetItem(window.localStorage, 'ide_app_active_sermon_id', resolvedActiveId);
      }
      if (hasHydratedLocalDbRef.current) {
        void saveSnapshotToIndexedDb({
          ...buildCurrentLocalSnapshot(),
          updatedAt: nowMs,
          sermons: reconciled.sermons,
          activeSermonId: resolvedActiveId,
        });
      }

      const tasks: Array<Promise<FirestoreWriteResult>> = [];
      if (!cloud.sermonsFromCache && pendingDeleteSermonIdsRef.current.size > 0) {
        const cloudIdSet = new Set(cloud.sermons.map((s) => sanitizeId(s.id, 'sermon')));
        for (const delId of Array.from(pendingDeleteSermonIdsRef.current)) {
          const cleanDelId = sanitizeId(delId, 'sermon');
          if (!cloudIdSet.has(cleanDelId)) {
            pendingDeleteSermonIdsRef.current.delete(delId);
            pendingDeleteSermonIdsRef.current.delete(cleanDelId);
            continue;
          }
          tasks.push(
            deleteSermonFromFirestore(uid, cleanDelId).then((res) => {
              if (res.ok) {
                pendingDeleteSermonIdsRef.current.delete(delId);
                pendingDeleteSermonIdsRef.current.delete(cleanDelId);
              }
              return res;
            })
          );
        }
      }
      for (const s of reconciled.sermonsToUpload) {
        const cleanId = sanitizeId(s.id, 'sermon');
        syncedSermonRefsRef.current.delete(cleanId);
        tasks.push(
          pushSermonToFirestore(uid, s).then((res) => {
            if (res.ok) {
              syncedSermonRefsRef.current.set(cleanId, s);
              reconciled.nextSyncedIds.add(cleanId);
              clearLocalSermonPending(s.id);
            } else {
              syncedSermonRefsRef.current.delete(cleanId);
            }
            return res;
          })
        );
      }

      // Sync events & backgrounds in the same manual alignment pass
      const cloudEventMap = new Map(
        cloud.events.map((ce) => [sanitizeId(ce.id, 'event'), ce])
      );
      const mergedEventsMap = new Map<string, ScheduleEvent>(cloudEventMap);
      for (const le of eventsRef.current) {
        const cleanId = sanitizeId(le.id, 'event');
        if (pendingDeleteEventIdsRef.current.has(cleanId)) continue;
        if (!cloudEventMap.has(cleanId) && !syncedEventIdsRef.current.has(cleanId) && canMigrateLocal) {
          mergedEventsMap.set(cleanId, le);
          syncedEventRefsRef.current.delete(cleanId);
          tasks.push(
            pushEventToFirestore(uid, le).then((res) => {
              if (res.ok) {
                syncedEventRefsRef.current.set(cleanId, le);
                syncedEventIdsRef.current.add(cleanId);
              } else {
                syncedEventRefsRef.current.delete(cleanId);
              }
              return res;
            })
          );
        }
      }
      setEvents(Array.from(mergedEventsMap.values()));

      const prefsPayload = {
        bibleVersion,
        slideTheme,
        activeSermonId: resolvedActiveId,
        savedHighlights,
        folders,
        preachingThemes,
        quickNotes,
        uiTheme,
      };
      const prefsTask = pushPreferencesToFirestore(uid, prefsPayload).then((res) => {
        if (res.ok) {
          syncedPrefsSigRef.current = JSON.stringify(prefsPayload);
        }
        return res;
      });
      tasks.push(prefsTask);

      const results = await Promise.all(tasks);
      writePendingDeleteSermonIdsForUid(uid, pendingDeleteSermonIdsRef.current);
      if (!cloud.sermonsFromCache) {
        writeLastCloudOwnerUid(uid);
        firestorePulledUidRef.current = uid;
        lastCloudPullAtRef.current = Date.now();
        setCloudPullSeq((n) => n + 1);
      }
      syncedSermonIdsRef.current = reconciled.nextSyncedIds;
      writeSyncedIdsForUid('sermons', uid, reconciled.nextSyncedIds);
      writeSyncedIdsForUid('events', uid, syncedEventIdsRef.current);

      const hitQuota = results.some((r) => r?.quotaPaused) || isFirestoreQuotaPaused();
      setCloudSyncStatus(hitQuota ? 'quota-paused' : cloud.sermonsFromCache ? 'idle' : 'synced');
      const nowIso = new Date().toISOString();
      if (!hitQuota && !cloud.sermonsFromCache) {
        setLastCloudSyncAt(nowIso);
      }

      const parts: string[] = [];
      if (reconciled.stats.addedFromCloud > 0) {
        parts.push(`${reconciled.stats.addedFromCloud} baixada(s) da nuvem`);
      }
      if (reconciled.stats.uploadedNewFromLocal > 0) {
        parts.push(`${reconciled.stats.uploadedNewFromLocal} enviada(s) deste aparelho`);
      }
      if (reconciled.stats.updatedFromCloud > 0) {
        parts.push(`${reconciled.stats.updatedFromCloud} atualizada(s) pela versão mais recente`);
      }
      if (reconciled.stats.updatedToCloud > 0) {
        parts.push(`${reconciled.stats.updatedToCloud} enviada(s) por edição recente`);
      }
      if (reconciled.stats.deduplicatedAligned > 0) {
        parts.push(`${reconciled.stats.deduplicatedAligned} duplicata(s) unificada(s)`);
      }
      if (reconciled.stats.removedByRemoteDelete > 0) {
        parts.push(`${reconciled.stats.removedByRemoteDelete} removida(s) conforme exclusão em outro aparelho`);
      }

      setCloudSyncFeedback({
        type: hitQuota ? 'error' : 'success',
        message: hitQuota
          ? 'Armazenamento na nuvem atingiu temporariamente a cota. Suas alterações seguem salvas neste aparelho.'
          : parts.length > 0
          ? `Alinhamento concluído (${reconciled.sermons.length} mensagem(ns) unificada(s)): ${parts.join(', ')}.`
          : `Tudo alinhado! Todas as ${reconciled.sermons.length} mensagem(ns) estão idênticas entre a nuvem e este aparelho.`,
      });
    } catch (err: unknown) {
      setCloudSyncStatus(isFirestoreQuotaPaused() ? 'quota-paused' : 'idle');
      setCloudSyncFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Erro ao alinhar mensagens com o armazenamento na nuvem.',
      });
    } finally {
      setIsSyncingCloudManual(false);
      setTimeout(() => {
        isApplyingRemoteSyncRef.current = false;
      }, 120);
    }
  };

  const handleRestoreFromDrive = async () => {
    if (!driveAccessToken || !driveInspection?.backupFile?.id) return;
    setIsSyncingDrive(true);
    setDriveError(null);
    setDriveFeedback(null);
    try {
      const parsed = await downloadDriveBackupBundle(
        driveAccessToken,
        driveInspection.backupFile.id
      );
      if (!parsed) {
        setDriveFeedback({
          type: 'error',
          message: 'O arquivo de backup no Google Drive está vazio ou inválido.',
        });
        return;
      }
      const stats = applyMergedDriveState(parsed);
      const nowIso = new Date().toISOString();
      setLastDriveSyncAt(nowIso);
      setLastDriveFileId(driveInspection.backupFile.id);
      setDriveFeedback({
        type: 'success',
        message: `Google Drive sincronizado: ${stats.addedSermons} adicionada(s), ${stats.updatedSermons} atualizada(s). Total: ${stats.total} mensagem(ns).`,
      });
    } catch (err: unknown) {
      if (err instanceof DriveAuthExpiredError) {
        invalidateCachedDriveAccessToken();
        setDriveAccessToken(null);
        setDriveError(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Erro ao baixar dados do Google Drive.'
        );
      }
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const pendingLocalMp3Uploads = useMemo(
    () =>
      sermons
        .filter((s) => s.audioTrack && !s.audioTrack.driveFileId)
        .map((s) => ({
          sermonId: s.id,
          sermonTitle: s.title,
          fileName: s.audioTrack!.fileName,
        })),
    [sermons]
  );

  const handleRequestUploadBackupToDrive = () => {
    setPendingDriveConfirmAction({
      type: 'upload-backup',
      isOverwrite: Boolean(driveInspection?.backupFile?.id),
      existingModifiedAt: driveInspection?.backupFile?.modifiedTime,
      sermonsCount: sermons.length,
      foldersCount: folders.length,
      eventsCount: events.length,
      notesCount: quickNotes.length,
      backgroundsCount: backgroundAssets.length,
      pendingAudioUploads: pendingLocalMp3Uploads,
    });
  };

  const handleRequestUploadAudioToDrive = (targetSermon: Sermon) => {
    if (!targetSermon.audioTrack) return;
    setPendingDriveConfirmAction({
      type: 'upload-audio',
      sermonId: targetSermon.id,
      sermonTitle: targetSermon.title,
      fileName: targetSermon.audioTrack.fileName,
    });
  };

  const handleRequestDeleteDriveFile = (file: DriveFileMeta, isBackupJson: boolean) => {
    setPendingDriveConfirmAction({
      type: 'delete-drive-file',
      fileId: file.id,
      fileName: file.name,
      isBackupJson,
    });
  };

  const resolveBlobForSermonAudio = async (
    track: NonNullable<Sermon['audioTrack']>
  ): Promise<Blob | null> => {
    const cached = await loadAudioBlobLocally(track.url);
    if (cached?.blob) return cached.blob;
    try {
      const res = await fetch(track.url);
      if (res.ok) {
        const blob = await res.blob();
        await saveAudioBlobLocally({
          key: track.url,
          blob,
          fileName: track.fileName,
          mimeType: blob.type || 'audio/mpeg',
          driveFileId: track.driveFileId,
          updatedAt: Date.now(),
        });
        return blob;
      }
    } catch {}
    return null;
  };

  const handleExecuteConfirmedDriveAction = async () => {
    const action = pendingDriveConfirmAction;
    if (!action || !driveAccessToken) return;

    setIsSyncingDrive(true);
    setDriveError(null);
    setDriveFeedback(null);

    try {
      if (action.type === 'upload-audio') {
        const target = sermons.find((s) => s.id === action.sermonId);
        if (!target?.audioTrack) {
          throw new Error('Áudio MP3 não encontrado nesta mensagem.');
        }
        const blob = await resolveBlobForSermonAudio(target.audioTrack);
        if (!blob) {
          throw new Error(
            'Não foi possível localizar os dados locais deste MP3 para envio. Reanexe o arquivo.'
          );
        }
        const uploaded = await uploadMp3ToDrive(driveAccessToken, {
          file: blob,
          fileName: target.audioTrack.fileName,
          folderId: driveInspection?.folderId,
          sermonId: target.id,
        });
        await saveAudioBlobLocally({
          key: target.audioTrack.url,
          blob,
          fileName: target.audioTrack.fileName,
          mimeType: 'audio/mpeg',
          driveFileId: uploaded.file.id,
          updatedAt: Date.now(),
        });
        commitLocalSermons((prev) =>
          prev.map((s) =>
            s.id === target.id && s.audioTrack
              ? {
                  ...s,
                  audioTrack: { ...s.audioTrack, driveFileId: uploaded.file.id },
                }
              : s
          )
        );
        await refreshDriveInspection(driveAccessToken);
        setDriveFeedback({
          type: 'success',
          message: `MP3 "${target.audioTrack.fileName}" salvo no Google Drive com sucesso.`,
        });
      } else if (action.type === 'upload-backup') {
        let updatedSermons = [...sermons];
        let workingFolderId = driveInspection?.folderId || null;

        for (let i = 0; i < updatedSermons.length; i++) {
          const s = updatedSermons[i];
          if (s.audioTrack && !s.audioTrack.driveFileId) {
            const blob = await resolveBlobForSermonAudio(s.audioTrack);
            if (blob) {
              const up = await uploadMp3ToDrive(driveAccessToken, {
                file: blob,
                fileName: s.audioTrack.fileName,
                folderId: workingFolderId,
                sermonId: s.id,
              });
              workingFolderId = up.folderId;
              updatedSermons[i] = {
                ...s,
                audioTrack: { ...s.audioTrack, driveFileId: up.file.id },
              };
            }
          }
        }

        const bundle = buildDriveBundleFromState({
          sermons: updatedSermons,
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

        const saved = await saveBackupBundleToDrive(driveAccessToken, {
          bundle,
          folderId: workingFolderId,
          existingFileId: driveInspection?.backupFile?.id || lastDriveFileId,
        });

        commitLocalSermons(() => updatedSermons);
        const nowIso = new Date().toISOString();
        setLastDriveSyncAt(nowIso);
        setLastDriveFileId(saved.file.id);
        await refreshDriveInspection(driveAccessToken);
        setDriveFeedback({
          type: 'success',
          message: `Backup salvo no Google Drive (${updatedSermons.length} mensagem(ns) e ${events.length} evento(s)).`,
        });
      } else if (action.type === 'delete-drive-file') {
        await deleteDriveFile(driveAccessToken, action.fileId);
        if (!action.isBackupJson) {
          commitLocalSermons((prev) =>
            prev.map((s) =>
              s.audioTrack?.driveFileId === action.fileId
                ? {
                    ...s,
                    audioTrack: {
                      url: s.audioTrack.url,
                      fileName: s.audioTrack.fileName,
                      defaultVolume: s.audioTrack.defaultVolume,
                      loop: s.audioTrack.loop,
                    },
                  }
                : s
            )
          );
        } else {
          setLastDriveFileId(null);
        }
        await refreshDriveInspection(driveAccessToken);
        setDriveFeedback({
          type: 'success',
          message: `Arquivo "${action.fileName}" removido do Google Drive.`,
        });
      }
      setPendingDriveConfirmAction(null);
    } catch (err: unknown) {
      if (err instanceof DriveAuthExpiredError) {
        invalidateCachedDriveAccessToken();
        setDriveAccessToken(null);
        setDriveError(err.message);
        setPendingDriveConfirmAction(null);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Erro ao atualizar arquivos no Google Drive.'
        );
      }
    } finally {
      setIsSyncingDrive(false);
    }
  };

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
  const isRestoringFromBackRef = useRef<boolean>(false);
  const allowProgrammaticExitRef = useRef<boolean>(false);

  const backNavContextRef = useRef({
    currentNavLoc,
    isExitConfirmOpen,
    isPendingDriveConfirmOpen: Boolean(pendingDriveConfirmAction),
    isPendingDuplicateOpen: Boolean(pendingDuplicateSermon),
    isSlideStyleModalOpen: slideStyleModalIndex !== null,
    isBibleDrawerOpen,
    isAiWizardOpen,
    isImportOpen,
    isFlourishOpen,
    isLaunchModalOpen: launchModalState !== null,
    isProjectionOpen,
    hasActiveSermon: Boolean(activeSermon),
    transmissionTarget,
    isSyncingDrive,
  });
  backNavContextRef.current = {
    currentNavLoc,
    isExitConfirmOpen,
    isPendingDriveConfirmOpen: Boolean(pendingDriveConfirmAction),
    isPendingDuplicateOpen: Boolean(pendingDuplicateSermon),
    isSlideStyleModalOpen: slideStyleModalIndex !== null,
    isBibleDrawerOpen,
    isAiWizardOpen,
    isImportOpen,
    isFlourishOpen,
    isLaunchModalOpen: launchModalState !== null,
    isProjectionOpen,
    hasActiveSermon: Boolean(activeSermon),
    transmissionTarget,
    isSyncingDrive,
  };

  useEffect(() => {
    if (isRestoringFromBackRef.current) {
      isRestoringFromBackRef.current = false;
      prevNavLocRef.current = currentNavLoc;
      return;
    }
    navStackRef.current = recordNavTransition(
      navStackRef.current,
      prevNavLocRef.current,
      currentNavLoc
    );
    prevNavLocRef.current = currentNavLoc;
    armSingleHistoryGuard();
  }, [currentNavLoc]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    armSingleHistoryGuard();

    const handleGesture = () => {
      if (!allowProgrammaticExitRef.current) {
        armSingleHistoryGuard();
      }
    };

    const handlePopState = () => {
      if (allowProgrammaticExitRef.current) {
        return;
      }

      armSingleHistoryGuard();
      setExitFallbackNotice(null);

      const ctx = backNavContextRef.current;
      const action = resolveBackNavigation({
        currentLocation: ctx.currentNavLoc,
        stack: navStackRef.current,
        hasActiveSermon: ctx.hasActiveSermon,
        overlays: {
          isExitConfirmOpen: ctx.isExitConfirmOpen,
          isPendingDriveConfirmOpen: ctx.isPendingDriveConfirmOpen,
          isPendingDuplicateOpen: ctx.isPendingDuplicateOpen,
          isSlideStyleModalOpen: ctx.isSlideStyleModalOpen,
          isBibleDrawerOpen: ctx.isBibleDrawerOpen,
          isAiWizardOpen: ctx.isAiWizardOpen,
          isImportOpen: ctx.isImportOpen,
          isFlourishOpen: ctx.isFlourishOpen,
          isLaunchModalOpen: ctx.isLaunchModalOpen,
          isProjectionOpen: ctx.isProjectionOpen,
          hasRegisteredSubModal: hasRegisteredBackHandler(),
        },
      });

      switch (action.type) {
        case 'close-sub-modal':
          invokeTopBackHandler();
          break;
        case 'close-exit-confirm':
          setIsExitConfirmOpen(false);
          break;
        case 'close-overlay':
          switch (action.overlay) {
            case 'isPendingDriveConfirmOpen':
              if (!ctx.isSyncingDrive) setPendingDriveConfirmAction(null);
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
              setLaunchModalState(null);
              break;
            case 'isProjectionOpen':
              setIsProjectionOpen(false);
              break;
            default:
              break;
          }
          break;
        case 'navigate': {
          isRestoringFromBackRef.current = true;
          navStackRef.current = action.nextStack;
          const target = action.target;
          if (ctx.currentNavLoc.isPulpitActive && !target.isPulpitActive) {
            if (shouldDisconnectOnExitPulpit(ctx.transmissionTarget)) {
              stopTransmission();
            }
            setIsProjectionOpen(false);
            setIsPulpitActive(false);
          }
          setSelectedFolder(target.selectedFolder || 'Pregação');
          setSelectedPreachingTheme(target.selectedPreachingTheme ?? null);
          setMessagesView(target.messagesView || 'folders');
          setActiveTab(target.activeTab || ROOT_HOME_LOCATION.activeTab);
          break;
        }
        case 'prompt-exit':
          setIsExitConfirmOpen(true);
          break;
      }
    };

    window.addEventListener('pointerdown', handleGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleGesture, { capture: true, passive: true });
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('pointerdown', handleGesture, true);
      window.removeEventListener('keydown', handleGesture, true);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [stopTransmission]);

  const handleConfirmExitApp = useCallback(() => {
    setIsExitConfirmOpen(false);
    setExitFallbackNotice(null);
    allowProgrammaticExitRef.current = true;

    if (typeof window === 'undefined') return;

    try {
      window.close();
    } catch {}

    window.setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const isGuard = isNavGuardState(window.history.state);
      if (window.history.length > 2) {
        try {
          window.history.go(isGuard ? -2 : -1);
        } catch {}
      }
      window.setTimeout(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          return;
        }
        allowProgrammaticExitRef.current = false;
        armSingleHistoryGuard();
        setExitFallbackNotice(
          'Seus dados estão salvos com segurança. Como esta janela está aberta no navegador, feche a aba normalmente para encerrar.'
        );
      }, 320);
    }, 120);
  }, []);

  // If Pulpit Mode is active, render full-screen pulpit focus interface
  if (isPulpitActive && activeSermon) {
    return (
      <>
        <PulpitView
          sermon={activeSermon}
          currentTopicIndex={currentTopicIndex}
          onSelectTopicIndex={handleSelectTopicAndClearVerse}
          onExitPulpit={() => {
            if (shouldDisconnectOnExitPulpit(transmissionTarget)) {
              stopTransmission();
            }
            setIsProjectionOpen(false);
            setIsPulpitActive(false);
          }}
          elapsedSeconds={elapsedSeconds}
          totalSeconds={totalSeconds}
          isRunning={isRunning}
          onTogglePlay={handleTogglePlay}
          onResetTimer={handleResetTimer}
          onAddMinutes={handleAddMinutes}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled(!soundEnabled)}
          onOpenProjection={() => setIsProjectionOpen(true)}
          onUpdateTopicScripture={handleUpdateTopicScripture}
          bibleVersion={bibleVersion}
          onChangeBibleVersion={handleChangeBibleVersion}
          highlightedVerses={highlightedVerses}
          onToggleBibleHighlight={handleToggleDrawerHighlight}
          pairingCode={pairingCode}
          connectedDisplays={connectedDisplays}
          isBlackout={isBlackout}
          onToggleBlackout={() => setIsBlackout((prev) => !prev)}
          onProjectVerse={handleProjectBibleVerse}
          customVerseSlide={customVerseSlide}
          onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
          btDeviceName={bluetooth.status === 'connected' ? bluetooth.deviceName : null}
          versesPerScreen={versesPerScreen}
          onChangeVersesPerScreen={setVersesPerScreen}
          audioState={projectionAudioState}
          onToggleAudioPlay={handleToggleAudioPlay}
          onAdjustAudioVolume={handleAdjustAudioVolume}
          onSetAudioVolume={handleSetAudioVolume}
          onToggleAudioLoop={handleToggleAudioLoop}
          transmissionTarget={transmissionTarget}
          onStartFixedTransmission={() =>
            void handleRequestFixedTransmission({ enterPulpitOnSuccess: false })
          }
          onStartCodeTransmission={() => startCodeTransmission()}
          onStopTransmission={stopTransmission}
        />
        <SlideProjectionModal
          isOpen={isProjectionOpen}
          onClose={() => setIsProjectionOpen(false)}
          sermon={activeSermon}
          currentTopicIndex={currentTopicIndex}
          onSelectTopicIndex={handleSelectTopicAndClearVerse}
          pairingCode={pairingCode}
          connectedDisplays={connectedDisplays}
          isSocketConnected={isSocketConnected}
          isHttpFallbackActive={isHttpFallbackActive}
          cloudRelayActive={cloudRelayActive}
          cloudRelayError={cloudRelayError}
          receiverBaseUrl={receiverBaseUrl}
          receiverDirectUrl={receiverDirectUrl}
          publicReceiverDirectUrl={publicReceiverDirectUrl}
          fixedChurchCode={fixedChurchCode}
          fixedChurchReceiverUrl={fixedChurchReceiverUrl}
          publicFixedChurchReceiverUrl={publicFixedChurchReceiverUrl}
          isDevHost={isDevHost}
          publicUrlReachable={publicUrlReachable}
          onDownloadStandaloneHtml={downloadStandaloneTelaoFile}
          onRetryCloudSync={() => void retryCloudSync()}
          onRegenerateCode={regenerateCode}
          isBlackout={isBlackout}
          onToggleBlackout={() => setIsBlackout((prev) => !prev)}
          slideTheme={slideTheme}
          onChangeSlideTheme={handleChangeSlideTheme}
          customVerseSlide={customVerseSlide}
          onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
          btSupported={bluetooth.isSupported}
          btStatus={bluetooth.status}
          btDeviceName={bluetooth.deviceName}
          onConnectBluetooth={() => bluetooth.connectDevice(false)}
          onDisconnectBluetooth={bluetooth.disconnectDevice}
          versesPerScreen={versesPerScreen}
          activeFontScale={activeSlideFontScale}
          onAdjustActiveFontScale={handleAdjustActiveFontScale}
          onOpenSlideStyleModal={() => setSlideStyleModalIndex(currentTopicIndex)}
          audioState={projectionAudioState}
          onToggleAudioPlay={handleToggleAudioPlay}
          onAdjustAudioVolume={handleAdjustAudioVolume}
          onSetAudioVolume={handleSetAudioVolume}
          onToggleAudioLoop={handleToggleAudioLoop}
          onQuickUploadAudio={handleQuickUploadPresentationAudio}
          transmissionTarget={transmissionTarget}
          fixedRoomOccupancy={fixedRoomOccupancy}
          onStartFixedTransmission={() =>
            void handleRequestFixedTransmission({ enterPulpitOnSuccess: false })
          }
          onStartCodeTransmission={() => startCodeTransmission()}
          onStopTransmission={stopTransmission}
        />
        <PresentationLaunchModal
          isOpen={launchModalState !== null}
          mode={launchModalState?.mode || 'choose'}
          sermon={launchModalState?.sermon || activeSermon}
          conflict={launchModalState?.conflict || null}
          fixedRoomOccupancy={fixedRoomOccupancy}
          allowSkipTelao={false}
          onChooseFixed={() =>
            handleRequestFixedTransmission({
              enterPulpitOnSuccess: false,
              targetSermon: launchModalState?.sermon,
            })
          }
          onConfirmFixedTakeover={() =>
            handleRequestFixedTransmission({
              enterPulpitOnSuccess: false,
              targetSermon: launchModalState?.sermon,
              forceTakeover: true,
            })
          }
          onChooseCode={() => handleConfirmCodeTransmission(false, launchModalState?.sermon)}
          onCancel={() => setLaunchModalState(null)}
        />
        <SlideStyleModal
          isOpen={slideStyleModalIndex !== null}
          onClose={() => setSlideStyleModalIndex(null)}
          sermon={activeSermon}
          initialTopicIndex={slideStyleModalIndex ?? currentTopicIndex}
          slideTheme={slideTheme}
          onUpdateSermon={handleUpdateSermon}
          backgroundAssets={backgroundAssets}
          onAddBackgroundAssets={handleAddBackgroundAssets}
          onRenameBackgroundAsset={handleRenameBackgroundAsset}
          onDeleteBackgroundAsset={handleDeleteBackgroundAsset}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#EFECE4] dark:bg-[#070A10] text-stone-900 dark:text-slate-100 flex flex-col font-sans transition-colors">
      {/* Universal Top & Bottom Shell */}
      <Header
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab === 'sermons') {
            setMessagesView('folders');
          }
          setActiveTab(tab);
        }}
        uiTheme={uiTheme}
        onChangeUiTheme={handleChangeUiTheme}
        preacherName={preacherName}
        folderHeader={activeTab === 'sermons' ? folderHeader : null}
        googleAccountState={{
          isSignedIn: Boolean(googleUser),
          hasDriveToken: Boolean(driveAccessToken),
          isGoogleProvider: Boolean(
            googleUser?.providerData?.some((p) => p.providerId === 'google.com')
          ),
          photoUrl: googleUser?.photoURL || null,
          displayName: googleUser?.displayName || googleUser?.email || null,
        }}
      />

      {/* Subtle background refresh pill */}
      {isRefreshingStock && (
        <div
          role="status"
          data-testid="refreshing-stock-indicator"
          className="bg-[#F5B700]/15 dark:bg-amber-500/10 border-b border-[#F5B700]/30 py-1.5 px-4 flex items-center justify-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200 transition-all"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B00]" />
          <span>Atualizando estoque de mensagens da nuvem...</span>
        </div>
      )}

      {/* Main Tab Routing */}
      <main className="flex-1 pb-24">
        {/* Tab 0: Home Dashboard */}
        {activeTab === 'home' && (
          <HomeDashboard
            userName={preacherName.trim() || googleUser?.displayName || null}
            activeSermon={activeSermon}
            sermonsCount={sermons.length}
            events={events}
            foldersCount={folders.length}
            notes={quickNotes}
            onStartPreaching={handleEnterPulpitWithSermon}
            onEditActiveSermon={(sermon) => {
              handleSelectSermon(sermon.id);
              setSelectedFolder(sermon.folder || 'Pregação');
              setMessagesView('editor');
              setActiveTab('sermons');
            }}
            onOpenSchedule={() => setActiveTab('schedule')}
            onOpenMessages={(opts) => {
              setSelectedPreachingTheme(null);
              if (opts?.view === 'favorites') {
                setMessagesView('favorites');
              } else if (opts?.folderName) {
                setSelectedFolder(opts.folderName);
                setMessagesView('folder');
              } else {
                setMessagesView('folders');
              }
              setActiveTab('sermons');
            }}
            onOpenNotes={() => setActiveTab('notes')}
            onOpenProjector={() => setActiveTab('projection')}
            onOpenTimer={() => setActiveTab('pulpit')}
            onOpenImport={() => setIsImportOpen(true)}
            onOpenFlourish={() => setIsFlourishOpen(true)}
            onOpenAiPresentation={(source) => openAiWizard(source || 'new-idea')}
            onCreateBlankSermon={() => {
              const createdId = handleCreateSermon(selectedFolder || 'Pregação');
              if (createdId) {
                setMessagesView('editor');
                setActiveTab('sermons');
              }
            }}
            onOpenBiblePassage={(book, chapter, verse) => {
              setRequestedBiblePassage({
                book,
                chapter,
                verse,
                nonce: Date.now(),
              });
              setActiveTab('bible');
            }}
          />
        )}

        {/* Tab 1: Pulpit & Timer Hub */}
        {activeTab === 'pulpit' && (
          <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('home')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar ao Início</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsFlourishOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D99B00]" />
                  <span>Florescer Ideia (IA)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsImportOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                >
                  <FileUp className="w-3.5 h-3.5 text-[#D99B00]" />
                  <span>Importar Word / PDF</span>
                </button>
                <button
                  type="button"
                  disabled={!activeSermon}
                  onClick={() => {
                    if (activeSermon) handleEnterPulpitWithSermon(activeSermon);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] disabled:opacity-45 px-4 py-2 text-xs font-bold text-stone-950 shadow-sm transition-colors"
                >
                  <Presentation className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[180px] sm:max-w-xs">
                    Subir ao Púlpito
                  </span>
                </button>
              </div>
            </div>

            {/* The Central Preacher Timer Component */}
            <PreacherTimer
              elapsedSeconds={elapsedSeconds}
              totalSeconds={totalSeconds}
              isRunning={isRunning}
              onTogglePlay={handleTogglePlay}
              onReset={handleResetTimer}
              onAddMinutes={handleAddMinutes}
              onSetTotalMinutes={handleSetTotalMinutes}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled(!soundEnabled)}
            />

            {/* Feature Highlight Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <Clock className="w-4 h-4" />
                </div>
                <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                  Cronômetro com Alerta por Cor
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  Verde no início, amarelo na metade e vermelho aos 80%. Ao estourar, a tela pisca suavemente para conclusão tranquila.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-[#B8860B] dark:text-[#F5B700]">
                  <BookOpen className="w-4 h-4" />
                </div>
                <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                  Bíblia Integrada sem Sair da Tela
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  Toque na referência do tópico e abra o texto completo NVI, ARA ou NVT sem interromper o cronômetro do púlpito.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                  <Tv className="w-4 h-4" />
                </div>
                <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                  Projeção Sincronizada no Telão
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed">
                  Conecte qualquer PC por código de 6 dígitos, link direto ou arquivo .html e mude os slides ao vivo do púlpito.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Messages, Folders & Topic Editor */}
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
            onSelectFolder={(f) => {
              setSelectedPreachingTheme(null);
              setSelectedFolder(f);
            }}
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
            onEnterPulpitWithSermon={handleEnterPulpitWithSermon}
            onOpenFlourish={() => setIsFlourishOpen(true)}
            onOpenImport={() => setIsImportOpen(true)}
            onOpenProjection={() => setIsProjectionOpen(true)}
            onOpenAiPresentationWizard={openAiWizard}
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

        {/* Tab 3: Dedicated Complete Bible Browser (NVI / ARA / NVT) */}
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
              if (activeSermon && activeSermon.topics[currentTopicIndex]) {
                handleUpdateTopicScripture(
                  activeSermon.topics[currentTopicIndex].id,
                  `${verse.book} ${verse.chapter}:${verse.verse}`,
                  verse.text
                );
              }
            }}
            onProjectVerse={handleProjectBibleVerse}
            activeSermonTitle={activeSermon?.title}
            requestedPassage={requestedBiblePassage}
            versesPerScreen={versesPerScreen}
            onChangeVersesPerScreen={setVersesPerScreen}
          />
        )}

        {/* Tab 4: Projection / Slide Manager (Clean 2-Mode Setup) */}
        {activeTab === 'projection' && (() => {
          const roomSummary = summarizeRoomStatus({
            target: transmissionTarget,
            pairingCode,
            connectedDisplays,
            cloudRelayActive,
            isSocketConnected,
            fixedOccupiedByOther: fixedRoomOccupancy.occupiedByOtherDevice,
          });
          const resolvedFixedUrl = publicFixedChurchReceiverUrl || fixedChurchReceiverUrl;
          const resolvedCodeUrl = publicReceiverDirectUrl || receiverDirectUrl;

          return (
            <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6">
              {/* Clean Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D5] dark:border-slate-800 pb-4">
                <div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('home')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white mb-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Voltar ao Início</span>
                  </button>
                  <h2 className="font-display text-2xl font-bold text-stone-900 dark:text-white">
                    Configurar Telão
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                    Use o Telão Fixo na sua igreja ou gere um código único na hora de apresentar em outros locais.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEnterReceiverMode()}
                    className="flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800/90 px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                  >
                    <MonitorPlay className="w-4 h-4 text-[#D99B00]" />
                    <span>Receber neste PC</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsProjectionOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 active:scale-95 transition-all shadow-sm"
                  >
                    <Tv className="w-4 h-4" />
                    <span>Prévia do Telão</span>
                  </button>
                </div>
              </div>

              {/* Single Live Status Strip */}
              <div
                data-testid="projection-status-strip"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] px-4 py-3 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      transmissionTarget === 'fixed'
                        ? 'bg-emerald-500'
                        : transmissionTarget === 'code'
                        ? 'bg-amber-400'
                        : fixedRoomOccupancy.occupiedByOtherDevice
                        ? 'bg-amber-500'
                        : 'bg-stone-300 dark:bg-slate-600'
                    }`}
                  />
                  <span className="font-semibold text-stone-800 dark:text-slate-100">
                    {roomSummary.label}
                  </span>
                </div>

                {transmissionTarget !== 'none' && (
                  <button
                    type="button"
                    data-testid="stop-transmission-btn"
                    onClick={stopTransmission}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors"
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>
                      {transmissionTarget === 'fixed'
                        ? 'Desconectar Telão Fixo'
                        : 'Encerrar Transmissão'}
                    </span>
                  </button>
                )}
              </div>

              {fixedRoomTakenOverNotice && (
                <div
                  data-testid="fixed-takeover-notice"
                  className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>{fixedRoomTakenOverNotice}</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Fechar aviso"
                    onClick={clearFixedRoomTakenOverNotice}
                    className="rounded-md p-1 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Two Clean Mode Cards: 1) Telão Fixo vs 2) Por Código */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* 1. Telão Fixo da Igreja Local */}
                <div
                  data-testid="fixed-church-link-card"
                  className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                    transmissionTarget === 'fixed'
                      ? 'border-emerald-500 bg-emerald-50/75 dark:bg-emerald-950/25 shadow-sm'
                      : fixedRoomOccupancy.occupiedByOtherDevice
                      ? 'border-amber-500/70 bg-amber-50/50 dark:bg-amber-950/15'
                      : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          <Tv className="w-4 h-4" />
                        </span>
                        <div>
                          <h3 className="font-display text-base font-bold text-stone-900 dark:text-white">
                            1. Telão Fixo da Igreja
                          </h3>
                          <p className="text-xs text-stone-500 dark:text-slate-400">
                            Conexão exclusiva para 1 aparelho por vez — continua ativa ao trocar de palavra.
                          </p>
                        </div>
                      </div>
                      {transmissionTarget === 'fixed' ? (
                        <span
                          data-testid="fixed-occupancy-badge"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white shrink-0"
                        >
                          <Check className="w-3 h-3" />
                          <span>Conectado (1/1)</span>
                        </span>
                      ) : fixedRoomOccupancy.occupiedByOtherDevice ? (
                        <span
                          data-testid="fixed-occupancy-badge"
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 border border-amber-500/40 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 shrink-0"
                        >
                          <span>Em uso em outro aparelho</span>
                        </span>
                      ) : (
                        <span
                          data-testid="fixed-occupancy-badge"
                          className="inline-flex items-center gap-1 rounded-lg bg-stone-100 dark:bg-slate-800 border border-[#E5E0D5] dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-stone-600 dark:text-slate-300 shrink-0"
                        >
                          <span>Disponível</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-950 px-3 py-2 text-xs">
                      <LinkIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <code
                        data-testid="fixed-church-link-url"
                        className="flex-1 font-mono text-stone-700 dark:text-slate-200 truncate"
                      >
                        {resolvedFixedUrl}
                      </code>
                      <button
                        type="button"
                        data-testid="copy-fixed-church-link-btn"
                        onClick={() => handleCopyPairingValue('fixedLink', resolvedFixedUrl)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white transition-colors shrink-0"
                      >
                        {copiedKey === 'fixedLink' ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === 'fixedLink' ? 'Copiado' : 'Copiar'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    {transmissionTarget === 'fixed' && (
                      <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Conectado neste aparelho — continua ativo ao trocar de palavra.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {transmissionTarget === 'fixed' ? (
                        <button
                          type="button"
                          data-testid="disconnect-fixed-btn"
                          onClick={stopTransmission}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors"
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>Desconectar</span>
                        </button>
                      ) : fixedRoomOccupancy.occupiedByOtherDevice ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid="activate-fixed-transmission-btn"
                            onClick={() =>
                              void handleRequestFixedTransmission({ enterPulpitOnSuccess: false })
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 px-3.5 py-2 text-xs font-bold text-white transition-colors"
                          >
                            <Tv className="w-3.5 h-3.5" />
                            <span>Assumir neste aparelho</span>
                          </button>
                          <span className="text-[11px] text-amber-800 dark:text-amber-300">
                            {fixedRoomOccupancy.sermonTitle
                              ? `“${fixedRoomOccupancy.sermonTitle}” · `
                              : ''}
                            {formatFixedOccupancyTimeLabel(fixedRoomOccupancy.updatedAt)}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-testid="activate-fixed-transmission-btn"
                          onClick={() =>
                            void handleRequestFixedTransmission({ enterPulpitOnSuccess: false })
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-bold text-white transition-colors"
                        >
                          <Tv className="w-3.5 h-3.5" />
                          <span>Conectar ao Telão Fixo</span>
                        </button>
                      )}

                      <div className="flex items-center gap-1.5">
                      <a
                        href={fixedChurchReceiverUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="open-fixed-church-link-btn"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-emerald-500 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Abrir</span>
                      </a>
                      <button
                        type="button"
                        data-testid="download-fixed-standalone-telao"
                        onClick={() => downloadStandaloneTelaoFile('fixed')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-emerald-500 transition-colors"
                        title="Baixar arquivo único .html para a igreja local"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.html</span>
                      </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Apresentação por Código (Outros Lugares) */}
                <div
                  data-testid="code-transmission-card"
                  className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                    transmissionTarget === 'code'
                      ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/10 shadow-sm'
                      : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F5B700]/20 text-[#9C6F00] dark:text-[#F5B700]">
                          <Hash className="w-4 h-4" />
                        </span>
                        <div>
                          <h3 className="font-display text-base font-bold text-stone-900 dark:text-white">
                            2. Por Código (Outras Igrejas)
                          </h3>
                          <p className="text-xs text-stone-500 dark:text-slate-400">
                            O código exclusivo só é gerado quando você iniciar a apresentação.
                          </p>
                        </div>
                      </div>
                      {transmissionTarget === 'code' && pairingCode && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#F5B700] px-2.5 py-1 font-mono text-[11px] font-bold text-stone-950 shrink-0">
                          {pairingCode}
                        </span>
                      )}
                    </div>

                    {transmissionTarget === 'code' && pairingCode ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-950 px-3.5 py-2.5">
                          <span
                            data-testid="host-pairing-code"
                            className="font-mono text-2xl font-extrabold tracking-[0.2em] text-[#B8860B] dark:text-[#F5B700] tabular-nums"
                          >
                            {pairingCode}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyPairingValue('code', pairingCode)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700]"
                            >
                              {copiedKey === 'code' ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedKey === 'code' ? 'Copiado' : 'Copiar'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={regenerateCode}
                              className="p-1.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white"
                              title="Gerar novo código"
                              aria-label="Gerar novo código"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
                          <LinkIcon className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                          <code
                            data-testid="receiver-public-link"
                            className="flex-1 font-mono text-stone-700 dark:text-slate-200 truncate"
                          >
                            {resolvedCodeUrl}
                          </code>
                          <button
                            type="button"
                            data-testid="copy-shared-room-link-btn"
                            onClick={() => handleCopyPairingValue('link', resolvedCodeUrl)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#F5B700] hover:bg-[#E5A900] px-2.5 py-1 text-[11px] font-bold text-stone-950 shrink-0"
                          >
                            {copiedKey === 'link' ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedKey === 'link' ? 'Copiado' : 'Copiar'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4]/70 dark:bg-slate-950/60 px-3.5 py-3 text-xs text-stone-500 dark:text-slate-400">
                        Nenhuma sala aberta agora. Clique abaixo para gerar o código ou escolha ao iniciar a pregação.
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {transmissionTarget === 'code' ? (
                      <span className="text-xs font-semibold text-[#9C6F00] dark:text-[#F5B700]">
                        Passe o código acima para a mesa de projeção.
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid="activate-code-transmission-btn"
                        onClick={() => startCodeTransmission()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 transition-colors"
                      >
                        <Hash className="w-3.5 h-3.5" />
                        <span>Gerar Código Agora</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1.5">
                      {transmissionTarget === 'code' && (
                        <a
                          href={receiverDirectUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Abrir</span>
                        </a>
                      )}
                      <button
                        type="button"
                        data-testid="download-standalone-telao"
                        onClick={() => downloadStandaloneTelaoFile('temporary')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                        title="Baixar arquivo único .html para digitar código em qualquer navegador"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.html</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {cloudRelayError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-200"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
                    <span>{cloudRelayError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void retryCloudSync()}
                    className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-100 hover:bg-rose-500/25 transition-colors shrink-0"
                  >
                    Tentar Novamente
                  </button>
                </div>
              )}

              {/* Compact Visual, Audio & Advanced Strip */}
              <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-stone-500 dark:text-slate-400">Tema:</span>
                    {(['noir', 'gold', 'minimal', 'warm'] as const).map((thm) => (
                      <button
                        key={thm}
                        type="button"
                        onClick={() => handleChangeSlideTheme(thm)}
                        className={`rounded-lg px-2.5 py-1 capitalize transition-colors ${
                          slideTheme === thm
                            ? 'bg-[#F5B700] text-stone-950 font-bold'
                            : 'bg-[#FAF8F4] dark:bg-slate-800 border border-[#E5E0D5] dark:border-slate-700 text-stone-700 dark:text-slate-300'
                        }`}
                      >
                        {thm}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSlideStyleModalIndex(currentTopicIndex)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700]"
                    >
                      <Palette className="w-3.5 h-3.5 text-[#D99B00]" />
                      <span>Fundos</span>
                    </button>

                    <div
                      className="inline-flex items-center gap-0.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-1.5 py-1 text-xs"
                      title="Tamanho do texto no slide"
                    >
                      <button
                        type="button"
                        onClick={() => handleAdjustActiveFontScale(-0.1)}
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200"
                        aria-label="Diminuir texto do slide"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-mono text-[11px] font-bold text-stone-700 dark:text-slate-200 min-w-[36px] text-center tabular-nums">
                        {Math.round(activeSlideFontScale * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAdjustActiveFontScale(0.1)}
                        className="p-1 rounded hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200"
                        aria-label="Aumentar texto do slide"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsBlackout((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        isBlackout
                          ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                          : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 text-stone-700 dark:text-slate-200'
                      }`}
                    >
                      {isBlackout ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{isBlackout ? 'Restaurar' : 'Blackout'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openAiWizard('active-sermon')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Slides IA</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowAdvancedTelaoTools((prev) => !prev)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-stone-600 dark:text-slate-300 hover:border-[#F5B700]"
                    >
                      <span>Avançado</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showAdvancedTelaoTools ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Compact Audio Bar (MP3) */}
                <div
                  data-testid="projection-tab-audio-bar"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/70 px-3.5 py-2 text-xs"
                >
                  {projectionAudioState ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={handleToggleAudioPlay}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                            projectionAudioState.isPlaying
                              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                              : 'bg-[#F5B700] text-stone-950 hover:bg-[#E5A900]'
                          }`}
                        >
                          {projectionAudioState.isPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current" />
                          )}
                          <span>
                            {projectionAudioState.isPlaying ? 'Pausar MP3' : 'Tocar MP3'}
                          </span>
                        </button>
                        <Music className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                        <span className="font-semibold text-stone-800 dark:text-slate-100 truncate max-w-[180px]">
                          {projectionAudioState.fileName}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleToggleAudioLoop}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                            projectionAudioState.loop
                              ? 'border-amber-500/50 bg-amber-500/15 text-[#9C6F00] dark:text-amber-300'
                              : 'border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300'
                          }`}
                        >
                          <Repeat className="w-3 h-3" />
                          <span>{projectionAudioState.loop ? 'Loop' : '1x'}</span>
                        </button>

                        <div className="flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5">
                          <Volume2 className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                          <button
                            type="button"
                            onClick={() => handleAdjustAudioVolume(-0.1)}
                            className="p-0.5 rounded hover:bg-stone-100 dark:hover:bg-slate-700"
                            aria-label="Diminuir volume do MP3"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            aria-label="Controle de volume MP3 no Telão"
                            value={Math.round(clampAudioVolume(projectionAudioState.volume) * 100)}
                            onChange={(e) => handleSetAudioVolume(Number(e.target.value) / 100)}
                            className="w-20 accent-[#F5B700] cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => handleAdjustAudioVolume(0.1)}
                            className="p-0.5 rounded hover:bg-stone-100 dark:hover:bg-slate-700"
                            aria-label="Aumentar volume do MP3"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <span className="font-mono text-[11px] font-bold text-[#9C6F00] dark:text-[#F5B700] min-w-[34px] text-right tabular-nums">
                            {formatAudioVolumePercent(projectionAudioState.volume)}
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-2 w-full">
                      <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B700] text-stone-950 hover:bg-[#E5A900] px-3 py-1 text-xs font-bold cursor-pointer transition-colors">
                        <Music className="w-3.5 h-3.5" />
                        <span>Anexar MP3 ao Telão</span>
                        <input
                          type="file"
                          accept="audio/mpeg,audio/mp3,audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleQuickUploadPresentationAudio(f);
                          }}
                        />
                      </label>
                      <span className="text-[11px] text-stone-500 dark:text-slate-400">
                        Toca no telão mantendo o slide atual
                      </span>
                    </div>
                  )}
                </div>

                {showAdvancedTelaoTools && (
                  <div
                    data-testid="bluetooth-panel"
                    className="border-t border-[#EFECE4] dark:border-slate-800 pt-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {bluetooth.status === 'connected' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => bluetooth.transmitCurrentSlide()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3 py-1.5 font-bold text-white"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Reenviar BLE ({bluetooth.deviceName || 'Conectado'})</span>
                          </button>
                          <button
                            type="button"
                            onClick={bluetooth.disconnectDevice}
                            className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 px-3 py-1.5 font-semibold text-stone-700 dark:text-slate-200"
                          >
                            Desconectar BLE
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => bluetooth.connectDevice(false)}
                          disabled={!bluetooth.isSupported || bluetooth.status === 'scanning'}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-50 dark:bg-sky-500/10 px-3 py-1.5 font-semibold text-sky-700 dark:text-sky-300 disabled:opacity-50"
                          title={`BLE GATT Service UUID: ${IDE_BT_SERVICE_UUID}`}
                        >
                          <Bluetooth className="w-3.5 h-3.5" />
                          <span>
                            {bluetooth.status === 'scanning'
                              ? 'Buscando BLE...'
                              : bluetooth.isSupported
                              ? 'Parear Bluetooth BLE'
                              : 'Bluetooth BLE (HTTPS Chrome/Edge)'}
                          </span>
                        </button>
                      )}

                      <a
                        href={isDevHost && publicUrlReachable !== true ? localPreviewBaseUrl : receiverBaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 px-3 py-1.5 font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Tela para digitar código</span>
                      </a>

                      {isDevHost && (
                        <button
                          type="button"
                          onClick={() => void recheckPublicUrl()}
                          disabled={checkingPublicUrl}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 px-3 py-1.5 font-semibold text-stone-600 dark:text-slate-300 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${checkingPublicUrl ? 'animate-spin' : ''}`} />
                          <span>Verificar link público</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab('account')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 px-3 py-1.5 font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700]"
                    >
                      <HardDrive className="w-3.5 h-3.5 text-[#D99B00]" />
                      <span>Backup (.json)</span>
                    </button>
                  </div>
                )}
              </div>

            {/* Slide previews for active sermon */}
            {activeSermon ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-stone-500 dark:text-slate-400">
                    Slides gerados para "{activeSermon.title}" ({activeSermon.topics.length} tópicos)
                  </span>
                  <span className="text-xs font-mono text-[#B8860B] dark:text-amber-400">
                    Slide ativo no telão: {currentTopicIndex + 1} / {activeSermon.topics.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {activeSermon.topics.map((top, idx) => {
                    const isActiveSlide = idx === currentTopicIndex && !customVerseSlide;
                    return (
                      <button
                        type="button"
                        key={top.id}
                        onClick={() => handleSelectTopicAndClearVerse(idx)}
                        className={`text-left w-full group cursor-pointer rounded-2xl border p-4 shadow-sm transition-all ${
                          isActiveSlide
                            ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/10 ring-1 ring-[#F5B700]/40'
                            : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/70'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-mono text-stone-500 dark:text-slate-400 mb-2">
                          <span className="text-[#B8860B] dark:text-amber-400 font-bold">
                            Slide {idx + 1} {isActiveSlide ? '· NO TELÃO' : ''}
                          </span>
                          <span>{top.targetMinutes} min</span>
                        </div>

                        <SlideCanvas
                          compact
                          respectSlideTheme
                          aspectRatio={activeSermon.presentationAspect}
                          sermonTitle={activeSermon.title}
                          mainPassage={activeSermon.mainPassage}
                          topics={activeSermon.topics}
                          currentTopicIndex={idx}
                          isBlackout={false}
                          slideTheme={slideTheme}
                          versesPerScreen={versesPerScreen}
                        />

                        <div className="mt-3 flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
                          <span className="truncate max-w-[180px]">{top.title}</span>
                          <span className="flex items-center gap-2">
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSlideStyleModalIndex(idx);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setSlideStyleModalIndex(idx);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-stone-600 dark:text-slate-200 hover:border-[#F5B700]"
                            >
                              <Palette className="w-3 h-3" />
                              Fundo
                            </span>
                            <span className="text-[#B8860B] dark:text-amber-400 group-hover:underline flex items-center gap-1">
                              {isActiveSlide ? 'Projetando' : 'Projetar'} <ChevronRight className="w-3.5 h-3.5" />
                            </span>
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[#D8D0C0] dark:border-slate-700 bg-white/60 dark:bg-[#111722]/60 p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-stone-700 dark:text-slate-200">
                  Nenhuma mensagem selecionada ainda
                </p>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  Você já pode conectar o Telão Fixo acima. Quando criar ou abrir uma mensagem, os slides aparecerão aqui e irão direto para o telão.
                </p>
              </div>
            )}
          </div>
        );
      })()}

        {/* Tab 5: Schedule / Agenda */}
        {activeTab === 'schedule' && (
          <ScheduleView
            events={events}
            sermons={sermons}
            onAddEvent={(newEv) => {
              setEvents((prev) => [newEv, ...prev]);
            }}
            onDeleteEvent={(id) => {
              const cleanId = sanitizeId(id, 'event');
              pendingDeleteEventIdsRef.current.add(cleanId);
              syncedEventIdsRef.current.delete(cleanId);
              syncedEventRefsRef.current.delete(cleanId);
              if (googleUser) {
                const uid = sanitizeId(googleUser.uid, 'user');
                writeSyncedIdsForUid('events', uid, syncedEventIdsRef.current);
                void deleteEventFromFirestore(uid, id);
              }
              setEvents((prev) => prev.filter((e) => e.id !== id));
            }}
            onSelectSermonToPreach={(sId) => {
              const matched = sermons.find((s) => s.id === sId);
              if (matched) {
                handleEnterPulpitWithSermon(matched);
              }
            }}
          />
        )}

        {/* Tab 6: Quick Notes */}
        {activeTab === 'notes' && (
          <NotesView
            notes={quickNotes}
            onSaveNotes={handleSaveNotes}
            onBackHome={() => setActiveTab('home')}
          />
        )}

        {/* Tab 7: Google Drive, Local Storage, Backup & Tools */}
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
            localHealth={localStorageHealth}
            googleUser={googleUser}
            isCheckingAuth={isCheckingAuth}
            isSigningInGoogle={isSigningInGoogle}
            hasDriveToken={Boolean(driveAccessToken)}
            authNotice={authNotice}
            onSignInGoogle={() => void handleSignInGoogle()}
            onSignInEmailPassword={handleSignInEmailPassword}
            onSignUpEmailPassword={handleSignUpEmailPassword}
            onSendPasswordReset={handleSendPasswordReset}
            onSignOutGoogle={() => void handleSignOutGoogle()}
            driveInspection={driveInspection}
            isInspectingDrive={isInspectingDrive}
            isSyncingDrive={isSyncingDrive}
            driveError={driveError}
            driveFeedback={driveFeedback}
            lastDriveSyncAt={lastDriveSyncAt}
            cloudSyncStatus={cloudSyncStatus}
            lastCloudSyncAt={lastCloudSyncAt}
            isSyncingCloudManual={isSyncingCloudManual}
            cloudSyncFeedback={cloudSyncFeedback}
            onSyncAndAlignNow={() => void handleSyncAndAlignNow()}
            pendingLocalMp3Count={pendingLocalMp3Uploads.length}
            onRefreshDrive={() => {
              if (driveAccessToken) void refreshDriveInspection(driveAccessToken);
            }}
            onRequestUploadBackupToDrive={handleRequestUploadBackupToDrive}
            onRestoreFromDrive={() => void handleRestoreFromDrive()}
            onRequestDeleteDriveFile={handleRequestDeleteDriveFile}
            onOpenProjector={() => setActiveTab('projection')}
            onOpenTimer={() => setActiveTab('pulpit')}
            onOpenImport={() => setIsImportOpen(true)}
            onOpenFlourish={() => setIsFlourishOpen(true)}
            onRequestCloseApp={() => setIsExitConfirmOpen(true)}
          />
        )}
      </main>

      {/* Global Modals & Drawers */}
      <SlideProjectionModal
        isOpen={isProjectionOpen}
        onClose={() => setIsProjectionOpen(false)}
        sermon={activeSermon || EMPTY_PROJECTION_SERMON}
        currentTopicIndex={currentTopicIndex}
        onSelectTopicIndex={handleSelectTopicAndClearVerse}
        pairingCode={pairingCode}
        connectedDisplays={connectedDisplays}
        isSocketConnected={isSocketConnected}
        isHttpFallbackActive={isHttpFallbackActive}
        cloudRelayActive={cloudRelayActive}
        cloudRelayError={cloudRelayError}
        receiverBaseUrl={receiverBaseUrl}
        receiverDirectUrl={receiverDirectUrl}
        publicReceiverDirectUrl={publicReceiverDirectUrl}
        fixedChurchCode={fixedChurchCode}
        fixedChurchReceiverUrl={fixedChurchReceiverUrl}
        publicFixedChurchReceiverUrl={publicFixedChurchReceiverUrl}
        isDevHost={isDevHost}
        publicUrlReachable={publicUrlReachable}
        onDownloadStandaloneHtml={downloadStandaloneTelaoFile}
        onRetryCloudSync={() => void retryCloudSync()}
        onRegenerateCode={regenerateCode}
        isBlackout={isBlackout}
        onToggleBlackout={() => setIsBlackout((prev) => !prev)}
        slideTheme={slideTheme}
        onChangeSlideTheme={handleChangeSlideTheme}
        customVerseSlide={customVerseSlide}
        onClearCustomVerseSlide={() => setCustomVerseSlide(null)}
        btSupported={bluetooth.isSupported}
        btStatus={bluetooth.status}
        btDeviceName={bluetooth.deviceName}
        onConnectBluetooth={() => bluetooth.connectDevice(false)}
        onDisconnectBluetooth={bluetooth.disconnectDevice}
        versesPerScreen={versesPerScreen}
        activeFontScale={activeSlideFontScale}
        onAdjustActiveFontScale={handleAdjustActiveFontScale}
        onOpenSlideStyleModal={() => setSlideStyleModalIndex(currentTopicIndex)}
        audioState={projectionAudioState}
        onToggleAudioPlay={handleToggleAudioPlay}
        onAdjustAudioVolume={handleAdjustAudioVolume}
        onSetAudioVolume={handleSetAudioVolume}
        onToggleAudioLoop={handleToggleAudioLoop}
        onQuickUploadAudio={handleQuickUploadPresentationAudio}
        transmissionTarget={transmissionTarget}
        fixedRoomOccupancy={fixedRoomOccupancy}
        onStartFixedTransmission={() =>
          void handleRequestFixedTransmission({ enterPulpitOnSuccess: false })
        }
        onStartCodeTransmission={() => startCodeTransmission()}
        onStopTransmission={stopTransmission}
      />

      <PresentationLaunchModal
        isOpen={launchModalState !== null}
        mode={launchModalState?.mode || 'choose'}
        sermon={launchModalState?.sermon || activeSermon}
        conflict={launchModalState?.conflict || null}
        fixedRoomOccupancy={fixedRoomOccupancy}
        allowSkipTelao={Boolean(launchModalState?.enterPulpitAfter)}
        onChooseFixed={() =>
          handleRequestFixedTransmission({
            enterPulpitOnSuccess: Boolean(launchModalState?.enterPulpitAfter),
            targetSermon: launchModalState?.sermon,
          })
        }
        onConfirmFixedTakeover={() =>
          handleRequestFixedTransmission({
            enterPulpitOnSuccess: Boolean(launchModalState?.enterPulpitAfter),
            targetSermon: launchModalState?.sermon,
            forceTakeover: true,
          })
        }
        onChooseCode={() =>
          handleConfirmCodeTransmission(
            Boolean(launchModalState?.enterPulpitAfter),
            launchModalState?.sermon
          )
        }
        onChooseNone={() => {
          const enterAfter = Boolean(launchModalState?.enterPulpitAfter);
          const target = launchModalState?.sermon;
          setLaunchModalState(null);
          if (enterAfter) {
            if (target) {
              setActiveSermonId(target.id);
              setTotalSeconds((target.targetTotalMinutes || 35) * 60);
              setCurrentTopicIndex(0);
            }
            setIsPulpitActive(true);
          }
        }}
        onBackToChoose={
          launchModalState?.enterPulpitAfter
            ? () =>
                setLaunchModalState((prev) =>
                  prev ? { ...prev, mode: 'choose', conflict: null } : null
                )
            : undefined
        }
        onCancel={() => setLaunchModalState(null)}
      />

      {activeSermon && (
        <SlideStyleModal
          isOpen={slideStyleModalIndex !== null}
          onClose={() => setSlideStyleModalIndex(null)}
          sermon={activeSermon}
          initialTopicIndex={slideStyleModalIndex ?? currentTopicIndex}
          slideTheme={slideTheme}
          onUpdateSermon={handleUpdateSermon}
          backgroundAssets={backgroundAssets}
          onAddBackgroundAssets={handleAddBackgroundAssets}
          onRenameBackgroundAsset={handleRenameBackgroundAsset}
          onDeleteBackgroundAsset={handleDeleteBackgroundAsset}
        />
      )}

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
        onImportComplete={(importedSermon) => {
          handleApplyFlourishOutline(importedSermon);
        }}
        onImportAndOpenAiWizard={handleImportAndOpenAiWizard}
      />

      <DuplicateSermonModal
        isOpen={Boolean(pendingDuplicateSermon)}
        match={pendingDuplicateSermon?.match || null}
        incomingTitle={pendingDuplicateSermon?.sermon.title || ''}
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
        onProjectVerse={handleProjectBibleVerse}
        versesPerScreen={versesPerScreen}
        onChangeVersesPerScreen={setVersesPerScreen}
        onInsertVerseToSermon={(verse) => {
          if (activeSermon && activeSermon.topics[currentTopicIndex]) {
            handleUpdateTopicScripture(
              activeSermon.topics[currentTopicIndex].id,
              `${verse.book} ${verse.chapter}:${verse.verse}`,
              verse.text
            );
          }
          setIsBibleDrawerOpen(false);
        }}
      />

      <DriveConfirmModal
        action={pendingDriveConfirmAction}
        isBusy={isSyncingDrive}
        onCancel={() => {
          if (!isSyncingDrive) setPendingDriveConfirmAction(null);
        }}
        onConfirm={() => void handleExecuteConfirmedDriveAction()}
      />

      {/* Full-Screen Stock Loading Screen when signing in */}
      {isInitialStockLoading && (
        <div
          role="status"
          data-testid="initial-stock-loading-screen"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FAF8F4] dark:bg-[#070A10] p-6 text-center select-none"
        >
          <div className="relative mb-6">
            <div className="w-20 h-20 rounded-2xl bg-[#F5B700] text-stone-950 flex items-center justify-center shadow-lg font-display text-3xl font-black">
              Y
            </div>
            {!initialStockError && (
              <div className="absolute -inset-2 rounded-3xl border-2 border-[#F5B700]/30 border-t-[#F5B700] animate-spin" />
            )}
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-stone-900 dark:text-white mb-2">
            {initialStockError
              ? 'Conexão necessária para carregar o estoque'
              : 'Carregando seu estoque de mensagens...'}
          </h2>
          <p className="text-sm text-stone-600 dark:text-slate-400 max-w-md mb-5">
            {initialStockError ||
              'Conectando ao estoque central na nuvem para buscar todas as suas pregações salvas.'}
          </p>
          {initialStockError ? (
            <div className="flex flex-wrap items-center justify-center gap-3">
              {googleUser && (
                <button
                  type="button"
                  onClick={() => void loadCloudStock(googleUser, true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-5 py-2.5 text-xs font-bold text-stone-950 shadow-sm cursor-pointer"
                >
                  <span>Tentar Novamente</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsInitialStockLoading(false);
                  setInitialStockError(null);
                  setHasDismissedLoginGate(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-4 py-2.5 text-xs font-semibold text-stone-700 dark:text-slate-200 cursor-pointer"
              >
                <span>Continuar em Modo Offline</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-mono text-[#B8860B] dark:text-[#F5B700] bg-amber-50 dark:bg-amber-500/10 px-4 py-2 rounded-full border border-amber-500/20">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Aguarde até concluir todas as mensagens...</span>
            </div>
          )}
        </div>
      )}

      {/* Fresh Install Login Gate */}
      {showLoginGate && (
        <div
          role="dialog"
          data-testid="fresh-install-login-gate"
          className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#EFECE4]/95 dark:bg-[#070A10]/95 backdrop-blur-sm p-3 sm:p-4 text-center overflow-y-auto"
        >
          <div className="max-w-md w-full max-h-[94vh] overflow-y-auto bg-white dark:bg-[#111722] rounded-3xl p-6 sm:p-7 border border-[#E5E0D5] dark:border-slate-800 shadow-2xl space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#F5B700] text-stone-950 flex items-center justify-center mx-auto font-display text-2xl font-black shadow-md">
              Y
            </div>
            <div className="space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-[0.16em] text-[#B8860B] dark:text-[#F5B700]">
                YESHUA
              </span>
              <h1 className="font-display text-xl sm:text-2xl font-black text-stone-900 dark:text-white">
                Estoque de Mensagens
              </h1>
              <p className="text-xs text-stone-600 dark:text-slate-400">
                Entre com seu e-mail e senha ou conta Google para acessar suas pregações e arquivos sincronizados.
              </p>
            </div>

            {authNotice && (
              <div className="p-3 text-xs rounded-xl bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 text-left">
                {authNotice}
              </div>
            )}

            <EmailPasswordAuthForm
              variant="gate"
              isBusy={isSigningInGoogle}
              onSignInEmailPassword={handleSignInEmailPassword}
              onSignUpEmailPassword={handleSignUpEmailPassword}
              onSendPasswordReset={handleSendPasswordReset}
            />

            <div className="flex items-center gap-3 text-[11px] text-stone-400 dark:text-slate-500">
              <div className="h-px flex-1 bg-[#E5E0D5] dark:bg-slate-800" />
              <span>ou</span>
              <div className="h-px flex-1 bg-[#E5E0D5] dark:bg-slate-800" />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={isSigningInGoogle}
                onClick={handleSignInGoogle}
                className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 hover:border-[#F5B700] text-stone-800 dark:text-slate-100 font-bold text-xs shadow-2xs transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
              >
                {isSigningInGoogle ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                )}
                <span>{isSigningInGoogle ? 'Conectando...' : 'Entrar com Conta Google'}</span>
              </button>

              <button
                type="button"
                data-testid="login-gate-offline-btn"
                onClick={() => {
                  setHasDismissedLoginGate(true);
                  try {
                    localStorage.setItem('ide_app_dismissed_login', 'true');
                  } catch {}
                }}
                className="w-full py-2 px-4 text-xs font-semibold text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                Continuar sem conta (Modo Offline)
              </button>
            </div>
          </div>
        </div>
      )}

      <ExitAppConfirmModal
        isOpen={isExitConfirmOpen}
        onStay={() => {
          setIsExitConfirmOpen(false);
          armSingleHistoryGuard();
        }}
        onConfirmExit={handleConfirmExitApp}
      />

      {exitFallbackNotice && (
        <div
          role="status"
          data-testid="exit-app-fallback-notice"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[85] max-w-md w-[calc(100%-2rem)] rounded-2xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] px-4 py-3 shadow-xl flex items-start gap-3"
        >
          <Power className="w-4 h-4 text-[#D99B00] shrink-0 mt-0.5" />
          <p className="text-xs text-stone-700 dark:text-slate-200 leading-relaxed flex-1">
            {exitFallbackNotice}
          </p>
          <button
            type="button"
            onClick={() => setExitFallbackNotice(null)}
            aria-label="Fechar aviso"
            className="text-stone-400 hover:text-stone-700 dark:hover:text-white p-0.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
