import MagicString from 'magic-string';
import type { WgslAttr, WgslDeclaration, WgslModule } from './ast';
import { parseWgsl } from './parser';
import { tokenizeWgsl } from './tokenizer';

export interface LinkWeslOptions {
  /** Root module name (e.g. `'post/froxel-inject'` or `'main'`). */
  rootModuleName: string;
  /** Map of module paths (e.g. `'sky/horizon.wgsl'`, `'main.wesl'`) to source strings. */
  weslSrc: Record<string, string>;
  /** WESL `@if(COND)` conditional compilation flags. */
  conditions?: Record<string, boolean>;
  /** Enable Dead Code Elimination for imported modules (default: `true`). */
  dce?: boolean;
}

export interface LinkWeslResult {
  code: string;
  includedModules: string[];
  strippedDeclarations: string[];
}

const normalizeModuleKey = (raw: string): string =>
  raw
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\.(?:wesl|wgsl)$/, '');

/** Recursive-descent boolean evaluator for WESL `@if(...)` expressions (`!`, `&&`, `||`, `(...)`). */
const evalIfCondition = (
  expr: string,
  conditions: Record<string, boolean>,
): boolean => {
  const tokens = tokenizeWgsl(expr, { includeComments: false }).filter(
    (t) => t.kind !== 'eof',
  );
  let pos = 0;

  const parseOr = (): boolean => {
    let left = parseAnd();
    while (tokens[pos]?.value === '||') {
      pos++;
      const right = parseAnd();
      left = left || right;
    }
    return left;
  };

  const parseAnd = (): boolean => {
    let left = parseUnary();
    while (tokens[pos]?.value === '&&') {
      pos++;
      const right = parseUnary();
      left = left && right;
    }
    return left;
  };

  const parseUnary = (): boolean => {
    if (tokens[pos]?.value === '!') {
      pos++;
      return !parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): boolean => {
    const tok = tokens[pos];
    if (!tok) return false;
    if (tok.value === '(') {
      pos++;
      const val = parseOr();
      if (tokens[pos]?.value === ')') pos++;
      return val;
    }
    pos++;
    if (tok.value === 'true') return true;
    if (tok.value === 'false') return false;
    return Boolean(conditions[tok.value]);
  };

  return parseOr();
};

const passesIfAttrs = (
  attrs: WgslAttr[],
  conditions: Record<string, boolean>,
): boolean => {
  for (const attr of attrs) {
    if (attr.name === 'if' && attr.args[0]) {
      if (!evalIfCondition(attr.args[0], conditions)) return false;
    }
  }
  return true;
};

const getDeclName = (decl: WgslDeclaration): string | null =>
  decl.kind === 'const_assert' ? null : decl.name;

const getDeclAttrs = (decl: WgslDeclaration): WgslAttr[] =>
  decl.kind === 'alias' || decl.kind === 'const_assert' ? [] : decl.attrs;

/**
 * Slice a declaration's original source using exact AST spans via `MagicString`,
 * removing `@if(...)` attributes by span without touching comments or nested parens.
 */
const sliceDeclSource = (source: string, decl: WgslDeclaration): string => {
  const attrs = getDeclAttrs(decl);
  const start = attrs[0] ? attrs[0].span.start : decl.span.start;
  let end = decl.span.end;
  if (decl.kind === 'struct' && source[end] === ';') {
    end++;
  }

  const ms = new MagicString(source);
  for (const attr of attrs) {
    if (attr.name !== 'if') continue;
    let removeEnd = attr.span.end;
    while (
      removeEnd < end &&
      (source[removeEnd] === ' ' ||
        source[removeEnd] === '\t' ||
        source[removeEnd] === '\r' ||
        source[removeEnd] === '\n')
    ) {
      removeEnd++;
    }
    ms.remove(attr.span.start, removeEnd);
  }

  return ms.slice(start, end).trim();
};

/**
 * Rename an identifier across a declaration snippet using WGSL token spans (`MagicString`).
 * Never touches comments or substrings inside other identifiers.
 */
const renameIdentByTokens = (
  snippet: string,
  fromName: string,
  toName: string,
): string => {
  if (fromName === toName) return snippet;
  const ms = new MagicString(snippet);
  for (const tok of tokenizeWgsl(snippet, { includeComments: false })) {
    if (tok.kind === 'ident' && tok.value === fromName) {
      ms.overwrite(tok.start, tok.end, toName);
    }
  }
  return ms.toString();
};

const collectIdentRefs = (source: string): Set<string> => {
  const refs = new Set<string>();
  for (const tok of tokenizeWgsl(source, { includeComments: false })) {
    if (tok.kind === 'ident') refs.add(tok.value);
  }
  return refs;
};

const resolveImportModule = (
  fromModule: string,
  segments: string[],
): string => {
  if (segments[0] === 'package') {
    return segments.slice(1).join('/');
  }
  if (segments[0] === 'super') {
    const baseParts = fromModule.split('/').slice(0, -1);
    let idx = 0;
    while (segments[idx] === 'super') {
      baseParts.pop();
      idx++;
    }
    return [...baseParts, ...segments.slice(idx)].join('/');
  }
  return segments.join('/');
};

/**
 * Standard WESL static linker with `@if(...)` conditional compilation and
 * reachability-based Dead Code Elimination (DCE).
 */
export function linkWesl(options: LinkWeslOptions): LinkWeslResult {
  const { rootModuleName, weslSrc, conditions = {}, dce = true } = options;

  const sources = new Map<string, string>();
  const parsed = new Map<string, WgslModule>();

  for (const [key, src] of Object.entries(weslSrc)) {
    const norm = normalizeModuleKey(key);
    sources.set(norm, src);
  }

  const rootKey = normalizeModuleKey(rootModuleName);
  if (!sources.has(rootKey)) {
    throw new Error(
      `[ranlexer/wgsl] WESL root module not found: '${rootModuleName}'`,
    );
  }

  const getModule = (modKey: string): WgslModule => {
    let mod = parsed.get(modKey);
    if (!mod) {
      const src = sources.get(modKey);
      if (src === undefined) {
        throw new Error(`[ranlexer/wgsl] WESL module not found: '${modKey}'`);
      }
      mod = parseWgsl(src);
      parsed.set(modKey, mod);
    }
    return mod;
  };

  const directives = new Set<string>();
  const emittedOrder: Array<{
    modKey: string;
    declName: string;
    code: string;
  }> = [];
  const emittedKeys = new Set<string>();
  const includedModules = new Set<string>([rootKey]);
  const strippedDeclarations: string[] = [];

  const getActiveDecls = (modKey: string): Map<string, WgslDeclaration> => {
    const mod = getModule(modKey);
    const map = new Map<string, WgslDeclaration>();
    for (const dir of mod.directives) {
      const src = sources.get(modKey)!;
      directives.add(src.slice(dir.span.start, dir.span.end).trim());
    }
    for (const decl of mod.declarations) {
      const name = getDeclName(decl);
      if (!name) continue;
      if (!passesIfAttrs(getDeclAttrs(decl), conditions)) {
        strippedDeclarations.push(`${modKey}::${name}`);
        continue;
      }
      map.set(name, decl);
    }
    return map;
  };

  const buildImportMap = (
    modKey: string,
    mod: WgslModule,
  ): Map<string, { modKey: string; symbol: string; alias?: string }> => {
    const map = new Map<
      string,
      { modKey: string; symbol: string; alias?: string }
    >();
    for (const imp of mod.imports) {
      if (imp.items && imp.items.length > 0) {
        const targetMod = resolveImportModule(modKey, imp.path);
        for (const item of imp.items) {
          const localName = item.alias ?? item.name;
          map.set(localName, {
            modKey: targetMod,
            symbol: item.name,
            ...(item.alias ? { alias: item.alias } : {}),
          });
        }
      } else if (imp.path.length >= 2) {
        const symbol = imp.path[imp.path.length - 1]!;
        const targetMod = resolveImportModule(modKey, imp.path.slice(0, -1));
        const localName = imp.alias ?? symbol;
        map.set(localName, {
          modKey: targetMod,
          symbol,
          ...(imp.alias ? { alias: imp.alias } : {}),
        });
      }
    }
    return map;
  };

  /** Emit a single symbol from an imported module + its transitive dependencies. */
  const requireSymbol = (
    modKey: string,
    symbolName: string,
    alias?: string,
  ): void => {
    const uniqueKey = `${modKey}::${symbolName}`;
    if (emittedKeys.has(uniqueKey)) return;
    emittedKeys.add(uniqueKey);
    includedModules.add(modKey);

    const mod = getModule(modKey);
    const src = sources.get(modKey)!;
    const declMap = getActiveDecls(modKey);
    const decl = declMap.get(symbolName);
    if (!decl) {
      throw new Error(
        `[ranlexer/wgsl] Symbol '${symbolName}' not found in WESL module '${modKey}'`,
      );
    }

    const importMap = buildImportMap(modKey, mod);
    const declCode = sliceDeclSource(src, decl);
    const refs = collectIdentRefs(declCode);

    for (const ref of refs) {
      if (ref === symbolName) continue;
      if (declMap.has(ref)) {
        requireSymbol(modKey, ref);
      } else if (importMap.has(ref)) {
        const target = importMap.get(ref)!;
        requireSymbol(target.modKey, target.symbol, target.alias);
      }
    }

    const finalCode =
      alias && alias !== symbolName
        ? renameIdentByTokens(declCode, symbolName, alias)
        : declCode;

    emittedOrder.push({
      modKey,
      declName: alias ?? symbolName,
      code: finalCode,
    });
  };

  const rootMod = getModule(rootKey);
  const rootSrc = sources.get(rootKey)!;
  const rootImportMap = buildImportMap(rootKey, rootMod);

  for (const dir of rootMod.directives) {
    directives.add(rootSrc.slice(dir.span.start, dir.span.end).trim());
  }

  const rootDeclSnippets: string[] = [];
  const rootReferencedIdents = new Set<string>();
  for (const decl of rootMod.declarations) {
    if (!passesIfAttrs(getDeclAttrs(decl), conditions)) {
      const name = getDeclName(decl);
      if (name) strippedDeclarations.push(`${rootKey}::${name}`);
      continue;
    }
    const snippet = sliceDeclSource(rootSrc, decl);
    rootDeclSnippets.push(snippet);
    for (const ref of collectIdentRefs(snippet)) {
      rootReferencedIdents.add(ref);
    }
  }

  for (const [localName, target] of rootImportMap.entries()) {
    if (!dce || rootReferencedIdents.has(localName)) {
      requireSymbol(target.modKey, target.symbol, target.alias);
    } else {
      strippedDeclarations.push(`${target.modKey}::${target.symbol}`);
    }
  }

  if (dce) {
    for (const modKey of includedModules) {
      if (modKey === rootKey) continue;
      const mod = getModule(modKey);
      for (const decl of mod.declarations) {
        const name = getDeclName(decl);
        if (!name) continue;
        if (!emittedKeys.has(`${modKey}::${name}`)) {
          strippedDeclarations.push(`${modKey}::${name}`);
        }
      }
    }
  }

  const sections: string[] = [];
  if (directives.size > 0) {
    sections.push([...directives].join('\n'));
  }
  for (const item of emittedOrder) {
    sections.push(item.code);
  }
  sections.push(...rootDeclSnippets);

  return {
    code: sections.join('\n\n') + '\n',
    includedModules: [...includedModules],
    strippedDeclarations,
  };
}
