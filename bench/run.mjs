import { performance } from 'node:perf_hooks';
import {
  generateWgslDts,
  generateWgslPacker,
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  reflectWgsl,
  tokenizeWgsl,
} from '../dist/wgsl.js';
import { generateTs, parseTs, stripTypes, tokenizeTs } from '../dist/ts.js';

const WGSL_SAMPLE = Array.from(
  { length: 25 },
  (_, i) => `
struct UniformBlock_${i} {
  sunDir: vec3f,
  intensity: f32,
  uvScale: vec2f,
  exposure: f32,
  roughness: f32,
  modelMat: mat4x4f,
}
@group(0) @binding(${i}) var<uniform> u_${i}: UniformBlock_${i};
@fragment
fn fs_main_${i}(@location(0) uv: vec2f) -> @location(0) vec4f {
  let c = u_${i}.sunDir * u_${i}.intensity;
  let fade = smoothstep(0.1, 0.9, uv.x);
  return vec4f(c * fade, 1.0);
}
`,
).join('\n');

const TS_SAMPLE = Array.from(
  { length: 25 },
  (_, i) => `
export interface Vec3_${i} {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
export class Transform_${i} {
  public readonly scale: number = 1;
  apply(v: Vec3_${i}, factor: number = 2): Vec3_${i} {
    const k: number = (factor * this.scale) as number;
    return { x: v.x * k, y: v.y * k, z: v.z * k } satisfies Vec3_${i};
  }
}
`,
).join('\n');

function bench(name, bytes, iterations, fn) {
  for (let i = 0; i < 10; i++) fn();
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const elapsedMs = performance.now() - t0;
  const avgMs = elapsedMs / iterations;
  const mbPerSec = (bytes * iterations) / (elapsedMs / 1000) / (1024 * 1024);
  console.log(
    `| ${name.padEnd(28)} | ${avgMs.toFixed(3).padStart(8)} ms | ${mbPerSec.toFixed(1).padStart(7)} MB/s |`,
  );
}

const wgslBytes = Buffer.byteLength(WGSL_SAMPLE, 'utf8');
const tsBytes = Buffer.byteLength(TS_SAMPLE, 'utf8');

console.log(
  `ranlexer benchmark (WGSL ${(wgslBytes / 1024).toFixed(1)} KB, TS ${(tsBytes / 1024).toFixed(1)} KB)\n`,
);
console.log('| Benchmark                    |   Avg Time |  Throughput |');
console.log('| ---------------------------- | ---------- | ----------- |');

bench('WGSL tokenizeWgsl', wgslBytes, 200, () => tokenizeWgsl(WGSL_SAMPLE));
bench('WGSL parseWgsl', wgslBytes, 200, () => parseWgsl(WGSL_SAMPLE));
const wgslMod = parseWgsl(WGSL_SAMPLE);
bench('WGSL reflectWgsl', wgslBytes, 200, () => reflectWgsl(wgslMod));
bench('WGSL lintWgsl', wgslBytes, 200, () => lintWgsl(wgslMod));
bench('WGSL minifyWgsl', wgslBytes, 200, () => minifyWgsl(WGSL_SAMPLE));
const wgslRefl = reflectWgsl(wgslMod);
bench('WGSL generateWgslDts (AST)', wgslBytes, 100, () =>
  generateWgslDts(wgslRefl),
);
bench('WGSL generateWgslPacker', wgslBytes, 100, () =>
  generateWgslPacker(wgslRefl),
);

bench('TS tokenizeTs', tsBytes, 200, () => tokenizeTs(TS_SAMPLE));
bench('TS parseTs', tsBytes, 200, () => parseTs(TS_SAMPLE));
const tsAst = parseTs(TS_SAMPLE);
bench('TS generateTs', tsBytes, 200, () => generateTs(tsAst));
bench('TS stripTypes (end-to-end)', tsBytes, 200, () => stripTypes(TS_SAMPLE));
