import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanVerseText,
  getBooksOverview,
  getChapterVerses,
  getChapterComparison,
  searchBibleVerses,
  exportCompactVersionPack,
} from './bibleService';

test('cleanVerseText strips HTML line breaks and inline tags cleanly', () => {
  const raw = 'Assim, Deus criou os seres humanos,<br> à imagem de Deus <i>os criou</i>;<br/>';
  assert.equal(cleanVerseText(raw), 'Assim, Deus criou os seres humanos, à imagem de Deus os criou;');
});

test('getBooksOverview reports 66 books and 1189 chapters', () => {
  const overview = getBooksOverview();
  assert.equal(overview.totalBooks, 66);
  assert.equal(overview.totalChapters, 1189);
});

test('NVI, ARA, and NVT all return complete distinct translations from Genesis 1 to Revelation 22', () => {
  const nviGen1 = getChapterVerses('NVI', 'Gênesis', 1);
  const araGen1 = getChapterVerses('ARA', 'Gênesis', 1);
  const nvtGen1 = getChapterVerses('NVT', 'Gênesis', 1);

  assert.equal(nviGen1?.verses.length, 31);
  assert.equal(araGen1?.verses.length, 31);
  assert.equal(nvtGen1?.verses.length, 31);

  // Verify real distinct texts per translation for Romans 8:28
  const nviRm8 = getChapterVerses('NVI', 'Romanos', 8)?.verses.find((v) => v.verse === 28)?.text || '';
  const araRm8 = getChapterVerses('ARA', 'Romanos', 8)?.verses.find((v) => v.verse === 28)?.text || '';
  const nvtRm8 = getChapterVerses('NVT', 'Romanos', 8)?.verses.find((v) => v.verse === 28)?.text || '';

  assert.ok(nviRm8.includes('age em todas as coisas'));
  assert.ok(araRm8.includes('concorrem para o bem'));
  assert.ok(nvtRm8.includes('cooperarem para o bem'));

  // Verify end of Bible (Apocalipse 22)
  const nviAp22 = getChapterVerses('NVI', 66, 22);
  const araAp22 = getChapterVerses('ARA', 66, 22);
  const nvtAp22 = getChapterVerses('NVT', 66, 22);
  assert.equal(nviAp22?.verses.length, 21);
  assert.equal(araAp22?.verses.length, 21);
  assert.equal(nvtAp22?.verses.length, 21);

  // Ensure no HTML tags remain in NVT
  assert.equal(nvtGen1?.verses.some((v) => /<[^>]+>/.test(v.text)), false);
});

test('getChapterComparison aligns NVI, ARA, and NVT side by side', () => {
  const comp = getChapterComparison('Salmos', 23);
  assert.equal(comp?.book.name, 'Salmos');
  assert.equal(comp?.chapter, 23);
  assert.equal(comp?.verses.length, 6);
  assert.ok(comp?.verses[0].NVI.length > 0);
  assert.ok(comp?.verses[0].ARA.length > 0);
  assert.ok(comp?.verses[0].NVT.length > 0);
});

test('searchBibleVerses finds direct references and keyword matches across the whole Bible', () => {
  const refSearch = searchBibleVerses('NVT', 'João 3:16');
  assert.equal(refSearch.directReference, true);
  assert.equal(refSearch.results.length, 1);
  assert.equal(refSearch.results[0].book, 'João');
  assert.equal(refSearch.results[0].chapter, 3);
  assert.equal(refSearch.results[0].verse, 16);

  const keywordSearch = searchBibleVerses('ARA', 'pastor nada me faltara', { testament: 'AT' });
  assert.equal(keywordSearch.directReference, false);
  assert.ok(keywordSearch.totalMatches >= 1);
  assert.ok(keywordSearch.results.some((r) => r.book === 'Salmos' && r.chapter === 23));
});

test('exportCompactVersionPack exports all 66 books for offline caching', () => {
  const pack = exportCompactVersionPack('NVI');
  assert.equal(pack.version, 'NVI');
  assert.equal(pack.booksCount, 66);
  assert.ok(pack.versesCount > 30000);
  assert.ok(Array.isArray(pack.chapters['19:23']));
});
