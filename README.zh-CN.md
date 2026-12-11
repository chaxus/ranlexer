# ranlexer

[English](./README.md) | 简体中文

轻量级、纯 TypeScript、零 WASM 的 **WGSL/WESL、TypeScript 与 JavaScript** 工程工具链——包含 W3C Table 15.4.1 结构体内存布局反射器、Uniform Buffer 写入代码生成器、静态着色器 Linter、WESL 条件链接器、CLI 与 TypeScript 类型擦除器。

> **为什么选择纯 TypeScript（约 10 kB gzip）？**  
> 原生 / WASM 工具链（`tint`、`naga`、`oxc`）在超大吞吐量上占优，但需要分发重型二进制或异步初始化 WASM。`ranlexer` 精准定位在**浏览器、Vite 插件、Edge Runtime 与 WebGPU 应用**的甜点区：浏览器端零运行时依赖、零 WASM 冷启动、浏览器与 Node 行为完全一致，单个着色器反射 + 静态 Lint 耗时 `< 1 ms`（反射 `214 MB/s`、Lint `130 MB/s`）。

---

<a href="https://github.com/chaxus/ranlexer/actions"><img src="https://img.shields.io/github/actions/workflow/status/chaxus/ranlexer/main.yml" alt="Build Status"></a>
<a href="https://npmjs.com/package/ranlexer"><img src="https://img.shields.io/npm/v/ranlexer.svg" alt="npm version"></a>
<a href="https://npmjs.com/package/ranlexer"><img src="https://img.shields.io/npm/dt/ranlexer.svg" alt="npm downloads"></a>
<a href="https://lexer.chaxus.com/"><img src="https://img.shields.io/badge/playground-live-111113.svg" alt="Live Playground"></a>
<img src="https://img.shields.io/badge/module%20formats-esm%2C%20cjs-green.svg" alt="module formats: esm, cjs">

## 在线交互式 Playground

无需安装，直接在浏览器体验 WGSL/WESL、TypeScript 与 JavaScript 解析（已全面适配桌面端、平板与移动端）：**[lexer.chaxus.com](https://lexer.chaxus.com/)**

- **WGSL 16 字节对齐标尺**：直观可视化 W3C Table 15.4.1 字段偏移量、隐式填充空洞与生成的 `.d.ts`
- **一键生成 Uniform Buffer 写入代码**：生成零依赖 TypeScript `DataView` 打包函数，直接配合 `device.queue.writeBuffer()` 使用
- **静态着色器 Linter**：实时检测反向 `smoothstep`、`uniform` 16 字节数组步长违规、结构体遮蔽、重复 `@group/@binding` 与重复入口函数，支持行号标红与一键跳转源码
- **WESL `@if` 条件链接与压缩**：在线切换条件开关，实时查看死代码消除（DCE）与压缩体积收益
- **TypeScript & JavaScript AST / 类型擦除**：浏览 TSESTree / ESTree 节点、一键将 TS 擦除为可执行 JS，自带零依赖语法高亮

### 一眼定位 16 字节对齐空洞并生成 Buffer 写入代码

```text
struct BadUniform  (size: 32 B · align: 16 B · 2 holes · 12 B pad)
off │ 0  1  2  3  4  5  6  7  8  9 10 11 │ 12 13 14 15
  0 │ [        sunDir: vec3f (12 B)    ] │ [ pad 4 B ]
 16 │ [   uvScale: vec2f (8 B)   ] │ [  tail pad 8 B  ]
```

在 Playground 或通过 `generateWgslPacker(reflection)` 一键生成类型安全的 `DataView` 写入函数：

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

## 安装

```console
npm install ranlexer
```

### 产物体积与性能基准

在浏览器、Vite、Node.js 与 Cloudflare Workers 中零 WASM 开销即开即用（运行 `pnpm run bench` 复现）：

| 入口 / 操作                      | 体积 (gzip) / 吞吐          | 说明                                                                              |
| -------------------------------- | --------------------------- | --------------------------------------------------------------------------------- |
| `ranlexer`（主入口，浏览器安全） | `3.77 kB` gzip              | JS 解析、代码生成、可重入 `walk` 与 TS 导出                                       |
| `ranlexer/wgsl`                  | `9.70 kB` gzip              | 词法/语法解析、反射器、Linter、WESL 链接器、压缩器、基于 AST 的 `.d.ts` 与 Packer |
| `ranlexer/ts`                    | `11.45 kB` gzip             | TS 词法/TSESTree 解析（含错误恢复）、`t.*` 工厂、代码生成与 `stripTypes`          |
| `ranlexer` CLI (`dist/cli.js`)   | `1.02 kB` gzip              | `lint`、`reflect`、`minify`、`strip`                                              |
| `reflectWgsl` / `lintWgsl`       | `214.7 MB/s` / `130.0 MB/s` | 9.3 KB WGSL 平均 `0.042 ms` / `0.070 ms`                                          |
| `parseWgsl` / `stripTypes`       | `21.9 MB/s` / `11.5 MB/s`   | 平均 `0.413 ms` / `0.705 ms`                                                      |

## 命令行工具（`npx ranlexer`）

```console
npx ranlexer lint shaders/*.wgsl               # 静态检查着色器（有错误时返回退出码 1）
npx ranlexer reflect shader.wgsl --packer      # 生成 TypeScript DataView Uniform Buffer 写入代码
npx ranlexer reflect shader.wgsl --dts         # 生成 TypeScript .d.ts 布局类型声明
npx ranlexer reflect shader.wgsl --json        # 输出 W3C Table 15.4.1 反射 JSON
npx ranlexer minify shader.wgsl                # 符合规范的 WGSL 压缩器
npx ranlexer strip src/geometry.ts             # 擦除 TypeScript 类型输出纯 JavaScript
```

## WGSL（`ranlexer/wgsl` & `ranlexer/vite-wgsl`）

零依赖 WGSL/WESL 词法与语法解析器、W3C Table 15.4.1 结构体布局反射器、Token 级压缩器、静态 Linter 与 Vite 插件。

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
const reflection = reflectWgsl(mod); // 结构体偏移/大小/对齐、@group/@binding、entryPoints
const diagnostics = lintWgsl(mod); // no-reverse-smoothstep, uniform-array-stride-16, no-struct-shadowing, no-duplicate-binding, no-duplicate-entry-point
const minified = minifyWgsl(linked.code); // 符合规范的 Token 压缩器（支持嵌套 /* /* */ */ 注释）
const dts = generateWgslDts(reflection);
const packer = generateWgslPacker(reflection); // 零依赖 DataView Uniform Buffer 写入代码
```

### `ranlexer/vite-wgsl`

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { wgslPlugin } from 'ranlexer/vite-wgsl';

export default defineConfig({
  plugins: [
    wgslPlugin({
      minify: 'build', // 默认仅在生产构建时压缩
      lint: 'error', // 发现静态错误时阻断构建
      dts: true, // 在同目录生成 <shader>.wgsl.d.ts
    }),
  ],
});
```

```ts
// 应用代码中直接导入：
import shaderCode, { structs, bindings, entryPoints } from './shader.wgsl';
import shaderMeta from './shader.wgsl?reflect';
```

### 官方 `wesl-plugin` 扩展（`ranlexerReflectExtension`）

直接在官方 `wesl-plugin` 中启用 `ranlexer/wgsl` 的结构体反射、静态 Linter 与压缩能力：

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

## TypeScript（`ranlexer/ts`）

零依赖 TypeScript 词法分析器、递归下降 TSESTree 解析器（支持 `parseTsWithRecovery` 错误恢复、`class`、`try/catch/finally`、`switch`、正则字面量、泛型、`as`/`satisfies`/`!`）、安全 AST 工厂（`t.*`）、代码生成器与类型擦除器（`generateWgslDts` 与 `generateWgslPacker` 内部也基于此生成代码，零字符串拼接）：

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

// 通过安全工厂构造 TS AST（自动消毒非法标识符）
const program = t.program([
  t.exportNamed(
    t.varDecl('const', 'VERSION', t.lit('0.2.0'), {
      typeNode: t.kwType('string'),
    }),
  ),
]);
const tsCode = generateTs(program); // 'export const VERSION: string = "0.2.0";\n'
```

## JavaScript（`ranlexer` & `ranlexer/bundler`）

- **`parse`**：将 JavaScript 解析为 ESTree AST
- **`walk`**：可重入 AST 遍历器（兼容 ESTree 与 TSESTree）
- **`generate`**：由 AST 生成 JavaScript 代码
- **`build` (`ranlexer/bundler`)**：轻量级 Node.js Tree-shaking 打包器

```ts
import { generate, parse, walk } from 'ranlexer';
import { build } from 'ranlexer/bundler';

const ast = parse('let a = 1;');
walk(ast, {
  enter(node) {
    // 遍历节点
  },
});
const code = generate(ast);
const bundle = await build({ input: './index.js', output: './dist/index.js' });
```

## 相关文章与生态

- **[WebGPU 实战：架构、WGSL 工程化与浏览器 FPS Cordon 交付](https://chaxus.com/cn/notes/cordon/)**（[English](https://chaxus.com/notes/cordon/)）—— `ranlexer/wgsl` 如何在 [cordon](https://cordon.chaxus.com/) 中锁定 CPU/GPU 结构体内存布局
- **[用 TypeScript 从零实现 JavaScript 解析器](https://chaxus.com/cn/notes/js-parser/)**（[English](https://chaxus.com/notes/js-parser/)）—— 词法分析、递归下降 AST 与代码生成设计
- Playground 基于 **[@alixex/ranview](https://www.npmjs.com/package/@alixex/ranview)**、**[ranui](https://ran.chaxus.com/)** 与 **[ranuts](https://github.com/chaxus/ran)** 构建 —— 更多项目与文章见 **[chaxus.com](https://chaxus.com/)**

## 协议

[LICENSE (MIT)](/LICENSE)
