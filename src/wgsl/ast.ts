export interface WgslSpan {
  start: number;
  end: number;
  line: number;
  column: number;
}

export type WgslTokenKind =
  | 'keyword'
  | 'ident'
  | 'number'
  | 'punct'
  | 'comment'
  | 'eof';

export interface WgslToken extends WgslSpan {
  kind: WgslTokenKind;
  value: string;
}

export interface WgslAttr {
  name: string;
  args: string[];
  span: WgslSpan;
}

export interface WgslTypeRef {
  name: string;
  templateArgs: Array<WgslTypeRef | string>;
  raw: string;
  span: WgslSpan;
}

export interface WgslDirective {
  kind: 'enable' | 'requires' | 'diagnostic';
  values: string[];
  span: WgslSpan;
}

export interface WgslImport {
  path: string[];
  items?: Array<{ name: string; alias?: string }>;
  alias?: string;
  span: WgslSpan;
}

export interface WgslStructMember {
  attrs: WgslAttr[];
  name: string;
  type: WgslTypeRef;
  span: WgslSpan;
}

export interface WgslStructDecl {
  kind: 'struct';
  attrs: WgslAttr[];
  name: string;
  members: WgslStructMember[];
  span: WgslSpan;
}

export interface WgslAliasDecl {
  kind: 'alias';
  name: string;
  type: WgslTypeRef;
  span: WgslSpan;
}

export interface WgslVarDecl {
  kind: 'var' | 'const' | 'override' | 'let';
  attrs: WgslAttr[];
  addressSpace?: string;
  accessMode?: string;
  name: string;
  type?: WgslTypeRef;
  init?: string;
  span: WgslSpan;
}

export interface WgslParam {
  attrs: WgslAttr[];
  name: string;
  type: WgslTypeRef;
  span: WgslSpan;
}

export interface WgslCallSite {
  callee: string;
  args: string[];
  span: WgslSpan;
}

export interface WgslLocalDecl {
  kind: 'let' | 'var' | 'const';
  name: string;
  span: WgslSpan;
}

export interface WgslFnDecl {
  kind: 'fn';
  attrs: WgslAttr[];
  name: string;
  params: WgslParam[];
  returnAttrs: WgslAttr[];
  returnType?: WgslTypeRef;
  locals: WgslLocalDecl[];
  calls: WgslCallSite[];
  span: WgslSpan;
}

export interface WgslConstAssertDecl {
  kind: 'const_assert';
  expr: string;
  span: WgslSpan;
}

export type WgslDeclaration =
  | WgslStructDecl
  | WgslAliasDecl
  | WgslVarDecl
  | WgslFnDecl
  | WgslConstAssertDecl;

export interface WgslModule {
  directives: WgslDirective[];
  imports: WgslImport[];
  declarations: WgslDeclaration[];
  tokens: WgslToken[];
}

export interface WgslStructFieldLayout {
  name: string;
  type: string;
  offset: number;
  size: number;
  align: number;
  stride?: number;
}

export interface WgslStructLayout {
  name: string;
  size: number;
  align: number;
  fields: WgslStructFieldLayout[];
}

export interface WgslBindingInfo {
  group: number;
  binding: number;
  name: string;
  addressSpace?: string;
  accessMode?: string;
  type: string;
  kind: 'uniform' | 'storage' | 'texture' | 'sampler' | 'other';
}

export interface WgslEntryPointInfo {
  stage: 'vertex' | 'fragment' | 'compute';
  name: string;
  workgroupSize?: [number, number, number];
}

export interface WgslReflection {
  structs: Record<string, WgslStructLayout>;
  bindings: WgslBindingInfo[];
  entryPoints: WgslEntryPointInfo[];
  directives: WgslDirective[];
  imports: WgslImport[];
}

export interface WgslDiagnostic {
  rule: string;
  severity: 'error' | 'warning';
  message: string;
  line: number;
  column: number;
}
