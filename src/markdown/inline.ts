import type { MarkdownInline } from './ast';

const TRAILING_URL_PUNCT = new Set([
  '.',
  ',',
  ';',
  '!',
  '?',
  ':',
  ')',
  ']',
  '}',
  '。',
  '，',
  '；',
  '！',
  '？',
  '：',
  '）',
  '】',
  '」',
  '』',
  '、',
]);

const LATEX_COMMANDS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  omega: 'ω',
  Delta: 'Δ',
  Sigma: 'Σ',
  Omega: 'Ω',
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  infty: '∞',
  sum: '∑',
  prod: '∏',
  int: '∫',
  partial: '∂',
  nabla: '∇',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  cup: '∪',
  cap: '∩',
  forall: '∀',
  exists: '∃',
  sqrt: '√',
};

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  n: 'ⁿ',
  i: 'ⁱ',
};

const SUBSCRIPTS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  i: 'ᵢ',
  n: 'ₙ',
};

function isAsciiLetter(ch: string | undefined): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isDigit(ch: string | undefined): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isUrlChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return c > 32 && ch !== '<' && ch !== '>' && ch !== '"' && ch !== "'";
}

/**
 * Reads a braced group `{...}` starting at `pos` with balanced braces.
 * Returns the inner text and index after closing `}`, or null.
 */
function readBracedGroup(
  src: string,
  pos: number,
): { inner: string; end: number } | null {
  if (src[pos] !== '{') return null;
  let depth = 1;
  let i = pos + 1;
  while (i < src.length && depth > 0) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    i++;
  }
  if (depth !== 0) return null;
  return { inner: src.slice(pos + 1, i - 1), end: i };
}

/**
 * Deterministic single-pass LaTeX-to-Unicode beautifier (zero regex).
 */
export function beautifyLatex(tex: string): string {
  let out = '';
  let i = 0;

  while (i < tex.length) {
    const ch = tex[i];

    // Command: \name
    if (ch === '\\') {
      let j = i + 1;
      while (j < tex.length && isAsciiLetter(tex[j])) j++;
      const cmd = tex.slice(i + 1, j);
      if (cmd === 'frac') {
        const num = readBracedGroup(tex, j);
        const den = num ? readBracedGroup(tex, num.end) : null;
        if (num && den) {
          out += `(${beautifyLatex(num.inner)})/(${beautifyLatex(den.inner)})`;
          i = den.end;
          continue;
        }
      }
      if (cmd === 'sqrt') {
        const arg = readBracedGroup(tex, j);
        if (arg) {
          out += `√(${beautifyLatex(arg.inner)})`;
          i = arg.end;
          continue;
        }
      }
      if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathbf') {
        const arg = readBracedGroup(tex, j);
        if (arg) {
          out += arg.inner;
          i = arg.end;
          continue;
        }
      }
      if (cmd && LATEX_COMMANDS[cmd] !== undefined) {
        out += LATEX_COMMANDS[cmd];
        i = j;
        continue;
      }
      if (cmd) {
        out += cmd;
        i = j;
        continue;
      }
      // Escaped single punctuation like \{ or \%
      if (i + 1 < tex.length) {
        out += tex[i + 1];
        i += 2;
        continue;
      }
    }

    // Superscript ^x or ^{...}
    if (ch === '^' && i + 1 < tex.length) {
      if (tex[i + 1] === '{') {
        const grp = readBracedGroup(tex, i + 1);
        if (grp) {
          let mapped = '';
          let allMapped = grp.inner.length > 0;
          for (const c of grp.inner) {
            if (SUPERSCRIPTS[c]) mapped += SUPERSCRIPTS[c];
            else {
              allMapped = false;
              break;
            }
          }
          out += allMapped ? mapped : `^(${beautifyLatex(grp.inner)})`;
          i = grp.end;
          continue;
        }
      } else if (SUPERSCRIPTS[tex[i + 1]]) {
        out += SUPERSCRIPTS[tex[i + 1]];
        i += 2;
        continue;
      }
    }

    // Subscript _x or _{...}
    if (ch === '_' && i + 1 < tex.length) {
      if (tex[i + 1] === '{') {
        const grp = readBracedGroup(tex, i + 1);
        if (grp) {
          let mapped = '';
          let allMapped = grp.inner.length > 0;
          for (const c of grp.inner) {
            if (SUBSCRIPTS[c]) mapped += SUBSCRIPTS[c];
            else {
              allMapped = false;
              break;
            }
          }
          out += allMapped ? mapped : `_${beautifyLatex(grp.inner)}`;
          i = grp.end;
          continue;
        }
      } else if (SUBSCRIPTS[tex[i + 1]]) {
        out += SUBSCRIPTS[tex[i + 1]];
        i += 2;
        continue;
      }
    }

    if (ch === '{' || ch === '}') {
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out.trim();
}

/**
 * Deterministic O(n) inline Markdown scanner (zero regex).
 * Parses inline code (multi-backtick safe), bold `**...**`, italic `*...*`,
 * inline math `$...$` (distinguishing `$100` prices), links `[label](url)`,
 * and bare `http(s)://` autolinks.
 */
export function parseInlineMarkdown(text: string): MarkdownInline[] {
  if (!text) return [];
  const out: MarkdownInline[] = [];
  let buf = '';
  let i = 0;

  const flushText = () => {
    if (buf) {
      out.push({ type: 'text', text: buf });
      buf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Escaped markdown punctuation (e.g. `\$100`, `\*`)
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];
      if ('\\`*_{}[]()#+-.!$|'.includes(next)) {
        buf += next;
        i += 2;
        continue;
      }
    }

    // Inline code span: `...` or ``...``
    if (ch === '`') {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === '`') ticks++;
      const delim = '`'.repeat(ticks);
      const close = text.indexOf(delim, i + ticks);
      if (close !== -1) {
        flushText();
        out.push({ type: 'code', text: text.slice(i + ticks, close).trim() });
        i = close + ticks;
        continue;
      }
    }

    // Strong: **...** (also gracefully closes truncated streaming bold at EOF)
    if (ch === '*' && text[i + 1] === '*') {
      const close = text.indexOf('**', i + 2);
      if (close !== -1 && close > i + 2) {
        flushText();
        out.push({ type: 'strong', text: text.slice(i + 2, close) });
        i = close + 2;
        continue;
      }
      const tail = text.slice(i + 2);
      if (tail.length > 0 && !tail.includes('\n')) {
        flushText();
        out.push({ type: 'strong', text: tail });
        i = text.length;
        continue;
      }
    }

    // Italic: *...* (single asterisk, not followed by space)
    if (
      ch === '*' &&
      text[i + 1] !== '*' &&
      text[i + 1] !== ' ' &&
      text[i + 1] !== undefined
    ) {
      let close = text.indexOf('*', i + 1);
      while (close !== -1 && text[close + 1] === '*') {
        close = text.indexOf('*', close + 2);
      }
      if (close !== -1 && close > i + 1 && text[close - 1] !== ' ') {
        flushText();
        out.push({ type: 'italic', text: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }

    // Inline math: $...$ (skip currency like `$100` or `$ 5`)
    if (
      ch === '$' &&
      text[i + 1] !== '$' &&
      text[i + 1] !== ' ' &&
      !isDigit(text[i + 1])
    ) {
      let close = -1;
      for (let j = i + 1; j < text.length; j++) {
        if (text[j] === '\\') {
          j++;
          continue;
        }
        if (text[j] === '\n') break;
        if (text[j] === '$' && text[j - 1] !== ' ') {
          close = j;
          break;
        }
      }
      if (close !== -1 && close > i + 1) {
        flushText();
        out.push({
          type: 'math',
          text: beautifyLatex(text.slice(i + 1, close)),
        });
        i = close + 1;
        continue;
      }
    }

    // Markdown link: [label](url) with balanced parentheses in URL
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        let depth = 1;
        let j = closeBracket + 2;
        while (j < text.length && depth > 0) {
          if (text[j] === '(') depth++;
          else if (text[j] === ')') depth--;
          if (depth > 0) j++;
        }
        if (depth === 0 && j > closeBracket + 2) {
          const label = text.slice(i + 1, closeBracket);
          const url = text.slice(closeBracket + 2, j).trim();
          if (label && url) {
            flushText();
            out.push({ type: 'link', text: label, url });
            i = j + 1;
            continue;
          }
        }
      }
    }

    // Bare autolink: https://... or http://...
    if (
      ch === 'h' &&
      (text.startsWith('https://', i) || text.startsWith('http://', i))
    ) {
      let j = i;
      while (j < text.length && isUrlChar(text[j])) j++;
      let end = j;
      while (end > i && TRAILING_URL_PUNCT.has(text[end - 1])) end--;
      if (end > i + 8) {
        flushText();
        const url = text.slice(i, end);
        out.push({ type: 'link', text: url, url });
        i = end;
        continue;
      }
    }

    buf += ch;
    i++;
  }

  flushText();
  return out;
}
