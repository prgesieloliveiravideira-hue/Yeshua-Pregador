import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Search,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  Copy,
  Check,
  Bookmark,
  Columns3,
  Download,
  CheckCircle2,
  Loader2,
  X,
  Tv,
  Zap,
  Image as ImageIcon,
  Type,
} from 'lucide-react';
import {
  BIBLE_BOOKS,
  BIBLE_VERSIONS,
  BibleBookInfo,
  findBibleBook,
  normalizeText,
} from '../data/bibleData';
import {
  BibleCompareVerse,
  BibleSearchHit,
  downloadVersionForOffline,
  fetchBibleChapter,
  fetchBibleComparison,
  getDownloadedOfflineVersions,
  removeOfflinePack,
  searchFullBible,
} from '../utils/bibleClient';
import { BibleVerse, BibleVersion, VersesPerTelaoScreen } from '../types';
import {
  BIBLE_PROJECTION_FONT_STORAGE_KEY,
  clampSlideFontScale,
  clampVersesPerScreen,
  formatFontScalePercent,
  formatVerseGroupReference,
  formatVerseGroupText,
  stepVerseFontScale,
} from '../utils/versePagination';
import { useBackButtonHandler } from '../utils/backNavigationRegistry';
import {
  filterQuickBibleBooks,
  findVerseInChapter,
  getStepAfterBookSelect,
  QuickBibleStep,
  QuickBibleTestamentFilter,
  stepVerseNumber,
} from '../utils/quickBibleNav';
import { stripOuterQuotes } from '../utils/sermonFormatting';
import {
  BIBLE_BANNER_STORAGE_KEY,
  BibleBannerItem,
  BibleBannerState,
  addCustomBibleBanner,
  loadBibleBannerState,
  removeCustomBibleBanner,
  resolveActiveBibleBanner,
  selectBibleBanner,
  serializeBibleBannerState,
  setBibleBannerEnabled,
} from '../utils/bibleBanners';
import { BibleBannerPicker } from './BibleBannerPicker';
import { BibleProjectionSizeControl } from './BibleProjectionSizeControl';

export interface HighlightEntry {
  key: string;
  book: string;
  chapter: number;
  verse: number;
  text: string;
  version: BibleVersion;
}

interface BibleViewProps {
  version: BibleVersion;
  onChangeVersion: (version: BibleVersion) => void;
  highlightedVerses: Record<string, string>;
  savedHighlightsList: HighlightEntry[];
  onToggleHighlight: (verse: BibleVerse) => void;
  onOpenPulpitDrawer: (book: string, chapter: number, verse?: number) => void;
  onUseVerseInActiveSermon?: (verse: BibleVerse) => void;
  onProjectVerse?: (verse: BibleVerse) => void;
  activeSermonTitle?: string;
  requestedPassage?: {
    book: string;
    chapter: number;
    verse?: number;
    nonce: number;
  } | null;
  versesPerScreen?: VersesPerTelaoScreen;
  onChangeVersesPerScreen?: (count: VersesPerTelaoScreen) => void;
  bibleBannerState?: BibleBannerState;
  onToggleBibleBannerEnabled?: (enabled: boolean) => void;
  onSelectBibleBanner?: (bannerId: string) => void;
  onAddCustomBibleBanner?: (banner: BibleBannerItem) => void;
  onRemoveCustomBibleBanner?: (bannerId: string) => void;
  projectionFontScale?: number;
  onChangeProjectionFontScale?: (scale: number) => void;
  onStepProjectionFontScale?: (delta: number) => void;
}

export const BibleView: React.FC<BibleViewProps> = ({
  version,
  onChangeVersion,
  highlightedVerses,
  savedHighlightsList,
  onToggleHighlight,
  onOpenPulpitDrawer,
  onUseVerseInActiveSermon,
  onProjectVerse,
  activeSermonTitle,
  requestedPassage = null,
  versesPerScreen: propVersesPerScreen,
  onChangeVersesPerScreen,
  bibleBannerState: propBibleBannerState,
  onToggleBibleBannerEnabled,
  onSelectBibleBanner,
  onAddCustomBibleBanner,
  onRemoveCustomBibleBanner,
  projectionFontScale: propProjectionFontScale,
  onChangeProjectionFontScale,
  onStepProjectionFontScale,
}) => {
  const [selectedBook, setSelectedBook] = useState<BibleBookInfo>(BIBLE_BOOKS[44]); // Romanos
  const [selectedChapter, setSelectedChapter] = useState<number>(8);
  const [targetVerseFocus, setTargetVerseFocus] = useState<number | null>(null);

  // Navigation & Filtering
  const [sidebarTab, setSidebarTab] = useState<'ALL' | 'AT' | 'NT' | 'HIGHLIGHTS'>('ALL');
  const [bookFilter, setBookFilter] = useState('');
  const [quickStep, setQuickStep] = useState<QuickBibleStep>('closed');
  const [quickTestament, setQuickTestament] = useState<QuickBibleTestamentFilter>('ALL');
  const [quickBookQuery, setQuickBookQuery] = useState('');
  const [activeSettingsTab, setActiveSettingsTab] = useState<'size' | 'banner' | null>(null);
  const [internalProjectionFontScale, setInternalProjectionFontScale] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem(BIBLE_PROJECTION_FONT_STORAGE_KEY));
      return Number.isFinite(raw) && raw > 0 ? clampSlideFontScale(raw) : 1.0;
    } catch {
      return 1.0;
    }
  });
  const effectiveProjectionFontScale = clampSlideFontScale(
    propProjectionFontScale ?? internalProjectionFontScale
  );
  const handleChangeProjectionFontScale = (nextScale: number) => {
    const clamped = clampSlideFontScale(nextScale);
    if (onChangeProjectionFontScale) {
      onChangeProjectionFontScale(clamped);
    } else {
      setInternalProjectionFontScale(clamped);
      try {
        localStorage.setItem(BIBLE_PROJECTION_FONT_STORAGE_KEY, String(clamped));
      } catch {
        // Ignore storage quota failures
      }
    }
  };
  const handleStepProjectionFontScale = (delta: number) => {
    if (onStepProjectionFontScale) {
      onStepProjectionFontScale(delta);
      return;
    }
    setInternalProjectionFontScale((prev) => {
      const next = stepVerseFontScale(prev, delta);
      try {
        localStorage.setItem(BIBLE_PROJECTION_FONT_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota failures
      }
      return next;
    });
  };
  const [internalBannerState, setInternalBannerState] = useState<BibleBannerState>(() => {
    try {
      return loadBibleBannerState(localStorage.getItem(BIBLE_BANNER_STORAGE_KEY));
    } catch {
      return loadBibleBannerState(null);
    }
  });
  const effectiveBannerState = propBibleBannerState ?? internalBannerState;
  const activeBibleBanner = resolveActiveBibleBanner(effectiveBannerState);

  const persistInternalBannerState = (next: BibleBannerState) => {
    setInternalBannerState(next);
    try {
      localStorage.setItem(BIBLE_BANNER_STORAGE_KEY, serializeBibleBannerState(next));
    } catch {
      // Ignore storage quota failures
    }
  };

  const handleToggleBannerEnabled = (enabled: boolean) => {
    if (onToggleBibleBannerEnabled) {
      onToggleBibleBannerEnabled(enabled);
    } else {
      persistInternalBannerState(setBibleBannerEnabled(effectiveBannerState, enabled));
    }
  };

  const handleSelectBanner = (bannerId: string) => {
    if (onSelectBibleBanner) {
      onSelectBibleBanner(bannerId);
    } else {
      persistInternalBannerState(selectBibleBanner(effectiveBannerState, bannerId));
    }
  };

  const handleAddCustomBanner = (banner: BibleBannerItem) => {
    if (onAddCustomBibleBanner) {
      onAddCustomBibleBanner(banner);
    } else {
      persistInternalBannerState(addCustomBibleBanner(effectiveBannerState, banner));
    }
  };

  const handleRemoveCustomBanner = (bannerId: string) => {
    if (onRemoveCustomBibleBanner) {
      onRemoveCustomBibleBanner(bannerId);
    } else {
      persistInternalBannerState(removeCustomBibleBanner(effectiveBannerState, bannerId));
    }
  };

  useBackButtonHandler(activeSettingsTab !== null, () => setActiveSettingsTab(null));
  useBackButtonHandler(quickStep !== 'closed', () => setQuickStep('closed'));

  // Chapter Content & Compare Mode
  const [verses, setVerses] = useState<BibleVerse[]>([]);
  const [compareVerses, setCompareVerses] = useState<BibleCompareVerse[]>([]);
  const [isCompareMode, setIsCompareMode] = useState(false);
  const [isLoadingChapter, setIsLoadingChapter] = useState(false);
  const [fontSize, setFontSize] = useState<'normal' | 'large' | 'huge'>('normal');
  const [internalPerScreen, setInternalPerScreen] = useState<VersesPerTelaoScreen>(() => {
    try {
      return clampVersesPerScreen(localStorage.getItem('ide_app_verses_per_screen'));
    } catch {
      return 2;
    }
  });
  const activePerScreen = clampVersesPerScreen(propVersesPerScreen ?? internalPerScreen);

  // Global Bible Search
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchTestament, setSearchTestament] = useState<'ALL' | 'AT' | 'NT'>('ALL');
  const [searchResults, setSearchResults] = useState<BibleSearchHit[] | null>(null);
  const [searchTotal, setSearchTotal] = useState(0);
  const [isSearching, setIsSearching] = useState(false);

  // Feedback & Offline Cache
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [usedVerseKey, setUsedVerseKey] = useState<string | null>(null);
  const [offlineStatus, setOfflineStatus] = useState<Record<BibleVersion, boolean>>({
    NVI: false,
    ARA: false,
    NVT: false,
  });
  const [downloadingVersion, setDownloadingVersion] = useState<BibleVersion | null>(null);

  useEffect(() => {
    getDownloadedOfflineVersions().then(setOfflineStatus);
  }, []);

  useEffect(() => {
    if (!requestedPassage) return;
    const bookObj = findBibleBook(requestedPassage.book);
    if (bookObj) {
      setSelectedBook(bookObj);
      setSelectedChapter(Math.min(Math.max(1, requestedPassage.chapter), bookObj.chaptersCount));
      setTargetVerseFocus(requestedPassage.verse ?? null);
      setQuickStep('closed');
      setSearchResults(null);
    }
  }, [requestedPassage]);

  // Load chapter verses (or 3-version parallel comparison)
  useEffect(() => {
    let cancelled = false;
    setIsLoadingChapter(true);

    if (isCompareMode) {
      fetchBibleComparison(selectedBook.number, selectedChapter)
        .then((res) => {
          if (!cancelled) {
            setCompareVerses(res.verses);
            setIsLoadingChapter(false);
          }
        })
        .catch(() => {
          if (!cancelled) setIsLoadingChapter(false);
        });
    } else {
      fetchBibleChapter(version, selectedBook.number, selectedChapter)
        .then((res) => {
          if (!cancelled) {
            setVerses(res.verses);
            setIsLoadingChapter(false);
          }
        })
        .catch(() => {
          if (!cancelled) setIsLoadingChapter(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [version, selectedBook.number, selectedChapter, isCompareMode]);

  // Scroll focused verse into view
  useEffect(() => {
    if (!targetVerseFocus || isLoadingChapter) return;
    const el = document.getElementById(`bible-view-verse-${targetVerseFocus}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [targetVerseFocus, isLoadingChapter, verses.length, compareVerses.length]);

  const filteredBooks = BIBLE_BOOKS.filter((b) => {
    if (sidebarTab === 'AT' && b.testament !== 'AT') return false;
    if (sidebarTab === 'NT' && b.testament !== 'NT') return false;
    if (bookFilter.trim()) {
      return normalizeText(b.name).includes(normalizeText(bookFilter));
    }
    return true;
  });

  const handleSelectBook = (book: BibleBookInfo, chapter = 1, verse: number | null = null) => {
    setSelectedBook(book);
    setSelectedChapter(Math.min(Math.max(1, chapter), book.chaptersCount));
    setTargetVerseFocus(verse);
    setQuickStep('closed');
  };

  const quickFilteredBooks = filterQuickBibleBooks(BIBLE_BOOKS, quickTestament, quickBookQuery);
  const activeReaderVerses: BibleVerse[] = isCompareMode
    ? compareVerses.map((cv) => ({
        book: selectedBook.name,
        chapter: selectedChapter,
        verse: cv.verse,
        text: cv[version],
        version,
      }))
    : verses;
  const focusedQuickVerse = findVerseInChapter(activeReaderVerses, targetVerseFocus);

  const handleQuickSelectBook = (book: BibleBookInfo) => {
    setSelectedBook(book);
    setSelectedChapter(1);
    setTargetVerseFocus(null);
    setQuickStep(getStepAfterBookSelect(book));
  };

  const handleQuickSelectChapter = (chapter: number) => {
    setSelectedChapter(chapter);
    setTargetVerseFocus(null);
    setQuickStep('verses');
  };

  const handleQuickSelectVerse = (verseNumber: number) => {
    setTargetVerseFocus(verseNumber);
  };

  const handleQuickStepVerse = (delta: -1 | 1) => {
    const nextNum = stepVerseNumber(activeReaderVerses, targetVerseFocus, delta);
    if (nextNum !== null) {
      setTargetVerseFocus(nextNum);
    }
  };

  const handleGlobalSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!globalQuery.trim()) {
      setSearchResults(null);
      return;
    }
    setIsSearching(true);
    try {
      const res = await searchFullBible(version, globalQuery, searchTestament, 80);
      setSearchResults(res.results);
      setSearchTotal(res.totalMatches);
    } finally {
      setIsSearching(false);
    }
  };

  const handleCopyVerse = (book: string, chapter: number, verse: number, text: string, ver: BibleVersion) => {
    const formatted = `"${text}" — ${book} ${chapter}:${verse} (${ver})`;
    navigator.clipboard?.writeText(formatted);
    const id = `${book}_${chapter}_${verse}_${ver}`;
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleUseInSermon = (v: BibleVerse) => {
    if (!onUseVerseInActiveSermon) return;
    onUseVerseInActiveSermon(v);
    const id = `${v.book}_${v.chapter}_${v.verse}`;
    setUsedVerseKey(id);
    setTimeout(() => setUsedVerseKey(null), 2200);
  };

  const handleToggleOfflineDownload = async (ver: BibleVersion) => {
    if (offlineStatus[ver]) {
      await removeOfflinePack(ver);
      setOfflineStatus((prev) => ({ ...prev, [ver]: false }));
      return;
    }
    setDownloadingVersion(ver);
    try {
      const res = await downloadVersionForOffline(ver);
      if (res.ok) {
        setOfflineStatus((prev) => ({ ...prev, [ver]: true }));
      }
    } finally {
      setDownloadingVersion(null);
    }
  };

  const handleSetPerScreen = (count: VersesPerTelaoScreen) => {
    const clean = clampVersesPerScreen(count);
    setInternalPerScreen(clean);
    try {
      localStorage.setItem('ide_app_verses_per_screen', String(clean));
    } catch {}
    onChangeVersesPerScreen?.(clean);
  };

  const handleProjectVerseFromView = (verseObj: BibleVerse) => {
    if (!onProjectVerse) return;
    if (activePerScreen === 1) {
      onProjectVerse({
        ...verseObj,
        reference: `${verseObj.book} ${verseObj.chapter}:${verseObj.verse}`,
      });
      return;
    }
    const idx = activeReaderVerses.findIndex((item) => item.verse === verseObj.verse);
    const group = idx >= 0 ? activeReaderVerses.slice(idx, idx + 2) : [verseObj];
    onProjectVerse({
      ...verseObj,
      reference: formatVerseGroupReference(
        `${verseObj.book} ${verseObj.chapter}:${verseObj.verse}`,
        verseObj.book,
        verseObj.chapter,
        group
      ),
      text: formatVerseGroupText(group),
    });
  };

  const activeVersionMeta = BIBLE_VERSIONS.find((v) => v.code === version) || BIBLE_VERSIONS[0];

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      {/* Top Bar: Title + Version Selector + Offline Download */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E0D5] dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#B8860B] dark:text-[#F5B700]">
            Escrituras Sagradas · 66 Livros Completos
          </span>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-stone-900 dark:text-white">
            Bíblia Sagrada Integrada ({version})
          </h2>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            {activeVersionMeta.name} — {activeVersionMeta.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Version Switcher Segmented Control */}
          <div
            className="flex items-center rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-2xs"
            role="group"
            aria-label="Selecionar versão da Bíblia"
          >
            {BIBLE_VERSIONS.map((v) => (
              <button
                key={v.code}
                onClick={() => onChangeVersion(v.code)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  version === v.code
                    ? 'bg-[#F5B700] text-stone-950 shadow-2xs'
                    : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
                title={v.name}
              >
                {v.code}
              </button>
            ))}
          </div>

          {/* Offline Pack Button */}
          <button
            onClick={() => handleToggleOfflineDownload(version)}
            disabled={downloadingVersion !== null}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              offlineStatus[version]
                ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800/80 text-stone-700 dark:text-slate-200 hover:border-[#F5B700]'
            }`}
            title={
              offlineStatus[version]
                ? `Versão ${version} salva offline neste aparelho (clique para remover)`
                : `Baixar todos os 66 livros da versão ${version} para leitura offline`
            }
          >
            {downloadingVersion === version ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B00]" />
                <span>Baixando {version}...</span>
              </>
            ) : offlineStatus[version] ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{version} Offline</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-[#D99B00]" />
                <span>Baixar {version} Offline</span>
              </>
            )}
          </button>

          {/* Bible Projection Font Size (A- / A+) Trigger */}
          <button
            type="button"
            data-testid="bibleview-size-toggle-btn"
            onClick={() => setActiveSettingsTab((prev) => (prev === 'size' ? null : 'size'))}
            aria-expanded={activeSettingsTab === 'size'}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeSettingsTab === 'size'
                ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/20 text-[#9C6F00] dark:text-amber-300'
                : 'border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800/80 text-stone-700 dark:text-slate-200 hover:border-[#F5B700]'
            }`}
            title="Ajustar o tamanho (A- / A+) do texto da Bíblia projetado no Telão"
          >
            <Type className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
            <span>Tamanho A-/A+</span>
            <span className="font-mono text-[11px] font-bold text-[#9C6F00] dark:text-[#F5B700] tabular-nums">
              {formatFontScalePercent(effectiveProjectionFontScale)}
            </span>
          </button>

          {/* Bible Background Banner Selector Trigger */}
          <button
            type="button"
            data-testid="bibleview-banner-toggle-btn"
            onClick={() => setActiveSettingsTab((prev) => (prev === 'banner' ? null : 'banner'))}
            aria-expanded={activeSettingsTab === 'banner'}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeSettingsTab === 'banner'
                ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/20 text-[#9C6F00] dark:text-amber-300'
                : 'border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800/80 text-stone-700 dark:text-slate-200 hover:border-[#F5B700]'
            }`}
            title="Escolher banner de fundo para a projeção da Bíblia no Telão"
          >
            {activeBibleBanner?.kind === 'color' ? (
              <span
                aria-hidden="true"
                style={{ backgroundColor: activeBibleBanner.value }}
                className="h-3.5 w-3.5 rounded-sm border border-black/20 dark:border-white/25 shrink-0"
              />
            ) : (
              <ImageIcon className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
            )}
            <span>Banner de Fundo</span>
          </button>

          {/* Open floating drawer */}
          <button
            onClick={() => onOpenPulpitDrawer(selectedBook.name, selectedChapter, targetVerseFocus ?? undefined)}
            className="flex items-center gap-2 rounded-xl bg-[#F5B700] px-4 py-2 text-xs font-bold text-stone-950 hover:bg-[#E5A900] transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4" />
            <span>Modo Gaveta</span>
          </button>
        </div>
      </div>

      {/* Collapsible Bible Projection Adjustments Tabs: Tamanho (A-/A+) & Banner de Fundo */}
      {activeSettingsTab !== null && (
        <div
          data-testid="bibleview-projection-settings-panel"
          className="rounded-2xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] p-3.5 sm:p-4 shadow-sm space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#EFECE4] dark:border-slate-800 pb-3">
            <div
              role="tablist"
              aria-label="Opções de ajuste da projeção da Bíblia"
              className="flex items-center gap-1 rounded-xl bg-[#FAF8F4] dark:bg-slate-900 p-1 border border-[#E5E0D5] dark:border-slate-800 min-w-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeSettingsTab === 'size'}
                data-testid="bibleview-settings-tab-size"
                onClick={() => setActiveSettingsTab('size')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  activeSettingsTab === 'size'
                    ? 'bg-[#F5B700] text-stone-950 shadow-2xs'
                    : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">A- / A+</span>
                <span className="hidden sm:inline">Tamanho (A- / A+)</span>
                <span className="font-mono text-[10px] opacity-80 tabular-nums">
                  {formatFontScalePercent(effectiveProjectionFontScale)}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeSettingsTab === 'banner'}
                data-testid="bibleview-settings-tab-banner"
                onClick={() => setActiveSettingsTab('banner')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  activeSettingsTab === 'banner'
                    ? 'bg-[#F5B700] text-stone-950 shadow-2xs'
                    : 'text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Banner</span>
                <span className="hidden sm:inline">Banner de Fundo</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveSettingsTab(null)}
              aria-label="Fechar ajustes da projeção da Bíblia"
              className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-stone-700 dark:hover:text-white transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {activeSettingsTab === 'size' ? (
            <div role="tabpanel" aria-label="Tamanho da projeção da Bíblia">
              <BibleProjectionSizeControl
                fontScale={effectiveProjectionFontScale}
                onChangeFontScale={handleChangeProjectionFontScale}
                onStepFontScale={handleStepProjectionFontScale}
                activeBanner={activeBibleBanner}
                variant="full"
              />
            </div>
          ) : (
            <div role="tabpanel" aria-label="Banner de fundo da Bíblia">
              <BibleBannerPicker
                state={effectiveBannerState}
                onToggleEnabled={handleToggleBannerEnabled}
                onSelectBanner={handleSelectBanner}
                onAddCustomBanner={handleAddCustomBanner}
                onRemoveCustomBanner={handleRemoveCustomBanner}
              />
            </div>
          )}
        </div>
      )}

      {/* Global Search Bar across all 66 books */}
      <form
        onSubmit={handleGlobalSearch}
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-3.5 shadow-sm"
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-stone-400" />
          <input
            type="text"
            value={globalQuery}
            onChange={(e) => setGlobalQuery(e.target.value)}
            placeholder="Buscar em toda a Bíblia (ex: João 3:16, Salmos 23, paz que excede, fé)..."
            aria-label="Buscar em toda a Bíblia"
            className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 pl-10 pr-9 py-2 text-xs sm:text-sm text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
          />
          {globalQuery && (
            <button
              type="button"
              onClick={() => {
                setGlobalQuery('');
                setSearchResults(null);
              }}
              className="absolute right-2.5 top-2 p-0.5 text-stone-400 hover:text-stone-900 dark:hover:text-white"
              aria-label="Limpar busca"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <select
          value={searchTestament}
          onChange={(e) => setSearchTestament(e.target.value as 'ALL' | 'AT' | 'NT')}
          aria-label="Filtrar testamento na busca"
          className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 focus:border-[#F5B700] focus:outline-none"
        >
          <option value="ALL">Toda a Bíblia (66 livros)</option>
          <option value="AT">Antigo Testamento (39)</option>
          <option value="NT">Novo Testamento (27)</option>
        </select>

        <button
          type="submit"
          disabled={isSearching}
          className="flex items-center gap-2 rounded-xl bg-[#F5B700] px-5 py-2 text-xs font-bold text-stone-950 hover:bg-[#E5A900] disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span>Pesquisar</span>
        </button>
      </form>

      {/* Search Results Panel (when active) */}
      {searchResults !== null && (
        <div className="rounded-2xl border border-[#F5B700]/50 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white">
                Resultados da Pesquisa em {version}
              </h3>
              <p className="text-xs text-stone-500 dark:text-slate-400 font-mono tabular-nums">
                {searchTotal} versículo(s) encontrado(s) para "{globalQuery}"
                {searchTotal > searchResults.length ? ` (exibindo ${searchResults.length})` : ''}
              </p>
            </div>
            <button
              onClick={() => setSearchResults(null)}
              className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-3 py-1 text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              Fechar Resultados
            </button>
          </div>

          {searchResults.length === 0 ? (
            <p className="py-6 text-center text-xs text-stone-500 dark:text-slate-400">
              Nenhum versículo encontrado para "{globalQuery}". Tente outra palavra ou referência (ex: Romanos 8:28).
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
              {searchResults.map((hit) => {
                const bookObj = findBibleBook(hit.bookNumber);
                return (
                  <button
                    key={`${hit.bookNumber}-${hit.chapter}-${hit.verse}`}
                    onClick={() => {
                      if (bookObj) {
                        handleSelectBook(bookObj, hit.chapter, hit.verse);
                        setSearchResults(null);
                      }
                    }}
                    className="text-left rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3.5 hover:border-[#F5B700] transition-all"
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-[#B8860B] dark:text-[#F5B700] mb-1">
                      <span className="font-bold">
                        {hit.book} {hit.chapter}:{hit.verse}
                      </span>
                      <span className="text-[11px] text-stone-400 dark:text-slate-400">
                        {hit.testament} · {hit.version}
                      </span>
                    </div>
                    <p className="text-xs text-stone-700 dark:text-slate-200 leading-relaxed line-clamp-3">
                      {hit.text}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main 2-Column Bible Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sidebar: All 66 Books + Saved Highlights (4 cols) */}
        <aside className="lg:col-span-4 rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-4 shadow-sm space-y-4">
          {/* Tabs: Todos / AT / NT / Destaques */}
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#FAF8F4] dark:bg-slate-900 p-1 text-[11px] font-semibold">
            <button
              onClick={() => setSidebarTab('ALL')}
              className={`rounded-lg py-1.5 transition-colors ${
                sidebarTab === 'ALL'
                  ? 'bg-[#F5B700] text-stone-950 font-bold'
                  : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              Todos (66)
            </button>
            <button
              onClick={() => setSidebarTab('AT')}
              className={`rounded-lg py-1.5 transition-colors ${
                sidebarTab === 'AT'
                  ? 'bg-[#F5B700] text-stone-950 font-bold'
                  : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              AT (39)
            </button>
            <button
              onClick={() => setSidebarTab('NT')}
              className={`rounded-lg py-1.5 transition-colors ${
                sidebarTab === 'NT'
                  ? 'bg-[#F5B700] text-stone-950 font-bold'
                  : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              NT (27)
            </button>
            <button
              onClick={() => setSidebarTab('HIGHLIGHTS')}
              className={`rounded-lg py-1.5 transition-colors ${
                sidebarTab === 'HIGHLIGHTS'
                  ? 'bg-[#F5B700] text-stone-950 font-bold'
                  : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              Grifos ({savedHighlightsList.length})
            </button>
          </div>

          {sidebarTab === 'HIGHLIGHTS' ? (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {savedHighlightsList.length === 0 ? (
                <div className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/40 p-6 text-center text-xs text-stone-500 dark:text-slate-400">
                  Você ainda não destacou nenhum versículo. Toque em "Destacar" ao lado de qualquer versículo para salvá-lo aqui.
                </div>
              ) : (
                savedHighlightsList.map((item) => {
                  const bookObj = findBibleBook(item.book);
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        if (bookObj) {
                          handleSelectBook(bookObj, item.chapter, item.verse);
                        }
                      }}
                      className="w-full text-left rounded-xl border border-[#F5B700]/40 bg-[#FDF8EC] dark:bg-amber-500/10 p-3 hover:bg-[#FAF0D4] dark:hover:bg-amber-500/20 transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs font-mono text-[#9C6F00] dark:text-amber-300 mb-1">
                        <span className="font-bold">
                          {item.book} {item.chapter}:{item.verse}
                        </span>
                        <span>{item.version}</span>
                      </div>
                      <p className="text-xs text-stone-700 dark:text-slate-200 line-clamp-2">{item.text}</p>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <>
              {/* Filter books input */}
              <div className="relative">
                <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-stone-400" />
                <input
                  type="text"
                  value={bookFilter}
                  onChange={(e) => setBookFilter(e.target.value)}
                  placeholder="Filtrar livro (ex: Salmos, Isaías, Atos)..."
                  aria-label="Filtrar livro bíblico"
                  className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
                />
              </div>

              {/* 66-book scrollable grid/list */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-1.5 max-h-[520px] overflow-y-auto pr-1">
                {filteredBooks.map((book) => {
                  const isActive = book.number === selectedBook.number;
                  return (
                    <button
                      key={book.id}
                      onClick={() => handleSelectBook(book, 1, null)}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-all ${
                        isActive
                          ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/15 text-[#9C6F00] dark:text-amber-300 font-bold'
                          : 'border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50 text-stone-700 dark:text-slate-300 hover:border-[#F5B700]/60'
                      }`}
                    >
                      <span className="truncate pr-1">{book.name}</span>
                      <span className="font-mono text-[10px] text-stone-400 dark:text-slate-500 tabular-nums shrink-0">
                        {book.chaptersCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </aside>

        {/* Right Reader Column (8 cols) */}
        <section className="lg:col-span-8 rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 sm:p-6 shadow-sm space-y-5">
          {/* Reader Header Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono text-stone-500 dark:text-slate-400">
                  <span>{selectedBook.testament === 'AT' ? 'Antigo Testamento' : 'Novo Testamento'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Livro {selectedBook.number} de 66</span>
                </div>
                <h3 className="font-display text-2xl font-extrabold text-stone-900 dark:text-white">
                  {selectedBook.name} {selectedChapter}
                </h3>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Chapter Navigation */}
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    if (selectedChapter > 1) {
                      handleSelectBook(selectedBook, selectedChapter - 1, null);
                    } else if (selectedBook.number > 1) {
                      const prev = BIBLE_BOOKS[selectedBook.number - 2];
                      handleSelectBook(prev, prev.chaptersCount, null);
                    }
                  }}
                  disabled={selectedBook.number === 1 && selectedChapter === 1}
                  className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 p-2 text-stone-700 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                  aria-label="Capítulo anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  data-testid="bibleview-quick-chapters-btn"
                  onClick={() => setQuickStep((prev) => (prev === 'chapters' ? 'closed' : 'chapters'))}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                    quickStep === 'chapters'
                      ? 'border-[#F5B700] bg-[#F5B700] text-stone-950'
                      : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 text-[#9C6F00] dark:text-[#F5B700] hover:border-[#F5B700]'
                  }`}
                >
                  Cap. {selectedChapter} / {selectedBook.chaptersCount}
                </button>

                <button
                  onClick={() => {
                    if (selectedChapter < selectedBook.chaptersCount) {
                      handleSelectBook(selectedBook, selectedChapter + 1, null);
                    } else if (selectedBook.number < 66) {
                      const next = BIBLE_BOOKS[selectedBook.number];
                      handleSelectBook(next, 1, null);
                    }
                  }}
                  disabled={
                    selectedBook.number === 66 && selectedChapter === selectedBook.chaptersCount
                  }
                  className="rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 p-2 text-stone-700 dark:text-slate-300 hover:border-[#F5B700] disabled:opacity-30"
                  aria-label="Próximo capítulo"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Verse Numbers Quick Picker */}
              <button
                type="button"
                data-testid="bibleview-quick-verses-btn"
                onClick={() => setQuickStep((prev) => (prev === 'verses' ? 'closed' : 'verses'))}
                className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                  quickStep === 'verses'
                    ? 'border-[#F5B700] bg-[#F5B700] text-stone-950'
                    : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 hover:border-[#F5B700]'
                }`}
                title="Escolher número do versículo para ler e projetar"
              >
                {targetVerseFocus ? `Vers. ${targetVerseFocus}` : 'Versículos'}
              </button>

              {/* Fast Book -> Chapter -> Verse Stepper */}
              <button
                type="button"
                data-testid="bibleview-quick-toggle"
                onClick={() => setQuickStep((prev) => (prev === 'closed' ? 'books' : 'closed'))}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                  quickStep !== 'closed'
                    ? 'border-[#F5B700] bg-[#F5B700] text-stone-950'
                    : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FDF8EC] dark:bg-amber-500/15 text-[#9C6F00] dark:text-amber-300 hover:border-[#F5B700]'
                }`}
                title="Leitura rápida: escolha Livro, Capítulo e Versículo"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{quickStep === 'closed' ? 'Leitura Rápida' : 'Fechar Atalho'}</span>
              </button>

              {/* Parallel Compare Toggle */}
              <button
                onClick={() => setIsCompareMode(!isCompareMode)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isCompareMode
                    ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/20 text-[#9C6F00] dark:text-amber-300'
                    : 'border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 text-stone-700 dark:text-slate-300 hover:border-[#F5B700]'
                }`}
                title="Comparar NVI, ARA e NVT lado a lado"
              >
                <Columns3 className="w-3.5 h-3.5" />
                <span>Comparar 3 Versões</span>
              </button>

              {onProjectVerse && (
                <div
                  className="flex items-center rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 p-0.5 text-[11px] font-mono font-bold tabular-nums"
                  title="Máximo de versículos por vez no Telão"
                >
                  <button
                    type="button"
                    onClick={() => handleSetPerScreen(1)}
                    className={`px-2 py-1 rounded transition-colors ${
                      activePerScreen === 1
                        ? 'bg-[#F5B700] text-stone-950 font-bold'
                        : 'text-stone-500 dark:text-slate-400'
                    }`}
                  >
                    Telão: 1 vers.
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetPerScreen(2)}
                    className={`px-2 py-1 rounded transition-colors ${
                      activePerScreen === 2
                        ? 'bg-[#F5B700] text-stone-950 font-bold'
                        : 'text-stone-500 dark:text-slate-400'
                    }`}
                  >
                    2 vers. (máx.)
                  </button>
                </div>
              )}

              {/* Font size toggle */}
              <div className="flex items-center rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 p-0.5 text-xs">
                <button
                  onClick={() => setFontSize('normal')}
                  className={`px-2 py-1 rounded ${
                    fontSize === 'normal'
                      ? 'bg-[#F5B700] text-stone-950 font-bold'
                      : 'text-stone-500 dark:text-slate-400'
                  }`}
                  title="Fonte Normal"
                >
                  A
                </button>
                <button
                  onClick={() => setFontSize('large')}
                  className={`px-2 py-1 rounded font-semibold ${
                    fontSize === 'large'
                      ? 'bg-[#F5B700] text-stone-950 font-bold'
                      : 'text-stone-500 dark:text-slate-400'
                  }`}
                  title="Fonte Média"
                >
                  A+
                </button>
                <button
                  onClick={() => setFontSize('huge')}
                  className={`px-2 py-1 rounded font-bold ${
                    fontSize === 'huge'
                      ? 'bg-[#F5B700] text-stone-950 font-bold'
                      : 'text-stone-500 dark:text-slate-400'
                  }`}
                  title="Fonte Grande"
                >
                  A++
                </button>
              </div>
            </div>
          </div>

          {/* Quick Navigation Panels: Livros -> Capítulos -> Versículos -> Preview & Projetar */}
          {quickStep === 'books' && (
            <div
              data-testid="bibleview-quick-books-panel"
              className="rounded-xl border border-[#F5B700]/50 bg-[#FAF8F4] dark:bg-slate-900/70 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-white dark:bg-slate-800 p-0.5 border border-[#E5E0D5] dark:border-slate-700 text-[11px] font-bold">
                  {(['ALL', 'AT', 'NT'] as QuickBibleTestamentFilter[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setQuickTestament(tab)}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        quickTestament === tab
                          ? 'bg-[#F5B700] text-stone-950'
                          : 'text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                      }`}
                    >
                      {tab === 'ALL' ? 'Todos (66)' : tab === 'AT' ? 'AT (39)' : 'NT (27)'}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-stone-400" />
                    <input
                      type="text"
                      value={quickBookQuery}
                      onChange={(e) => setQuickBookQuery(e.target.value)}
                      placeholder="Filtrar livro (ex: Salmos, João)..."
                      className="w-full rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-7 py-1.5 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
                    />
                    {quickBookQuery && (
                      <button
                        type="button"
                        onClick={() => setQuickBookQuery('')}
                        className="absolute right-2 top-1.5 text-stone-400 hover:text-stone-900 dark:hover:text-white"
                        aria-label="Limpar filtro de livro"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickStep('closed')}
                    className="text-xs font-semibold text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white"
                  >
                    Fechar
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 max-h-60 overflow-y-auto pr-1">
                {quickFilteredBooks.map((book) => {
                  const isCurrent = book.number === selectedBook.number;
                  return (
                    <button
                      key={book.id}
                      type="button"
                      data-testid={`bibleview-quick-book-${book.id}`}
                      onClick={() => handleQuickSelectBook(book)}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                        isCurrent
                          ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/20 text-[#9C6F00] dark:text-amber-300 font-bold'
                          : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-800/80 text-stone-700 dark:text-slate-200 hover:border-[#F5B700]'
                      }`}
                    >
                      <span className="truncate pr-1">{book.name}</span>
                      <span className="font-mono text-[10px] text-stone-400 tabular-nums shrink-0">
                        {book.chaptersCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {quickStep === 'chapters' && (
            <div
              data-testid="bibleview-quick-chapters-panel"
              className="rounded-xl border border-[#F5B700]/50 bg-[#FAF8F4] dark:bg-slate-900/70 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono font-bold uppercase tracking-wider text-[#9C6F00] dark:text-[#F5B700]">
                  Capítulos de {selectedBook.name} ({selectedBook.chaptersCount})
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setQuickStep('books')}
                    className="font-semibold text-stone-600 dark:text-slate-300 hover:text-[#9C6F00] dark:hover:text-amber-300"
                  >
                    ‹ Trocar livro
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickStep('closed')}
                    className="text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white"
                  >
                    Fechar
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-6 sm:grid-cols-10 md:grid-cols-12 gap-1.5 max-h-52 overflow-y-auto pr-1">
                {Array.from({ length: selectedBook.chaptersCount }, (_, i) => i + 1).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    data-testid={`bibleview-quick-chapter-${ch}`}
                    onClick={() => handleQuickSelectChapter(ch)}
                    className={`h-9 rounded-lg font-mono text-xs font-semibold tabular-nums transition-colors ${
                      selectedChapter === ch
                        ? 'bg-[#F5B700] text-stone-950 font-bold'
                        : 'bg-white dark:bg-slate-800 border border-[#E5E0D5] dark:border-slate-700 text-stone-700 dark:text-slate-300 hover:border-[#F5B700]'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>
          )}

          {quickStep === 'verses' && (
            <div
              data-testid="bibleview-quick-verses-panel"
              className="rounded-xl border border-[#F5B700]/50 bg-[#FAF8F4] dark:bg-slate-900/70 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono font-bold uppercase tracking-wider text-[#9C6F00] dark:text-[#F5B700]">
                  Versículos de {selectedBook.name} {selectedChapter}
                </span>
                <div className="flex items-center gap-3">
                  {selectedBook.chaptersCount > 1 && (
                    <button
                      type="button"
                      onClick={() => setQuickStep('chapters')}
                      className="font-semibold text-stone-600 dark:text-slate-300 hover:text-[#9C6F00] dark:hover:text-amber-300"
                    >
                      ‹ Capítulos
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuickStep('books')}
                    className="font-semibold text-stone-600 dark:text-slate-300 hover:text-[#9C6F00] dark:hover:text-amber-300"
                  >
                    Trocar livro
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickStep('closed')}
                    className="text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white"
                  >
                    Fechar
                  </button>
                </div>
              </div>

              {isLoadingChapter ? (
                <div className="flex items-center gap-2 py-4 text-xs text-stone-500 dark:text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D99B00]" />
                  <span>Carregando números dos versículos...</span>
                </div>
              ) : (
                <div className="grid grid-cols-6 sm:grid-cols-10 md:grid-cols-12 gap-1.5 max-h-48 overflow-y-auto pr-1">
                  {activeReaderVerses.map((v) => {
                    const isSelected = targetVerseFocus === v.verse;
                    return (
                      <button
                        key={v.verse}
                        type="button"
                        data-testid={`bibleview-quick-verse-${v.verse}`}
                        onClick={() => handleQuickSelectVerse(v.verse)}
                        className={`h-9 rounded-lg font-mono text-xs font-bold tabular-nums transition-colors ${
                          isSelected
                            ? 'bg-emerald-600 text-white ring-2 ring-emerald-400/60'
                            : 'bg-white dark:bg-slate-800 border border-[#E5E0D5] dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:border-[#F5B700]'
                        }`}
                      >
                        {v.verse}
                      </button>
                    );
                  })}
                </div>
              )}

              {focusedQuickVerse && (
                <div
                  data-testid="bibleview-quick-verse-preview"
                  className="rounded-xl border border-emerald-500/40 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      {focusedQuickVerse.book} {focusedQuickVerse.chapter}:{focusedQuickVerse.verse} · {version}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleQuickStepVerse(-1)}
                        disabled={focusedQuickVerse.verse <= 1}
                        className="rounded-md border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] disabled:opacity-35"
                      >
                        ‹ Ant.
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickStepVerse(1)}
                        disabled={
                          activeReaderVerses.length > 0 &&
                          focusedQuickVerse.verse >= activeReaderVerses[activeReaderVerses.length - 1].verse
                        }
                        className="rounded-md border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] disabled:opacity-35"
                      >
                        Próx. ›
                      </button>
                    </div>
                  </div>
                  <p className="text-sm sm:text-base leading-relaxed text-stone-900 dark:text-white font-serif">
                    “{stripOuterQuotes(focusedQuickVerse.text)}”
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setQuickStep('closed')}
                      className="text-xs font-semibold text-stone-500 dark:text-slate-400 hover:text-[#9C6F00] dark:hover:text-amber-300"
                    >
                      Ver no capítulo completo
                    </button>
                    {onProjectVerse && (
                      <button
                        type="button"
                        data-testid="bibleview-quick-project-btn"
                        onClick={() => handleProjectVerseFromView(focusedQuickVerse)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B700] px-3.5 py-2 text-xs font-bold text-stone-950 hover:bg-[#E5A900] transition-colors shadow-xs"
                      >
                        <Tv className="w-3.5 h-3.5" />
                        <span>
                          {activePerScreen === 2 ? 'Projetar no Telão (2)' : 'Projetar no Telão'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Verses Content */}
          {isLoadingChapter ? (
            <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-slate-400 gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-[#D99B00]" />
              <span className="text-xs font-mono">
                Carregando {selectedBook.name} {selectedChapter} ({isCompareMode ? 'NVI / ARA / NVT' : version})...
              </span>
            </div>
          ) : isCompareMode ? (
            <div className="space-y-4">
              {compareVerses.map((cv) => {
                const key = `${selectedBook.name}_${selectedChapter}_${cv.verse}`;
                const isHighlighted = !!highlightedVerses[key];
                const isFocused = targetVerseFocus === cv.verse;

                return (
                  <div
                    key={cv.verse}
                    id={`bible-view-verse-${cv.verse}`}
                    className={`rounded-xl border p-4 space-y-3 transition-all ${
                      isHighlighted
                        ? 'bg-[#FDF8EC] dark:bg-amber-500/10 border-[#F5B700]/60'
                        : isFocused
                        ? 'bg-[#FAF8F4] dark:bg-slate-800/80 border-[#F5B700] ring-1 ring-[#F5B700]/40'
                        : 'bg-[#FAF8F4] dark:bg-slate-900/40 border-[#EFECE4] dark:border-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-[#EFECE4] dark:border-slate-800/70 pb-2">
                      <span className="font-mono text-xs font-bold text-[#B8860B] dark:text-[#F5B700] tabular-nums">
                        {selectedBook.name} {selectedChapter}:{cv.verse}
                      </span>
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          onClick={() =>
                            onToggleHighlight({
                              book: selectedBook.name,
                              chapter: selectedChapter,
                              verse: cv.verse,
                              text: cv[version],
                              version,
                            })
                          }
                          className="text-stone-500 dark:text-slate-400 hover:text-[#B8860B] dark:hover:text-amber-300 flex items-center gap-1"
                        >
                          <Highlighter className="w-3.5 h-3.5" />
                          <span>{isHighlighted ? 'Desmarcar' : 'Destacar'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {(['NVI', 'ARA', 'NVT'] as BibleVersion[]).map((ver) => (
                        <div
                          key={ver}
                          className={`rounded-lg border p-3 ${
                            ver === version
                              ? 'border-[#F5B700]/60 bg-white dark:bg-slate-900/80'
                              : 'border-[#EFECE4] dark:border-slate-800 bg-white/60 dark:bg-slate-950/50'
                          }`}
                        >
                          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#B8860B] dark:text-[#F5B700] block mb-1">
                            {ver}
                          </span>
                          <p
                            className={`text-stone-800 dark:text-slate-200 leading-relaxed ${
                              fontSize === 'normal'
                                ? 'text-xs'
                                : fontSize === 'large'
                                ? 'text-sm'
                                : 'text-base'
                            }`}
                          >
                            {cv[ver]}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {verses.map((v) => {
                const key = `${selectedBook.name}_${selectedChapter}_${v.verse}`;
                const isHighlighted = !!highlightedVerses[key];
                const isFocused = targetVerseFocus === v.verse;
                const copyId = `${v.book}_${v.chapter}_${v.verse}_${v.version}`;
                const usedId = `${v.book}_${v.chapter}_${v.verse}`;

                return (
                  <div
                    key={v.verse}
                    id={`bible-view-verse-${v.verse}`}
                    className={`group rounded-xl border p-3.5 transition-all ${
                      isHighlighted
                        ? 'bg-[#FDF8EC] dark:bg-amber-500/15 border-[#F5B700]/60'
                        : isFocused
                        ? 'bg-[#FAF8F4] dark:bg-slate-800/80 border-[#F5B700] ring-1 ring-[#F5B700]/40'
                        : 'bg-[#FAF8F4] dark:bg-slate-900/40 border-[#EFECE4] dark:border-slate-800/70 hover:border-[#F5B700]/50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="font-mono text-xs font-bold text-[#B8860B] dark:text-[#F5B700] pt-1 select-none tabular-nums">
                        {v.verse}
                      </span>
                      <p
                        className={`flex-1 leading-relaxed text-stone-800 dark:text-slate-200 ${
                          fontSize === 'normal'
                            ? 'text-sm'
                            : fontSize === 'large'
                            ? 'text-base'
                            : 'text-lg'
                        }`}
                      >
                        {v.text}
                      </p>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5 border-t border-[#EFECE4] dark:border-slate-800/50 pt-1.5 text-[11px] opacity-85 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => onToggleHighlight(v)}
                        className="flex items-center gap-1 rounded px-2 py-1 text-stone-500 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-[#9C6F00] dark:hover:text-amber-300 transition-colors"
                      >
                        <Highlighter className="w-3.5 h-3.5" />
                        <span>{isHighlighted ? 'Desmarcar' : 'Destacar'}</span>
                      </button>

                      <button
                        onClick={() =>
                          handleCopyVerse(v.book, v.chapter, v.verse, v.text, v.version)
                        }
                        className="flex items-center gap-1 rounded px-2 py-1 text-stone-500 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800 hover:text-stone-900 dark:hover:text-white transition-colors"
                      >
                        {copiedKey === copyId ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-emerald-600 dark:text-emerald-400">Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>

                      {onProjectVerse && (
                        <button
                          onClick={() => handleProjectVerseFromView(v)}
                          className="flex items-center gap-1 rounded border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
                          title="Projetar versículo ao vivo no PC/Telão"
                        >
                          <Tv className="w-3.5 h-3.5" />
                          <span>
                            {activePerScreen === 2 ? 'Projetar (2)' : 'Projetar (1)'}
                          </span>
                        </button>
                      )}

                      {onUseVerseInActiveSermon && (
                        <button
                          onClick={() => handleUseInSermon(v)}
                          className="flex items-center gap-1 rounded bg-[#F5B700]/20 px-2.5 py-1 text-[#9C6F00] dark:text-amber-300 hover:bg-[#F5B700]/30 font-semibold transition-colors"
                          title={
                            activeSermonTitle
                              ? `Vincular ao tópico ativo em "${activeSermonTitle}"`
                              : 'Vincular ao tópico ativo'
                          }
                        >
                          {usedVerseKey === usedId ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span className="text-emerald-700 dark:text-emerald-300">Adicionado ao Tópico</span>
                            </>
                          ) : (
                            <>
                              <Bookmark className="w-3.5 h-3.5" />
                              <span>Usar no Tópico</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Chapter Navigation Footer */}
          <div className="flex items-center justify-between border-t border-[#EFECE4] dark:border-slate-800 pt-4 text-xs text-stone-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              {isCompareMode ? compareVerses.length : verses.length} versículos em {selectedBook.name} {selectedChapter}
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  if (selectedChapter > 1) {
                    handleSelectBook(selectedBook, selectedChapter - 1, null);
                  } else if (selectedBook.number > 1) {
                    const prev = BIBLE_BOOKS[selectedBook.number - 2];
                    handleSelectBook(prev, prev.chaptersCount, null);
                  }
                }}
                disabled={selectedBook.number === 1 && selectedChapter === 1}
                className="flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-3 py-1.5 font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] disabled:opacity-30"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Anterior</span>
              </button>

              <button
                onClick={() => {
                  if (selectedChapter < selectedBook.chaptersCount) {
                    handleSelectBook(selectedBook, selectedChapter + 1, null);
                  } else if (selectedBook.number < 66) {
                    const next = BIBLE_BOOKS[selectedBook.number];
                    handleSelectBook(next, 1, null);
                  }
                }}
                disabled={
                  selectedBook.number === 66 && selectedChapter === selectedBook.chaptersCount
                }
                className="flex items-center gap-1 rounded-lg bg-[#F5B700] px-3.5 py-1.5 font-bold text-stone-950 hover:bg-[#E5A900] disabled:opacity-30"
              >
                <span>Próximo</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
