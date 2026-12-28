import React, { useState } from 'react';
import { X, Sparkles, Wand2, BookOpen, Clock, Loader2, CheckCircle2 } from 'lucide-react';
import { BibleVersion, Sermon, SermonSlide, SermonTopic } from '../types';
import { apiUrl } from '../utils/apiConfig';

interface FlourishModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyOutline: (sermon: Sermon) => void;
  defaultBibleVersion?: BibleVersion;
}

export const FlourishModal: React.FC<FlourishModalProps> = ({
  isOpen,
  onClose,
  onApplyOutline,
  defaultBibleVersion = 'NVI',
}) => {
  const [idea, setIdea] = useState('');
  const [passage, setPassage] = useState('');
  const [targetMinutes, setTargetMinutes] = useState(35);
  const [audience, setAudience] = useState('Culto de Celebração');
  const [bibleVersion, setBibleVersion] = useState<BibleVersion>(defaultBibleVersion);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const quickPresets = [
    { idea: 'Superando a ansiedade com gratidão', passage: 'Filipenses 4:6-7' },
    { idea: 'O amor incondicional do Pai', passage: 'Lucas 15:11-32' },
    { idea: 'A renovação das forças na espera', passage: 'Isaías 40:29-31' },
    { idea: 'A videira verdadeira e os frutos', passage: 'João 15:1-8' },
  ];

  const handleGenerate = async () => {
    if (!idea.trim()) {
      setErrorMsg('Por favor, informe uma ideia ou tema central.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const response = await fetch(apiUrl('/api/flourish'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea,
          passage,
          targetMinutes,
          audience,
          bibleVersion,
        }),
      });

      const data = await response.json();

      if (data.success && data.outline) {
        const generated = data.outline;
        const nowIso = new Date().toISOString();
        const newSermon: Sermon = {
          id: `sermon-ai-${Date.now()}`,
          title: generated.title || idea,
          theme: generated.theme || idea,
          mainPassage: generated.mainScripture || passage || 'Passagem selecionada',
          targetTotalMinutes: targetMinutes,
          createdAt: nowIso.split('T')[0],
          updatedAt: nowIso,
          speakerNotes: generated.conclusionAction || 'Esboço estruturado com IA de alta qualidade',
          tags: ['IA Homilética', 'PowerPoint Telão'],
          topics: (generated.topics || []).map((t: any, index: number) => {
            const layoutRaw = String(t.slideLayout || '').toLowerCase();
            const slideLayout: SermonTopic['slideLayout'] =
              layoutRaw === 'hero' || layoutRaw === 'scripture' || layoutRaw === 'points' || layoutRaw === 'appeal'
                ? layoutRaw
                : index === 0
                ? 'hero'
                : Array.isArray(t.slideKeyPoints) && t.slideKeyPoints.length > 0
                ? 'points'
                : 'scripture';
            const slideThemeValue: SermonSlide['theme'] = index % 2 === 0 ? 'gold' : 'noir';
            const slideObj: SermonSlide = {
              topicId: `top-ai-${Date.now()}-${index + 1}`,
              layout: slideLayout,
              theme: slideThemeValue,
              eyebrow: `TÓPICO ${String(index + 1).padStart(2, '0')}`,
              headline: t.slideHeadline || t.title,
              subtitle: t.slideSubtitle ? String(t.slideSubtitle).trim() : undefined,
              keyPoints: Array.isArray(t.slideKeyPoints)
                ? t.slideKeyPoints.map((kp: unknown) => String(kp).trim()).filter(Boolean).slice(0, 3)
                : [],
              scriptureReference: t.scripture || passage || generated.mainScripture,
              scriptureText: t.scriptureText || '',
            };
            return {
              id: slideObj.topicId,
              order: index + 1,
              title: t.title,
              scriptureReference: slideObj.scriptureReference,
              scriptureText: t.scriptureText || '',
              supportingScriptures: Array.isArray(t.supportingScriptures)
                ? t.supportingScriptures
                    .filter((s: any) => s?.reference)
                    .map((s: any) => ({
                      reference: String(s.reference).trim(),
                      text: String(s.text || '').trim(),
                    }))
                : [],
              targetMinutes: t.estimatedMinutes || Math.floor(targetMinutes / 4),
              notes: Array.isArray(t.notes) ? t.notes : [t.notes].filter(Boolean),
              slide: slideObj,
              slideHeadline: slideObj.headline,
              slideSubtitle: slideObj.subtitle,
              slideKeyPoints: slideObj.keyPoints,
              slideVerse: t.slideVerse || t.scripture,
              slideLayout,
              slideTheme: slideThemeValue,
              completed: false,
            };
          }),
        };

        onApplyOutline(newSermon);
        onClose();
      } else {
        const fallbackSermon: Sermon = generateSmartFallback(idea, passage, targetMinutes);
        onApplyOutline(fallbackSermon);
        onClose();
      }
    } catch {
      const fallbackSermon: Sermon = generateSmartFallback(idea, passage, targetMinutes);
      onApplyOutline(fallbackSermon);
      onClose();
    } finally {
      setIsLoading(false);
    }
  };

  const generateSmartFallback = (userIdea: string, userPassage: string, minutes: number): Sermon => {
    const passageName = userPassage || 'Romanos 12:1-2';
    const timeSlot = Math.floor(minutes / 4);
    const cleanTitle = `${userIdea.charAt(0).toUpperCase() + userIdea.slice(1)}`;
    const nowIso = new Date().toISOString();

    return {
      id: `sermon-flourish-${Date.now()}`,
      title: cleanTitle,
      theme: `Direção bíblica e prática para viver o propósito de Deus em ${userIdea.toLowerCase()}`,
      mainPassage: passageName,
      targetTotalMinutes: minutes,
      createdAt: nowIso.split('T')[0],
      updatedAt: nowIso,
      speakerNotes: 'Esboço estruturado via Florescer uma Ideia para púlpito e slides PowerPoint.',
      tags: ['Pregação', 'PowerPoint Telão'],
      topics: [
        {
          id: `top-f1-${Date.now()}`,
          order: 1,
          title: '1. O CHAMADO PARA UMA MENTE RENOVADA',
          scriptureReference: passageName,
          scriptureText:
            'Não se amoldem ao padrão deste mundo, mas transformem-se pela renovação da sua mente, para que sejam capazes de experimentar e comprovar a boa, agradável e perfeita vontade de Deus.',
          supportingScriptures: [
            {
              reference: 'Provérbios 4:23',
              text: 'Acima de tudo, guarde o seu coração, pois dele depende toda a sua vida.',
            },
          ],
          targetMinutes: Math.max(3, timeSlot - 2),
          notes: [
            `Ao iniciarmos esta reflexão sobre ==${userIdea.toLowerCase()}==, precisamos reconhecer que as pressões do cotidiano tentam moldar nossa visão de mundo antes mesmo que percebamos.`,
            '__Quando a mente é renovada pela Palavra, o medo perde o trono e a direção de Deus se torna nítida.__',
          ],
          slideHeadline: 'Renovação da Mente em Deus',
          slideSubtitle: cleanTitle,
          slideKeyPoints: [
            'Não se amoldar aos medos e padrões deste tempo',
            'Transformação contínua pela Palavra viva',
            'Discernimento claro para cada decisão',
          ],
          slideVerse: passageName,
          slideLayout: 'hero',
          slideTheme: 'noir',
          completed: false,
        },
        {
          id: `top-f2-${Date.now()}`,
          order: 2,
          title: '2. A PROMESSA QUE SUSTENTA NOSSOS PASSOS',
          scriptureReference: 'Isaías 41:10',
          scriptureText:
            'Por isso não tema, pois estou com você; não tenha medo, pois sou o seu Deus. Eu o fortalecerei e o ajudarei; eu o segurarei com a minha mão direita vitoriosa.',
          targetMinutes: timeSlot + 1,
          notes: [
            'Muitos crentes tentam vencer suas batalhas apenas com esforço emocional. No entanto, o fundamento da nossa firmeza está em ==um Deus que segura a nossa mão direita==.',
            '__A presença divina transforma o deserto em lugar de provisão e amadurecimento.__',
          ],
          slideHeadline: 'A Promessa Divina Nunca Falha',
          slideSubtitle: 'Segurança na fidelidade de quem permanece conosco',
          slideKeyPoints: [
            'Você não caminha sozinho nas decisões difíceis',
            'Força renovada quando os recursos humanos acabam',
          ],
          slideVerse: 'Isaías 41:10',
          slideLayout: 'points',
          slideTheme: 'gold',
          completed: false,
        },
        {
          id: `top-f3-${Date.now()}`,
          order: 3,
          title: '3. A AÇÃO PRÁTICA DA FÉ E OBEDIÊNCIA',
          scriptureReference: 'Tiago 1:22',
          scriptureText:
            'Sejam praticantes da palavra, e não apenas ouvintes, enganando a vocês mesmos.',
          targetMinutes: timeSlot + 1,
          notes: [
            'A fé bíblica nunca é passiva: ela se manifesta em ==escolhas concretas de obediência diária== no lar, no trabalho e na igreja.',
            '__Cada passo de obediência abre espaço para testemunhar o agir sobrenatural de Deus.__',
          ],
          slideHeadline: 'Fé que se Transforma em Prática',
          slideSubtitle: 'Passos concretos de obediência para viver a Palavra hoje',
          slideKeyPoints: [
            'Ouvir com reverência e responder com atitude',
            'Coerência espiritual na casa e no trabalho',
          ],
          slideVerse: 'Tiago 1:22',
          slideLayout: 'scripture',
          slideTheme: 'noir',
          completed: false,
        },
        {
          id: `top-f4-${Date.now()}`,
          order: 4,
          title: '4. CONCLUSÃO E APELO PELA GRAÇA',
          scriptureReference: 'Filipenses 4:13',
          scriptureText: 'Tudo posso naquele que me fortalece.',
          targetMinutes: Math.max(4, timeSlot),
          notes: [
            'Ao concluirmos esta mensagem, convide cada pessoa a entregar suas inquietações diante do Senhor. ==A graça suficiente de Cristo está disponível agora==.',
            '__Ore pela renovação das forças, pelo descanso da alma e por um novo tempo de esperança.__',
          ],
          slideHeadline: 'Um Novo Começo na Presença de Deus',
          slideSubtitle: 'Oração, entrega e consagração final',
          slideKeyPoints: [
            'Entregue o peso e receba a paz de Cristo',
            'Caminhe firme na força que vem do alto',
          ],
          slideVerse: 'Filipenses 4:13',
          slideLayout: 'appeal',
          slideTheme: 'gold',
          completed: false,
        },
      ],
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="flourish-title"
    >
      <div className="flex w-full max-w-xl flex-col rounded-2xl border border-amber-500/30 bg-[#0C101A] shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-gradient-to-r from-amber-500/10 via-transparent to-transparent px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/20">
              <Sparkles className="w-5 h-5 fill-current" />
            </div>
            <div>
              <h2 id="flourish-title" className="font-display text-base font-bold text-white flex items-center gap-2">
                <span>Florescer uma Ideia</span>
                <span className="text-[10px] font-mono uppercase bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded border border-amber-500/30">
                  IA Homilética
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Transforme um versículo ou tema em um esboço pronto com tempo e slides
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Form */}
        <div className="p-6 space-y-4">
          {errorMsg && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/40 p-3 text-xs text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Quick presets */}
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-2">
              Inspirações rápidas para começar:
            </label>
            <div className="flex flex-wrap gap-1.5">
              {quickPresets.map((p, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    setIdea(p.idea);
                    setPassage(p.passage);
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
                >
                  {p.idea}
                </button>
              ))}
            </div>
          </div>

          {/* Idea Input */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1">
              Ideia Central ou Tema da Pregação *
            </label>
            <textarea
              rows={2}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="Ex: O poder da oração e da gratidão para vencer o medo e a ansiedade..."
              className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-white placeholder-slate-400 focus:border-amber-400 focus:ring-1 focus:ring-amber-400 focus:outline-none"
            />
          </div>

          {/* Scripture Input */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1">
                Passagem Bíblica Base (Opcional)
              </label>
              <div className="relative">
                <BookOpen className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={passage}
                  onChange={(e) => setPassage(e.target.value)}
                  placeholder="Ex: Filipenses 4:6-7"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-400 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1">
                Duração Total Desejada
              </label>
              <div className="relative">
                <Clock className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <select
                  value={targetMinutes}
                  onChange={(e) => setTargetMinutes(parseInt(e.target.value, 10))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value={20}>20 minutos (Curto / Devocional)</option>
                  <option value={30}>30 minutos (Padrão)</option>
                  <option value={35}>35 minutos (Recomendado)</option>
                  <option value={45}>45 minutos (Expositivo)</option>
                  <option value={60}>60 minutos (Conferência)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Occasion & Bible Version */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1">
                Público ou Ocasião
              </label>
              <input
                type="text"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="Ex: Culto de Domingo, Jovens, Santa Ceia..."
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-400 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1">
                Versão da Bíblia
              </label>
              <select
                value={bibleVersion}
                onChange={(e) => setBibleVersion(e.target.value as BibleVersion)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="NVI">NVI — Nova Versão Internacional</option>
                <option value="ARA">ARA — Almeida Revista e Atualizada</option>
                <option value="NVT">NVT — Nova Versão Transformadora</option>
              </select>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/60 px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium text-slate-400 hover:text-white transition-colors"
          >
            Cancelar
          </button>

          <button
            onClick={handleGenerate}
            disabled={isLoading}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-6 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all shadow-md shadow-amber-500/20"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Estruturando em Tópicos...</span>
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                <span>Gerar Esboço & Slides</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
