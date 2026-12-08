import type { WgslToken } from './ast';

export const WGSL_KEYWORDS = new Set([
  'alias',
  'break',
  'case',
  'const',
  'const_assert',
  'continue',
  'continuing',
  'default',
  'diagnostic',
  'discard',
  'else',
  'enable',
  'false',
  'fn',
  'for',
  'if',
  'import', // WESL extension
  'let',
  'loop',
  'override',
  'requires',
  'return',
  'struct',
  'switch',
  'true',
  'var',
  'while',
]);

const MULTI_CHAR_PUNCT = [
  '<<=',
  '>>=',
  '::',
  '->',
  '<<',
  '>>',
  '<=',
  '>=',
  '==',
  '!=',
  '&&',
  '||',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '++',
  '--',
];

const isIdentStart = (ch: string): boolean =>
  (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';

const isIdentContinue = (ch: string): boolean =>
  isIdentStart(ch) || (ch >= '0' && ch <= '9');

const isDigit = (ch: string): boolean => ch >= '0' && ch <= '9';

const isHexDigit = (ch: string): boolean =>
  isDigit(ch) || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');

export interface TokenizeWgslOptions {
  includeComments?: boolean;
}

export function tokenizeWgsl(
  source: string,
  options: TokenizeWgslOptions = {},
): WgslToken[] {
  const { includeComments = false } = options;
  const tokens: WgslToken[] = [];
  const len = source.length;
  let pos = 0;
  let line = 1;
  let column = 1;

  const advance = (count = 1): void => {
    for (let i = 0; i < count; i++) {
      if (source[pos] === '\n') {
        line++;
        column = 1;
      } else {
        column++;
      }
      pos++;
    }
  };

  while (pos < len) {
    const ch = source[pos]!;

    // Whitespace
    if (
      ch === ' ' ||
      ch === '\t' ||
      ch === '\r' ||
      ch === '\n' ||
      ch === '\f'
    ) {
      advance();
      continue;
    }

    // Line comment
    if (ch === '/' && source[pos + 1] === '/') {
      const start = pos;
      const startLine = line;
      const startCol = column;
      advance(2);
      while (pos < len && source[pos] !== '\n' && source[pos] !== '\r') {
        advance();
      }
      if (includeComments) {
        tokens.push({
          kind: 'comment',
          value: source.slice(start, pos),
          start,
          end: pos,
          line: startLine,
          column: startCol,
        });
      }
      continue;
    }

    // Nested block comment per WGSL spec: /* /* ... */ */
    if (ch === '/' && source[pos + 1] === '*') {
      const start = pos;
      const startLine = line;
      const startCol = column;
      let depth = 1;
      advance(2);
      while (pos < len && depth > 0) {
        if (source[pos] === '/' && source[pos + 1] === '*') {
          depth++;
          advance(2);
        } else if (source[pos] === '*' && source[pos + 1] === '/') {
          depth--;
          advance(2);
        } else {
          advance();
        }
      }
      if (depth > 0) {
        throw new SyntaxError(
          `Unterminated WGSL block comment at ${startLine}:${startCol}`,
        );
      }
      if (includeComments) {
        tokens.push({
          kind: 'comment',
          value: source.slice(start, pos),
          start,
          end: pos,
          line: startLine,
          column: startCol,
        });
      }
      continue;
    }

    // Identifiers and keywords
    if (isIdentStart(ch)) {
      const start = pos;
      const startLine = line;
      const startCol = column;
      advance();
      while (pos < len && isIdentContinue(source[pos]!)) {
        advance();
      }
      const value = source.slice(start, pos);
      tokens.push({
        kind: WGSL_KEYWORDS.has(value) ? 'keyword' : 'ident',
        value,
        start,
        end: pos,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Numeric literals (hex int/float, decimal int/float with i/u/f/h suffix)
    if (
      isDigit(ch) ||
      (ch === '.' && pos + 1 < len && isDigit(source[pos + 1]!))
    ) {
      const start = pos;
      const startLine = line;
      const startCol = column;
      if (ch === '0' && (source[pos + 1] === 'x' || source[pos + 1] === 'X')) {
        advance(2);
        while (pos < len && isHexDigit(source[pos]!)) advance();
        if (source[pos] === '.') {
          advance();
          while (pos < len && isHexDigit(source[pos]!)) advance();
        }
        if (source[pos] === 'p' || source[pos] === 'P') {
          advance();
          if (source[pos] === '+' || source[pos] === '-') advance();
          while (pos < len && isDigit(source[pos]!)) advance();
        }
      } else {
        while (pos < len && isDigit(source[pos]!)) advance();
        if (source[pos] === '.') {
          advance();
          while (pos < len && isDigit(source[pos]!)) advance();
        }
        if (source[pos] === 'e' || source[pos] === 'E') {
          advance();
          if (source[pos] === '+' || source[pos] === '-') advance();
          while (pos < len && isDigit(source[pos]!)) advance();
        }
      }
      if (
        source[pos] === 'i' ||
        source[pos] === 'u' ||
        source[pos] === 'f' ||
        source[pos] === 'h'
      ) {
        advance();
      }
      tokens.push({
        kind: 'number',
        value: source.slice(start, pos),
        start,
        end: pos,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Multi-char punctuators
    const start = pos;
    const startLine = line;
    const startCol = column;
    let matched: string | null = null;
    for (const op of MULTI_CHAR_PUNCT) {
      if (source.startsWith(op, pos)) {
        matched = op;
        break;
      }
    }
    if (matched) {
      advance(matched.length);
      tokens.push({
        kind: 'punct',
        value: matched,
        start,
        end: pos,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Single-char punctuators
    advance();
    tokens.push({
      kind: 'punct',
      value: ch,
      start,
      end: pos,
      line: startLine,
      column: startCol,
    });
  }

  tokens.push({
    kind: 'eof',
    value: '',
    start: pos,
    end: pos,
    line,
    column,
  });

  return tokens;
}
