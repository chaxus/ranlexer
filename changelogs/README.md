# Changelogs: process log

This records `ranlexer` engineering work **as it happened**: context, options evaluated, file-level approach, pitfalls and fixes, verification numbers, and remaining gaps.

## Naming

`YYYY-MM-DD-<short-english-slug>.md`; date is when the work landed.

## Structure per entry

1. **Context**: why we did it and starting state
2. **Thinking and evaluation**: options table with Chosen / Rejected / Deferred
3. **Approach**: file-level changes and key design choices
4. **Problems and fixes**: pitfalls, root causes, and fixes
5. **Verification**: exact commands and measured outcomes
6. **Leftovers**: known gaps and next steps

### Never put privacy or security material here

No API tokens, private keys, passwords, personal emails, account IDs, or local host paths.

## Index

| Date       | File                                                                                                                                             | One-liner                                                                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-24 | [2026-12-24-streaming-markdown-ast-and-deterministic-stream-scanners.md](2026-12-24-streaming-markdown-ast-and-deterministic-stream-scanners.md) | Add zero-regex `ranlexer/markdown` (streaming Block/Inline AST + LaTeX beautifier) and `ranlexer/stream` (fenced-aware tag scanner, balanced JSON extractor, and multi-language code tokenizer)                                                        |
| 2026-12-11 | [2026-12-11-ts-compiler-ranview-playground-cli-and-hardening.md](2026-12-11-ts-compiler-ranview-playground-cli-and-hardening.md)                 | Ship `v0.2.0`: zero-dependency `ranlexer/ts` compiler & type stripper, AST-backed WGSL `.d.ts`/packer codegen, new WGSL lint rules, `ranlexer` CLI, `@alixex/ranview` + `ranui` multi-device Playground with syntax highlighting, fuzzing & benchmarks |
| 2026-12-08 | [2026-12-08-wgsl-parser-wesl-linker-and-vite-plugin.md](2026-12-08-wgsl-parser-wesl-linker-and-vite-plugin.md)                                   | Add `ranlexer/wgsl` (WGSL/WESL tokenizer, parser, `MagicString`-based WESL linker/DCE, W3C struct layout reflector, `.d.ts` generator, token minifier, linter, `wesl-plugin` Extension) and `ranlexer/vite-wgsl` (`v0.1.0`)                            |
