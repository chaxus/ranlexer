import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  generateWgslDts,
  generateWgslPacker,
  linkWesl,
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  ranlexerReflectExtension,
  reflectWgsl,
  tokenizeWgsl,
} from '../../src/wgsl';
import { wgslPlugin } from '../../src/vite/wgsl';

describe('ranlexer/wgsl tokenizer & minifier', () => {
  it('handles nested block comments, line comments, and numeric suffixes per WGSL spec', () => {
    const src = `
      // line comment with /* fake block start
      /* outer /* inner nested */ still outer */
      enable f16;
      const HALF: f16 = 0.5h;
      const MASK: u32 = 0xffu;
      fn foo(x: f32) -> f32 {
        return x / 2.0 - -1.0;
      }
    `;
    const tokens = tokenizeWgsl(src);
    expect(tokens.some((t) => t.value === '0.5h' && t.kind === 'number')).toBe(
      true,
    );
    expect(tokens.some((t) => t.value === '0xffu' && t.kind === 'number')).toBe(
      true,
    );

    const min = minifyWgsl(src);
    expect(min).not.toContain('outer');
    expect(min).not.toContain('fake');
    expect(min).toContain('enable f16;');
    // Adjacent minus operators must keep a separating space so `- -1.0` never becomes `--1.0`
    expect(min).toContain('- -1.0');
  });

  it('throws on unterminated nested block comments', () => {
    expect(() => tokenizeWgsl('/* outer /* inner */')).toThrow(/Unterminated/);
  });
});

describe('ranlexer/wgsl parser & reflect', () => {
  it('computes exact WGSL struct alignment, offsets, sizes, bindings, and entry points', () => {
    const src = `
      import package::sky::horizon::horizonColorP;

      const MAX_LIGHTS: u32 = 16u;

      struct FroxelU {
        camWorld: mat4x4f,
        prevViewProj: mat4x4f,
        shadowMat: mat4x4f,
        camPos: vec4f,
        cam: vec4f,
        sunDir: vec4f,
        sunRad: vec4f,
        amb: vec4f,
        hor: vec4f,
        horAway: vec4f,
        opt: vec4f,
        boxes: array<vec4f, 8>,
        lightsPos: array<vec4f, MAX_LIGHTS>,
        lightsCol: array<vec4f, 16>,
      };

      struct Mixed {
        a: f32,
        b: vec3f,
        c: f32,
        d: mat3x3f,
      }

      @group(0) @binding(0) var<uniform> fu: FroxelU;
      @group(0) @binding(1) var tShadow: texture_depth_2d_array;
      @group(0) @binding(2) var linS: sampler;
      @group(0) @binding(3) var tOut: texture_storage_3d<rgba16float, write>;

      @compute @workgroup_size(4, 4, 4)
      fn cs_inject(@builtin(global_invocation_id) gid: vec3u) {
        let p = vec3f(gid);
        _ = p;
      }
    `;

    const mod = parseWgsl(src);
    expect(mod.imports).toHaveLength(1);
    expect(mod.imports[0]?.path).toEqual([
      'package',
      'sky',
      'horizon',
      'horizonColorP',
    ]);

    const info = reflectWgsl(mod);

    // FroxelU: 3*64 + 8*16 + 8*16 + 16*16 + 16*16 = 192 + 128 + 128 + 256 + 256 = 960 bytes (240 floats)
    expect(info.structs.FroxelU?.size).toBe(960);
    expect(info.structs.FroxelU?.align).toBe(16);
    expect(
      info.structs.FroxelU?.fields.find((f) => f.name === 'lightsPos')?.offset,
    ).toBe(448);

    // Mixed: a@0(4), b@16(12, align 16), c@28(4), d@32(48, 3*16) -> total 80 bytes, align 16
    expect(info.structs.Mixed?.align).toBe(16);
    expect(info.structs.Mixed?.size).toBe(80);
    expect(
      info.structs.Mixed?.fields.map((f) => [f.name, f.offset, f.size]),
    ).toEqual([
      ['a', 0, 4],
      ['b', 16, 12],
      ['c', 28, 4],
      ['d', 32, 48],
    ]);

    expect(
      info.bindings.map((b) => [b.group, b.binding, b.name, b.kind]),
    ).toEqual([
      [0, 0, 'fu', 'uniform'],
      [0, 1, 'tShadow', 'texture'],
      [0, 2, 'linS', 'sampler'],
      [0, 3, 'tOut', 'texture'],
    ]);

    expect(info.entryPoints).toEqual([
      { stage: 'compute', name: 'cs_inject', workgroupSize: [4, 4, 4] },
    ]);

    const dts = generateWgslDts(info);
    expect(dts).toContain('readonly FroxelU:');
    expect(dts).toContain('readonly size: 960;');
    expect(dts).toContain('readonly name: "cs_inject"');
  });
});

describe('ranlexer/wgsl linter', () => {
  it('catches reverse smoothstep, struct shadowing, and duplicate bindings', () => {
    const bad = `
      struct P { x: f32 }
      @group(0) @binding(0) var<uniform> u0: P;
      @group(0) @binding(0) var<uniform> u1: P;

      fn test(x: f32, r: f32) -> f32 {
        let P = x + 1.0;
        let a = smoothstep(0.9, 0.2, x);
        let b = smoothstep(r, r * 0.5, x);
        return P + a + b;
      }
    `;
    const diags = lintWgsl(bad);
    expect(diags.map((d) => d.rule)).toEqual([
      'no-duplicate-binding',
      'no-struct-shadowing',
      'no-reverse-smoothstep',
      'no-reverse-smoothstep',
    ]);
  });
});

describe('ranlexer/vite-wgsl plugin', () => {
  it('loads .wgsl with reflection metadata and emits .d.ts when requested', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ranlexer-wgsl-'));
    const file = path.join(tmpDir, 'sample.wgsl');
    await fs.writeFile(
      file,
      `
      struct Params { time: f32, pad: vec3f }
      @group(0) @binding(0) var<uniform> u: Params;
      @fragment fn fs_main() -> @location(0) vec4f {
        return vec4f(u.time, 0.0, 0.0, 1.0);
      }
      `,
      'utf8',
    );

    const plugin = wgslPlugin({ minify: true, dts: true, lint: 'error' });
    const loadHook = plugin.load as (
      this: { error: (m: string) => never; warn: (m: string) => void },
      id: string,
    ) => Promise<string | null>;

    const warnings: string[] = [];
    const output = await loadHook.call(
      {
        error(m: string): never {
          throw new Error(m);
        },
        warn(m: string) {
          warnings.push(m);
        },
      },
      `${file}?reflect`,
    );
    expect(warnings).toEqual([]);

    expect(output).toContain('export const structs =');
    // time(f32@0) + vec3f(align 16 -> @16, size 12) -> end 28 -> roundUp(16) = 32 bytes
    expect(output).toContain('"size":32');
    expect(output).toContain(
      'export default { code, structs, bindings, entryPoints };',
    );

    const dtsContent = await fs.readFile(`${file}.d.ts`, 'utf8');
    expect(dtsContent).toContain('readonly Params:');

    await fs.rm(tmpDir, { recursive: true, force: true });
  });
});

describe('ranlexer/wgsl WESL linker (import + DCE + @if)', () => {
  it('links WESL package:: imports, pulls transitive deps, strips dead code, and evaluates @if', () => {
    const result = linkWesl({
      rootModuleName: 'post/main',
      conditions: { USE_F16: false, HIGH_QUALITY: true },
      weslSrc: {
        'sky/horizon.wgsl': `
          fn skyToSunP(d: vec3f) -> f32 { return d.y; }
          fn horizonColorP(d: vec3f) -> vec3f { return vec3f(skyToSunP(d)); }
          fn unusedDeadHelper(x: f32) -> f32 { return x * 999.0; }
        `,
        'post/main.wesl': `
          import package::sky::horizon::horizonColorP;

          @if(USE_F16)
          fn f16OnlyPath() -> f32 { return 1.0; }

          @if(HIGH_QUALITY)
          fn hqPath(d: vec3f) -> vec3f { return horizonColorP(d); }

          @compute @workgroup_size(1)
          fn main() {
            let c = hqPath(vec3f(0.0, 1.0, 0.0));
            _ = c;
          }
        `,
      },
    });

    expect(result.code).not.toMatch(/^\s*import\s+/m);
    expect(result.code).toContain('fn skyToSunP');
    expect(result.code).toContain('fn horizonColorP');
    expect(result.code).toContain('fn hqPath');
    expect(result.code).not.toContain('unusedDeadHelper');
    expect(result.code).not.toContain('f16OnlyPath');
    expect(result.code).not.toContain('@if(');
    expect(result.strippedDeclarations).toContain(
      'sky/horizon::unusedDeadHelper',
    );
    expect(result.strippedDeclarations).toContain('post/main::f16OnlyPath');
  });

  it('adapts cleanly as a wesl-plugin Extension via ranlexerReflectExtension()', async () => {
    const ext = ranlexerReflectExtension({ minify: true, lint: 'error' });
    expect(ext.extensionName).toBe('reflect');
    const js = await ext.emitFn(
      '/project/shaders/main.wesl',
      {
        async weslMain() {
          return 'main';
        },
        async weslSrc() {
          return {
            'util.wgsl':
              'fn scale(x: f32) -> f32 { return x * 2.0; } fn dead() -> f32 { return 0.0; }',
            'main.wesl': `
              import package::util::scale;
              struct U { t: f32, v: vec3f }
              @group(0) @binding(0) var<uniform> u: U;
              @fragment fn fs_main() -> @location(0) vec4f { return vec4f(u.v * scale(u.t), 1.0); }
            `,
          };
        },
      },
      {},
    );
    expect(js).toContain('fn scale');
    expect(js).not.toContain('dead');
    expect(js).toContain('"size":32');
    expect(js).toContain('"name":"fs_main"');
  });

  it('strips nested @if((A && B)) by exact span and renames aliases by tokens without corrupting comments', () => {
    const result = linkWesl({
      rootModuleName: 'main',
      conditions: { A: true, B: true, C: false },
      weslSrc: {
        'util.wgsl': `
          @if((A && B) && !C)
          fn helper(x: f32) -> f32 {
            // comment mentioning helper and @if(FAKE) must stay intact
            return x + 1.0;
          }
        `,
        'main.wesl': `
          import package::util::helper as renamedHelper;
          @compute @workgroup_size(1)
          fn main() {
            let v = renamedHelper(2.0);
            _ = v;
          }
        `,
      },
    });

    expect(result.code).toContain('fn renamedHelper(x: f32) -> f32');
    expect(result.code).toContain(
      '// comment mentioning helper and @if(FAKE) must stay intact',
    );
    expect(result.code).not.toMatch(/@if\s*\(\(A/);
  });
});

describe('ranlexer/wgsl Uniform Buffer packer codegen', () => {
  it('generates W3C Table 15.4.1 DataView writer for scalars, vectors, mat3x3f, and nested structs', () => {
    const src = `
      struct Light {
        dir: vec3f,
        intensity: f32,
      }
      struct Scene {
        normalMat: mat3x3f,
        light: Light,
        flags: u32,
      }
    `;
    const refl = reflectWgsl(parseWgsl(src));
    const packer = generateWgslPacker(refl);

    expect(packer).toContain('export const LIGHT_BYTE_SIZE = 16;');
    expect(packer).toContain('export function packLight(');
    expect(packer).toContain('view.setFloat32(0, data.dir[0], true);');
    expect(packer).toContain('view.setFloat32(8, data.dir[2], true);');
    expect(packer).toContain('view.setFloat32(12, data.intensity, true);');

    expect(packer).toContain('export const SCENE_BYTE_SIZE = 80;');
    // mat3x3f has 3 columns with 16-byte column stride
    expect(packer).toContain('0 + c * 16 + r * 4');
    // nested struct delegates to packLight at offset 48
    expect(packer).toContain('packLight(data.light, target, byteOffset + 48);');
    // u32 scalar at offset 64
    expect(packer).toContain('view.setUint32(64, data.flags, true);');
  });

  it('catches uniform-array-stride-16 and no-duplicate-entry-point diagnostics', () => {
    const src = `
      struct BadUniformArray {
        weights: array<f32, 4>,
        okVecs: array<vec4f, 2>,
      }
      @group(0) @binding(0) var<uniform> u: BadUniformArray;

      @fragment
      fn fs_main() -> @location(0) vec4f { return vec4f(1.0); }

      @fragment
      fn fs_main() -> @location(0) vec4f { return vec4f(0.0); }
    `;
    const diags = lintWgsl(src);
    expect(diags.some((d) => d.rule === 'uniform-array-stride-16')).toBe(true);
    expect(diags.some((d) => d.rule === 'no-duplicate-entry-point')).toBe(true);
    expect(
      diags.find((d) => d.rule === 'uniform-array-stride-16')?.message,
    ).toContain('stride 4 B');
  });
});
