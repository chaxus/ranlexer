import type { WgslToken } from './ast';
import { tokenizeWgsl } from './tokenizer';

const isWordLike = (tok: WgslToken): boolean =>
  tok.kind === 'ident' || tok.kind === 'keyword' || tok.kind === 'number';

const needsSpaceBetween = (prev: WgslToken, next: WgslToken): boolean => {
  if (isWordLike(prev) && isWordLike(next)) return true;
  if (prev.kind === 'punct' && next.kind === 'punct') {
    const a = prev.value;
    const b = next.value;
    // Prevent adjacent punctuators from fusing into a different WGSL operator or comment
    if (a === '/' && (b.startsWith('/') || b.startsWith('*'))) return true;
    if (a === '-' && (b.startsWith('-') || b.startsWith('>'))) return true;
    if (a === '+' && b.startsWith('+')) return true;
    if (a === '<' && (b.startsWith('<') || b.startsWith('='))) return true;
    if (a === '>' && (b.startsWith('>') || b.startsWith('='))) return true;
    if (a === '&' && b.startsWith('&')) return true;
    if (a === '|' && b.startsWith('|')) return true;
    if (a === '=' && b.startsWith('=')) return true;
    if (a === '!' && b.startsWith('=')) return true;
    if (a === ':' && b.startsWith(':')) return true;
  }
  return false;
};

/**
 * Lossless, spec-compliant WGSL minifier backed by the WGSL tokenizer (zero regexes).
 * Strips comments (including nested block comments) and redundant whitespace while
 * preserving exact token boundaries and all identifiers.
 */
export function minifyWgsl(source: string): string {
  const tokens = tokenizeWgsl(source, { includeComments: false });
  const parts: string[] = [];
  let prev: WgslToken | null = null;

  for (const tok of tokens) {
    if (tok.kind === 'eof') break;
    if (prev && needsSpaceBetween(prev, tok)) {
      parts.push(' ');
    }
    parts.push(tok.value);
    prev = tok;
  }

  return parts.join('');
}
