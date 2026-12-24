import type { MarkdownBlock, ParseMarkdownOptions, TableAlign } from './ast';
import { beautifyLatex, parseInlineMarkdown } from './inline';

function splitLines(src: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '\n') {
      const end = i > start && src[i - 1] === '\r' ? i - 1 : i;
      lines.push(src.slice(start, end));
      start = i + 1;
    }
  }
  lines.push(src.slice(start));
  return lines;
}

function matchFenceOpen(
  trimmed: string,
): { char: string; len: number; lang: string } | null {
  const ch = trimmed[0];
  if (ch !== '`' && ch !== '~') return null;
  let len = 0;
  while (len < trimmed.length && trimmed[len] === ch) len++;
  if (len < 3) return null;
  const info = trimmed.slice(len).trim();
  // Info string for backtick fences cannot contain backticks
  if (ch === '`' && info.includes('`')) return null;
  const spaceIdx = info.indexOf(' ');
  const lang = spaceIdx === -1 ? info : info.slice(0, spaceIdx);
  return { char: ch, len, lang };
}

function isFenceClose(
  trimmed: string,
  fenceChar: string,
  fenceLen: number,
): boolean {
  if (trimmed.length < fenceLen) return false;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] !== fenceChar) return false;
  }
  return true;
}

function matchHeading(
  trimmed: string,
): { level: 1 | 2 | 3; text: string } | null {
  let hashes = 0;
  while (hashes < trimmed.length && trimmed[hashes] === '#') hashes++;
  if (hashes < 1 || hashes > 3) return null;
  if (trimmed[hashes] !== ' ') return null;
  const text = trimmed.slice(hashes + 1).trim();
  if (!text) return null;
  return { level: hashes as 1 | 2 | 3, text };
}

function isHorizontalRule(trimmed: string): boolean {
  if (trimmed.length < 3) return false;
  const ch = trimmed[0];
  if (ch !== '-' && ch !== '*' && ch !== '_') return false;
  let count = 0;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === ch) count++;
    else if (trimmed[i] !== ' ') return false;
  }
  return count >= 3;
}

function matchUnorderedItem(trimmed: string): string | null {
  if ((trimmed[0] === '-' || trimmed[0] === '*') && trimmed[1] === ' ') {
    return trimmed.slice(2).trim();
  }
  return null;
}

function matchOrderedItem(trimmed: string): string | null {
  let i = 0;
  while (i < trimmed.length) {
    const c = trimmed.charCodeAt(i);
    if (c >= 48 && c <= 57) i++;
    else break;
  }
  if (i === 0 || trimmed[i] !== '.' || trimmed[i + 1] !== ' ') return null;
  return trimmed.slice(i + 2).trim();
}

/**
 * Splits a Markdown table row into cells, respecting escaped `\|` and inline code.
 */
function parseTableCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);

  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableSeparator(line: string): TableAlign[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return null;
  const cells = parseTableCells(trimmed);
  if (cells.length < 2) return null;
  const aligns: TableAlign[] = [];
  for (const raw of cells) {
    const c = raw.trim();
    if (c.length < 2) return null;
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    const middle = c.slice(left ? 1 : 0, right ? c.length - 1 : c.length);
    if (middle.length < 2) return null;
    for (let k = 0; k < middle.length; k++) {
      if (middle[k] !== '-') return null;
    }
    aligns.push(
      left && right ? 'center' : right ? 'right' : left ? 'left' : null,
    );
  }
  return aligns;
}

/**
 * Deterministic O(n) block + inline Markdown AST parser (zero regex).
 * Naturally handles streaming partial fences, math blocks, GFM tables,
 * headings, lists, blockquotes, and inline spans.
 */
export function parseMarkdown(
  src: string,
  _options: ParseMarkdownOptions = {},
): MarkdownBlock[] {
  if (!src) return [];
  const lines = splitLines(src);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Fenced code block (``` or ~~~)
    const fence = matchFenceOpen(trimmed);
    if (fence) {
      const bodyLines: string[] = [];
      let closed = false;
      i++;
      while (i < lines.length) {
        if (isFenceClose(lines[i].trim(), fence.char, fence.len)) {
          closed = true;
          i++;
          break;
        }
        bodyLines.push(lines[i]);
        i++;
      }
      blocks.push({
        type: 'code',
        lang: fence.lang,
        content: bodyLines.join('\n'),
        closed,
      });
      continue;
    }

    // 2. Display math block ($$...$$ single-line or multi-line)
    if (trimmed.startsWith('$$')) {
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        blocks.push({
          type: 'math',
          content: beautifyLatex(trimmed.slice(2, -2)),
          closed: true,
        });
        i++;
        continue;
      }
      const mathLines: string[] = [];
      const firstRest = trimmed.slice(2).trim();
      if (firstRest) mathLines.push(firstRest);
      let closed = false;
      i++;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (cur === '$$' || cur.endsWith('$$')) {
          const before = cur === '$$' ? '' : cur.slice(0, -2).trim();
          if (before) mathLines.push(before);
          closed = true;
          i++;
          break;
        }
        mathLines.push(lines[i]);
        i++;
      }
      blocks.push({
        type: 'math',
        content: beautifyLatex(mathLines.join('\n')),
        closed,
      });
      continue;
    }

    // 3. Horizontal rule
    if (isHorizontalRule(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // 4. GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length) {
      const alignments = parseTableSeparator(lines[i + 1]);
      if (alignments) {
        const headers = parseTableCells(trimmed);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length) {
          const rowLine = lines[i].trim();
          if (!rowLine || !rowLine.includes('|')) break;
          rows.push(parseTableCells(rowLine));
          i++;
        }
        blocks.push({ type: 'table', headers, rows, alignments });
        continue;
      }
    }

    // 5. ATX Heading (#, ##, ###)
    const heading = matchHeading(trimmed);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading.level,
        text: heading.text,
        inlines: parseInlineMarkdown(heading.text),
      });
      i++;
      continue;
    }

    // 6. Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (!cur.startsWith('>')) break;
        const body = cur[1] === ' ' ? cur.slice(2) : cur.slice(1);
        quoteLines.push(body);
        i++;
      }
      const text = quoteLines.join('\n').trim();
      blocks.push({
        type: 'blockquote',
        text,
        inlines: parseInlineMarkdown(text),
      });
      continue;
    }

    // 7. Unordered / Ordered List
    const ulItem = matchUnorderedItem(trimmed);
    const olItem = ulItem === null ? matchOrderedItem(trimmed) : null;
    if (ulItem !== null || olItem !== null) {
      const ordered = olItem !== null;
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const item = ordered ? matchOrderedItem(cur) : matchUnorderedItem(cur);
        if (item === null) break;
        items.push(item);
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // 8. Paragraph (accumulates until next block boundary)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        matchFenceOpen(cur) !== null ||
        cur.startsWith('$$') ||
        isHorizontalRule(cur) ||
        matchHeading(cur) !== null ||
        cur.startsWith('>') ||
        matchUnorderedItem(cur) !== null ||
        matchOrderedItem(cur) !== null ||
        (cur.includes('|') &&
          i + 1 < lines.length &&
          parseTableSeparator(lines[i + 1]) !== null)
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i++;
    }
    const text = paraLines.join('\n').trim();
    if (text) {
      blocks.push({
        type: 'paragraph',
        text,
        inlines: parseInlineMarkdown(text),
      });
    }
  }

  return blocks;
}
