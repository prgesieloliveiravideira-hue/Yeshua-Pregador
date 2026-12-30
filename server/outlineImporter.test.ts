import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  buildDualPdfCrossReferencePrompt,
  convertDocxHtmlToStructuredOutline,
  ensureMultiTopicOutline,
  extractBibleReferencesFromText,
  extractPptxSlidesFromBuffer,
  extractTextFromDocumentBuffer,
  finalizeImportedTopicsWithSlides,
  mergeDualPdfAiPayloadToSermon,
  reconcileBibleVersesWithTopics,
  selectAiPromptImages,
  structureDualPdfMessageWithAI,
  structureUploadedOutlineManually,
  validatePdfBuffer,
} from './outlineImporter';
import { auditVerbatimCoverage } from './verbatimOutline';
import type { SermonSlide, SermonTopic } from '../src/types';

function buildZipBuffer(files: Array<{ name: string; content: Buffer }>): Buffer {

  // CRC32 table
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const compressed = zlib.deflateRawSync(file.content);
    const crc = crc32(file.content);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(file.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, compressed);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(file.content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function createMinimalDocxBuffer(paragraphText: string): Buffer {
  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return buildZipBuffer([
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
          '</Types>',
        'utf8'
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
          '</Relationships>',
        'utf8'
      ),
    },
    {
      name: 'word/document.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
          '<w:body><w:p><w:r><w:t>' +
          escapeXml(paragraphText) +
          '</w:t></w:r></w:p></w:body></w:document>',
        'utf8'
      ),
    },
  ]);
}

function createSamplePptxBuffer(slideTitles: string[]): Buffer {
  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const files: Array<{ name: string; content: Buffer }> = [];
  slideTitles.forEach((title, idx) => {
    const n = idx + 1;
    files.push({
      name: `ppt/slides/slide${n}.xml`,
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
          `<p:cSld><p:spTree>` +
          `<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${escapeXml(
            title
          )}</a:t></a:r></a:p></p:txBody></p:sp>` +
          `<p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Ponto principal do slide ${n}</a:t></a:r></a:p></p:txBody></p:sp>` +
          `</p:spTree></p:cSld></p:sld>`,
        'utf8'
      ),
    });
    if (n === 1) {
      files.push({
        name: 'ppt/slides/_rels/slide1.xml.rels',
        content: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>' +
            '</Relationships>',
          'utf8'
        ),
      });
      files.push({
        name: 'ppt/notesSlides/notesSlide1.xml',
        content: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
            '<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Nota pastoral de abertura</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>',
          'utf8'
        ),
      });
    }
  });
  return buildZipBuffer(files);
}

function createMinimalPdfBuffer(text: string): Buffer {
  const safeText = text.replace(/[()\\]/g, '\\$&');
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${safeText}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

test('extractBibleReferencesFromText finds all Portuguese citations, abbreviations, ranges, and Jó vs João without false positives', () => {
  const sermonText = `
    Culto de domingo às 19:30 no ano de 2026.
    Texto base: Romanos 8:28, 31-32 e Filipenses 4:6-7.
    Também veremos Jó 42:2 e Jo 3.16 sobre o amor de Deus.
    No tópico 2, leia 1 Co 13:4-7, Sl 23:1 e Ap 21:4.
    Cuidado com números aleatórios como at 10 minutos ou Salmos 999:5.
  `;

  const refs = extractBibleReferencesFromText(sermonText, 'NVI');
  const names = refs.map((r) => r.canonicalRef);

  assert.ok(names.includes('Romanos 8:28'));
  assert.ok(names.includes('Romanos 8:31-32'));
  assert.ok(names.includes('Filipenses 4:6-7'));
  assert.ok(names.includes('Jó 42:2'));
  assert.ok(names.includes('João 3:16'));
  assert.ok(names.includes('1 Coríntios 13:4-7'));
  assert.ok(names.includes('Salmos 23:1'));
  assert.ok(names.includes('Apocalipse 21:4'));
  assert.equal(names.some((n) => n.includes('999')), false);

  const romanos28 = refs.find((r) => r.canonicalRef === 'Romanos 8:28');
  assert.ok(romanos28?.verseText.includes('Sabemos que Deus age em todas as coisas'));
});

test('reconcileBibleVersesWithTopics guarantees zero Bible verses are left out', () => {
  const sourceRefs = extractBibleReferencesFromText(
    'Base: Romanos 8:28. Apoio: Salmos 23:1, João 3:16 e Isaías 40:31.',
    'NVI'
  );
  assert.equal(sourceRefs.length, 4);

  // Suppose AI only included Romanos 8:28 and forgot Salmos 23:1, João 3:16, Isaías 40:31
  const aiTopics: SermonTopic[] = [
    {
      id: 't1',
      order: 1,
      title: 'Introdução: O Propósito de Deus',
      scriptureReference: 'Romanos 8:28',
      scriptureText: '',
      targetMinutes: 10,
      notes: ['Deus opera em todas as coisas.'],
    },
    {
      id: 't2',
      order: 2,
      title: 'Tópico 1: O Bom Pastor e a Esperança',
      targetMinutes: 15,
      notes: ['Confiança contínua.'],
    },
  ];

  const { topics, reconciledCount, preservedReferences } = reconcileBibleVersesWithTopics(
    aiTopics,
    sourceRefs,
    'NVI'
  );

  assert.equal(preservedReferences.length, 4);
  assert.equal(reconciledCount, 3);

  const allTopicRefs = topics.flatMap((t) => [
    ...(t.scriptureReference ? [t.scriptureReference] : []),
    ...(t.supportingScriptures?.map((s) => s.reference) || []),
  ]);

  for (const expected of ['Romanos 8:28', 'Salmos 23:1', 'João 3:16', 'Isaías 40:31']) {
    assert.ok(allTopicRefs.includes(expected), `Missing reconciled verse: ${expected}`);
  }
  assert.ok((topics[0].scriptureText || '').length > 10);
});

test('extractTextFromDocumentBuffer extracts text from Word .docx, PDF .pdf, and rejects invalid headers', async () => {
  const docxBuf = createMinimalDocxBuffer('Esboco Fiel: A Esperanca em Romanos 8:28 e Joao 3:16.');
  const docxRes = await extractTextFromDocumentBuffer(docxBuf, 'sermao.docx');
  assert.equal(docxRes.format, 'docx');
  assert.ok(docxRes.text.includes('Romanos 8:28'));

  const pdfBuf = createMinimalPdfBuffer('Mensagem em PDF sobre Salmos 23:1 e Filipenses 4:6');
  const pdfRes = await extractTextFromDocumentBuffer(pdfBuf, 'sermao.pdf');
  assert.equal(pdfRes.format, 'pdf');
  assert.ok(pdfRes.text.includes('Salmos 23:1'));

  const pdfWithLeadingBytes = Buffer.concat([
    Buffer.from('\uFEFF\n  '),
    createMinimalPdfBuffer('Sermao em PDF com Efesios 2:8'),
  ]);
  const pdfBomRes = await extractTextFromDocumentBuffer(pdfWithLeadingBytes, 'sermao-bom.pdf');
  assert.equal(pdfBomRes.format, 'pdf');
  assert.ok(pdfBomRes.text.includes('Efesios 2:8'));

  // Valid %PDF- header with unreadable stream must gracefully fall back so Gemini inlineData can read it
  const complexPdf = Buffer.from('%PDF-1.7\n%%EOF\n', 'utf8');
  const complexPdfRes = await extractTextFromDocumentBuffer(complexPdf, 'escaneado.pdf');
  assert.equal(complexPdfRes.format, 'pdf');
  assert.equal(complexPdfRes.text, '');

  // RTF saved with .docx extension and ZIP .docx saved with .doc extension
  const rtfAsDocx = Buffer.from('{\\rtf1\\ansi Esbo\\\'e7o em Romanos 12:1}', 'latin1');
  const rtfRes = await extractTextFromDocumentBuffer(rtfAsDocx, 'esboco-rtf.docx');
  assert.ok(rtfRes.text.includes('Romanos 12:1'));

  const zipAsDoc = createMinimalDocxBuffer('Mensagem em Hebreus 11:1');
  const zipDocRes = await extractTextFromDocumentBuffer(zipAsDoc, 'mensagem.doc');
  assert.ok(zipDocRes.text.includes('Hebreus 11:1'));

  await assert.rejects(
    () => extractTextFromDocumentBuffer(Buffer.from('not-a-docx'), 'falso.docx'),
    /estrutura Word válida/
  );
  await assert.rejects(
    () => extractTextFromDocumentBuffer(Buffer.from('not-a-pdf'), 'falso.pdf'),
    /PDF enviado parece inválido/
  );
});

test('convertDocxHtmlToStructuredOutline preserves Word headings, bold subtitles, and bullets for intelligent segmentation', () => {
  const html = `
    <h1>A Graça que Transforma</h1>
    <p>Introdução ao texto de Efésios 2:8-9.</p>
    <p><strong>1. A Origem da Graça</strong></p>
    <p>Não vem de obras humanas.</p>
    <ul><li>Salvação pela fé</li><li>Dom gratuito de Deus</li></ul>
    <h2>2. O Propósito Prático</h2>
    <p>Fomos criados para boas obras.</p>
  `;
  const structured = convertDocxHtmlToStructuredOutline(html);
  assert.ok(structured.includes('## [SEÇÃO] A Graça que Transforma'));
  assert.ok(structured.includes('### [SUBTÍTULO] **1. A Origem da Graça**'));
  assert.ok(structured.includes('• Salvação pela fé'));
  assert.ok(structured.includes('## [SEÇÃO] 2. O Propósito Prático'));
});

test('ensureMultiTopicOutline segments collapsed multi-paragraph Word content into 3+ intelligent preaching topics with balanced time', () => {
  const singleCollapsedTopic: SermonTopic[] = [
    {
      id: 'collapsed-1',
      order: 1,
      title: 'Mensagem Completa',
      scriptureReference: 'Romanos 8:28',
      scriptureText: 'Sabemos que Deus age em todas as coisas...',
      targetMinutes: 35,
      notes: [
        'Muitos cristãos enfrentam dúvidas quando o caminho parece escuro e silencioso.',
        'Em Romanos 8:28 vemos que a soberania de Deus tece cada detalhe para o nosso bem.',
        'Segundo Salmos 23:1, o Bom Pastor nunca abandona suas ovelhas nos vales difíceis.',
        'Na prática diária, precisamos trocar a ansiedade pela oração constante como ensina Filipenses 4:6.',
        'Hoje é o dia de renovar sua aliança e caminhar em fé inabalável diante de toda prova.',
      ],
    },
  ];

  const sourceText = singleCollapsedTopic[0].notes.join('\n\n');
  const segmented = ensureMultiTopicOutline(singleCollapsedTopic, 35, sourceText);

  assert.ok(segmented.length >= 3 && segmented.length <= 5, `Expected 3-5 topics, got ${segmented.length}`);
  const totalMinutes = segmented.reduce((sum, t) => sum + t.targetMinutes, 0);
  assert.equal(totalMinutes, 35);
  assert.equal(segmented[0].slide?.layout, 'hero');
  assert.equal(segmented[segmented.length - 1].slide?.layout, 'appeal');
});

test('finalizeImportedTopicsWithSlides preserves 100% of Bible verses and attaches modern PowerPoint slides to every segmented topic', async () => {
  const sourceText = [
    'Quando a tempestade chega, nossa âncora precisa estar firmada em Romanos 8:28.',
    'O Senhor sustenta seus filhos em paz perfeita conforme Filipenses 4:6-7.',
    'Mesmo no vale, declaramos Salmos 23:1 com plena convicção.',
    'Consagre sua semana diante do altar e viva a promessa de Isaías 40:31.',
  ].join('\n\n');

  const detectedRefs = extractBibleReferencesFromText(sourceText, 'NVI');
  assert.equal(detectedRefs.length, 4);

  const rawTopics: SermonTopic[] = [
    {
      id: 'raw-1',
      order: 1,
      title: 'Único Bloco Inicial',
      targetMinutes: 30,
      notes: sourceText.split('\n\n'),
    },
  ];

  const mockSlideFn = async ({ request }: { request: { topics: Array<{ id: string; title: string; scriptureReference?: string }> } }): Promise<SermonSlide[]> =>
    request.topics.map((t, idx) => ({
      topicId: t.id,
      layout: idx === 0 ? 'hero' : idx === request.topics.length - 1 ? 'appeal' : 'points',
      theme: idx === request.topics.length - 1 ? 'gold' : 'noir',
      eyebrow: `ETAPA ${idx + 1}`,
      headline: `Slide Moderno ${idx + 1}`,
      subtitle: 'Clareza bíblica para o telão',
      keyPoints: ['Verdade bíblica central', 'Aplicação prática imediata'],
      scriptureReference: t.scriptureReference,
      footerCallout: 'Firmeza na Palavra de Deus',
    }));

  const finalized = await finalizeImportedTopicsWithSlides({
    topics: rawTopics,
    rawSourceText: sourceText,
    detectedRefs,
    targetMinutes: 30,
    bibleVersion: 'NVI',
    sermonTitle: 'Fé Inabalável',
    sermonTheme: 'Confiança nas promessas',
    apiKey: 'test-key',
    generateSlidesFn: mockSlideFn as never,
  });

  assert.ok(finalized.topics.length >= 3);
  assert.equal(finalized.preservedReferences.length, 4);
  for (const topic of finalized.topics) {
    assert.ok(topic.slide, 'Every topic must have a complete PowerPoint SermonSlide');
    assert.ok(topic.slide?.eyebrow);
    assert.ok(topic.slide?.footerCallout);
    assert.ok(topic.slideKeyPoints && topic.slideKeyPoints.length >= 2);
  }
  assert.equal(finalized.topics[0].slide?.layout, 'hero');
  assert.equal(finalized.topics[finalized.topics.length - 1].slide?.layout, 'appeal');
});

test('finalizeImportedTopicsWithSlides skips redundant Stage 2 LLM call when Stage 1 slides are already complete and syncs reconciled scriptures', async () => {
  const sourceText = 'Texto base Romanos 8:28 e Filipenses 4:6 e Salmos 23:1.';
  const detectedRefs = extractBibleReferencesFromText(sourceText, 'NVI');

  const completeTopics: SermonTopic[] = [
    {
      id: 't-complete-1',
      order: 1,
      title: '1. Propósito Eterno',
      targetMinutes: 10,
      notes: ['Deus opera em todas as coisas com fidelidade.'],
      slide: {
        topicId: 't-complete-1',
        layout: 'hero',
        theme: 'noir',
        eyebrow: 'ABERTURA',
        headline: 'Propósito Soberano em Cada Passo',
        subtitle: 'Nada foge do controle divino',
        keyPoints: ['Soberania constante', 'Esperança firme'],
        footerCallout: 'Confie no plano de Deus',
      },
    },
    {
      id: 't-complete-2',
      order: 2,
      title: '2. Paz na Oração',
      targetMinutes: 10,
      notes: ['Entregue a ansiedade em Filipenses 4:6.'],
      slide: {
        topicId: 't-complete-2',
        layout: 'points',
        theme: 'noir',
        eyebrow: 'PILAR 01',
        headline: 'Troque Ansiedade por Oração',
        subtitle: 'A paz guarda o coração',
        keyPoints: ['Oração sincera', 'Gratidão diária'],
        footerCallout: 'Descanse na presença do Pai',
      },
    },
    {
      id: 't-complete-3',
      order: 3,
      title: '3. O Bom Pastor',
      targetMinutes: 10,
      notes: ['Nada faltará segundo Salmos 23:1.'],
      slide: {
        topicId: 't-complete-3',
        layout: 'appeal',
        theme: 'gold',
        eyebrow: 'APELO FINAL',
        headline: 'Caminhe Guiado pelo Pastor',
        subtitle: 'Direção segura em cada vale',
        keyPoints: ['Provisão fiel', 'Consolo no vale'],
        footerCallout: 'Entregue sua semana ao Senhor',
      },
    },
  ];

  // No generateSlidesFn passed and complete Stage 1 slides -> should NOT fail even with dummy apiKey
  const finalized = await finalizeImportedTopicsWithSlides({
    topics: completeTopics,
    rawSourceText: sourceText,
    detectedRefs,
    targetMinutes: 30,
    bibleVersion: 'NVI',
    sermonTitle: 'Paz e Propósito',
    sermonTheme: 'Confiança cristã',
    apiKey: 'dummy-unused-key',
  });

  assert.equal(finalized.topics.length, 3);
  assert.equal(finalized.preservedReferences.length, 3);
  assert.ok(finalized.topics[0].slide?.scriptureReference, 'Reconciled verse synced onto slide');
});

test('structureUploadedOutlineManually extracts topics and preserves 100% of Bible verses without an AI key', async () => {
  const manualText = [
    'A Força da Fé Cristã',
    '',
    '1. A Base da Nossa Confiança',
    'Quando enfrentamos vales difíceis, descansamos em Romanos 8:28.',
    'O Bom Pastor caminha conosco conforme Salmos 23:1.',
    '',
    '2. Paz que Excede Todo Entendimento',
    'Em toda oração e súplica apresentamos tudo a Deus em Filipenses 4:6-7.',
    '',
    '3. Conclusão e Chamado à Consagração',
    'Aqueles que esperam no Senhor renovam suas forças como em Isaías 40:31.',
  ].join('\n');

  const buf = createMinimalDocxBuffer(manualText);
  const result = await structureUploadedOutlineManually({
    buffer: buf,
    fileName: 'forca-da-fe.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    targetMinutes: 30,
    bibleVersion: 'NVI',
    fidelityMode: 'integral',
  });

  assert.ok(result.sermon.topics.length >= 2);
  assert.equal(result.audit.totalBibleVersesDetected, 4);
  assert.equal(result.audit.totalBibleVersesPreserved, 4);
  assert.equal(result.audit.verses.length, 4);
  const totalMinutes = result.sermon.topics.reduce((acc, t) => acc + t.targetMinutes, 0);
  assert.equal(totalMinutes, 30);

  const imageOnlyPdf = Buffer.from('%PDF-1.7\n%%EOF\n', 'utf8');
  await assert.rejects(
    () =>
      structureUploadedOutlineManually({
        buffer: imageOnlyPdf,
        fileName: 'escaneado.pdf',
        mimeType: 'application/pdf',
        targetMinutes: 30,
        bibleVersion: 'NVI',
        fidelityMode: 'integral',
      }),
    /imagens escaneadas/
  );
});

test('validatePdfBuffer validates %PDF- signature and rejects empty or corrupted files', () => {
  assert.doesNotThrow(() => validatePdfBuffer(createMinimalPdfBuffer('Salmos 126:1'), 'Slides'));
  assert.throws(() => validatePdfBuffer(Buffer.alloc(0), 'Slides'), /vazio/);
  assert.throws(() => validatePdfBuffer(Buffer.from('<html>not pdf</html>'), 'Mensagem'), /%PDF-/);
});

test('buildDualPdfCrossReferencePrompt and mergeDualPdfAiPayloadToSermon cross-reference slides and message while preserving 100% of Bible verses', async () => {
  const messageText = [
    'Quando o Senhor Restaura Nossa Sorte',
    'Texto Base: Salmos 126:1-6 e Joel 2:25.',
    'Deus muda o cativeiro e transforma lágrimas em cânticos conforme Isaías 61:3.',
  ].join('\n');
  const slidesText = ''; // Simulates 100% image-based slide PDF

  const detectedRefs = extractBibleReferencesFromText(
    `${messageText}\nJoão 16:33`,
    'NVI'
  );
  assert.ok(detectedRefs.length >= 3);

  const { systemInstruction, promptText } = buildDualPdfCrossReferencePrompt({
    slidesFileName: 'slides-imagens.pdf',
    slidesPageCount: 15,
    slidesExtractedText: slidesText,
    messageFileName: 'mensagem-esboco.pdf',
    messagePageCount: 9,
    messageExtractedText: messageText,
    detectedRefs,
    targetMinutes: 40,
    bibleVersion: 'NVI',
    fidelityMode: 'integral',
    optionalInstruction: 'Seguir exatamente os 15 slides',
  });

  assert.ok(systemInstruction.includes('CRUZAR AS INFORMAÇÕES'));
  assert.ok(promptText.includes('slides-imagens.pdf (15 página(s))'));
  assert.ok(promptText.includes('mensagem-esboco.pdf (9 página(s))'));
  assert.ok(promptText.includes('composto principalmente por imagens visuais'));
  assert.ok(promptText.includes('Seguir exatamente os 15 slides'));

  const result = await mergeDualPdfAiPayloadToSermon({
    parsed: {
      title: 'Quando o Senhor Restaura Nossa Sorte',
      theme: 'A alegria da colheita após o vale',
      mainScripture: 'Salmos 126:1-6',
      topics: [
        {
          title: 'Capa: Quando o Senhor Restaura Nossa Sorte',
          scripture: 'Salmos 126:1-6',
          estimatedMinutes: 8,
          notes: ['==O Senhor muda a sorte== daquele que confia nele.'],
          slideEyebrow: 'ABERTURA',
          slideHeadline: 'Quando o Senhor Restaura Nossa Sorte',
          slideKeyPoints: ['Soberania que surpreende'], // Only 1 keyPoint — must still be preserved!
          slideLayout: 'hero',
          slideTheme: 'noir',
        },
        {
          title: '1. O Tempo da Restituição',
          scripture: 'Joel 2:25',
          estimatedMinutes: 16,
          notes: ['__Nada do que foi perdido foge ao poder restaurador de Deus.__'],
          slideEyebrow: 'SLIDE 02',
          slideHeadline: 'Restituição dos Anos Consumidos',
          slideKeyPoints: ['Promessa fiel', 'Colheita com júbilo'],
          slideLayout: 'points',
          slideTheme: 'noir',
        },
        {
          title: '2. Colhendo com Cânticos de Alegria',
          estimatedMinutes: 16,
          notes: ['Aquele que sai chorando voltará trazendo seus feixes.'],
          slideEyebrow: 'APELO FINAL',
          slideHeadline: 'Troca Cinzas por Coroa de Alegria',
          slideKeyPoints: ['Perseverança em oração'],
          slideLayout: 'appeal',
          slideTheme: 'gold',
        },
      ],
    },
    slidesFileName: 'slides-imagens.pdf',
    slidesExtractedText: slidesText,
    messageFileName: 'mensagem-esboco.pdf',
    messageExtractedText: messageText,
    detectedRefs,
    targetMinutes: 40,
    bibleVersion: 'NVI',
  });

  assert.equal(result.audit.fileFormat, 'pdf');
  assert.equal(result.sermon.tags?.includes('PDF Imagens + Mensagem'), true);
  assert.equal(result.sermon.topics.length, 3);

  // Stage 1 slide headline with <2 keyPoints must be preserved intact (not overwritten)
  assert.equal(
    result.sermon.topics[0].slide?.headline,
    'Quando o Senhor Restaura Nossa Sorte'
  );
  assert.deepEqual(result.sermon.topics[0].slide?.keyPoints, ['Soberania que surpreende']);

  // Pulpit notes retain ==destaque== and __sublinhado__
  assert.ok(result.sermon.topics[0].notes[0].includes('==O Senhor muda a sorte=='));
  assert.ok(result.sermon.topics[1].notes[0].includes('__Nada do que foi perdido'));

  // 100% of Bible verses across both PDFs are reconciled & preserved
  assert.equal(result.audit.totalBibleVersesPreserved, result.audit.totalBibleVersesDetected);
  const allRefs = result.sermon.topics.flatMap((t) => [
    ...(t.scriptureReference ? [t.scriptureReference] : []),
    ...(t.supportingScriptures?.map((s) => s.reference) || []),
  ]);
  for (const expected of ['Salmos 126:1-6', 'Joel 2:25', 'Isaías 61:3', 'João 16:33']) {
    assert.ok(allRefs.includes(expected), `Missing Bible reference: ${expected}`);
  }

  // Balanced minutes sum to 40
  const totalMinutes = result.sermon.topics.reduce((acc, t) => acc + t.targetMinutes, 0);
  assert.equal(totalMinutes, 40);
});

test('extractPptxSlidesFromBuffer extracts 15 slides in exact numeric order with notes and feeds PPTX + Word cross-referencing prompt', () => {
  const titles = Array.from({ length: 15 }, (_, i) => `Slide ${i + 1}: Restauração em Salmos 126:${(i % 6) + 1}`);
  const pptxBuf = createSamplePptxBuffer(titles);
  const extracted = extractPptxSlidesFromBuffer(pptxBuf);

  assert.equal(extracted.slideCount, 15);
  assert.equal(extracted.slides[0].slideNumber, 1);
  assert.equal(extracted.slides[1].slideNumber, 2);
  assert.equal(extracted.slides[9].title, titles[9]);
  assert.equal(extracted.slides[14].slideNumber, 15);
  assert.equal(extracted.slides[14].title, titles[14]);
  assert.equal(extracted.slides[0].notesText, 'Nota pastoral de abertura');

  const prompt = buildDualPdfCrossReferencePrompt({
    slidesFileName: 'esboco-15-slides.pptx',
    slidesFileFormat: 'pptx',
    slidesPageCount: extracted.slideCount,
    slidesExtractedText: extracted.combinedText,
    pptxSlidesBreakdown: extracted.summaryForPrompt,
    messageFileName: 'mensagem-completa.docx',
    messageFileFormat: 'docx',
    messageExtractedText: 'Introdução e desenvolvimento completo de Salmos 126:1-6.',
    detectedRefs: extractBibleReferencesFromText('Salmos 126:1-6 e Joel 2:25', 'NVI'),
    targetMinutes: 45,
    bibleVersion: 'NVI',
    fidelityMode: 'integral',
  });

  assert.ok(prompt.systemInstruction.includes('EXATAMENTE 15 tópico(s)'));
  assert.ok(prompt.systemInstruction.includes('PowerPoint .pptx pronto'));
  assert.ok(prompt.systemInstruction.includes('Word do Esboço'));
  assert.ok(prompt.promptText.includes('[Slide 15 de 15]'));
  assert.ok(prompt.promptText.includes('ESTRUTURA SLIDE POR SLIDE DO POWERPOINT'));
});

test('structureDualPdfMessageWithAI rejects cleanly when API key is missing or PPT binary format is used', async () => {
  const pptxBuf = createSamplePptxBuffer(['Capa', 'Ponto 1']);
  const docxBuf = createMinimalDocxBuffer('Mensagem base em Salmos 23:1');

  await assert.rejects(
    () =>
      structureDualPdfMessageWithAI({
        slidesPdfBuffer: pptxBuf,
        slidesFileName: 'slides.pptx',
        messagePdfBuffer: docxBuf,
        messageFileName: 'esboco.docx',
        targetMinutes: 35,
        bibleVersion: 'NVI',
        fidelityMode: 'integral',
        apiKey: '',
      }),
    /GEMINI_API_KEY/
  );

  await assert.rejects(
    () =>
      structureDualPdfMessageWithAI({
        slidesPdfBuffer: pptxBuf,
        slidesFileName: 'apresentacao-antiga.ppt',
        messagePdfBuffer: docxBuf,
        messageFileName: 'esboco.docx',
        targetMinutes: 35,
        bibleVersion: 'NVI',
        fidelityMode: 'integral',
        apiKey: 'dummy-key',
      }),
    /\.pptx ou PDF/
  );
});

test('selectAiPromptImages caps text-rich decks at 8 distributed pages while retaining visual-only pages up to 20', () => {
  const samplePages = Array.from({ length: 24 }, (_, idx) => ({
    pageNumber: idx + 1,
    dataBase64: `page-${idx + 1}`,
  }));

  const textRichSelected = selectAiPromptImages({
    images: samplePages,
    extractedText: 'Conteúdo completo extraído dos slides. '.repeat(40),
    pageCount: 24,
  });
  assert.equal(textRichSelected.length, 8);
  assert.equal(textRichSelected[0].pageNumber, 1);
  assert.equal(textRichSelected[textRichSelected.length - 1].pageNumber, 24);

  const visualOnlySelected = selectAiPromptImages({
    images: samplePages,
    extractedText: '',
    pageCount: 24,
  });
  assert.equal(visualOnlySelected.length, 20);
  assert.equal(visualOnlySelected[0].pageNumber, 1);
  assert.equal(visualOnlySelected[visualOnlySelected.length - 1].pageNumber, 24);
});

test('structureDualPdfMessageWithAI aborts stalled primary model on timeout and succeeds on fast fallback model', async () => {
  const pptxBuf = createSamplePptxBuffer([
    'Capa: Fé em Meio à Tempestade',
    '1. Confiança em Salmos 23:1',
    '2. Descanso em Filipenses 4:6-7',
  ]);
  const docxBuf = createMinimalDocxBuffer(
    [
      'Mensagem: Fé em Meio à Tempestade.',
      'Texto base: Salmos 23:1 e Filipenses 4:6-7.',
      'Quando o caminho se estreita, o Bom Pastor conduz em paz.',
      'Em oração entregamos toda ansiedade ao Senhor.',
    ].join('\n\n')
  );

  const attemptedModels: string[] = [];
  const stages: string[] = [];
  let primaryAborted = false;

  const result = await structureDualPdfMessageWithAI({
    slidesPdfBuffer: pptxBuf,
    slidesFileName: 'tempestade.pptx',
    messagePdfBuffer: docxBuf,
    messageFileName: 'esboco-tempestade.docx',
    targetMinutes: 30,
    bibleVersion: 'NVI',
    fidelityMode: 'integral',
    apiKey: 'test-api-key',
    attemptTimeoutsMs: { primary: 50, fallback: 500 },
    onStageChange: (stage) => stages.push(stage),
    runModelForTest: async ({ model, signal }) => {
      attemptedModels.push(model);
      if (model === 'gemini-4-hydrogen') {
        return await new Promise<string>((_, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              primaryAborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true }
          );
        });
      }

      return JSON.stringify({
        title: 'Fé em Meio à Tempestade',
        theme: 'Confiança e Paz em Deus',
        mainScripture: 'Salmos 23:1',
        topics: [
          {
            title: 'Capa: Fé em Meio à Tempestade',
            scripture: 'Salmos 23:1',
            estimatedMinutes: 10,
            notes: ['O Senhor é o nosso Pastor em todo tempo.'],
            slideHeadline: 'Fé em Meio à Tempestade',
            slideKeyPoints: ['Presença do Bom Pastor', 'Direção segura'],
            slideLayout: 'hero',
            slideTheme: 'noir',
          },
          {
            title: '1. Paz pela Oração',
            scripture: 'Filipenses 4:6-7',
            estimatedMinutes: 20,
            notes: ['Entregue cada preocupação em oração sincera.'],
            slideHeadline: 'Paz que Excede Todo Entendimento',
            slideKeyPoints: ['Troque ansiedade por oração', 'Descanse em Deus'],
            slideLayout: 'appeal',
            slideTheme: 'gold',
          },
        ],
      });
    },
  });

  assert.equal(primaryAborted, true, 'Primary stalled attempt should be aborted cleanly');
  assert.deepEqual(attemptedModels, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(
    stages.some((s) => s.includes('modo rápido')),
    true,
    'Fallback stage message should notify user'
  );
  assert.equal(result.sermon.title, 'Fé em Meio à Tempestade');
  assert.equal(result.audit.totalBibleVersesPreserved, result.audit.totalBibleVersesDetected);
  assert.ok(result.sermon.topics[0].scriptureText?.includes('pastor'));
});

test('structureUploadedOutlineManually preserves 100% verbatim text of a 30-line Word docx with zero words dropped or added', async () => {
  const lines = [
    'O Poder da Palavra Viva',
    ...Array.from(
      { length: 29 },
      (_, idx) => `Parágrafo original número ${idx + 1}: confie sempre no Senhor e guarde sua aliança.`
    ),
  ];
  const rawText = lines.join('\n');
  const docxBuf = createMinimalDocxBuffer(rawText);

  const result = await structureUploadedOutlineManually({
    buffer: docxBuf,
    fileName: 'palavra-viva.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    targetMinutes: 40,
    bibleVersion: 'NVI',
    fidelityMode: 'integral',
  });

  const audit = auditVerbatimCoverage(
    rawText,
    result.sermon.topics.map((t) => t.notes)
  );
  assert.equal(audit.isExact, true, `Expected 100% verbatim match, got ${JSON.stringify(audit)}`);
  assert.equal(audit.missingWords, 0);
  assert.equal(audit.addedWords, 0);
});

test('structureDualPdfMessageWithAI in integral mode preserves 100% verbatim Word text even if AI summarizes or invents notes', async () => {
  const pptxBuf = createSamplePptxBuffer([
    'Capa: Aliança Eterna',
    '1. Chamado e Obediência',
    '2. Promessa e Vitória',
  ]);
  const wordText = [
    'Aliança Eterna com o Nosso Criador',
    'Quando Deus chama um coração disposto, ele mesmo prepara todo o caminho conforme Salmos 23:1.',
    'A obediência diária abre portas que nenhuma força humana consegue fechar.',
    'Mesmo nos dias de espera silenciosa, a fidelidade divina continua agindo.',
    'Encerramento: creia na promessa revelada em Filipenses 4:6-7 e descanse em paz.',
  ].join('\n');
  const docxBuf = createMinimalDocxBuffer(wordText);

  const result = await structureDualPdfMessageWithAI({
    slidesPdfBuffer: pptxBuf,
    slidesFileName: 'alianca.pptx',
    messagePdfBuffer: docxBuf,
    messageFileName: 'alianca.docx',
    targetMinutes: 30,
    bibleVersion: 'NVI',
    fidelityMode: 'integral',
    apiKey: 'test-api-key',
    runModelForTest: async () =>
      JSON.stringify({
        title: 'Aliança Eterna',
        theme: 'Fidelidade de Deus',
        mainScripture: 'Salmos 23:1',
        topics: [
          {
            title: 'Capa: Aliança Eterna',
            scripture: 'Salmos 23:1',
            estimatedMinutes: 10,
            notes: ['RESUMO INVENTADO PELA IA sobre aliança e caminho.'],
            slideHeadline: 'Aliança Eterna',
            slideKeyPoints: ['Deus prepara o caminho'],
            slideLayout: 'hero',
            slideTheme: 'noir',
          },
          {
            title: '1. Chamado e Obediência',
            estimatedMinutes: 10,
            notes: ['COMENTÁRIO EXTRA DA IA sobre obediência.'],
            slideHeadline: 'Chamado e Obediência',
            slideKeyPoints: ['Obediência diária'],
            slideLayout: 'points',
            slideTheme: 'noir',
          },
          {
            title: '2. Promessa e Vitória',
            scripture: 'Filipenses 4:6-7',
            estimatedMinutes: 10,
            notes: ['Encerramento alterado pela IA.'],
            slideHeadline: 'Promessa e Vitória',
            slideKeyPoints: ['Descanse em paz'],
            slideLayout: 'appeal',
            slideTheme: 'gold',
          },
        ],
      }),
  });

  const audit = auditVerbatimCoverage(
    wordText,
    result.sermon.topics.map((t) => t.notes)
  );
  assert.equal(audit.isExact, true, `Expected 100% verbatim match, got ${JSON.stringify(audit)}`);
  assert.equal(audit.missingWords, 0);
  assert.equal(audit.addedWords, 0);
  const allNotesText = result.sermon.topics.flatMap((t) => t.notes).join('\n');
  assert.ok(!allNotesText.includes('RESUMO INVENTADO'));
  assert.ok(!allNotesText.includes('COMENTÁRIO EXTRA'));
  assert.ok(!allNotesText.includes('Encerramento alterado'));
});





