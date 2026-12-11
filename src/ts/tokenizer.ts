export type TsTokenKind =
  | 'keyword'
  | 'ident'
  | 'number'
  | 'string'
  | 'template'
  | 'regex'
  | 'punct'
  | 'comment'
  | 'eof';

export interface TsToken {
  kind: TsTokenKind;
  value: string;
  start: number;
  end: number;
  line: number;
  column: number;
}

export interface TokenizeTsOptions {
  includeComments?: boolean;
}

export const TS_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'boolean',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'declare',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'keyof',
  'let',
  'never',
  'new',
  'null',
  'number',
  'object',
  'of',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'satisfies',
  'static',
  'string',
  'switch',
  'symbol',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'unknown',
  'var',
  'void',
  'while',
  'any',
  'bigint',
]);

const MULTI_CHAR_OPS = [
  '===',
  '!==',
  '>>>',
  '...',
  '**=',
  '<<=',
  '>>=',
  '&&=',
  '||=',
  '??=',
  '=>',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '**',
  '<<',
  '>>',
];

const isIdentStart = (ch: string): boolean =>
  (ch >= 'a' && ch <= 'z') ||
  (ch >= 'A' && ch <= 'Z') ||
  ch === '_' ||
  ch === '$';

const isIdentPart = (ch: string): boolean =>
  isIdentStart(ch) || (ch >= '0' && ch <= '9');

const isDigit = (ch: string): boolean => ch >= '0' && ch <= '9';

export function tokenizeTs(
  source: string,
  options: TokenizeTsOptions = {},
): TsToken[] {
  const { includeComments = false } = options;
  const tokens: TsToken[] = [];
  const len = source.length;
  let pos = 0;
  let line = 1;
  let col = 1;

  const advance = (): string => {
    const ch = source[pos++];
    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  while (pos < len) {
    const ch = source[pos];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    const start = pos;
    const startLine = line;
    const startCol = col;

    // Line comment
    if (ch === '/' && source[pos + 1] === '/') {
      while (pos < len && source[pos] !== '\n') advance();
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

    // Block comment
    if (ch === '/' && source[pos + 1] === '*') {
      advance();
      advance();
      while (pos < len && !(source[pos] === '*' && source[pos + 1] === '/')) {
        advance();
      }
      if (pos < len) {
        advance();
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

    // Regex literal when `/` appears in expression-start position
    if (ch === '/' && source[pos + 1] !== '/' && source[pos + 1] !== '*') {
      const prev = tokens[tokens.length - 1];
      const canStartRegex =
        !prev ||
        (prev.kind === 'punct' &&
          prev.value !== ')' &&
          prev.value !== ']' &&
          prev.value !== '}' &&
          prev.value !== '++' &&
          prev.value !== '--') ||
        (prev.kind === 'keyword' &&
          (prev.value === 'return' ||
            prev.value === 'throw' ||
            prev.value === 'case' ||
            prev.value === 'typeof' ||
            prev.value === 'in' ||
            prev.value === 'of' ||
            prev.value === 'new'));
      if (canStartRegex) {
        const savedPos = pos;
        const savedLine = line;
        const savedCol = col;
        advance(); // '/'
        let inClass = false;
        let closed = false;
        while (pos < len && source[pos] !== '\n') {
          const c = advance();
          if (c === '\\' && pos < len) {
            advance();
          } else if (c === '[') {
            inClass = true;
          } else if (c === ']') {
            inClass = false;
          } else if (c === '/' && !inClass) {
            closed = true;
            break;
          }
        }
        if (closed) {
          while (pos < len && isIdentStart(source[pos])) advance();
          tokens.push({
            kind: 'regex',
            value: source.slice(start, pos),
            start,
            end: pos,
            line: startLine,
            column: startCol,
          });
          continue;
        }
        pos = savedPos;
        line = savedLine;
        col = savedCol;
      }
    }

    // String literal
    if (ch === "'" || ch === '"') {
      const quote = advance();
      while (pos < len && source[pos] !== quote) {
        if (source[pos] === '\\' && pos + 1 < len) advance();
        advance();
      }
      if (pos < len) advance();
      tokens.push({
        kind: 'string',
        value: source.slice(start, pos),
        start,
        end: pos,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Template literal
    if (ch === '`') {
      advance();
      while (pos < len && source[pos] !== '`') {
        if (source[pos] === '\\' && pos + 1 < len) advance();
        advance();
      }
      if (pos < len) advance();
      tokens.push({
        kind: 'template',
        value: source.slice(start, pos),
        start,
        end: pos,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Number literal
    if (isDigit(ch) || (ch === '.' && isDigit(source[pos + 1] ?? ''))) {
      if (ch === '0' && (source[pos + 1] === 'x' || source[pos + 1] === 'X')) {
        advance();
        advance();
        while (pos < len && /[0-9a-fA-F_]/.test(source[pos])) advance();
      } else if (
        ch === '0' &&
        (source[pos + 1] === 'b' || source[pos + 1] === 'B')
      ) {
        advance();
        advance();
        while (pos < len && /[01_]/.test(source[pos])) advance();
      } else {
        while (pos < len && (isDigit(source[pos]) || source[pos] === '_'))
          advance();
        if (source[pos] === '.' && source[pos + 1] !== '.') {
          advance();
          while (pos < len && (isDigit(source[pos]) || source[pos] === '_'))
            advance();
        }
        if (source[pos] === 'e' || source[pos] === 'E') {
          advance();
          if (source[pos] === '+' || source[pos] === '-') advance();
          while (pos < len && (isDigit(source[pos]) || source[pos] === '_'))
            advance();
        }
      }
      if (source[pos] === 'n') advance();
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

    // Identifier / Keyword
    if (isIdentStart(ch)) {
      while (pos < len && isIdentPart(source[pos])) advance();
      const value = source.slice(start, pos);
      tokens.push({
        kind: TS_KEYWORDS.has(value) ? 'keyword' : 'ident',
        value,
        start,
        end: pos,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Multi-char operators
    let matchedOp = '';
    for (const op of MULTI_CHAR_OPS) {
      if (source.startsWith(op, pos)) {
        matchedOp = op;
        break;
      }
    }
    if (matchedOp) {
      for (let i = 0; i < matchedOp.length; i++) advance();
      tokens.push({
        kind: 'punct',
        value: matchedOp,
        start,
        end: pos,
        line: startLine,
        column: startCol,
      });
      continue;
    }

    // Single-char punctuation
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
    column: col,
  });

  return tokens;
}
