# 2026-12-08 — Add `ranlexer/wgsl` (WGSL/WESL Parser, WESL Linker/DCE, Struct Reflector, Linter, `wesl-plugin` Extension) & `ranlexer/vite-wgsl` (`v0.1.0`)

## 1. Context

WebGPU / WGSL frontend tooling in npm is fragmented: `wesl-plugin` provides modular linking but lacks production struct layout reflection, `.d.ts` generation, static footgun linting, and minification; standalone minifiers and validators have small ecosystems or require native binaries. `ranlexer` (`v0.0.10`) already serves as a lightweight JS AST parser/generator/bundler with `magic-string` as its only runtime dependency. Extending it with clean subpath exports (`ranlexer/wgsl` and `ranlexer/vite-wgsl`) delivers zero-dependency WGSL/WESL tooling without affecting existing JS users.

## 2. Thinking and Evaluation

| Option                                                                                                                           | Decision     | Reason                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add WGSL parser/reflector/linter as subpath `ranlexer/wgsl` + `ranlexer/vite-wgsl`                                               | **Chosen**   | Zero breaking changes to root JS API; `src/wgsl/*` has zero `node:fs` imports so it runs in both Node and browsers                                |
| Build full WGSL type-checker & uniformity compiler from scratch                                                                  | **Rejected** | Reimplements half of Chrome Tint / Firefox Naga with high spec-tracking maintenance cost; keep semantic compilation pluggable via `validate` hook |
| Align modular shader syntax to WESL (`import package::...;`, `@if(...)`, `wesl.toml`) + provide official `wesl-plugin` Extension | **Chosen**   | Avoids inventing a proprietary `#include` syntax and composes cleanly with `wesl-plugin/vite` via `ranlexerReflectExtension()`                    |
| Use regex `.replace()` for stripping `@if(...)` and renaming `as alias`                                                          | **Rejected** | Fails on nested `@if((A && B))` and can corrupt comments mentioning the same identifier; replaced with exact AST/token spans via `MagicString`    |

## 3. Approach

- **`ranlexer/wgsl` (`src/wgsl/`)**:
  - `ast.ts`: strongly typed WGSL/WESL AST, reflection, and diagnostic interfaces.
  - `tokenizer.ts`: spec-compliant WGSL lexer supporting nested `/* /* ... */ */` block comments, line comments, hex/decimal/float numeric literals with `i`/`u`/`f`/`h` suffixes, multi-char operators, and exact `line`/`column` tracking.
  - `parser.ts`: recursive-descent parser covering directives (`enable`/`requires`/`diagnostic`), WESL `import` statements, `@attr(...)` lists, `struct`, `alias`, `const`/`override`/`var<addr, access>`, `const_assert`, `fn` (extracting local declarations and call sites), and nested template closing `>>` disambiguation.
  - `reflect.ts`: W3C WGSL Table 15.4.1 alignment/size/offset/stride calculator (scalars, vectors, matrices, shorthand aliases, constant-sized & runtime-sized arrays, nested structs, `@align`/`@size` overrides), `@group`/`@binding` & entry-point extraction, and `generateWgslDts()`.
  - `minify.ts`: lossless token-stream WGSL minifier (zero regexes) preserving adjacent operator boundaries (`- -1.0`, etc.).
  - `lint.ts`: static rules `no-reverse-smoothstep`, `no-struct-shadowing`, and `no-duplicate-binding`.
  - `wesl.ts`: WESL static linker (`linkWesl`) with recursive-descent `@if(...)` boolean evaluator, reachability-based DCE, and `MagicString` span-based attribute removal and token-level identifier renaming.
  - `wesl-extension.ts`: zero-dependency structural adapter `ranlexerReflectExtension()` for official `wesl-plugin`.
- **`ranlexer/vite-wgsl` (`src/vite/wgsl.ts`)**: Vite plugin reading `wesl.toml`, linking WESL modules, running lint/reflect/minify/optional `.d.ts` generation, and exposing a pluggable `validate` hook.
- **Multi-entry build & toolchain upgrade**:
  - Updated `vite.config.ts` and `package.json` (`exports` for `.`, `./wgsl`, `./vite-wgsl`; `peerDependencies` optional `vite >= 5.0.0`; bumped `vite@7`, `vitest@3`, `vite-plugin-dts@4`, `typescript@5.9`, `version: "0.1.0"`).
  - Updated `README.md` with full `ranlexer/wgsl`, `ranlexer/vite-wgsl`, and `ranlexerReflectExtension` usage examples.

## 4. Problems and Fixes

- **Legacy `vite-plugin-dts@2.3` ESM resolution crash on Node 24/26**: upgraded `vite`, `vitest`, `vite-plugin-dts`, and `typescript` to current major versions; all 15 existing test suites passed immediately.
- **ESLint `regexp/no-super-linear-backtracking` and `node/no-unsupported-features` (`>=8.0.0` default)**: simplified numeric and `smoothstep` regexes in `src/wgsl/lint.ts`, avoided `URLSearchParams` / `new URL` builtins, and added `"engines": { "node": ">=18.0.0" }` to `package.json`.
- **Regex hazards in initial `wesl.ts` draft**: replaced `@if` regex stripping and `as alias` `RegExp` renaming with `MagicString` exact AST/token spans and added a recursive-descent `@if(...)` boolean evaluator + regression tests.

## 5. Verification

- `npx vitest run`: 16 test files / 144 tests passed (858 ms), including W3C alignment math (`FroxelU` 960 bytes, `vec3f` 16-byte align), WESL linking/DCE, nested `@if((A && B) && !C)`, comment-safe alias renaming, `ranlexerReflectExtension()`, and Vite plugin `.d.ts` output.
- `npm run lint:ts`: 0 errors.
- `npm run build`: 0 errors (771–909 ms); `dist/wgsl.js` + shared `wesl` chunk = ~8.9 kB gzip, `dist/vite-wgsl.js` = 1.27 kB gzip.
- `npm pack --dry-run`: 75.2 kB tarball, 52 files matching `exports` 1:1.
- Real-world corpus test against 87 production WGSL/WESL shaders from `chaxus/cordon`: **87/87 parsed (0 failed)**, 38 structs reflected, 44 bindings, 63 entry points, 0 lint issues, token minification −33.4%.
- GitHub Actions CI (PR #35): 4/4 matrix jobs green (Ubuntu Node 18, Ubuntu Node 20, macOS Node 20, Windows Node 20).

## 6. Leftovers

- Publish `ranlexer@0.1.0` to npm once authenticated (`npm login && npm publish`).
- Add deterministic symbol mangling for identically named private helpers across distinct imported WESL modules.
