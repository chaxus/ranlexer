import { tokenizeTs } from '../ts/tokenizer';

export type CodeTokenKind =
  'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'punct';

export interface CodeToken {
  kind: CodeTokenKind;
  text: string;
}

const GENERIC_KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'def',
  'default',
  'defer',
  'delete',
  'do',
  'elif',
  'else',
  'enum',
  'except',
  'export',
  'extends',
  'false',
  'finally',
  'fn',
  'for',
  'from',
  'func',
  'function',
  'go',
  'if',
  'impl',
  'import',
  'in',
  'interface',
  'is',
  'lambda',
  'let',
  'loop',
  'match',
  'mod',
  'mut',
  'new',
  'nil',
  'none',
  'None',
  'not',
  'null',
  'or',
  'and',
  'package',
  'pass',
  'private',
  'protected',
  'pub',
  'public',
  'raise',
  'readonly',
  'return',
  'self',
  'Self',
  'static',
  'struct',
  'super',
  'switch',
  'this',
  'throw',
  'trait',
  'true',
  'True',
  'False',
  'try',
  'type',
  'typeof',
  'undefined',
  'unsafe',
  'use',
  'var',
  'void',
  'where',
  'while',
  'with',
  'yield',
  'select',
  'SELECT',
  'from',
  'FROM',
  'WHERE',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'CREATE',
  'TABLE',
  'JOIN',
  'LEFT',
  'RIGHT',
  'ON',
  'GROUP',
  'ORDER',
  'BY',
  'LIMIT',
  'AS',
  'AND',
  'OR',
  'NOT',
  'NULL',
  'echo',
  'fi',
  'then',
  'done',
  'esac',
  'local',
  'shift',
]);

const BUILTIN_TYPES = new Set([
  'Array',
  'Boolean',
  'Date',
  'Error',
  'Map',
  'Number',
  'Object',
  'Promise',
  'Record',
  'RegExp',
  'Set',
  'String',
  'Symbol',
  'WeakMap',
  'WeakSet',
  'string',
  'number',
  'boolean',
  'any',
  'unknown',
  'never',
  'bigint',
  'Option',
  'Result',
  'Vec',
  'Box',
  'Arc',
  'Rc',
  'usize',
  'isize',
  'i8',
  'i16',
  'i32',
  'i64',
  'u8',
  'u16',
  'u32',
  'u64',
  'f32',
  'f64',
  'bool',
  'int',
  'float',
  'str',
  'list',
  'dict',
  'tuple',
  'set',
  'bytes',
  'vec2',
  'vec3',
  'vec4',
  'mat4x4',
]);

function isIdentStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
}

function isIdentChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return isIdentStart(ch) || (c >= 48 && c <= 57);
}

function isDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isHexDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 48 && c <= 57) ||
    (c >= 65 && c <= 70) ||
    (c >= 97 && c <= 102) ||
    c === 95
  );
}

function isPascalCase(word: string): boolean {
  if (word.length < 2) return false;
  const first = word.charCodeAt(0);
  if (first < 65 || first > 90) return false;
  for (let i = 1; i < word.length; i++) {
    const c = word.charCodeAt(i);
    if (c >= 97 && c <= 122) return true;
  }
  return false;
}

function isTsLike(lang: string): boolean {
  const l = lang.trim().toLowerCase();
  return (
    l === 'ts' ||
    l === 'tsx' ||
    l === 'typescript' ||
    l === 'js' ||
    l === 'jsx' ||
    l === 'javascript' ||
    l === 'mjs' ||
    l === 'cjs'
  );
}

function isHashCommentLang(lang: string): boolean {
  const l = lang.trim().toLowerCase();
  return (
    l === 'py' ||
    l === 'python' ||
    l === 'sh' ||
    l === 'bash' ||
    l === 'zsh' ||
    l === 'shell' ||
    l === 'yaml' ||
    l === 'yml' ||
    l === 'toml' ||
    l === 'rb' ||
    l === 'ruby'
  );
}

/**
 * Tokenizes a single line or block of code using `ranlexer`'s native TS lexer
 * for TS/JS, and a deterministic O(n) character state machine for other languages.
 */
export function tokenizeCode(code: string, lang = ''): CodeToken[] {
  if (!code) return [];

  if (isTsLike(lang)) {
    try {
      const tsTokens = tokenizeTs(code, { includeComments: true });
      const out: CodeToken[] = [];
      let cursor = 0;
      for (const tok of tsTokens) {
        if (tok.kind === 'eof') break;
        if (tok.start > cursor) {
          out.push({ kind: 'plain', text: code.slice(cursor, tok.start) });
        }
        const text = code.slice(tok.start, tok.end);
        let kind: CodeTokenKind = 'plain';
        if (tok.kind === 'keyword') kind = 'keyword';
        else if (
          tok.kind === 'string' ||
          tok.kind === 'template' ||
          tok.kind === 'regex'
        )
          kind = 'string';
        else if (tok.kind === 'comment') kind = 'comment';
        else if (tok.kind === 'number') kind = 'number';
        else if (tok.kind === 'punct') kind = 'punct';
        else if (tok.kind === 'ident') {
          kind =
            BUILTIN_TYPES.has(text) || isPascalCase(text) ? 'type' : 'plain';
        }
        out.push({ kind, text });
        cursor = tok.end;
      }
      if (cursor < code.length) {
        out.push({ kind: 'plain', text: code.slice(cursor) });
      }
      return out;
    } catch {
      // Fall through to generic scanner on malformed partial streaming TS
    }
  }

  return tokenizeGeneric(code, lang);
}

function tokenizeGeneric(code: string, lang: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const allowHashComment = isHashCommentLang(lang) || lang.trim() === '';
  const isSql = lang.trim().toLowerCase() === 'sql';
  let i = 0;

  const push = (kind: CodeTokenKind, text: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === kind) {
      prev.text += text;
    } else {
      tokens.push({ kind, text });
    }
  };

  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    // Line comments: //, # (for py/sh/yaml/toml), -- (for sql)
    if (
      (ch === '/' && next === '/') ||
      (allowHashComment && ch === '#') ||
      (isSql && ch === '-' && next === '-')
    ) {
      const nl = code.indexOf('\n', i);
      const end = nl === -1 ? code.length : nl;
      push('comment', code.slice(i, end));
      i = end;
      continue;
    }

    // Block comments: /* ... */
    if (ch === '/' && next === '*') {
      const close = code.indexOf('*/', i + 2);
      const end = close === -1 ? code.length : close + 2;
      push('comment', code.slice(i, end));
      i = end;
      continue;
    }

    // String literals: "...", '...', `...`
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < code.length) {
        if (code[j] === '\\') {
          j += 2;
          continue;
        }
        if (code[j] === ch) {
          j++;
          break;
        }
        if (ch !== '`' && code[j] === '\n') break;
        j++;
      }
      push('string', code.slice(i, j));
      i = j;
      continue;
    }

    // Numbers (decimal, hex 0x..., floats)
    if (isDigit(ch)) {
      let j = i + 1;
      if (ch === '0' && (code[j] === 'x' || code[j] === 'X')) {
        j++;
        while (j < code.length && isHexDigit(code[j])) j++;
      } else {
        while (
          j < code.length &&
          (isDigit(code[j]) || code[j] === '.' || code[j] === '_')
        )
          j++;
      }
      push('number', code.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers, keywords, and types
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < code.length && isIdentChar(code[j])) j++;
      const word = code.slice(i, j);
      if (GENERIC_KEYWORDS.has(word)) push('keyword', word);
      else if (BUILTIN_TYPES.has(word) || isPascalCase(word))
        push('type', word);
      else push('plain', word);
      i = j;
      continue;
    }

    // Whitespace vs punctuation
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      push('plain', ch);
    } else {
      push('punct', ch);
    }
    i++;
  }

  return tokens;
}
