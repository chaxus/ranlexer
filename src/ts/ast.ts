import makeLegalIdentifier from '../utils/makeLegalIdentifier';

export interface TsSpan {
  start: number;
  end: number;
  line: number;
  column: number;
}

export interface TsNodeBase {
  type: string;
  start?: number;
  end?: number;
  leadingComment?: string;
}

export interface TsProgram extends TsNodeBase {
  type: 'Program';
  body: TsStatement[];
}

// ─── Statements & Declarations ────────────────────────────────────────────────

export type TsStatement =
  | TsImportDeclaration
  | TsExportNamedDeclaration
  | TsExportDefaultDeclaration
  | TsExportAllDeclaration
  | TsVariableDeclaration
  | TsFunctionDeclaration
  | TsClassDeclaration
  | TsInterfaceDeclaration
  | TsTypeAliasDeclaration
  | TsEnumDeclaration
  | TsReturnStatement
  | TsThrowStatement
  | TsBreakStatement
  | TsContinueStatement
  | TsIfStatement
  | TsSwitchStatement
  | TsTryStatement
  | TsForStatement
  | TsWhileStatement
  | TsBlockStatement
  | TsExpressionStatement;

export interface TsImportSpecifier extends TsNodeBase {
  type: 'ImportSpecifier';
  imported: TsIdentifier;
  local: TsIdentifier;
  importKind?: 'type' | 'value';
}

export interface TsImportDefaultSpecifier extends TsNodeBase {
  type: 'ImportDefaultSpecifier';
  local: TsIdentifier;
}

export interface TsImportNamespaceSpecifier extends TsNodeBase {
  type: 'ImportNamespaceSpecifier';
  local: TsIdentifier;
}

export interface TsImportDeclaration extends TsNodeBase {
  type: 'ImportDeclaration';
  importKind?: 'type' | 'value';
  specifiers: Array<
    TsImportSpecifier | TsImportDefaultSpecifier | TsImportNamespaceSpecifier
  >;
  source: TsLiteral;
}

export interface TsExportSpecifier extends TsNodeBase {
  type: 'ExportSpecifier';
  local: TsIdentifier;
  exported: TsIdentifier;
  exportKind?: 'type' | 'value';
}

export interface TsExportNamedDeclaration extends TsNodeBase {
  type: 'ExportNamedDeclaration';
  exportKind?: 'type' | 'value';
  declaration: TsStatement | null;
  specifiers: TsExportSpecifier[];
  source: TsLiteral | null;
}

export interface TsExportDefaultDeclaration extends TsNodeBase {
  type: 'ExportDefaultDeclaration';
  declaration: TsStatement | TsExpression;
}

export interface TsExportAllDeclaration extends TsNodeBase {
  type: 'ExportAllDeclaration';
  exportKind?: 'type' | 'value';
  source: TsLiteral;
  exported: TsIdentifier | null;
}

export interface TsVariableDeclarator extends TsNodeBase {
  type: 'VariableDeclarator';
  id: TsIdentifier;
  init: TsExpression | null;
}

export interface TsVariableDeclaration extends TsNodeBase {
  type: 'VariableDeclaration';
  kind: 'const' | 'let' | 'var';
  declare?: boolean;
  declarations: TsVariableDeclarator[];
}

export interface TsParameter extends TsNodeBase {
  type: 'Parameter';
  name: TsIdentifier;
  optional?: boolean;
  rest?: boolean;
  defaultValue?: TsExpression | null;
}

export interface TsFunctionDeclaration extends TsNodeBase {
  type: 'FunctionDeclaration';
  id: TsIdentifier | null;
  async?: boolean;
  declare?: boolean;
  typeParameters?: TsTypeParameterDeclaration | null;
  params: TsParameter[];
  returnType?: TsTypeAnnotation | null;
  body: TsBlockStatement | null;
}

export interface TsInterfaceDeclaration extends TsNodeBase {
  type: 'TSInterfaceDeclaration';
  id: TsIdentifier;
  declare?: boolean;
  typeParameters?: TsTypeParameterDeclaration | null;
  extends?: TsTypeReference[];
  body: TsInterfaceBody;
}

export interface TsInterfaceBody extends TsNodeBase {
  type: 'TSInterfaceBody';
  body: TsPropertySignature[];
}

export interface TsPropertySignature extends TsNodeBase {
  type: 'TSPropertySignature';
  key: TsIdentifier | TsLiteral;
  readonly?: boolean;
  optional?: boolean;
  typeAnnotation: TsTypeAnnotation;
}

export interface TsTypeAliasDeclaration extends TsNodeBase {
  type: 'TSTypeAliasDeclaration';
  id: TsIdentifier;
  declare?: boolean;
  typeParameters?: TsTypeParameterDeclaration | null;
  typeAnnotation: TsTypeNode;
}

export interface TsEnumMember extends TsNodeBase {
  type: 'TSEnumMember';
  id: TsIdentifier | TsLiteral;
  initializer?: TsExpression | null;
}

export interface TsEnumDeclaration extends TsNodeBase {
  type: 'TSEnumDeclaration';
  id: TsIdentifier;
  const?: boolean;
  declare?: boolean;
  members: TsEnumMember[];
}

export interface TsBlockStatement extends TsNodeBase {
  type: 'BlockStatement';
  body: TsStatement[];
}

export interface TsReturnStatement extends TsNodeBase {
  type: 'ReturnStatement';
  argument: TsExpression | null;
}

export interface TsIfStatement extends TsNodeBase {
  type: 'IfStatement';
  test: TsExpression;
  consequent: TsStatement;
  alternate: TsStatement | null;
}

export interface TsForStatement extends TsNodeBase {
  type: 'ForStatement';
  init: TsVariableDeclaration | TsExpression | null;
  test: TsExpression | null;
  update: TsExpression | null;
  body: TsStatement;
}

export interface TsWhileStatement extends TsNodeBase {
  type: 'WhileStatement';
  test: TsExpression;
  body: TsStatement;
}

export interface TsThrowStatement extends TsNodeBase {
  type: 'ThrowStatement';
  argument: TsExpression;
}

export interface TsBreakStatement extends TsNodeBase {
  type: 'BreakStatement';
  label?: TsIdentifier | null;
}

export interface TsContinueStatement extends TsNodeBase {
  type: 'ContinueStatement';
  label?: TsIdentifier | null;
}

export interface TsSwitchCase extends TsNodeBase {
  type: 'SwitchCase';
  test: TsExpression | null;
  consequent: TsStatement[];
}

export interface TsSwitchStatement extends TsNodeBase {
  type: 'SwitchStatement';
  discriminant: TsExpression;
  cases: TsSwitchCase[];
}

export interface TsCatchClause extends TsNodeBase {
  type: 'CatchClause';
  param: TsIdentifier | null;
  body: TsBlockStatement;
}

export interface TsTryStatement extends TsNodeBase {
  type: 'TryStatement';
  block: TsBlockStatement;
  handler: TsCatchClause | null;
  finalizer: TsBlockStatement | null;
}

export interface TsClassProperty extends TsNodeBase {
  type: 'PropertyDefinition';
  key: TsIdentifier | TsLiteral;
  accessibility?: 'public' | 'private' | 'protected';
  readonly?: boolean;
  static?: boolean;
  typeAnnotation?: TsTypeAnnotation | null;
  value?: TsExpression | null;
}

export interface TsMethodDefinition extends TsNodeBase {
  type: 'MethodDefinition';
  key: TsIdentifier | TsLiteral;
  kind: 'constructor' | 'method' | 'get' | 'set';
  accessibility?: 'public' | 'private' | 'protected';
  static?: boolean;
  async?: boolean;
  params: TsParameter[];
  returnType?: TsTypeAnnotation | null;
  body: TsBlockStatement;
}

export interface TsClassDeclaration extends TsNodeBase {
  type: 'ClassDeclaration';
  id: TsIdentifier | null;
  declare?: boolean;
  typeParameters?: TsTypeParameterDeclaration | null;
  superClass?: TsIdentifier | null;
  implements?: TsTypeReference[];
  body: Array<TsClassProperty | TsMethodDefinition>;
}

export interface TsParseError {
  message: string;
  line: number;
  column: number;
  start: number;
  end: number;
}

export interface TsParseResult {
  program: TsProgram;
  errors: TsParseError[];
}

export interface TsExpressionStatement extends TsNodeBase {
  type: 'ExpressionStatement';
  expression: TsExpression;
}

// ─── Expressions ──────────────────────────────────────────────────────────────

export type TsExpression =
  | TsIdentifier
  | TsLiteral
  | TsBinaryExpression
  | TsUnaryExpression
  | TsUpdateExpression
  | TsAssignmentExpression
  | TsCallExpression
  | TsNewExpression
  | TsMemberExpression
  | TsArrayExpression
  | TsObjectExpression
  | TsArrowFunctionExpression
  | TsConditionalExpression
  | TsParenthesizedExpression
  | TsAsExpression
  | TsSatisfiesExpression
  | TsNonNullExpression;

export interface TsIdentifier extends TsNodeBase {
  type: 'Identifier';
  name: string;
  typeAnnotation?: TsTypeAnnotation | null;
}

export interface TsLiteral extends TsNodeBase {
  type: 'Literal';
  value: string | number | boolean | null;
  raw: string;
}

export interface TsBinaryExpression extends TsNodeBase {
  type: 'BinaryExpression';
  operator: string;
  left: TsExpression;
  right: TsExpression;
}

export interface TsUnaryExpression extends TsNodeBase {
  type: 'UnaryExpression';
  operator: string;
  argument: TsExpression;
  prefix: boolean;
}

export interface TsUpdateExpression extends TsNodeBase {
  type: 'UpdateExpression';
  operator: '++' | '--';
  argument: TsExpression;
  prefix: boolean;
}

export interface TsAssignmentExpression extends TsNodeBase {
  type: 'AssignmentExpression';
  operator: string;
  left: TsExpression;
  right: TsExpression;
}

export interface TsCallExpression extends TsNodeBase {
  type: 'CallExpression';
  callee: TsExpression;
  typeArguments?: TsTypeParameterInstantiation | null;
  arguments: TsExpression[];
}

export interface TsNewExpression extends TsNodeBase {
  type: 'NewExpression';
  callee: TsExpression;
  typeArguments?: TsTypeParameterInstantiation | null;
  arguments: TsExpression[];
}

export interface TsMemberExpression extends TsNodeBase {
  type: 'MemberExpression';
  object: TsExpression;
  property: TsExpression;
  computed: boolean;
  optional?: boolean;
}

export interface TsArrayExpression extends TsNodeBase {
  type: 'ArrayExpression';
  elements: TsExpression[];
}

export interface TsObjectProperty extends TsNodeBase {
  type: 'Property';
  key: TsIdentifier | TsLiteral;
  value: TsExpression;
  shorthand?: boolean;
}

export interface TsObjectExpression extends TsNodeBase {
  type: 'ObjectExpression';
  properties: TsObjectProperty[];
}

export interface TsArrowFunctionExpression extends TsNodeBase {
  type: 'ArrowFunctionExpression';
  async?: boolean;
  typeParameters?: TsTypeParameterDeclaration | null;
  params: TsParameter[];
  returnType?: TsTypeAnnotation | null;
  body: TsBlockStatement | TsExpression;
}

export interface TsConditionalExpression extends TsNodeBase {
  type: 'ConditionalExpression';
  test: TsExpression;
  consequent: TsExpression;
  alternate: TsExpression;
}

export interface TsParenthesizedExpression extends TsNodeBase {
  type: 'ParenthesizedExpression';
  expression: TsExpression;
}

export interface TsAsExpression extends TsNodeBase {
  type: 'TSAsExpression';
  expression: TsExpression;
  typeAnnotation: TsTypeNode;
}

export interface TsSatisfiesExpression extends TsNodeBase {
  type: 'TSSatisfiesExpression';
  expression: TsExpression;
  typeAnnotation: TsTypeNode;
}

export interface TsNonNullExpression extends TsNodeBase {
  type: 'TSNonNullExpression';
  expression: TsExpression;
}

// ─── TypeScript Type Nodes ────────────────────────────────────────────────────

export type TsKeywordTypeName =
  | 'number'
  | 'string'
  | 'boolean'
  | 'void'
  | 'any'
  | 'unknown'
  | 'never'
  | 'null'
  | 'undefined'
  | 'bigint'
  | 'symbol'
  | 'object';

export type TsTypeNode =
  | TsKeywordType
  | TsTypeReference
  | TsTypeLiteral
  | TsTupleType
  | TsArrayType
  | TsUnionType
  | TsIntersectionType
  | TsTypeOperator
  | TsLiteralType
  | TsFunctionType
  | TsParenthesizedType;

export interface TsTypeAnnotation extends TsNodeBase {
  type: 'TSTypeAnnotation';
  typeAnnotation: TsTypeNode;
}

export interface TsTypeParameter extends TsNodeBase {
  type: 'TSTypeParameter';
  name: TsIdentifier;
  constraint?: TsTypeNode | null;
  default?: TsTypeNode | null;
}

export interface TsTypeParameterDeclaration extends TsNodeBase {
  type: 'TSTypeParameterDeclaration';
  params: TsTypeParameter[];
}

export interface TsTypeParameterInstantiation extends TsNodeBase {
  type: 'TSTypeParameterInstantiation';
  params: TsTypeNode[];
}

export interface TsKeywordType extends TsNodeBase {
  type: 'TSKeywordType';
  keyword: TsKeywordTypeName;
}

export interface TsTypeReference extends TsNodeBase {
  type: 'TSTypeReference';
  typeName: TsIdentifier;
  typeArguments?: TsTypeParameterInstantiation | null;
}

export interface TsTypeLiteral extends TsNodeBase {
  type: 'TSTypeLiteral';
  members: TsPropertySignature[];
}

export interface TsTupleType extends TsNodeBase {
  type: 'TSTupleType';
  elementTypes: TsTypeNode[];
}

export interface TsArrayType extends TsNodeBase {
  type: 'TSArrayType';
  elementType: TsTypeNode;
}

export interface TsUnionType extends TsNodeBase {
  type: 'TSUnionType';
  types: TsTypeNode[];
}

export interface TsIntersectionType extends TsNodeBase {
  type: 'TSIntersectionType';
  types: TsTypeNode[];
}

export interface TsTypeOperator extends TsNodeBase {
  type: 'TSTypeOperator';
  operator: 'readonly' | 'keyof' | 'typeof';
  typeAnnotation: TsTypeNode;
}

export interface TsLiteralType extends TsNodeBase {
  type: 'TSLiteralType';
  literal: TsLiteral;
}

export interface TsFunctionType extends TsNodeBase {
  type: 'TSFunctionType';
  params: TsParameter[];
  returnType: TsTypeAnnotation;
}

export interface TsParenthesizedType extends TsNodeBase {
  type: 'TSParenthesizedType';
  typeAnnotation: TsTypeNode;
}

// ─── Safe AST Factory Builders (`t.*`) ────────────────────────────────────────

const VALID_IDENT_RE = /^[$_a-zA-Z][$_a-zA-Z0-9]*$/;

export const safeIdentName = (raw: string): string =>
  VALID_IDENT_RE.test(raw) ? raw : makeLegalIdentifier(raw);

export const t = {
  program: (body: TsStatement[]): TsProgram => ({
    type: 'Program',
    body,
  }),

  ident: (
    name: string,
    typeAnnotation?: TsTypeAnnotation | null,
  ): TsIdentifier => ({
    type: 'Identifier',
    name: safeIdentName(name),
    ...(typeAnnotation ? { typeAnnotation } : {}),
  }),

  lit: (value: string | number | boolean | null): TsLiteral => ({
    type: 'Literal',
    value,
    raw:
      typeof value === 'string'
        ? JSON.stringify(value)
        : value == null
          ? 'null'
          : String(value),
  }),

  kwType: (keyword: TsKeywordTypeName): TsKeywordType => ({
    type: 'TSKeywordType',
    keyword,
  }),

  typeRef: (name: string, typeArgs?: TsTypeNode[]): TsTypeReference => ({
    type: 'TSTypeReference',
    typeName: t.ident(name),
    ...(typeArgs?.length
      ? {
          typeArguments: {
            type: 'TSTypeParameterInstantiation',
            params: typeArgs,
          },
        }
      : {}),
  }),

  typeAnnot: (typeAnnotation: TsTypeNode): TsTypeAnnotation => ({
    type: 'TSTypeAnnotation',
    typeAnnotation,
  }),

  typeOp: (
    operator: 'readonly' | 'keyof' | 'typeof',
    typeAnnotation: TsTypeNode,
  ): TsTypeOperator => ({
    type: 'TSTypeOperator',
    operator,
    typeAnnotation,
  }),

  readonlyType: (typeAnnotation: TsTypeNode): TsTypeOperator =>
    t.typeOp('readonly', typeAnnotation),

  tupleType: (elementTypes: TsTypeNode[]): TsTupleType => ({
    type: 'TSTupleType',
    elementTypes,
  }),

  arrayType: (elementType: TsTypeNode): TsArrayType => ({
    type: 'TSArrayType',
    elementType,
  }),

  unionType: (types: TsTypeNode[]): TsUnionType => ({
    type: 'TSUnionType',
    types,
  }),

  literalType: (value: string | number | boolean | null): TsLiteralType => ({
    type: 'TSLiteralType',
    literal: t.lit(value),
  }),

  typeLiteral: (members: TsPropertySignature[]): TsTypeLiteral => ({
    type: 'TSTypeLiteral',
    members,
  }),

  propSig: (
    name: string,
    typeNode: TsTypeNode,
    opts?: { readonly?: boolean; optional?: boolean },
  ): TsPropertySignature => ({
    type: 'TSPropertySignature',
    key: VALID_IDENT_RE.test(name) ? t.ident(name) : t.lit(name),
    ...(opts?.readonly ? { readonly: true } : {}),
    ...(opts?.optional ? { optional: true } : {}),
    typeAnnotation: t.typeAnnot(typeNode),
  }),

  interfaceDecl: (
    name: string,
    members: TsPropertySignature[],
    opts?: { declare?: boolean },
  ): TsInterfaceDeclaration => ({
    type: 'TSInterfaceDeclaration',
    id: t.ident(name),
    ...(opts?.declare ? { declare: true } : {}),
    body: {
      type: 'TSInterfaceBody',
      body: members,
    },
  }),

  param: (
    name: string,
    typeNode?: TsTypeNode | null,
    defaultValue?: TsExpression | null,
  ): TsParameter => ({
    type: 'Parameter',
    name: t.ident(name, typeNode ? t.typeAnnot(typeNode) : undefined),
    ...(defaultValue !== undefined ? { defaultValue } : {}),
  }),

  varDecl: (
    kind: 'const' | 'let' | 'var',
    name: string,
    init: TsExpression | null,
    opts?: {
      typeNode?: TsTypeNode;
      declare?: boolean;
      leadingComment?: string;
    },
  ): TsVariableDeclaration => ({
    type: 'VariableDeclaration',
    kind,
    ...(opts?.declare ? { declare: true } : {}),
    ...(opts?.leadingComment ? { leadingComment: opts.leadingComment } : {}),
    declarations: [
      {
        type: 'VariableDeclarator',
        id: t.ident(name, opts?.typeNode ? t.typeAnnot(opts.typeNode) : null),
        init,
      },
    ],
  }),

  fnDecl: (
    name: string,
    params: TsParameter[],
    body: TsStatement[],
    opts?: { returnType?: TsTypeNode; async?: boolean; declare?: boolean },
  ): TsFunctionDeclaration => ({
    type: 'FunctionDeclaration',
    id: t.ident(name),
    ...(opts?.async ? { async: true } : {}),
    ...(opts?.declare ? { declare: true } : {}),
    params,
    ...(opts?.returnType ? { returnType: t.typeAnnot(opts.returnType) } : {}),
    body: {
      type: 'BlockStatement',
      body,
    },
  }),

  exportNamed: (declaration: TsStatement): TsExportNamedDeclaration => ({
    type: 'ExportNamedDeclaration',
    declaration,
    specifiers: [],
    source: null,
  }),

  exportDefault: (
    declaration: TsStatement | TsExpression,
  ): TsExportDefaultDeclaration => ({
    type: 'ExportDefaultDeclaration',
    declaration,
  }),

  block: (body: TsStatement[]): TsBlockStatement => ({
    type: 'BlockStatement',
    body,
  }),

  exprStmt: (
    expression: TsExpression,
    leadingComment?: string,
  ): TsExpressionStatement => ({
    type: 'ExpressionStatement',
    expression,
    ...(leadingComment ? { leadingComment } : {}),
  }),

  returnStmt: (argument: TsExpression | null): TsReturnStatement => ({
    type: 'ReturnStatement',
    argument,
  }),

  forStmt: (
    init: TsVariableDeclaration | TsExpression | null,
    test: TsExpression | null,
    update: TsExpression | null,
    body: TsStatement,
    leadingComment?: string,
  ): TsForStatement => ({
    type: 'ForStatement',
    init,
    test,
    update,
    body,
    ...(leadingComment ? { leadingComment } : {}),
  }),

  binary: (
    operator: string,
    left: TsExpression,
    right: TsExpression,
  ): TsBinaryExpression => ({
    type: 'BinaryExpression',
    operator,
    left,
    right,
  }),

  update: (
    operator: '++' | '--',
    argument: TsExpression,
    prefix = false,
  ): TsUpdateExpression => ({
    type: 'UpdateExpression',
    operator,
    argument,
    prefix,
  }),

  member: (
    object: TsExpression,
    property: TsExpression,
    computed = false,
  ): TsMemberExpression => ({
    type: 'MemberExpression',
    object,
    property,
    computed,
  }),

  call: (callee: TsExpression, args: TsExpression[]): TsCallExpression => ({
    type: 'CallExpression',
    callee,
    arguments: args,
  }),

  newExpr: (callee: TsExpression, args: TsExpression[]): TsNewExpression => ({
    type: 'NewExpression',
    callee,
    arguments: args,
  }),
};
