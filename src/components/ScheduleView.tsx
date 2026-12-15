import React, { useState } from 'react';
import { Calendar, Plus, MapPin, Clock, FileText, CheckCircle2, Trash2 } from 'lucide-react';
import { ScheduleEvent, Sermon } from '../types';

interface ScheduleViewProps {
  events: ScheduleEvent[];
  sermons: Sermon[];
  onAddEvent: (event: ScheduleEvent) => void;
  onDeleteEvent: (id: string) => void;
  onSelectSermonToPreach: (sermonId: string) => void;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  events,
  sermons,
  onAddEvent,
  onDeleteEvent,
  onSelectSermonToPreach,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [church, setChurch] = useState('');
  const [date, setDate] = useState('2026-11-15');
  const [time, setTime] = useState('19:30');
  const [duration, setDuration] = useState(35);
  const [sermonId, setSermonId] = useState(sermons[0]?.id || '');

  const handleSave = () => {
    if (!title.trim() || !church.trim()) return;
    const newEv: ScheduleEvent = {
      id: `ev-${Date.now()}`,
      title,
      churchOrLocation: church,
      date,
      time,
      durationMinutes: duration,
      sermonId,
      status: 'scheduled',
    };
    onAddEvent(newEv);
    setIsAdding(false);
    setTitle('');
    setChurch('');
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D5] dark:border-slate-800 pb-5">
        <div>
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#B8860B] dark:text-[#F5B700]">
            Agenda do Pregador & Púlpito
          </span>
          <h2 className="font-display text-2xl font-extrabold text-stone-900 dark:text-white">
            Compromissos & Ministrações
          </h2>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            Organize datas, horários, locais e a mensagem vinculada com cronômetro programado
          </p>
        </div>

        <button
          onClick={() => setIsAdding(!isAdding)}
          className="flex items-center gap-2 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-5 py-2.5 text-xs font-bold text-stone-950 active:scale-[0.98] transition-all shadow-sm whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Agendamento</span>
        </button>
      </div>

      {/* Add Event Form Modal/Drawer */}
      {isAdding && (
        <div className="rounded-2xl border border-[#F5B700]/60 bg-white dark:bg-[#111722] p-6 shadow-sm space-y-4">
          <h3 className="font-display text-base font-bold text-stone-900 dark:text-white">
            Agendar Nova Ministração
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300 mb-1">
                Título do Evento / Culto *
              </label>
              <input
                type="text"
                placeholder="Ex: Culto de Celebração de Domingo"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2.5 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300 mb-1">
                Igreja / Cidade / Local *
              </label>
              <input
                type="text"
                placeholder="Ex: Igreja Batista Central - Sede"
                value={church}
                onChange={(e) => setChurch(e.target.value)}
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2.5 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300 mb-1">
                  Data
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300 mb-1">
                  Horário
                </label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300 mb-1">
                  Tempo no Púlpito (min)
                </label>
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={duration}
                  onChange={(e) => setDuration(parseInt(e.target.value, 10) || 35)}
                  className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-[#9C6F00] dark:text-[#F5B700] font-mono font-bold focus:border-[#F5B700] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300 mb-1">
                  Esboço Vinculado
                </label>
                <select
                  value={sermonId}
                  onChange={(e) => setSermonId(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-2 text-xs text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
                >
                  {sermons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.targetTotalMinutes}m)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={() => setIsAdding(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-stone-500 hover:text-stone-900 dark:text-slate-400 dark:hover:text-white"
            >
              Cancelar
            </button>
            <button
              onClick={handleSave}
              className="rounded-xl bg-[#F5B700] px-5 py-2 text-xs font-bold text-stone-950 hover:bg-[#E5A900]"
            >
              Salvar Agendamento
            </button>
          </div>
        </div>
      )}

      {/* Events Cards List */}
      {events.length === 0 ? (
        <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-10 text-center space-y-2">
          <Calendar className="w-7 h-7 text-[#D99B00] mx-auto" />
          <p className="text-sm font-semibold text-stone-800 dark:text-white">
            Nenhum compromisso agendado
          </p>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            Clique em <strong>+ Novo Agendamento</strong> para cadastrar seu próximo culto ou evento.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {events.map((ev) => {
            const linkedSermon = sermons.find((s) => s.id === ev.sermonId);

            return (
              <div
                key={ev.id}
                className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 shadow-sm flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400 border-b border-[#EFECE4] dark:border-slate-800 pb-2 mb-3">
                    <span className="flex items-center gap-1.5 font-mono font-semibold text-[#B8860B] dark:text-[#F5B700] tabular-nums">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{ev.date} às {ev.time}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">{ev.durationMinutes} min</span>
                  </div>

                  <h3 className="font-display text-base font-bold text-stone-900 dark:text-white">
                    {ev.title}
                  </h3>

                  <div className="mt-2 flex items-center gap-1.5 text-xs text-stone-600 dark:text-slate-300">
                    <MapPin className="w-3.5 h-3.5 text-[#D99B00] shrink-0" />
                    <span className="truncate">{ev.churchOrLocation}</span>
                  </div>

                  {linkedSermon && (
                    <div className="mt-4 rounded-xl bg-[#FAF8F4] dark:bg-slate-900/70 border border-[#EFECE4] dark:border-slate-800 p-3">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-stone-400 dark:text-slate-500 block mb-1">
                        Mensagem Preparada:
                      </span>
                      <span className="text-xs font-bold text-[#9C6F00] dark:text-[#F5B700] block truncate">
                        {linkedSermon.title}
                      </span>
                      <span className="text-[11px] text-stone-500 dark:text-slate-400 font-mono tabular-nums">
                        {linkedSermon.mainPassage} · {linkedSermon.topics.length} tópicos
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#EFECE4] dark:border-slate-800 pt-3">
                  <button
                    onClick={() => onDeleteEvent(ev.id)}
                    className="p-1.5 text-stone-400 hover:text-rose-500 transition-colors"
                    title="Excluir"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>

                  {linkedSermon && (
                    <button
                      onClick={() => onSelectSermonToPreach(linkedSermon.id)}
                      className="flex items-center gap-1.5 rounded-xl bg-[#F5B700] px-3.5 py-1.5 text-xs font-bold text-stone-950 hover:bg-[#E5A900] transition-colors shadow-2xs"
                    >
                      <span>Iniciar Pregação</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
