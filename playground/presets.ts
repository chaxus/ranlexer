export type LangMode = 'wgsl' | 'ts' | 'js';

export interface Preset {
  id: string;
  lang: LangMode;
  label: string;
  file: string;
  code: string;
  defaultTab?: string;
}

export const PRESETS: Preset[] = [
  {
    id: 'wgsl-alignment',
    lang: 'wgsl',
    label: 'WGSL: 16-Byte Alignment Trap',
    file: 'uniforms.wgsl',
    defaultTab: 'layout',
    code: `// W3C WGSL Table 15.4.1 — spot the 4-byte implicit hole!
struct BadUniform {
  sunDir: vec3f,    // offset 0, size 12, align 16
  uvScale: vec2f,   // offset 16 (4 B hole at 12..16!), size 8
}                   // total = 32 B (8 B tail padding)

struct GoodUniform {
  sunDir: vec3f,    // offset 0, size 12
  intensity: f32,   // offset 12, fills the 4 B hole!
  uvScale: vec2f,   // offset 16, size 8
  _pad: vec2f,      // offset 24, explicit 8 B tail
}

@group(0) @binding(0) var<uniform> u: GoodUniform;

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let c = u.sunDir * u.intensity;
  return vec4f(c, 1.0);
}
`,
  },
  {
    id: 'wgsl-lint',
    lang: 'wgsl',
    label: 'WGSL: Lint Footguns (smoothstep / bindings)',
    file: 'lint-demo.wgsl',
    defaultTab: 'lint',
    code: `struct Frame {
  time: f32,
  exposure: f32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(0) var<uniform> dupFrame: Frame;

@fragment
fn fs_main(@location(0) dist: f32) -> @location(0) vec4f {
  // WGSL UB: low >= high in smoothstep
  let fade = smoothstep(1.0, 0.2, dist);
  // Shadows module-scope struct name
  let Frame = fade * frame.exposure;
  return vec4f(Frame, fade, 0.0, 1.0);
}
`,
  },
  {
    id: 'wgsl-wesl',
    lang: 'wgsl',
    label: 'WESL: @if Conditional + DCE',
    file: 'post.wesl',
    defaultTab: 'wesl',
    code: `struct PostUniform {
  exposure: f32,
  fogDensity: f32,
}

@group(0) @binding(0) var<uniform> post: PostUniform;

@if(ENABLE_FOG)
fn applyFog(color: vec3f, dist: f32) -> vec3f {
  let f = exp(-dist * post.fogDensity);
  return mix(vec3f(0.62, 0.68, 0.74), color, f);
}

@if(!ENABLE_FOG)
fn applyFog(color: vec3f, dist: f32) -> vec3f {
  return color;
}

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let base = vec3f(uv, 0.4) * post.exposure;
  return vec4f(applyFog(base, 12.0), 1.0);
}
`,
  },
  {
    id: 'ts-strip',
    lang: 'ts',
    label: 'TS: Interfaces, Generics & Type Stripping',
    file: 'geometry.ts',
    defaultTab: 'strip',
    code: `import type { Matrix4 } from './math';
import { clamp } from './utils';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type Axis = 'x' | 'y' | 'z';

export enum Space {
  Local = 0,
  World = 1,
}

export function scaleVec<T extends Vec3>(v: T, factor: number = 1): Vec3 {
  const k: number = clamp(factor, 0, 10) as number;
  return { x: v.x * k, y: v.y * k, z: v.z * k } satisfies Vec3;
}

export const getAxis = (v: Vec3, axis: Axis): number => v[axis]!;
`,
  },
  {
    id: 'js-ast',
    lang: 'js',
    label: 'JS: Expression + Function AST',
    file: 'example.js',
    defaultTab: 'ast',
    code: `function clamp(x, lo, hi) {
  if (x < lo) {
    return lo;
  }
  if (x > hi) {
    return hi;
  }
  return x;
}

const score = clamp(42, 0, 100);
`,
  },
];
