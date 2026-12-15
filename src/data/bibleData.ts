import { BibleVerse, BibleVersion } from '../types';

export interface BibleBookInfo {
  number: number;
  id: string;
  name: string;
  testament: 'AT' | 'NT';
  chaptersCount: number;
  aliases?: string[];
}

export interface BibleVersionMeta {
  code: BibleVersion;
  name: string;
  description: string;
}

export const BIBLE_VERSIONS: BibleVersionMeta[] = [
  {
    code: 'NVI',
    name: 'Nova Versão Internacional',
    description: 'Linguagem clara, contemporânea e fiel aos originais.',
  },
  {
    code: 'ARA',
    name: 'Almeida Revista e Atualizada',
    description: 'Clássica e reverente para leitura pública no púlpito.',
  },
  {
    code: 'NVT',
    name: 'Nova Versão Transformadora',
    description: 'Fluidez moderna e precisão teológica para compreensão imediata.',
  },
];

export const BIBLE_BOOKS: BibleBookInfo[] = [
  // Antigo Testamento (39 livros)
  { number: 1, id: 'gn', name: 'Gênesis', testament: 'AT', chaptersCount: 50, aliases: ['genesis', 'gen'] },
  { number: 2, id: 'ex', name: 'Êxodo', testament: 'AT', chaptersCount: 40, aliases: ['exodo'] },
  { number: 3, id: 'lv', name: 'Levítico', testament: 'AT', chaptersCount: 27, aliases: ['levitico'] },
  { number: 4, id: 'nm', name: 'Números', testament: 'AT', chaptersCount: 36, aliases: ['numeros'] },
  { number: 5, id: 'dt', name: 'Deuteronômio', testament: 'AT', chaptersCount: 34, aliases: ['deuteronomio'] },
  { number: 6, id: 'js', name: 'Josué', testament: 'AT', chaptersCount: 24, aliases: ['josue'] },
  { number: 7, id: 'jz', name: 'Juízes', testament: 'AT', chaptersCount: 21, aliases: ['juizes'] },
  { number: 8, id: 'rt', name: 'Rute', testament: 'AT', chaptersCount: 4 },
  { number: 9, id: '1sm', name: '1 Samuel', testament: 'AT', chaptersCount: 31, aliases: ['1sm', '1 samuel', 'i samuel'] },
  { number: 10, id: '2sm', name: '2 Samuel', testament: 'AT', chaptersCount: 24, aliases: ['2sm', '2 samuel', 'ii samuel'] },
  { number: 11, id: '1rs', name: '1 Reis', testament: 'AT', chaptersCount: 22, aliases: ['1rs', '1 reis', 'i reis'] },
  { number: 12, id: '2rs', name: '2 Reis', testament: 'AT', chaptersCount: 25, aliases: ['2rs', '2 reis', 'ii reis'] },
  { number: 13, id: '1cr', name: '1 Crônicas', testament: 'AT', chaptersCount: 29, aliases: ['1cr', '1 cronicas', 'i cronicas'] },
  { number: 14, id: '2cr', name: '2 Crônicas', testament: 'AT', chaptersCount: 36, aliases: ['2cr', '2 cronicas', 'ii cronicas'] },
  { number: 15, id: 'ed', name: 'Esdras', testament: 'AT', chaptersCount: 10 },
  { number: 16, id: 'ne', name: 'Neemias', testament: 'AT', chaptersCount: 13 },
  { number: 17, id: 'et', name: 'Ester', testament: 'AT', chaptersCount: 10 },
  { number: 18, id: 'jó', name: 'Jó', testament: 'AT', chaptersCount: 42, aliases: ['jo-at', 'job'] },
  { number: 19, id: 'sl', name: 'Salmos', testament: 'AT', chaptersCount: 150, aliases: ['salmo', 'sl'] },
  { number: 20, id: 'pv', name: 'Provérbios', testament: 'AT', chaptersCount: 31, aliases: ['proverbios'] },
  { number: 21, id: 'ec', name: 'Eclesiastes', testament: 'AT', chaptersCount: 12 },
  { number: 22, id: 'ct', name: 'Cânticos', testament: 'AT', chaptersCount: 8, aliases: ['cantares', 'canticos dos canticos'] },
  { number: 23, id: 'is', name: 'Isaías', testament: 'AT', chaptersCount: 66, aliases: ['isaias'] },
  { number: 24, id: 'jr', name: 'Jeremias', testament: 'AT', chaptersCount: 52 },
  { number: 25, id: 'lm', name: 'Lamentações de Jeremias', testament: 'AT', chaptersCount: 5, aliases: ['lamentacoes', 'lamentações'] },
  { number: 26, id: 'ez', name: 'Ezequiel', testament: 'AT', chaptersCount: 48 },
  { number: 27, id: 'dn', name: 'Daniel', testament: 'AT', chaptersCount: 12 },
  { number: 28, id: 'os', name: 'Oséias', testament: 'AT', chaptersCount: 14, aliases: ['oseias'] },
  { number: 29, id: 'jl', name: 'Joel', testament: 'AT', chaptersCount: 3 },
  { number: 30, id: 'am', name: 'Amós', testament: 'AT', chaptersCount: 9, aliases: ['amos'] },
  { number: 31, id: 'ob', name: 'Obadias', testament: 'AT', chaptersCount: 1 },
  { number: 32, id: 'jn', name: 'Jonas', testament: 'AT', chaptersCount: 4 },
  { number: 33, id: 'mq', name: 'Miquéias', testament: 'AT', chaptersCount: 7, aliases: ['miqueias'] },
  { number: 34, id: 'na', name: 'Naum', testament: 'AT', chaptersCount: 3 },
  { number: 35, id: 'hc', name: 'Habacuque', testament: 'AT', chaptersCount: 3 },
  { number: 36, id: 'sf', name: 'Sofonias', testament: 'AT', chaptersCount: 3 },
  { number: 37, id: 'ag', name: 'Ageu', testament: 'AT', chaptersCount: 2 },
  { number: 38, id: 'zc', name: 'Zacarias', testament: 'AT', chaptersCount: 14 },
  { number: 39, id: 'ml', name: 'Malaquias', testament: 'AT', chaptersCount: 4 },

  // Novo Testamento (27 livros)
  { number: 40, id: 'mt', name: 'Mateus', testament: 'NT', chaptersCount: 28 },
  { number: 41, id: 'mc', name: 'Marcos', testament: 'NT', chaptersCount: 16 },
  { number: 42, id: 'lc', name: 'Lucas', testament: 'NT', chaptersCount: 24 },
  { number: 43, id: 'jo', name: 'João', testament: 'NT', chaptersCount: 21, aliases: ['joao'] },
  { number: 44, id: 'atos', name: 'Atos', testament: 'NT', chaptersCount: 28, aliases: ['at', 'atos dos apostolos'] },
  { number: 45, id: 'rm', name: 'Romanos', testament: 'NT', chaptersCount: 16 },
  { number: 46, id: '1co', name: '1 Coríntios', testament: 'NT', chaptersCount: 16, aliases: ['1co', '1 corintios', 'i corintios'] },
  { number: 47, id: '2co', name: '2 Coríntios', testament: 'NT', chaptersCount: 13, aliases: ['2co', '2 corintios', 'ii corintios'] },
  { number: 48, id: 'gl', name: 'Gálatas', testament: 'NT', chaptersCount: 6, aliases: ['galatas'] },
  { number: 49, id: 'ef', name: 'Efésios', testament: 'NT', chaptersCount: 6, aliases: ['efesios'] },
  { number: 50, id: 'fp', name: 'Filipenses', testament: 'NT', chaptersCount: 4 },
  { number: 51, id: 'cl', name: 'Colossenses', testament: 'NT', chaptersCount: 4 },
  { number: 52, id: '1ts', name: '1 Tessalonicenses', testament: 'NT', chaptersCount: 5, aliases: ['1ts', '1 tessalonicenses'] },
  { number: 53, id: '2ts', name: '2 Tessalonicenses', testament: 'NT', chaptersCount: 3, aliases: ['2ts', '2 tessalonicenses'] },
  { number: 54, id: '1tm', name: '1 Timóteo', testament: 'NT', chaptersCount: 6, aliases: ['1tm', '1 timoteo'] },
  { number: 55, id: '2tm', name: '2 Timóteo', testament: 'NT', chaptersCount: 4, aliases: ['2tm', '2 timoteo'] },
  { number: 56, id: 'tt', name: 'Tito', testament: 'NT', chaptersCount: 3 },
  { number: 57, id: 'fm', name: 'Filemom', testament: 'NT', chaptersCount: 1 },
  { number: 58, id: 'hb', name: 'Hebreus', testament: 'NT', chaptersCount: 13 },
  { number: 59, id: 'tg', name: 'Tiago', testament: 'NT', chaptersCount: 5 },
  { number: 60, id: '1pe', name: '1 Pedro', testament: 'NT', chaptersCount: 5, aliases: ['1pe', '1 pedro'] },
  { number: 61, id: '2pe', name: '2 Pedro', testament: 'NT', chaptersCount: 3, aliases: ['2pe', '2 pedro'] },
  { number: 62, id: '1jo', name: '1 João', testament: 'NT', chaptersCount: 5, aliases: ['1jo', '1 joao'] },
  { number: 63, id: '2jo', name: '2 João', testament: 'NT', chaptersCount: 1, aliases: ['2jo', '2 joao'] },
  { number: 64, id: '3jo', name: '3 João', testament: 'NT', chaptersCount: 1, aliases: ['3jo', '3 joao'] },
  { number: 65, id: 'jd', name: 'Judas', testament: 'NT', chaptersCount: 1 },
  { number: 66, id: 'ap', name: 'Apocalipse', testament: 'NT', chaptersCount: 22 },
];

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function findBibleBook(bookQuery: string | number): BibleBookInfo | undefined {
  if (typeof bookQuery === 'number') {
    return BIBLE_BOOKS.find((b) => b.number === bookQuery);
  }
  const trimmed = bookQuery.trim();
  const asNum = Number(trimmed);
  if (Number.isInteger(asNum) && asNum >= 1 && asNum <= 66) {
    return BIBLE_BOOKS.find((b) => b.number === asNum);
  }

  const norm = normalizeText(trimmed);
  if (!norm) return undefined;

  // Exact name or id match first (prevents 'jo' colliding with 'Jó')
  const exact = BIBLE_BOOKS.find(
    (b) => normalizeText(b.name) === norm || normalizeText(b.id) === norm
  );
  if (exact) return exact;

  // Alias match
  const byAlias = BIBLE_BOOKS.find((b) =>
    b.aliases?.some((alias) => normalizeText(alias) === norm)
  );
  if (byAlias) return byAlias;

  // Prefix match (only when query >= 3 chars)
  if (norm.length >= 3) {
    return BIBLE_BOOKS.find((b) => normalizeText(b.name).startsWith(norm));
  }

  return undefined;
}

export interface ParsedScriptureRef {
  book: BibleBookInfo;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
}

/**
 * Parses references like "Romanos 8:28", "1 Coríntios 13:4-7", "Salmos 23", "Filipenses 4:6-7"
 */
export function parseScriptureReference(ref: string): ParsedScriptureRef | null {
  const cleaned = ref.trim();
  if (!cleaned) return null;

  const match = cleaned.match(/^(.+?)\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/);
  if (!match) {
    const bookOnly = findBibleBook(cleaned);
    if (bookOnly) {
      return { book: bookOnly, chapter: 1 };
    }
    return null;
  }

  const [, bookPart, chStr, vStartStr, vEndStr] = match;
  const book = findBibleBook(bookPart);
  if (!book) return null;

  const chapter = Math.min(Math.max(1, parseInt(chStr, 10) || 1), book.chaptersCount);
  const verseStart = vStartStr ? parseInt(vStartStr, 10) : undefined;
  const verseEnd = vEndStr ? parseInt(vEndStr, 10) : undefined;

  return { book, chapter, verseStart, verseEnd };
}

export const INITIAL_VERSES: BibleVerse[] = [
  // Romanos 8
  {
    book: 'Romanos',
    chapter: 8,
    verse: 28,
    version: 'NVI',
    text: 'Sabemos que Deus age em todas as coisas para o bem daqueles que o amam, dos que foram chamados de acordo com o seu propósito.',
  },
  {
    book: 'Romanos',
    chapter: 8,
    verse: 31,
    version: 'NVI',
    text: 'Que diremos, pois, diante dessas coisas? Se Deus é por nós, quem será contra nós?',
  },
  {
    book: 'Romanos',
    chapter: 8,
    verse: 32,
    version: 'NVI',
    text: 'Aquele que não poupou seu próprio Filho, mas o entregou por todos nós, como não nos dará juntamente com ele, de graça, todas as coisas?',
  },
  {
    book: 'Romanos',
    chapter: 8,
    verse: 37,
    version: 'NVI',
    text: 'Mas em todas estas coisas somos mais que vencedores, por meio daquele que nos amou.',
  },
  {
    book: 'Romanos',
    chapter: 8,
    verse: 38,
    version: 'NVI',
    text: 'Pois estou convencido de que nem morte nem vida, nem anjos nem demônios, nem o presente nem o futuro, nem quaisquer poderes,',
  },
  {
    book: 'Romanos',
    chapter: 8,
    verse: 39,
    version: 'NVI',
    text: 'nem altura nem profundidade, nem qualquer outra coisa na criação será capaz de nos separar do amor de Deus que está em Cristo Jesus, nosso Senhor.',
  },
  // Filipenses 4
  {
    book: 'Filipenses',
    chapter: 4,
    verse: 4,
    version: 'NVI',
    text: 'Alegrem-se sempre no Senhor. Novamente direi: Alegrem-se!',
  },
  {
    book: 'Filipenses',
    chapter: 4,
    verse: 6,
    version: 'NVI',
    text: 'Não andem ansiosos por coisa alguma, mas em tudo, pela oração e súplicas, e com ação de graças, apresentem seus pedidos a Deus.',
  },
  {
    book: 'Filipenses',
    chapter: 4,
    verse: 7,
    version: 'NVI',
    text: 'E a paz de Deus, que excede todo o entendimento, guardará o coração e a mente de vocês em Cristo Jesus.',
  },
  {
    book: 'Filipenses',
    chapter: 4,
    verse: 13,
    version: 'NVI',
    text: 'Tudo posso naquele que me fortalece.',
  },
  // Salmo 23
  {
    book: 'Salmos',
    chapter: 23,
    verse: 1,
    version: 'NVI',
    text: 'O Senhor é o meu pastor; de nada terei falta.',
  },
  {
    book: 'Salmos',
    chapter: 23,
    verse: 2,
    version: 'NVI',
    text: 'Em verdes pastagens me faz repousar e me conduz a águas tranquilas;',
  },
  {
    book: 'Salmos',
    chapter: 23,
    verse: 3,
    version: 'NVI',
    text: 'restaura-me o vigor. Guia-me nas veredas da justiça por amor do seu nome.',
  },
  {
    book: 'Salmos',
    chapter: 23,
    verse: 4,
    version: 'NVI',
    text: 'Mesmo quando eu andar por um vale de trevas e morte, não temerei perigo algum, pois tu estás comigo; a tua vara e o teu cajado me protegem.',
  },
  {
    book: 'Salmos',
    chapter: 23,
    verse: 6,
    version: 'NVI',
    text: 'Sei que a bondade e a fidelidade me acompanharão todos os dias da minha vida, e voltarei à casa do Senhor enquanto eu viver.',
  },
  // Isaías 40
  {
    book: 'Isaías',
    chapter: 40,
    verse: 29,
    version: 'NVI',
    text: 'Ele fortalece o cansado e dá grande vigor ao que está sem forças.',
  },
  {
    book: 'Isaías',
    chapter: 40,
    verse: 31,
    version: 'NVI',
    text: 'Mas aqueles que esperam no Senhor renovam as suas forças. Voam alto como águias; correm e não ficam exaustos, andam e não se cansam.',
  },
  // Provérbios 3
  {
    book: 'Provérbios',
    chapter: 3,
    verse: 5,
    version: 'NVI',
    text: 'Confie no Senhor de todo o seu coração e não se apoie em seu próprio entendimento;',
  },
  {
    book: 'Provérbios',
    chapter: 3,
    verse: 6,
    version: 'NVI',
    text: 'reconheça o Senhor em todos os seus caminhos, e ele endireitará as suas veredas.',
  },
  // João 15
  {
    book: 'João',
    chapter: 15,
    verse: 5,
    version: 'NVI',
    text: 'Eu sou a videira; vocês são os ramos. Se alguém permanecer em mim e eu nele, esse dará muito fruto; pois sem mim vocês não podem fazer coisa alguma.',
  },
  // Efésios 3
  {
    book: 'Efésios',
    chapter: 3,
    verse: 20,
    version: 'NVI',
    text: 'Àquele que é capaz de fazer infinitamente mais do que tudo o que pedimos ou pensamos, de acordo com o seu poder que atua em nós,',
  },
];

// Synchronous fallback for instant local preview before API responds
export function getBibleVerses(
  bookName: string,
  chapterNum: number,
  version: BibleVersion = 'NVI'
): BibleVerse[] {
  const matchedBook = findBibleBook(bookName);
  const canonicalName = matchedBook?.name || bookName;
  const matches = INITIAL_VERSES.filter(
    (v) => normalizeText(v.book) === normalizeText(canonicalName) && v.chapter === chapterNum
  );

  return matches.map((m) => ({ ...m, version }));
}
