import { describe, expect, it } from 'vitest';
import {
  decodeHtmlEntities,
  extractJsonArray,
  extractJsonObject,
  extractJsonValues,
  extractTags,
  stripHtmlToText,
  stripTags,
  tokenizeCode,
} from '@/stream';

describe('ranlexer/stream deterministic scanners', () => {
  it('strips leaked XML tool calls while preserving tags inside Markdown code fences', () => {
    const src = [
      'Here is an example:',
      '```xml',
      '<tool_call><function=demo></function></tool_call>',
      '```',
      '',
      '<tool_call><function=web_search><parameter=query>news</parameter></function></tool_call>',
      'Final answer.',
    ].join('\n');

    const cleaned = stripTags(src, ['tool_call', 'function']);
    expect(cleaned).toContain(
      '```xml\n<tool_call><function=demo></function></tool_call>\n```',
    );
    expect(cleaned).toContain('Final answer.');
    expect(cleaned).not.toContain('web_search');
  });

  it('hides unclosed and partial streaming tag prefixes at EOF', () => {
    expect(
      stripTags('Summary text\n<tool_call><function=web_search>', [
        'tool_call',
      ]).trim(),
    ).toBe('Summary text');
    expect(stripTags('Streaming <tool_', ['tool_call']).trim()).toBe(
      'Streaming',
    );
    expect(stripTags('Comparison: a < b', ['tool_call'])).toBe(
      'Comparison: a < b',
    );
  });

  it('extracts tags cleanly and preserves non-tag prose', () => {
    const res = extractTags('Before <think>secret thought</think> After', [
      'think',
    ]);
    expect(res.extracted).toEqual([
      { tag: 'think', attrs: '', body: 'secret thought', closed: true },
    ]);
    expect(res.text.trim()).toBe('Before  After');
  });

  it('converts HTML to plain text without regex backtracking', () => {
    const html =
      '<html><head><style>.a{color:red}</style><script>alert(1)</script></head>' +
      '<body><!-- hidden --><h1>Hello &amp; Welcome</h1><p>Price &lt; $100&#39;s</p></body></html>';
    expect(stripHtmlToText(html)).toBe("Hello & Welcome Price < $100's");
    expect(decodeHtmlEntities('A&nbsp;&quot;B&quot;&#x27;C')).toBe('A "B"\'C');
  });

  it('extracts balanced JSON arrays/objects even when logs contain [INFO] or brackets in strings', () => {
    const messy =
      '[INFO] page loaded\n```json\n[{"title":"[2026] News","url":"https://example.com","snippet":"a [b] c"}]\n```\n[DONE]';
    const arr = extractJsonArray<{ title: string; url: string }>(messy);
    expect(arr).toHaveLength(1);
    expect(arr?.[0].title).toBe('[2026] News');
    expect(arr?.[0].url).toBe('https://example.com');

    const doubleEncoded = `Result: ${JSON.stringify(JSON.stringify([{ title: 'Bing', url: 'https://bing.example' }]))}`;
    const arr2 = extractJsonArray<{ title: string }>(doubleEncoded);
    expect(arr2?.[0].title).toBe('Bing');

    const obj = extractJsonObject<{ ok: boolean }>(
      'prefix {"ok": true, "msg": "}"} suffix',
    );
    expect(obj?.ok).toBe(true);
    expect(extractJsonValues('no json [here]').length).toBe(0);
  });

  it('tokenizes TypeScript via ranlexer native lexer and Python via deterministic scanner', () => {
    const tsToks = tokenizeCode('const x: number = 42; // hi', 'ts');
    expect(tsToks.some((t) => t.kind === 'keyword' && t.text === 'const')).toBe(
      true,
    );
    expect(tsToks.some((t) => t.kind === 'number' && t.text === '42')).toBe(
      true,
    );
    expect(tsToks.some((t) => t.kind === 'comment' && t.text === '// hi')).toBe(
      true,
    );
    expect(tsToks.map((t) => t.text).join('')).toBe(
      'const x: number = 42; // hi',
    );

    const pyToks = tokenizeCode('def f(x): # note\n  return "a\\"b"', 'python');
    expect(pyToks.some((t) => t.kind === 'keyword' && t.text === 'def')).toBe(
      true,
    );
    expect(
      pyToks.some((t) => t.kind === 'comment' && t.text === '# note'),
    ).toBe(true);
    expect(
      pyToks.some((t) => t.kind === 'string' && t.text === '"a\\"b"'),
    ).toBe(true);
    expect(pyToks.map((t) => t.text).join('')).toBe(
      'def f(x): # note\n  return "a\\"b"',
    );
  });
});
