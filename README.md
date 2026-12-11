# ranlexer

English | [简体中文](./README.zh-CN.md)

Lightweight, pure-TypeScript, zero-WASM **WGSL/WESL, TypeScript & JavaScript** toolkit — W3C Table 15.4.1 struct layout reflector, Uniform Buffer writer generator, static shader linter, WESL linker, CLI, and TypeScript type stripper.

> **Why pure TypeScript (~10 kB gzip)?**  
> Native/WASM toolchains (`tint`, `naga`, `oxc`) lead on raw multi-megabyte throughput, but ship heavy binaries or require async WASM instantiation. `ranlexer` targets the sweet spot for **browsers, Vite plugins, Edge runtimes, and WebGPU apps**: zero runtime dependencies, zero WASM cold start, identical behavior in browser & Node, and `< 1 ms` full shader reflection + linting (`214 MB/s` reflection, `130 MB/s` linting).

---

<a href="https://github.com/chaxus/ranlexer/actions"><img src="https://img.shields.io/github/actions/workflow/status/chaxus/ranlexer/main.yml" alt="Build Status"></a>
<a href="https://npmjs.com/package/ranlexer"><img src="https://img.shields.io/npm/v/ranlexer.svg" alt="npm version"></a>
<a href="https://npmjs.com/package/ranlexer"><img src="https://img.shields.io/npm/dt/ranlexer.svg" alt="npm downloads"></a>
<a href="https://lexer.chaxus.com/"><img src="https://img.shields.io/badge/playground-live-111113.svg" alt="Live Playground"></a>
<img src="https://img.shields.io/badge/module%20formats-esm%2C%20cjs-green.svg" alt="module formats: esm, cjs">

## Interactive Playground

Try WGSL/WESL & JavaScript parsing directly in the browser (responsive across desktop, tablet, and mobile): **[lexer.chaxus.com](https://lexer.chaxus.com/)**

- **WGSL 16-Byte Alignment Ruler**: visualize W3C Table 15.4.1 field offsets, implicit padding holes, and generated `.d.ts`
- **One-Click Uniform Buffer Writer**: generate zero-dependency TypeScript `DataView` packers ready for `device.queue.writeBuffer()`
- **Static Shader Linter**: inspect reverse `smoothstep`, `uniform` 16-byte array stride violations, struct shadowing, duplicate `@group/@binding`, and duplicate entry points with live gutter markers and source jump
- **WESL `@if` Conditional Linker & Minifier**: toggle condition flags live and inspect dead-code elimination
- **TypeScript & JavaScript AST / Type Stripping**: inspect TSESTree/ESTree AST nodes, strip TS types to runnable JS, and explore tokens with zero-dependency syntax highlighting

### Spot 16-Byte Alignment Holes & Generate Buffer Writers

```text
struct BadUniform  (size: 32 B · align: 16 B · 2 holes · 12 B pad)
off │ 0  1  2  3  4  5  6  7  8  9 10 11 │ 12 13 14 15
  0 │ [        sunDir: vec3f (12 B)    ] │ [ pad 4 B ]
 16 │ [   uvScale: vec2f (8 B)   ] │ [  tail pad 8 B  ]
```

And copy the generated `DataView` writer directly from the Playground or `generateWgslPacker(reflection)`:

```ts
export const BAD_UNIFORM_BYTE_SIZE = 32;

export function packBadUniform(
  data: BadUniformData,
  target: ArrayBuffer = new ArrayBuffer(BAD_UNIFORM_BYTE_SIZE),
  byteOffset = 0,
): ArrayBuffer {
  const view = new DataView(target, byteOffset, BAD_UNIFORM_BYTE_SIZE);
  // sunDir: vec3f @ offset 0 (12 B)
  view.setFloat32(0, data.sunDir[0], true);
  view.setFloat32(4, data.sunDir[1], true);
  view.setFloat32(8, data.sunDir[2], true);
  // uvScale: vec2f @ offset 16 (8 B)
  view.setFloat32(16, data.uvScale[0], true);
  view.setFloat32(20, data.uvScale[1], true);
  return target;
}
```

## Install

```console
npm install ranlexer
```

### Footprint & Benchmarks

Runs in browsers, Vite, Node.js, and Cloudflare Workers with zero WASM overhead (`pnpm run bench`):

| Entrypoint / Operation          | Size (gzip) / Throughput    | Notes                                                                                    |
| ------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------- |
| `ranlexer` (root, browser-safe) | `3.77 kB` gzip              | JS parser, codegen, re-entrant `walk`, TS exports                                        |
| `ranlexer/wgsl`                 | `9.70 kB` gzip              | Tokenizer, parser, reflector, linter, WESL linker, minifier, AST-backed `.d.ts` & packer |
| `ranlexer/ts`                   | `11.45 kB` gzip             | TS tokenizer, TSESTree parser + recovery, `t.*` factory, codegen, `stripTypes`           |
| `ranlexer` CLI (`dist/cli.js`)  | `1.02 kB` gzip              | `lint`, `reflect`, `minify`, `strip`                                                     |
| `reflectWgsl` / `lintWgsl`      | `214.7 MB/s` / `130.0 MB/s` | `0.042 ms` / `0.070 ms` avg on 9.3 KB WGSL                                               |
| `parseWgsl` / `stripTypes`      | `21.9 MB/s` / `11.5 MB/s`   | `0.413 ms` / `0.705 ms` avg                                                              |

## CLI (`npx ranlexer`)

```console
npx ranlexer lint shaders/*.wgsl               # static lint (exits 1 on errors)
npx ranlexer reflect shader.wgsl --packer      # emit TypeScript DataView Uniform Buffer writer
npx ranlexer reflect shader.wgsl --dts         # emit TypeScript .d.ts layout declarations
npx ranlexer reflect shader.wgsl --json        # emit W3C Table 15.4.1 reflection JSON
npx ranlexer minify shader.wgsl                # spec-compliant WGSL minifier
npx ranlexer strip src/geometry.ts             # strip TypeScript types to JavaScript
```

## WGSL (`ranlexer/wgsl` & `ranlexer/vite-wgsl`)

Zero-dependency WGSL/WESL tokenizer, parser, struct layout reflector (W3C Table 15.4.1 alignment/offset/size), token-based minifier, static linter, and Vite plugin.

### `ranlexer/wgsl`

```ts
import {
  generateWgslDts,
  generateWgslPacker,
  linkWesl,
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  reflectWgsl,
  tokenizeWgsl,
} from 'ranlexer/wgsl';

const linked = linkWesl({
  rootModuleName: 'post/main',
  weslSrc,
  conditions: { HIGH: true },
});
const mod = parseWgsl(linked.code);
const reflection = reflectWgsl(mod); // structs (byte offsets/sizes/align), @group/@binding, entryPoints
const diagnostics = lintWgsl(mod); // no-reverse-smoothstep, uniform-array-stride-16, no-struct-shadowing, no-duplicate-binding, no-duplicate-entry-point
const minified = minifyWgsl(linked.code); // spec-compliant token minifier (handles nested /* /* */ */)
const dts = generateWgslDts(reflection);
const packer = generateWgslPacker(reflection); // zero-dependency DataView Uniform Buffer writer
```

### `ranlexer/vite-wgsl`

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { wgslPlugin } from 'ranlexer/vite-wgsl';

export default defineConfig({
  plugins: [
    wgslPlugin({
      minify: 'build', // minify only in production build (default)
      lint: 'error', // fail on reverse smoothstep, struct shadowing, duplicate bindings
      dts: true, // emit adjacent <shader>.wgsl.d.ts with struct byte layouts & bindings
    }),
  ],
});
```

```ts
// In app code:
import shaderCode, { structs, bindings, entryPoints } from './shader.wgsl';
import shaderMeta from './shader.wgsl?reflect';
```

### Official `wesl-plugin` Extension (`ranlexerReflectExtension`)

Use `ranlexer/wgsl`'s struct layout reflection, static linter, and optional minifier directly inside the official `wesl-plugin`:

```ts
import { defineConfig } from 'vite';
import { staticBuildExtension } from 'wesl-plugin';
import viteWesl from 'wesl-plugin/vite';
import { ranlexerReflectExtension } from 'ranlexer/wgsl';

export default defineConfig({
  plugins: [
    viteWesl({
      extensions: [staticBuildExtension, ranlexerReflectExtension()],
    }),
  ],
});
```

## TypeScript (`ranlexer/ts`)

Zero-dependency TypeScript tokenizer, recursive-descent TSESTree parser (with `parseTsWithRecovery` error recovery, `class`, `try/catch/finally`, `switch`, regex literals, generics, `as`/`satisfies`/`!`), safe AST factory (`t.*`), code generator, and type stripper (used internally by `generateWgslDts` and `generateWgslPacker` so generated TypeScript never relies on raw string concatenation):

```ts
import {
  generateTs,
  parseTs,
  parseTsWithRecovery,
  stripTypes,
  t,
} from 'ranlexer/ts';

const ast = parseTs(
  'export const add = (a: number, b: number): number => a + b;',
);
const js = stripTypes(ast); // 'export const add = (a, b) => a + b;\n'
const { program: partial, errors } = parseTsWithRecovery(
  'const x = ; const ok = 1;',
);

// Build type-safe TS AST programmatically (identifiers sanitized automatically)
const program = t.program([
  t.exportNamed(
    t.varDecl('const', 'VERSION', t.lit('0.2.0'), {
      typeNode: t.kwType('string'),
    }),
  ),
]);
const tsCode = generateTs(program); // 'export const VERSION: string = "0.2.0";\n'
```

## JavaScript (`ranlexer`)

`ranlexer` exports the following JavaScript parser and bundler primitives:

- **parse**: Parse JavaScript code into an AST
- **walk**: Walk through the AST to perform custom operations
- **generate**: Generate JavaScript code from an AST
- **build** (`ranlexer/bundler`): A lightweight Node.js build tool with tree-shaking

### parse

```ts
import { parse } from 'ranlexer';

const code = 'let a = 1;';
const ast = parse(code);
```

### walk

```ts
import { walk } from 'ranlexer';
import type { Types } from 'ranlexer';

const opts = {
  enter: (node: Types.Node) => {
    // Enter node
  },
  leave: (node: Types.Node) => {
    // Leave node
  },
};

walk(ast, opts);
```

### generate

```ts
import { generate } from 'ranlexer';

const ast = {
  type: NodeType.Program,
  start: 0,
  end: 9,
  body: [
    {
      type: NodeType.VariableDeclaration,
      start: 0,
      end: 9,
      declarations: [
        {
          type: NodeType.VariableDeclarator,
          id: {
            type: NodeType.Identifier,
            name: 'a',
            start: 4,
            end: 5,
          },
          start: 4,
          end: 9,
          init: {
            type: NodeType.Literal,
            value: '1',
            raw: '1',
            start: 8,
            end: 9,
          },
        },
      ],
      kind: 'let',
    },
  ],
};

const code = generate(ast); // 'let a = 1;'
```

### build

Generate a bundle by passing in options (all optional):

- **input**: Build entry (defaults to `./index.js`)
- **output**: Build output file path (defaults to `./dist/index.js`)
- **external**: Modules excluded from bundling

```ts
import { build } from 'ranlexer/bundler';

const bundle = await build(option);
const code = bundle.generate();
bundle.write();
```

## Related Articles & Ecosystem

- **[WebGPU in Practice: Architecture, WGSL Engineering, and Shipping the Cordon Browser FPS](https://chaxus.com/notes/cordon/)** ([中文版](https://chaxus.com/cn/notes/cordon/)) — how `ranlexer/wgsl` locks CPU/GPU struct byte layouts in [cordon](https://cordon.chaxus.com/)
- **[Building a JavaScript Parser in TypeScript](https://chaxus.com/notes/js-parser/)** ([中文版](https://chaxus.com/cn/notes/js-parser/)) — tokenizer, recursive-descent AST, and codegen design
- Playground UI built with **[@alixex/ranview](https://www.npmjs.com/package/@alixex/ranview)**, **[ranui](https://ran.chaxus.com/)**, and **[ranuts](https://github.com/chaxus/ran)** — more projects and essays at **[chaxus.com](https://chaxus.com/)**

## Meta

[LICENSE (MIT)](/LICENSE)
