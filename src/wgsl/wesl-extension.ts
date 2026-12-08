import { lintWgsl } from './lint';
import { minifyWgsl } from './minify';
import { parseWgsl } from './parser';
import { reflectWgsl } from './reflect';
import { linkWesl } from './wesl';

/** Structural subset of `wesl-plugin`'s `PluginExtensionApi` (zero runtime dependency on `wesl-plugin`). */
export interface WeslPluginExtensionApi {
  weslSrc: () => Promise<Record<string, string>>;
  weslMain: (baseId: string) => Promise<string>;
}

/** Structural subset of `wesl-plugin`'s `PluginExtension`. */
export interface WeslPluginExtension {
  extensionName: string;
  emitFn: (
    shaderPath: string,
    pluginApi: WeslPluginExtensionApi,
    conditions?: Record<string, boolean>,
    options?: Record<string, string>,
  ) => Promise<string>;
}

export interface RanlexerReflectExtensionOptions {
  /** Import query suffix that triggers this extension (default: `'reflect'`, e.g. `./shader.wesl?reflect`). */
  extensionName?: string;
  /** Minify emitted WGSL via `ranlexer/wgsl`'s token minifier (default: `false`). */
  minify?: boolean;
  /** Static WGSL lint mode (default: `'error'`). */
  lint?: false | 'warn' | 'error';
  /** Enable Dead Code Elimination when linking WESL imports (default: `true`). */
  dce?: boolean;
}

/**
 * Official `wesl-plugin` Extension adapter powered by `ranlexer/wgsl`.
 *
 * Usage with `wesl-plugin/vite`:
 * ```ts
 * import viteWesl from 'wesl-plugin/vite';
 * import { staticBuildExtension } from 'wesl-plugin';
 * import { ranlexerReflectExtension } from 'ranlexer/wgsl';
 *
 * export default defineConfig({
 *   plugins: [viteWesl({ extensions: [staticBuildExtension, ranlexerReflectExtension()] })],
 * });
 * ```
 */
export function ranlexerReflectExtension(
  opts: RanlexerReflectExtensionOptions = {},
): WeslPluginExtension {
  const {
    extensionName = 'reflect',
    minify = false,
    lint = 'error',
    dce = true,
  } = opts;

  return {
    extensionName,
    async emitFn(shaderPath, pluginApi, conditions) {
      const [rootModuleName, weslSrc] = await Promise.all([
        pluginApi.weslMain(shaderPath),
        pluginApi.weslSrc(),
      ]);

      const linked = linkWesl({
        rootModuleName,
        weslSrc,
        ...(conditions ? { conditions } : {}),
        dce,
      });

      const mod = parseWgsl(linked.code);

      if (lint !== false) {
        const diagnostics = lintWgsl(mod);
        if (diagnostics.length > 0) {
          const msg = diagnostics
            .map(
              (d) =>
                `  [${d.rule}] ${shaderPath}:${d.line}:${d.column} ${d.message}`,
            )
            .join('\n');
          if (lint === 'error') {
            throw new Error(`[ranlexer/wgsl] WGSL lint failed:\n${msg}`);
          }
          console.warn(`[ranlexer/wgsl] WGSL lint warnings:\n${msg}`);
        }
      }

      const code = minify ? minifyWgsl(linked.code) : linked.code;
      const reflection = reflectWgsl(mod);

      return [
        `export const code = ${JSON.stringify(code)};`,
        `export const structs = ${JSON.stringify(reflection.structs)};`,
        `export const bindings = ${JSON.stringify(reflection.bindings)};`,
        `export const entryPoints = ${JSON.stringify(reflection.entryPoints)};`,
        `export default { code, structs, bindings, entryPoints };`,
      ].join('\n');
    },
  };
}
