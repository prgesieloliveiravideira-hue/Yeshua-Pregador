import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  ChevronRight,
  Clock,
  FileImage,
  FileText,
  FileUp,
  Folder,
  MessageSquare,
  Monitor,
  MoreHorizontal,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  Presentation,
  Quote,
  Sparkles,
  Star,
  Tablet,
  X,
  CalendarCheck,
} from 'lucide-react';
import heroArtwork from '../assets/images/preacher_hope_hero_1796843693617.jpg';
import { QuickNote, ScheduleEvent, Sermon } from '../types';
import type { WizardStartMode } from './AiPresentationWizardModal';
import { usePWAInstall } from '../utils/pwaInstall';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeDashboardProps {
  userName?: string | null;
  activeSermon: Sermon | null;
  sermonsCount: number;
  events: ScheduleEvent[];
  foldersCount: number;
  notes: QuickNote[];
  onStartPreaching: (sermon: Sermon) => void;
  onEditActiveSermon: (sermon: Sermon) => void;
  onOpenSchedule: () => void;
  onOpenMessages: (options?: { view?: 'folders' | 'favorites'; folderName?: string }) => void;
  onOpenNotes: () => void;
  onOpenProjector: () => void;
  onOpenTimer: () => void;
  onOpenImport: () => void;
  onOpenFlourish: () => void;
  onOpenAiPresentation?: (source?: WizardStartMode) => void;
  onCreateBlankSermon: () => void;
  onOpenBiblePassage: (bookName: string, chapter: number, verse?: number) => void;
}

const DAILY_VERSES = [
  {
    reference: 'Provérbios 3:5',
    book: 'Provérbios',
    chapter: 3,
    verse: 5,
    text: 'Confie no Senhor de todo o seu coração e não se apoie em seu próprio entendimento.',
  },
  {
    reference: 'Romanos 8:28',
    book: 'Romanos',
    chapter: 8,
    verse: 28,
    text: 'Sabemos que Deus age em todas as coisas para o bem daqueles que o amam, dos que foram chamados de acordo com o seu propósito.',
  },
  {
    reference: 'Filipenses 4:13',
    book: 'Filipenses',
    chapter: 4,
    verse: 13,
    text: 'Tudo posso naquele que me fortalece.',
  },
  {
    reference: 'Salmos 23:1',
    book: 'Salmos',
    chapter: 23,
    verse: 1,
    text: 'O Senhor é o meu pastor; de nada terei falta.',
  },
];

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  userName,
  activeSermon,
  sermonsCount,
  events,
  foldersCount,
  notes,
  onStartPreaching,
  onEditActiveSermon,
  onOpenSchedule,
  onOpenMessages,
  onOpenNotes,
  onOpenProjector,
  onOpenTimer,
  onOpenImport,
  onOpenFlourish,
  onOpenAiPresentation,
  onCreateBlankSermon,
  onOpenBiblePassage,
}) => {
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showFabMenu, setShowFabMenu] = useState(false);
  const [installBannerDismissed, setInstallBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem('yeshua_pwa_tablet_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const { isAndroid, isTablet, isInstalled } = usePWAInstall();

  const handleDismissInstallBanner = () => {
    setInstallBannerDismissed(true);
    try {
      localStorage.setItem('yeshua_pwa_tablet_banner_dismissed', '1');
    } catch {
      // Ignore storage failures
    }
  };

  const upperGreetingName = (userName || 'PREGADOR').trim().toUpperCase();

  const upcomingEvents = events.filter((ev) => ev.status === 'scheduled').slice(0, 2);

  // Calculate outline completion / readiness percentage cleanly
  const totalTopics = activeSermon?.topics.length || 1;
  const completedCount = activeSermon
    ? activeSermon.topics.filter((t) => t.completed).length
    : 0;
  const populatedCount = activeSermon
    ? activeSermon.topics.filter(
        (t) => Boolean(t.title?.trim()) && (t.notes?.length > 0 || Boolean(t.scriptureReference))
      ).length
    : 0;
  const progressPercent =
    completedCount > 0
      ? Math.round((completedCount / totalTopics) * 100)
      : Math.round((populatedCount / totalTopics) * 100);

  const dailyVerse = DAILY_VERSES[0];

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      {/* Row 1: Greeting Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-stone-900 dark:text-white leading-tight">
            Olá, <span className="text-[#F5B700]">{upperGreetingName}</span>
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-slate-400 mt-0.5">
            Prepare sua mensagem. Deus usa o que você prepara.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSchedule}
          className="inline-flex items-center gap-2 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] px-4 py-2 text-xs font-semibold text-stone-700 dark:text-slate-200 shadow-2xs hover:border-[#F5B700] transition-colors whitespace-nowrap shrink-0"
        >
          <Calendar className="w-3.5 h-3.5 text-stone-500 dark:text-slate-400 shrink-0" />
          <span>Ver agenda completa</span>
          <ChevronRight className="w-3.5 h-3.5 text-stone-400 shrink-0" />
        </button>
      </div>

      {/* Tablet / Android Install Prompt Strip (visible only when running in browser on Android/Tablet) */}
      {(isAndroid || isTablet) && !isInstalled && !installBannerDismissed && (
        <div
          data-testid="tablet-pwa-install-banner"
          className="rounded-2xl border border-[#F5B700]/45 bg-[#FDF8EC] dark:bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Tablet className="w-4 h-4 text-[#B8860B] dark:text-[#F5B700] shrink-0" />
            <p className="text-xs font-semibold text-stone-800 dark:text-slate-100">
              Usar YESHUA como app no Tablet / Celular (inclusive Android mais antigo)
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="card" />
            <button
              type="button"
              onClick={handleDismissInstallBanner}
              aria-label="Ocultar aviso de instalação"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/60 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Row 2: Featured Sermon Hero Card ("SUA PRÓXIMA PREGAÇÃO") */}
      <section className="relative overflow-hidden rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FDF8EC] dark:bg-[#131926] shadow-sm min-h-[210px] flex items-center">
        {/* Right-aligned editorial artwork with seamless gradient blend */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-full sm:w-[58%] overflow-hidden"
        >
          <img
            src={heroArtwork}
            alt=""
            className="h-full w-full object-cover object-center opacity-35 sm:opacity-95"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#FDF8EC] via-[#FDF8EC]/90 to-transparent dark:from-[#131926] dark:via-[#131926]/90 dark:to-transparent" />
        </div>

        {/* Left text content & CTA */}
        <div className="relative z-10 max-w-lg p-6 sm:p-8 space-y-4">
          {activeSermon ? (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#B8860B] dark:text-[#F5B700]">
                  SUA PRÓXIMA PREGAÇÃO
                </span>
                {Array.isArray(activeSermon.preachedRecords) &&
                  activeSermon.preachedRecords.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-semibold">
                      <CalendarCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Já Ministrada ({activeSermon.preachedRecords.length}x)</span>
                    </span>
                  )}
              </div>

              <h2 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-stone-950 dark:text-white leading-[1.15]">
                {activeSermon.title}
              </h2>

              <div className="flex flex-col items-start gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onStartPreaching(activeSermon)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-5 py-2.5 text-sm font-bold text-stone-950 shadow-sm active:scale-[0.98] transition-all whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span>Iniciar Pregação</span>
                </button>

                <button
                  type="button"
                  onClick={() => onEditActiveSermon(activeSermon)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9C6F00] dark:text-amber-300 underline underline-offset-4 hover:text-[#785400] dark:hover:text-amber-200 transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                  <span>Editar sermão</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#B8860B] dark:text-[#F5B700]">
                ESTOQUE DE MENSAGENS
              </span>

              <h2 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-stone-950 dark:text-white leading-[1.15]">
                Nenhuma mensagem salva ainda
              </h2>

              <p className="text-xs sm:text-sm text-stone-600 dark:text-slate-300">
                Crie sua primeira mensagem do zero, importe seu Word/PDF ou conecte sua conta para baixar seu estoque.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onCreateBlankSermon}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-5 py-2.5 text-sm font-bold text-stone-950 shadow-sm active:scale-[0.98] transition-all whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Nova Mensagem</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenImport}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 px-4 py-2.5 text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors whitespace-nowrap"
                >
                  <FileUp className="w-3.5 h-3.5 text-[#D99B00]" />
                  <span>Importar Word / PDF</span>
                </button>

                {onOpenAiPresentation && (
                  <button
                    type="button"
                    onClick={() => onOpenAiPresentation('new-idea')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 px-4 py-2.5 text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors whitespace-nowrap"
                  >
                    <Presentation className="w-3.5 h-3.5 text-[#D99B00]" />
                    <span>Criar Slides por IA</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Row 3: Split Row — Próximos Compromissos (5 cols) + Resumo do App (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Próximos Compromissos */}
        <section className="lg:col-span-5 rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm flex flex-col justify-between min-h-[168px]">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-stone-600 dark:text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
              <span>PRÓXIMOS COMPROMISSOS</span>
            </div>

            {upcomingEvents.length === 0 ? (
              <p className="text-xs text-stone-400 dark:text-slate-500 pt-1">
                Nenhum compromisso próximo.
              </p>
            ) : (
              <div className="space-y-2">
                {upcomingEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={onOpenSchedule}
                    className="w-full text-left rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/50 px-3 py-2 hover:border-[#F5B700]/60 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#B8860B] dark:text-amber-400 tabular-nums">
                      <span>
                        {ev.date} · {ev.time}
                      </span>
                      <span className="text-stone-400 dark:text-slate-500">
                        {ev.durationMinutes} min
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-stone-800 dark:text-slate-100 truncate mt-0.5">
                      {ev.title}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 flex justify-end">
            <button
              type="button"
              onClick={onOpenSchedule}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#B8860B] dark:text-[#F5B700] hover:underline"
            >
              <span>Ver agenda</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* Right: Resumo do App (4 clickable KPI tiles) */}
        <section className="lg:col-span-7 rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-stone-600 dark:text-slate-300 mb-3.5">
            <BarChart3 className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
            <span>RESUMO DO APP</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => onOpenMessages({ folderName: 'Pregação' })}
              className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3.5 text-center hover:border-[#F5B700]/70 transition-colors cursor-pointer"
            >
              <MessageSquare className="w-4 h-4 text-[#D99B00] mx-auto mb-1.5" />
              <div className="font-display text-2xl font-extrabold text-stone-900 dark:text-white tabular-nums leading-none">
                {sermonsCount}
              </div>
              <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-200 mt-1.5">
                Mensagens
              </div>
              <div className="text-[10px] text-stone-400 dark:text-slate-500">criadas</div>
            </button>

            <button
              type="button"
              onClick={onOpenSchedule}
              className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3.5 text-center hover:border-[#F5B700]/70 transition-colors cursor-pointer"
            >
              <Calendar className="w-4 h-4 text-[#D99B00] mx-auto mb-1.5" />
              <div className="font-display text-2xl font-extrabold text-stone-900 dark:text-white tabular-nums leading-none">
                {events.length}
              </div>
              <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-200 mt-1.5">
                Eventos
              </div>
              <div className="text-[10px] text-stone-400 dark:text-slate-500">na agenda</div>
            </button>

            <button
              type="button"
              onClick={() => onOpenMessages({ view: 'folders' })}
              className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3.5 text-center hover:border-[#F5B700]/70 transition-colors cursor-pointer"
            >
              <Folder className="w-4 h-4 text-[#D99B00] mx-auto mb-1.5" />
              <div className="font-display text-2xl font-extrabold text-stone-900 dark:text-white tabular-nums leading-none">
                {foldersCount}
              </div>
              <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-200 mt-1.5">
                Pastas
              </div>
              <div className="text-[10px] text-stone-400 dark:text-slate-500">organizadas</div>
            </button>

            <button
              type="button"
              onClick={onOpenNotes}
              className="rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 p-3.5 text-center hover:border-[#F5B700]/70 transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4 text-[#D99B00] mx-auto mb-1.5" />
              <div className="font-display text-2xl font-extrabold text-stone-900 dark:text-white tabular-nums leading-none">
                {notes.length}
              </div>
              <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-200 mt-1.5">
                Anotações
              </div>
              <div className="text-[10px] text-stone-400 dark:text-slate-500">criadas</div>
            </button>
          </div>
        </section>
      </div>

      {/* Row 4: Continue de Onde Parou */}
      {activeSermon && (
        <section className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-3.5">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-stone-600 dark:text-slate-300">
            <PlayCircle className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
            <span>CONTINUE DE ONDE PAROU</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-full sm:w-28 h-20 rounded-xl overflow-hidden border border-[#E5E0D5] dark:border-slate-800 shrink-0 bg-stone-900">
              <img
                src={heroArtwork}
                alt={activeSermon.title}
                className="h-full w-full object-cover object-center"
              />
            </div>

            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display text-sm sm:text-base font-bold text-stone-900 dark:text-white truncate">
                  {activeSermon.title}
                </h3>
                {Array.isArray(activeSermon.preachedRecords) && activeSermon.preachedRecords.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-semibold">
                    <CalendarCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Ministrada ({activeSermon.preachedRecords.length}x)</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 dark:text-slate-400 truncate">
                {activeSermon.theme || activeSermon.mainPassage}
              </p>
              <div className="flex items-center gap-3 pt-1">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EAE5DA] dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-[#F5B700] transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="text-[11px] font-semibold text-stone-500 dark:text-slate-400 tabular-nums shrink-0">
                  {progressPercent}%
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onEditActiveSermon(activeSermon)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#F5B700]/70 bg-[#FFFDF8] dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-[#9C6F00] dark:text-[#F5B700] hover:bg-[#F5B700]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Abrir mensagem</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* Row 5: Acesso Rápido */}
      <section className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-stone-600 dark:text-slate-300">
            <Plus className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
            <span>ACESSO RÁPIDO</span>
          </div>
          {showMoreMenu && (
            <button
              type="button"
              onClick={() => setShowMoreMenu(false)}
              className="text-[11px] font-semibold text-stone-400 hover:text-stone-700 dark:hover:text-white"
            >
              Fechar extras
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={onCreateBlankSermon}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 px-3 py-4 text-xs font-medium text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors cursor-pointer"
          >
            <Pencil className="w-4 h-4 text-[#B8860B] dark:text-[#F5B700]" />
            <span className="whitespace-nowrap">Nova mensagem</span>
          </button>

          <button
            type="button"
            onClick={onOpenProjector}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 px-3 py-4 text-xs font-medium text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors cursor-pointer"
          >
            <Monitor className="w-4 h-4 text-[#B8860B] dark:text-[#F5B700]" />
            <span className="whitespace-nowrap">Projetor</span>
          </button>

          <button
            type="button"
            onClick={onOpenNotes}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 px-3 py-4 text-xs font-medium text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[#B8860B] dark:text-[#F5B700]" />
            <span className="whitespace-nowrap">Anotações</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenMessages({ view: 'favorites' })}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 px-3 py-4 text-xs font-medium text-stone-700 dark:text-slate-200 hover:border-[#F5B700] transition-colors cursor-pointer"
          >
            <Star className="w-4 h-4 text-[#B8860B] dark:text-[#F5B700]" />
            <span className="whitespace-nowrap">Favoritas</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMoreMenu((prev) => !prev)}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border px-3 py-4 text-xs font-medium transition-colors cursor-pointer ${
              showMoreMenu
                ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/10 text-stone-900 dark:text-amber-300'
                : 'border-[#EFECE4] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900/60 text-stone-700 dark:text-slate-200 hover:border-[#F5B700]'
            }`}
          >
            <MoreHorizontal className="w-4 h-4 text-[#B8860B] dark:text-[#F5B700]" />
            <span className="whitespace-nowrap">Mais</span>
          </button>
        </div>

        {/* Expandable "Mais" tools strip preserving all key capabilities */}
        {showMoreMenu && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-[#EFECE4] dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                onOpenTimer();
              }}
              className="flex items-center gap-2.5 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2.5 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors"
            >
              <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Cronômetro de Púlpito</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                onOpenImport();
              }}
              className="flex items-center gap-2.5 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2.5 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors"
            >
              <FileUp className="w-4 h-4 text-[#D99B00] shrink-0" />
              <span>Importar Word / PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                onOpenFlourish();
              }}
              className="flex items-center gap-2.5 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2.5 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors"
            >
              <Sparkles className="w-4 h-4 text-[#D99B00] shrink-0" />
              <span>Florescer Ideia (IA)</span>
            </button>

            {onOpenAiPresentation && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    onOpenAiPresentation('dual-pdf');
                  }}
                  className="flex items-center gap-2.5 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2.5 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors"
                >
                  <FileImage className="w-4 h-4 text-[#D99B00] shrink-0" />
                  <span>PowerPoint + Word</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    onOpenAiPresentation('new-idea');
                  }}
                  className="flex items-center gap-2.5 rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2.5 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:border-[#F5B700] transition-colors"
                >
                  <Presentation className="w-4 h-4 text-[#D99B00] shrink-0" />
                  <span>Criar Slides por IA</span>
                </button>
              </>
            )}
          </div>
        )}
      </section>

      {/* Row 6: Versículo do Dia */}
      <section className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.08em] text-stone-600 dark:text-slate-300">
          <Quote className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
          <span>VERSÍCULO DO DIA</span>
        </div>

        <p className="font-serif italic text-base sm:text-[17px] text-stone-800 dark:text-slate-100 leading-relaxed">
          “{dailyVerse.text}”
        </p>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-xs font-semibold text-[#9C6F00] dark:text-[#F5B700]">
            {dailyVerse.reference}
          </span>

          <button
            type="button"
            onClick={() => onOpenBiblePassage(dailyVerse.book, dailyVerse.chapter, dailyVerse.verse)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5B700]/70 bg-[#FFFDF8] dark:bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-[#9C6F00] dark:text-[#F5B700] hover:bg-[#F5B700]/10 transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Ler capítulo</span>
          </button>
        </div>
      </section>

      {/* Floating Gold '+' Action Button */}
      <div className="fixed bottom-20 right-5 sm:right-6 z-30 flex flex-col items-end gap-2">
        {showFabMenu && (
          <div className="w-56 rounded-2xl border border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-[#111722] p-2 shadow-xl space-y-1">
            <button
              type="button"
              onClick={() => {
                setShowFabMenu(false);
                onCreateBlankSermon();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 text-[#D99B00]" />
              <span>Nova Mensagem</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowFabMenu(false);
                onOpenImport();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
            >
              <FileUp className="w-3.5 h-3.5 text-[#D99B00]" />
              <span>Importar Word / PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowFabMenu(false);
                onOpenFlourish();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#D99B00]" />
              <span>Florescer Ideia (IA)</span>
            </button>
            {onOpenAiPresentation && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowFabMenu(false);
                    onOpenAiPresentation('dual-pdf');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
                >
                  <FileImage className="w-3.5 h-3.5 text-[#D99B00]" />
                  <span>PowerPoint + Word</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowFabMenu(false);
                    onOpenAiPresentation('new-idea');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
                >
                  <Presentation className="w-3.5 h-3.5 text-[#D99B00]" />
                  <span>Criar Slides por IA</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setShowFabMenu(false);
                onOpenNotes();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-800 dark:text-slate-100 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-[#D99B00]" />
              <span>Nova Anotação</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowFabMenu((prev) => !prev)}
          aria-label={showFabMenu ? 'Fechar menu rápido' : 'Criar novo conteúdo'}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#F5B700] hover:bg-[#E5A900] text-stone-950 shadow-lg active:scale-95 transition-all"
        >
          {showFabMenu ? <X className="w-5 h-5" /> : <Plus className="w-6 h-6" />}
        </button>
      </div>
    </div>
  );
};
