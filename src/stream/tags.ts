export interface StripTagsOptions {
  /** Preserve tags that appear inside Markdown fenced or inline code blocks (default: true). */
  respectCodeFences?: boolean;
  /** Strip an unclosed opening tag and everything after it, plus partial tag prefixes at EOF (default: true). */
  stripUnclosed?: boolean;
}

export interface ExtractedTag {
  tag: string;
  attrs: string;
  body: string;
  closed: boolean;
}

function isTagBoundary(ch: string | undefined): boolean {
  return (
    ch === undefined ||
    ch === '>' ||
    ch === '/' ||
    ch === '=' ||
    ch === ' ' ||
    ch === '\t' ||
    ch === '\n' ||
    ch === '\r'
  );
}

/**
 * Matches `<tagName...>` at `pos` (case-insensitive) for any tag in `lowerTags`.
 * Returns the matched tag name and index immediately after `>`, or null.
 */
function matchOpenTag(
  src: string,
  pos: number,
  lowerTags: string[],
): { tag: string; attrs: string; end: number; selfClosing: boolean } | null {
  if (src[pos] !== '<') return null;
  const restLower = src.slice(pos + 1, pos + 64).toLowerCase();
  let matchedTag: string | null = null;
  for (const tag of lowerTags) {
    if (restLower.startsWith(tag) && isTagBoundary(restLower[tag.length])) {
      matchedTag = tag;
      break;
    }
  }
  if (!matchedTag) return null;

  let i = pos + 1 + matchedTag.length;
  let quote: string | null = null;
  while (i < src.length) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
    } else {
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '>') {
        const rawAttrs = src.slice(pos + 1 + matchedTag.length, i).trim();
        const selfClosing = rawAttrs.endsWith('/');
        return {
          tag: matchedTag,
          attrs: selfClosing ? rawAttrs.slice(0, -1).trim() : rawAttrs,
          end: i + 1,
          selfClosing,
        };
      }
    }
    i++;
  }
  return null;
}

/**
 * Finds the matching closing `</tagName>` starting from `from`, supporting nested
 * tags of the same name. Returns the body end index and the index right after `>`.
 */
function findClosingTag(
  src: string,
  from: number,
  lowerTag: string,
): { bodyEnd: number; closeEnd: number } | null {
  let i = from;
  let depth = 1;
  while (i < src.length) {
    if (src[i] === '<') {
      if (src[i + 1] === '/') {
        const candidate = src
          .slice(i + 2, i + 2 + lowerTag.length)
          .toLowerCase();
        if (
          candidate === lowerTag &&
          isTagBoundary(src[i + 2 + lowerTag.length])
        ) {
          let j = i + 2 + lowerTag.length;
          while (j < src.length && src[j] !== '>') j++;
          if (j < src.length) {
            depth--;
            if (depth === 0) {
              return { bodyEnd: i, closeEnd: j + 1 };
            }
            i = j + 1;
            continue;
          }
        }
      } else {
        const nested = matchOpenTag(src, i, [lowerTag]);
        if (nested && !nested.selfClosing) {
          depth++;
          i = nested.end;
          continue;
        }
      }
    }
    i++;
  }
  return null;
}

/**
 * Checks whether `src.slice(pos)` is a partial prefix of `<tagName` at EOF
 * (e.g. `<tool_` while streaming).
 */
function isPartialOpenPrefix(
  src: string,
  pos: number,
  lowerTags: string[],
): boolean {
  if (src[pos] !== '<') return false;
  const tail = src.slice(pos + 1).toLowerCase();
  if (tail.includes('>') || tail.includes('\n')) return false;
  if (tail.length === 0) return true;
  for (const tag of lowerTags) {
    if (tag.startsWith(tail)) return true;
    if (tail.startsWith(tag) && isTagBoundary(tail[tag.length])) return true;
  }
  return false;
}

/**
 * Fenced-aware deterministic O(n) tag stripper.
 * Strips `<tag>...</tag>` blocks outside Markdown code fences and inline code,
 * and optionally strips unclosed/partial streaming tags at EOF.
 */
export function stripTags(
  src: string,
  tags: readonly string[],
  options: StripTagsOptions = {},
): string {
  if (!src || tags.length === 0) return src;
  const respectFences = options.respectCodeFences ?? true;
  const stripUnclosed = options.stripUnclosed ?? true;
  const lowerTags = tags.map((t) => t.toLowerCase());

  let out = '';
  let i = 0;
  let atLineStart = true;
  let fenceChar: string | null = null;
  let fenceLen = 0;
  let inlineTicks = 0;

  while (i < src.length) {
    const ch = src[i];

    // Track fenced code blocks (``` or ~~~) at line starts
    if (
      respectFences &&
      atLineStart &&
      inlineTicks === 0 &&
      (ch === '`' || ch === '~')
    ) {
      let run = 0;
      while (i + run < src.length && src[i + run] === ch) run++;
      if (run >= 3) {
        if (fenceChar === null) {
          fenceChar = ch;
          fenceLen = run;
        } else if (fenceChar === ch && run >= fenceLen) {
          fenceChar = null;
          fenceLen = 0;
        }
        out += src.slice(i, i + run);
        i += run;
        atLineStart = false;
        continue;
      }
    }

    // Track inline code spans (`...`) outside fenced code
    if (respectFences && fenceChar === null && ch === '`') {
      let run = 0;
      while (i + run < src.length && src[i + run] === '`') run++;
      if (inlineTicks === 0) inlineTicks = run;
      else if (inlineTicks === run) inlineTicks = 0;
      out += src.slice(i, i + run);
      i += run;
      atLineStart = false;
      continue;
    }

    // Outside code: check for target tags
    if (fenceChar === null && inlineTicks === 0 && ch === '<') {
      const open = matchOpenTag(src, i, lowerTags);
      if (open) {
        if (open.selfClosing) {
          i = open.end;
          continue;
        }
        const close = findClosingTag(src, open.end, open.tag);
        if (close) {
          i = close.closeEnd;
          continue;
        }
        if (stripUnclosed) {
          break;
        }
      } else if (stripUnclosed && isPartialOpenPrefix(src, i, lowerTags)) {
        break;
      }
    }

    out += ch;
    if (ch === '\n') {
      atLineStart = true;
    } else if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
      atLineStart = false;
    }
    i++;
  }

  return out;
}

/**
 * Extracts all matched `<tag>...</tag>` blocks outside code fences,
 * returning both the extracted blocks and the cleaned remaining text.
 */
export function extractTags(
  src: string,
  tags: readonly string[],
  options: StripTagsOptions = {},
): { extracted: ExtractedTag[]; text: string } {
  if (!src || tags.length === 0) return { extracted: [], text: src };
  const respectFences = options.respectCodeFences ?? true;
  const stripUnclosed = options.stripUnclosed ?? true;
  const lowerTags = tags.map((t) => t.toLowerCase());
  const extracted: ExtractedTag[] = [];

  let out = '';
  let i = 0;
  let atLineStart = true;
  let fenceChar: string | null = null;
  let fenceLen = 0;
  let inlineTicks = 0;

  while (i < src.length) {
    const ch = src[i];
    if (
      respectFences &&
      atLineStart &&
      inlineTicks === 0 &&
      (ch === '`' || ch === '~')
    ) {
      let run = 0;
      while (i + run < src.length && src[i + run] === ch) run++;
      if (run >= 3) {
        if (fenceChar === null) {
          fenceChar = ch;
          fenceLen = run;
        } else if (fenceChar === ch && run >= fenceLen) {
          fenceChar = null;
          fenceLen = 0;
        }
        out += src.slice(i, i + run);
        i += run;
        atLineStart = false;
        continue;
      }
    }
    if (respectFences && fenceChar === null && ch === '`') {
      let run = 0;
      while (i + run < src.length && src[i + run] === '`') run++;
      if (inlineTicks === 0) inlineTicks = run;
      else if (inlineTicks === run) inlineTicks = 0;
      out += src.slice(i, i + run);
      i += run;
      atLineStart = false;
      continue;
    }

    if (fenceChar === null && inlineTicks === 0 && ch === '<') {
      const open = matchOpenTag(src, i, lowerTags);
      if (open) {
        if (open.selfClosing) {
          extracted.push({
            tag: open.tag,
            attrs: open.attrs,
            body: '',
            closed: true,
          });
          i = open.end;
          continue;
        }
        const close = findClosingTag(src, open.end, open.tag);
        if (close) {
          extracted.push({
            tag: open.tag,
            attrs: open.attrs,
            body: src.slice(open.end, close.bodyEnd),
            closed: true,
          });
          i = close.closeEnd;
          continue;
        }
        if (stripUnclosed) {
          extracted.push({
            tag: open.tag,
            attrs: open.attrs,
            body: src.slice(open.end),
            closed: false,
          });
          break;
        }
      } else if (stripUnclosed && isPartialOpenPrefix(src, i, lowerTags)) {
        break;
      }
    }

    out += ch;
    if (ch === '\n') atLineStart = true;
    else if (ch !== ' ' && ch !== '\t' && ch !== '\r') atLineStart = false;
    i++;
  }

  return { extracted, text: out };
}

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Decodes common named and numeric HTML entities using a single-pass scanner.
 */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input[i] === '&') {
      const semi = input.indexOf(';', i + 1);
      if (semi !== -1 && semi - i <= 10) {
        const body = input.slice(i + 1, semi);
        if (body.startsWith('#x') || body.startsWith('#X')) {
          const code = Number.parseInt(body.slice(2), 16);
          if (Number.isFinite(code) && code > 0) {
            out += String.fromCodePoint(code);
            i = semi + 1;
            continue;
          }
        } else if (body.startsWith('#')) {
          const code = Number.parseInt(body.slice(1), 10);
          if (Number.isFinite(code) && code > 0) {
            out += String.fromCodePoint(code);
            i = semi + 1;
            continue;
          }
        } else {
          const mapped = HTML_ENTITIES[body.toLowerCase()];
          if (mapped !== undefined) {
            out += mapped;
            i = semi + 1;
            continue;
          }
        }
      }
    }
    out += input[i];
    i++;
  }
  return out;
}

/**
 * Deterministic O(n) HTML-to-plain-text extractor.
 * Drops `<script>`, `<style>`, `<noscript>`, and HTML comments, strips remaining
 * tags, decodes entities, and collapses whitespace without regex backtracking.
 */
export function stripHtmlToText(html: string): string {
  if (!html) return '';
  const withoutBlocks = stripTags(html, ['script', 'style', 'noscript'], {
    respectCodeFences: false,
    stripUnclosed: true,
  });

  let raw = '';
  let i = 0;
  while (i < withoutBlocks.length) {
    if (withoutBlocks.startsWith('<!--', i)) {
      const end = withoutBlocks.indexOf('-->', i + 4);
      i = end === -1 ? withoutBlocks.length : end + 3;
      raw += ' ';
      continue;
    }
    if (withoutBlocks.startsWith('<![CDATA[', i)) {
      const end = withoutBlocks.indexOf(']]>', i + 9);
      if (end === -1) {
        raw += withoutBlocks.slice(i + 9);
        break;
      }
      raw += withoutBlocks.slice(i + 9, end);
      i = end + 3;
      continue;
    }
    if (withoutBlocks[i] === '<') {
      let j = i + 1;
      let quote: string | null = null;
      while (j < withoutBlocks.length) {
        const ch = withoutBlocks[j];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          break;
        }
        j++;
      }
      i = j < withoutBlocks.length ? j + 1 : withoutBlocks.length;
      raw += ' ';
      continue;
    }
    raw += withoutBlocks[i];
    i++;
  }

  const decoded = decodeHtmlEntities(raw);
  // Collapse whitespace deterministically
  let collapsed = '';
  let prevSpace = true;
  for (let k = 0; k < decoded.length; k++) {
    const c = decoded[k];
    const isWs = c === ' ' || c === '\n' || c === '\r' || c === '\t';
    if (isWs) {
      if (!prevSpace) {
        collapsed += ' ';
        prevSpace = true;
      }
    } else {
      collapsed += c;
      prevSpace = false;
    }
  }
  return collapsed.trim();
}
