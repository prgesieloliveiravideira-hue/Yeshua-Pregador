import {
  extractText,
  getDocumentProxy,
  registerImageDecoders,
  renderPageAsImage,
} from 'unpdf';
import type { BibleVersion, OutlineImportAudit, Sermon } from '../types';
import {
  applyOriginalDeckToSermon,
  type ExtractedOriginalSlide,
} from './originalDeckBuilder';

export const MAX_DUAL_PDF_CLIENT_BYTES = 50 * 1024 * 1024;
const MAX_INLINE_MESSAGE_PDF_BYTES = 4 * 1024 * 1024;
const MAX_INLINE_PPTX_BYTES = 6 * 1024 * 1024;
const MAX_RENDERED_IMAGES_TOTAL_BYTES = 3.5 * 1024 * 1024;

export type CrossRefSlidesKind = 'pptx' | 'pdf';
export type CrossRefMessageKind = 'docx' | 'doc' | 'pdf' | 'txt';

export interface LoadedPdfFile {
  fileName: string;
  mimeType: string;
  size: number;
  bytes: Uint8Array;
  fileKind?: CrossRefSlidesKind | CrossRefMessageKind;
}

export interface RenderedPageImagePayload {
  pageNumber: number;
  mimeType: string;
  dataBase64: string;
}

export function formatPdfBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  try {
    const buffer = await file.arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    throw new Error(
      `Não foi possível ler "${file.name}" no navegador. Se estiver aberto no PowerPoint ou Word, feche ou salve uma cópia local e tente novamente.`
    );
  }
}

export async function readAndValidateSlidesDeckFile(
  file: File,
  slotLabel = 'Apresentação (PowerPoint ou PDF)'
): Promise<LoadedPdfFile> {
  const lower = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (lower.endsWith('.ppt') && !lower.endsWith('.pptx')) {
    throw new Error(
      `O arquivo "${file.name}" está no formato PowerPoint antigo (.ppt). No PowerPoint, clique em "Salvar como" e escolha .pptx ou .pdf.`
    );
  }

  const isPptx =
    lower.endsWith('.pptx') ||
    mime.includes('presentationml') ||
    mime.includes('powerpoint');
  const isPdf = lower.endsWith('.pdf') || mime === 'application/pdf';

  if (!isPptx && !isPdf) {
    throw new Error(
      `Em "${slotLabel}", selecione uma apresentação PowerPoint (.pptx) ou PDF de slides (.pdf).`
    );
  }
  if (file.size === 0) {
    throw new Error(`O arquivo selecionado em "${slotLabel}" está vazio (0 bytes).`);
  }
  if (file.size > MAX_DUAL_PDF_CLIENT_BYTES) {
    throw new Error(`O arquivo "${file.name}" excede o limite de 50 MB.`);
  }

  const bytes = await readFileBytes(file);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle2 =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  if (isPptx) {
    if (isOle2) {
      throw new Error(
        `O arquivo "${file.name}" está no formato binário antigo (.ppt). Salve como .pptx ou .pdf.`
      );
    }
    if (!isZip) {
      throw new Error(`O arquivo PowerPoint "${file.name}" não possui uma estrutura .pptx válida.`);
    }
    return {
      fileName: file.name,
      mimeType:
        mime && mime !== 'application/octet-stream'
          ? file.type
          : 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      size: file.size,
      bytes,
      fileKind: 'pptx',
    };
  }

  if (!head.includes('%PDF-')) {
    throw new Error(
      `O arquivo "${file.name}" não possui uma assinatura PDF válida (%PDF-).`
    );
  }

  return {
    fileName: file.name,
    mimeType: 'application/pdf',
    size: file.size,
    bytes,
    fileKind: 'pdf',
  };
}

export async function readAndValidateOutlineMessageFile(
  file: File,
  slotLabel = 'Esboço da Mensagem (Word ou PDF)'
): Promise<LoadedPdfFile> {
  const lower = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();

  const kind: CrossRefMessageKind | null =
    lower.endsWith('.docx') || mime.includes('wordprocessingml')
      ? 'docx'
      : lower.endsWith('.doc') || mime === 'application/msword'
      ? 'doc'
      : lower.endsWith('.pdf') || mime === 'application/pdf'
      ? 'pdf'
      : lower.endsWith('.txt') || lower.endsWith('.md') || mime.startsWith('text/')
      ? 'txt'
      : null;

  if (!kind) {
    throw new Error(
      `Em "${slotLabel}", selecione um documento Word (.docx, .doc), PDF (.pdf) ou texto (.txt).`
    );
  }
  if (file.size === 0) {
    throw new Error(`O arquivo selecionado em "${slotLabel}" está vazio (0 bytes).`);
  }
  if (file.size > MAX_DUAL_PDF_CLIENT_BYTES) {
    throw new Error(`O arquivo "${file.name}" excede o limite de 50 MB.`);
  }

  const bytes = await readFileBytes(file);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle2 =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  const trimmedHead = head.replace(/^\uFEFF/, '').trimStart();
  const isRtf = trimmedHead.startsWith('{\\rtf');
  const isHtmlOrXml = /^<(?:!doctype|html|xml|\?xml)/i.test(trimmedHead);

  if (kind === 'pdf' && !head.includes('%PDF-')) {
    throw new Error(`O arquivo "${file.name}" não possui uma assinatura PDF válida (%PDF-).`);
  }
  if (kind === 'docx' && !isZip && !isOle2 && !isRtf && !isHtmlOrXml) {
    throw new Error(`O arquivo Word "${file.name}" não possui uma estrutura .docx válida.`);
  }

  const resolvedMime =
    kind === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : kind === 'doc'
      ? 'application/msword'
      : kind === 'pdf'
      ? 'application/pdf'
      : 'text/plain;charset=utf-8';

  return {
    fileName: file.name,
    mimeType: mime && mime !== 'application/octet-stream' ? file.type : resolvedMime,
    size: file.size,
    bytes,
    fileKind: kind,
  };
}

export async function readAndValidatePdfFile(
  file: File,
  slotLabel: string
): Promise<LoadedPdfFile> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pptx') || lower.endsWith('.ppt')) {
    return readAndValidateSlidesDeckFile(file, slotLabel);
  }
  if (lower.endsWith('.docx') || lower.endsWith('.doc') || lower.endsWith('.txt') || lower.endsWith('.md')) {
    return readAndValidateOutlineMessageFile(file, slotLabel);
  }
  if (slotLabel.toLowerCase().includes('slide') || slotLabel.toLowerCase().includes('powerpoint')) {
    return readAndValidateSlidesDeckFile(file, slotLabel);
  }
  return readAndValidateOutlineMessageFile(file, slotLabel);
}

async function inflateRawBrowser(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Navegador sem suporte a DecompressionStream para descompactar PPTX grande.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([copy.buffer]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

function decodeXmlText(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parsePptxParagraphsBrowser(xmlStr: string): string[] {
  const paragraphs: string[] = [];
  const pRegex = /<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRegex.exec(xmlStr)) !== null) {
    const inner = pm[1];
    const parts: string[] = [];
    const tRegex = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tRegex.exec(inner)) !== null) {
      parts.push(decodeXmlText(tm[1]));
    }
    const line = parts.join('').replace(/\s+/g, ' ').trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs;
}

const MAX_SLIDE_DATA_URL_CHARS = 650_000;

function mimeFromMediaPath(entryName: string): string {
  const lower = entryName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

async function compressDataUrlToMaxChars(
  dataUrl: string,
  maxChars = MAX_SLIDE_DATA_URL_CHARS
): Promise<string> {
  if (!dataUrl || dataUrl.length <= maxChars) return dataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }

  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const steps: Array<{ maxWidth: number; quality: number }> = [
          { maxWidth: 1920, quality: 0.92 },
          { maxWidth: 1440, quality: 0.88 },
          { maxWidth: 1200, quality: 0.82 },
          { maxWidth: 960, quality: 0.78 },
        ];
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        let best = dataUrl;
        for (const step of steps) {
          const scale = img.naturalWidth > step.maxWidth ? step.maxWidth / img.naturalWidth : 1;
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const candidate = canvas.toDataURL('image/jpeg', step.quality);
          best = candidate;
          if (candidate.length <= maxChars) {
            resolve(candidate);
            return;
          }
        }
        resolve(best);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function compressMediaBytesToDataUrl(
  bytes: Uint8Array,
  mimeType: string,
  _maxChars = 15_000_000
): Promise<string | undefined> {
  if (!bytes || bytes.length === 0) return undefined;
  return `data:${mimeType};base64,${uint8ArrayToBase64(bytes)}`;
}

export async function extractOriginalPptxSlides(
  bytes: Uint8Array,
  options?: { includeImages?: boolean }
): Promise<{
  slideCount: number;
  combinedText: string;
  summaryForPrompt: string;
  originalSlides: ExtractedOriginalSlide[];
}> {
  const includeImages = options?.includeImages ?? true;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocd = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Estrutura ZIP inválida no PowerPoint (.pptx).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const utf8Decoder = new TextDecoder('utf-8');

  const xmlEntries = new Map<string, string>();
  const mediaEntries = new Map<string, Uint8Array>();
  let cursor = cdOffset;
  for (let entry = 0; entry < totalEntries && cursor + 46 <= bytes.length; entry++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const entryName = utf8Decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    const isXmlEntry =
      /^ppt\/(?:slides\/(?:slide\d+\.xml|_rels\/slide\d+\.xml\.rels)|notesSlides\/notesSlide\d+\.xml)$/i.test(
        entryName
      );
    const isMediaEntry =
      includeImages && /^ppt\/media\/.+\.(?:png|jpe?g|webp|gif)$/i.test(entryName);

    if (!isXmlEntry && !isMediaEntry) {
      continue;
    }
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.length) continue;

    try {
      const slice = bytes.subarray(dataStart, dataEnd);
      const rawData =
        method === 0
          ? slice
          : method === 8
          ? await inflateRawBrowser(slice)
          : null;
      if (rawData) {
        if (isXmlEntry) {
          xmlEntries.set(entryName, utf8Decoder.decode(rawData));
        } else if (isMediaEntry && rawData.length <= 6 * 1024 * 1024) {
          mediaEntries.set(entryName.toLowerCase(), rawData);
        }
      }
    } catch {
      // Ignore single entry error
    }
  }

  const slideKeys = Array.from(xmlEntries.keys())
    .map((k) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(k);
      return m ? { num: parseInt(m[1], 10), key: k } : null;
    })
    .filter((v): v is { num: number; key: string } => v !== null)
    .sort((a, b) => a.num - b.num);

  const summaryBlocks: string[] = [];
  const textBlocks: string[] = [];
  const originalSlides: ExtractedOriginalSlide[] = [];

  for (let i = 0; i < slideKeys.length; i++) {
    const orderNum = i + 1;
    const xmlStr = xmlEntries.get(slideKeys[i].key) || '';

    let title = '';
    const bodyLines: string[] = [];
    const spRegex = /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/gi;
    let spMatch: RegExpExecArray | null;

    while ((spMatch = spRegex.exec(xmlStr)) !== null) {
      const spXml = spMatch[1];
      const isSlideNum = /<p:ph[^>]*type="sldNum"/i.test(spXml);
      if (isSlideNum) continue;
      const isTitlePlaceholder = /<p:ph[^>]*type="(?:title|ctrTitle)"/i.test(spXml);
      const paras = parsePptxParagraphsBrowser(spXml);
      if (paras.length === 0) continue;
      if (isTitlePlaceholder && !title) {
        title = paras.join(' ').trim();
      } else {
        bodyLines.push(...paras);
      }
    }

    if (!title && bodyLines.length === 0) {
      const allParas = parsePptxParagraphsBrowser(xmlStr);
      if (allParas.length > 0) {
        title = allParas[0];
        bodyLines.push(...allParas.slice(1));
      }
    } else if (!title && bodyLines.length > 0) {
      title = bodyLines.shift() || '';
    }

    const bgHexMatch = /<p:bg\b[\s\S]*?<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/i.exec(xmlStr);
    const backgroundHex = bgHexMatch ? `#${bgHexMatch[1].toUpperCase()}` : undefined;

    let notesText = '';
    let imageDataUrl: string | undefined;
    const rels = xmlEntries.get(`ppt/slides/_rels/slide${slideKeys[i].num}.xml.rels`);
    if (rels) {
      const notesMatch = /Target="[^"]*?(notesSlide\d+\.xml)"/i.exec(rels);
      if (notesMatch) {
        const notesXml = xmlEntries.get(`ppt/notesSlides/${notesMatch[1]}`);
        if (notesXml) {
          notesText = parsePptxParagraphsBrowser(notesXml)
            .filter((l) => !/^\d{1,3}$/.test(l.trim()))
            .join('\n')
            .trim();
        }
      }

      if (includeImages) {
        const imgTargets: Array<{ key: string; bytes: Uint8Array }> = [];
        const imgRegex = /Target="[^"]*?(media\/[^"]+\.(?:png|jpe?g|webp|gif))"/gi;
        let im: RegExpExecArray | null;
        while ((im = imgRegex.exec(rels)) !== null) {
          const mediaKey = `ppt/${im[1].replace(/^\/+/, '').toLowerCase()}`;
          const mediaBytes = mediaEntries.get(mediaKey);
          if (mediaBytes) {
            imgTargets.push({ key: mediaKey, bytes: mediaBytes });
          }
        }
        imgTargets.sort((a, b) => b.bytes.length - a.bytes.length);
        if (imgTargets[0]) {
          imageDataUrl = await compressMediaBytesToDataUrl(
            imgTargets[0].bytes,
            mimeFromMediaPath(imgTargets[0].key)
          );
        }
      }
    }

    const textCombinedLen = `${title} ${bodyLines.join(' ')}`.trim().length;
    const isFullImageSlide = Boolean(imageDataUrl && textCombinedLen < 35);
    const promptTitle = title || `Slide ${orderNum}`;

    originalSlides.push({
      slideNumber: orderNum,
      title: isFullImageSlide ? '' : title,
      bodyLines: isFullImageSlide ? [] : bodyLines,
      notesText,
      ...(imageDataUrl ? { imageDataUrl } : {}),
      isFullImageSlide,
      ...(backgroundHex ? { backgroundHex } : {}),
    });

    textBlocks.push(
      `[Slide ${orderNum}] ${[promptTitle, ...bodyLines, notesText].filter(Boolean).join('\n')}`
    );
    const block = [`[Slide ${orderNum} de ${slideKeys.length}] Título: ${promptTitle}`];
    if (bodyLines.length > 0) block.push(`  Pontos no slide: ${bodyLines.join(' | ')}`);
    if (notesText) block.push(`  Notas do apresentador no PowerPoint: ${notesText}`);
    summaryBlocks.push(block.join('\n'));
  }

  return {
    slideCount: slideKeys.length,
    combinedText: textBlocks.join('\n\n'),
    summaryForPrompt: summaryBlocks.join('\n\n'),
    originalSlides,
  };
}

async function renderPdfInBrowser(
  pdfBytes: Uint8Array,
  options: {
    renderImages: boolean;
    maxPages: number;
    width: number;
    quality: number;
    extractPerPageTitles?: boolean;
    onProgress?: (label: string) => void;
    progressPrefix?: string;
  }
): Promise<{
  pageCount: number;
  extractedText: string;
  pageTitles: string[];
  pageImages: RenderedPageImagePayload[];
}> {
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  const pdf = await getDocumentProxy(copy);

  try {
    const pageCount = pdf.numPages || 0;
    let extractedText = '';
    const pageTitles: string[] = [];
    try {
      const perPage = await extractText(pdf, { mergePages: false });
      if (Array.isArray(perPage.text)) {
        for (const pt of perPage.text) {
          const firstLine = String(pt || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find((l) => l.length > 1);
          pageTitles.push(firstLine ? firstLine.slice(0, 90) : '');
        }
        extractedText = perPage.text.join('\n\n').trim();
      } else {
        extractedText = String(perPage.text || '').trim();
      }
    } catch {
      extractedText = '';
    }

    const pageImages: RenderedPageImagePayload[] = [];
    if (options.renderImages && pageCount > 0) {
      await registerImageDecoders();
      const limit = Math.min(pageCount, options.maxPages);

      const renderBatch = async (width: number, quality: number) => {
        const out: RenderedPageImagePayload[] = [];
        for (let pageNum = 1; pageNum <= limit; pageNum++) {
          options.onProgress?.(
            `${options.progressPrefix || 'Processando página'} ${pageNum} de ${limit}...`
          );
          let dataUrl = (await renderPageAsImage(pdf, pageNum, {
            width,
            format: 'jpeg',
            quality,
            toDataURL: true,
          })) as string;
          if (dataUrl.length > MAX_SLIDE_DATA_URL_CHARS) {
            dataUrl = await compressDataUrlToMaxChars(dataUrl, MAX_SLIDE_DATA_URL_CHARS);
          }
          const cleanB64 = dataUrl.includes(',') ? dataUrl.split(',').pop() || '' : dataUrl;
          if (cleanB64) {
            out.push({
              pageNumber: pageNum,
              mimeType: 'image/jpeg',
              dataBase64: cleanB64,
            });
          }
        }
        return out;
      };

      const initialWidth = pageCount > 18 ? Math.min(options.width, 800) : options.width;
      const initialQuality = pageCount > 18 ? Math.min(options.quality, 0.68) : options.quality;
      let rendered = await renderBatch(initialWidth, initialQuality);

      const totalB64Bytes = rendered.reduce((acc, item) => acc + item.dataBase64.length, 0);
      if (totalB64Bytes > MAX_RENDERED_IMAGES_TOTAL_BYTES) {
        rendered = await renderBatch(640, 0.58);
      }

      pageImages.push(...rendered);
    }

    return { pageCount, extractedText, pageTitles, pageImages };
  } finally {
    await pdf.loadingTask?.destroy?.().catch(() => {});
  }
}

export async function extractOriginalDeckSlides(
  deckFile: LoadedPdfFile,
  onProgress?: (label: string) => void
): Promise<ExtractedOriginalSlide[]> {
  const isPptx =
    deckFile.fileKind === 'pptx' || deckFile.fileName.toLowerCase().endsWith('.pptx');

  if (isPptx) {
    onProgress?.('Lendo slides originais do PowerPoint...');
    const parsed = await extractOriginalPptxSlides(deckFile.bytes, { includeImages: true });
    if (parsed.originalSlides.length === 0) {
      throw new Error('Nenhum slide encontrado no arquivo PowerPoint enviado.');
    }
    return parsed.originalSlides;
  }

  onProgress?.('Capturando imagem fiel de cada slide do PDF...');
  const rendered = await renderPdfInBrowser(deckFile.bytes, {
    renderImages: true,
    maxPages: 40,
    width: 1920,
    quality: 0.95,
    extractPerPageTitles: true,
    onProgress,
    progressPrefix: 'Convertendo slide',
  });

  if (rendered.pageImages.length === 0) {
    throw new Error('Não foi possível ler as páginas do PDF de slides enviado.');
  }

  return rendered.pageImages.map((img, idx) => ({
    slideNumber: img.pageNumber || idx + 1,
    title: rendered.pageTitles[idx] || `Slide ${img.pageNumber || idx + 1}`,
    bodyLines: [],
    notesText: '',
    imageDataUrl: `data:${img.mimeType || 'image/jpeg'};base64,${img.dataBase64}`,
    isFullImageSlide: true,
  }));
}

async function buildCompactAiThumbnails(
  images: RenderedPageImagePayload[],
  options: { extractedText: string; pageCount: number; maxWidth?: number; quality?: number }
): Promise<RenderedPageImagePayload[]> {
  if (images.length === 0) return [];
  const totalPages = Math.max(1, options.pageCount || images.length);
  const textLen = (options.extractedText || '').trim().length;
  const isTextRich = textLen >= Math.max(220, totalPages * 32);
  const maxImages = isTextRich ? 8 : 20;

  let chosen = images;
  if (images.length > maxImages) {
    const picked: RenderedPageImagePayload[] = [];
    const used = new Set<number>();
    for (let slot = 0; slot < maxImages; slot++) {
      const idx =
        slot === maxImages - 1
          ? images.length - 1
          : Math.round((slot / Math.max(1, maxImages - 1)) * (images.length - 1));
      if (!used.has(idx)) {
        used.add(idx);
        picked.push(images[idx]);
      }
    }
    chosen = picked;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return chosen;
  }

  const targetWidth = options.maxWidth ?? 540;
  const targetQuality = options.quality ?? 0.55;

  const resized: RenderedPageImagePayload[] = [];
  for (const item of chosen) {
    const srcUrl = `data:${item.mimeType || 'image/jpeg'};base64,${item.dataBase64}`;
    const compactDataUrl = await new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const scale = img.naturalWidth > targetWidth ? targetWidth / img.naturalWidth : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(srcUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', targetQuality));
        } catch {
          resolve(srcUrl);
        }
      };
      img.onerror = () => resolve(srcUrl);
      img.src = srcUrl;
    });
    const cleanB64 = compactDataUrl.includes(',')
      ? compactDataUrl.split(',').pop() || ''
      : compactDataUrl;
    if (cleanB64) {
      resized.push({
        pageNumber: item.pageNumber,
        mimeType: 'image/jpeg',
        dataBase64: cleanB64,
      });
    }
  }
  return resized;
}

export async function postDualPdfCrossReference(params: {
  slidesPdf: LoadedPdfFile;
  messagePdf: LoadedPdfFile;
  targetMinutes: number;
  bibleVersion: BibleVersion;
  fidelityMode: 'integral' | 'pulpit';
  preserveOriginalVisual?: boolean;
  optionalInstruction?: string;
  onProgress?: (label: string) => void;
}): Promise<{ sermon: Sermon; audit: OutlineImportAudit }> {
  const { slidesPdf, messagePdf, onProgress } = params;
  const preserveOriginal = params.preserveOriginalVisual !== false;
  const slidesKind: CrossRefSlidesKind =
    slidesPdf.fileKind === 'pptx' || slidesPdf.fileName.toLowerCase().endsWith('.pptx')
      ? 'pptx'
      : 'pdf';
  const messageKind: CrossRefMessageKind =
    messagePdf.fileKind === 'docx' ||
    messagePdf.fileKind === 'doc' ||
    messagePdf.fileKind === 'txt' ||
    messagePdf.fileKind === 'pdf'
      ? messagePdf.fileKind
      : messagePdf.fileName.toLowerCase().endsWith('.docx')
      ? 'docx'
      : messagePdf.fileName.toLowerCase().endsWith('.doc')
      ? 'doc'
      : messagePdf.fileName.toLowerCase().endsWith('.pdf')
      ? 'pdf'
      : 'txt';

  const bodyPayload: Record<string, unknown> = {
    slidesFileName: slidesPdf.fileName,
    slidesMimeType: slidesPdf.mimeType,
    messageFileName: messagePdf.fileName,
    messageMimeType: messagePdf.mimeType,
    targetMinutes: params.targetMinutes,
    bibleVersion: params.bibleVersion,
    fidelityMode: params.fidelityMode,
    preserveOriginalDeck: preserveOriginal,
    optionalInstruction: params.optionalInstruction?.trim() || '',
  };

  let preparedCompactPayload = false;
  let originalSlidesForLock: ExtractedOriginalSlide[] = [];

  // 1) Prepare Arquivo 1 (PowerPoint .pptx or Slides PDF)
  if (slidesKind === 'pptx') {
    onProgress?.('Lendo slides do PowerPoint...');
    const extracted = await extractOriginalPptxSlides(slidesPdf.bytes, {
      includeImages: preserveOriginal,
    });
    originalSlidesForLock = extracted.originalSlides;
    bodyPayload.slidesPageCount = extracted.slideCount;
    bodyPayload.slidesExtractedText = extracted.combinedText;
    bodyPayload.pptxSlidesBreakdown = extracted.summaryForPrompt;

    // Only attach compact AI thumbnails for picture-heavy PPTX slides lacking text
    const imageOnlySlides: RenderedPageImagePayload[] = extracted.originalSlides
      .filter((s) => s.isFullImageSlide && s.imageDataUrl)
      .slice(0, 6)
      .map((s) => ({
        pageNumber: s.slideNumber,
        mimeType: 'image/jpeg',
        dataBase64: s.imageDataUrl!.includes(',')
          ? s.imageDataUrl!.split(',').pop() || ''
          : s.imageDataUrl!,
      }))
      .filter((s) => Boolean(s.dataBase64));

    if (imageOnlySlides.length > 0) {
      bodyPayload.slidePageImages = await buildCompactAiThumbnails(imageOnlySlides, {
        extractedText: '',
        pageCount: imageOnlySlides.length,
        maxWidth: 512,
        quality: 0.55,
      });
    } else if (!extracted.combinedText.trim() && slidesPdf.size <= MAX_INLINE_PPTX_BYTES) {
      bodyPayload.slidesPdfBase64 = uint8ArrayToBase64(slidesPdf.bytes);
    }
    preparedCompactPayload = true;
  } else {
    try {
      onProgress?.('Otimizando páginas do PDF de slides para leitura rápida...');
      const rendered = await renderPdfInBrowser(slidesPdf.bytes, {
        renderImages: true,
        maxPages: 32,
        width: preserveOriginal ? 1920 : 560,
        quality: preserveOriginal ? 0.95 : 0.56,
        extractPerPageTitles: true,
        onProgress,
        progressPrefix: 'Otimizando slide',
      });
      bodyPayload.slidesPageCount = rendered.pageCount;
      bodyPayload.slidesExtractedText = rendered.extractedText;
      if (rendered.pageImages.length > 0) {
        if (preserveOriginal) {
          originalSlidesForLock = rendered.pageImages.map((img, idx) => ({
            slideNumber: img.pageNumber || idx + 1,
            title: rendered.pageTitles[idx] || `Slide ${img.pageNumber || idx + 1}`,
            bodyLines: [],
            notesText: '',
            imageDataUrl: `data:${img.mimeType || 'image/jpeg'};base64,${img.dataBase64}`,
            isFullImageSlide: true,
          }));
        }
        bodyPayload.slidePageImages = await buildCompactAiThumbnails(rendered.pageImages, {
          extractedText: rendered.extractedText,
          pageCount: rendered.pageCount,
          maxWidth: 540,
          quality: 0.55,
        });
        preparedCompactPayload = true;
      } else if (slidesPdf.size <= MAX_INLINE_MESSAGE_PDF_BYTES) {
        bodyPayload.slidesPdfBase64 = uint8ArrayToBase64(slidesPdf.bytes);
        preparedCompactPayload = true;
      }
    } catch (renderErr) {
      if (slidesPdf.size <= MAX_INLINE_MESSAGE_PDF_BYTES) {
        bodyPayload.slidesPdfBase64 = uint8ArrayToBase64(slidesPdf.bytes);
        preparedCompactPayload = true;
      } else {
        console.warn('[IDE APP][DualUpload] Falha ao otimizar PDF de slides no navegador:', renderErr);
      }
    }
  }

  // 2) Prepare Arquivo 2 (Word .docx/.doc/.txt or Message PDF)
  if (messageKind === 'pdf') {
    try {
      onProgress?.('Lendo texto do PDF da mensagem...');
      const meta = await renderPdfInBrowser(messagePdf.bytes, {
        renderImages: false,
        maxPages: 24,
        width: 560,
        quality: 0.58,
      });
      bodyPayload.messagePageCount = meta.pageCount;
      bodyPayload.messageExtractedText = meta.extractedText;

      // Only send binary PDF or rendered pages if extracted text is sparse (scanned PDF)
      if (meta.extractedText.trim().length < 300) {
        if (messagePdf.size <= MAX_INLINE_MESSAGE_PDF_BYTES) {
          bodyPayload.messagePdfBase64 = uint8ArrayToBase64(messagePdf.bytes);
        } else {
          onProgress?.('Renderizando páginas escaneadas do PDF da mensagem...');
          const renderedMsg = await renderPdfInBrowser(messagePdf.bytes, {
            renderImages: true,
            maxPages: 14,
            width: 560,
            quality: 0.58,
            onProgress,
            progressPrefix: 'Lendo página',
          });
          bodyPayload.messagePageImages = renderedMsg.pageImages;
        }
      }
    } catch {
      if (messagePdf.size <= MAX_INLINE_MESSAGE_PDF_BYTES) {
        bodyPayload.messagePdfBase64 = uint8ArrayToBase64(messagePdf.bytes);
      }
    }
  } else {
    bodyPayload.messagePdfBase64 = uint8ArrayToBase64(messagePdf.bytes);
  }

  const finalizeResult = (sermon: Sermon, audit: OutlineImportAudit) => ({
    sermon: preserveOriginal
      ? applyOriginalDeckToSermon(sermon, originalSlidesForLock, { preserveVisual: true })
      : sermon,
    audit,
  });

  const pollDualPdfJobUntilComplete = async (
    jobId: string
  ): Promise<{ sermon: Sermon; audit: OutlineImportAudit }> => {
    const maxWaitMs = 3 * 60 * 1000;
    const pollIntervalMs = 1500;
    const startedAt = Date.now();
    let consecutiveTransientErrors = 0;

    while (Date.now() - startedAt < maxWaitMs) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      try {
        const statusRes = await fetch(
          `/api/outline/import-dual-pdf/status/${encodeURIComponent(jobId)}`,
          {
            method: 'GET',
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          }
        );

        const rawStatus = await statusRes.text();
        let statusData: {
          ok?: boolean;
          status?: string;
          stageLabel?: string;
          sermon?: Sermon;
          audit?: OutlineImportAudit;
          error?: string;
        } | null = null;
        if (rawStatus) {
          try {
            statusData = JSON.parse(rawStatus);
          } catch {
            statusData = null;
          }
        }

        if (statusRes.status === 502 || statusRes.status === 503 || statusRes.status === 504) {
          consecutiveTransientErrors += 1;
          if (consecutiveTransientErrors >= 5) {
            throw new Error(
              `Erro HTTP ${statusRes.status} ao consultar o cruzamento dos arquivos.`
            );
          }
          continue;
        }

        consecutiveTransientErrors = 0;

        if (statusData?.status === 'completed' && statusData.sermon && statusData.audit) {
          return { sermon: statusData.sermon, audit: statusData.audit };
        }

        if (
          statusData?.status === 'failed' ||
          statusData?.status === 'not_found' ||
          statusRes.status === 404
        ) {
          throw new Error(
            statusData?.error || 'Falha ao cruzar a apresentação de slides com o esboço.'
          );
        }

        if (!statusRes.ok) {
          throw new Error(
            statusData?.error ||
              `Erro HTTP ${statusRes.status} ao acompanhar o cruzamento dos arquivos.`
          );
        }

        if (statusData?.stageLabel) {
          onProgress?.(statusData.stageLabel);
        }
      } catch (pollErr: unknown) {
        if (pollErr instanceof TypeError) {
          consecutiveTransientErrors += 1;
          if (consecutiveTransientErrors < 5) continue;
        }
        throw pollErr;
      }
    }

    throw new Error(
      'O cruzamento dos arquivos demorou mais que o esperado. Tente novamente em instantes.'
    );
  };

  // Prefer compact JSON route whenever slides were prepared compactly (< ~5MB)
  if (preparedCompactPayload) {
    onProgress?.('Cruzando slides e mensagem com a IA...');
    bodyPayload.asyncJob = true;
    const jsonRes = await fetch('/api/outline/import-dual-pdf?async=1', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Async-Job': '1',
      },
      body: JSON.stringify(bodyPayload),
    });

    const rawText = await jsonRes.text();
    let jsonData: {
      ok?: boolean;
      async?: boolean;
      jobId?: string;
      stageLabel?: string;
      error?: string;
      sermon?: Sermon;
      audit?: OutlineImportAudit;
    } | null = null;
    if (rawText) {
      try {
        jsonData = JSON.parse(rawText);
      } catch {
        jsonData = null;
      }
    }

    if (jsonRes.ok && jsonData?.ok && jsonData.async && jsonData.jobId) {
      if (jsonData.stageLabel) onProgress?.(jsonData.stageLabel);
      const completed = await pollDualPdfJobUntilComplete(jsonData.jobId);
      return finalizeResult(completed.sermon, completed.audit);
    }

    if (jsonRes.ok && jsonData?.ok && jsonData.sermon && jsonData.audit) {
      return finalizeResult(jsonData.sermon, jsonData.audit);
    }

    const previewErr = rawText
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    throw new Error(
      jsonData?.error ||
        (previewErr
          ? `Erro HTTP ${jsonRes.status} ao cruzar os arquivos: ${previewErr}`
          : `Erro HTTP ${jsonRes.status} ao cruzar os arquivos enviados.`)
    );
  }

  // Fallback FormData only when browser compact rendering didn't succeed and raw size is manageable
  onProgress?.('Enviando arquivos para cruzamento com IA...');
  const fd = new FormData();
  const slidesCopy = new Uint8Array(slidesPdf.bytes.byteLength);
  slidesCopy.set(slidesPdf.bytes);
  const msgCopy = new Uint8Array(messagePdf.bytes.byteLength);
  msgCopy.set(messagePdf.bytes);

  fd.append(
    'slidesPdf',
    new Blob([slidesCopy.buffer], { type: slidesPdf.mimeType }),
    slidesPdf.fileName
  );
  fd.append(
    'messagePdf',
    new Blob([msgCopy.buffer], { type: messagePdf.mimeType }),
    messagePdf.fileName
  );
  fd.append('slidesFileName', slidesPdf.fileName);
  fd.append('messageFileName', messagePdf.fileName);
  fd.append('targetMinutes', String(params.targetMinutes));
  fd.append('bibleVersion', params.bibleVersion);
  fd.append('fidelityMode', params.fidelityMode);
  fd.append('preserveOriginalDeck', String(preserveOriginal));
  fd.append('asyncJob', 'true');
  if (params.optionalInstruction?.trim()) {
    fd.append('optionalInstruction', params.optionalInstruction.trim());
  }

  const formRes = await fetch('/api/outline/import-dual-pdf?async=1', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-Async-Job': '1' },
    body: fd,
  });
  const formText = await formRes.text();
  let formDataParsed: {
    ok?: boolean;
    async?: boolean;
    jobId?: string;
    stageLabel?: string;
    error?: string;
    sermon?: Sermon;
    audit?: OutlineImportAudit;
  } | null = null;
  if (formText) {
    try {
      formDataParsed = JSON.parse(formText);
    } catch {
      formDataParsed = null;
    }
  }

  if (formRes.ok && formDataParsed?.ok && formDataParsed.async && formDataParsed.jobId) {
    if (formDataParsed.stageLabel) onProgress?.(formDataParsed.stageLabel);
    const completed = await pollDualPdfJobUntilComplete(formDataParsed.jobId);
    return finalizeResult(completed.sermon, completed.audit);
  }

  if (!formRes.ok || !formDataParsed?.ok || !formDataParsed.sermon || !formDataParsed.audit) {
    const previewErr = formText
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    throw new Error(
      formDataParsed?.error ||
        (previewErr
          ? `Erro HTTP ${formRes.status} ao cruzar os arquivos: ${previewErr}`
          : `Erro HTTP ${formRes.status} ao cruzar os arquivos enviados.`)
    );
  }

  return finalizeResult(formDataParsed.sermon, formDataParsed.audit);
}
