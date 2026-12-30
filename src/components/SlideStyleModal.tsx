import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Edit2,
  Image as ImageIcon,
  Layers,
  Link as LinkIcon,
  Loader2,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import {
  Sermon,
  SlideBackgroundAsset,
  SlideBackgroundPreset,
  SlideTheme,
} from '../types';
import {
  compressImageFileToBackgroundAsset,
  createBackgroundAssetFromUrl,
} from '../utils/backgroundLibrary';
import { uploadFileToVercelBlob } from '../utils/firebaseStorageSync';
import { formatReadableError } from '../utils/errorFormat';
import { SLIDE_BACKGROUND_ASSETS, SLIDE_BACKGROUND_LABELS } from '../utils/slideArt';
import { resolveTopicSlide } from '../utils/slideUtils';
import { clampSlideFontScale } from '../utils/versePagination';
import { SlideCanvas } from './SlideCanvas';

interface SlideStyleModalProps {
  isOpen: boolean;
  onClose: () => void;
  sermon: Sermon;
  initialTopicIndex?: number;
  slideTheme: SlideTheme;
  onUpdateSermon: (sermon: Sermon) => void;
  backgroundAssets: SlideBackgroundAsset[];
  onAddBackgroundAssets: (assets: SlideBackgroundAsset[]) => void;
  onRenameBackgroundAsset: (id: string, name: string) => void;
  onDeleteBackgroundAsset: (id: string) => void;
}

const PRESET_KEYS = Object.keys(SLIDE_BACKGROUND_ASSETS) as SlideBackgroundPreset[];

export const SlideStyleModal: React.FC<SlideStyleModalProps> = ({
  isOpen,
  onClose,
  sermon,
  initialTopicIndex = 0,
  slideTheme,
  onUpdateSermon,
  backgroundAssets,
  onAddBackgroundAssets,
  onRenameBackgroundAsset,
  onDeleteBackgroundAsset,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(initialTopicIndex);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [urlNameInput, setUrlNameInput] = useState('');
  const [editingBgId, setEditingBgId] = useState<string | null>(null);
  const [editingBgName, setEditingBgName] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const clamped = Math.min(
        Math.max(0, initialTopicIndex),
        Math.max(0, sermon.topics.length - 1)
      );
      setSelectedIndex(clamped);
      setUploadError(null);
      setStatusFeedback(null);
    }
  }, [isOpen, initialTopicIndex, sermon.topics.length]);

  if (!isOpen || sermon.topics.length === 0) return null;

  const safeIndex = Math.min(Math.max(0, selectedIndex), sermon.topics.length - 1);
  const activeTopic = sermon.topics[safeIndex];
  const resolvedSlide = resolveTopicSlide(activeTopic, safeIndex, slideTheme);

  const currentCustomBg =
    activeTopic.customBackgroundUrl ?? resolvedSlide.customBackgroundUrl;
  const currentFontScale = clampSlideFontScale(
    activeTopic.fontScale ?? resolvedSlide.fontScale ?? 1.0
  );
  const isNoPhoto = currentCustomBg === 'none' || currentCustomBg === 'solid';

  const flashStatus = (msg: string) => {
    setStatusFeedback(msg);
    setTimeout(() => {
      setStatusFeedback((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  const applyUpdateToTopic = (
    topicIndex: number,
    updater: (topic: Sermon['topics'][number]) => Sermon['topics'][number]
  ) => {
    const nextTopics = sermon.topics.map((t, i) => (i === topicIndex ? updater(t) : t));
    onUpdateSermon({
      ...sermon,
      topics: nextTopics,
      updatedAt: new Date().toISOString().split('T')[0],
    });
  };

  const handleSetCustomBackground = (url: string | undefined, preset?: SlideBackgroundPreset) => {
    applyUpdateToTopic(safeIndex, (t) => {
      const baseSlide = resolveTopicSlide(t, safeIndex, slideTheme);
      return {
        ...t,
        customBackgroundUrl: url,
        slide: {
          ...baseSlide,
          customBackgroundUrl: url,
          backgroundPreset: preset ?? baseSlide.backgroundPreset,
        },
      };
    });
  };

  const handleApplyBackgroundToAll = () => {
    const targetUrl = currentCustomBg;
    const targetPreset = resolvedSlide.backgroundPreset;
    const nextTopics = sermon.topics.map((t, idx) => {
      const baseSlide = resolveTopicSlide(t, idx, slideTheme);
      return {
        ...t,
        customBackgroundUrl: targetUrl,
        slide: {
          ...baseSlide,
          customBackgroundUrl: targetUrl,
          backgroundPreset: targetPreset ?? baseSlide.backgroundPreset,
        },
      };
    });
    onUpdateSermon({
      ...sermon,
      topics: nextTopics,
      updatedAt: new Date().toISOString().split('T')[0],
    });
    flashStatus(`Fundo aplicado em todos os ${sermon.topics.length} slides.`);
  };

  const handleChangeFontScale = (nextScaleRaw: number) => {
    const nextScale = clampSlideFontScale(nextScaleRaw);
    applyUpdateToTopic(safeIndex, (t) => {
      const baseSlide = resolveTopicSlide(t, safeIndex, slideTheme);
      return {
        ...t,
        fontScale: nextScale,
        slide: {
          ...baseSlide,
          fontScale: nextScale,
        },
      };
    });
  };

  const handleApplyFontScaleToAll = () => {
    const nextTopics = sermon.topics.map((t, idx) => {
      const baseSlide = resolveTopicSlide(t, idx, slideTheme);
      return {
        ...t,
        fontScale: currentFontScale,
        slide: {
          ...baseSlide,
          fontScale: currentFontScale,
        },
      };
    });
    onUpdateSermon({
      ...sermon,
      topics: nextTopics,
      updatedAt: new Date().toISOString().split('T')[0],
    });
    flashStatus(`Tamanho ${Math.round(currentFontScale * 100)}% aplicado em todos os slides.`);
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    setUploadError(null);
    const created: SlideBackgroundAsset[] = [];

    try {
      const slice = Array.from(files).slice(0, 12);
      let uploadedToBlob = false;
      for (const file of slice) {
        const asset = await compressImageFileToBackgroundAsset(file);
        try {
          const blob = await fetch(asset.dataUrl).then((r) => r.blob());
          const ext = asset.mimeType === 'image/webp' ? '.webp' : '.jpg';
          const uploaded = await uploadFileToVercelBlob({
            file: blob,
            fileName: `${asset.name}${ext}`,
            contentType: asset.mimeType || 'image/jpeg',
            category: 'backgrounds',
            prefixId: asset.id,
          });
          asset.dataUrl = uploaded.url;
          uploadedToBlob = true;
        } catch {
          // Keep compressed local data URL if Vercel Blob is unavailable
        }
        created.push(asset);
      }
      if (created.length > 0) {
        onAddBackgroundAssets(created);
        handleSetCustomBackground(created[0].dataUrl);
        flashStatus(
          created.length === 1
            ? `Fundo "${created[0].name}" salvo${uploadedToBlob ? ' no Vercel Blob' : ' localmente'} e aplicado no Slide ${safeIndex + 1}.`
            : `${created.length} fundos salvos${uploadedToBlob ? ' no Vercel Blob' : ' localmente'}!`
        );
      }
    } catch (err: unknown) {
      setUploadError(
        formatReadableError(err, 'Não foi possível processar a imagem selecionada.')
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleAddByUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    try {
      const asset = createBackgroundAssetFromUrl(urlInput, urlNameInput);
      onAddBackgroundAssets([asset]);
      handleSetCustomBackground(asset.dataUrl);
      setUrlInput('');
      setUrlNameInput('');
      flashStatus(`Fundo "${asset.name}" salvo no banco e aplicado no Slide ${safeIndex + 1}.`);
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : 'URL inválida para imagem de fundo.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="slide-style-modal-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#0D121D] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] dark:border-slate-800 px-5 py-4 bg-[#FAF8F4] dark:bg-slate-900/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5B700]/20 text-[#9C6F00] dark:text-[#F5B700] shrink-0">
              <Palette className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="slide-style-modal-title"
                className="font-display text-sm sm:text-base font-bold text-stone-900 dark:text-white truncate"
              >
                Banco de Fundos &amp; Texto Individual do Slide
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400 truncate">
                Personalize o fundo e o tamanho da letra de cada slide da mensagem “{sermon.title}”
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-stone-500 dark:text-slate-400 hover:bg-stone-200/70 dark:hover:bg-slate-800 hover:text-stone-900 dark:hover:text-white transition-colors"
            aria-label="Fechar editor de fundos"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Individual Slide Selector Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#EFECE4] dark:border-slate-800 bg-white dark:bg-[#0B0F17] px-5 py-2.5">
          <span className="text-[11px] font-mono uppercase tracking-wider text-stone-400 dark:text-slate-500 mr-1 shrink-0">
            Slide:
          </span>
          {sermon.topics.map((t, idx) => {
            const isSelected = idx === safeIndex;
            const hasCustom = Boolean(t.customBackgroundUrl && t.customBackgroundUrl !== 'none');
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedIndex(idx)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-all whitespace-nowrap shrink-0 tabular-nums ${
                  isSelected
                    ? 'border-[#F5B700] bg-[#F5B700] text-stone-950 font-bold shadow-2xs'
                    : 'border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 text-stone-700 dark:text-slate-300 hover:border-[#F5B700]/70'
                }`}
                title={t.title}
              >
                <span>
                  {idx + 1}. {t.title.slice(0, 18)}
                  {t.title.length > 18 ? '…' : ''}
                </span>
                {hasCustom && (
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      isSelected ? 'bg-stone-900' : 'bg-[#D99B00]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Main 2-column body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Live Slide Preview + Text Scale Controls */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono font-bold uppercase tracking-wider text-[#9C6F00] dark:text-[#F5B700] tabular-nums">
                Prévia Ao Vivo · Slide {safeIndex + 1} de {sermon.topics.length}
              </span>
              <button
                type="button"
                onClick={handleApplyBackgroundToAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5 text-[#D99B00]" />
                <span>Aplicar este fundo em todos</span>
              </button>
            </div>

            <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-[#141820] p-3">
              <SlideCanvas
                sermonTitle={sermon.title}
                mainPassage={sermon.mainPassage}
                topics={sermon.topics}
                currentTopicIndex={safeIndex}
                isBlackout={false}
                slideTheme={slideTheme}
                aspectRatio={sermon.presentationAspect || '16:9'}
                respectSlideTheme
              />
            </div>

            {/* Slide Font Scale Card */}
            <div className="rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Type className="w-4 h-4 text-[#D99B00]" />
                  <span className="text-xs font-bold text-stone-900 dark:text-white">
                    Tamanho do Texto neste Slide
                  </span>
                </div>
                <span className="font-mono text-xs font-bold text-[#9C6F00] dark:text-[#F5B700] tabular-nums">
                  {Math.round(currentFontScale * 100)}%
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleChangeFontScale(currentFontScale - 0.05)}
                  disabled={currentFontScale <= 0.75}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  aria-label="Diminuir texto do slide"
                >
                  <Minus className="w-3.5 h-3.5" />
                  <span>A-</span>
                </button>

                <input
                  type="range"
                  min={75}
                  max={150}
                  step={5}
                  value={Math.round(currentFontScale * 100)}
                  onChange={(e) => handleChangeFontScale(Number(e.target.value) / 100)}
                  aria-label="Escala de tamanho do texto do slide"
                  className="flex-1 min-w-[110px] accent-[#F5B700] cursor-pointer"
                />

                <button
                  type="button"
                  onClick={() => handleChangeFontScale(currentFontScale + 0.05)}
                  disabled={currentFontScale >= 1.5}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  aria-label="Aumentar texto do slide"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>A+</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleChangeFontScale(1.0)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-stone-600 dark:text-slate-300 hover:border-[#F5B700] transition-colors whitespace-nowrap shrink-0"
                  title="Restaurar tamanho padrão (100%)"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>100%</span>
                </button>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleApplyFontScaleToAll}
                  className="text-[11px] font-semibold text-[#9C6F00] dark:text-[#F5B700] hover:underline"
                >
                  Aplicar tamanho {Math.round(currentFontScale * 100)}% em todos os slides
                </button>
              </div>
            </div>

            {statusFeedback && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>{statusFeedback}</span>
              </div>
            )}
          </div>

          {/* Right Column: Attached Background Database + Built-in Presets */}
          <div className="lg:col-span-6 space-y-5">
            {/* Banco de Fundos Anexados */}
            <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-[#D99B00]" />
                    <span>Banco de Fundos Anexados ({backgroundAssets.length})</span>
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400">
                    Suas imagens ficam salvas no banco local e sincronizadas na sua conta para usar em qualquer slide.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-3.5 py-2 text-xs font-bold text-stone-950 shadow-xs disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {isUploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{isUploading ? 'Salvando...' : 'Anexar Imagem'}</span>
                </button>
              </div>

              {/* Add by external link */}
              <form onSubmit={handleAddByUrl} className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[170px]">
                  <LinkIcon className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-2.5" />
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="Ou cole o link de uma imagem (https://...)"
                    className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={urlNameInput}
                  onChange={(e) => setUrlNameInput(e.target.value)}
                  placeholder="Nome (opcional)"
                  className="w-28 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!urlInput.trim()}
                  className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  Salvar Link
                </button>
              </form>

              {uploadError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"
                >
                  {uploadError}
                </div>
              )}

              {backgroundAssets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D8D0C0] dark:border-slate-700 bg-white/70 dark:bg-slate-950/50 p-5 text-center text-xs text-stone-500 dark:text-slate-400">
                  Nenhum fundo anexado ainda. Clique em <strong>Anexar Imagem</strong> acima para enviar fotos do seu computador ou celular para o banco de fundos.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
                  {backgroundAssets.map((asset) => {
                    const isSelected = currentCustomBg === asset.dataUrl;
                    const isRenaming = editingBgId === asset.id;

                    return (
                      <div
                        key={asset.id}
                        className={`group rounded-xl border overflow-hidden transition-all bg-white dark:bg-slate-950 ${
                          isSelected
                            ? 'border-[#F5B700] ring-2 ring-[#F5B700]/45'
                            : 'border-[#E5E0D5] dark:border-slate-800 hover:border-[#F5B700]/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            handleSetCustomBackground(asset.dataUrl);
                            flashStatus(`Fundo "${asset.name}" aplicado no Slide ${safeIndex + 1}.`);
                          }}
                          className="relative block w-full aspect-video bg-slate-900 overflow-hidden cursor-pointer"
                          title={`Aplicar "${asset.name}" no Slide ${safeIndex + 1}`}
                        >
                          <img
                            src={asset.dataUrl}
                            alt={asset.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          {isSelected && (
                            <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-md bg-[#F5B700] px-1.5 py-0.5 text-[10px] font-bold text-stone-950 shadow">
                              <Check className="w-2.5 h-2.5" />
                              Ativo
                            </span>
                          )}
                        </button>

                        <div className="p-2 flex items-center justify-between gap-1">
                          {isRenaming ? (
                            <div className="flex items-center gap-1 w-full">
                              <input
                                type="text"
                                value={editingBgName}
                                onChange={(e) => setEditingBgName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && editingBgName.trim()) {
                                    onRenameBackgroundAsset(asset.id, editingBgName.trim());
                                    setEditingBgId(null);
                                  }
                                }}
                                autoFocus
                                className="flex-1 min-w-0 rounded border border-[#F5B700] bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[11px] text-stone-900 dark:text-white focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingBgName.trim()) {
                                    onRenameBackgroundAsset(asset.id, editingBgName.trim());
                                  }
                                  setEditingBgId(null);
                                }}
                                className="p-1 text-emerald-600 dark:text-emerald-400"
                                aria-label="Salvar nome do fundo"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span
                                className="text-[11px] font-semibold text-stone-800 dark:text-slate-200 truncate"
                                title={asset.name}
                              >
                                {asset.name}
                              </span>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBgId(asset.id);
                                    setEditingBgName(asset.name);
                                  }}
                                  className="p-1 rounded text-stone-400 hover:text-[#D99B00]"
                                  title="Renomear fundo"
                                  aria-label={`Renomear ${asset.name}`}
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteBackgroundAsset(asset.id);
                                    if (currentCustomBg === asset.dataUrl) {
                                      handleSetCustomBackground(undefined);
                                    }
                                  }}
                                  className="p-1 rounded text-stone-400 hover:text-rose-500"
                                  title="Excluir do banco de fundos"
                                  aria-label={`Excluir ${asset.name}`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Built-in Sanctuary Presets & Clean Gradient */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#D99B00]" />
                  <span>Fundos Prontos &amp; Gradiente Limpo</span>
                </h3>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {/* Clean Gradient (No photo) */}
                <button
                  type="button"
                  onClick={() => {
                    handleSetCustomBackground('none');
                    flashStatus(`Gradiente limpo aplicado no Slide ${safeIndex + 1}.`);
                  }}
                  className={`rounded-xl border overflow-hidden text-left transition-all ${
                    isNoPhoto
                      ? 'border-[#F5B700] ring-2 ring-[#F5B700]/45'
                      : 'border-[#E5E0D5] dark:border-slate-800 hover:border-[#F5B700]/70'
                  }`}
                >
                  <div className="aspect-video w-full bg-gradient-to-br from-[#23190B] via-[#0B1019] to-[#020306] flex items-center justify-center">
                    <span className="font-mono text-[10px] font-bold text-amber-300 uppercase tracking-wider">
                      Gradiente
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-slate-950 text-[11px] font-semibold text-stone-800 dark:text-slate-200 truncate">
                    Sem Foto (Gradiente)
                  </div>
                </button>

                {PRESET_KEYS.map((preset) => {
                  const isActivePreset =
                    !currentCustomBg && resolvedSlide.backgroundPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        handleSetCustomBackground(undefined, preset);
                        flashStatus(
                          `Fundo "${SLIDE_BACKGROUND_LABELS[preset]}" aplicado no Slide ${safeIndex + 1}.`
                        );
                      }}
                      className={`rounded-xl border overflow-hidden text-left transition-all ${
                        isActivePreset
                          ? 'border-[#F5B700] ring-2 ring-[#F5B700]/45'
                          : 'border-[#E5E0D5] dark:border-slate-800 hover:border-[#F5B700]/70'
                      }`}
                    >
                      <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                        <img
                          src={SLIDE_BACKGROUND_ASSETS[preset]}
                          alt={SLIDE_BACKGROUND_LABELS[preset]}
                          className="h-full w-full object-cover"
                        />
                        {isActivePreset && (
                          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded bg-[#F5B700] px-1.5 py-0.5 text-[10px] font-bold text-stone-950">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <div className="px-2.5 py-1.5 bg-white dark:bg-slate-950 text-[11px] font-semibold text-stone-800 dark:text-slate-200 truncate">
                        {SLIDE_BACKGROUND_LABELS[preset]}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/70 px-5 py-3">
          <span className="text-xs text-stone-500 dark:text-slate-400">
            Todas as alterações são salvas automaticamente na mensagem e refletem ao vivo no Telão.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-5 py-2 text-xs font-bold text-stone-950 transition-colors whitespace-nowrap shrink-0"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
};
