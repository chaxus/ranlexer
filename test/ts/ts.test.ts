import { describe, expect, it } from 'vitest';
import {
  generateTs,
  parseTs,
  parseTsWithRecovery,
  stripTypes,
  t,
  tokenizeTs,
} from '../../src/ts/index';

describe('ranlexer/ts tokenizer, parser, codegen, and type stripping', () => {
  it('tokenizes TypeScript syntax including comments and multi-char operators', () => {
    const tokens = tokenizeTs('const x: number = a?.b ?? 1_000; // note', {
      includeComments: true,
    });
    expect(tokens.some((tok) => tok.kind === 'comment')).toBe(true);
    expect(tokens.some((tok) => tok.value === '?.')).toBe(true);
    expect(tokens.some((tok) => tok.value === '??')).toBe(true);
    expect(tokens.some((tok) => tok.value === '1_000')).toBe(true);
  });

  it('parses interfaces, type aliases, enums, generics, and type assertions into TSESTree AST', () => {
    const src = `
      import type { Foo } from './foo';
      import { bar, type Baz } from './bar';

      export interface Point<T = number> {
        readonly x: T;
        y?: number;
      }

      export type Axis = 'x' | 'y';

      export enum Mode {
        Fast = 0,
        Accurate = 1,
      }

      export function clamp<T extends number>(x: T, lo: number = 0): number {
        const v: number = x as number;
        return v < lo ? lo : v;
      }

      export const pick = <T>(arr: T[], idx: number): T => arr[idx]!;
      const called = clamp<number>(5, 1);
    `;

    const ast = parseTs(src);
    expect(ast.type).toBe('Program');
    expect(ast.body.length).toBe(8);
    expect(ast.body[0]?.type).toBe('ImportDeclaration');
    expect(ast.body[2]?.type).toBe('ExportNamedDeclaration');

    const formatted = generateTs(ast);
    expect(formatted).toContain("import type { Foo } from './foo';");
    expect(formatted).toContain("import { bar, type Baz } from './bar';");
    expect(formatted).toContain('export interface Point<T = number>');
    expect(formatted).toContain("export type Axis = 'x' | 'y';");
    expect(formatted).toContain('export enum Mode');
    expect(formatted).toContain(
      'export function clamp<T extends number>(x: T, lo: number = 0): number',
    );
    expect(formatted).toContain('const called = clamp<number>(5, 1);');
  });

  it('strips all TypeScript-only syntax into clean executable JavaScript', () => {
    const src = `
      import type { Matrix4 } from './math';
      import { clamp, type Range } from './utils';

      export interface Vec3 {
        readonly x: number;
        readonly y: number;
      }

      export type Axis = 'x' | 'y';

      declare const GLOBAL_FLAG: boolean;

      export enum Space {
        Local = 0,
        World = 1,
      }

      export function scale(v: Vec3, k: number = 2): Vec3 {
        const s: number = clamp<number>(k, 0, 10) as number;
        return { x: v.x * s, y: v.y * s } satisfies Vec3;
      }

      export const getX = (v: Vec3): number => v.x!;
    `;

    const js = stripTypes(src);
    expect(js).not.toContain('Matrix4');
    expect(js).not.toContain('type Range');
    expect(js).toContain("import { clamp } from './utils';");
    expect(js).not.toContain('interface Vec3');
    expect(js).not.toContain('type Axis');
    expect(js).not.toContain('GLOBAL_FLAG');
    expect(js).toContain('export const Space = { Local: 0, World: 1 };');
    expect(js).toContain('export function scale(v, k = 2)');
    expect(js).toContain('const s = clamp(k, 0, 10);');
    expect(js).toContain('return { x: v.x * s, y: v.y * s };');
    expect(js).toContain('export const getX = (v) => v.x;');
  });

  it('constructs safe TypeScript AST via t.* factory and sanitizes invalid identifiers', () => {
    const program = t.program([
      t.exportNamed(
        t.varDecl('const', 'bad-name; inject()', t.lit('hello'), {
          typeNode: t.kwType('string'),
        }),
      ),
    ]);
    const out = generateTs(program);
    expect(out).toBe('export const badName__inject__: string = "hello";\n');
  });

  it('parses and strips class, try/catch/finally, switch, throw, and regex literals', () => {
    const src = `
      export class Matcher implements Runner {
        private readonly pattern: RegExp = /^[a-z]+$/gi;
        public test(input: string): boolean {
          try {
            switch (input) {
              case '':
                throw new Error('empty');
              default:
                return this.pattern.test(input);
            }
          } catch (e: unknown) {
            return false;
          } finally {
            return true;
          }
        }
      }
    `;
    const js = stripTypes(src);
    expect(js).toContain('export class Matcher {');
    expect(js).not.toContain('implements Runner');
    expect(js).not.toContain('private');
    expect(js).not.toContain('readonly');
    expect(js).toContain('pattern = /^[a-z]+$/gi;');
    expect(js).toContain('test(input) {');
    expect(js).toContain('} catch (e) {');
    expect(js).toContain('} finally {');
  });

  it('recovers from syntax errors and still returns partial AST + structured diagnostics', () => {
    const src = `
      const ok1: number = 1;
      const broken = ;
      export const ok2: string = 'alive';
    `;
    const { program, errors } = parseTsWithRecovery(src);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]!.line).toBe(3);
    expect(program.body.length).toBeGreaterThanOrEqual(2);
  });
});
