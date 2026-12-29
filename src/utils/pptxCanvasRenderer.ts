import type { ExtractedOriginalSlide } from './originalDeckBuilder';

export interface ZipCentralEntry {
  name: string;
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

export interface PptxThemePalette {
  colors: Record<string, string>;
  colorMap: Record<string, string>;
}

export type PptxFill =
  | { type: 'none' }
  | { type: 'solid'; color: string; alpha: number }
  | {
      type: 'gradient';
      angleDeg: number;
      stops: Array<{ pos: number; color: string; alpha: number }>;
    }
  | { type: 'image'; mediaKey: string; alpha: number };

export interface PptxStroke {
  color: string;
  alpha: number;
  widthEmu: number;
  dash?: string;
}

export interface PptxTransform {
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg: number;
  flipH: boolean;
  flipV: boolean;
}

export interface PptxTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fontSizePt: number;
  fontFamily: string;
  color: string;
  alpha: number;
}

export interface PptxTextParagraph {
  align: 'left' | 'center' | 'right' | 'justify';
  level: number;
  bullet: string;
  spaceBeforePt: number;
  spaceAfterPt: number;
  lineSpacingMult: number;
  marginLeftEmu: number;
  indentEmu: number;
  runs: PptxTextRun[];
}

export interface PptxTextBody {
  verticalAnchor: 'top' | 'middle' | 'bottom';
  marginLeftEmu: number;
  marginRightEmu: number;
  marginTopEmu: number;
  marginBottomEmu: number;
  paragraphs: PptxTextParagraph[];
}

export type PptxRenderElement =
  | {
      kind: 'shape';
      geometry: string;
      transform: PptxTransform;
      fill: PptxFill;
      stroke?: PptxStroke;
      textBody?: PptxTextBody;
      cornerRadiusRatio?: number;
    }
  | {
      kind: 'image';
      transform: PptxTransform;
      mediaKey: string;
      crop?: { l: number; t: number; r: number; b: number };
      stroke?: PptxStroke;
      alpha: number;
    }
  | {
      kind: 'table';
      transform: PptxTransform;
      colWidths: number[];
      rows: Array<{
        height: number;
        cells: Array<{
          fill: PptxFill;
          stroke?: PptxStroke;
          textBody?: PptxTextBody;
          colSpan: number;
          rowSpan: number;
        }>;
      }>;
    };

export interface PptxSlideRenderPlan {
  slideNumber: number;
  slidePath: string;
  slideWidthEmu: number;
  slideHeightEmu: number;
  background: PptxFill;
  elements: PptxRenderElement[];
  title: string;
  bodyLines: string[];
  notesText: string;
  singleFullBleedMediaKey?: string;
}

const DEFAULT_SLIDE_WIDTH_EMU = 12_192_000; // 16:9 (13.333 in)
const DEFAULT_SLIDE_HEIGHT_EMU = 6_858_000; // 16:9 (7.5 in)

const DEFAULT_THEME_COLORS: Record<string, string> = {
  dk1: '#000000',
  lt1: '#FFFFFF',
  dk2: '#1F497D',
  lt2: '#EEECE1',
  accent1: '#4F81BD',
  accent2: '#C0504D',
  accent3: '#9BBB59',
  accent4: '#8064A2',
  accent5: '#4BACC6',
  accent6: '#F79646',
  hlink: '#0000FF',
  folHlink: '#800080',
};

const DEFAULT_COLOR_MAP: Record<string, string> = {
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
  accent1: 'accent1',
  accent2: 'accent2',
  accent3: 'accent3',
  accent4: 'accent4',
  accent5: 'accent5',
  accent6: 'accent6',
  hlink: 'hlink',
  folHlink: 'folHlink',
};

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#FF0000',
  green: '#008000',
  blue: '#0000FF',
  yellow: '#FFFF00',
  gold: '#FFD700',
  silver: '#C0C0C0',
  gray: '#808080',
  grey: '#808080',
  navy: '#000080',
  orange: '#FFA500',
  purple: '#800080',
  amber: '#FFBF00',
};

export function decodeXmlEntities(raw: string): string {
  return String(raw || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function getAttr(tagOpen: string, attrName: string): string | undefined {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*"([^"]*)"`, 'i');
  const m = re.exec(tagOpen);
  if (m) return decodeXmlEntities(m[1]);
  const reSingle = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*'([^']*)'`, 'i');
  const ms = reSingle.exec(tagOpen);
  return ms ? decodeXmlEntities(ms[1]) : undefined;
}

function getIntAttr(tagOpen: string, attrName: string): number | undefined {
  const raw = getAttr(tagOpen, attrName);
  if (raw === undefined) return undefined;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

interface XmlElementSlice {
  tagName: string;
  openTag: string;
  innerXml: string;
  start: number;
  end: number;
}

function findMatchingTagEnd(xml: string, tagName: string, searchFrom: number): { innerEnd: number; outerEnd: number } | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokenRe = new RegExp(`<(\\/?)${escaped}(?=\\s|>|\\/>)([^>]*)>`, 'g');
  tokenRe.lastIndex = searchFrom;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(xml)) !== null) {
    const isClose = m[1] === '/';
    const rest = m[2] || '';
    const isSelfClosing = !isClose && /\/\s*$/.test(rest);
    if (isClose) {
      depth--;
      if (depth === 0) {
        return { innerEnd: m.index, outerEnd: m.index + m[0].length };
      }
    } else if (!isSelfClosing) {
      depth++;
    }
  }
  return null;
}

function findDirectChildElements(xml: string, allowedTagNames?: string[]): XmlElementSlice[] {
  const results: XmlElementSlice[] = [];
  if (!xml) return results;
  const allowSet = allowedTagNames ? new Set(allowedTagNames) : null;
  let pos = 0;

  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) break;
    if (xml.startsWith('<!--', lt)) {
      const commentEnd = xml.indexOf('-->', lt + 4);
      pos = commentEnd === -1 ? xml.length : commentEnd + 3;
      continue;
    }
    if (xml.startsWith('<?', lt) || xml.startsWith('<!', lt)) {
      const piEnd = xml.indexOf('>', lt + 2);
      pos = piEnd === -1 ? xml.length : piEnd + 1;
      continue;
    }
    if (xml[lt + 1] === '/') {
      const closeEnd = xml.indexOf('>', lt + 2);
      pos = closeEnd === -1 ? xml.length : closeEnd + 1;
      continue;
    }
    const gt = xml.indexOf('>', lt + 1);
    if (gt === -1) break;

    const openTag = xml.slice(lt, gt + 1);
    const nameMatch = /^<([a-zA-Z0-9_:-]+)/.exec(openTag);
    if (!nameMatch) {
      pos = gt + 1;
      continue;
    }
    const tagName = nameMatch[1];
    const isSelfClosing = /\/\s*>$/.test(openTag);

    if (isSelfClosing) {
      if (!allowSet || allowSet.has(tagName)) {
        results.push({ tagName, openTag, innerXml: '', start: lt, end: gt + 1 });
      }
      pos = gt + 1;
      continue;
    }

    const endInfo = findMatchingTagEnd(xml, tagName, gt + 1);
    if (!endInfo) {
      pos = gt + 1;
      continue;
    }
    if (!allowSet || allowSet.has(tagName)) {
      results.push({
        tagName,
        openTag,
        innerXml: xml.slice(gt + 1, endInfo.innerEnd),
        start: lt,
        end: endInfo.outerEnd,
      });
    }
    pos = endInfo.outerEnd;
  }

  return results;
}

function findFirstDirectChild(xml: string, tagName: string): XmlElementSlice | undefined {
  return findDirectChildElements(xml, [tagName])[0];
}

function findFirstElementRecursive(xml: string, tagName: string): XmlElementSlice | undefined {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openRe = new RegExp(`<${escaped}(?=\\s|>|\\/>)([^>]*)>`);
  const m = openRe.exec(xml);
  if (!m) return undefined;
  const openTag = m[0];
  const isSelfClosing = /\/\s*>$/.test(openTag);
  if (isSelfClosing) {
    return { tagName, openTag, innerXml: '', start: m.index, end: m.index + openTag.length };
  }
  const endInfo = findMatchingTagEnd(xml, tagName, m.index + openTag.length);
  if (!endInfo) return undefined;
  return {
    tagName,
    openTag,
    innerXml: xml.slice(m.index + openTag.length, endInfo.innerEnd),
    start: m.index,
    end: endInfo.outerEnd,
  };
}

export function normalizeZipEntryPath(rawPath: string): string {
  const cleaned = String(rawPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const parts: string[] = [];
  for (const seg of cleaned.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

export function resolveOoxmlRelationshipTarget(sourceXmlPath: string, target: string): string {
  const cleanTarget = String(target || '').replace(/\\/g, '/').trim();
  if (!cleanTarget) return '';
  if (cleanTarget.startsWith('/')) {
    return normalizeZipEntryPath(cleanTarget);
  }
  const dirParts = normalizeZipEntryPath(sourceXmlPath).split('/');
  dirParts.pop(); // remove filename
  return normalizeZipEntryPath([...dirParts, cleanTarget].join('/'));
}

export function parseRelationshipsXml(
  relsXml: string | undefined,
  ownerXmlPath: string
): Map<string, { type: string; target: string }> {
  const map = new Map<string, { type: string; target: string }>();
  if (!relsXml) return map;
  const relRe = /<Relationship\b([^>]*?)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = relRe.exec(relsXml)) !== null) {
    const tag = `<Relationship ${m[1]}>`;
    const id = getAttr(tag, 'Id');
    const type = getAttr(tag, 'Type') || '';
    const target = getAttr(tag, 'Target') || '';
    if (id && target) {
      map.set(id, {
        type,
        target: resolveOoxmlRelationshipTarget(ownerXmlPath, target),
      });
    }
  }
  return map;
}

export function parsePresentationOrderAndSize(
  presentationXml: string | undefined,
  presentationRels: Map<string, { type: string; target: string }>,
  availableSlideKeys: string[]
): {
  orderedSlidePaths: string[];
  slideWidthEmu: number;
  slideHeightEmu: number;
} {
  let slideWidthEmu = DEFAULT_SLIDE_WIDTH_EMU;
  let slideHeightEmu = DEFAULT_SLIDE_HEIGHT_EMU;
  const orderedSlidePaths: string[] = [];

  if (presentationXml) {
    const szMatch = /<p:sldSz\b([^>]*?)\/?>/i.exec(presentationXml);
    if (szMatch) {
      const szTag = `<p:sldSz ${szMatch[1]}>`;
      const cx = getIntAttr(szTag, 'cx');
      const cy = getIntAttr(szTag, 'cy');
      if (cx && cx > 100_000) slideWidthEmu = cx;
      if (cy && cy > 100_000) slideHeightEmu = cy;
    }

    const sldIdLst = findFirstElementRecursive(presentationXml, 'p:sldIdLst');
    if (sldIdLst) {
      const sldIds = findDirectChildElements(sldIdLst.innerXml, ['p:sldId']);
      for (const sldId of sldIds) {
        const rid = getAttr(sldId.openTag, 'r:id') || getAttr(sldId.openTag, 'id');
        if (rid && presentationRels.has(rid)) {
          const target = presentationRels.get(rid)!.target;
          if (target) {
            orderedSlidePaths.push(target);
          }
        }
      }
    }
  }

  if (orderedSlidePaths.length > 0) {
    const seen = new Set(orderedSlidePaths.map((p) => p.toLowerCase()));
    const extras = availableSlideKeys
      .filter((k) => !seen.has(k.toLowerCase()))
      .sort((a, b) => {
        const na = parseInt(/slide(\d+)\.xml/i.exec(a)?.[1] || '0', 10);
        const nb = parseInt(/slide(\d+)\.xml/i.exec(b)?.[1] || '0', 10);
        return na - nb;
      });
    return {
      orderedSlidePaths: [...orderedSlidePaths, ...extras],
      slideWidthEmu,
      slideHeightEmu,
    };
  }

  const numericFallback = [...availableSlideKeys].sort((a, b) => {
    const na = parseInt(/slide(\d+)\.xml/i.exec(a)?.[1] || '0', 10);
    const nb = parseInt(/slide(\d+)\.xml/i.exec(b)?.[1] || '0', 10);
    return na - nb;
  });

  return {
    orderedSlidePaths: numericFallback,
    slideWidthEmu,
    slideHeightEmu,
  };
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0, 0, 0];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, '0').toUpperCase())
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    clampByte(hue2rgb(p, q, h) * 255),
    clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function applyOoxmlColorTransforms(
  baseHex: string,
  innerXml: string
): { color: string; alpha: number } {
  let [r, g, b] = hexToRgb(baseHex);
  let alpha = 1;

  const alphaMatch = /<a:alpha\b[^>]*val="(\d+)"/i.exec(innerXml);
  if (alphaMatch) {
    alpha = Math.max(0, Math.min(1, parseInt(alphaMatch[1], 10) / 100_000));
  }

  const tintMatch = /<a:tint\b[^>]*val="(\d+)"/i.exec(innerXml);
  if (tintMatch) {
    const t = parseInt(tintMatch[1], 10) / 100_000;
    r = r * t + 255 * (1 - t);
    g = g * t + 255 * (1 - t);
    b = b * t + 255 * (1 - t);
  }

  const shadeMatch = /<a:shade\b[^>]*val="(\d+)"/i.exec(innerXml);
  if (shadeMatch) {
    const s = parseInt(shadeMatch[1], 10) / 100_000;
    r *= s;
    g *= s;
    b *= s;
  }

  const lumModMatch = /<a:lumMod\b[^>]*val="(\d+)"/i.exec(innerXml);
  const lumOffMatch = /<a:lumOff\b[^>]*val="(-?\d+)"/i.exec(innerXml);
  if (lumModMatch || lumOffMatch) {
    const [h, s, l] = rgbToHsl(r, g, b);
    const mod = lumModMatch ? parseInt(lumModMatch[1], 10) / 100_000 : 1;
    const off = lumOffMatch ? parseInt(lumOffMatch[1], 10) / 100_000 : 0;
    const nextL = Math.max(0, Math.min(1, l * mod + off));
    [r, g, b] = hslToRgb(h, s, nextL);
  }

  return { color: rgbToHex(r, g, b), alpha };
}

export function parseThemePalette(
  themeXml: string | undefined,
  masterXml?: string
): PptxThemePalette {
  const colors: Record<string, string> = { ...DEFAULT_THEME_COLORS };
  const colorMap: Record<string, string> = { ...DEFAULT_COLOR_MAP };

  if (themeXml) {
    const clrScheme = findFirstElementRecursive(themeXml, 'a:clrScheme');
    if (clrScheme) {
      for (const child of findDirectChildElements(clrScheme.innerXml)) {
        const key = child.tagName.replace(/^a:/, '');
        const srgb = /<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"/i.exec(child.innerXml);
        const sys = /<a:sysClr\b[^>]*lastClr="([0-9A-Fa-f]{6})"/i.exec(child.innerXml);
        if (srgb) {
          colors[key] = `#${srgb[1].toUpperCase()}`;
        } else if (sys) {
          colors[key] = `#${sys[1].toUpperCase()}`;
        }
      }
    }
  }

  if (masterXml) {
    const clrMapMatch = /<p:clrMap\b([^>]*?)\/?>/i.exec(masterXml);
    if (clrMapMatch) {
      const tag = `<p:clrMap ${clrMapMatch[1]}>`;
      for (const key of Object.keys(DEFAULT_COLOR_MAP)) {
        const mapped = getAttr(tag, key);
        if (mapped) colorMap[key] = mapped;
      }
    }
  }

  return { colors, colorMap };
}

function resolveColorFromContainer(
  xml: string,
  palette: PptxThemePalette,
  overridePhClr?: string
): { color: string; alpha: number } | undefined {
  const srgb = findFirstElementRecursive(xml, 'a:srgbClr');
  if (srgb) {
    const val = getAttr(srgb.openTag, 'val');
    if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
      return applyOoxmlColorTransforms(`#${val.toUpperCase()}`, srgb.innerXml);
    }
  }

  const scheme = findFirstElementRecursive(xml, 'a:schemeClr');
  if (scheme) {
    const val = getAttr(scheme.openTag, 'val') || 'tx1';
    let baseHex = '#FFFFFF';
    if (val === 'phClr' && overridePhClr) {
      baseHex = overridePhClr;
    } else {
      const mappedKey = palette.colorMap[val] || val;
      baseHex = palette.colors[mappedKey] || palette.colors[val] || '#FFFFFF';
    }
    return applyOoxmlColorTransforms(baseHex, scheme.innerXml);
  }

  const prst = findFirstElementRecursive(xml, 'a:prstClr');
  if (prst) {
    const val = (getAttr(prst.openTag, 'val') || '').toLowerCase();
    const hex = NAMED_COLORS[val];
    if (hex) {
      return applyOoxmlColorTransforms(hex, prst.innerXml);
    }
  }

  const sys = findFirstElementRecursive(xml, 'a:sysClr');
  if (sys) {
    const last = getAttr(sys.openTag, 'lastClr');
    if (last && /^[0-9A-Fa-f]{6}$/.test(last)) {
      return applyOoxmlColorTransforms(`#${last.toUpperCase()}`, sys.innerXml);
    }
  }

  return undefined;
}

function parseFillFromXml(
  containerXml: string,
  palette: PptxThemePalette,
  rels: Map<string, { type: string; target: string }>,
  availableMediaKeys: Set<string>,
  overridePhClr?: string
): PptxFill | undefined {
  const noFill = findFirstDirectChild(containerXml, 'a:noFill');
  if (noFill) return { type: 'none' };

  const solid = findFirstDirectChild(containerXml, 'a:solidFill');
  if (solid) {
    const c = resolveColorFromContainer(solid.innerXml, palette, overridePhClr);
    if (c) return { type: 'solid', color: c.color, alpha: c.alpha };
  }

  const grad = findFirstDirectChild(containerXml, 'a:gradFill');
  if (grad) {
    const gsLst = findFirstElementRecursive(grad.innerXml, 'a:gsLst');
    const stops: Array<{ pos: number; color: string; alpha: number }> = [];
    if (gsLst) {
      for (const gs of findDirectChildElements(gsLst.innerXml, ['a:gs'])) {
        const posRaw = getIntAttr(gs.openTag, 'pos') ?? 0;
        const c = resolveColorFromContainer(gs.innerXml, palette, overridePhClr);
        if (c) {
          stops.push({
            pos: Math.max(0, Math.min(1, posRaw / 100_000)),
            color: c.color,
            alpha: c.alpha,
          });
        }
      }
    }
    if (stops.length > 0) {
      stops.sort((a, b) => a.pos - b.pos);
      const lin = findFirstElementRecursive(grad.innerXml, 'a:lin');
      const angRaw = lin ? getIntAttr(lin.openTag, 'ang') ?? 0 : 5400000;
      const angleDeg = angRaw / 60_000;
      return { type: 'gradient', angleDeg, stops };
    }
  }

  const blipFill = findFirstDirectChild(containerXml, 'a:blipFill');
  if (blipFill) {
    const blip = findFirstElementRecursive(blipFill.innerXml, 'a:blip');
    if (blip) {
      const embedId = getAttr(blip.openTag, 'r:embed');
      if (embedId && rels.has(embedId)) {
        const target = rels.get(embedId)!.target;
        const lowerTarget = target.toLowerCase();
        if (availableMediaKeys.has(lowerTarget)) {
          const alphaMod = /<a:alphaModFix\b[^>]*amt="(\d+)"/i.exec(blip.innerXml);
          const alpha = alphaMod
            ? Math.max(0, Math.min(1, parseInt(alphaMod[1], 10) / 100_000))
            : 1;
          return { type: 'image', mediaKey: lowerTarget, alpha };
        }
      }
    }
  }

  return undefined;
}

function parseStrokeFromXml(
  spPrXml: string,
  palette: PptxThemePalette
): PptxStroke | undefined {
  const ln = findFirstDirectChild(spPrXml, 'a:ln');
  if (!ln) return undefined;
  if (findFirstDirectChild(ln.innerXml, 'a:noFill')) return undefined;
  const solid = findFirstDirectChild(ln.innerXml, 'a:solidFill');
  if (!solid) return undefined;
  const c = resolveColorFromContainer(solid.innerXml, palette);
  if (!c) return undefined;
  const widthEmu = getIntAttr(ln.openTag, 'w') ?? 12_700;
  const dashEl = findFirstDirectChild(ln.innerXml, 'a:prstDash');
  const dash = dashEl ? getAttr(dashEl.openTag, 'val') : undefined;
  return { color: c.color, alpha: c.alpha, widthEmu, ...(dash ? { dash } : {}) };
}

function parseTransformFromSpPr(spPrXml: string): PptxTransform | undefined {
  const xfrm = findFirstDirectChild(spPrXml, 'a:xfrm');
  if (!xfrm) return undefined;
  const off = findFirstDirectChild(xfrm.innerXml, 'a:off');
  const ext = findFirstDirectChild(xfrm.innerXml, 'a:ext');
  if (!off || !ext) return undefined;

  const x = getIntAttr(off.openTag, 'x') ?? 0;
  const y = getIntAttr(off.openTag, 'y') ?? 0;
  const w = getIntAttr(ext.openTag, 'cx') ?? 0;
  const h = getIntAttr(ext.openTag, 'cy') ?? 0;
  const rotRaw = getIntAttr(xfrm.openTag, 'rot') ?? 0;
  const rotDeg = rotRaw / 60_000;
  const flipH = getAttr(xfrm.openTag, 'flipH') === '1';
  const flipV = getAttr(xfrm.openTag, 'flipV') === '1';

  return { x, y, w, h, rotDeg, flipH, flipV };
}

function mapFontFamily(typeface: string | undefined): string {
  const clean = (typeface || '').trim();
  if (!clean || clean.startsWith('+')) {
    return 'Inter, Calibri, Arial, sans-serif';
  }
  if (/serif|georgia|garamond|palatino|times/i.test(clean)) {
    return `"${clean}", Georgia, serif`;
  }
  if (/mono|consolas|courier/i.test(clean)) {
    return `"${clean}", Consolas, monospace`;
  }
  return `"${clean}", Calibri, Inter, Arial, sans-serif`;
}

interface TextStyleLevelDefaults {
  fontSizePt?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  alpha?: number;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
}

function parseLevelStyleDefaults(
  lvlXml: string,
  palette: PptxThemePalette
): TextStyleLevelDefaults {
  const pPrEl = findFirstDirectChild(lvlXml, 'a:pPr');
  const sourceXml = pPrEl ? lvlXml : `<a:pPr>${lvlXml}</a:pPr>`;
  const algnRaw = pPrEl ? getAttr(pPrEl.openTag, 'algn') : getAttr(lvlXml, 'algn');
  const align: TextStyleLevelDefaults['align'] =
    algnRaw === 'ctr'
      ? 'center'
      : algnRaw === 'r'
      ? 'right'
      : algnRaw === 'just'
      ? 'justify'
      : algnRaw === 'l'
      ? 'left'
      : undefined;

  const defRPr = findFirstElementRecursive(sourceXml, 'a:defRPr');
  if (!defRPr) return { align };

  const sz = getIntAttr(defRPr.openTag, 'sz');
  const b = getAttr(defRPr.openTag, 'b');
  const i = getAttr(defRPr.openTag, 'i');
  const solid = findFirstDirectChild(defRPr.innerXml, 'a:solidFill');
  const col = solid ? resolveColorFromContainer(solid.innerXml, palette) : undefined;
  const latin = findFirstElementRecursive(defRPr.innerXml, 'a:latin');
  const tf = latin ? getAttr(latin.openTag, 'typeface') : undefined;

  return {
    ...(sz ? { fontSizePt: sz / 100 } : {}),
    ...(b !== undefined ? { bold: b === '1' || b === 'true' } : {}),
    ...(i !== undefined ? { italic: i === '1' || i === 'true' } : {}),
    ...(col ? { color: col.color, alpha: col.alpha } : {}),
    ...(tf ? { fontFamily: mapFontFamily(tf) } : {}),
    ...(align ? { align } : {}),
  };
}

function extractLevelDefaultsMap(
  lstStyleXml: string | undefined,
  palette: PptxThemePalette
): Map<number, TextStyleLevelDefaults> {
  const map = new Map<number, TextStyleLevelDefaults>();
  if (!lstStyleXml) return map;
  for (let lvl = 1; lvl <= 9; lvl++) {
    const tag = findFirstDirectChild(lstStyleXml, `a:lvl${lvl}pPr`);
    if (tag) {
      map.set(lvl - 1, {
        ...parseLevelStyleDefaults(tag.innerXml, palette),
        ...(getAttr(tag.openTag, 'algn')
          ? {
              align:
                getAttr(tag.openTag, 'algn') === 'ctr'
                  ? 'center'
                  : getAttr(tag.openTag, 'algn') === 'r'
                  ? 'right'
                  : getAttr(tag.openTag, 'algn') === 'just'
                  ? 'justify'
                  : 'left',
            }
          : {}),
      });
    }
  }
  const defPPr = findFirstDirectChild(lstStyleXml, 'a:defPPr');
  if (defPPr && !map.has(0)) {
    map.set(0, parseLevelStyleDefaults(defPPr.innerXml, palette));
  }
  return map;
}

function parseTextBodyFromXml(
  txBodyXml: string,
  palette: PptxThemePalette,
  inheritedDefaults?: {
    levelMap?: Map<number, TextStyleLevelDefaults>;
    isTitle?: boolean;
    defaultTextColor?: string;
    verticalAnchor?: 'top' | 'middle' | 'bottom';
  }
): PptxTextBody | undefined {
  const bodyPr = findFirstDirectChild(txBodyXml, 'a:bodyPr');
  const anchorRaw = bodyPr ? getAttr(bodyPr.openTag, 'anchor') : undefined;
  const verticalAnchor: 'top' | 'middle' | 'bottom' =
    anchorRaw === 'ctr'
      ? 'middle'
      : anchorRaw === 'b'
      ? 'bottom'
      : anchorRaw === 't'
      ? 'top'
      : inheritedDefaults?.verticalAnchor || (inheritedDefaults?.isTitle ? 'middle' : 'top');

  const marginLeftEmu = (bodyPr ? getIntAttr(bodyPr.openTag, 'lIns') : undefined) ?? 91_440;
  const marginRightEmu = (bodyPr ? getIntAttr(bodyPr.openTag, 'rIns') : undefined) ?? 91_440;
  const marginTopEmu = (bodyPr ? getIntAttr(bodyPr.openTag, 'tIns') : undefined) ?? 45_720;
  const marginBottomEmu = (bodyPr ? getIntAttr(bodyPr.openTag, 'bIns') : undefined) ?? 45_720;

  const ownLstStyle = findFirstDirectChild(txBodyXml, 'a:lstStyle');
  const ownLevelMap = extractLevelDefaultsMap(ownLstStyle?.innerXml, palette);

  const pEls = findDirectChildElements(txBodyXml, ['a:p']);
  const paragraphs: PptxTextParagraph[] = [];

  for (const pEl of pEls) {
    const pPr = findFirstDirectChild(pEl.innerXml, 'a:pPr');
    const level = pPr ? getIntAttr(pPr.openTag, 'lvl') ?? 0 : 0;
    const lvlDefault = ownLevelMap.get(level) || inheritedDefaults?.levelMap?.get(level) || ownLevelMap.get(0) || inheritedDefaults?.levelMap?.get(0);

    const algnRaw = pPr ? getAttr(pPr.openTag, 'algn') : undefined;
    const align: PptxTextParagraph['align'] =
      algnRaw === 'ctr'
        ? 'center'
        : algnRaw === 'r'
        ? 'right'
        : algnRaw === 'just'
        ? 'justify'
        : algnRaw === 'l'
        ? 'left'
        : lvlDefault?.align || (inheritedDefaults?.isTitle ? 'center' : 'left');

    let bullet = '';
    if (pPr) {
      if (!findFirstDirectChild(pPr.innerXml, 'a:buNone')) {
        const buChar = findFirstDirectChild(pPr.innerXml, 'a:buChar');
        if (buChar) {
          bullet = getAttr(buChar.openTag, 'char') || '•';
        } else if (findFirstDirectChild(pPr.innerXml, 'a:buAutoNum')) {
          bullet = `${paragraphs.length + 1}.`;
        }
      }
    }

    const pDefRPr = pPr ? findFirstDirectChild(pPr.innerXml, 'a:defRPr') : undefined;
    const pDefSizePt = pDefRPr && getIntAttr(pDefRPr.openTag, 'sz') ? getIntAttr(pDefRPr.openTag, 'sz')! / 100 : undefined;
    const pDefColor = pDefRPr ? resolveColorFromContainer(pDefRPr.innerXml, palette) : undefined;
    const pDefBold = pDefRPr && getAttr(pDefRPr.openTag, 'b') !== undefined ? getAttr(pDefRPr.openTag, 'b') === '1' : undefined;

    const endParaRPr = findFirstDirectChild(pEl.innerXml, 'a:endParaRPr');
    const endSizePt =
      endParaRPr && getIntAttr(endParaRPr.openTag, 'sz')
        ? getIntAttr(endParaRPr.openTag, 'sz')! / 100
        : undefined;

    const lnSpcEl = pPr ? findFirstDirectChild(pPr.innerXml, 'a:lnSpc') : undefined;
    const spcPctEl = lnSpcEl ? findFirstDirectChild(lnSpcEl.innerXml, 'a:spcPct') : undefined;
    const lineSpacingMult = spcPctEl
      ? Math.max(0.85, Math.min(2.2, (getIntAttr(spcPctEl.openTag, 'val') ?? 115000) / 100_000))
      : 1.18;

    const spcBefEl = pPr ? findFirstDirectChild(pPr.innerXml, 'a:spcBef') : undefined;
    const spcBefPts = spcBefEl ? findFirstDirectChild(spcBefEl.innerXml, 'a:spcPts') : undefined;
    const spaceBeforePt = spcBefPts ? (getIntAttr(spcBefPts.openTag, 'val') ?? 0) / 100 : 0;

    const spcAftEl = pPr ? findFirstDirectChild(pPr.innerXml, 'a:spcAft') : undefined;
    const spcAftPts = spcAftEl ? findFirstDirectChild(spcAftEl.innerXml, 'a:spcPts') : undefined;
    const spaceAfterPt = spcAftPts ? (getIntAttr(spcAftPts.openTag, 'val') ?? 0) / 100 : 4;

    const runs: PptxTextRun[] = [];
    for (const child of findDirectChildElements(pEl.innerXml, ['a:r', 'a:br', 'a:fld'])) {
      if (child.tagName === 'a:br') {
        runs.push({
          text: '\n',
          bold: false,
          italic: false,
          underline: false,
          fontSizePt: lvlDefault?.fontSizePt || (inheritedDefaults?.isTitle ? 40 : 20),
          fontFamily: lvlDefault?.fontFamily || mapFontFamily(undefined),
          color: inheritedDefaults?.defaultTextColor || '#111827',
          alpha: 1,
        });
        continue;
      }

      const rPr = findFirstDirectChild(child.innerXml, 'a:rPr');
      const tEl = findFirstDirectChild(child.innerXml, 'a:t');
      const rawText = tEl ? decodeXmlEntities(tEl.innerXml) : '';
      if (!rawText) continue;

      const szRaw = rPr ? getIntAttr(rPr.openTag, 'sz') : undefined;
      const fontSizePt = szRaw
        ? szRaw / 100
        : pDefSizePt ||
          endSizePt ||
          lvlDefault?.fontSizePt ||
          (inheritedDefaults?.isTitle ? 40 : 20);

      const bAttr = rPr ? getAttr(rPr.openTag, 'b') : undefined;
      const bold = bAttr !== undefined ? bAttr === '1' || bAttr === 'true' : pDefBold ?? lvlDefault?.bold ?? Boolean(inheritedDefaults?.isTitle);

      const iAttr = rPr ? getAttr(rPr.openTag, 'i') : undefined;
      const italic = iAttr !== undefined ? iAttr === '1' || iAttr === 'true' : Boolean(lvlDefault?.italic);

      const uAttr = rPr ? getAttr(rPr.openTag, 'u') : undefined;
      const underline = Boolean(uAttr && uAttr !== 'none');

      const rFill = rPr ? findFirstDirectChild(rPr.innerXml, 'a:solidFill') : undefined;
      const rCol = rFill ? resolveColorFromContainer(rFill.innerXml, palette) : undefined;
      const latin = rPr ? findFirstDirectChild(rPr.innerXml, 'a:latin') : undefined;
      const tf = latin ? getAttr(latin.openTag, 'typeface') : undefined;

      const finalColor =
        rCol?.color ||
        pDefColor?.color ||
        lvlDefault?.color ||
        inheritedDefaults?.defaultTextColor ||
        palette.colors[palette.colorMap.tx1 || 'dk1'] ||
        '#111827';
      const finalAlpha = rCol?.alpha ?? pDefColor?.alpha ?? lvlDefault?.alpha ?? 1;

      runs.push({
        text: rawText,
        bold,
        italic,
        underline,
        fontSizePt,
        fontFamily: tf ? mapFontFamily(tf) : lvlDefault?.fontFamily || mapFontFamily(undefined),
        color: finalColor,
        alpha: finalAlpha,
      });
    }

    if (runs.length > 0) {
      paragraphs.push({
        align,
        level,
        bullet,
        spaceBeforePt,
        spaceAfterPt,
        lineSpacingMult,
        marginLeftEmu: (pPr ? getIntAttr(pPr.openTag, 'marL') : undefined) ?? level * 228_600,
        indentEmu: (pPr ? getIntAttr(pPr.openTag, 'indent') : undefined) ?? 0,
        runs,
      });
    }
  }

  if (paragraphs.length === 0) return undefined;

  return {
    verticalAnchor,
    marginLeftEmu,
    marginRightEmu,
    marginTopEmu,
    marginBottomEmu,
    paragraphs,
  };
}

interface PlaceholderTemplate {
  type?: string;
  idx?: string;
  transform?: PptxTransform;
  levelMap: Map<number, TextStyleLevelDefaults>;
  verticalAnchor?: 'top' | 'middle' | 'bottom';
  fill?: PptxFill;
  stroke?: PptxStroke;
}

function collectPlaceholderTemplates(
  xml: string | undefined,
  palette: PptxThemePalette,
  rels: Map<string, { type: string; target: string }>,
  availableMediaKeys: Set<string>
): PlaceholderTemplate[] {
  if (!xml) return [];
  const spTree = findFirstElementRecursive(xml, 'p:spTree');
  if (!spTree) return [];

  const list: PlaceholderTemplate[] = [];
  for (const sp of findDirectChildElements(spTree.innerXml, ['p:sp'])) {
    const ph = findFirstElementRecursive(sp.innerXml, 'p:ph');
    if (!ph) continue;
    const type = getAttr(ph.openTag, 'type');
    const idx = getAttr(ph.openTag, 'idx');
    const spPr = findFirstDirectChild(sp.innerXml, 'p:spPr');
    const txBody = findFirstDirectChild(sp.innerXml, 'p:txBody');
    const lstStyle = txBody ? findFirstDirectChild(txBody.innerXml, 'a:lstStyle') : undefined;
    const bodyPr = txBody ? findFirstDirectChild(txBody.innerXml, 'a:bodyPr') : undefined;
    const anchorRaw = bodyPr ? getAttr(bodyPr.openTag, 'anchor') : undefined;

    list.push({
      type,
      idx,
      transform: spPr ? parseTransformFromSpPr(spPr.innerXml) : undefined,
      levelMap: extractLevelDefaultsMap(lstStyle?.innerXml, palette),
      verticalAnchor:
        anchorRaw === 'ctr' ? 'middle' : anchorRaw === 'b' ? 'bottom' : anchorRaw === 't' ? 'top' : undefined,
      fill: spPr ? parseFillFromXml(spPr.innerXml, palette, rels, availableMediaKeys) : undefined,
      stroke: spPr ? parseStrokeFromXml(spPr.innerXml, palette) : undefined,
    });
  }
  return list;
}

function findMatchingPlaceholderTemplate(
  templates: PlaceholderTemplate[],
  type?: string,
  idx?: string
): PlaceholderTemplate | undefined {
  if (idx !== undefined) {
    const byIdx = templates.find((t) => t.idx === idx);
    if (byIdx) return byIdx;
  }
  if (type) {
    const norm = type === 'ctrTitle' ? 'title' : type;
    const byType = templates.find(
      (t) => t.type === type || (t.type === 'title' && norm === 'title')
    );
    if (byType) return byType;
  }
  return undefined;
}

function isDarkHex(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.45;
}

function inferDefaultTextColorFromBackground(bg: PptxFill): string {
  if (bg.type === 'solid') {
    return isDarkHex(bg.color) ? '#FFFFFF' : '#111827';
  }
  if (bg.type === 'gradient' && bg.stops.length > 0) {
    return isDarkHex(bg.stops[0].color) ? '#FFFFFF' : '#111827';
  }
  return '#111827';
}

function resolveBackgroundForXml(
  xml: string | undefined,
  palette: PptxThemePalette,
  rels: Map<string, { type: string; target: string }>,
  availableMediaKeys: Set<string>
): PptxFill | undefined {
  if (!xml) return undefined;
  const cSld = findFirstElementRecursive(xml, 'p:cSld');
  const bg = cSld ? findFirstDirectChild(cSld.innerXml, 'p:bg') : findFirstElementRecursive(xml, 'p:bg');
  if (!bg) return undefined;

  const bgPr = findFirstDirectChild(bg.innerXml, 'p:bgPr');
  if (bgPr) {
    const parsed = parseFillFromXml(bgPr.innerXml, palette, rels, availableMediaKeys);
    if (parsed && parsed.type !== 'none') return parsed;
  }

  const bgRef = findFirstDirectChild(bg.innerXml, 'p:bgRef');
  if (bgRef) {
    const col = resolveColorFromContainer(bgRef.innerXml, palette);
    if (col) {
      return { type: 'solid', color: col.color, alpha: col.alpha };
    }
  }

  return undefined;
}

function unwrapSpTreeNodes(spTreeInnerXml: string): XmlElementSlice[] {
  const direct = findDirectChildElements(spTreeInnerXml);
  const out: XmlElementSlice[] = [];
  for (const node of direct) {
    if (node.tagName === 'mc:AlternateContent') {
      const choice = findFirstDirectChild(node.innerXml, 'mc:Choice');
      const fallback = findFirstDirectChild(node.innerXml, 'mc:Fallback');
      const picked = choice || fallback;
      if (picked) {
        out.push(...unwrapSpTreeNodes(picked.innerXml));
      }
      continue;
    }
    if (
      node.tagName === 'p:sp' ||
      node.tagName === 'p:pic' ||
      node.tagName === 'p:cxnSp' ||
      node.tagName === 'p:grpSp' ||
      node.tagName === 'p:graphicFrame'
    ) {
      out.push(node);
    }
  }
  return out;
}

function mapGroupChildTransform(
  child: PptxTransform,
  grpOffX: number,
  grpOffY: number,
  grpExtW: number,
  grpExtH: number,
  chOffX: number,
  chOffY: number,
  chExtW: number,
  chExtH: number,
  grpRotDeg: number
): PptxTransform {
  const scaleX = chExtW > 0 ? grpExtW / chExtW : 1;
  const scaleY = chExtH > 0 ? grpExtH / chExtH : 1;
  return {
    x: grpOffX + (child.x - chOffX) * scaleX,
    y: grpOffY + (child.y - chOffY) * scaleY,
    w: child.w * scaleX,
    h: child.h * scaleY,
    rotDeg: child.rotDeg + grpRotDeg,
    flipH: child.flipH,
    flipV: child.flipV,
  };
}

function parseSpTreeElements(params: {
  spTreeXml: string;
  palette: PptxThemePalette;
  rels: Map<string, { type: string; target: string }>;
  availableMediaKeys: Set<string>;
  skipPlaceholders: boolean;
  layoutPlaceholders: PlaceholderTemplate[];
  masterPlaceholders: PlaceholderTemplate[];
  masterTitleLevels: Map<number, TextStyleLevelDefaults>;
  masterBodyLevels: Map<number, TextStyleLevelDefaults>;
  masterOtherLevels: Map<number, TextStyleLevelDefaults>;
  defaultTextColor: string;
  groupTransform?: {
    offX: number;
    offY: number;
    extW: number;
    extH: number;
    chOffX: number;
    chOffY: number;
    chExtW: number;
    chExtH: number;
    rotDeg: number;
  };
}): PptxRenderElement[] {
  const elements: PptxRenderElement[] = [];
  const nodes = unwrapSpTreeNodes(params.spTreeXml);

  const applyGrp = (t: PptxTransform): PptxTransform => {
    const g = params.groupTransform;
    if (!g) return t;
    return mapGroupChildTransform(
      t,
      g.offX,
      g.offY,
      g.extW,
      g.extH,
      g.chOffX,
      g.chOffY,
      g.chExtW,
      g.chExtH,
      g.rotDeg
    );
  };

  for (const node of nodes) {
    if (node.tagName === 'p:grpSp') {
      const grpSpPr = findFirstDirectChild(node.innerXml, 'p:grpSpPr');
      const xfrm = grpSpPr ? findFirstDirectChild(grpSpPr.innerXml, 'a:xfrm') : undefined;
      let nextGrp = params.groupTransform;
      if (xfrm) {
        const off = findFirstDirectChild(xfrm.innerXml, 'a:off');
        const ext = findFirstDirectChild(xfrm.innerXml, 'a:ext');
        const chOff = findFirstDirectChild(xfrm.innerXml, 'a:chOff');
        const chExt = findFirstDirectChild(xfrm.innerXml, 'a:chExt');
        if (off && ext && chOff && chExt) {
          const rawGrp = {
            x: getIntAttr(off.openTag, 'x') ?? 0,
            y: getIntAttr(off.openTag, 'y') ?? 0,
            w: getIntAttr(ext.openTag, 'cx') ?? 0,
            h: getIntAttr(ext.openTag, 'cy') ?? 0,
            rotDeg: (getIntAttr(xfrm.openTag, 'rot') ?? 0) / 60_000,
            flipH: getAttr(xfrm.openTag, 'flipH') === '1',
            flipV: getAttr(xfrm.openTag, 'flipV') === '1',
          };
          const mappedOuter = applyGrp(rawGrp);
          nextGrp = {
            offX: mappedOuter.x,
            offY: mappedOuter.y,
            extW: mappedOuter.w,
            extH: mappedOuter.h,
            chOffX: getIntAttr(chOff.openTag, 'x') ?? 0,
            chOffY: getIntAttr(chOff.openTag, 'y') ?? 0,
            chExtW: getIntAttr(chExt.openTag, 'cx') ?? mappedOuter.w,
            chExtH: getIntAttr(chExt.openTag, 'cy') ?? mappedOuter.h,
            rotDeg: mappedOuter.rotDeg,
          };
        }
      }
      elements.push(
        ...parseSpTreeElements({
          ...params,
          spTreeXml: node.innerXml,
          groupTransform: nextGrp,
        })
      );
      continue;
    }

    if (node.tagName === 'p:pic') {
      const nvPicPr = findFirstDirectChild(node.innerXml, 'p:nvPicPr');
      const ph = nvPicPr ? findFirstElementRecursive(nvPicPr.innerXml, 'p:ph') : undefined;
      if (params.skipPlaceholders && ph) continue;

      const spPr = findFirstDirectChild(node.innerXml, 'p:spPr');
      const blipFill = findFirstDirectChild(node.innerXml, 'p:blipFill');
      if (!spPr || !blipFill) continue;

      const rawXfrm = parseTransformFromSpPr(spPr.innerXml);
      if (!rawXfrm || rawXfrm.w <= 0 || rawXfrm.h <= 0) continue;

      const blip = findFirstElementRecursive(blipFill.innerXml, 'a:blip');
      const embedId = blip ? getAttr(blip.openTag, 'r:embed') : undefined;
      if (!embedId || !params.rels.has(embedId)) continue;
      const targetKey = params.rels.get(embedId)!.target.toLowerCase();
      if (!params.availableMediaKeys.has(targetKey)) continue;

      const srcRect = findFirstDirectChild(blipFill.innerXml, 'a:srcRect');
      const crop = srcRect
        ? {
            l: Math.max(0, (getIntAttr(srcRect.openTag, 'l') ?? 0) / 100_000),
            t: Math.max(0, (getIntAttr(srcRect.openTag, 't') ?? 0) / 100_000),
            r: Math.max(0, (getIntAttr(srcRect.openTag, 'r') ?? 0) / 100_000),
            b: Math.max(0, (getIntAttr(srcRect.openTag, 'b') ?? 0) / 100_000),
          }
        : undefined;

      const alphaMod = blip ? /<a:alphaModFix\b[^>]*amt="(\d+)"/i.exec(blip.innerXml) : null;
      const alpha = alphaMod
        ? Math.max(0, Math.min(1, parseInt(alphaMod[1], 10) / 100_000))
        : 1;

      elements.push({
        kind: 'image',
        transform: applyGrp(rawXfrm),
        mediaKey: targetKey,
        ...(crop ? { crop } : {}),
        stroke: parseStrokeFromXml(spPr.innerXml, params.palette),
        alpha,
      });
      continue;
    }

    if (node.tagName === 'p:sp' || node.tagName === 'p:cxnSp') {
      const nvPrWrap =
        findFirstDirectChild(node.innerXml, 'p:nvSpPr') ||
        findFirstDirectChild(node.innerXml, 'p:nvCxnSpPr');
      const ph = nvPrWrap ? findFirstElementRecursive(nvPrWrap.innerXml, 'p:ph') : undefined;
      if (params.skipPlaceholders && ph) continue;

      const phType = ph ? getAttr(ph.openTag, 'type') : undefined;
      const phIdx = ph ? getAttr(ph.openTag, 'idx') : undefined;
      if (phType === 'sldNum' || phType === 'dt' || phType === 'ftr') {
        continue;
      }

      const layoutMatch = ph
        ? findMatchingPlaceholderTemplate(params.layoutPlaceholders, phType, phIdx)
        : undefined;
      const masterMatch = ph
        ? findMatchingPlaceholderTemplate(params.masterPlaceholders, phType, phIdx)
        : undefined;

      const spPr = findFirstDirectChild(node.innerXml, 'p:spPr');
      const rawXfrm =
        (spPr ? parseTransformFromSpPr(spPr.innerXml) : undefined) ||
        layoutMatch?.transform ||
        masterMatch?.transform;
      if (!rawXfrm || (rawXfrm.w <= 0 && rawXfrm.h <= 0)) continue;

      const prstGeom = spPr ? findFirstDirectChild(spPr.innerXml, 'a:prstGeom') : undefined;
      const geometry = (prstGeom ? getAttr(prstGeom.openTag, 'prst') : undefined) || (node.tagName === 'p:cxnSp' ? 'line' : 'rect');

      let cornerRadiusRatio: number | undefined;
      if (geometry === 'roundRect' && prstGeom) {
        const adjGd = /<a:gd\b[^>]*fmla="val\s+(\d+)"/i.exec(prstGeom.innerXml);
        if (adjGd) {
          cornerRadiusRatio = Math.max(0, Math.min(0.5, parseInt(adjGd[1], 10) / 100_000));
        }
      }

      let fill: PptxFill =
        (spPr
          ? parseFillFromXml(spPr.innerXml, params.palette, params.rels, params.availableMediaKeys)
          : undefined) ||
        layoutMatch?.fill ||
        masterMatch?.fill || { type: 'none' };

      if (fill.type === 'none' && !spPr?.innerXml.includes('a:noFill')) {
        const styleEl = findFirstDirectChild(node.innerXml, 'p:style');
        const fillRef = styleEl ? findFirstDirectChild(styleEl.innerXml, 'a:fillRef') : undefined;
        if (fillRef && (getIntAttr(fillRef.openTag, 'idx') ?? 0) > 0) {
          const refCol = resolveColorFromContainer(fillRef.innerXml, params.palette);
          if (refCol) fill = { type: 'solid', color: refCol.color, alpha: refCol.alpha };
        }
      }

      let stroke =
        (spPr ? parseStrokeFromXml(spPr.innerXml, params.palette) : undefined) ||
        layoutMatch?.stroke ||
        masterMatch?.stroke;
      if (!stroke && node.tagName === 'p:cxnSp') {
        stroke = { color: params.defaultTextColor, alpha: 1, widthEmu: 19_050 };
      }

      const txBody = findFirstDirectChild(node.innerXml, 'p:txBody');
      const isTitle = phType === 'title' || phType === 'ctrTitle';
      const defaultLevels = isTitle
        ? params.masterTitleLevels
        : ph
        ? params.masterBodyLevels
        : params.masterOtherLevels;
      const mergedLevelMap = new Map<number, TextStyleLevelDefaults>(defaultLevels);
      if (masterMatch) {
        masterMatch.levelMap.forEach((v, k) => mergedLevelMap.set(k, { ...mergedLevelMap.get(k), ...v }));
      }
      if (layoutMatch) {
        layoutMatch.levelMap.forEach((v, k) => mergedLevelMap.set(k, { ...mergedLevelMap.get(k), ...v }));
      }

      const shapeBgDefaultTextColor =
        fill.type === 'solid' && fill.alpha > 0.35
          ? isDarkHex(fill.color)
            ? '#FFFFFF'
            : '#111827'
          : fill.type === 'gradient' && fill.stops.length > 0
          ? isDarkHex(fill.stops[0].color)
            ? '#FFFFFF'
            : '#111827'
          : params.defaultTextColor;

      const textBody = txBody
        ? parseTextBodyFromXml(txBody.innerXml, params.palette, {
            levelMap: mergedLevelMap,
            isTitle,
            defaultTextColor: shapeBgDefaultTextColor,
            verticalAnchor: layoutMatch?.verticalAnchor || masterMatch?.verticalAnchor,
          })
        : undefined;

      elements.push({
        kind: 'shape',
        geometry,
        transform: applyGrp(rawXfrm),
        fill,
        ...(stroke ? { stroke } : {}),
        ...(textBody ? { textBody } : {}),
        ...(cornerRadiusRatio !== undefined ? { cornerRadiusRatio } : {}),
      });
      continue;
    }

    if (node.tagName === 'p:graphicFrame') {
      const tbl = findFirstElementRecursive(node.innerXml, 'a:tbl');
      const xfrmEl = findFirstDirectChild(node.innerXml, 'p:xfrm');
      if (!tbl || !xfrmEl) continue;

      const xfrmAttrs = xfrmEl.openTag.replace(/^<p:xfrm/, '').replace(/\/?>$/, '');
      const rawXfrm = parseTransformFromSpPr(`<a:xfrm${xfrmAttrs}>${xfrmEl.innerXml}</a:xfrm>`);
      if (!rawXfrm || rawXfrm.w <= 0 || rawXfrm.h <= 0) continue;

      const tblGrid = findFirstDirectChild(tbl.innerXml, 'a:tblGrid');
      const colWidths = tblGrid
        ? findDirectChildElements(tblGrid.innerXml, ['a:gridCol']).map(
            (c) => getIntAttr(c.openTag, 'w') ?? Math.round(rawXfrm.w / 2)
          )
        : [];
      const rows = findDirectChildElements(tbl.innerXml, ['a:tr']).map((tr) => {
        const height = getIntAttr(tr.openTag, 'h') ?? 370_840;
        const cells = findDirectChildElements(tr.innerXml, ['a:tc']).map((tc) => {
          const tcPr = findFirstDirectChild(tc.innerXml, 'a:tcPr');
          const cellFill: PptxFill =
            (tcPr
              ? parseFillFromXml(tcPr.innerXml, params.palette, params.rels, params.availableMediaKeys)
              : undefined) || { type: 'none' };
          const cellStroke = tcPr
            ? parseStrokeFromXml(tcPr.innerXml, params.palette)
            : { color: '#94A3B8', alpha: 0.45, widthEmu: 12_700 };
          const txBody = findFirstDirectChild(tc.innerXml, 'a:txBody');
          const cellDefaultColor =
            cellFill.type === 'solid'
              ? isDarkHex(cellFill.color)
                ? '#FFFFFF'
                : '#111827'
              : params.defaultTextColor;
          return {
            fill: cellFill,
            stroke: cellStroke,
            textBody: txBody
              ? parseTextBodyFromXml(txBody.innerXml, params.palette, {
                  defaultTextColor: cellDefaultColor,
                  verticalAnchor: 'middle',
                })
              : undefined,
            colSpan: getIntAttr(tc.openTag, 'gridSpan') ?? 1,
            rowSpan: getIntAttr(tc.openTag, 'rowSpan') ?? 1,
          };
        });
        return { height, cells };
      });

      elements.push({
        kind: 'table',
        transform: applyGrp(rawXfrm),
        colWidths,
        rows,
      });
    }
  }

  return elements;
}

export function buildPptxSlideRenderPlans(params: {
  xmlEntries: Map<string, string>;
  availableMediaKeys: Set<string>;
}): PptxSlideRenderPlan[] {
  const { xmlEntries, availableMediaKeys } = params;

  const xmlLookup = new Map<string, string>();
  xmlEntries.forEach((val, key) => {
    xmlLookup.set(normalizeZipEntryPath(key).toLowerCase(), val);
  });
  const getXml = (p: string): string | undefined =>
    xmlLookup.get(normalizeZipEntryPath(p).toLowerCase());

  const relsFor = (xmlPath: string): Map<string, { type: string; target: string }> => {
    const clean = normalizeZipEntryPath(xmlPath);
    const slash = clean.lastIndexOf('/');
    const dir = slash >= 0 ? clean.slice(0, slash) : '';
    const file = slash >= 0 ? clean.slice(slash + 1) : clean;
    const relsPath = dir ? `${dir}/_rels/${file}.rels` : `_rels/${file}.rels`;
    return parseRelationshipsXml(getXml(relsPath), clean);
  };

  const availableSlideKeys = Array.from(xmlEntries.keys()).filter((k) =>
    /^ppt\/slides\/slide\d+\.xml$/i.test(normalizeZipEntryPath(k))
  );

  const presentationPath = 'ppt/presentation.xml';
  const presXml = getXml(presentationPath);
  const presRels = relsFor(presentationPath);
  const { orderedSlidePaths, slideWidthEmu, slideHeightEmu } = parsePresentationOrderAndSize(
    presXml,
    presRels,
    availableSlideKeys
  );

  const fallbackThemeXml = getXml('ppt/theme/theme1.xml');

  return orderedSlidePaths.map((slidePath, idx) => {
    const orderNum = idx + 1;
    const slideXml = getXml(slidePath) || '';
    const slideRels = relsFor(slidePath);

    let layoutPath: string | undefined;
    let notesPath: string | undefined;
    slideRels.forEach((rel) => {
      if (/slideLayout/i.test(rel.type) || /slideLayouts\//i.test(rel.target)) {
        layoutPath = rel.target;
      } else if (/notesSlide/i.test(rel.type) || /notesSlides\//i.test(rel.target)) {
        notesPath = rel.target;
      }
    });

    const layoutXml = layoutPath ? getXml(layoutPath) : undefined;
    const layoutRels = layoutPath ? relsFor(layoutPath) : new Map();

    let masterPath: string | undefined;
    layoutRels.forEach((rel) => {
      if (/slideMaster/i.test(rel.type) || /slideMasters\//i.test(rel.target)) {
        masterPath = rel.target;
      }
    });
    const masterXml = masterPath ? getXml(masterPath) : undefined;
    const masterRels = masterPath ? relsFor(masterPath) : new Map();

    let themeXml = fallbackThemeXml;
    masterRels.forEach((rel) => {
      if (/\/theme\//i.test(rel.target) || /theme$/i.test(rel.type)) {
        themeXml = getXml(rel.target) || fallbackThemeXml;
      }
    });

    const palette = parseThemePalette(themeXml, masterXml);

    const txStyles = masterXml ? findFirstElementRecursive(masterXml, 'p:txStyles') : undefined;
    const masterTitleLevels = extractLevelDefaultsMap(
      txStyles ? findFirstDirectChild(txStyles.innerXml, 'p:titleStyle')?.innerXml : undefined,
      palette
    );
    const masterBodyLevels = extractLevelDefaultsMap(
      txStyles ? findFirstDirectChild(txStyles.innerXml, 'p:bodyStyle')?.innerXml : undefined,
      palette
    );
    const masterOtherLevels = extractLevelDefaultsMap(
      txStyles ? findFirstDirectChild(txStyles.innerXml, 'p:otherStyle')?.innerXml : undefined,
      palette
    );

    const background: PptxFill =
      resolveBackgroundForXml(slideXml, palette, slideRels, availableMediaKeys) ||
      resolveBackgroundForXml(layoutXml, palette, layoutRels, availableMediaKeys) ||
      resolveBackgroundForXml(masterXml, palette, masterRels, availableMediaKeys) || {
        type: 'solid',
        color: palette.colors[palette.colorMap.bg1 || 'lt1'] || '#FFFFFF',
        alpha: 1,
      };

    const defaultTextColor = inferDefaultTextColorFromBackground(background);

    const slideShowMaster = getAttr(
      (/<p:sld\b([^>]*)>/i.exec(slideXml)?.[0] || '<p:sld>'),
      'showMasterSp'
    );
    const layoutShowMaster = layoutXml
      ? getAttr((/<p:sldLayout\b([^>]*)>/i.exec(layoutXml)?.[0] || '<p:sldLayout>'), 'showMasterSp')
      : undefined;

    const masterPlaceholders = collectPlaceholderTemplates(
      masterXml,
      palette,
      masterRels,
      availableMediaKeys
    );
    const layoutPlaceholders = collectPlaceholderTemplates(
      layoutXml,
      palette,
      layoutRels,
      availableMediaKeys
    );

    const elements: PptxRenderElement[] = [];

    if (masterXml && slideShowMaster !== '0' && layoutShowMaster !== '0') {
      const mTree = findFirstElementRecursive(masterXml, 'p:spTree');
      if (mTree) {
        elements.push(
          ...parseSpTreeElements({
            spTreeXml: mTree.innerXml,
            palette,
            rels: masterRels,
            availableMediaKeys,
            skipPlaceholders: true,
            layoutPlaceholders: [],
            masterPlaceholders,
            masterTitleLevels,
            masterBodyLevels,
            masterOtherLevels,
            defaultTextColor,
          })
        );
      }
    }

    if (layoutXml && slideShowMaster !== '0') {
      const lTree = findFirstElementRecursive(layoutXml, 'p:spTree');
      if (lTree) {
        elements.push(
          ...parseSpTreeElements({
            spTreeXml: lTree.innerXml,
            palette,
            rels: layoutRels,
            availableMediaKeys,
            skipPlaceholders: true,
            layoutPlaceholders,
            masterPlaceholders,
            masterTitleLevels,
            masterBodyLevels,
            masterOtherLevels,
            defaultTextColor,
          })
        );
      }
    }

    const sTree = findFirstElementRecursive(slideXml, 'p:spTree');
    if (sTree) {
      elements.push(
        ...parseSpTreeElements({
          spTreeXml: sTree.innerXml,
          palette,
          rels: slideRels,
          availableMediaKeys,
          skipPlaceholders: false,
          layoutPlaceholders,
          masterPlaceholders,
          masterTitleLevels,
          masterBodyLevels,
          masterOtherLevels,
          defaultTextColor,
        })
      );
    }

    // Extract clean title + bodyLines for AI alignment / pulpit display
    let title = '';
    const bodyLines: string[] = [];
    const spRegex = /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/gi;
    let spMatch: RegExpExecArray | null;
    while ((spMatch = spRegex.exec(slideXml)) !== null) {
      const spXml = spMatch[1];
      if (/<p:ph[^>]*type="(?:sldNum|dt|ftr)"/i.test(spXml)) continue;
      const isTitlePh = /<p:ph[^>]*type="(?:title|ctrTitle)"/i.test(spXml);
      const paras: string[] = [];
      const pRe = /<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/gi;
      let pm: RegExpExecArray | null;
      while ((pm = pRe.exec(spXml)) !== null) {
        const parts: string[] = [];
        const tRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(pm[1])) !== null) {
          parts.push(decodeXmlEntities(tm[1]));
        }
        const line = parts.join('').replace(/\s+/g, ' ').trim();
        if (line) paras.push(line);
      }
      if (paras.length === 0) continue;
      if (isTitlePh && !title) {
        title = paras.join(' ').trim();
      } else {
        bodyLines.push(...paras);
      }
    }
    if (!title && bodyLines.length > 0) {
      title = bodyLines.shift() || '';
    }

    let notesText = '';
    if (notesPath) {
      const notesXml = getXml(notesPath);
      if (notesXml) {
        const noteParas: string[] = [];
        const pRe = /<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/gi;
        let pm: RegExpExecArray | null;
        while ((pm = pRe.exec(notesXml)) !== null) {
          const parts: string[] = [];
          const tRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi;
          let tm: RegExpExecArray | null;
          while ((tm = tRe.exec(pm[1])) !== null) {
            parts.push(decodeXmlEntities(tm[1]));
          }
          const line = parts.join('').replace(/\s+/g, ' ').trim();
          if (line && !/^\d{1,3}$/.test(line)) noteParas.push(line);
        }
        notesText = noteParas.join('\n').trim();
      }
    }

    // Check if the slide is strictly a single full-bleed background image (zero text/shapes)
    let singleFullBleedMediaKey: string | undefined;
    const textElementsCount = elements.filter((e) => e.kind === 'shape' && e.textBody).length + elements.filter((e) => e.kind === 'table').length;
    if (textElementsCount === 0 && elements.length <= 1) {
      if (elements.length === 0 && background.type === 'image') {
        singleFullBleedMediaKey = background.mediaKey;
      } else if (elements.length === 1 && elements[0].kind === 'image') {
        const img = elements[0];
        if (
          img.transform.w >= slideWidthEmu * 0.9 &&
          img.transform.h >= slideHeightEmu * 0.9 &&
          !img.crop
        ) {
          singleFullBleedMediaKey = img.mediaKey;
        }
      }
    }

    return {
      slideNumber: orderNum,
      slidePath,
      slideWidthEmu,
      slideHeightEmu,
      background,
      elements,
      title,
      bodyLines,
      notesText,
      ...(singleFullBleedMediaKey ? { singleFullBleedMediaKey } : {}),
    };
  });
}

// ============================================================================
// BROWSER HTML5 CANVAS RASTERIZER
// ============================================================================

function mimeFromMediaPath(entryName: string): string {
  const lower = entryName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/jpeg';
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

async function decodeMediaImagesMap(
  mediaEntries: Map<string, Uint8Array>,
  neededKeys: Set<string>
): Promise<Map<string, HTMLImageElement>> {
  const loaded = new Map<string, HTMLImageElement>();
  if (typeof Image === 'undefined') return loaded;

  await Promise.all(
    Array.from(neededKeys).map(async (key) => {
      const bytes = mediaEntries.get(key);
      if (!bytes || bytes.length === 0) return;
      const mime = mimeFromMediaPath(key);
      const dataUrl = `data:${mime};base64,${uint8ArrayToBase64(bytes)}`;
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          loaded.set(key, img);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = dataUrl;
      });
    })
  );

  return loaded;
}

function traceShapePath(
  ctx: CanvasRenderingContext2D,
  geometry: string,
  w: number,
  h: number,
  cornerRadiusRatio = 0.08
): void {
  ctx.beginPath();
  if (geometry === 'ellipse') {
    ctx.ellipse(w / 2, h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
    return;
  }
  if (geometry === 'roundRect' || geometry === 'round1Rect' || geometry === 'round2SameRect') {
    const r = Math.min(Math.abs(w), Math.abs(h)) * cornerRadiusRatio;
    ctx.roundRect(0, 0, w, h, r);
    return;
  }
  if (geometry === 'triangle') {
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    return;
  }
  if (geometry === 'rtTriangle') {
    ctx.moveTo(0, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    return;
  }
  if (geometry === 'rightArrow') {
    const headW = Math.min(w * 0.45, h * 0.6);
    const barTop = h * 0.25;
    const barBottom = h * 0.75;
    ctx.moveTo(0, barTop);
    ctx.lineTo(w - headW, barTop);
    ctx.lineTo(w - headW, 0);
    ctx.lineTo(w, h / 2);
    ctx.lineTo(w - headW, h);
    ctx.lineTo(w - headW, barBottom);
    ctx.lineTo(0, barBottom);
    ctx.closePath();
    return;
  }
  if (geometry === 'line' || geometry === 'straightConnector1') {
    ctx.moveTo(0, 0);
    ctx.lineTo(w, h);
    return;
  }
  ctx.rect(0, 0, w, h);
}

function applyCanvasFill(
  ctx: CanvasRenderingContext2D,
  fill: PptxFill,
  w: number,
  h: number,
  images: Map<string, HTMLImageElement>
): boolean {
  if (fill.type === 'none') return false;
  if (fill.type === 'solid') {
    ctx.globalAlpha *= fill.alpha;
    ctx.fillStyle = fill.color;
    return true;
  }
  if (fill.type === 'gradient' && fill.stops.length > 0) {
    const rad = (fill.angleDeg * Math.PI) / 180;
    const cx = w / 2;
    const cy = h / 2;
    const len = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
    const dx = (Math.cos(rad) * len) / 2;
    const dy = (Math.sin(rad) * len) / 2;
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    for (const stop of fill.stops) {
      const [r, g, b] = hexToRgb(stop.color);
      grad.addColorStop(stop.pos, `rgba(${r},${g},${b},${stop.alpha})`);
    }
    ctx.fillStyle = grad;
    return true;
  }
  if (fill.type === 'image') {
    const img = images.get(fill.mediaKey);
    if (!img) return false;
    ctx.save();
    ctx.globalAlpha *= fill.alpha;
    ctx.drawImage(img, 0, 0, w, h);
    ctx.restore();
    return false;
  }
  return false;
}

interface LayoutLineSegment {
  text: string;
  run: PptxTextRun;
  widthPx: number;
}

interface LayoutLine {
  segments: LayoutLineSegment[];
  totalWidthPx: number;
  maxFontPx: number;
  lineHeightPx: number;
  align: PptxTextParagraph['align'];
  bulletPrefix?: string;
  indentPx: number;
  spaceBeforePx: number;
}

function drawTextBodyOnCanvas(
  ctx: CanvasRenderingContext2D,
  textBody: PptxTextBody,
  boxW: number,
  boxH: number,
  pxPerPt: number,
  pxPerEmu: number
): void {
  const padL = textBody.marginLeftEmu * pxPerEmu;
  const padR = textBody.marginRightEmu * pxPerEmu;
  const padT = textBody.marginTopEmu * pxPerEmu;
  const padB = textBody.marginBottomEmu * pxPerEmu;
  const innerW = Math.max(12, boxW - padL - padR);
  const innerH = Math.max(12, boxH - padT - padB);

  const buildLayoutLines = (scaleFactor: number): { lines: LayoutLine[]; totalH: number } => {
    const lines: LayoutLine[] = [];

    for (let pIdx = 0; pIdx < textBody.paragraphs.length; pIdx++) {
      const p = textBody.paragraphs[pIdx];
      const baseIndentPx = Math.max(0, p.marginLeftEmu * pxPerEmu);
      const availW = Math.max(16, innerW - baseIndentPx);

      const tokens: Array<{ text: string; run: PptxTextRun; isNewline?: boolean }> = [];
      if (p.bullet) {
        const firstRun = p.runs[0];
        if (firstRun) {
          tokens.push({ text: `${p.bullet} `, run: firstRun });
        }
      }
      for (const run of p.runs) {
        if (run.text === '\n') {
          tokens.push({ text: '', run, isNewline: true });
          continue;
        }
        const words = run.text.split(/(\s+)/);
        for (const w of words) {
          if (w.length > 0) tokens.push({ text: w, run });
        }
      }

      let curSegments: LayoutLineSegment[] = [];
      let curWidth = 0;
      let isFirstLineOfPara = true;

      const pushLine = () => {
        const maxFontPx = curSegments.reduce(
          (m, s) => Math.max(m, s.run.fontSizePt * pxPerPt * scaleFactor),
          10 * pxPerPt * scaleFactor
        );
        const lineHeightPx = maxFontPx * p.lineSpacingMult;
        lines.push({
          segments: curSegments,
          totalWidthPx: curWidth,
          maxFontPx,
          lineHeightPx,
          align: p.align,
          indentPx: baseIndentPx,
          spaceBeforePx: isFirstLineOfPara && pIdx > 0 ? p.spaceBeforePt * pxPerPt * scaleFactor : 0,
        });
        isFirstLineOfPara = false;
        curSegments = [];
        curWidth = 0;
      };

      for (const tok of tokens) {
        if (tok.isNewline) {
          pushLine();
          continue;
        }
        const fontPx = Math.max(6, tok.run.fontSizePt * pxPerPt * scaleFactor);
        ctx.font = `${tok.run.italic ? 'italic ' : ''}${tok.run.bold ? 'bold ' : ''}${fontPx}px ${tok.run.fontFamily}`;
        const tokW = ctx.measureText(tok.text).width;

        if (curSegments.length > 0 && !/^\s+$/.test(tok.text) && curWidth + tokW > availW) {
          pushLine();
        }
        if (curSegments.length === 0 && /^\s+$/.test(tok.text)) {
          continue;
        }
        curSegments.push({ text: tok.text, run: tok.run, widthPx: tokW });
        curWidth += tokW;
      }

      if (curSegments.length > 0) {
        pushLine();
      }
      if (lines.length > 0 && pIdx < textBody.paragraphs.length - 1) {
        lines[lines.length - 1].lineHeightPx += p.spaceAfterPt * pxPerPt * scaleFactor;
      }
    }

    const totalH = lines.reduce((acc, ln) => acc + ln.spaceBeforePx + ln.lineHeightPx, 0);
    return { lines, totalH };
  };

  let scaleFactor = 1;
  let layout = buildLayoutLines(scaleFactor);
  while (layout.totalH > innerH * 1.05 && scaleFactor > 0.45) {
    scaleFactor = Math.max(0.45, scaleFactor - 0.1);
    layout = buildLayoutLines(scaleFactor);
  }

  let cursorY = padT;
  if (textBody.verticalAnchor === 'middle') {
    cursorY = padT + Math.max(0, (innerH - layout.totalH) / 2);
  } else if (textBody.verticalAnchor === 'bottom') {
    cursorY = padT + Math.max(0, innerH - layout.totalH);
  }

  ctx.textBaseline = 'alphabetic';
  for (const ln of layout.lines) {
    cursorY += ln.spaceBeforePx;
    const availW = Math.max(12, innerW - ln.indentPx);
    let startX = padL + ln.indentPx;
    if (ln.align === 'center') {
      startX = padL + ln.indentPx + Math.max(0, (availW - ln.totalWidthPx) / 2);
    } else if (ln.align === 'right') {
      startX = padL + innerW - ln.totalWidthPx;
    }

    const baselineY = cursorY + ln.maxFontPx * 0.92;
    let runX = startX;
    for (const seg of ln.segments) {
      const fontPx = Math.max(6, seg.run.fontSizePt * pxPerPt * scaleFactor);
      ctx.save();
      ctx.font = `${seg.run.italic ? 'italic ' : ''}${seg.run.bold ? 'bold ' : ''}${fontPx}px ${seg.run.fontFamily}`;
      ctx.fillStyle = seg.run.color;
      ctx.globalAlpha *= seg.run.alpha;
      ctx.fillText(seg.text, runX, baselineY);
      if (seg.run.underline) {
        ctx.strokeStyle = seg.run.color;
        ctx.lineWidth = Math.max(1, fontPx * 0.06);
        ctx.beginPath();
        ctx.moveTo(runX, baselineY + Math.max(1, fontPx * 0.1));
        ctx.lineTo(runX + seg.widthPx, baselineY + Math.max(1, fontPx * 0.1));
        ctx.stroke();
      }
      ctx.restore();
      runX += seg.widthPx;
    }
    cursorY += ln.lineHeightPx;
  }
}

export function compressCanvasToTargetChars(
  canvas: HTMLCanvasElement,
  maxChars: number
): string {
  const mimeCandidates: Array<{ mime: string; quality: number; scale: number }> = [
    { mime: 'image/webp', quality: 0.88, scale: 1 },
    { mime: 'image/webp', quality: 0.78, scale: 1 },
    { mime: 'image/jpeg', quality: 0.86, scale: 1 },
    { mime: 'image/jpeg', quality: 0.78, scale: 0.88 },
    { mime: 'image/jpeg', quality: 0.72, scale: 0.75 },
    { mime: 'image/jpeg', quality: 0.66, scale: 0.65 },
  ];

  let best = canvas.toDataURL('image/jpeg', 0.82);
  if (best.length <= maxChars) return best;

  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');

  for (const step of mimeCandidates) {
    let url = '';
    if (step.scale === 1 || !tempCtx) {
      url = canvas.toDataURL(step.mime, step.quality);
    } else {
      tempCanvas.width = Math.max(320, Math.round(canvas.width * step.scale));
      tempCanvas.height = Math.max(180, Math.round(canvas.height * step.scale));
      tempCtx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
      tempCtx.drawImage(canvas, 0, 0, tempCanvas.width, tempCanvas.height);
      url = tempCanvas.toDataURL(step.mime, step.quality);
    }
    best = url;
    if (url.length <= maxChars) return url;
  }
  return best;
}

const HIGH_QUALITY_PNG_MAX_CHARS = 4_700_000; // ~3.5 MB raw PNG

export function encodeCanvasHighQuality(canvas: HTMLCanvasElement): string {
  const pngUrl = canvas.toDataURL('image/png');
  if (pngUrl.length <= HIGH_QUALITY_PNG_MAX_CHARS) {
    return pngUrl;
  }
  const webpUrl = canvas.toDataURL('image/webp', 0.95);
  if (webpUrl.startsWith('data:image/webp') && webpUrl.length < pngUrl.length) {
    return webpUrl;
  }
  return canvas.toDataURL('image/jpeg', 0.94);
}

export async function renderPptxSlidesToExtractedSlides(params: {
  xmlEntries: Map<string, string>;
  mediaEntries: Map<string, Uint8Array>;
  includeImages: boolean;
  maxDataUrlChars?: number;
  targetWidthPx?: number;
  preserveHighQuality?: boolean;
}): Promise<{
  slideCount: number;
  combinedText: string;
  summaryForPrompt: string;
  originalSlides: ExtractedOriginalSlide[];
}> {
  const preserveHighQuality = Boolean(params.preserveHighQuality);
  const maxDataUrlChars = params.maxDataUrlChars ?? 190_000;
  const availableMediaKeys = new Set(Array.from(params.mediaEntries.keys()).map((k) => k.toLowerCase()));
  const plans = buildPptxSlideRenderPlans({
    xmlEntries: params.xmlEntries,
    availableMediaKeys,
  });

  const canRenderCanvas =
    params.includeImages &&
    typeof document !== 'undefined' &&
    typeof Image !== 'undefined';

  let decodedImages = new Map<string, HTMLImageElement>();
  if (canRenderCanvas) {
    const neededMediaKeys = new Set<string>();
    for (const plan of plans) {
      if (plan.background.type === 'image') neededMediaKeys.add(plan.background.mediaKey);
      for (const el of plan.elements) {
        if (el.kind === 'image') neededMediaKeys.add(el.mediaKey);
        if (el.kind === 'shape' && el.fill.type === 'image') neededMediaKeys.add(el.fill.mediaKey);
      }
    }
    decodedImages = await decodeMediaImagesMap(params.mediaEntries, neededMediaKeys);
  }

  const originalSlides: ExtractedOriginalSlide[] = [];
  const textBlocks: string[] = [];
  const summaryBlocks: string[] = [];

  for (const plan of plans) {
    let imageDataUrl: string | undefined;

    if (params.includeImages && plan.singleFullBleedMediaKey) {
      const rawBytes = params.mediaEntries.get(plan.singleFullBleedMediaKey);
      const mime = mimeFromMediaPath(plan.singleFullBleedMediaKey);
      if (rawBytes && (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp')) {
        const directUrl = `data:${mime};base64,${uint8ArrayToBase64(rawBytes)}`;
        if (preserveHighQuality || directUrl.length <= maxDataUrlChars) {
          imageDataUrl = directUrl;
        }
      }
    }

    if (!imageDataUrl && canRenderCanvas) {
      const targetW = params.targetWidthPx ?? (preserveHighQuality ? 1920 : 1440);
      const ratio = plan.slideHeightEmu / Math.max(1, plan.slideWidthEmu);
      const canvasW = targetW;
      const canvasH = Math.max(360, Math.round(targetW * ratio));
      const pxPerEmu = canvasW / Math.max(1, plan.slideWidthEmu);
      const pxPerPt = pxPerEmu * 12_700;

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvasW, canvasH);

        if (applyCanvasFill(ctx, plan.background, canvasW, canvasH, decodedImages)) {
          ctx.fillRect(0, 0, canvasW, canvasH);
          ctx.globalAlpha = 1;
        }

        for (const el of plan.elements) {
          const x = el.transform.x * pxPerEmu;
          const y = el.transform.y * pxPerEmu;
          const w = el.transform.w * pxPerEmu;
          const h = el.transform.h * pxPerEmu;

          ctx.save();
          ctx.translate(x + w / 2, y + h / 2);
          if (el.transform.rotDeg) {
            ctx.rotate((el.transform.rotDeg * Math.PI) / 180);
          }
          if (el.transform.flipH || el.transform.flipV) {
            ctx.scale(el.transform.flipH ? -1 : 1, el.transform.flipV ? -1 : 1);
          }
          ctx.translate(-w / 2, -h / 2);

          if (el.kind === 'image') {
            const img = decodedImages.get(el.mediaKey);
            if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
              ctx.globalAlpha *= el.alpha;
              const l = el.crop?.l ?? 0;
              const t = el.crop?.t ?? 0;
              const r = el.crop?.r ?? 0;
              const b = el.crop?.b ?? 0;
              const sx = img.naturalWidth * l;
              const sy = img.naturalHeight * t;
              const sw = Math.max(1, img.naturalWidth * (1 - l - r));
              const sh = Math.max(1, img.naturalHeight * (1 - t - b));
              ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
              ctx.globalAlpha = 1;
            }
            if (el.stroke) {
              ctx.strokeStyle = el.stroke.color;
              ctx.lineWidth = Math.max(1, el.stroke.widthEmu * pxPerEmu);
              ctx.strokeRect(0, 0, w, h);
            }
          } else if (el.kind === 'shape') {
            const isLine = el.geometry === 'line' || el.geometry === 'straightConnector1';
            traceShapePath(ctx, el.geometry, w, h, el.cornerRadiusRatio);
            if (!isLine && applyCanvasFill(ctx, el.fill, w, h, decodedImages)) {
              ctx.fill();
              ctx.globalAlpha = 1;
            }
            if (el.stroke) {
              ctx.save();
              ctx.globalAlpha *= el.stroke.alpha;
              ctx.strokeStyle = el.stroke.color;
              ctx.lineWidth = Math.max(1, el.stroke.widthEmu * pxPerEmu);
              if (el.stroke.dash && el.stroke.dash !== 'solid') {
                ctx.setLineDash([8, 5]);
              }
              ctx.stroke();
              ctx.restore();
            }
            if (el.textBody) {
              drawTextBodyOnCanvas(ctx, el.textBody, w, h, pxPerPt, pxPerEmu);
            }
          } else if (el.kind === 'table') {
            const totalColW = el.colWidths.reduce((a, b) => a + b, 0) || el.transform.w;
            const totalRowH = el.rows.reduce((a, r) => a + r.height, 0) || el.transform.h;
            const colScale = w / Math.max(1, totalColW);
            const rowScale = h / Math.max(1, totalRowH);
            let rowY = 0;
            for (const row of el.rows) {
              const rowH = row.height * rowScale;
              let cellX = 0;
              for (let cIdx = 0; cIdx < row.cells.length; cIdx++) {
                const cell = row.cells[cIdx];
                const cellW = (el.colWidths[cIdx] ?? totalColW / Math.max(1, row.cells.length)) * colScale;
                ctx.save();
                ctx.translate(cellX, rowY);
                if (applyCanvasFill(ctx, cell.fill, cellW, rowH, decodedImages)) {
                  ctx.fillRect(0, 0, cellW, rowH);
                  ctx.globalAlpha = 1;
                }
                if (cell.stroke) {
                  ctx.save();
                  ctx.globalAlpha *= cell.stroke.alpha;
                  ctx.strokeStyle = cell.stroke.color;
                  ctx.lineWidth = Math.max(1, cell.stroke.widthEmu * pxPerEmu);
                  ctx.strokeRect(0, 0, cellW, rowH);
                  ctx.restore();
                }
                if (cell.textBody) {
                  drawTextBodyOnCanvas(ctx, cell.textBody, cellW, rowH, pxPerPt, pxPerEmu);
                }
                ctx.restore();
                cellX += cellW;
              }
              rowY += rowH;
            }
          }

          ctx.restore();
        }

        imageDataUrl = preserveHighQuality
          ? encodeCanvasHighQuality(canvas)
          : compressCanvasToTargetChars(canvas, maxDataUrlChars);
      }
    } else if (params.includeImages && plan.singleFullBleedMediaKey) {
      const rawBytes = params.mediaEntries.get(plan.singleFullBleedMediaKey);
      if (rawBytes) {
        const mime = mimeFromMediaPath(plan.singleFullBleedMediaKey);
        imageDataUrl = `data:${mime};base64,${uint8ArrayToBase64(rawBytes)}`;
      }
    }

    const promptTitle = plan.title || `Slide ${plan.slideNumber}`;
    const isFullImageSlide = Boolean(imageDataUrl);
    const backgroundHex = plan.background.type === 'solid' ? plan.background.color : undefined;

    originalSlides.push({
      slideNumber: plan.slideNumber,
      title: promptTitle,
      bodyLines: isFullImageSlide ? [] : plan.bodyLines,
      notesText: plan.notesText,
      ...(imageDataUrl ? { imageDataUrl } : {}),
      isFullImageSlide,
      ...(backgroundHex ? { backgroundHex } : {}),
    });

    textBlocks.push(
      `[Slide ${plan.slideNumber}] ${[promptTitle, ...plan.bodyLines, plan.notesText].filter(Boolean).join('\n')}`
    );
    const block = [`[Slide ${plan.slideNumber} de ${plans.length}] Título: ${promptTitle}`];
    if (plan.bodyLines.length > 0) block.push(`  Pontos no slide: ${plan.bodyLines.join(' | ')}`);
    if (plan.notesText) block.push(`  Notas do apresentador no PowerPoint: ${plan.notesText}`);
    summaryBlocks.push(block.join('\n'));
  }

  return {
    slideCount: plans.length,
    combinedText: textBlocks.join('\n\n'),
    summaryForPrompt: summaryBlocks.join('\n\n'),
    originalSlides,
  };
}
