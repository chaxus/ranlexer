# 2026-12-24 — Streaming Markdown AST (`ranlexer/markdown`) & Deterministic Stream Scanners (`ranlexer/stream`)

## 1. Context

AI assistants, local LLM workbenches, and MCP runtimes routinely need to parse streaming Markdown, sanitize leaked XML/HTML tags (`<tool_call>`, `<think>`, `<script>`), extract JSON payloads from noisy log/Markdown output, and syntax-highlight multi-language code blocks. Regular expressions fail systematically on these Type-2 (context-free) grammars: greedy `/\[[\s\S]*\]/` breaks whenever titles or logs contain brackets, tag-stripping regexes corrupt `<tool_call>` examples inside Markdown code fences, and multi-pass Markdown regexes misfire on currency (`$100`), escaped pipes inside inline code, or unclosed streaming fences.

Starting state: `ranlexer@0.2.0` exported `ranlexer/ts` and `ranlexer/wgsl` with 19 Vitest files (157 tests).

## 2. Thinking and evaluation

| Option                                                                          | Decision   | Reason                                                                                                                            |
| ------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Keep ad-hoc regexes in downstream apps                                          | Rejected   | Fragile on nested structures, backtracking risk, duplicated across apps.                                                          |
| Pull heavy external Markdown + Shiki/WASM deps                                  | Rejected   | Breaks `ranlexer`'s pure-TS (~10 kB gzip, zero-WASM) footprint and hurts native/QuickJS startup.                                  |
| Add zero-dependency `ranlexer/markdown` & `ranlexer/stream` O(n) state machines | **Chosen** | Linear-time deterministic scanners, zero regex backtracking, reuses `ranlexer/ts` native tokenizer, ~3.3–4.0 kB gzip per subpath. |

## 3. Approach

- **`src/stream/` (`ranlexer/stream`, 3.99 kB gzip)**:
  - `tags.ts`: Fenced-aware O(n) tag scanner (`stripTags`, `extractTags`, `decodeHtmlEntities`, `stripHtmlToText`) tracking fenced code blocks (` ``` ` / `~~~`) and inline backtick runs so tags inside code examples are preserved while unclosed/partial streaming tags at EOF are cleanly stripped.
  - `json.ts`: Balanced JSON scanner (`extractJsonValues`, `extractJsonArray`, `extractJsonObject`) tracking `inString`, `escaped`, and `{}`/`[]` depth, plus automatic unwrapping of double-encoded JSON strings.
  - `code.ts`: `tokenizeCode(code, lang)` delegating TS/JS/TSX/JSX to `ranlexer`'s native `tokenizeTs` and using a deterministic O(n) character state machine for Python, Rust, Go, Shell, SQL, JSON, and CSS.
- **`src/markdown/` (`ranlexer/markdown`, 3.33 kB gzip)**:
  - `ast.ts`: Typed `MarkdownBlock` and `MarkdownInline` AST definitions.
  - `inline.ts`: Single-pass inline scanner (`parseInlineMarkdown`) + deterministic LaTeX-to-Unicode beautifier (`beautifyLatex`) distinguishing currency (`$100`) from inline math (`$x^2$`) and supporting balanced parentheses in link URLs.
  - `parser.ts`: Line-oriented block scanner (`parseMarkdown`) for fenced code blocks (including streaming unclosed fences), display math (`$$...$$`), GFM tables (respecting `\|` and inline code pipes), headings, blockquotes, lists, and horizontal rules.
- **Packaging & tests**:
  - Exposed `./markdown` and `./stream` in `package.json` and `vite.config.ts`.
  - Added `test/stream/stream.test.ts` (6 tests) and `test/markdown/markdown.test.ts` (3 tests).

## 4. Problems and fixes

- **Hex digit helper in `src/stream/code.ts`**: Initially used a single character-class regex `/[0-9a-fA-F_]/` while scanning `0x...` literals; replaced with a pure ASCII code-point `isHexDigit()` helper so both new subpaths remain 100% zero-regex.

## 5. Verification

- `npm run format` → passed
- `npm run test` → **21 test files, 166/166 tests passed** (769ms)
- `npm run lint` (`oxlint` + `prettier --check`) → **0 errors, 0 warnings**
- `npm run build && npm run build:playground` → **passed** (`dist/markdown.js` 3.33 kB gzip, `dist/stream.js` 3.99 kB gzip)

## 6. Leftovers

- Publish `v0.3.0` via tag/OIDC release workflow when ready to consume `./markdown` and `./stream` from npm directly.
- Optional future enhancement: add interactive `Markdown` & `Stream Scanner` tabs to the web Playground.
