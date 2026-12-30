import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  BookOpen,
  Presentation,
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Settings,
  Eye,
  EyeOff,
  Tv,
  Sun,
  Moon,
  Check,
  X,
  Music,
  Repeat,
  Minus,
  Plus,
  Copy,
  Zap,
  Lock,
} from 'lucide-react';
import {
  BibleVerse,
  BibleVersion,
  CustomVerseSlide,
  ProjectionAudioState,
  Sermon,
  SermonTopic,
  VersesPerTelaoScreen,
} from '../types';
import type { TransmissionTarget } from '../utils/projectionSessionRules';
import {
  buildAudioStateFromTrack,
  clampAudioVolume,
  findAudioTrackIndex,
  formatAudioVolumePercent,
  getSermonAudioTracks,
} from '../utils/audioSync';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';
import { BIBLE_VERSIONS, parseScriptureReference } from '../data/bibleData';
import { computeTimerStatus, getPhaseVisualConfig } from '../utils/timerLogic';
import { fetchBibleChapter } from '../utils/bibleClient';
import {
  collectOutlineVerses,
  OutlineVerseItem,
  outlineVerseToBibleVerse,
  parseRichInlineStyledRuns,
  stripOuterQuotes,
} from '../utils/sermonFormatting';
import {
  buildVerseChunksFromChapterVerses,
  clampVersesPerScreen,
  paginateRawScriptureText,
  VerseScreenChunk,
} from '../utils/versePagination';
import { BibleDrawer } from './BibleDrawer';
import { SlideCanvas } from './SlideCanvas';
import type { QuickBibleStep } from '../utils/quickBibleNav';
import {
  isOutlineOnlyMode,
  loadPulpitPrefs,
  PULPIT_PREFS_STORAGE_KEY,
  type PulpitPresentationPrefs,
  serializePulpitPrefs,
  setOutlineOnlyMode,
  updatePulpitPref,
} from '../utils/pulpitPreferences';
import type { BibleBannerItem } from '../utils/bibleBanners';

interface PulpitViewProps {
  sermon: Sermon;
  currentTopicIndex: number;
  onSelectTopicIndex: (index: number) => void;
  onExitPulpit: () => void;
  elapsedSeconds: number;
  totalSeconds: number;
  isRunning: boolean;
  onTogglePlay: () => void;
  onResetTimer: () => void;
  onAddMinutes: (minutes: number) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenProjection: () => void;
  onOpenSlideFullscreen?: () => void;
  onUpdateTopicScripture?: (topicId: string, scriptureRef: string, scriptureText: string) => void;
  bibleVersion?: BibleVersion;
  onChangeBibleVersion?: (version: BibleVersion) => void;
  highlightedVerses?: Record<string, string>;
  onToggleBibleHighlight?: (book: string, chapter: number, verse: number) => void;
  pairingCode?: string;
  connectedDisplays?: number;
  isBlackout?: boolean;
  onToggleBlackout?: () => void;
  onProjectVerse?: (verse: BibleVerse) => void;
  customVerseSlide?: CustomVerseSlide | null;
  onClearCustomVerseSlide?: () => void;
  btDeviceName?: string | null;
  versesPerScreen?: VersesPerTelaoScreen;
  onChangeVersesPerScreen?: (count: VersesPerTelaoScreen) => void;
  audioState?: ProjectionAudioState | null;
  onToggleAudioPlay?: (trackIndex?: number) => void;
  onAdjustAudioVolume?: (delta: number) => void;
  onSetAudioVolume?: (volume: number) => void;
  onToggleAudioLoop?: () => void;
  transmissionTarget?: TransmissionTarget;
  onStartFixedTransmission?: () => void;
  onStartCodeTransmission?: () => void;
  onStopTransmission?: () => void;
  presentationPrefs?: PulpitPresentationPrefs;
  onChangePresentationPrefs?: (next: PulpitPresentationPrefs) => void;
  bibleProjectionFontScale?: number;
  onChangeBibleProjectionFontScale?: (scale: number) => void;
  onStepBibleProjectionFontScale?: (delta: number) => void;
  activeBibleBanner?: BibleBannerItem | null;
}

function renderEditorialLine(text: string, isDark: boolean): React.ReactNode {
  const runs = parseRichInlineStyledRuns(text);
  return runs.map((run, i) => {
    const cls = [
      run.bold ? (isDark ? 'font-bold text-white' : 'font-bold text-stone-950') : '',
      run.underline
        ? isDark
          ? 'underline decoration-amber-400/80 decoration-2 underline-offset-4'
          : 'underline decoration-stone-800 decoration-2 underline-offset-4'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    if (run.highlight) {
      return (
        <mark
          key={i}
          className={`${
            isDark
              ? 'bg-amber-400/90 text-slate-950 px-1 py-0.5 rounded-[2px] font-semibold'
              : 'bg-[#FEF000] text-stone-950 px-1 py-0.5 rounded-[2px] font-semibold'
          } ${cls}`.trim()}
        >
          {run.content}
        </mark>
      );
    }
    if (cls) {
      return (
        <span key={i} className={cls}>
          {run.content}
        </span>
      );
    }
    return <React.Fragment key={i}>{run.content}</React.Fragment>;
  });
}

function formatLocalClockParts(date: Date): { hours: string; minutes: string } {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return { hours, minutes };
}

export const PulpitView: React.FC<PulpitViewProps> = ({
  sermon,
  currentTopicIndex,
  onSelectTopicIndex,
  onExitPulpit,
  elapsedSeconds,
  totalSeconds,
  isRunning,
  onTogglePlay,
  onResetTimer,
  onAddMinutes,
  soundEnabled,
  onToggleSound,
  onOpenProjection,
  onOpenSlideFullscreen,
  onUpdateTopicScripture,
  bibleVersion = 'NVI',
  onChangeBibleVersion,
  highlightedVerses,
  onToggleBibleHighlight,
  pairingCode,
  connectedDisplays = 0,
  isBlackout = false,
  onToggleBlackout,
  onProjectVerse,
  customVerseSlide = null,
  onClearCustomVerseSlide,
  btDeviceName = null,
  versesPerScreen: propVersesPerScreen,
  onChangeVersesPerScreen,
  audioState = null,
  onToggleAudioPlay,
  onAdjustAudioVolume,
  onSetAudioVolume,
  onToggleAudioLoop,
  transmissionTarget = 'none',
  onStartFixedTransmission,
  onStartCodeTransmission,
  onStopTransmission,
  presentationPrefs: propPresentationPrefs,
  onChangePresentationPrefs,
  bibleProjectionFontScale,
  onChangeBibleProjectionFontScale,
  onStepBibleProjectionFontScale,
  activeBibleBanner = null,
}) => {
  const [pulpitTheme, setPulpitTheme] = useState<'paper' | 'dark'>('paper');
  const [fontSizeLevel, setFontSizeLevel] = useState<'normal' | 'large' | 'huge'>('normal');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isBibleFooterOpen, setIsBibleFooterOpen] = useState(false);
  const [selectedFooterVerseId, setSelectedFooterVerseId] = useState<string | null>(null);
  const [isBibleDrawerOpen, setIsBibleDrawerOpen] = useState(false);
  const [bibleDrawerInitialStep, setBibleDrawerInitialStep] = useState<QuickBibleStep>('closed');
  const [bibleTarget, setBibleTarget] = useState<{ book: string; chapter: number; verse?: number }>({
    book: 'Romanos',
    chapter: 8,
    verse: 28,
  });
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [resolvedVerseTexts, setResolvedVerseTexts] = useState<Record<string, string>>({});
  const [chapterVersesCache, setChapterVersesCache] = useState<Record<string, BibleVerse[]>>({});
  const [internalVersesPerScreen, setInternalVersesPerScreen] = useState<VersesPerTelaoScreen>(() => {
    try {
      return clampVersesPerScreen(localStorage.getItem('ide_app_verses_per_screen'));
    } catch {
      return 2;
    }
  });
  const [activeChunkIndex, setActiveChunkIndex] = useState(0);
  const [isTopSlidePanelCollapsed, setIsTopSlidePanelCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ide_app_pulpit_top_panel_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleTopSlidePanel = () => {
    setIsTopSlidePanelCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ide_app_pulpit_top_panel_collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };
  const [internalPresentationPrefs, setInternalPresentationPrefs] =
    useState<PulpitPresentationPrefs>(() => {
      try {
        return loadPulpitPrefs(localStorage.getItem(PULPIT_PREFS_STORAGE_KEY));
      } catch {
        return loadPulpitPrefs(null);
      }
    });
  const activePresentationPrefs = propPresentationPrefs ?? internalPresentationPrefs;
  const outlineOnlyActive = isOutlineOnlyMode(activePresentationPrefs);

  const handleChangePresentationPrefs = (next: PulpitPresentationPrefs) => {
    if (!propPresentationPrefs) {
      setInternalPresentationPrefs(next);
      try {
        localStorage.setItem(PULPIT_PREFS_STORAGE_KEY, serializePulpitPrefs(next));
      } catch {}
    }
    onChangePresentationPrefs?.(next);
  };

  useEffect(() => {
    if (!activePresentationPrefs.showBibleControls) {
      if (isBibleFooterOpenRef.current) {
        isBibleFooterOpenRef.current = false;
        setIsBibleFooterOpen(false);
      }
      if (isBibleDrawerOpen) {
        setIsBibleDrawerOpen(false);
      }
    }
  }, [activePresentationPrefs.showBibleControls, isBibleDrawerOpen]);

  const settingsRef = useRef<HTMLDivElement>(null);
  const isBibleFooterOpenRef = useRef(false);
  const projectRequestSeqRef = useRef(0);

  const activeVersesPerScreen: VersesPerTelaoScreen = clampVersesPerScreen(
    propVersesPerScreen ?? internalVersesPerScreen
  );
  const isDark = pulpitTheme === 'dark';
  const sermonAudioTracks = useMemo(
    () => getSermonAudioTracks(sermon),
    [sermon]
  );
  const effectiveAudio: ProjectionAudioState | null =
    audioState ?? buildAudioStateFromTrack(sermonAudioTracks[0] ?? sermon.audioTrack);
  const activeAudioTrackIndex = findAudioTrackIndex(sermonAudioTracks, effectiveAudio?.url);
  const isLastTopic = currentTopicIndex >= Math.max(0, sermon.topics.length - 1);

  // Live clock update (HH MM shown in header pill)
  useEffect(() => {
    const id = setInterval(() => setNowClock(new Date()), 15000);
    return () => clearInterval(id);
  }, []);

  useBackButtonHandler(isBibleDrawerOpen, () => setIsBibleDrawerOpen(false));
  useBackButtonHandler(isSettingsOpen, () => setIsSettingsOpen(false));

  // Close settings popover on outside click
  useEffect(() => {
    if (!isSettingsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setIsSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSettingsOpen]);

  const status = computeTimerStatus(elapsedSeconds, totalSeconds);
  const visual = getPhaseVisualConfig(status.phase);
  const clock = formatLocalClockParts(nowClock);

  const activeTopic: SermonTopic = sermon.topics[currentTopicIndex] ||
    sermon.topics[0] || {
      id: `top-fallback-${sermon.id}`,
      order: 1,
      title: sermon.title || '1. MENSAGEM',
      scriptureReference: sermon.mainPassage || undefined,
      targetMinutes: sermon.targetTotalMinutes || 15,
      notes: [sermon.theme || 'Esboço em preparação.'],
    };
  const nextTopic: SermonTopic | undefined = sermon.topics[currentTopicIndex + 1];

  const outlineVerses = useMemo(
    () => collectOutlineVerses(sermon, currentTopicIndex, bibleVersion).filter(v => v.topicIndex === currentTopicIndex),
    [sermon, currentTopicIndex, bibleVersion]
  );

  // Resolve canonical Scripture text and individual BibleVerse[] from the 66-book Bible API
  const resolveCanonicalText = async (
    item: OutlineVerseItem,
    targetVersion: BibleVersion = bibleVersion
  ): Promise<{ text: string; verses: BibleVerse[] }> => {
    const cacheKey = `${targetVersion}:${item.reference}`;
    if (resolvedVerseTexts[cacheKey] && chapterVersesCache[cacheKey]?.length) {
      return {
        text: resolvedVerseTexts[cacheKey],
        verses: chapterVersesCache[cacheKey],
      };
    }

    const parsed = parseScriptureReference(item.reference);
    if (!parsed) return { text: item.text, verses: [] };

    try {
      const chapterRes = await fetchBibleChapter(targetVersion, parsed.book.name, parsed.chapter);
      const matching = parsed.verseStart
        ? chapterRes.verses.filter(
            (v) => v.verse >= parsed.verseStart! && v.verse <= (parsed.verseEnd || parsed.verseStart!)
          )
        : chapterRes.verses;
      if (matching.length > 0) {
        const joined = matching.map((v) => v.text).join(' ');
        setResolvedVerseTexts((prev) => ({ ...prev, [cacheKey]: joined }));
        setChapterVersesCache((prev) => ({ ...prev, [cacheKey]: matching }));
        return { text: joined, verses: matching };
      }
    } catch {
      // Fallback to outline-stored text
    }
    return { text: item.text, verses: [] };
  };

  // Pre-hydrate primary footer verse for active topic + hydrate all outline verses when footer opens
  useEffect(() => {
    if (outlineVerses.length === 0) return;
    let cancelled = false;
    const targets = isBibleFooterOpen ? outlineVerses : outlineVerses.slice(0, 1);
    (async () => {
      for (const item of targets) {
        if (cancelled) break;
        const cacheKey = `${bibleVersion}:${item.reference}`;
        if (!resolvedVerseTexts[cacheKey] || !chapterVersesCache[cacheKey]) {
          await resolveCanonicalText(item, bibleVersion);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isBibleFooterOpen, bibleVersion, outlineVerses]);

  const activeFooterVerseItem =
    outlineVerses.find((v) => v.id === selectedFooterVerseId) || outlineVerses[0];

  const activeFooterCacheKey = activeFooterVerseItem
    ? `${bibleVersion}:${activeFooterVerseItem.reference}`
    : '';
  const activeFooterChapterVerses = activeFooterCacheKey
    ? chapterVersesCache[activeFooterCacheKey]
    : undefined;

  const activeChunks: VerseScreenChunk[] = useMemo(() => {
    if (!activeFooterVerseItem) return [];
    if (activeFooterChapterVerses && activeFooterChapterVerses.length > 0) {
      return buildVerseChunksFromChapterVerses(
        activeFooterChapterVerses,
        activeVersesPerScreen,
        activeFooterVerseItem.reference
      );
    }
    const rawText =
      (activeFooterCacheKey && resolvedVerseTexts[activeFooterCacheKey]) ||
      activeFooterVerseItem.text ||
      '';
    if (!rawText || rawText.startsWith('Leitura bíblica')) return [];
    return paginateRawScriptureText(
      rawText,
      activeVersesPerScreen,
      activeFooterVerseItem.reference
    );
  }, [
    activeFooterVerseItem,
    activeFooterChapterVerses,
    activeFooterCacheKey,
    resolvedVerseTexts,
    activeVersesPerScreen,
  ]);

  const safeChunkIndex =
    activeChunks.length > 0
      ? Math.min(Math.max(0, activeChunkIndex), activeChunks.length - 1)
      : 0;
  const currentChunk: VerseScreenChunk | null = activeChunks[safeChunkIndex] || null;

  const projectChunkToTelao = (
    item: OutlineVerseItem,
    chunk: VerseScreenChunk,
    targetVersion: BibleVersion = bibleVersion
  ) => {
    if (!onProjectVerse) return;
    const baseVerse = outlineVerseToBibleVerse(item);
    onProjectVerse({
      ...baseVerse,
      version: targetVersion,
      reference: chunk.reference || item.reference,
      text: chunk.text,
      verse: chunk.startVerse || baseVerse.verse,
    });
  };

  const projectOutlineItemToTelao = async (
    item: OutlineVerseItem,
    targetVersion: BibleVersion = bibleVersion,
    chunkIndex = 0,
    perScreenOverride?: VersesPerTelaoScreen
  ) => {
    if (!onProjectVerse) return;
    const seq = ++projectRequestSeqRef.current;
    const step = clampVersesPerScreen(perScreenOverride ?? activeVersesPerScreen);
    setSelectedFooterVerseId(item.id);

    const baseVerse = outlineVerseToBibleVerse(item);
    const cacheKey = `${targetVersion}:${item.reference}`;
    const cachedVerses = chapterVersesCache[cacheKey];
    const cachedText = resolvedVerseTexts[cacheKey];

    if (cachedVerses && cachedVerses.length > 0) {
      const chunks = buildVerseChunksFromChapterVerses(cachedVerses, step, item.reference);
      const clampedIdx = Math.min(Math.max(0, chunkIndex), Math.max(0, chunks.length - 1));
      setActiveChunkIndex(clampedIdx);
      if (chunks[clampedIdx]) {
        projectChunkToTelao(item, chunks[clampedIdx], targetVersion);
      }
      return;
    }

    const hasUsableFallback =
      Boolean(item.text) && !item.text.startsWith('Leitura bíblica');
    const immediateText = cachedText || (hasUsableFallback ? item.text : '');

    if (immediateText) {
      const immediateChunks = paginateRawScriptureText(immediateText, step, item.reference);
      const clampedIdx = Math.min(Math.max(0, chunkIndex), Math.max(0, immediateChunks.length - 1));
      setActiveChunkIndex(clampedIdx);
      if (immediateChunks[clampedIdx]) {
        projectChunkToTelao(item, immediateChunks[clampedIdx], targetVersion);
      } else {
        onProjectVerse({
          ...baseVerse,
          version: targetVersion,
          text: immediateText,
        });
      }
    }

    const resolved = await resolveCanonicalText(item, targetVersion);
    if (projectRequestSeqRef.current !== seq) {
      return;
    }
    if (resolved.verses.length > 0) {
      const chunks = buildVerseChunksFromChapterVerses(resolved.verses, step, item.reference);
      const clampedIdx = Math.min(Math.max(0, chunkIndex), Math.max(0, chunks.length - 1));
      setActiveChunkIndex(clampedIdx);
      if (chunks[clampedIdx]) {
        projectChunkToTelao(item, chunks[clampedIdx], targetVersion);
      }
    } else if (resolved.text) {
      const chunks = paginateRawScriptureText(resolved.text, step, item.reference);
      const clampedIdx = Math.min(Math.max(0, chunkIndex), Math.max(0, chunks.length - 1));
      setActiveChunkIndex(clampedIdx);
      if (chunks[clampedIdx]) {
        projectChunkToTelao(item, chunks[clampedIdx], targetVersion);
      } else {
        onProjectVerse({
          ...baseVerse,
          version: targetVersion,
          text: resolved.text,
        });
      }
    } else if (!immediateText) {
      onProjectVerse({
        ...baseVerse,
        version: targetVersion,
        text: baseVerse.text,
      });
    }
  };

  const handleSelectVersesPerScreen = (nextCount: VersesPerTelaoScreen) => {
    const clean = clampVersesPerScreen(nextCount);
    setInternalVersesPerScreen(clean);
    try {
      localStorage.setItem('ide_app_verses_per_screen', String(clean));
    } catch {}
    onChangeVersesPerScreen?.(clean);

    if (activeFooterVerseItem) {
      const currentStart = currentChunk?.startVerse;
      let nextIdx = 0;
      if (activeFooterChapterVerses && activeFooterChapterVerses.length > 0) {
        const nextChunks = buildVerseChunksFromChapterVerses(
          activeFooterChapterVerses,
          clean,
          activeFooterVerseItem.reference
        );
        if (currentStart) {
          const found = nextChunks.findIndex(
            (c) =>
              c.startVerse !== undefined &&
              c.endVerse !== undefined &&
              currentStart >= c.startVerse &&
              currentStart <= c.endVerse
          );
          if (found >= 0) nextIdx = found;
        }
        setActiveChunkIndex(nextIdx);
        if (isBibleFooterOpenRef.current || customVerseSlide) {
          void projectOutlineItemToTelao(activeFooterVerseItem, bibleVersion, nextIdx, clean);
        }
      } else {
        setActiveChunkIndex(0);
        if (isBibleFooterOpenRef.current || customVerseSlide) {
          void projectOutlineItemToTelao(activeFooterVerseItem, bibleVersion, 0, clean);
        }
      }
    }
  };

  const handleStepVerseChunk = (delta: -1 | 1) => {
    if (!activeFooterVerseItem) return;
    setSelectedFooterVerseId(activeFooterVerseItem.id);

    if (activeChunks.length === 0) {
      void projectOutlineItemToTelao(activeFooterVerseItem, bibleVersion, 0);
      return;
    }

    // If nothing projected yet and user hits next (>), project first chunk immediately, else step
    const baseIdx = customVerseSlide ? safeChunkIndex : delta > 0 ? -1 : 1;
    const nextIdx = Math.min(activeChunks.length - 1, Math.max(0, baseIdx + delta));
    setActiveChunkIndex(nextIdx);
    projectChunkToTelao(activeFooterVerseItem, activeChunks[nextIdx], bibleVersion);
  };

  const selectTopicIndexSafe = (nextIdx: number) => {
    onSelectTopicIndex(nextIdx);
    setActiveChunkIndex(0);
    const nextVerses = collectOutlineVerses(sermon, nextIdx, bibleVersion);
    if (isBibleFooterOpenRef.current && nextVerses.length > 0) {
      void projectOutlineItemToTelao(nextVerses[0], bibleVersion, 0);
    } else {
      setSelectedFooterVerseId(null);
    }
  };

  // Keyboard navigation between topics
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isBibleDrawerOpen) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (currentTopicIndex < sermon.topics.length - 1) {
          selectTopicIndexSafe(currentTopicIndex + 1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (currentTopicIndex > 0) {
          selectTopicIndexSafe(currentTopicIndex - 1);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentTopicIndex, sermon, bibleVersion, isBibleDrawerOpen]);

  // Opening the bottom Bible sheet automatically updates the Telão to the selected passage (1 or 2 verses);
  // closing it automatically returns the Telão back to the active sermon topic slide.
  const handleToggleBibleFooter = () => {
    const nextOpen = !isBibleFooterOpen;
    isBibleFooterOpenRef.current = nextOpen;
    setIsBibleFooterOpen(nextOpen);

    if (nextOpen) {
      const selectedItem = activeFooterVerseItem || outlineVerses[0];
      if (selectedItem) {
        void projectOutlineItemToTelao(selectedItem, bibleVersion, safeChunkIndex);
      }
    } else {
      projectRequestSeqRef.current += 1;
      setSelectedFooterVerseId(null);
      setActiveChunkIndex(0);
      onClearCustomVerseSlide?.();
    }
  };

  const handleFooterBibleVersionChange = (nextVersion: BibleVersion) => {
    onChangeBibleVersion?.(nextVersion);
    if ((isBibleFooterOpenRef.current || customVerseSlide) && outlineVerses.length > 0) {
      const currentProjected = activeFooterVerseItem || outlineVerses[0];
      if (currentProjected) {
        void projectOutlineItemToTelao(currentProjected, nextVersion, safeChunkIndex);
      }
    }
  };

  const openBibleDrawerAt = (scriptureRef?: string) => {
    setBibleDrawerInitialStep('closed');
    if (!scriptureRef) {
      setBibleTarget({ book: 'Romanos', chapter: 8, verse: 28 });
      setIsBibleDrawerOpen(true);
      return;
    }
    const parsed = parseScriptureReference(scriptureRef);
    if (parsed) {
      setBibleTarget({
        book: parsed.book.name,
        chapter: parsed.chapter,
        verse: parsed.verseStart,
      });
    } else {
      setBibleTarget({ book: 'Romanos', chapter: 8, verse: 28 });
    }
    setIsBibleDrawerOpen(true);
  };

  const openQuickBiblePicker = () => {
    const targetRef = customVerseSlide?.reference || activeFooterVerseItem?.reference;
    const parsed = targetRef ? parseScriptureReference(targetRef) : null;
    if (parsed) {
      setBibleTarget({
        book: parsed.book.name,
        chapter: parsed.chapter,
        verse: parsed.verseStart,
      });
    }
    setBibleDrawerInitialStep('books');
    setIsBibleDrawerOpen(true);
  };

  const handleInsertVerse = (verse: BibleVerse) => {
    if (onUpdateTopicScripture && activeTopic) {
      const ref = `${verse.book} ${verse.chapter}:${verse.verse}`;
      onUpdateTopicScripture(activeTopic.id, ref, verse.text);
    }
    setIsBibleDrawerOpen(false);
  };

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullScreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      setIsFullScreen(false);
    }
  };

  const primaryFooterVerse = outlineVerses[0];
  const primaryFooterSnippet =
    (primaryFooterVerse &&
      (resolvedVerseTexts[`${bibleVersion}:${primaryFooterVerse.reference}`] ||
        primaryFooterVerse.text)) ||
    activeTopic.scriptureText ||
    'Toque para ver os versículos do esboço e projetar no Telão';

  const notes = activeTopic.notes || [];
  const leadNotes = notes.length > 1 ? notes.slice(0, 1) : [];
  const bodyNotes = notes.length > 1 ? notes.slice(1) : notes;

  const proseSizeClass =
    fontSizeLevel === 'normal'
      ? 'text-[16px] sm:text-[17px]'
      : fontSizeLevel === 'large'
      ? 'text-[18px] sm:text-[19px]'
      : 'text-[20px] sm:text-[22px]';

  const timerPillColor = status.isExceeded
    ? isDark
      ? 'border-red-500 bg-red-950/60 text-red-400'
      : 'border-red-400 bg-red-50 text-red-700'
    : status.phase === 'warning'
    ? isDark
      ? 'border-amber-500/70 bg-amber-950/40 text-amber-300'
      : 'border-amber-400 bg-amber-50 text-amber-900'
    : isDark
    ? 'border-slate-700 bg-slate-900 text-slate-100'
    : 'border-[#EDE2C6] bg-[#FDF8EC] text-stone-900';

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors duration-300 ${
        isDark ? 'bg-[#070A0F] text-slate-100' : 'bg-[#FBF7EE] text-stone-900'
      } ${status.isExceeded ? 'animate-urgent-border' : ''}`}
    >
      {/* Top Minimalist Header matching reference photo */}
      <header
        className={`sticky top-0 z-30 border-b px-4 sm:px-8 py-2.5 backdrop-blur-md transition-colors ${
          isDark
            ? 'border-slate-800 bg-[#0B0F17]/95'
            : 'border-[#EAE2D0] bg-[#FFFFFF]/95'
        }`}
      >
        <div className="mx-auto max-w-5xl flex items-center justify-between gap-3">
          {/* Left: Back arrow (always visible) */}
          <button
            type="button"
            data-testid="pulpit-exit-btn"
            onClick={onExitPulpit}
            aria-label="Voltar"
            title="Voltar (Sair do modo apresentação)"
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
              isDark
                ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                : 'text-stone-700 hover:bg-[#F5EFE0] hover:text-stone-950'
            }`}
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            {!activePresentationPrefs.showClockAndTimer && (
              <span>Voltar</span>
            )}
          </button>

          {/* Center: Clock Pill + Sermon Timer Pill (controlled by settings) */}
          {activePresentationPrefs.showClockAndTimer ? (
            <div data-testid="pulpit-clock-timer-group" className="flex items-center gap-2 sm:gap-2.5">
              {/* Local Clock Pill (HH MM) */}
              <div
                className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 font-mono text-xl sm:text-2xl font-bold tracking-wider tabular-nums shadow-xs ${
                  isDark
                    ? 'border-slate-700 bg-slate-900 text-slate-100'
                    : 'border-[#EDE2C6] bg-[#FDF8EC] text-stone-900'
                }`}
                title="Horário atual"
              >
                <span>{clock.hours}</span>
                <span className="opacity-70">{clock.minutes}</span>
              </div>

              {/* Timer Pill with inline Play/Pause */}
              <div
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-1.5 font-mono text-xl sm:text-2xl font-bold tracking-tight tabular-nums shadow-xs transition-colors ${timerPillColor}`}
              >
                <span data-testid="pulpit-timer-display">{status.displayFormatted}</span>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isRunning ? 'Pausar cronômetro' : 'Iniciar cronômetro'}
                  title={isRunning ? 'Pausar cronômetro' : 'Iniciar cronômetro'}
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-2 transition-transform active:scale-90 ${
                    isRunning
                      ? 'border-amber-500 bg-amber-500 text-slate-950'
                      : 'border-[#E5A93C] text-[#D4941F] hover:bg-[#E5A93C]/15'
                  }`}
                >
                  {isRunning ? (
                    <Pause className="w-3 h-3 fill-current" />
                  ) : (
                    <Play className="w-3 h-3 fill-current ml-0.5" />
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              {outlineOnlyActive && (
                <span
                  data-testid="pulpit-outline-only-badge"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                    isDark
                      ? 'border-slate-700 bg-slate-900/70 text-slate-300'
                      : 'border-[#EAE2D0] bg-[#FAF6EB] text-stone-600'
                  }`}
                >
                  <span>Somente Esboço</span>
                </span>
              )}
            </div>
          )}

          {/* Right: Discreet Telão badge + Quick MP3 Telão Pill + Settings Gear Popover */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {transmissionTarget === 'code' && pairingCode && (
              <button
                type="button"
                data-testid="pulpit-discreet-code"
                onClick={() => {
                  navigator.clipboard?.writeText(pairingCode);
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 1800);
                }}
                title="Código desta apresentação — toque para copiar"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-mono tabular-nums transition-colors ${
                  isDark
                    ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    : 'border-[#EAE2D0] bg-[#FAF6EB]/80 text-stone-500 hover:text-stone-800 hover:border-[#D9C79B]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connectedDisplays > 0 ? 'bg-emerald-500' : 'bg-amber-400/80'
                  }`}
                />
                <span>{pairingCode}</span>
                {copiedCode ? (
                  <Check className="w-2.5 h-2.5 text-emerald-500" />
                ) : (
                  <Copy className="w-2.5 h-2.5 opacity-60" />
                )}
              </button>
            )}

            {transmissionTarget === 'fixed' && (
              <button
                type="button"
                data-testid="pulpit-discreet-fixed"
                onClick={onOpenProjection}
                title="Conectado neste aparelho (1/1) — continua ativo ao trocar de palavra"
                className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                  isDark
                    ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                    : 'border-[#EAE2D0] bg-[#FAF6EB]/80 text-stone-500 hover:text-stone-800'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connectedDisplays > 0 ? 'bg-emerald-500' : 'bg-emerald-500/60'
                  }`}
                />
                <span>Telão Fixo · 1/1</span>
              </button>
            )}

            {effectiveAudio && onToggleAudioPlay && (
              <div
                className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-xs shadow-xs ${
                  effectiveAudio.isPlaying
                    ? isDark
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                      : 'border-emerald-500/50 bg-emerald-50 text-emerald-900'
                    : isDark
                    ? 'border-slate-700 bg-slate-900 text-slate-200'
                    : 'border-[#EAE2D0] bg-white text-stone-800'
                }`}
              >
                <button
                  type="button"
                  data-testid="pulpit-header-audio-play"
                  onClick={() => onToggleAudioPlay()}
                  title={
                    effectiveAudio.isPlaying
                      ? 'Pausar MP3 no Telão (mantém o slide atual)'
                      : 'Tocar MP3 no Telão mantendo o slide atual'
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-colors ${
                    effectiveAudio.isPlaying
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#F2C344] text-stone-950 hover:bg-[#E7B530]'
                  }`}
                >
                  {effectiveAudio.isPlaying ? (
                    <Pause className="w-3 h-3 fill-current" />
                  ) : (
                    <Play className="w-3 h-3 fill-current" />
                  )}
                  <span className="hidden sm:inline">
                    {sermonAudioTracks.length > 1
                      ? `MP3 ${Math.max(1, activeAudioTrackIndex + 1)}`
                      : 'MP3'}
                  </span>
                </button>
                {onAdjustAudioVolume && (
                  <div className="hidden sm:flex items-center gap-0.5 font-mono text-[10px] font-bold tabular-nums">
                    <button
                      type="button"
                      data-testid="pulpit-header-audio-vol-down"
                      onClick={() => onAdjustAudioVolume(-0.1)}
                      aria-label="Diminuir volume do MP3 no Telão"
                      className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="min-w-[30px] text-center">
                      {formatAudioVolumePercent(effectiveAudio.volume)}
                    </span>
                    <button
                      type="button"
                      data-testid="pulpit-header-audio-vol-up"
                      onClick={() => onAdjustAudioVolume(0.1)}
                      aria-label="Aumentar volume do MP3 no Telão"
                      className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {outlineOnlyActive && (
              <button
                type="button"
                data-testid="pulpit-restore-all-btn"
                onClick={() => handleChangePresentationPrefs(setOutlineOnlyMode(false))}
                className={`inline-flex h-9 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold transition-colors ${
                  isDark
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-[#E2D3B0] bg-[#FBF4E2] text-[#8C6413] hover:bg-[#F3E5C2]'
                }`}
              >
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Mostrar controles</span>
              </button>
            )}

            <div className="relative" ref={settingsRef}>
              <button
                type="button"
                data-testid="pulpit-settings-btn"
                onClick={() => setIsSettingsOpen((prev) => !prev)}
                aria-label="Configurações do púlpito"
                aria-expanded={isSettingsOpen}
                title="Configurações do púlpito e telão"
                className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                  isDark
                    ? 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                    : 'border-[#EAE2D0] bg-white text-stone-600 hover:bg-[#F8F3E6] hover:text-stone-900'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>

            {isSettingsOpen && (
              <div
                className={`absolute right-0 mt-2 w-72 rounded-2xl border p-4 shadow-2xl z-40 space-y-4 ${
                  isDark
                    ? 'border-slate-700 bg-[#0F1420] text-slate-100'
                    : 'border-[#E6DEC9] bg-white text-stone-900'
                }`}
              >
                <div className="flex items-center justify-between border-b pb-2.5 border-current/10">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Controles do Púlpito
                  </span>
                  <span className={`text-[11px] font-mono ${visual.badgeText}`}>
                    {visual.label}
                  </span>
                </div>

                {/* Modo Apresentação (ON / OFF visibility toggles — Esboço is permanent) */}
                <div
                  data-testid="pulpit-settings-presentation-mode"
                  className={`space-y-2 rounded-xl border p-2.5 ${
                    isDark ? 'border-slate-800 bg-slate-900/60' : 'border-[#EAE2D0] bg-[#FAF6EB]/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                      Modo Apresentação
                    </span>
                    <button
                      type="button"
                      data-testid="pulpit-pref-outline-only-btn"
                      onClick={() =>
                        handleChangePresentationPrefs(setOutlineOnlyMode(!outlineOnlyActive))
                      }
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition-colors ${
                        outlineOnlyActive
                          ? 'bg-amber-500 text-slate-950'
                          : isDark
                          ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                          : 'bg-white border border-[#DED2B3] text-stone-700 hover:bg-amber-50'
                      }`}
                    >
                      {outlineOnlyActive ? 'Mostrar tudo' : 'Somente esboço'}
                    </button>
                  </div>

                  {(
                    [
                      { key: 'showClockAndTimer', label: 'Relógio e Cronômetro', testId: 'pulpit-pref-clock' },
                      { key: 'showSlidePanel', label: 'Slide', testId: 'pulpit-pref-slide' },
                      { key: 'showBibleControls', label: 'Opção da Bíblia', testId: 'pulpit-pref-bible' },
                    ] as const
                  ).map((item) => {
                    const enabled = activePresentationPrefs[item.key];
                    return (
                      <div key={item.key} className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold opacity-85">{item.label}</span>
                        <div className="inline-flex rounded-md border border-current/15 overflow-hidden text-[10px] font-mono font-bold">
                          <button
                            type="button"
                            data-testid={`${item.testId}-on`}
                            aria-pressed={enabled}
                            onClick={() =>
                              handleChangePresentationPrefs(
                                updatePulpitPref(activePresentationPrefs, item.key, true)
                              )
                            }
                            className={`px-2 py-0.5 transition-colors ${
                              enabled
                                ? 'bg-emerald-600 text-white'
                                : 'opacity-60 hover:opacity-100'
                            }`}
                          >
                            ON
                          </button>
                          <button
                            type="button"
                            data-testid={`${item.testId}-off`}
                            aria-pressed={!enabled}
                            onClick={() =>
                              handleChangePresentationPrefs(
                                updatePulpitPref(activePresentationPrefs, item.key, false)
                              )
                            }
                            className={`px-2 py-0.5 transition-colors ${
                              !enabled
                                ? 'bg-stone-700 text-white dark:bg-slate-200 dark:text-slate-950'
                                : 'opacity-60 hover:opacity-100'
                            }`}
                          >
                            OFF
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-current/10">
                    <span className="text-[11px] font-semibold opacity-85">Esboço</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      <Lock className="w-2.5 h-2.5" />
                      <span>Permanente</span>
                    </span>
                  </div>
                </div>

                {/* Theme Switch */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold opacity-70 block">Aparência da Mensagem</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPulpitTheme('paper')}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold border transition-colors ${
                        !isDark
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      <span>Papel Claro</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPulpitTheme('dark')}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold border transition-colors ${
                        isDark
                          ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                          : 'border-stone-200 bg-stone-50 text-stone-600'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>Modo Escuro</span>
                    </button>
                  </div>
                </div>

                {/* Quick Timer Actions */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold opacity-70 block">Tempo do Cronômetro</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAddMinutes(2)}
                      className="flex-1 rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 font-mono text-xs font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                    >
                      +2m
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddMinutes(5)}
                      className="flex-1 rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 font-mono text-xs font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                    >
                      +5m
                    </button>
                    <button
                      type="button"
                      onClick={onResetTimer}
                      className="flex items-center justify-center gap-1 rounded-lg border border-current/15 px-3 py-1.5 text-xs font-semibold hover:bg-current/5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Zerar</span>
                    </button>
                  </div>
                </div>

                {/* Font Size */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold opacity-70 block">Tamanho da Leitura</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['normal', 'large', 'huge'] as const).map((lvl, idx) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setFontSizeLevel(lvl)}
                        className={`rounded-lg py-1.5 text-xs font-bold border transition-colors ${
                          fontSizeLevel === lvl
                            ? 'border-amber-500 bg-amber-500 text-slate-950'
                            : 'border-current/15 opacity-75 hover:opacity-100'
                        }`}
                      >
                        {idx === 0 ? 'A' : idx === 1 ? 'A+' : 'A++'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Telão & Audio */}
                <div className="space-y-2 border-t pt-3 border-current/10">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      onOpenProjection();
                    }}
                    className="w-full flex items-center justify-between rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                  >
                    <span className="flex items-center gap-1.5">
                      <Presentation className="w-4 h-4" />
                      <span>
                        {transmissionTarget === 'fixed'
                          ? 'Telão Fixo'
                          : transmissionTarget === 'code' && pairingCode
                          ? `Telão (Cód. ${pairingCode})`
                          : 'Prévia do Telão'}
                      </span>
                    </span>
                    <span className="font-mono text-[11px]">
                      {connectedDisplays > 0 ? `${connectedDisplays} PC` : btDeviceName ? 'BLE' : 'Abrir'}
                    </span>
                  </button>

                  {(onStartFixedTransmission || onStartCodeTransmission || onStopTransmission) && (
                    <div className="flex items-center gap-1.5">
                      {onStartFixedTransmission && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsSettingsOpen(false);
                            onStartFixedTransmission();
                          }}
                          className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold transition-colors ${
                            transmissionTarget === 'fixed'
                              ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-current/15 hover:border-emerald-500/50'
                          }`}
                        >
                          Telão Fixo
                        </button>
                      )}
                      {onStartCodeTransmission && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsSettingsOpen(false);
                            onStartCodeTransmission();
                          }}
                          className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold transition-colors ${
                            transmissionTarget === 'code'
                              ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'border-current/15 hover:border-amber-500/50'
                          }`}
                        >
                          {transmissionTarget === 'code' ? 'Novo Código' : 'Por Código'}
                        </button>
                      )}
                      {transmissionTarget !== 'none' && onStopTransmission && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsSettingsOpen(false);
                            onStopTransmission();
                          }}
                          className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/10"
                        >
                          {transmissionTarget === 'fixed' ? 'Desconectar' : 'Encerrar'}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1.5">
                    {onToggleBlackout && (
                      <button
                        type="button"
                        onClick={onToggleBlackout}
                        className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-xs font-semibold ${
                          isBlackout
                            ? 'border-red-500 bg-red-500/15 text-red-600 dark:text-red-300'
                            : 'border-current/15'
                        }`}
                      >
                        {isBlackout ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{isBlackout ? 'Mostrar' : 'Blackout'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onToggleSound}
                      className="flex items-center justify-center gap-1 rounded-lg border border-current/15 py-1.5 text-xs font-semibold"
                    >
                      {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                      <span>{soundEnabled ? 'Som' : 'Mudo'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleFullScreen}
                      className="flex items-center justify-center gap-1 rounded-lg border border-current/15 py-1.5 text-xs font-semibold"
                    >
                      {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                      <span>Tela</span>
                    </button>
                  </div>

                  {effectiveAudio && onToggleAudioPlay && (
                    <div className="space-y-2 border-t pt-2.5 border-current/10">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold opacity-80 flex items-center gap-1 min-w-0">
                          <Music className="w-3 h-3 text-amber-500 shrink-0" />
                          <span className="truncate">{effectiveAudio.fileName}</span>
                        </span>
                        <span className="text-[10px] font-mono opacity-65 shrink-0">
                          Mantém slide
                        </span>
                      </div>
                      {sermonAudioTracks.length > 1 && (
                        <div className="grid grid-cols-3 gap-1">
                          {sermonAudioTracks.map((track, idx) => {
                            const isSelected = idx === activeAudioTrackIndex;
                            const isThisPlaying = isSelected && effectiveAudio.isPlaying;
                            return (
                              <button
                                key={`${track.id || track.url}-${idx}`}
                                type="button"
                                data-testid={`pulpit-settings-audio-slot-${idx}`}
                                onClick={() => onToggleAudioPlay(idx)}
                                title={track.fileName}
                                className={`rounded-lg border px-1.5 py-1 text-[10px] font-bold truncate transition-colors ${
                                  isThisPlaying
                                    ? 'border-emerald-500 bg-emerald-600 text-white'
                                    : isSelected
                                    ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'border-current/15 opacity-80 hover:opacity-100'
                                }`}
                              >
                                {idx + 1}. {isThisPlaying ? 'Tocando' : 'MP3'}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleAudioPlay()}
                          className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors ${
                            effectiveAudio.isPlaying
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-500 text-slate-950'
                          }`}
                        >
                          {effectiveAudio.isPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current" />
                          )}
                          <span>{effectiveAudio.isPlaying ? 'Pausar MP3' : 'Tocar no Telão'}</span>
                        </button>
                        {onToggleAudioLoop && (
                          <button
                            type="button"
                            onClick={onToggleAudioLoop}
                            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                              effectiveAudio.loop
                                ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                : 'border-current/15 opacity-80'
                            }`}
                          >
                            {effectiveAudio.loop ? 'Loop' : '1x'}
                          </button>
                        )}
                      </div>
                      {onAdjustAudioVolume && onSetAudioVolume && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAdjustAudioVolume(-0.1)}
                            className="rounded-md border border-current/15 p-1"
                            aria-label="Diminuir volume MP3"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            aria-label="Volume MP3 no Telão"
                            value={Math.round(clampAudioVolume(effectiveAudio.volume) * 100)}
                            onChange={(e) => onSetAudioVolume(Number(e.target.value) / 100)}
                            className="flex-1 accent-amber-500 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => onAdjustAudioVolume(0.1)}
                            className="rounded-md border border-current/15 p-1"
                            aria-label="Aumentar volume MP3"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <span className="font-mono text-[11px] font-bold min-w-[32px] text-right tabular-nums">
                            {formatAudioVolumePercent(effectiveAudio.volume)}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </header>

      {/* Pinned Top-Center Reference Window + Fixed Slide Cursor ("Janela Congelada") */}
      {activePresentationPrefs.showSlidePanel && (
      <div
        className={`sticky top-[62px] sm:top-[66px] z-20 w-full transition-colors ${
          isDark ? 'bg-[#070A0F]/95' : 'bg-[#FBF7EE]/95'
        } backdrop-blur-md`}
        data-testid="pulpit-pinned-slide-window"
        data-collapsed={isTopSlidePanelCollapsed ? 'true' : 'false'}
      >
        <div className="mx-auto w-full max-w-3xl px-3 sm:px-6 pt-2 pb-2">
          {isTopSlidePanelCollapsed ? (
            <div
              data-testid="pulpit-collapsed-top-bar"
              className={`flex items-center justify-between gap-2 rounded-full border px-2 py-1.5 shadow-sm transition-colors ${
                isDark
                  ? 'border-amber-500/35 bg-[#0F1420] text-slate-100'
                  : 'border-[#E6DBC2] bg-white text-stone-900'
              }`}
            >
              <button
                type="button"
                data-testid="pulpit-slide-prev-btn"
                onClick={() => selectTopicIndexSafe(Math.max(0, currentTopicIndex - 1))}
                disabled={currentTopicIndex === 0}
                aria-label="Voltar um slide (Tópico anterior)"
                title="Voltar um slide (←)"
                className={`inline-flex h-8 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-bold transition-all active:scale-95 disabled:opacity-35 ${
                  isDark
                    ? 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                    : 'bg-[#F3E9D2] text-[#7E5A11] hover:bg-[#EBDCB9]'
                }`}
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Voltar</span>
              </button>

              <button
                type="button"
                data-testid="pulpit-expand-top-panel-btn"
                onClick={toggleTopSlidePanel}
                aria-label="Mostrar aba superior do slide"
                title="Mostrar prévia do slide"
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold transition-colors ${
                  isDark
                    ? 'bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'bg-[#FBF4E2] text-[#8C6413] hover:bg-[#F3E5C2]'
                }`}
              >
                <span className="font-mono uppercase tracking-wider tabular-nums">
                  Slide {currentTopicIndex + 1} / {sermon.topics.length}
                </span>
                <span className="opacity-40">·</span>
                <span>Mostrar slide</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              </button>

              <button
                type="button"
                data-testid="pulpit-slide-next-btn"
                onClick={() =>
                  selectTopicIndexSafe(Math.min(sermon.topics.length - 1, currentTopicIndex + 1))
                }
                disabled={currentTopicIndex >= sermon.topics.length - 1}
                aria-label="Avançar um slide (Próximo tópico)"
                title="Avançar um slide (→)"
                className="inline-flex h-8 items-center justify-center gap-1 rounded-full bg-[#F2C344] px-2.5 text-xs font-bold text-stone-950 shadow-sm hover:bg-[#E7B530] active:scale-95 disabled:opacity-35 transition-all"
              >
                <span className="hidden sm:inline">Avançar</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          ) : (
            <div
              className={`rounded-2xl border p-2.5 sm:p-3 shadow-md transition-colors space-y-2 ${
                isDark
                  ? 'border-amber-500/45 bg-[#0F1420] text-slate-100'
                  : 'border-[#EAE2D0] bg-white text-stone-900'
              }`}
            >
              <div className="grid grid-cols-[120px_1fr] md:grid-cols-12 gap-2.5 md:gap-3 items-center">
                <div className="md:col-span-5 overflow-hidden rounded-xl border border-current/15 bg-black/5 dark:bg-black/40">
                  <SlideCanvas
                    compact
                    respectSlideTheme
                    aspectRatio={sermon.presentationAspect || '16:9'}
                    sermonTitle={sermon.title}
                    mainPassage={sermon.mainPassage}
                    topics={sermon.topics}
                    currentTopicIndex={currentTopicIndex}
                    isBlackout={false}
                    slideTheme={'noir'}
                  />
                </div>
                <div className="md:col-span-7 min-w-0 space-y-0.5 md:space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 truncate">
                      Slide {currentTopicIndex + 1} de {sermon.topics.length}
                      <span className="hidden sm:inline"> · Janela Congelada</span>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onOpenSlideFullscreen && (
                        <button
                          type="button"
                          data-testid="pulpit-slide-fullscreen-btn"
                          onClick={onOpenSlideFullscreen}
                          aria-label="Abrir slide atual em tela cheia"
                          title="Abrir slide atual em tela cheia"
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                            isDark
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                              : 'border-[#E2D3B0] bg-[#FBF4E2] text-[#8C6413] hover:bg-[#F3E5C2]'
                          }`}
                        >
                          <Maximize2 className="w-3 h-3 shrink-0" />
                          <span>Tela cheia</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="pulpit-collapse-top-panel-btn"
                        onClick={toggleTopSlidePanel}
                        aria-label="Recolher aba do slide e mostrar somente o esboço"
                        title="Recolher aba e ver só o esboço"
                        className={`inline-flex items-center gap-0.5 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          isDark
                            ? 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                            : 'border-[#E5DEC9] bg-stone-100 text-stone-600 hover:bg-stone-200 hover:text-stone-900'
                        }`}
                      >
                        <ChevronUp className="w-3 h-3 shrink-0" />
                        <span className="hidden sm:inline">Recolher</span>
                      </button>
                    </div>
                  </div>
                  <h3 className="font-display text-xs sm:text-sm font-bold truncate">
                    {activeTopic.title}
                  </h3>
                  <p className="text-[11px] sm:text-xs font-serif opacity-80 line-clamp-1 md:line-clamp-2">
                    {(
                      notes[0] ||
                      activeTopic.scriptureReference ||
                      sermon.mainPassage ||
                      'Acompanhe o slide e o esboço simultaneamente.'
                    ).replace(/==/g, '')}
                  </p>
                </div>
              </div>

              {/* Fixed Centered Slide Cursor (always visible in the middle while scrolling) */}
              <div
                data-testid="pulpit-fixed-slide-cursor"
                className={`flex items-center justify-center gap-2.5 sm:gap-4 border-t pt-2 ${
                  isDark ? 'border-slate-800' : 'border-[#EFE8D6]'
                }`}
              >
                <button
                  type="button"
                  data-testid="pulpit-slide-prev-btn"
                  onClick={() => selectTopicIndexSafe(Math.max(0, currentTopicIndex - 1))}
                  disabled={currentTopicIndex === 0}
                  aria-label="Voltar um slide (Tópico anterior)"
                  title="Voltar um slide (←)"
                  className={`inline-flex h-9 items-center justify-center gap-1 rounded-full px-3 sm:px-3.5 text-xs font-bold transition-all active:scale-95 disabled:opacity-35 ${
                    isDark
                      ? 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                      : 'bg-[#F3E9D2] text-[#7E5A11] hover:bg-[#EBDCB9]'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Voltar</span>
                </button>

                <div className="min-w-[130px] sm:min-w-[180px] max-w-[260px] text-center">
                  <div
                    className={`text-[11px] font-mono font-bold uppercase tracking-wider tabular-nums ${
                      isDark ? 'text-amber-300' : 'text-[#8C6413]'
                    }`}
                  >
                    Slide {currentTopicIndex + 1} / {sermon.topics.length}
                  </div>
                  <div
                    className={`text-[11px] truncate ${
                      isDark ? 'text-slate-400' : 'text-stone-500'
                    }`}
                  >
                    {nextTopic ? `Próximo: ${nextTopic.title}` : 'Conclusão da Mensagem'}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="pulpit-slide-next-btn"
                  onClick={() =>
                    selectTopicIndexSafe(Math.min(sermon.topics.length - 1, currentTopicIndex + 1))
                  }
                  disabled={currentTopicIndex >= sermon.topics.length - 1}
                  aria-label="Avançar um slide (Próximo tópico)"
                  title="Avançar um slide (→)"
                  className="inline-flex h-9 items-center justify-center gap-1 rounded-full bg-[#F2C344] px-3 sm:px-3.5 text-xs font-bold text-stone-950 shadow-sm hover:bg-[#E7B530] active:scale-95 disabled:opacity-35 transition-all"
                >
                  <span className="hidden sm:inline">Avançar</span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Central White Editorial Message Card matching reference photo */}
      <main className={`mx-auto w-full max-w-3xl flex-1 px-3 sm:px-6 pb-8 ${activePresentationPrefs.showSlidePanel ? '' : 'pt-4'}`}>
        <article
          className={`rounded-2xl border px-6 py-8 sm:px-14 sm:py-11 transition-colors ${
            isDark
              ? 'border-slate-800 bg-[#0F1420] shadow-xl'
              : 'border-[#EAE2D0] bg-white shadow-[0_2px_18px_rgba(126,90,17,0.05)]'
          }`}
        >
          {/* Uppercase Golden-Bronze Sermon Title */}
          <h1
            className={`font-display text-xl sm:text-2xl font-extrabold uppercase tracking-tight leading-snug ${
              isDark ? 'text-amber-400' : 'text-[#7E5A11]'
            }`}
          >
            {sermon.title}
          </h1>

          {/* Bold Active Topic Heading */}
          <h2
            className={`mt-4 font-display text-lg sm:text-xl font-extrabold tracking-tight ${
              isDark ? 'text-white' : 'text-stone-950'
            }`}
          >
            {activeTopic.title}
          </h2>

          {/* Opening Editorial Prose Paragraphs */}
          {leadNotes.length > 0 && (
            <div className={`mt-5 space-y-4 font-serif leading-[1.8] ${proseSizeClass}`}>
              {leadNotes.map((paragraph, idx) => (
                <p
                  key={idx}
                  className={`indent-6 sm:indent-8 ${
                    isDark ? 'text-slate-200' : 'text-stone-800'
                  }`}
                >
                  {renderEditorialLine(paragraph, isDark)}
                </p>
              ))}
            </div>
          )}

          {/* Indented Italic Scripture Quote Block */}
          {activeTopic.scriptureReference && (
            <div className="my-6">
              {activeTopic.slideSubtitle && (
                <p
                  className={`mb-3 font-sans text-sm sm:text-base font-bold ${
                    isDark ? 'text-amber-300' : 'text-stone-900'
                  }`}
                >
                  {activeTopic.slideSubtitle}
                </p>
              )}

              {activePresentationPrefs.showBibleControls ? (
                <button
                  type="button"
                  onClick={() => openBibleDrawerAt(activeTopic.scriptureReference)}
                  title="Toque para abrir esta passagem na Bíblia"
                  className={`block w-full text-left pl-6 sm:pl-20 font-serif italic leading-[1.75] rounded-xl py-2 pr-3 transition-colors cursor-pointer ${proseSizeClass} ${
                    isDark
                      ? 'text-slate-100 hover:bg-slate-800/60'
                      : 'text-stone-900 hover:bg-[#FDF8EC]'
                  }`}
                >
                  {activeTopic.scriptureText || 'Toque para ler o texto bíblico completo'}{' '}
                  <mark
                    className={
                      isDark
                        ? 'bg-amber-400 text-slate-950 px-1 py-0.5 rounded-[2px] not-italic font-semibold'
                        : 'bg-[#FEF000] text-stone-950 px-1 py-0.5 rounded-[2px] not-italic font-semibold'
                    }
                  >
                    ({activeTopic.scriptureReference})
                  </mark>
                </button>
              ) : (
                <div
                  className={`block w-full text-left pl-6 sm:pl-20 font-serif italic leading-[1.75] py-2 pr-3 ${proseSizeClass} ${
                    isDark ? 'text-slate-100' : 'text-stone-900'
                  }`}
                >
                  {activeTopic.scriptureText || activeTopic.scriptureReference}{' '}
                  <mark
                    className={
                      isDark
                        ? 'bg-amber-400 text-slate-950 px-1 py-0.5 rounded-[2px] not-italic font-semibold'
                        : 'bg-[#FEF000] text-stone-950 px-1 py-0.5 rounded-[2px] not-italic font-semibold'
                    }
                  >
                    ({activeTopic.scriptureReference})
                  </mark>
                </div>
              )}
            </div>
          )}

          {/* Remaining Editorial Prose Paragraphs */}
          {bodyNotes.length > 0 && (
            <div className={`mt-4 space-y-4 font-serif leading-[1.8] ${proseSizeClass}`}>
              {bodyNotes.map((paragraph, idx) => (
                <p
                  key={idx}
                  className={`indent-6 sm:indent-8 ${
                    isDark ? 'text-slate-200' : 'text-stone-800'
                  }`}
                >
                  {renderEditorialLine(paragraph, isDark)}
                </p>
              ))}
            </div>
          )}

          {/* Supporting Verses Inline Reference Strip (when topic has multiple verses) */}
          {activePresentationPrefs.showBibleControls &&
            activeTopic.supportingScriptures &&
            activeTopic.supportingScriptures.length > 0 && (
            <div
              className={`mt-6 pt-4 border-t flex flex-wrap items-center gap-2 text-xs ${
                isDark ? 'border-slate-800 text-slate-400' : 'border-stone-200 text-stone-600'
              }`}
            >
              <span className="font-semibold uppercase tracking-wider text-[11px]">
                Versículos de apoio:
              </span>
              {activeTopic.supportingScriptures.map((sup, idx) => (
                <button
                  key={`${sup.reference}-${idx}`}
                  type="button"
                  onClick={() => {
                    const parsed = parseScriptureReference(sup.reference);
                    if (onProjectVerse) {
                      onProjectVerse({
                        book: parsed?.book.name || sup.reference,
                        chapter: parsed?.chapter || 1,
                        verse: parsed?.verseStart || 1,
                        text: sup.text || sup.reference,
                        version: bibleVersion,
                      });
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    isDark
                      ? 'bg-slate-800 text-amber-300 hover:bg-slate-700'
                      : 'bg-[#FDF6E2] text-[#7E5A11] border border-[#E8D7A7] hover:bg-[#F7EBC7]'
                  }`}
                  title="Jogar este versículo no Telão"
                >
                  <BookOpen className="w-3 h-3" />
                  <span>{sup.reference}</span>
                </button>
              ))}
            </div>
          )}

          {/* Discreet Sermon MP3 Audio Bar (stays on current/last slide while audio plays on Telão) */}
          {effectiveAudio && onToggleAudioPlay && (
            <div
              data-testid="pulpit-card-audio-bar"
              className={`mt-7 rounded-2xl border p-3.5 sm:p-4 transition-colors ${
                effectiveAudio.isPlaying
                  ? isDark
                    ? 'border-emerald-500/50 bg-emerald-950/25'
                    : 'border-emerald-500/40 bg-emerald-50/70'
                  : isLastTopic
                  ? isDark
                    ? 'border-amber-500/45 bg-amber-950/20'
                    : 'border-[#E5C97B] bg-[#FDF8EC]'
                  : isDark
                  ? 'border-slate-800 bg-slate-900/50'
                  : 'border-[#EDE3CA] bg-[#FAF6EA]'
              }`}
            >
              {sermonAudioTracks.length > 1 && (
                <div
                  data-testid="pulpit-card-audio-options"
                  className="mb-3 flex flex-wrap items-center gap-1.5"
                >
                  {sermonAudioTracks.map((track, idx) => {
                    const isSelected = idx === activeAudioTrackIndex;
                    const isThisPlaying = isSelected && effectiveAudio.isPlaying;
                    return (
                      <button
                        key={`${track.id || track.url}-${idx}`}
                        type="button"
                        data-testid={`pulpit-card-audio-slot-${idx}`}
                        onClick={() => onToggleAudioPlay(idx)}
                        title={track.fileName}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer max-w-[220px] ${
                          isThisPlaying
                            ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                            : isSelected
                            ? isDark
                              ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                              : 'border-[#D99B00] bg-white text-[#8C5B00]'
                            : isDark
                            ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-amber-400/50'
                            : 'border-[#E0D4B4] bg-white/75 text-stone-700 hover:border-[#D99B00]'
                        }`}
                      >
                        {isThisPlaying ? (
                          <Pause className="w-3 h-3 fill-current shrink-0" />
                        ) : (
                          <Play className="w-3 h-3 fill-current shrink-0" />
                        )}
                        <span className="truncate">
                          Opção {idx + 1}: {track.fileName}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    data-testid="pulpit-card-audio-play"
                    onClick={() => onToggleAudioPlay()}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer ${
                      effectiveAudio.isPlaying
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-[#F2C344] text-stone-950 hover:bg-[#E7B530]'
                    }`}
                  >
                    {effectiveAudio.isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    )}
                    <span>
                      {effectiveAudio.isPlaying
                        ? 'Pausar MP3 no Telão'
                        : isLastTopic
                        ? 'Tocar MP3 Final no Telão'
                        : 'Tocar MP3 de Fundo no Telão'}
                    </span>
                  </button>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold truncate">
                      <Music className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                      <span className="truncate">{effectiveAudio.fileName}</span>
                    </div>
                    <div
                      className={`text-[11px] ${
                        isDark ? 'text-slate-400' : 'text-stone-500'
                      }`}
                    >
                      Mantém o slide atual no Telão · 1 MP3 por vez
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onToggleAudioLoop && (
                    <button
                      type="button"
                      data-testid="pulpit-card-audio-loop"
                      onClick={onToggleAudioLoop}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        effectiveAudio.loop
                          ? isDark
                            ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                            : 'border-[#D99B00]/60 bg-white text-[#8C5B00]'
                          : isDark
                          ? 'border-slate-700 bg-slate-900 text-slate-300'
                          : 'border-[#E0D4B4] bg-white/70 text-stone-600'
                      }`}
                    >
                      <Repeat className="w-3 h-3" />
                      <span>{effectiveAudio.loop ? 'Plano de fundo' : 'Tocar 1x'}</span>
                    </button>
                  )}

                  {onAdjustAudioVolume && onSetAudioVolume && (
                    <div
                      className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-xs ${
                        isDark
                          ? 'border-slate-700 bg-slate-900 text-slate-100'
                          : 'border-[#E0D4B4] bg-white text-stone-800'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                      <button
                        type="button"
                        data-testid="pulpit-card-audio-vol-down"
                        onClick={() => onAdjustAudioVolume(-0.1)}
                        aria-label="Diminuir volume do MP3"
                        className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        aria-label="Ajustar volume do MP3 no Telão"
                        value={Math.round(clampAudioVolume(effectiveAudio.volume) * 100)}
                        onChange={(e) => onSetAudioVolume(Number(e.target.value) / 100)}
                        className="w-20 accent-[#E5A93C] cursor-pointer"
                      />
                      <button
                        type="button"
                        data-testid="pulpit-card-audio-vol-up"
                        onClick={() => onAdjustAudioVolume(0.1)}
                        aria-label="Aumentar volume do MP3"
                        className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <span
                        data-testid="pulpit-card-audio-vol-pct"
                        className="font-mono text-[11px] font-bold min-w-[34px] text-right tabular-nums"
                      >
                        {formatAudioVolumePercent(effectiveAudio.volume)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {/* Subtle outline-only topic stepper so the preacher can still advance the Telão when Slide panel is OFF */}
          {!activePresentationPrefs.showSlidePanel && sermon.topics.length > 1 && (
            <div
              data-testid="pulpit-outline-only-nav"
              className={`mt-8 pt-4 border-t flex items-center justify-between gap-2 ${
                isDark ? 'border-slate-800' : 'border-[#EFE8D6]'
              }`}
            >
              <button
                type="button"
                data-testid="pulpit-outline-prev-btn"
                onClick={() => selectTopicIndexSafe(Math.max(0, currentTopicIndex - 1))}
                disabled={currentTopicIndex === 0}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-30 ${
                  isDark
                    ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                    : 'bg-[#F5EFE0] text-stone-800 hover:bg-[#EBDCB9]'
                }`}
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Anterior</span>
              </button>

              <span
                className={`text-xs font-mono font-bold tabular-nums ${
                  isDark ? 'text-slate-400' : 'text-stone-500'
                }`}
              >
                {currentTopicIndex + 1} / {sermon.topics.length}
              </span>

              <button
                type="button"
                data-testid="pulpit-outline-next-btn"
                onClick={() =>
                  selectTopicIndexSafe(Math.min(sermon.topics.length - 1, currentTopicIndex + 1))
                }
                disabled={currentTopicIndex >= sermon.topics.length - 1}
                className="inline-flex items-center gap-1 rounded-full bg-[#F2C344] px-3 py-1.5 text-xs font-bold text-stone-950 hover:bg-[#E7B530] transition-colors disabled:opacity-30"
              >
                <span>Próximo</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </article>
      </main>

      {/* Bottom Collapsible Bible Footer Drawer ("Rodapé da Bíblia") */}
      {activePresentationPrefs.showBibleControls && (
      <div data-testid="pulpit-bible-footer" className="sticky bottom-0 z-20 px-3 sm:px-6 pt-1 pointer-events-none">
        <div
          className={`pointer-events-auto mx-auto max-w-3xl rounded-t-2xl border border-b-0 shadow-[0_-8px_32px_rgba(15,23,42,0.12)] transition-colors ${
            isDark
              ? 'border-amber-500/40 bg-[#121723] text-slate-100'
              : 'border-[#E8D7A7] bg-[#FDF6E2] text-stone-900'
          }`}
        >
          {/* Top drag handle */}
          <div className="flex justify-center pt-2">
            <div
              className={`h-1 w-9 rounded-full ${
                isDark ? 'bg-slate-700' : 'bg-[#D8C593]'
              }`}
            />
          </div>

          {/* Footer Toggle Bar matching reference photo with 1/2 verse selector & < 1/N > steppers */}
          <div
            role="button"
            tabIndex={0}
            data-testid="bible-footer-toggle"
            aria-expanded={isBibleFooterOpen}
            title={
              isBibleFooterOpen
                ? 'Fechar aba inferior e voltar ao slide do tópico no Telão'
                : 'Abrir aba inferior e projetar o versículo no Telão'
            }
            onClick={handleToggleBibleFooter}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleToggleBibleFooter();
              }
            }}
            className="w-full px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <BookOpen
                className={`w-4 h-4 shrink-0 mt-1 ${
                  isDark ? 'text-amber-400' : 'text-[#9A6B16]'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[10px] font-sans font-bold uppercase tracking-wider ${
                      isDark ? 'text-amber-400' : 'text-[#9A6B16]'
                    }`}
                  >
                    VERSÍCULO BASE
                  </span>
                  {customVerseSlide && (
                    <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 whitespace-nowrap max-w-full truncate">
                      <Tv className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">Telão: {customVerseSlide.reference}</span>
                    </span>
                  )}
                </div>
                <div className="font-display text-sm sm:text-base font-bold truncate">
                  {activeFooterVerseItem?.reference || activeTopic.scriptureReference || sermon.mainPassage}
                </div>
                {!isBibleFooterOpen && (
                  <div
                    className={`text-xs truncate ${
                      isDark ? 'text-slate-300' : 'text-stone-600'
                    }`}
                  >
                    {currentChunk?.text || primaryFooterSnippet}
                  </div>
                )}
              </div>
            </div>

            {/* Verse-by-Verse Telão Controls (< 1/6 > + 1|2 vers. máx) */}
            <div
              className="flex items-center gap-2 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              {/* 1 or 2 verses max per Telão screen */}
              <div
                className={`hidden sm:inline-flex items-center rounded-lg border p-0.5 text-[10px] font-mono font-bold tabular-nums ${
                  isDark
                    ? 'border-slate-700 bg-slate-900 text-slate-300'
                    : 'border-[#DFC990] bg-white text-stone-700'
                }`}
                title="Máximo de versículos por vez no Telão (1 ou 2)"
              >
                <button
                  type="button"
                  onClick={() => handleSelectVersesPerScreen(1)}
                  className={`px-1.5 py-0.5 rounded transition-colors ${
                    activeVersesPerScreen === 1
                      ? 'bg-[#E5A93C] text-stone-950 font-bold'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  1 vers.
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectVersesPerScreen(2)}
                  className={`px-1.5 py-0.5 rounded transition-colors ${
                    activeVersesPerScreen === 2
                      ? 'bg-[#E5A93C] text-stone-950 font-bold'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  2 vers.
                </button>
              </div>

              {activeFooterVerseItem && activeChunks.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleStepVerseChunk(-1)}
                    disabled={customVerseSlide ? safeChunkIndex === 0 : false}
                    title="Versículo(s) anterior(es) no Telão"
                    aria-label="Versículo anterior no telão"
                    className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                      isDark
                        ? 'bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-35'
                        : 'bg-[#F0E2BA] text-[#7E5A11] hover:bg-[#E7D4A1] disabled:opacity-40'
                    }`}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-xs font-bold tabular-nums min-w-[30px] text-center">
                    {safeChunkIndex + 1}/{activeChunks.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStepVerseChunk(1)}
                    disabled={Boolean(customVerseSlide) && safeChunkIndex >= activeChunks.length - 1}
                    title="Próximos versículos no Telão"
                    aria-label="Próximos versículos no telão"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F2C344] text-stone-950 shadow-2xs hover:bg-[#E7B530] disabled:opacity-40 transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                data-testid="pulpit-quick-bible-btn"
                onClick={openQuickBiblePicker}
                title="Abrir leitura rápida: Livros → Capítulos → Versículos para projetar"
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                  isDark
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                    : 'border-[#D9A726] bg-[#FFF8E2] text-[#8A5D00] hover:bg-[#FCEEC3]'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-[#D99B00]" />
                <span>
                  <span className="hidden sm:inline">Bíblia </span>Rápida
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleBibleFooter}
                aria-label={isBibleFooterOpen ? 'Recolher versículo base' : 'Expandir versículo base'}
                className={`rounded-lg p-1.5 transition-colors ${
                  isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-stone-600 hover:bg-[#F3E8C8]'
                }`}
              >
                {isBibleFooterOpen ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Expanded Passage Reader & Outline Verses Panel matching reference layout */}
          {isBibleFooterOpen && (
            <div
              data-testid="bible-footer-drawer"
              className={`border-t px-4 sm:px-6 py-4 space-y-3.5 max-h-[54vh] overflow-y-auto ${
                isDark ? 'border-slate-800 bg-[#0D111B]' : 'border-[#E8D7A7] bg-[#FAF1D7]'
              }`}
            >
              {/* Passage Header Strip: "2 Crônicas 33 · NVI" + Verses-per-screen + Version Switcher + Full Bible */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-xs font-bold ${
                      isDark ? 'text-slate-300' : 'text-stone-700'
                    }`}
                  >
                    {activeFooterVerseItem?.reference || activeTopic.scriptureReference} · {bibleVersion}
                  </span>

                  {/* Mobile & quick 1 or 2 verses toggle */}
                  <div
                    className={`inline-flex rounded-lg p-0.5 border text-[11px] font-mono font-bold tabular-nums ${
                      isDark ? 'border-slate-700 bg-slate-900' : 'border-[#DEC98E] bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectVersesPerScreen(1)}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        activeVersesPerScreen === 1
                          ? 'bg-[#E5A93C] text-stone-950 font-bold'
                          : isDark
                          ? 'text-slate-400 hover:text-white'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      1 por tela
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectVersesPerScreen(2)}
                      className={`px-2 py-0.5 rounded-md transition-colors ${
                        activeVersesPerScreen === 2
                          ? 'bg-[#E5A93C] text-stone-950 font-bold'
                          : isDark
                          ? 'text-slate-400 hover:text-white'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      2 por tela (máx.)
                    </button>
                  </div>

                  {/* Quick Bible Version selector */}
                  <div
                    className={`inline-flex rounded-lg p-0.5 border text-[11px] font-mono font-bold ${
                      isDark ? 'border-slate-700 bg-slate-900' : 'border-[#DEC98E] bg-white'
                    }`}
                  >
                    {BIBLE_VERSIONS.map((ver) => (
                      <button
                        key={ver.code}
                        type="button"
                        onClick={() => handleFooterBibleVersionChange(ver.code)}
                        className={`px-2 py-0.5 rounded-md transition-colors ${
                          bibleVersion === ver.code
                            ? 'bg-[#7E5A11] text-white'
                            : isDark
                            ? 'text-slate-400 hover:text-white'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        {ver.code}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {customVerseSlide && onClearCustomVerseSlide && (
                    <button
                      type="button"
                      onClick={() => {
                        projectRequestSeqRef.current += 1;
                        onClearCustomVerseSlide();
                      }}
                      className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        isDark
                          ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                          : 'border-[#D9C489] bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Voltar ao Slide</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const targetRef =
                        customVerseSlide?.reference || activeFooterVerseItem?.reference;
                      openBibleDrawerAt(targetRef);
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-[#7E5A11] px-3 py-1.5 text-xs font-bold text-white hover:brightness-110 transition-all"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Bíblia Completa</span>
                  </button>
                </div>
              </div>

              {/* Active passage numbered verse-by-verse reader (matching reference screenshot) */}
              {activeChunks.length > 0 && activeFooterVerseItem && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        isDark ? 'text-amber-300' : 'text-[#9A6B16]'
                      }`}
                    >
                      Mostrando: grupo {safeChunkIndex + 1} de {activeChunks.length} · use as setas amarelas acima ou toque no versículo
                    </span>
                    {currentChunk && (
                      <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        Telão: {currentChunk.reference}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {activeChunks.map((chunk) => {
                      const isCurrentChunk = chunk.index === safeChunkIndex;
                      return (
                        <button
                          key={chunk.index}
                          type="button"
                          onClick={() => {
                            setActiveChunkIndex(chunk.index);
                            projectChunkToTelao(activeFooterVerseItem, chunk, bibleVersion);
                          }}
                          className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-all cursor-pointer space-y-1.5 ${
                            isCurrentChunk
                              ? isDark
                                ? 'border-amber-400/70 bg-amber-500/15 ring-1 ring-amber-400/35'
                                : 'border-[#D99B00] bg-white shadow-xs ring-1 ring-[#F2C344]/60'
                              : isDark
                              ? 'border-slate-800/80 bg-slate-900/40 hover:border-amber-500/40'
                              : 'border-[#EAE0C3] bg-white/65 hover:bg-white'
                          }`}
                        >
                          {chunk.verses.map((v, vIdx) => (
                            <p
                              key={vIdx}
                              className={`text-sm font-serif leading-relaxed ${
                                isDark ? 'text-slate-100' : 'text-stone-900'
                              }`}
                            >
                              {v.verse !== undefined && (
                                <sup
                                  className={`mr-1.5 font-mono text-xs font-bold ${
                                    isDark ? 'text-amber-400' : 'text-[#B8860B]'
                                  }`}
                                >
                                  {v.verse}
                                </sup>
                              )}
                              <span>{v.text}</span>
                            </p>
                          ))}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Other Outline Verses when sermon has multiple passages */}
              {outlineVerses.length > 1 && (
                <div className="space-y-2 pt-2 border-t border-[#E5D7AE] dark:border-slate-800">
                  <span
                    className={`block text-[11px] font-mono uppercase tracking-wider font-bold ${
                      isDark ? 'text-slate-400' : 'text-stone-600'
                    }`}
                  >
                    Outras referências do esboço ({outlineVerses.length}):
                  </span>
                  <div className="space-y-2">
                    {outlineVerses.map((item) => {
                      const isSelected = activeFooterVerseItem?.id === item.id;
                      const cacheKey = `${bibleVersion}:${item.reference}`;
                      const displayText =
                        resolvedVerseTexts[cacheKey] ||
                        item.text ||
                        `Toque para abrir ${item.reference}.`;

                      return (
                        <div
                          key={item.id}
                          onClick={() => {
                            setActiveChunkIndex(0);
                            void projectOutlineItemToTelao(item, bibleVersion, 0);
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setActiveChunkIndex(0);
                              void projectOutlineItemToTelao(item, bibleVersion, 0);
                            }
                          }}
                          className={`cursor-pointer rounded-xl border p-3 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isSelected
                              ? isDark
                                ? 'border-emerald-500/60 bg-emerald-500/10'
                                : 'border-emerald-600/50 bg-emerald-50'
                              : isDark
                              ? 'border-slate-800 bg-slate-900/70 hover:border-amber-500/50'
                              : 'border-[#E6D6A8] bg-white hover:border-[#D99B00]'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-sm font-bold">
                                {item.reference}
                              </span>
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                  item.isCurrentTopic
                                    ? isDark
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-[#FEF000]/60 text-stone-900 font-bold'
                                    : isDark
                                    ? 'bg-slate-800 text-slate-400'
                                    : 'bg-stone-100 text-stone-600'
                                }`}
                              >
                                {item.isCurrentTopic
                                  ? 'Tópico Atual'
                                  : item.topicOrder > 0
                                  ? `Tópico ${item.topicOrder}`
                                  : 'Esboço'}
                              </span>
                            </div>
                            <p
                              className={`text-xs font-serif italic leading-relaxed line-clamp-2 ${
                                isDark ? 'text-slate-300' : 'text-stone-700'
                              }`}
                            >
                              “{stripOuterQuotes(displayText)}”
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveChunkIndex(0);
                                void projectOutlineItemToTelao(item, bibleVersion, 0);
                                openBibleDrawerAt(item.reference);
                              }}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                isDark
                                  ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                                  : 'border-[#E0CE9B] bg-[#FDF8EC] text-stone-800 hover:bg-[#F5E9C8]'
                              }`}
                            >
                              Ler Capítulo
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveChunkIndex(0);
                                void projectOutlineItemToTelao(item, bibleVersion, 0);
                              }}
                              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all shadow-xs ${
                                isSelected
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#E5A93C] text-stone-950 hover:bg-[#D89A2A]'
                              }`}
                            >
                              {isSelected ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>No Telão</span>
                                </>
                              ) : (
                                <>
                                  <Tv className="w-3.5 h-3.5" />
                                  <span>Jogar para o Telão</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Full 66-Book Bible Overlay Drawer */}
      {activePresentationPrefs.showBibleControls && (
      <BibleDrawer
        isOpen={isBibleDrawerOpen}
        onClose={() => setIsBibleDrawerOpen(false)}
        initialBook={bibleTarget.book}
        initialChapter={bibleTarget.chapter}
        initialVerse={bibleTarget.verse}
        initialQuickStep={bibleDrawerInitialStep}
        defaultVersion={bibleVersion}
        onChangeVersion={onChangeBibleVersion}
        highlightedVerses={highlightedVerses}
        onToggleHighlight={onToggleBibleHighlight}
        onInsertVerseToSermon={handleInsertVerse}
        onProjectVerse={onProjectVerse}
        activeProjectedReference={customVerseSlide?.reference}
        versesPerScreen={activeVersesPerScreen}
        onChangeVersesPerScreen={handleSelectVersesPerScreen}
        projectionFontScale={bibleProjectionFontScale}
        onChangeProjectionFontScale={onChangeBibleProjectionFontScale}
        onStepProjectionFontScale={onStepBibleProjectionFontScale}
        activeBibleBanner={activeBibleBanner}
      />
      )}
    </div>
  );
};
