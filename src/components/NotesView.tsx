import React, { useState } from 'react';
import { FileText, Plus, Search, Trash2, ArrowLeft } from 'lucide-react';
import { QuickNote } from '../types';

interface NotesViewProps {
  notes: QuickNote[];
  onSaveNotes: (notes: QuickNote[]) => void;
  onBackHome: () => void;
}

export const NotesView: React.FC<NotesViewProps> = ({
  notes,
  onSaveNotes,
  onBackHome,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(notes[0]?.id || null);

  const selectedNote = notes.find((n) => n.id === selectedId) || notes[0] || null;

  const filteredNotes = notes.filter((n) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q);
  });

  const handleCreateNote = () => {
    const nowIso = new Date().toISOString();
    const next: QuickNote = {
      id: `note-${Date.now()}`,
      title: 'Nova Anotação de Pregação',
      content: '',
      updatedAt: nowIso,
    };
    const updated = [next, ...notes];
    onSaveNotes(updated);
    setSelectedId(next.id);
  };

  const handleUpdateNote = (id: string, patch: Partial<QuickNote>) => {
    const nowIso = new Date().toISOString();
    const updated = notes.map((n) =>
      n.id === id ? { ...n, ...patch, updatedAt: nowIso } : n
    );
    onSaveNotes(updated);
  };

  const handleDeleteNote = (id: string) => {
    const remaining = notes.filter((n) => n.id !== id);
    onSaveNotes(remaining);
    if (selectedId === id) {
      setSelectedId(remaining[0]?.id || null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-slate-900 text-stone-700 dark:text-slate-200 hover:border-[#F5B700]"
            aria-label="Voltar ao início"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-stone-900 dark:text-white">
              Anotações Rápidas
            </h1>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              Guarde ideias de sermões, ilustrações e referências entre dispositivos
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCreateNote}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950 shadow-sm transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Anotação</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar anotações..."
              className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] pl-9 pr-3 py-2 text-xs text-stone-900 dark:text-white placeholder-stone-400 focus:border-[#F5B700] focus:outline-none"
            />
          </div>

          {filteredNotes.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-6 text-center text-xs text-stone-500 dark:text-slate-400">
              Nenhuma anotação criada ainda. Clique em <strong>+ Nova Anotação</strong> para começar.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredNotes.map((n) => {
                const isSelected = selectedNote?.id === n.id;
                return (
                  <div
                    key={n.id}
                    onClick={() => setSelectedId(n.id)}
                    className={`rounded-xl border p-3.5 cursor-pointer transition-all ${
                      isSelected
                        ? 'border-[#F5B700] bg-[#FDF8EC] dark:bg-amber-500/10'
                        : 'border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] hover:border-[#F5B700]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white truncate">
                        {n.title || 'Sem título'}
                      </h3>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteNote(n.id);
                        }}
                        className="p-1 text-stone-400 hover:text-rose-500 transition-colors"
                        title="Excluir anotação"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-stone-500 dark:text-slate-400 line-clamp-2 mt-1">
                      {n.content || 'Anotação vazia...'}
                    </p>
                    <span className="block text-[10px] font-mono text-stone-400 dark:text-slate-500 mt-2 tabular-nums">
                      {String(n.updatedAt || '').slice(0, 10)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-8">
          {selectedNote ? (
            <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 text-[11px] font-mono text-stone-400 dark:text-slate-500">
                <FileText className="w-3.5 h-3.5 text-[#D99B00]" />
                <span>Editado em {String(selectedNote.updatedAt || '').slice(0, 10)}</span>
              </div>

              <input
                type="text"
                value={selectedNote.title}
                onChange={(e) => handleUpdateNote(selectedNote.id, { title: e.target.value })}
                placeholder="Título da anotação..."
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 px-3.5 py-2.5 text-base font-bold text-stone-900 dark:text-white focus:border-[#F5B700] focus:outline-none"
              />

              <textarea
                rows={12}
                value={selectedNote.content}
                onChange={(e) => handleUpdateNote(selectedNote.id, { content: e.target.value })}
                placeholder="Escreva suas reflexões, esboços rápidos, testemunhos ou versículos..."
                className="w-full rounded-xl border border-[#E5E0D5] dark:border-slate-800 bg-[#FAF8F4] dark:bg-slate-900 p-4 text-sm text-stone-800 dark:text-slate-100 leading-relaxed focus:border-[#F5B700] focus:outline-none"
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-[#E5E0D5] dark:border-slate-800 bg-white dark:bg-[#111722] p-12 text-center space-y-3">
              <FileText className="w-8 h-8 text-[#D99B00] mx-auto" />
              <p className="text-sm font-semibold text-stone-800 dark:text-white">
                Crie sua primeira anotação
              </p>
              <p className="text-xs text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                Ideal para registrar inspirações rápidas antes de estruturar uma mensagem completa.
              </p>
              <button
                type="button"
                onClick={handleCreateNote}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B700] hover:bg-[#E5A900] px-4 py-2 text-xs font-bold text-stone-950"
              >
                <Plus className="w-4 h-4" />
                <span>Criar Anotação</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
