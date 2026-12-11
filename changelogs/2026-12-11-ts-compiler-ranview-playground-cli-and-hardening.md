# 2026-12-11 — TypeScript Compiler, `@alixex/ranview` + `ranui` Multi-Device Playground, WGSL Hardening, CLI & Benchmarks

## 1. Context

Starting from `v0.1.0` (`139bc5c`), `ranlexer` had a working WGSL/WESL toolkit and an initial vanilla-DOM Playground, but several engineering gaps limited adoption and quality:

- The Playground had only a single `<= 840px` breakpoint, lacked mobile single-pane navigation, crushed the 16-byte struct ruler on phone widths, used raw HTML elements/hardcoded CSS instead of `ranui` components and tokens, and lacked syntax highlighting.
- `generateWgslDts` (and newly added Uniform Buffer packer codegen) relied on raw string concatenation rather than a structured AST.
- `ranlexer` had no TypeScript parser/codegen/type-stripping engine, and its 2023 JS modules carried legacy debt (`node:repl` unused import in `RanString`, non-reentrant `walk()`, 380-line `TOKENS_GENERATOR` boilerplate, Windows `createDir` path bug, and Node-only `build()` bundled into the root entry).
- CI was failing due to stalled `macos-latest` runners, missing `setup-node`, and missing Cloudflare secrets in `deploy.yml`.

## 2. Thinking and Evaluation

| Decision                                                             | Options Considered                                                                                                                                                                    | Outcome       | Rationale                                                                                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Playground UI architecture                                           | (A) Keep vanilla DOM + media queries; (B) Rebuild with `@alixex/ranview` + `ranui` components (`<r-tabs>`, `<r-card>`, `<r-button>`, `<r-select>`, `<r-checkbox>`) + `--ran-*` tokens | **Chosen: B** | Fine-grained signals avoid full `innerHTML` rebuilds; `ranui` provides accessible sliding tabs, cards, and consistent light/dark tokens across desktop, tablet, and mobile.                    |
| TypeScript code generation (`generateWgslDts`, `generateWgslPacker`) | (A) Keep string concatenation; (B) Lightweight `CodeWriter`; (C) Build a zero-dependency `ranlexer/ts` TSESTree AST + parser + codegen + type stripper                                | **Chosen: C** | Eliminates injection/escaping risks via `t.*` factory + `makeLegalIdentifier`, expands `ranlexer` into a 3-language (WGSL/WESL + TS + JS) toolkit, and enables dogfooding our own AST printer. |
| Root entry vs Node bundler                                           | (A) Keep `build()` in root `index.ts`; (B) Isolate Node bundler into `ranlexer/bundler`                                                                                               | **Chosen: B** | Makes root `ranlexer` 100% browser-safe (zero `node:*` imports) and cuts `dist/index.js` size by 66% (`85.5 kB` → `28.8 kB`, `3.77 kB` gzip).                                                  |
| Syntax highlighting in Playground                                    | (A) Pull CodeMirror/Monaco (~200+ kB); (B) Zero-dependency synchronized `<pre>` overlay driven by `tokenizeWgsl` / `tokenizeTs`                                                       | **Chosen: B** | Keeps Playground lightweight, theme-aware via `--ran-*` tokens, and showcases `ranlexer`'s own tokenizers live.                                                                                |

## 3. Approach

### TypeScript Compiler (`ranlexer/ts`)

- [src/ts/ast.ts](../src/ts/ast.ts): TSESTree AST definitions + safe factory builders (`t.*`) backed by `makeLegalIdentifier`.
- [src/ts/tokenizer.ts](../src/ts/tokenizer.ts): Zero-dependency TS tokenizer supporting comments, template literals, regex literals, numeric separators, and multi-char operators.
- [src/ts/parser.ts](../src/ts/parser.ts): Recursive-descent TS parser with speculative lookahead for generics (`fn<T>(x)` vs `<`) and arrow functions, supporting `interface`, `type`, `enum`, `class`, `try/catch/finally`, `switch`, `throw`, `declare`, `import/export type`, `as`, `satisfies`, `!`, and `parseTsWithRecovery()` for multi-diagnostic recovery.
- [src/ts/codegen.ts](../src/ts/codegen.ts): Indentation-aware AST printer (`generateTs`) and type stripper (`stripTypes`).

### WGSL / WESL Hardening & CLI

- [src/wgsl/reflect.ts](../src/wgsl/reflect.ts): Added `generateWgslPacker(reflection)` (W3C Table 15.4.1 `DataView` Uniform Buffer writer including `mat3x3f` 16-byte column stride and nested structs) and refactored both `generateWgslDts` and `generateWgslPacker` to emit via `t.*` + `generateTs`.
- [src/wgsl/lint.ts](../src/wgsl/lint.ts): Added `uniform-array-stride-16` (W3C WGSL §13.3.1 uniform array stride validation) and `no-duplicate-entry-point`.
- [src/cli.ts](../src/cli.ts): Added zero-dependency `ranlexer` CLI (`lint`, `reflect [--dts|--packer|--json]`, `minify`, `strip`) wired to `package.json` `"bin"`.

### Multi-Device Playground (`playground/`)

- [playground/index.html](../playground/index.html), [playground/main.ts](../playground/main.ts), [playground/style.css](../playground/style.css), [playground/presets.ts](../playground/presets.ts):
  - Declarative `@alixex/ranview` + `ranui` UI with `100dvh`, `viewport-fit=cover`, and `env(safe-area-inset-*)`.
  - Desktop side-by-side split, tablet stacked split with touch/keyboard horizontal resizer, and mobile single-pane (`Editor` / `Output`) switcher with auto-switch on source jump.
  - Scrollable 16-byte struct ruler (`.ruler-scroll`), Uniform Buffer Writer card with one-click copy, TypeScript mode (`Strip Types (JS)`, `AST`, `Format (TS)`, `Tokens`), zero-dependency syntax highlighting overlay, and error-line gutter indicators.

### Legacy Cleanup, Fuzzing & Benchmarks

- [src/utils/betterString.ts](../src/utils/betterString.ts): Removed unused `node:repl` import.
- [src/utils/walk.ts](../src/utils/walk.ts): Rewritten as a re-entrant AST walker without module-level state or first-node `childKeys` caching bugs.
- [src/parser/Tokenizer.ts](../src/parser/Tokenizer.ts): Replaced 380 lines of `TOKENS_GENERATOR` boilerplate with typed `makeToken` / `fixedToken`.
- [src/index.ts](../src/index.ts): Fixed Windows `createDir` bug by using `fs.promises.mkdir(dirname(filePath), { recursive: true })`.
- [test/fuzz/fuzz.test.ts](../test/fuzz/fuzz.test.ts) & [bench/run.mjs](../bench/run.mjs): Added deterministic fuzz tests (adversarial inputs + 150 token-soup cases) and production-bundle throughput benchmarks.

## 4. Problems and Fixes

- **`r-tab` key attribute mismatch**: Reading `ranui`'s `tab` bundle revealed `<r-tab>` reads `r-key` (not `key`) and observes `label` mutations via `MutationObserver`. Updated all `<r-tab>` bindings accordingly.
- **Hidden Windows bundler failure**: Removing swallowed `try/catch` in `test/build/build.test.ts` exposed a 2023 bug in `src/index.ts` where `createDir` used `path.lastIndexOf('/')`, failing with `ENOENT` on Windows backslashes. Fixed with `fs.promises.mkdir(dirname(filePath), { recursive: true })`.
- **CI `cache: pnpm` failure**: `actions/setup-node` with `cache: pnpm` requires a tracked `pnpm-lock.yaml`, which is gitignored. Removed `cache: pnpm` and dropped stalled `macos-latest` runners; added credential guard in `deploy.yml`.
- **Fuzz test caught live highlight crash**: Unterminated `/*` comments in WGSL intentionally throw `SyntaxError` in `tokenizeWgsl`. Wrapped Playground's `renderHighlightedSource` WGSL tokenization in `try/catch` so typing an unclosed comment never disrupts editing.

## 5. Verification

- `npx oxlint .`: **0 errors, 0 warnings** across 74 files.
- `npx vitest run`: **19 test files, 157 tests passed** (Ubuntu Node 20/22 + Windows Node 22 CI all green).
- `pnpm run build && pnpm run build:playground`: ESM + CJS + `.d.ts` + CLI (`dist/cli.js`, 1.02 kB gzip) + Playground all built cleanly; `npm pack --dry-run` verified 66 files (`101.3 kB` tarball).
- `node bench/run.mjs` (9.3 KB WGSL, 8.3 KB TS, 200 iterations on built `dist/`):

| Benchmark                    | Avg Time | Throughput |
| ---------------------------- | -------- | ---------- |
| WGSL `tokenizeWgsl`          | 0.375 ms | 24.1 MB/s  |
| WGSL `parseWgsl`             | 0.413 ms | 21.9 MB/s  |
| WGSL `reflectWgsl`           | 0.042 ms | 214.7 MB/s |
| WGSL `lintWgsl`              | 0.070 ms | 130.0 MB/s |
| WGSL `minifyWgsl`            | 0.356 ms | 25.5 MB/s  |
| WGSL `generateWgslDts` (AST) | 0.261 ms | 34.7 MB/s  |
| WGSL `generateWgslPacker`    | 0.475 ms | 19.1 MB/s  |
| TS `tokenizeTs`              | 0.349 ms | 23.3 MB/s  |
| TS `parseTs`                 | 0.718 ms | 11.3 MB/s  |
| TS `generateTs`              | 0.062 ms | 131.8 MB/s |
| TS `stripTypes` (end-to-end) | 0.705 ms | 11.5 MB/s  |

## 6. Leftovers

- `ranlexer/ts` does not yet cover JSX/TSX, destructuring patterns, conditional/mapped types, or SourceMap emission.
- Legacy 2023 JS `Parser`/`Generate` (`src/parser/`, `src/generate/`) still coexist alongside `src/ts/` for backward compatibility with existing tests; consolidating onto one engine is a candidate for `v0.3.0`.
- Publish `ranlexer@0.2.0` to npm via `npm login && npm publish` (local npm session was unauthenticated).
