import type {
  WgslAttr,
  WgslBindingInfo,
  WgslEntryPointInfo,
  WgslModule,
  WgslReflection,
  WgslStructDecl,
  WgslStructFieldLayout,
  WgslStructLayout,
  WgslTypeRef,
} from './ast';
import { parseWgsl } from './parser';

interface TypeSizeAlign {
  align: number;
  size: number;
  stride?: number;
}

const roundUp = (align: number, value: number): number =>
  align <= 1 ? value : Math.ceil(value / align) * align;

const SCALAR_LAYOUTS: Record<string, TypeSizeAlign> = {
  f32: { align: 4, size: 4 },
  i32: { align: 4, size: 4 },
  u32: { align: 4, size: 4 },
  f16: { align: 2, size: 2 },
  bool: { align: 4, size: 4 },
};

const SHORTHAND_VEC: Record<string, [number, string]> = {
  vec2f: [2, 'f32'],
  vec3f: [3, 'f32'],
  vec4f: [4, 'f32'],
  vec2i: [2, 'i32'],
  vec3i: [3, 'i32'],
  vec4i: [4, 'i32'],
  vec2u: [2, 'u32'],
  vec3u: [3, 'u32'],
  vec4u: [4, 'u32'],
  vec2h: [2, 'f16'],
  vec3h: [3, 'f16'],
  vec4h: [4, 'f16'],
};

const SHORTHAND_MAT: Record<string, [number, number, string]> = {
  mat2x2f: [2, 2, 'f32'],
  mat2x3f: [2, 3, 'f32'],
  mat2x4f: [2, 4, 'f32'],
  mat3x2f: [3, 2, 'f32'],
  mat3x3f: [3, 3, 'f32'],
  mat3x4f: [3, 4, 'f32'],
  mat4x2f: [4, 2, 'f32'],
  mat4x3f: [4, 3, 'f32'],
  mat4x4f: [4, 4, 'f32'],
  mat2x2h: [2, 2, 'f16'],
  mat2x3h: [2, 3, 'f16'],
  mat2x4h: [2, 4, 'f16'],
  mat3x2h: [3, 2, 'f16'],
  mat3x3h: [3, 3, 'f16'],
  mat3x4h: [3, 4, 'f16'],
  mat4x2h: [4, 2, 'f16'],
  mat4x3h: [4, 3, 'f16'],
  mat4x4h: [4, 4, 'f16'],
};

const parseIntLiteral = (
  raw: string | undefined,
  consts: Map<string, number>,
): number | null => {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (consts.has(trimmed)) return consts.get(trimmed)!;
  const cleaned = trimmed.replace(/[iu]$/, '');
  if (/^0x[0-9a-f]+$/i.test(cleaned)) return Number.parseInt(cleaned, 16);
  if (/^-?\d+$/.test(cleaned)) return Number.parseInt(cleaned, 10);
  return null;
};

const findAttrInt = (
  attrs: WgslAttr[],
  name: string,
  consts: Map<string, number>,
): number | null => {
  const attr = attrs.find((a) => a.name === name);
  if (!attr || !attr.args[0]) return null;
  return parseIntLiteral(attr.args[0], consts);
};

const vecLayout = (lanes: number, elem: TypeSizeAlign): TypeSizeAlign => ({
  align: (lanes === 3 ? 4 : lanes) * elem.size,
  size: lanes * elem.size,
});

const matLayout = (
  cols: number,
  rows: number,
  elem: TypeSizeAlign,
): TypeSizeAlign => {
  const colVec = vecLayout(rows, elem);
  const colStride = roundUp(colVec.align, colVec.size);
  return {
    align: colVec.align,
    size: cols * colStride,
    stride: colStride,
  };
};

const classifyBinding = (
  addressSpace: string | undefined,
  typeName: string,
): WgslBindingInfo['kind'] => {
  if (addressSpace === 'uniform') return 'uniform';
  if (addressSpace === 'storage') return 'storage';
  if (typeName.startsWith('texture_')) return 'texture';
  if (typeName.startsWith('sampler')) return 'sampler';
  return 'other';
};

export function reflectWgsl(
  sourceOrModule: string | WgslModule,
): WgslReflection {
  const mod =
    typeof sourceOrModule === 'string'
      ? parseWgsl(sourceOrModule)
      : sourceOrModule;

  const aliases = new Map<string, WgslTypeRef>();
  const constInts = new Map<string, number>();
  const structDecls = new Map<string, WgslStructDecl>();

  for (const decl of mod.declarations) {
    if (decl.kind === 'alias') {
      aliases.set(decl.name, decl.type);
    } else if (decl.kind === 'const' && decl.init) {
      const val = parseIntLiteral(decl.init, constInts);
      if (val != null) constInts.set(decl.name, val);
    } else if (decl.kind === 'struct') {
      structDecls.set(decl.name, decl);
    }
  }

  const structLayouts = new Map<string, WgslStructLayout>();

  const resolveTypeLayout = (typeRef: WgslTypeRef): TypeSizeAlign | null => {
    if (aliases.has(typeRef.name)) {
      return resolveTypeLayout(aliases.get(typeRef.name)!);
    }
    if (SCALAR_LAYOUTS[typeRef.name]) {
      return SCALAR_LAYOUTS[typeRef.name]!;
    }
    if (SHORTHAND_VEC[typeRef.name]) {
      const [lanes, scalar] = SHORTHAND_VEC[typeRef.name]!;
      return vecLayout(lanes, SCALAR_LAYOUTS[scalar]!);
    }
    if (SHORTHAND_MAT[typeRef.name]) {
      const [cols, rows, scalar] = SHORTHAND_MAT[typeRef.name]!;
      return matLayout(cols, rows, SCALAR_LAYOUTS[scalar]!);
    }
    if (typeRef.name === 'atomic') {
      return { align: 4, size: 4 };
    }
    const vecMatch = /^vec([234])$/.exec(typeRef.name);
    if (vecMatch && typeRef.templateArgs[0]) {
      const elemArg = typeRef.templateArgs[0];
      const elemLayout =
        typeof elemArg === 'string'
          ? (SCALAR_LAYOUTS[elemArg] ?? null)
          : resolveTypeLayout(elemArg);
      if (!elemLayout) return null;
      return vecLayout(Number(vecMatch[1]), elemLayout);
    }
    const matMatch = /^mat([234])x([234])$/.exec(typeRef.name);
    if (matMatch && typeRef.templateArgs[0]) {
      const elemArg = typeRef.templateArgs[0];
      const elemLayout =
        typeof elemArg === 'string'
          ? (SCALAR_LAYOUTS[elemArg] ?? null)
          : resolveTypeLayout(elemArg);
      if (!elemLayout) return null;
      return matLayout(Number(matMatch[1]), Number(matMatch[2]), elemLayout);
    }
    if (typeRef.name === 'array' && typeRef.templateArgs[0]) {
      const elemArg = typeRef.templateArgs[0];
      const elemLayout =
        typeof elemArg === 'string'
          ? (SCALAR_LAYOUTS[elemArg] ?? null)
          : resolveTypeLayout(elemArg);
      if (!elemLayout) return null;
      const stride = roundUp(elemLayout.align, elemLayout.size);
      const countArg = typeRef.templateArgs[1];
      if (!countArg) {
        return { align: elemLayout.align, size: 0, stride };
      }
      const countRaw = typeof countArg === 'string' ? countArg : countArg.raw;
      const count = parseIntLiteral(countRaw, constInts);
      if (count == null) {
        return { align: elemLayout.align, size: 0, stride };
      }
      return { align: elemLayout.align, size: count * stride, stride };
    }
    if (structDecls.has(typeRef.name)) {
      const layout = computeStructLayout(structDecls.get(typeRef.name)!);
      return layout ? { align: layout.align, size: layout.size } : null;
    }
    return null;
  };

  const computeStructLayout = (
    decl: WgslStructDecl,
  ): WgslStructLayout | null => {
    if (structLayouts.has(decl.name)) return structLayouts.get(decl.name)!;
    const fields: WgslStructFieldLayout[] = [];
    let offset = 0;
    let maxAlign = 1;

    for (const member of decl.members) {
      const base = resolveTypeLayout(member.type);
      if (!base) return null;
      const customAlign = findAttrInt(member.attrs, 'align', constInts);
      const customSize = findAttrInt(member.attrs, 'size', constInts);
      const align = customAlign ?? base.align;
      const size = customSize ?? base.size;
      offset = roundUp(align, offset);
      fields.push({
        name: member.name,
        type: member.type.raw,
        offset,
        size,
        align,
        ...(base.stride !== undefined ? { stride: base.stride } : {}),
      });
      offset += size;
      if (align > maxAlign) maxAlign = align;
    }

    const layout: WgslStructLayout = {
      name: decl.name,
      align: maxAlign,
      size: roundUp(maxAlign, offset),
      fields,
    };
    structLayouts.set(decl.name, layout);
    return layout;
  };

  const structs: Record<string, WgslStructLayout> = {};
  for (const decl of structDecls.values()) {
    const layout = computeStructLayout(decl);
    if (layout) structs[decl.name] = layout;
  }

  const bindings: WgslBindingInfo[] = [];
  const entryPoints: WgslEntryPointInfo[] = [];

  for (const decl of mod.declarations) {
    if (decl.kind === 'var') {
      const group = findAttrInt(decl.attrs, 'group', constInts);
      const binding = findAttrInt(decl.attrs, 'binding', constInts);
      if (group != null && binding != null) {
        const typeRaw = decl.type?.raw ?? 'unknown';
        bindings.push({
          group,
          binding,
          name: decl.name,
          ...(decl.addressSpace ? { addressSpace: decl.addressSpace } : {}),
          ...(decl.accessMode ? { accessMode: decl.accessMode } : {}),
          type: typeRaw,
          kind: classifyBinding(decl.addressSpace, decl.type?.name ?? ''),
        });
      }
    } else if (decl.kind === 'fn') {
      const stageAttr = decl.attrs.find(
        (a) =>
          a.name === 'vertex' || a.name === 'fragment' || a.name === 'compute',
      );
      if (stageAttr) {
        const wgAttr = decl.attrs.find((a) => a.name === 'workgroup_size');
        let workgroupSize: [number, number, number] | undefined;
        if (wgAttr) {
          const x = parseIntLiteral(wgAttr.args[0], constInts) ?? 1;
          const y = parseIntLiteral(wgAttr.args[1], constInts) ?? 1;
          const z = parseIntLiteral(wgAttr.args[2], constInts) ?? 1;
          workgroupSize = [x, y, z];
        }
        entryPoints.push({
          stage: stageAttr.name as WgslEntryPointInfo['stage'],
          name: decl.name,
          ...(workgroupSize ? { workgroupSize } : {}),
        });
      }
    }
  }

  bindings.sort((a, b) => a.group - b.group || a.binding - b.binding);

  return {
    structs,
    bindings,
    entryPoints,
    directives: mod.directives,
    imports: mod.imports,
  };
}

export function generateWgslDts(reflection: WgslReflection): string {
  const structEntries = Object.entries(reflection.structs)
    .map(([name, layout]) => {
      const fields = layout.fields
        .map(
          (f) =>
            `    readonly ${f.name}: { readonly offset: ${
              f.offset
            }; readonly size: ${f.size}; readonly align: ${
              f.align
            }; readonly type: ${JSON.stringify(f.type)} };`,
        )
        .join('\n');
      return `  readonly ${name}: {\n    readonly size: ${layout.size};\n    readonly align: ${layout.align};\n    readonly fields: {\n${fields}\n    };\n  };`;
    })
    .join('\n');

  const bindingEntries = reflection.bindings
    .map(
      (b) =>
        `  readonly { readonly group: ${b.group}; readonly binding: ${
          b.binding
        }; readonly name: ${JSON.stringify(
          b.name,
        )}; readonly kind: ${JSON.stringify(
          b.kind,
        )}; readonly type: ${JSON.stringify(b.type)} }`,
    )
    .join(',\n');

  const entryPointEntries = reflection.entryPoints
    .map(
      (e) =>
        `  readonly { readonly stage: ${JSON.stringify(
          e.stage,
        )}; readonly name: ${JSON.stringify(e.name)} }`,
    )
    .join(',\n');

  return [
    'declare const code: string;',
    'export default code;',
    'export declare const structs: {',
    structEntries,
    '};',
    'export declare const bindings: readonly [',
    bindingEntries,
    '];',
    'export declare const entryPoints: readonly [',
    entryPointEntries,
    '];',
    '',
  ].join('\n');
}
