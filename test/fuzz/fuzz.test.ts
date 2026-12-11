import { describe, expect, it } from 'vitest';
import {
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  reflectWgsl,
  tokenizeWgsl,
} from '../../src/wgsl/index';
import {
  generateTs,
  parseTsWithRecovery,
  tokenizeTs,
} from '../../src/ts/index';

const ADVERSARIAL_INPUTS = [
  '',
  '   \n\t\r\n  ',
  '/* unclosed nested /* comment',
  '"unclosed string \\',
  "'unclosed single quote",
  '`unclosed template ${foo',
  '/unclosed-regex[abc',
  'struct { { { { ( ( ( < < <',
  'fn () -> @group() @binding() var<uniform>',
  '((((((((((((((((((((((a))))))))))))))))))))))',
  '<<<<<<<<<<<<<<<<<<<<<<',
  '>>>>>>>>>>>>>>>>>>>>>>',
  'class extends implements { private static async get }',
  'try { throw } catch (e: ) { switch (x) { case : default: break; continue; } } finally',
  'interface A<T extends B<C<D = E>>> { readonly x?: (a: number) => void; }',
  'const x = a < b && c > d; const y = fn<T>(1);',
  'smoothstep(1.0, 0.0, x); smoothstep(, , );',
  'array<array<array<f32, 4>, 4>, 4>',
  '0x 0b 1e+ 1.2.3.4 999999999999999999999999999999n',
  '\u0000\u0001\u0002 🚀 你好 @if(!((A || B) && C))',
];

function makeSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

const runExpectSuccessOrSyntaxError = (fn: () => void): void => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(SyntaxError);
  }
};

describe('fuzz & robustness: no hangs or infinite loops on malformed inputs', () => {
  it('handles adversarial WGSL inputs safely in tokenizer, parser, linter, reflector, and minifier', () => {
    for (const input of ADVERSARIAL_INPUTS) {
      runExpectSuccessOrSyntaxError(() => {
        const tokens = tokenizeWgsl(input, { includeComments: true });
        expect(Array.isArray(tokens)).toBe(true);
        const mod = parseWgsl(input);
        expect(mod).toBeDefined();
        expect(Array.isArray(lintWgsl(mod))).toBe(true);
        expect(reflectWgsl(mod)).toBeDefined();
        expect(typeof minifyWgsl(input)).toBe('string');
      });
    }
  });

  it('handles adversarial TypeScript inputs safely in tokenizer and recovery parser', () => {
    for (const input of ADVERSARIAL_INPUTS) {
      const tokens = tokenizeTs(input, { includeComments: true });
      expect(Array.isArray(tokens)).toBe(true);
      const res = parseTsWithRecovery(input);
      expect(res.program.type).toBe('Program');
      expect(typeof generateTs(res.program)).toBe('string');
    }
  });

  it('survives 150 deterministic pseudo-random token soups without hanging', () => {
    const rand = makeSeededRandom(42);
    const alphabet = [
      'struct',
      'fn',
      'let',
      'const',
      'class',
      'interface',
      'type',
      'if',
      'try',
      'catch',
      'switch',
      'case',
      'return',
      'array',
      'vec3f',
      'f32',
      'number',
      '{',
      '}',
      '(',
      ')',
      '[',
      ']',
      '<',
      '>',
      ':',
      ';',
      ',',
      '.',
      '=',
      '=>',
      '/',
      '/*',
      '*/',
      '//',
      '"a"',
      '1.5',
      '@group(0)',
      'x',
      '\n',
    ];

    for (let i = 0; i < 150; i++) {
      const len = 5 + Math.floor(rand() * 30);
      let src = '';
      for (let j = 0; j < len; j++) {
        src += `${alphabet[Math.floor(rand() * alphabet.length)]} `;
      }
      runExpectSuccessOrSyntaxError(() => {
        tokenizeWgsl(src);
        parseWgsl(src);
        minifyWgsl(src);
      });
      tokenizeTs(src);
      parseTsWithRecovery(src);
    }
    expect(true).toBe(true);
  });
});
