import React, { useEffect, useState } from 'react';
import {
  X,
  Search,
  BookOpen,
  Bookmark,
  Check,
  Highlighter,
  Copy,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Tv,
  Zap,
  Type,
} from 'lucide-react';
import { BIBLE_BOOKS, BIBLE_VERSIONS, BibleBookInfo, findBibleBook } from '../data/bibleData';
import { fetchBibleChapter } from '../utils/bibleClient';
import { BibleVersion, BibleVerse, VersesPerTelaoScreen } from '../types';
import {
  BIBLE_PROJECTION_FONT_STORAGE_KEY,
  clampSlideFontScale,
  clampVersesPerScreen,
  formatFontScalePercent,
  formatVerseGroupReference,
  formatVerseGroupText,
  stepVerseFontScale,
} from '../utils/versePagination';
import type { BibleBannerItem } from '../utils/bibleBanners';
import { BibleProjectionSizeControl } from './BibleProjectionSizeControl';
import {
  filterQuickBibleBooks,
  findVerseInChapter,
  getStepAfterBookSelect,
  QuickBibleStep,
  QuickBibleTestamentFilter,
  stepVerseNumber,
} from '../utils/quickBibleNav';
import { stripOuterQuotes } from '../utils/sermonFormatting';

interface BibleDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  initialBook?: string;
  initialChapter?: number;
  initialVerse?: number;
  defaultVersion?: BibleVersion;
  onChangeVersion?: (version: BibleVersion) => void;
  highlightedVerses?: Record<string, string>;
  onToggleHighlight?: (book: string, chapter: number, verse: number) => void;
  onInsertVerseToSermon?: (verse: BibleVerse) => void;
  onProjectVerse?: (verse: BibleVerse) => void;
  activeProjectedReference?: string;
  versesPerScreen?: VersesPerTelaoScreen;
  onChangeVersesPerScreen?: (count: VersesPerTelaoScreen) => void;
  initialQuickStep?: QuickBibleStep;
  projectionFontScale?: number;
  onChangeProjectionFontScale?: (scale: number) => void;
  onStepProjectionFontScale?: (delta: number) => void;
  activeBibleBanner?: BibleBannerItem | null;
}

export const BibleDrawer: React.FC<BibleDrawerProps> = ({
  isOpen,
  onClose,
  initialBook = 'Romanos',
  initialChapter = 8,
  initialVerse,
  defaultVersion = 'NVI',
  onChangeVersion,
  highlightedVerses: externalHighlights,
  onToggleHighlight,
  onInsertVerseToSermon,
  onProjectVerse,
  activeProjectedReference,
  versesPerScreen: propVersesPerScreen,
  onChangeVersesPerScreen,
  initialQuickStep = 'closed',
  projectionFontScale: propProjectionFontScale,
  onChangeProjectionFontScale,
  onStepProjectionFontScale,
  activeBibleBanner = null,
}) => {
  const [selectedBook, setSelectedBook] = useState<string>(initialBook);
  const [selectedChapter, setSelectedChapter] = useState<number>(initialChapter);
  const [version, setVersion] = useState<BibleVersion>(defaultVersion);
  const [searchQuery, setSearchQuery] = useState('');
  const [localHighlights, setLocalHighlights] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [verses, setVerses] = useState<BibleVerse[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [quickStep, setQuickStep] = useState<QuickBibleStep>(initialQuickStep);
  const [quickBookQuery, setQuickBookQuery] = useState('');
  const [quickTestament, setQuickTestament] = useState<QuickBibleTestamentFilter>('ALL');
  const [focusedVerseNumber, setFocusedVerseNumber] = useState<number | null>(initialVerse ?? null);
  const [isProjectionSizeOpen, setIsProjectionSizeOpen] = useState(false);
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
  const [internalPerScreen, setInternalPerScreen] = useState<VersesPerTelaoScreen>(() => {
    try {
      return clampVersesPerScreen(localStorage.getItem('ide_app_verses_per_screen'));
    } catch {
      return 2;
    }
  });
  const activePerScreen = clampVersesPerScreen(propVersesPerScreen ?? internalPerScreen);

  const highlights = externalHighlights || localHighlights;

  // Sync drawer target when opened with a new reference from a sermon topic or card
  useEffect(() => {
    if (isOpen) {
      const matched = findBibleBook(initialBook);
      setSelectedBook(matched?.name || initialBook);
      setSelectedChapter(Math.max(1, initialChapter));
      setVersion(defaultVersion);
      setSearchQuery('');
      setQuickStep(initialQuickStep);
      setQuickBookQuery('');
      setFocusedVerseNumber(initialVerse ?? null);
    }
  }, [isOpen, initialBook, initialChapter, initialVerse, defaultVersion, initialQuickStep]);

  const currentBookInfo =
    findBibleBook(selectedBook) || BIBLE_BOOKS[44]; // default Romanos

  // Fetch chapter verses from full 66-book NVI / ARA / NVT Bible service
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsLoading(true);

    fetchBibleChapter(version, currentBookInfo.number, selectedChapter)
      .then((res) => {
        if (!cancelled) {
          setVerses(res.verses);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, version, currentBookInfo.number, selectedChapter]);

  // Scroll target verse into view when loaded or selected via quick grid
  useEffect(() => {
    const activeTarget = focusedVerseNumber ?? initialVerse;
    if (!isOpen || !activeTarget || isLoading || verses.length === 0) return;
    const el = document.getElementById(`drawer-verse-${activeTarget}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isOpen, initialVerse, focusedVerseNumber, isLoading, verses.length]);

  const quickFilteredBooks = filterQuickBibleBooks(BIBLE_BOOKS, quickTestament, quickBookQuery);
  const focusedQuickVerse = findVerseInChapter(verses, focusedVerseNumber);

  const handleQuickSelectBook = (book: BibleBookInfo) => {
    setSelectedBook(book.name);
    setSelectedChapter(1);
    setFocusedVerseNumber(null);
    setSearchQuery('');
    setQuickStep(getStepAfterBookSelect(book));
  };

  const handleQuickSelectChapter = (chapter: number) => {
    setSelectedChapter(chapter);
    setFocusedVerseNumber(null);
    setSearchQuery('');
    setQuickStep('verses');
  };

  const handleQuickSelectVerse = (verseNum: number) => {
    setFocusedVerseNumber(verseNum);
  };

  const handleQuickStepVerse = (delta: -1 | 1) => {
    const nextNum = stepVerseNumber(verses, focusedVerseNumber, delta);
    if (nextNum !== null) {
      setFocusedVerseNumber(nextNum);
    }
  };

  if (!isOpen) return null;

  const filteredVerses = searchQuery.trim()
    ? verses.filter(
        (v) =>
          v.text.toLowerCase().includes(searchQuery.toLowerCase()) ||
          v.verse.toString() === searchQuery.trim()
      )
    : verses;

  const handleVersionChange = (nextVer: BibleVersion) => {
    setVersion(nextVer);
    onChangeVersion?.(nextVer);
  };

  const handleHighlight = (verseNum: number) => {
    if (onToggleHighlight) {
      onToggleHighlight(currentBookInfo.name, selectedChapter, verseNum);
      return;
    }
    const key = `${currentBookInfo.name}_${selectedChapter}_${verseNum}`;
    setLocalHighlights((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = '#E5A93C';
      }
      return next;
    });
  };

  const copyVerse = (v: BibleVerse) => {
    const textToCopy = `"${v.text}" — ${v.book} ${v.chapter}:${v.verse} (${v.version})`;
    navigator.clipboard?.writeText(textToCopy);
    setCopiedId(`${v.chapter}:${v.verse}`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePrevChapter = () => {
    if (selectedChapter > 1) {
      setSelectedChapter((c) => c - 1);
    } else if (currentBookInfo.number > 1) {
      const prevBook = BIBLE_BOOKS[currentBookInfo.number - 2];
      setSelectedBook(prevBook.name);
      setSelectedChapter(prevBook.chaptersCount);
    }
  };

  const handleNextChapter = () => {
    if (selectedChapter < currentBookInfo.chaptersCount) {
      setSelectedChapter((c) => c + 1);
    } else if (currentBookInfo.number < 66) {
      const nextBook = BIBLE_BOOKS[currentBookInfo.number];
      setSelectedBook(nextBook.name);
      setSelectedChapter(1);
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

  const projectVerseFromDrawer = (verseObj: BibleVerse) => {
    if (!onProjectVerse) return;
    if (activePerScreen === 1) {
      onProjectVerse({
        ...verseObj,
        reference: `${verseObj.book} ${verseObj.chapter}:${verseObj.verse}`,
      });
      return;
    }
    const idx = verses.findIndex((item) => item.verse === verseObj.verse);
    const group = idx >= 0 ? verses.slice(idx, idx + 2) : [verseObj];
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

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bible-drawer-title"
    >
      <div className="absolute inset-0" onClick={onClose} />

      <div className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-[#0D121D] border-l border-slate-800 shadow-2xl text-slate-100">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 id="bible-drawer-title" className="font-display text-base font-bold text-white">
                Bíblia Integrada ao Púlpito
              </h2>
              <p className="text-xs text-slate-400">
                66 livros completos · NVI, ARA e NVT sem interromper o cronômetro
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Version Switcher */}
            <div className="flex rounded-lg bg-slate-800 p-0.5 text-xs font-semibold">
              {BIBLE_VERSIONS.map((v) => (
                <button
                  key={v.code}
                  onClick={() => handleVersionChange(v.code)}
                  title={v.name}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    version === v.code
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {v.code}
                </button>
              ))}
            </div>

            <button
              onClick={onClose}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              aria-label="Fechar Bíblia"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Book, Chapter & Quick Verse Navigator Bar */}
        <div className="border-b border-slate-800/80 bg-slate-900/50 px-5 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Step 1: Book Selector Button */}
            <button
              type="button"
              data-testid="drawer-quick-book-btn"
              onClick={() => setQuickStep((prev) => (prev === 'books' ? 'closed' : 'books'))}
              className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors flex items-center gap-1.5 ${
                quickStep === 'books'
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-slate-700 bg-slate-800 text-white hover:border-amber-400/70'
              }`}
              title="Escolher livro da Bíblia"
            >
              <span>{currentBookInfo.name}</span>
              <span className="text-[10px] opacity-75">▾</span>
            </button>

            {/* Step 2: Chapter Selector with Prev/Next */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handlePrevChapter}
                disabled={currentBookInfo.number === 1 && selectedChapter === 1}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-30"
                aria-label="Capítulo anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="drawer-quick-chapter-btn"
                onClick={() => setQuickStep((prev) => (prev === 'chapters' ? 'closed' : 'chapters'))}
                className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-bold transition-colors flex items-center gap-1 ${
                  quickStep === 'chapters'
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-slate-700 bg-slate-800 text-amber-300 hover:border-amber-400/70'
                }`}
                title="Escolher número do capítulo"
              >
                <span>Cap. {selectedChapter}</span>
                <span className="text-[10px] opacity-75">▾</span>
              </button>

              <button
                type="button"
                onClick={handleNextChapter}
                disabled={
                  currentBookInfo.number === 66 &&
                  selectedChapter === currentBookInfo.chaptersCount
                }
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-30"
                aria-label="Próximo capítulo"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Step 3: Verse Numbers Grid Toggle */}
            <button
              type="button"
              data-testid="drawer-quick-verse-btn"
              onClick={() => setQuickStep((prev) => (prev === 'verses' ? 'closed' : 'verses'))}
              className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-bold transition-colors flex items-center gap-1 ${
                quickStep === 'verses'
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-slate-700 bg-slate-800 text-emerald-300 hover:border-amber-400/70'
              }`}
              title="Escolher número do versículo para ler e projetar"
            >
              <span>{focusedVerseNumber ? `Vers. ${focusedVerseNumber}` : 'Versículos'}</span>
              <span className="text-[10px] opacity-75">▾</span>
            </button>

            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                data-testid="drawer-projection-size-toggle"
                onClick={() => {
                  setIsProjectionSizeOpen((prev) => !prev);
                  if (!isProjectionSizeOpen) setQuickStep('closed');
                }}
                aria-expanded={isProjectionSizeOpen}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  isProjectionSizeOpen
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-slate-700 bg-slate-800 text-amber-300 hover:border-amber-400/70'
                }`}
                title="Ajustar tamanho A- / A+ da projeção da Bíblia no Telão"
              >
                <Type className="w-3.5 h-3.5" />
                <span>A-/A+</span>
                <span className="font-mono text-[10px] opacity-85 tabular-nums">
                  {formatFontScalePercent(effectiveProjectionFontScale)}
                </span>
              </button>

              <button
                type="button"
                data-testid="drawer-quick-nav-toggle"
                onClick={() => {
                  setIsProjectionSizeOpen(false);
                  setQuickStep((prev) => (prev === 'closed' ? 'books' : 'closed'));
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  quickStep !== 'closed'
                    ? 'bg-slate-800 text-amber-300 border border-amber-500/40'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{quickStep === 'closed' ? 'Leitura Rápida' : 'Fechar Atalho'}</span>
              </button>
            </div>
          </div>

          {/* Collapsible A- / A+ Projection Font Size Panel */}
          {isProjectionSizeOpen && (
            <BibleProjectionSizeControl
              fontScale={effectiveProjectionFontScale}
              onChangeFontScale={handleChangeProjectionFontScale}
              onStepFontScale={handleStepProjectionFontScale}
              activeBanner={activeBibleBanner}
              variant="compact"
              onClose={() => setIsProjectionSizeOpen(false)}
            />
          )}

          {/* Search box within chapter */}
          {quickStep === 'closed' && !isProjectionSizeOpen && (
            <div className="relative">
              <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Filtrar versículo neste capítulo..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-amber-400 focus:outline-none"
              />
            </div>
          )}

          {/* Quick Navigation Grid Panel: Livros -> Capítulos -> Versículos */}
          {quickStep === 'books' && (
            <div
              data-testid="drawer-quick-books-panel"
              className="rounded-xl border border-slate-700/80 bg-[#0A0E17] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-0.5 text-[11px] font-bold">
                  {(['ALL', 'AT', 'NT'] as QuickBibleTestamentFilter[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setQuickTestament(tab)}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        quickTestament === tab
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab === 'ALL' ? 'Todos (66)' : tab === 'AT' ? 'AT (39)' : 'NT (27)'}
                    </button>
                  ))}
                </div>
                <div className="relative flex-1 min-w-[150px]">
                  <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={quickBookQuery}
                    onChange={(e) => setQuickBookQuery(e.target.value)}
                    placeholder="Filtrar livro (ex: Salmos, João)..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-8 pr-7 py-1.5 text-xs text-white placeholder-slate-400 focus:border-amber-400 focus:outline-none"
                  />
                  {quickBookQuery && (
                    <button
                      type="button"
                      onClick={() => setQuickBookQuery('')}
                      className="absolute right-2 top-1.5 text-slate-400 hover:text-white"
                      aria-label="Limpar filtro de livro"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-60 overflow-y-auto pr-1">
                {quickFilteredBooks.map((book) => {
                  const isCurrent = book.number === currentBookInfo.number;
                  return (
                    <button
                      key={book.id}
                      type="button"
                      data-testid={`drawer-quick-book-${book.id}`}
                      onClick={() => handleQuickSelectBook(book)}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                        isCurrent
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-bold'
                          : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:border-amber-400/60 hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate pr-1">{book.name}</span>
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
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
              data-testid="drawer-quick-chapters-panel"
              className="rounded-xl border border-slate-700/80 bg-[#0A0E17] p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-300">
                  Capítulos de {currentBookInfo.name} ({currentBookInfo.chaptersCount})
                </span>
                <button
                  type="button"
                  onClick={() => setQuickStep('books')}
                  className="text-xs font-semibold text-slate-300 hover:text-amber-300"
                >
                  ‹ Trocar livro
                </button>
              </div>
              <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {Array.from({ length: currentBookInfo.chaptersCount }, (_, idx) => idx + 1).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    data-testid={`drawer-quick-chapter-${ch}`}
                    onClick={() => handleQuickSelectChapter(ch)}
                    className={`h-9 rounded-lg font-mono text-xs font-bold tabular-nums transition-colors ${
                      selectedChapter === ch
                        ? 'bg-amber-500 text-slate-950'
                        : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400'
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
              data-testid="drawer-quick-verses-panel"
              className="rounded-xl border border-slate-700/80 bg-[#0A0E17] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-300">
                  Versículos de {currentBookInfo.name} {selectedChapter}
                </span>
                <div className="flex items-center gap-3 text-xs">
                  {currentBookInfo.chaptersCount > 1 && (
                    <button
                      type="button"
                      onClick={() => setQuickStep('chapters')}
                      className="font-semibold text-slate-300 hover:text-amber-300"
                    >
                      ‹ Capítulos
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuickStep('books')}
                    className="font-semibold text-slate-300 hover:text-amber-300"
                  >
                    Trocar livro
                  </button>
                </div>
              </div>

              {isLoading ? (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>Carregando números dos versículos...</span>
                </div>
              ) : (
                <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 max-h-44 overflow-y-auto pr-1">
                  {verses.map((v) => {
                    const isSelected = focusedVerseNumber === v.verse;
                    return (
                      <button
                        key={v.verse}
                        type="button"
                        data-testid={`drawer-quick-verse-${v.verse}`}
                        onClick={() => handleQuickSelectVerse(v.verse)}
                        className={`h-9 rounded-lg font-mono text-xs font-bold tabular-nums transition-colors ${
                          isSelected
                            ? 'bg-emerald-500 text-slate-950 ring-2 ring-emerald-300/60'
                            : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400 hover:text-amber-300'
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
                  data-testid="drawer-quick-verse-preview"
                  className="rounded-xl border border-emerald-500/40 bg-slate-900/95 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-emerald-300">
                      {focusedQuickVerse.book} {focusedQuickVerse.chapter}:{focusedQuickVerse.verse} · {version}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleQuickStepVerse(-1)}
                        disabled={focusedQuickVerse.verse <= 1}
                        className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400 disabled:opacity-35"
                      >
                        ‹ Ant.
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickStepVerse(1)}
                        disabled={verses.length > 0 && focusedQuickVerse.verse >= verses[verses.length - 1].verse}
                        className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400 disabled:opacity-35"
                      >
                        Próx. ›
                      </button>
                    </div>
                  </div>
                  <p className="text-sm sm:text-base leading-relaxed text-white font-serif">
                    “{stripOuterQuotes(focusedQuickVerse.text)}”
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setQuickStep('closed')}
                      className="text-xs font-semibold text-slate-300 hover:text-amber-300"
                    >
                      Ver no capítulo completo
                    </button>
                    {onProjectVerse && (
                      <button
                        type="button"
                        data-testid="drawer-quick-project-btn"
                        onClick={() => projectVerseFromDrawer(focusedQuickVerse)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors shadow-sm"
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
        </div>

        {/* Verses Content View */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-xl font-bold text-amber-300">
                {currentBookInfo.name} {selectedChapter}
              </h3>
              <span className="text-[11px] text-slate-400">
                {currentBookInfo.testament === 'AT' ? 'Antigo Testamento' : 'Novo Testamento'} ·{' '}
                {BIBLE_VERSIONS.find((v) => v.code === version)?.name}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {onProjectVerse && (
                <div
                  className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[11px] font-mono font-bold tabular-nums"
                  title="Máximo de versículos projetados por vez no Telão"
                >
                  <button
                    type="button"
                    onClick={() => handleSetPerScreen(1)}
                    className={`px-2 py-0.5 rounded-md transition-colors ${
                      activePerScreen === 1
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    1 vers.
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetPerScreen(2)}
                    className={`px-2 py-0.5 rounded-md transition-colors ${
                      activePerScreen === 2
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    2 vers. (máx.)
                  </button>
                </div>
              )}
              <span className="text-xs text-slate-400 font-mono">Versão {version}</span>
            </div>
          </div>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
              <span className="text-xs font-mono">Carregando capítulo completo...</span>
            </div>
          ) : filteredVerses.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
              Nenhum versículo encontrado neste capítulo com o filtro informado.
            </div>
          ) : (
            filteredVerses.map((v) => {
              const key = `${currentBookInfo.name}_${selectedChapter}_${v.verse}`;
              const isHighlighted = !!highlights[key];
              const isTargetInitial = (focusedVerseNumber ?? initialVerse) === v.verse;
              const verseRef = `${currentBookInfo.name} ${selectedChapter}:${v.verse}`;
              const isProjected =
                Boolean(activeProjectedReference) &&
                activeProjectedReference?.toLowerCase().startsWith(verseRef.toLowerCase());

              return (
                <div
                  key={v.verse}
                  id={`drawer-verse-${v.verse}`}
                  onClick={() => projectVerseFromDrawer(v)}
                  className={`group relative rounded-xl p-3.5 transition-all duration-200 border ${
                    onProjectVerse ? 'cursor-pointer' : ''
                  } ${
                    isProjected
                      ? 'bg-emerald-500/15 border-emerald-500/50 ring-1 ring-emerald-500/40'
                      : isHighlighted
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-100 shadow-sm'
                      : isTargetInitial
                      ? 'bg-slate-800/90 border-amber-400/50 ring-1 ring-amber-400/30'
                      : 'bg-slate-900/40 border-slate-800/80 hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span className="font-mono text-xs font-bold text-amber-400 select-none pt-0.5 tabular-nums">
                      {v.verse}
                    </span>
                    <p className="flex-1 text-sm leading-relaxed text-slate-200 font-sans">
                      {v.text}
                    </p>
                  </div>

                  {/* Hover/Tap Quick Actions */}
                  <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] border-t border-slate-800/50 pt-1.5 opacity-80 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleHighlight(v.verse);
                      }}
                      className="flex items-center gap-1 rounded px-2 py-1 text-slate-400 hover:text-amber-300 hover:bg-slate-800 transition-colors"
                      title="Destacar versículo"
                    >
                      <Highlighter className="w-3.5 h-3.5" />
                      <span>{isHighlighted ? 'Desmarcar' : 'Destacar'}</span>
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        copyVerse(v);
                      }}
                      className="flex items-center gap-1 rounded px-2 py-1 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                      title="Copiar texto"
                    >
                      {copiedId === `${v.chapter}:${v.verse}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-400">Copiado</span>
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
                        onClick={(e) => {
                          e.stopPropagation();
                          projectVerseFromDrawer(v);
                        }}
                        className={`flex items-center gap-1 rounded border px-2 py-1 transition-colors ${
                          isProjected
                            ? 'border-emerald-500 bg-emerald-600 text-white font-semibold'
                            : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-amber-500/40 hover:text-amber-300'
                        }`}
                        title="Projetar versículo ao vivo no telão"
                      >
                        {isProjected ? <Check className="w-3.5 h-3.5" /> : <Tv className="w-3.5 h-3.5" />}
                        <span>
                          {isProjected
                            ? 'No Telão'
                            : activePerScreen === 2
                            ? 'Projetar (2)'
                            : 'Projetar (1)'}
                        </span>
                      </button>
                    )}

                    {onInsertVerseToSermon && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onInsertVerseToSermon(v);
                        }}
                        className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-1 text-amber-300 hover:bg-amber-500/30 transition-colors font-medium"
                        title="Inserir na mensagem do púlpito"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        <span>Usar no Tópico</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer info */}
        <div className="border-t border-slate-800 px-5 py-3 text-xs text-slate-400 flex items-center justify-between">
          <span className="font-mono tabular-nums">
            {filteredVerses.length} versículos · {currentBookInfo.name} {selectedChapter} ({version})
          </span>
          <button
            onClick={onClose}
            className="rounded-lg bg-amber-500 px-4 py-1.5 font-semibold text-slate-950 hover:bg-amber-400 transition-colors text-xs"
          >
            Voltar ao Púlpito
          </button>
        </div>
      </div>
    </div>
  );
};
