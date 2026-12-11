import { describe, expect, it } from 'vitest';
import { walk } from '../../src/utils/walk';
import { parseTs } from '../../src/ts/index';

describe('walk (re-entrant AST traversal)', () => {
  it('supports nested re-entrant walk() calls without corrupting outer abort/skip state', () => {
    const ast = parseTs('const a: number = 1; const b: number = 2;');
    const outerVisited: string[] = [];
    const innerVisited: string[] = [];

    walk(ast, {
      enter(node) {
        if (node.type === 'Identifier') {
          const name = String((node as { name?: string }).name);
          outerVisited.push(name);
          if (name === 'a') {
            walk(ast, {
              enter(inner) {
                if (inner.type === 'Identifier') {
                  innerVisited.push(String((inner as { name?: string }).name));
                  this.abort();
                }
              },
            });
          }
        }
      },
    });

    expect(innerVisited).toEqual(['a']);
    expect(outerVisited).toEqual(['a', 'b']);
  });

  it('supports this.skip() and visits optional fields on subsequent nodes of the same type', () => {
    const ast = parseTs(
      'if (a) { const x = 1; } if (b) { const y = 2; } else { const z = 3; }',
    );
    const idents: string[] = [];

    walk(ast, {
      enter(node) {
        if (node.type === 'Identifier') {
          idents.push(String((node as { name?: string }).name));
        }
      },
    });

    // Ensures `alternate` on the second IfStatement is visited even though the first had `alternate: null`
    expect(idents).toContain('z');

    const skipped: string[] = [];
    walk(ast, {
      enter(node) {
        if (node.type === 'BlockStatement') {
          this.skip();
          return;
        }
        if (node.type === 'Identifier') {
          skipped.push(String((node as { name?: string }).name));
        }
      },
    });
    expect(skipped).toEqual(['a', 'b']);
  });
});
