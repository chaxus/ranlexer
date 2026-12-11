# ranlexer

Zero-dependency WGSL/WESL & JavaScript parser, W3C Table 15.4.1 struct layout reflector, static linter, and code generator.

---

<a href="https://github.com/chaxus/ranlexer/actions"><img src="https://img.shields.io/github/actions/workflow/status/chaxus/ranlexer/main.yml" alt="Build Status"></a>
<a href="https://npmjs.com/package/ranlexer"><img src="https://img.shields.io/npm/v/ranlexer.svg" alt="npm version"></a>
<a href="https://npmjs.com/package/ranlexer"><img src="https://img.shields.io/npm/dt/ranlexer.svg" alt="npm downloads"></a>
<a href="https://lexer.chaxus.com/"><img src="https://img.shields.io/badge/playground-live-111113.svg" alt="Live Playground"></a>
<img src="https://img.shields.io/badge/module%20formats-esm%2C%20cjs-green.svg" alt="module formats: esm, cjs">

## Interactive Playground

Try WGSL/WESL & JavaScript parsing directly in the browser (responsive across desktop, tablet, and mobile): **[lexer.chaxus.com](https://lexer.chaxus.com/)**

- **WGSL 16-Byte Alignment Ruler**: visualize W3C Table 15.4.1 field offsets, implicit padding holes, and generated `.d.ts`
- **Static Shader Linter**: inspect reverse `smoothstep`, struct shadowing, and duplicate `@group/@binding` diagnostics with source jump
- **WESL `@if` Conditional Linker & Minifier**: toggle condition flags live and inspect dead-code elimination
- **JavaScript AST & Codegen**: inspect recursive-descent AST nodes and tokens with reverse source highlighting

## Install

```console
npm install ranlexer
```

## WGSL (`ranlexer/wgsl` & `ranlexer/vite-wgsl`)

Zero-dependency WGSL/WESL tokenizer, parser, struct layout reflector (W3C Table 15.4.1 alignment/offset/size), token-based minifier, static linter, and Vite plugin.

### `ranlexer/wgsl`

```ts
import {
  generateWgslDts,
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
const diagnostics = lintWgsl(mod); // no-reverse-smoothstep, no-struct-shadowing, no-duplicate-binding
const minified = minifyWgsl(linked.code); // spec-compliant token minifier (handles nested /* /* */ */)
const dts = generateWgslDts(reflection);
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

## JavaScript (`ranlexer`)

`ranlexer` exports the following JavaScript parser and bundler primitives:

- **parse**: Parse JavaScript code into an AST
- **walk**: Walk through the AST to perform custom operations
- **generate**: Generate JavaScript code from an AST
- **build**: A lightweight build tool with tree-shaking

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
import { build } from 'ranlexer';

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
