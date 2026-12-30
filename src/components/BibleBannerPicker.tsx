import React, { useRef, useState } from 'react';
import { Check, Image as ImageIcon, Loader2, Plus, Trash2, X } from 'lucide-react';
import { auth } from '../firebase';
import { compressImageFileToBackgroundAsset } from '../utils/backgroundLibrary';
import { uploadFileToVercelBlob } from '../utils/firebaseStorageSync';
import {
  BibleBannerItem,
  BibleBannerState,
  DEFAULT_BIBLE_BANNERS,
  resolveActiveBibleBanner,
} from '../utils/bibleBanners';
import { DEFAULT_BIBLE_BACKGROUND_IMAGE } from './SlideCanvas';

interface BibleBannerPickerProps {
  state: BibleBannerState;
  onToggleEnabled: (enabled: boolean) => void;
  onSelectBanner: (bannerId: string) => void;
  onAddCustomBanner: (banner: BibleBannerItem) => void;
  onRemoveCustomBanner: (bannerId: string) => void;
  onClose?: () => void;
}

export const BibleBannerPicker: React.FC<BibleBannerPickerProps> = ({
  state,
  onToggleEnabled,
  onSelectBanner,
  onAddCustomBanner,
  onRemoveCustomBanner,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null
  );

  const activeBanner = resolveActiveBibleBanner(state);
  const previewIsLightInk = Boolean(activeBanner && activeBanner.textMode !== 'dark');
  const previewIsCustomDarkInk = Boolean(activeBanner && activeBanner.textMode === 'dark');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    setFeedback(null);
    let addedCount = 0;
    let lastError = '';

    try {
      const selectedFiles = Array.from(files).slice(0, 6);
      const currentUser = auth.currentUser;

      for (const file of selectedFiles) {
        try {
          const asset = await compressImageFileToBackgroundAsset(file);
          let bannerUrl = asset.dataUrl;

          if (currentUser) {
            try {
              const blob = await fetch(asset.dataUrl).then((r) => r.blob());
              const ext = asset.mimeType === 'image/webp' ? '.webp' : '.jpg';
              const uploaded = await uploadFileToVercelBlob({
                uid: currentUser.uid,
                file: blob,
                fileName: `${asset.name}${ext}`,
                contentType: asset.mimeType || 'image/jpeg',
                category: 'backgrounds',
                prefixId: asset.id,
              });
              if (uploaded?.url) {
                bannerUrl = uploaded.url;
              }
            } catch {
              // Keep compressed local data URL if cloud upload is unavailable
            }
          }

          onAddCustomBanner({
            id: `bible-img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            label: asset.name,
            kind: 'image',
            value: bannerUrl,
            textMode: 'light',
            isDefault: false,
          });
          addedCount += 1;
        } catch (err) {
          lastError =
            err instanceof Error ? err.message : 'Não foi possível processar esta imagem.';
        }
      }

      if (addedCount > 0) {
        setFeedback({
          type: 'success',
          text:
            addedCount === 1
              ? 'Banner adicionado e ativado para a projeção da Bíblia.'
              : `${addedCount} banners adicionados e o último foi ativado.`,
        });
      } else if (lastError) {
        setFeedback({ type: 'error', text: lastError });
      }
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <div
      data-testid="bible-banner-picker"
      className="rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900/70 p-4 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#EFECE4] dark:border-slate-800 pb-3">
        <div className="flex items-start justify-between gap-2.5 min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5B700]/15 text-[#9C6F00] dark:text-[#F5B700]">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="font-display text-sm font-bold text-stone-900 dark:text-white leading-tight">
                Banner de Fundo da Bíblia
              </h4>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                Escolha o fundo usado ao projetar versículos no Telão.
              </p>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel de banner da Bíblia"
              className="sm:hidden rounded-lg p-1.5 text-stone-400 hover:bg-stone-200/70 dark:hover:bg-slate-800 hover:text-stone-700 dark:hover:text-white transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={state.enabled}
            data-testid="bible-banner-toggle"
            onClick={() => onToggleEnabled(!state.enabled)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors"
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                state.enabled ? 'bg-[#F5B700]' : 'bg-stone-300 dark:bg-slate-600'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                  state.enabled ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>{state.enabled ? 'Ativado' : 'Usando padrão'}</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel de banner da Bíblia"
              className="hidden sm:inline-flex rounded-lg p-1.5 text-stone-400 hover:bg-stone-200/70 dark:hover:bg-slate-800 hover:text-stone-700 dark:hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content: Swatches + Add Button + Mini Preview */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-7 space-y-3">
          <div>
            <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-2">
              5 Cores Padrão e Suas Imagens
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {DEFAULT_BIBLE_BANNERS.map((banner) => {
                const isSelected = state.enabled && state.activeBannerId === banner.id;
                const isDarkSwatch = banner.textMode === 'light';
                return (
                  <button
                    key={banner.id}
                    type="button"
                    data-testid={`bible-banner-swatch-${banner.id}`}
                    onClick={() => onSelectBanner(banner.id)}
                    aria-label={`Selecionar banner ${banner.label}`}
                    aria-pressed={isSelected}
                    title={`${banner.label} (${banner.value})`}
                    className={`group flex flex-col items-center gap-1 rounded-lg p-1 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B700] ${
                      isSelected
                        ? 'ring-2 ring-[#F5B700] bg-white dark:bg-slate-800 shadow-xs'
                        : 'hover:bg-white/80 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div
                      style={{ backgroundColor: banner.value }}
                      className="relative h-11 w-full rounded-md border border-black/15 dark:border-white/15 flex items-center justify-center overflow-hidden"
                    >
                      <span
                        className={`font-serif italic text-xs font-semibold opacity-75 ${
                          isDarkSwatch ? 'text-white' : 'text-[#1C1917]'
                        }`}
                      >
                        Aa
                      </span>
                      {isSelected && (
                        <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#F5B700] text-stone-950 shadow-xs">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <span className="w-full truncate text-center text-[10px] font-medium text-stone-700 dark:text-slate-300 leading-tight">
                      {banner.label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}

              {/* Add custom image button (+) */}
              <button
                type="button"
                data-testid="bible-banner-add-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                aria-label="Adicionar imagem de banner"
                title="Adicionar imagem do dispositivo"
                className="group flex flex-col items-center gap-1 rounded-lg p-1 transition-all hover:bg-white/80 dark:hover:bg-slate-800/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B700] disabled:opacity-60"
              >
                <div className="h-11 w-full rounded-md border-2 border-dashed border-[#C9C1B0] dark:border-slate-600 bg-white dark:bg-slate-800/80 flex items-center justify-center text-stone-600 dark:text-slate-300 group-hover:border-[#F5B700] group-hover:text-[#9C6F00] dark:group-hover:text-[#F5B700] transition-colors">
                  {isUploading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#D99B00]" />
                  ) : (
                    <Plus className="w-5 h-5" />
                  )}
                </div>
                <span className="w-full truncate text-center text-[10px] font-semibold text-stone-600 dark:text-slate-300 leading-tight">
                  {isUploading ? 'Enviando' : 'Imagem'}
                </span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={handleFileChange}
              className="sr-only"
              data-testid="bible-banner-file-input"
            />
          </div>

          {/* Custom uploaded images list */}
          {state.customBanners.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                Imagens Adicionadas ({state.customBanners.length})
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {state.customBanners.map((banner) => {
                  const isSelected = state.enabled && state.activeBannerId === banner.id;
                  return (
                    <div
                      key={banner.id}
                      className={`group relative rounded-lg overflow-hidden border transition-all ${
                        isSelected
                          ? 'border-[#F5B700] ring-2 ring-[#F5B700]'
                          : 'border-[#E5E0D5] dark:border-slate-700 hover:border-[#F5B700]/70'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`bible-banner-custom-${banner.id}`}
                        onClick={() => onSelectBanner(banner.id)}
                        aria-label={`Selecionar imagem ${banner.label}`}
                        aria-pressed={isSelected}
                        className="block w-full aspect-video relative overflow-hidden bg-slate-900"
                      >
                        <img
                          src={banner.value}
                          alt={banner.label}
                          className="h-full w-full object-cover"
                        />
                        {isSelected && (
                          <span className="absolute top-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#F5B700] text-stone-950 shadow-xs">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveCustomBanner(banner.id);
                        }}
                        aria-label={`Remover banner ${banner.label}`}
                        title="Remover imagem"
                        className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white hover:bg-red-600 transition-colors"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                      <div className="px-1.5 py-0.5 bg-white dark:bg-slate-800 text-[10px] truncate text-stone-700 dark:text-slate-300">
                        {banner.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {feedback && (
            <p
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`text-xs font-medium ${
                feedback.type === 'error'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </div>

        {/* Live 16:9 Mini Preview */}
        <div className="md:col-span-5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-stone-500 dark:text-slate-400">
            <span className="font-bold uppercase tracking-wider">Prévia no Telão</span>
            <span className="truncate max-w-[140px]">
              {activeBanner ? activeBanner.label : 'Padrão'}
            </span>
          </div>
          <div
            data-testid="bible-banner-preview"
            style={
              activeBanner?.kind === 'color'
                ? { backgroundColor: activeBanner.value }
                : undefined
            }
            className={`relative aspect-video w-full overflow-hidden rounded-lg border border-[#E5E0D5] dark:border-slate-700 shadow-xs flex flex-col justify-between p-3 select-none ${
              !activeBanner
                ? 'bg-white text-[#0B2545]'
                : previewIsLightInk
                ? 'bg-[#0B1D3A] text-white'
                : 'bg-[#F6F1E3] text-[#1C1917]'
            }`}
          >
            {(!activeBanner || activeBanner.kind === 'image') && (
              <>
                <img
                  src={activeBanner?.value || DEFAULT_BIBLE_BACKGROUND_IMAGE}
                  alt="Prévia do banner da Bíblia"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                />
                {activeBanner?.kind === 'image' && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 ${
                      previewIsLightInk
                        ? 'bg-gradient-to-t from-black/68 via-black/48 to-black/58'
                        : 'bg-gradient-to-br from-[#FFFDF9]/80 via-[#FAF5EA]/70 to-[#F5EEDB]/66'
                    }`}
                  />
                )}
              </>
            )}

            <div
              className={`relative z-10 flex items-center justify-between text-[8px] font-mono uppercase tracking-widest border-b pb-1 ${
                previewIsLightInk
                  ? 'border-white/20 text-white/80'
                  : previewIsCustomDarkInk
                  ? 'border-[#1C1917]/15 text-[#1C1917]/75'
                  : 'border-[#0B2545]/20 text-[#0B2545]/80'
              }`}
            >
              <span>Palavra no Telão</span>
              <span>NVI</span>
            </div>

            <div className="relative z-10 my-auto text-center px-1 space-y-1">
              <p className="font-serif italic text-[11px] sm:text-xs font-semibold leading-snug line-clamp-2">
                “Porque Deus amou o mundo de tal maneira que deu o seu Filho unigênito...”
              </p>
              <span
                className={`block font-mono text-[9px] font-bold tracking-wider ${
                  previewIsLightInk
                    ? 'text-amber-300'
                    : previewIsCustomDarkInk
                    ? 'text-[#8C5B00]'
                    : 'text-[#103D87]'
                }`}
              >
                — João 3:16
              </span>
            </div>

            <div
              className={`relative z-10 text-[7px] font-mono border-t pt-1 flex items-center justify-between ${
                previewIsLightInk
                  ? 'border-white/20 text-white/75'
                  : previewIsCustomDarkInk
                  ? 'border-[#1C1917]/15 text-[#1C1917]/70'
                  : 'border-[#0B2545]/20 text-[#0B2545]/75'
              }`}
            >
              <span>Bíblia Sagrada</span>
              <span>16:9</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
