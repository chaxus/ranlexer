import type { WgslDiagnostic, WgslModule } from './ast';
import { parseWgsl } from './parser';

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
 */
export function lintWgsl(
  sourceOrModule: string | WgslModule,
): WgslDiagnostic[] {
  const mod =
    typeof sourceOrModule === 'string'
      ? parseWgsl(sourceOrModule)
      : sourceOrModule;

  const diagnostics: WgslDiagnostic[] = [];
  const structNames = new Set<string>();
  const seenBindings = new Map<string, { name: string; line: number }>();

  for (const decl of mod.declarations) {
    if (decl.kind === 'struct') {
      structNames.add(decl.name);
    } else if (decl.kind === 'var') {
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
    }
  }

  for (const decl of mod.declarations) {
    if (decl.kind !== 'fn') continue;

    for (const local of decl.locals) {
      if (structNames.has(local.name)) {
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
      if (low !== null && high !== null && low >= high) {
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
