import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIBLE_BOOKS,
  BIBLE_VERSIONS,
  findBibleBook,
  parseScriptureReference,
} from './bibleData';

test('BIBLE_BOOKS contains all 66 canonical books (39 AT + 27 NT)', () => {
  assert.equal(BIBLE_BOOKS.length, 66);
  assert.equal(BIBLE_BOOKS.filter((b) => b.testament === 'AT').length, 39);
  assert.equal(BIBLE_BOOKS.filter((b) => b.testament === 'NT').length, 27);
  const totalChapters = BIBLE_BOOKS.reduce((acc, b) => acc + b.chaptersCount, 0);
  assert.equal(totalChapters, 1189);
});

test('BIBLE_VERSIONS includes NVI, ARA, and NVT', () => {
  const codes = BIBLE_VERSIONS.map((v) => v.code);
  assert.deepEqual(codes, ['NVI', 'ARA', 'NVT']);
});

test('findBibleBook resolves names, abbreviations, numbers, and accent-insensitive strings', () => {
  assert.equal(findBibleBook('Gênesis')?.number, 1);
  assert.equal(findBibleBook('genesis')?.number, 1);
  assert.equal(findBibleBook('João')?.number, 43);
  assert.equal(findBibleBook('joao')?.number, 43);
  assert.equal(findBibleBook('Jó')?.number, 18);
  assert.equal(findBibleBook('rm')?.number, 45);
  assert.equal(findBibleBook('1 Coríntios')?.number, 46);
  assert.equal(findBibleBook(66)?.name, 'Apocalipse');
});

test('parseScriptureReference parses book, chapter, and verse ranges', () => {
  const r1 = parseScriptureReference('Romanos 8:28');
  assert.equal(r1?.book.name, 'Romanos');
  assert.equal(r1?.chapter, 8);
  assert.equal(r1?.verseStart, 28);
  assert.equal(r1?.verseEnd, undefined);

  const r2 = parseScriptureReference('Filipenses 4:6-7');
  assert.equal(r2?.book.name, 'Filipenses');
  assert.equal(r2?.chapter, 4);
  assert.equal(r2?.verseStart, 6);
  assert.equal(r2?.verseEnd, 7);

  const r3 = parseScriptureReference('Salmos 23');
  assert.equal(r3?.book.name, 'Salmos');
  assert.equal(r3?.chapter, 23);
  assert.equal(r3?.verseStart, undefined);
});
