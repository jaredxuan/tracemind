export type InlineSegment =
  | { readonly type: 'text'; readonly content: string }
  | { readonly type: 'break' }
  | { readonly type: 'bold'; readonly children: readonly InlineSegment[] }
  | { readonly type: 'italic'; readonly children: readonly InlineSegment[] }
  | { readonly type: 'code'; readonly content: string }
  | { readonly type: 'inline-math'; readonly tex: string; readonly raw: string };

export type RichTextBlock =
  | { readonly type: 'heading'; readonly level: 1 | 2 | 3; readonly inlines: readonly InlineSegment[] }
  | { readonly type: 'math-block'; readonly tex: string; readonly raw: string }
  | { readonly type: 'list'; readonly ordered: boolean; readonly items: readonly (readonly InlineSegment[])[] }
  | { readonly type: 'blockquote'; readonly inlines: readonly InlineSegment[] }
  | { readonly type: 'paragraph'; readonly inlines: readonly InlineSegment[] };

const LIST_UNORDERED_RE = /^\s*[-*•]\s+(.+)$/;
const LIST_ORDERED_RE = /^\s*\d+[.)]\s+(.+)$/;
const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const BLOCKQUOTE_RE = /^>\s?(.*)$/;

function findClosingInlineDollar(text: string, openIndex: number): number {
  const afterOpen = text[openIndex + 1];
  if (!afterOpen || /\s/.test(afterOpen) || afterOpen === '$') {
    return -1;
  }

  for (let i = openIndex + 1; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '\n') {
      return -1;
    }
    if (ch === '$') {
      const prev = text[i - 1];
      const next = text[i + 1];
      // Guard currency like "$10 and $20" or adjacent digits "$100$2"
      if (prev && !/\s/.test(prev) && next !== '$' && (!next || !/[0-9]/.test(next))) {
        return i;
      }
      return -1;
    }
  }
  return -1;
}

function findUnescapedDelimiter(text: string, delimiter: string, fromIndex: number): number {
  for (let i = fromIndex; i <= text.length - delimiter.length; i += 1) {
    if (text[i] === '\\') {
      i += 1;
      continue;
    }
    if (text.startsWith(delimiter, i)) {
      return i;
    }
  }
  return -1;
}

/**
 * Parses inline Markdown (bold, italic, inline code, line breaks) and LaTeX math
 * (`$...$`, `$$...$$`, `\(...\)`) into a strict AST without interpreting raw HTML.
 */
export function parseInlineSegments(text: string, depth = 0): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let buffer = '';
  let i = 0;

  const flushText = () => {
    if (buffer.length > 0) {
      segments.push({ type: 'text', content: buffer });
      buffer = '';
    }
  };

  while (i < text.length) {
    const ch = text[i]!;

    if (ch === '\n') {
      flushText();
      segments.push({ type: 'break' });
      i += 1;
      continue;
    }

    // Escaped character: keep math delimiters distinct while unescaping literal \$ / \* / \`
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === '(') {
        const closeIdx = text.indexOf('\\)', i + 2);
        if (closeIdx > i + 2) {
          flushText();
          const tex = text.slice(i + 2, closeIdx).trim();
          const raw = text.slice(i, closeIdx + 2);
          if (tex) {
            segments.push({ type: 'inline-math', tex, raw });
          } else {
            segments.push({ type: 'text', content: raw });
          }
          i = closeIdx + 2;
          continue;
        }
      }
      if (next === '[') {
        const closeIdx = text.indexOf('\\]', i + 2);
        if (closeIdx > i + 2) {
          flushText();
          const tex = text.slice(i + 2, closeIdx).trim();
          const raw = text.slice(i, closeIdx + 2);
          if (tex) {
            segments.push({ type: 'inline-math', tex, raw });
          } else {
            segments.push({ type: 'text', content: raw });
          }
          i = closeIdx + 2;
          continue;
        }
      }
      if (next === '$' || next === '*' || next === '`') {
        buffer += next;
        i += 2;
        continue;
      }
      buffer += ch;
      i += 1;
      continue;
    }

    // Inline code span `...`
    if (ch === '`') {
      const closeIdx = text.indexOf('`', i + 1);
      if (closeIdx > i + 1 && !text.slice(i + 1, closeIdx).includes('\n')) {
        flushText();
        segments.push({ type: 'code', content: text.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Inline double-dollar math $$...$$
    if (ch === '$' && text[i + 1] === '$') {
      const closeIdx = findUnescapedDelimiter(text, '$$', i + 2);
      if (closeIdx > i + 2) {
        flushText();
        const tex = text.slice(i + 2, closeIdx).trim();
        const raw = text.slice(i, closeIdx + 2);
        if (tex) {
          segments.push({ type: 'inline-math', tex, raw });
        } else {
          segments.push({ type: 'text', content: raw });
        }
        i = closeIdx + 2;
        continue;
      }
    }

    // Inline single-dollar math $...$
    if (ch === '$') {
      const closeIdx = findClosingInlineDollar(text, i);
      if (closeIdx > i + 1) {
        flushText();
        const tex = text.slice(i + 1, closeIdx).trim();
        const raw = text.slice(i, closeIdx + 1);
        if (tex) {
          segments.push({ type: 'inline-math', tex, raw });
        } else {
          segments.push({ type: 'text', content: raw });
        }
        i = closeIdx + 1;
        continue;
      }
    }

    // Bold **...** or __...__
    if (depth < 3 && (text.startsWith('**', i) || text.startsWith('__', i))) {
      const marker = text.slice(i, i + 2);
      const nextCh = text[i + 2];
      if (nextCh && !/\s/.test(nextCh)) {
        const closeIdx = findUnescapedDelimiter(text, marker, i + 2);
        const beforeClose = closeIdx > 0 ? text[closeIdx - 1] : '';
        if (closeIdx > i + 2 && beforeClose && !/\s/.test(beforeClose)) {
          flushText();
          const inner = text.slice(i + 2, closeIdx);
          segments.push({
            type: 'bold',
            children: parseInlineSegments(inner, depth + 1),
          });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Italic *...* (only non-whitespace bounded so math like `a * b` stays literal)
    if (depth < 3 && ch === '*' && text[i + 1] !== '*') {
      const nextCh = text[i + 1];
      if (nextCh && !/\s/.test(nextCh)) {
        let closeIdx = -1;
        for (let j = i + 1; j < text.length; j += 1) {
          if (text[j] === '\\') {
            j += 1;
            continue;
          }
          if (text[j] === '\n') break;
          if (text[j] === '*' && text[j + 1] !== '*') {
            const prev = text[j - 1];
            if (prev && !/\s/.test(prev)) {
              closeIdx = j;
            }
            break;
          }
        }
        if (closeIdx > i + 1) {
          flushText();
          const inner = text.slice(i + 1, closeIdx);
          segments.push({
            type: 'italic',
            children: parseInlineSegments(inner, depth + 1),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    buffer += ch;
    i += 1;
  }

  flushText();
  return segments;
}

function isStandaloneMathBlockStart(trimmed: string): {
  readonly open: '$$' | '\\[';
  readonly close: '$$' | '\\]';
} | null {
  if (trimmed.startsWith('$$')) {
    return { open: '$$', close: '$$' };
  }
  if (trimmed.startsWith('\\[')) {
    return { open: '\\[', close: '\\]' };
  }
  return null;
}

/**
 * Splits structured Markdown + LaTeX prose into safe AST blocks.
 */
export function parseRichTextBlocks(source: string): RichTextBlock[] {
  const normalized = source.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return [];
  }

  const lines = normalized.split('\n');
  const blocks: RichTextBlock[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const rawLine = lines[idx]!;
    const trimmed = rawLine.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    // Block math $$...$$ or \[...\]
    const blockMathDelim = isStandaloneMathBlockStart(trimmed);
    if (blockMathDelim) {
      const { open, close } = blockMathDelim;
      const afterOpen = trimmed.slice(open.length);
      const inlineClosePos = afterOpen.indexOf(close);
      if (inlineClosePos !== -1 && afterOpen.slice(inlineClosePos + close.length).trim() === '') {
        const tex = afterOpen.slice(0, inlineClosePos).trim();
        if (tex) {
          blocks.push({ type: 'math-block', tex, raw: trimmed });
          idx += 1;
          continue;
        }
      }

      if (afterOpen.trim() === '' || inlineClosePos === -1) {
        let endIdx = idx + 1;
        let foundClose = false;
        const bodyLines: string[] = afterOpen.trim() ? [afterOpen] : [];
        const rawLines: string[] = [rawLine];

        while (endIdx < lines.length) {
          const curRaw = lines[endIdx]!;
          const curTrim = curRaw.trim();
          rawLines.push(curRaw);
          const closePos = curRaw.indexOf(close);
          if (closePos !== -1 && curRaw.slice(closePos + close.length).trim() === '') {
            const beforeClose = curRaw.slice(0, closePos).trim();
            if (beforeClose) {
              bodyLines.push(beforeClose);
            }
            foundClose = true;
            endIdx += 1;
            break;
          }
          bodyLines.push(curTrim);
          endIdx += 1;
        }

        if (foundClose) {
          const tex = bodyLines.join('\n').trim();
          const raw = rawLines.join('\n');
          if (tex) {
            blocks.push({ type: 'math-block', tex, raw });
            idx = endIdx;
            continue;
          }
        }
      }
    }

    // Headings #..###
    const headingMatch = HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3;
      blocks.push({
        type: 'heading',
        level,
        inlines: parseInlineSegments(headingMatch[2]!.trim()),
      });
      idx += 1;
      continue;
    }

    // Blockquotes > ...
    if (BLOCKQUOTE_RE.test(trimmed)) {
      const quoteLines: string[] = [];
      while (idx < lines.length) {
        const match = BLOCKQUOTE_RE.exec(lines[idx]!.trim());
        if (!match) break;
        quoteLines.push(match[1] ?? '');
        idx += 1;
      }
      blocks.push({
        type: 'blockquote',
        inlines: parseInlineSegments(quoteLines.join('\n').trim()),
      });
      continue;
    }

    // Lists (- / * / • / 1.)
    const unorderedFirst = LIST_UNORDERED_RE.exec(rawLine);
    const orderedFirst = !unorderedFirst ? LIST_ORDERED_RE.exec(rawLine) : null;
    if (unorderedFirst || orderedFirst) {
      const isOrdered = Boolean(orderedFirst);
      const pattern = isOrdered ? LIST_ORDERED_RE : LIST_UNORDERED_RE;
      const items: InlineSegment[][] = [];

      while (idx < lines.length) {
        const match = pattern.exec(lines[idx]!);
        if (!match) break;
        items.push(parseInlineSegments(match[1]!.trim()));
        idx += 1;
      }
      blocks.push({ type: 'list', ordered: isOrdered, items });
      continue;
    }

    // Paragraph (accumulates until blank line or structural block start)
    const paraLines: string[] = [rawLine.trimEnd()];
    idx += 1;
    while (idx < lines.length) {
      const nextRaw = lines[idx]!;
      const nextTrim = nextRaw.trim();
      if (
        !nextTrim ||
        isStandaloneMathBlockStart(nextTrim) ||
        HEADING_RE.test(nextTrim) ||
        BLOCKQUOTE_RE.test(nextTrim) ||
        LIST_UNORDERED_RE.test(nextRaw) ||
        LIST_ORDERED_RE.test(nextRaw)
      ) {
        break;
      }
      paraLines.push(nextRaw.trimEnd());
      idx += 1;
    }
    blocks.push({
      type: 'paragraph',
      inlines: parseInlineSegments(paraLines.join('\n')),
    });
  }

  return blocks;
}
