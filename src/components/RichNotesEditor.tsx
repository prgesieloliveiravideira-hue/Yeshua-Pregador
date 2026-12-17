import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FormattingStyle,
  getFormatsAtRange,
  notesToStyledChars,
  StyledChar,
  styledCharsToNotes,
  toggleRichStyleOnRange,
} from '../utils/sermonFormatting';

interface RichNotesEditorProps {
  topicId: string;
  notes: string[];
  onChangeNotes: (nextNotes: string[]) => void;
  placeholder?: string;
}

const DEFAULT_FORMATS: Record<FormattingStyle, boolean> = {
  bold: false,
  highlight: false,
  underline: false,
};

function isBlockElement(el: Element): boolean {
  const tag = el.tagName;
  return (
    tag === 'DIV' ||
    tag === 'P' ||
    tag === 'LI' ||
    tag === 'H1' ||
    tag === 'H2' ||
    tag === 'H3' ||
    tag === 'H4' ||
    tag === 'BLOCKQUOTE'
  );
}

function readNodeFormat(el: HTMLElement, inherited: Record<FormattingStyle, boolean>): Record<FormattingStyle, boolean> {
  const tag = el.tagName;
  const fw = el.style.fontWeight;
  const bg = el.style.backgroundColor;
  const td = el.style.textDecorationLine || el.style.textDecoration || '';

  const isBold =
    inherited.bold ||
    tag === 'STRONG' ||
    tag === 'B' ||
    el.dataset.fmtBold === '1' ||
    fw === 'bold' ||
    fw === 'bolder' ||
    (fw !== '' && !Number.isNaN(Number(fw)) && Number(fw) >= 600);

  const isHighlight =
    inherited.highlight ||
    tag === 'MARK' ||
    el.dataset.fmtHighlight === '1' ||
    (Boolean(bg) && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'inherit');

  const isUnderline =
    inherited.underline ||
    tag === 'U' ||
    el.dataset.fmtUnderline === '1' ||
    td.includes('underline');

  return {
    bold: isBold,
    highlight: isHighlight,
    underline: isUnderline,
  };
}

function createStyledInlineElement(
  text: string,
  fmt: Record<FormattingStyle, boolean>,
  isPendingCaretSpan = false
): Node {
  const textNode = document.createTextNode(text);
  if (!fmt.bold && !fmt.highlight && !fmt.underline && !isPendingCaretSpan) {
    return textNode;
  }

  let current: Node = textNode;

  if (fmt.bold) {
    const strong = document.createElement('strong');
    strong.dataset.fmtBold = '1';
    strong.className = fmt.highlight
      ? 'font-bold text-stone-950'
      : 'font-bold text-stone-950 dark:text-white';
    strong.appendChild(current);
    current = strong;
  }

  if (fmt.underline) {
    const u = document.createElement('u');
    u.dataset.fmtUnderline = '1';
    u.className = fmt.highlight
      ? 'underline decoration-stone-900 decoration-2 underline-offset-4'
      : 'underline decoration-stone-800 dark:decoration-amber-400/80 decoration-2 underline-offset-4';
    u.appendChild(current);
    current = u;
  }

  if (fmt.highlight) {
    const mark = document.createElement('mark');
    mark.dataset.fmtHighlight = '1';
    mark.className =
      'bg-[#FEF000] dark:bg-amber-400/95 text-stone-950 px-0.5 rounded-[2px] font-semibold';
    mark.appendChild(current);
    current = mark;
  }

  if (isPendingCaretSpan && !fmt.bold && !fmt.highlight && !fmt.underline) {
    const span = document.createElement('span');
    span.dataset.pendingFmt = '1';
    span.appendChild(current);
    current = span;
  }

  return current;
}

function renderStyledCharsToDom(root: HTMLElement, chars: StyledChar[]): void {
  root.innerHTML = '';

  const lines: StyledChar[][] = [[]];
  for (const item of chars) {
    if (item.ch === '\n') {
      lines.push([]);
    } else {
      lines[lines.length - 1].push(item);
    }
  }

  for (const line of lines) {
    const lineEl = document.createElement('div');
    lineEl.dataset.noteLine = '1';

    if (line.length === 0) {
      lineEl.appendChild(document.createElement('br'));
    } else {
      let runStart = 0;
      while (runStart < line.length) {
        const first = line[runStart];
        let runEnd = runStart + 1;
        while (
          runEnd < line.length &&
          line[runEnd].bold === first.bold &&
          line[runEnd].highlight === first.highlight &&
          line[runEnd].underline === first.underline
        ) {
          runEnd++;
        }
        const text = line
          .slice(runStart, runEnd)
          .map((c) => c.ch)
          .join('');
        lineEl.appendChild(
          createStyledInlineElement(text, {
            bold: first.bold,
            highlight: first.highlight,
            underline: first.underline,
          })
        );
        runStart = runEnd;
      }
    }

    root.appendChild(lineEl);
  }
}

function extractStyledCharsAndSelection(root: HTMLElement): {
  chars: StyledChar[];
  selStart: number | null;
  selEnd: number | null;
} {
  const chars: StyledChar[] = [];
  const selection = window.getSelection();
  const hasSelInRoot =
    selection !== null &&
    selection.rangeCount > 0 &&
    root.contains(selection.anchorNode) &&
    root.contains(selection.focusNode);

  const anchorNode = hasSelInRoot ? selection!.anchorNode : null;
  const anchorOffset = hasSelInRoot ? selection!.anchorOffset : 0;
  const focusNode = hasSelInRoot ? selection!.focusNode : null;
  const focusOffset = hasSelInRoot ? selection!.focusOffset : 0;

  let anchorIdx: number | null = null;
  let focusIdx: number | null = null;
  let hasStartedAnyBlock = false;
  let hasRootInlineContent = false;

  const checkElementBoundary = (el: Node, childIndex: number) => {
    if (anchorNode === el && anchorOffset === childIndex && anchorIdx === null) {
      anchorIdx = chars.length;
    }
    if (focusNode === el && focusOffset === childIndex && focusIdx === null) {
      focusIdx = chars.length;
    }
  };

  const hasVisibleContentInNode = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.nodeValue || '').replace(/\u200B/g, '').length > 0;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.tagName === 'BR') return false;
      for (let i = 0; i < el.childNodes.length; i++) {
        if (hasVisibleContentInNode(el.childNodes[i])) return true;
      }
    }
    return false;
  };

  const walk = (
    node: Node,
    fmt: Record<FormattingStyle, boolean>,
    parentIsBlock: boolean
  ): void => {
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const isEl = child.nodeType === Node.ELEMENT_NODE;
      const childEl = isEl ? (child as HTMLElement) : null;

      if (childEl && isBlockElement(childEl)) {
        if (hasStartedAnyBlock || hasRootInlineContent) {
          chars.push({ ch: '\n', bold: false, highlight: false, underline: false });
        }
        hasStartedAnyBlock = true;
        checkElementBoundary(node, i);
        const nextFmt = readNodeFormat(childEl, fmt);
        walk(childEl, nextFmt, true);
        continue;
      }

      checkElementBoundary(node, i);

      if (child.nodeType === Node.TEXT_NODE) {
        const raw = child.nodeValue || '';
        for (let k = 0; k < raw.length; k++) {
          if (anchorNode === child && anchorOffset === k && anchorIdx === null) {
            anchorIdx = chars.length;
          }
          if (focusNode === child && focusOffset === k && focusIdx === null) {
            focusIdx = chars.length;
          }
          if (raw[k] !== '\u200B') {
            if (!parentIsBlock) hasRootInlineContent = true;
            chars.push({ ch: raw[k], ...fmt });
          }
        }
        if (anchorNode === child && anchorOffset === raw.length && anchorIdx === null) {
          anchorIdx = chars.length;
        }
        if (focusNode === child && focusOffset === raw.length && focusIdx === null) {
          focusIdx = chars.length;
        }
      } else if (childEl) {
        if (childEl.tagName === 'BR') {
          const isLastInBlock = parentIsBlock && i === children.length - 1;
          const blockHasText = parentIsBlock && hasVisibleContentInNode(node);
          // Placeholder <br> inside empty block <div><br></div> or trailing <br> added by browser at end of block
          if (isLastInBlock && (!blockHasText || i > 0)) {
            continue;
          }
          chars.push({ ch: '\n', bold: false, highlight: false, underline: false });
        } else {
          const nextFmt = readNodeFormat(childEl, fmt);
          walk(childEl, nextFmt, parentIsBlock);
        }
      }
    }
    checkElementBoundary(node, children.length);
  };

  walk(root, DEFAULT_FORMATS, false);

  if (anchorIdx === null || focusIdx === null) {
    return { chars, selStart: null, selEnd: null };
  }

  return {
    chars,
    selStart: Math.min(anchorIdx, focusIdx),
    selEnd: Math.max(anchorIdx, focusIdx),
  };
}

function findDomPointForOffset(
  root: HTMLElement,
  targetOffset: number
): { node: Node; offset: number } {
  const clampedTarget = Math.max(0, targetOffset);
  let pos = 0;

  const lineNodes = Array.from(root.childNodes);
  for (let lineIdx = 0; lineIdx < lineNodes.length; lineIdx++) {
    if (lineIdx > 0) {
      pos += 1; // newline between block lines
    }
    const lineNode = lineNodes[lineIdx];

    if (pos === clampedTarget) {
      // Find first text node in this line or lineNode offset 0
      const walker = document.createTreeWalker(lineNode, NodeFilter.SHOW_TEXT);
      const firstText = walker.nextNode() as Text | null;
      if (firstText) {
        return { node: firstText, offset: 0 };
      }
      return { node: lineNode, offset: 0 };
    }

    const walker = document.createTreeWalker(lineNode, NodeFilter.SHOW_TEXT);
    let textNode = walker.nextNode() as Text | null;
    while (textNode) {
      const val = textNode.nodeValue || '';
      let visibleLen = 0;
      for (let i = 0; i < val.length; i++) {
        if (val[i] !== '\u200B') visibleLen++;
      }

      if (clampedTarget <= pos + visibleLen) {
        const needed = clampedTarget - pos;
        let seen = 0;
        let domOff = 0;
        while (domOff < val.length && seen < needed) {
          if (val[domOff] !== '\u200B') seen++;
          domOff++;
        }
        return { node: textNode, offset: domOff };
      }

      pos += visibleLen;
      textNode = walker.nextNode() as Text | null;
    }

    if (clampedTarget === pos) {
      return { node: lineNode, offset: lineNode.childNodes.length };
    }
  }

  return { node: root, offset: root.childNodes.length };
}

function restoreDomSelection(root: HTMLElement, start: number, end: number): void {
  const selection = window.getSelection();
  if (!selection) return;
  const startPt = findDomPointForOffset(root, start);
  const endPt = findDomPointForOffset(root, end);
  const range = document.createRange();
  range.setStart(startPt.node, startPt.offset);
  range.setEnd(endPt.node, endPt.offset);
  selection.removeAllRanges();
  selection.addRange(range);
}

export const RichNotesEditor: React.FC<RichNotesEditorProps> = ({
  topicId,
  notes,
  onChangeNotes,
  placeholder = 'Escreva suas notas de púlpito (uma linha por ponto)...',
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastSerializedRef = useRef<string | null>(null);
  const lastTopicIdRef = useRef<string | null>(null);
  const savedRangeRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const pendingCollapsedFmtRef = useRef<Record<FormattingStyle, boolean> | null>(null);
  const undoStackRef = useRef<Array<{ notes: string[]; start: number; end: number }>>([]);
  const [activeFormats, setActiveFormats] = useState<Record<FormattingStyle, boolean>>(
    DEFAULT_FORMATS
  );

  const isEmpty = notes.every((line) => line.length === 0);

  // Sync incoming notes prop into DOM only on mount, topic switch, or external updates
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const serialized = (notes || []).join('\n');
    if (lastTopicIdRef.current !== topicId || lastSerializedRef.current !== serialized) {
      lastTopicIdRef.current = topicId;
      lastSerializedRef.current = serialized;
      pendingCollapsedFmtRef.current = null;
      const chars = notesToStyledChars(notes);
      renderStyledCharsToDom(el, chars);
      savedRangeRef.current = { start: chars.length, end: chars.length };
      setActiveFormats(DEFAULT_FORMATS);
    }
  }, [topicId, notes]);

  const syncSelectionStateFromDom = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const { chars, selStart, selEnd } = extractStyledCharsAndSelection(el);
    if (selStart === null || selEnd === null) return;

    savedRangeRef.current = { start: selStart, end: selEnd };

    if (selStart === selEnd && pendingCollapsedFmtRef.current) {
      setActiveFormats(pendingCollapsedFmtRef.current);
    } else {
      pendingCollapsedFmtRef.current = null;
      setActiveFormats(getFormatsAtRange(chars, selStart, selEnd));
    }
  }, []);

  useEffect(() => {
    const onSelectionChange = () => {
      const el = editorRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0) return;
      if (!el.contains(sel.anchorNode)) return;
      syncSelectionStateFromDom();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [syncSelectionStateFromDom]);

  const pushUndoSnapshot = (currentNotes: string[], start: number, end: number) => {
    const stack = undoStackRef.current;
    const top = stack[stack.length - 1];
    if (top && top.notes.join('\n') === currentNotes.join('\n')) return;
    stack.push({ notes: [...currentNotes], start, end });
    if (stack.length > 40) stack.shift();
  };

  const handleToggleFormat = (style: FormattingStyle) => {
    const el = editorRef.current;
    if (!el) return;

    const extracted = extractStyledCharsAndSelection(el);
    const chars = extracted.chars;
    const selStart =
      extracted.selStart !== null
        ? extracted.selStart
        : Math.min(savedRangeRef.current.start, chars.length);
    const selEnd =
      extracted.selEnd !== null
        ? extracted.selEnd
        : Math.min(savedRangeRef.current.end, chars.length);

    if (selStart < selEnd) {
      pushUndoSnapshot(styledCharsToNotes(chars), selStart, selEnd);
      pendingCollapsedFmtRef.current = null;

      const { nextChars } = toggleRichStyleOnRange(chars, selStart, selEnd, style);
      const nextNotes = styledCharsToNotes(nextChars);
      lastSerializedRef.current = nextNotes.join('\n');

      renderStyledCharsToDom(el, nextChars);
      el.focus();
      restoreDomSelection(el, selStart, selEnd);
      savedRangeRef.current = { start: selStart, end: selEnd };
      setActiveFormats(getFormatsAtRange(nextChars, selStart, selEnd));
      onChangeNotes(nextNotes);
      return;
    }

    // Collapsed cursor: toggle active typing format at caret (Word-style)
    const currentFmt = pendingCollapsedFmtRef.current ?? getFormatsAtRange(chars, selStart, selEnd);
    const nextFmt: Record<FormattingStyle, boolean> = {
      ...currentFmt,
      [style]: !currentFmt[style],
    };
    pendingCollapsedFmtRef.current = nextFmt;
    setActiveFormats(nextFmt);

    el.focus();
    restoreDomSelection(el, selStart, selEnd);
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      // Remove previous zero-width pending nodes cleanly
      el.querySelectorAll('[data-pending-fmt="1"]').forEach((node) => {
        if (node.textContent === '\u200B') node.remove();
      });
      const range = sel.getRangeAt(0);
      const wrapper = createStyledInlineElement('\u200B', nextFmt, true);
      range.insertNode(wrapper);

      // Put caret right after \u200B inside the innermost text node
      const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT);
      const innerText = walker.nextNode() as Text | null;
      if (innerText) {
        const nextRange = document.createRange();
        nextRange.setStart(innerText, innerText.length);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
    }
  };

  const handleInput = () => {
    const el = editorRef.current;
    if (!el) return;
    pendingCollapsedFmtRef.current = null;
    const { chars, selStart, selEnd } = extractStyledCharsAndSelection(el);
    const nextNotes = styledCharsToNotes(chars);
    lastSerializedRef.current = nextNotes.join('\n');
    if (selStart !== null && selEnd !== null) {
      savedRangeRef.current = { start: selStart, end: selEnd };
      setActiveFormats(getFormatsAtRange(chars, selStart, selEnd));
    }
    onChangeNotes(nextNotes);
  };

  const handleUndo = () => {
    const el = editorRef.current;
    const prev = undoStackRef.current.pop();
    if (!el || !prev) return false;
    const chars = notesToStyledChars(prev.notes);
    lastSerializedRef.current = prev.notes.join('\n');
    renderStyledCharsToDom(el, chars);
    el.focus();
    restoreDomSelection(el, prev.start, prev.end);
    savedRangeRef.current = { start: prev.start, end: prev.end };
    setActiveFormats(getFormatsAtRange(chars, prev.start, prev.end));
    onChangeNotes(prev.notes);
    return true;
  };

  return (
    <div className="space-y-1.5">
      <div
        role="toolbar"
        aria-label="Formatação de notas"
        className="flex flex-wrap items-center gap-1.5 bg-[#FDF8EC] dark:bg-slate-900/90 border border-[#EFECE4] dark:border-slate-800 rounded-xl p-1.5 text-xs"
      >
        <span className="text-[10px] font-bold uppercase text-stone-500 dark:text-slate-400 px-1">
          Formatar:
        </span>
        <button
          type="button"
          aria-label="Negrito"
          aria-pressed={activeFormats.bold}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleToggleFormat('bold')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-bold transition-all shadow-2xs cursor-pointer active:scale-95 ${
            activeFormats.bold
              ? 'border-[#D99B00] bg-[#F5B700]/25 text-stone-950 dark:text-[#F5B700] ring-1 ring-[#F5B700]/50'
              : 'border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-800 dark:text-white hover:bg-amber-50 dark:hover:bg-slate-700'
          }`}
          title="Negrito — clique para aplicar ou remover (Ctrl+B)"
        >
          <b>B</b>
          <span>Negrito</span>
        </button>

        <button
          type="button"
          aria-label="Grifar / Destacar"
          aria-pressed={activeFormats.highlight}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleToggleFormat('highlight')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium transition-all shadow-2xs cursor-pointer active:scale-95 ${
            activeFormats.highlight
              ? 'border-amber-500 bg-[#FEF000] text-stone-950 font-bold ring-1 ring-amber-500/60'
              : 'border-amber-300 dark:border-amber-500/40 bg-amber-100/70 dark:bg-amber-500/20 text-amber-900 dark:text-amber-300 hover:bg-amber-200'
          }`}
          title="Grifar / Destacar em amarelo — clique para grifar ou desgrifar (Ctrl+H)"
        >
          <span className="bg-[#FEF000] px-1 rounded text-stone-900 font-bold">H</span>
          <span>Grifar / Destacar</span>
        </button>

        <button
          type="button"
          aria-label="Sublinhar"
          aria-pressed={activeFormats.underline}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleToggleFormat('underline')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 underline transition-all shadow-2xs cursor-pointer active:scale-95 ${
            activeFormats.underline
              ? 'border-[#D99B00] bg-[#F5B700]/25 text-stone-950 dark:text-[#F5B700] font-semibold ring-1 ring-[#F5B700]/50'
              : 'border-[#E5E0D5] dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-800 dark:text-white hover:bg-stone-100 dark:hover:bg-slate-700'
          }`}
          title="Sublinhar — clique para aplicar ou remover (Ctrl+U)"
        >
          <u>U</u>
          <span>Sublinhar</span>
        </button>
      </div>

      <div className="relative">
        {isEmpty && (
          <div className="pointer-events-none absolute top-2.5 left-3 text-xs text-stone-400 dark:text-slate-500 select-none">
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Notas do tópico"
          onInput={handleInput}
          onKeyUp={syncSelectionStateFromDom}
          onMouseUp={syncSelectionStateFromDom}
          onBlur={syncSelectionStateFromDom}
          onPaste={(e) => {
            e.preventDefault();
            const plain = e.clipboardData?.getData('text/plain') || '';
            if (!plain) return;
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0) return;
            const range = sel.getRangeAt(0);
            range.deleteContents();
            const lines = plain.split(/\r?\n/);
            if (lines.length === 1) {
              const tn = document.createTextNode(lines[0]);
              range.insertNode(tn);
              range.setStartAfter(tn);
              range.collapse(true);
              sel.removeAllRanges();
              sel.addRange(range);
            } else {
              const frag = document.createDocumentFragment();
              lines.forEach((line, idx) => {
                if (idx > 0) frag.appendChild(document.createElement('br'));
                if (line) frag.appendChild(document.createTextNode(line));
              });
              range.insertNode(frag);
              range.collapse(false);
              sel.removeAllRanges();
              sel.addRange(range);
            }
            handleInput();
          }}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            const key = e.key.toLowerCase();
            if (key === 'b') {
              e.preventDefault();
              handleToggleFormat('bold');
            } else if (key === 'h') {
              e.preventDefault();
              handleToggleFormat('highlight');
            } else if (key === 'u') {
              e.preventDefault();
              handleToggleFormat('underline');
            } else if (key === 'z' && !e.shiftKey) {
              if (undoStackRef.current.length > 0) {
                e.preventDefault();
                handleUndo();
              }
            }
          }}
          className="min-h-[112px] max-h-[320px] overflow-y-auto w-full rounded-xl border border-[#E5E0D5] dark:border-slate-700 bg-[#FAF8F4] dark:bg-slate-900 p-3 text-xs leading-relaxed text-stone-800 dark:text-slate-200 focus:border-[#F5B700] focus:outline-none space-y-1"
        />
      </div>
    </div>
  );
};
