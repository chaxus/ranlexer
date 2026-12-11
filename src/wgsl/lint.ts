import type { WgslDiagnostic, WgslModule, WgslStructDecl } from './ast';
import { parseWgsl } from './parser';
import { reflectWgsl } from './reflect';

const parseNumericLiteral = (raw: string): number | null => {
  const trimmed = raw.trim().replace(/[fh]$/, '').replace(/\s+/g, '');
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
};

const escapeRegex = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Fast, zero-dependency static WGSL linter for high-signal production footguns:
 * - `no-reverse-smoothstep`: catches `smoothstep(low >= high, x)` (WGSL UB / Tint error)
 * - `no-struct-shadowing`: catches local `let`/`var`/`const` shadowing module-scope `struct`
 * - `no-duplicate-binding`: catches duplicate `@group(g) @binding(b)` declarations
 * - `no-duplicate-entry-point`: catches duplicate `@vertex`/`@fragment`/`@compute` entry point names
 * - `uniform-array-stride-16`: catches `array<T, N>` in `var<uniform>` structs with stride not a multiple of 16 B (W3C WGSL §13.3.1)
 */
export function lintWgsl(
  sourceOrModule: string | WgslModule,
): WgslDiagnostic[] {
  const mod =
    typeof sourceOrModule === 'string'
      ? parseWgsl(sourceOrModule)
      : sourceOrModule;

  const diagnostics: WgslDiagnostic[] = [];
  const structDecls = new Map<string, WgslStructDecl>();
  const uniformRootStructs = new Set<string>();
  const seenBindings = new Map<string, { name: string; line: number }>();
  const seenEntryPoints = new Map<string, { stage: string; line: number }>();

  for (const decl of mod.declarations) {
    if (decl.kind === 'struct') {
      structDecls.set(decl.name, decl);
    } else if (decl.kind === 'var') {
      if (decl.addressSpace === 'uniform' && decl.type?.name) {
        uniformRootStructs.add(decl.type.name);
      }
      const gAttr = decl.attrs.find((a) => a.name === 'group');
      const bAttr = decl.attrs.find((a) => a.name === 'binding');
      if (gAttr?.args[0] && bAttr?.args[0]) {
        const key = `${gAttr.args[0].trim()}:${bAttr.args[0].trim()}`;
        const prev = seenBindings.get(key);
        if (prev) {
          diagnostics.push({
            rule: 'no-duplicate-binding',
            severity: 'error',
            message: `Duplicate @group(${gAttr.args[0].trim()}) @binding(${bAttr.args[0].trim()}) on '${
              decl.name
            }' (already declared on '${prev.name}' at line ${prev.line})`,
            line: decl.span.line,
            column: decl.span.column,
          });
        } else {
          seenBindings.set(key, { name: decl.name, line: decl.span.line });
        }
      }
    } else if (decl.kind === 'fn') {
      const stageAttr = decl.attrs.find(
        (a) =>
          a.name === 'vertex' || a.name === 'fragment' || a.name === 'compute',
      );
      if (stageAttr) {
        const prev = seenEntryPoints.get(decl.name);
        if (prev) {
          diagnostics.push({
            rule: 'no-duplicate-entry-point',
            severity: 'error',
            message: `Duplicate entry point '${decl.name}' (@${stageAttr.name}; already declared as @${prev.stage} at line ${prev.line})`,
            line: decl.span.line,
            column: decl.span.column,
          });
        } else {
          seenEntryPoints.set(decl.name, {
            stage: stageAttr.name,
            line: decl.span.line,
          });
        }
      }
    }
  }

  // W3C WGSL §13.3.1: arrays in uniform address space must have element stride divisible by 16
  if (uniformRootStructs.size > 0) {
    const refl = reflectWgsl(mod);
    const checked = new Set<string>();
    const queue = [...uniformRootStructs];
    while (queue.length > 0) {
      const name = queue.pop()!;
      if (checked.has(name)) continue;
      checked.add(name);
      const layout = refl.structs[name];
      const decl = structDecls.get(name);
      if (!layout || !decl) continue;
      for (const field of layout.fields) {
        if (field.stride != null && field.stride % 16 !== 0) {
          const member = decl.members.find((m) => m.name === field.name);
          diagnostics.push({
            rule: 'uniform-array-stride-16',
            severity: 'error',
            message: `Field '${name}.${field.name}' (${field.type}) has array stride ${field.stride} B in uniform address space; W3C WGSL requires a multiple of 16 B (use vec4 or var<storage>)`,
            line: member?.span.line ?? decl.span.line,
            column: member?.span.column ?? decl.span.column,
          });
        }
        if (structDecls.has(field.type)) {
          queue.push(field.type);
        }
      }
    }
  }

  for (const decl of mod.declarations) {
    if (decl.kind !== 'fn') continue;

    for (const local of decl.locals) {
      if (structDecls.has(local.name)) {
        diagnostics.push({
          rule: 'no-struct-shadowing',
          severity: 'error',
          message: `Local '${local.kind} ${local.name}' in fn '${decl.name}' shadows module-scope struct '${local.name}'`,
          line: local.span.line,
          column: local.span.column,
        });
      }
    }

    for (const call of decl.calls) {
      if (call.callee !== 'smoothstep' || call.args.length < 3) continue;
      const a = call.args[0]!.trim();
      const b = call.args[1]!.trim();

      const low = parseNumericLiteral(a);
      const high = parseNumericLiteral(b);
      if (low != null && high != null && low >= high) {
        diagnostics.push({
          rule: 'no-reverse-smoothstep',
          severity: 'error',
          message: `smoothstep(${a}, ${b}, ...) has low >= high (undefined behavior in WGSL)`,
          line: call.span.line,
          column: call.span.column,
        });
        continue;
      }

      // Pattern 1: smoothstep(x, x * 0.k, ...)
      const scaled = new RegExp(`^${escapeRegex(a)}\\s*\\*\\s*(0\\.\\d+)$`);
      if (scaled.test(b)) {
        diagnostics.push({
          rule: 'no-reverse-smoothstep',
          severity: 'error',
          message: `smoothstep(${a}, ${b}, ...) scales upper edge below lower edge`,
          line: call.span.line,
          column: call.span.column,
        });
        continue;
      }

      // Pattern 2: smoothstep(base + delta, base, ...) or smoothstep(base + delta, base - delta, ...)
      const plusMatch = /^([a-z_][\w.]*)\s*\+\s*[\w.*]+(?:\s+[\w.*]+)*$/i.exec(
        a,
      );
      if (
        plusMatch &&
        (b === plusMatch[1] || b.startsWith(`${plusMatch[1]} -`))
      ) {
        diagnostics.push({
          rule: 'no-reverse-smoothstep',
          severity: 'error',
          message: `smoothstep(${a}, ${b}, ...) reverses edge order`,
          line: call.span.line,
          column: call.span.column,
        });
      }
    }
  }

  return diagnostics;
}
