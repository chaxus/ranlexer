import { describe, expect, it } from 'vitest';
import { beautifyLatex, parseInlineMarkdown, parseMarkdown } from '@/markdown';

describe('ranlexer/markdown deterministic AST parser', () => {
  it('parses headings, tables with inline pipes, lists, code fences, and streaming unclosed fences', () => {
    const md = [
      '## 概要',
      '',
      '| 列1 | 列2 |',
      '| :--- | ---: |',
      '| `a|b` | **值** |',
      '',
      '- 第一项',
      '- 第二项',
      '',
      '```ts',
      'const n = 1;',
    ].join('\n');

    const blocks = parseMarkdown(md, { streaming: true });
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'table',
      'list',
      'code',
    ]);

    const table = blocks[1];
    if (table.type === 'table') {
      expect(table.headers).toEqual(['列1', '列2']);
      expect(table.rows).toEqual([['`a|b`', '**值**']]);
      expect(table.alignments).toEqual(['left', 'right']);
    }

    const code = blocks[3];
    if (code.type === 'code') {
      expect(code.lang).toBe('ts');
      expect(code.content).toBe('const n = 1;');
      expect(code.closed).toBe(false);
    }
  });

  it('distinguishes currency prices ($100) from inline LaTeX math ($x^2$) and parses balanced URLs', () => {
    const inlines = parseInlineMarkdown(
      'Price is $100 and formula $x^2 + \\alpha$ — see [Docs](https://en.wikipedia.org/wiki/Foo_(bar)) or https://chaxus.com。',
    );
    expect(inlines.some((n) => n.type === 'math' && n.text === 'x² + α')).toBe(
      true,
    );
    expect(
      inlines.some((n) => n.type === 'text' && n.text.includes('$100')),
    ).toBe(true);
    expect(
      inlines.some(
        (n) =>
          n.type === 'link' &&
          n.url === 'https://en.wikipedia.org/wiki/Foo_(bar)',
      ),
    ).toBe(true);
    expect(
      inlines.some((n) => n.type === 'link' && n.url === 'https://chaxus.com'),
    ).toBe(true);
  });

  it('beautifies LaTeX commands deterministically', () => {
    expect(beautifyLatex('\\frac{a}{b} + \\alpha^2 \\le \\infty')).toBe(
      '(a)/(b) + α² ≤ ∞',
    );
    expect(beautifyLatex('\\sqrt{x_1^2 + y_1^2}')).toBe('√(x₁² + y₁²)');
  });

  it('gracefully closes truncated streaming bold spans at EOF without leaking raw asterisks', () => {
    const inlines = parseInlineMarkdown('Intro **AI');
    expect(inlines).toEqual([
      { type: 'text', text: 'Intro ' },
      { type: 'strong', text: 'AI' },
    ]);
    // Standalone trailing `**` with no text after it stays plain text
    expect(parseInlineMarkdown('Intro **')).toEqual([
      { type: 'text', text: 'Intro **' },
    ]);
  });
});
