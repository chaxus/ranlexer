import fs from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import {
  generateWgslDts,
  linkWesl,
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  reflectWgsl,
} from '../wgsl';

export interface WgslPluginOptions {
  /**
   * Root directory for resolving WESL `package::...` imports.
   * Defaults to the `root` field in `wesl.toml` if present, otherwise Vite project root.
   */
  weslRoot?: string;
  /**
   * WESL `@if(COND)` conditional compilation flags.
   */
  conditions?: Record<string, boolean>;
  /**
   * Enable Dead Code Elimination when linking WESL imports (default: `true`).
   */
  dce?: boolean;
  /**
   * Minify WGSL output via `ranlexer/wgsl`'s token-based minifier.
   * - `'build'` (default): minify only during `vite build` so dev keeps 1:1 line numbers.
   * - `true`: minify in both dev and build.
   * - `false`: never minify.
   */
  minify?: boolean | 'build';
  /**
   * Run static WGSL lint checks (`no-reverse-smoothstep`, `no-struct-shadowing`, `no-duplicate-binding`).
   * - `'error'` (default): fail build/transform on lint errors.
   * - `'warn'`: log warnings without failing.
   * - `false`: disable lint checks.
   */
  lint?: false | 'warn' | 'error';
  /**
   * Emit adjacent `<shader>.wgsl.d.ts` files containing `structs`, `bindings`, and `entryPoints` types.
   */
  dts?: boolean;
  /**
   * Optional pluggable external compiler/validator hook (e.g. `naga-wasm` or `wgslender`).
   */
  validate?: (code: string, id: string) => void | Promise<void>;
}

const stripQuery = (id: string): string => id.split('?')[0]!;
const hasQuery = (id: string, key: string): boolean => {
  const q = id.split('?')[1];
  if (!q) return false;
  return q
    .split('&')
    .some((pair) => pair === key || pair.startsWith(`${key}=`));
};

const readWeslRootFromToml = async (
  projectRoot: string,
): Promise<string | null> => {
  try {
    const raw = await fs.readFile(path.join(projectRoot, 'wesl.toml'), 'utf8');
    const match = /^\s*root\s*=\s*"([^"]+)"/m.exec(raw);
    return match?.[1] ? path.resolve(projectRoot, match[1]) : null;
  } catch {
    return null;
  }
};

const collectWgslFiles = async (
  dir: string,
  root: string,
): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(out, await collectWgslFiles(full, root));
    } else if (entry.name.endsWith('.wgsl') || entry.name.endsWith('.wesl')) {
      const rel = path.relative(root, full).replace(/\\/g, '/');
      out[rel] = await fs.readFile(full, 'utf8');
    }
  }
  return out;
};

export function wgslPlugin(options: WgslPluginOptions = {}): Plugin {
  const {
    weslRoot: explicitWeslRoot,
    conditions = {},
    dce = true,
    minify = 'build',
    lint = 'error',
    dts = false,
    validate,
  } = options;
  let isBuild = false;
  let projectRoot = process.cwd();
  let resolvedWeslRoot: string | null = null;

  return {
    name: 'ranlexer-vite-wgsl',
    enforce: 'pre',
    async configResolved(config) {
      isBuild = config.command === 'build';
      projectRoot = config.root;
      resolvedWeslRoot = explicitWeslRoot
        ? path.resolve(projectRoot, explicitWeslRoot)
        : ((await readWeslRootFromToml(projectRoot)) ?? projectRoot);
    },
    async load(id) {
      const filePath = stripQuery(id);
      if (!filePath.endsWith('.wgsl') && !filePath.endsWith('.wesl')) {
        return null;
      }
      // Leave Vite's built-in `?raw` and `wesl-plugin`'s `?static` / `?link` untouched
      if (
        hasQuery(id, 'raw') ||
        hasQuery(id, 'static') ||
        hasQuery(id, 'link')
      ) {
        return null;
      }

      const rawSource = await fs.readFile(filePath, 'utf8');
      const initialMod = parseWgsl(rawSource);

      let source = rawSource;
      if (initialMod.imports.length > 0 || filePath.endsWith('.wesl')) {
        const root = resolvedWeslRoot ?? path.dirname(filePath);
        const weslSrc = await collectWgslFiles(root, root);
        const rel = path.relative(root, filePath).replace(/\\/g, '/');
        weslSrc[rel] = rawSource;
        const linked = linkWesl({
          rootModuleName: rel,
          weslSrc,
          conditions,
          dce,
        });
        source = linked.code;
      }

      const mod = source === rawSource ? initialMod : parseWgsl(source);

      if (lint !== false) {
        const diagnostics = lintWgsl(mod);
        if (diagnostics.length > 0) {
          const formatted = diagnostics
            .map(
              (d) =>
                `  [${d.rule}] ${filePath}:${d.line}:${d.column} ${d.message}`,
            )
            .join('\n');
          if (lint === 'error') {
            this.error(`WGSL lint failed:\n${formatted}`);
          } else {
            this.warn(`WGSL lint warnings:\n${formatted}`);
          }
        }
      }

      if (validate) {
        await validate(source, filePath);
      }

      const shouldMinify = minify === true || (minify === 'build' && isBuild);
      const code = shouldMinify ? minifyWgsl(source) : source;
      const reflection = reflectWgsl(mod);

      if (dts) {
        await fs.writeFile(
          `${filePath}.d.ts`,
          generateWgslDts(reflection),
          'utf8',
        );
      }

      if (hasQuery(id, 'reflect')) {
        return [
          `export const code = ${JSON.stringify(code)};`,
          `export const structs = ${JSON.stringify(reflection.structs)};`,
          `export const bindings = ${JSON.stringify(reflection.bindings)};`,
          `export const entryPoints = ${JSON.stringify(
            reflection.entryPoints,
          )};`,
          `export default { code, structs, bindings, entryPoints };`,
        ].join('\n');
      }

      return [
        `export const code = ${JSON.stringify(code)};`,
        `export const structs = ${JSON.stringify(reflection.structs)};`,
        `export const bindings = ${JSON.stringify(reflection.bindings)};`,
        `export const entryPoints = ${JSON.stringify(reflection.entryPoints)};`,
        `export default code;`,
      ].join('\n');
    },
  };
}
