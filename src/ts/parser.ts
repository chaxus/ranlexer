import type {
  TsArrowFunctionExpression,
  TsBlockStatement,
  TsBreakStatement,
  TsCatchClause,
  TsClassDeclaration,
  TsClassProperty,
  TsContinueStatement,
  TsEnumDeclaration,
  TsEnumMember,
  TsExportAllDeclaration,
  TsExportDefaultDeclaration,
  TsExportNamedDeclaration,
  TsExportSpecifier,
  TsExpression,
  TsForStatement,
  TsFunctionDeclaration,
  TsIdentifier,
  TsIfStatement,
  TsImportDeclaration,
  TsImportDefaultSpecifier,
  TsImportNamespaceSpecifier,
  TsImportSpecifier,
  TsInterfaceDeclaration,
  TsKeywordTypeName,
  TsLiteral,
  TsMethodDefinition,
  TsObjectProperty,
  TsParameter,
  TsParseError,
  TsParseResult,
  TsProgram,
  TsPropertySignature,
  TsReturnStatement,
  TsStatement,
  TsSwitchCase,
  TsSwitchStatement,
  TsThrowStatement,
  TsTryStatement,
  TsTypeAliasDeclaration,
  TsTypeAnnotation,
  TsTypeNode,
  TsTypeParameter,
  TsTypeParameterDeclaration,
  TsTypeParameterInstantiation,
  TsTypeReference,
  TsVariableDeclaration,
  TsVariableDeclarator,
  TsWhileStatement,
} from './ast';
import { type TsToken, tokenizeTs } from './tokenizer';

const KEYWORD_TYPES = new Set<TsKeywordTypeName>([
  'number',
  'string',
  'boolean',
  'void',
  'any',
  'unknown',
  'never',
  'null',
  'undefined',
  'bigint',
  'symbol',
  'object',
]);

const ASSIGN_OPS = new Set([
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '**=',
  '<<=',
  '>>=',
  '&&=',
  '||=',
  '??=',
]);

const BINARY_PRECEDENCE: Record<string, number> = {
  '||': 1,
  '??': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  '===': 6,
  '!==': 6,
  '<': 7,
  '<=': 7,
  '>': 7,
  '>=': 7,
  in: 7,
  instanceof: 7,
  '<<': 8,
  '>>': 8,
  '>>>': 8,
  '+': 9,
  '-': 9,
  '*': 10,
  '/': 10,
  '%': 10,
  '**': 11,
};

function unquoteString(raw: string): string {
  if (raw.length >= 2 && raw[0] === '"' && raw[raw.length - 1] === '"') {
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  }
  return raw.slice(1, -1);
}

class TsParser {
  private tokens: TsToken[];
  private pos = 0;

  constructor(tokens: TsToken[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): TsToken {
    return (
      this.tokens[this.pos + offset] ?? this.tokens[this.tokens.length - 1]!
    );
  }

  private isEof(): boolean {
    return this.peek().kind === 'eof';
  }

  private advance(): TsToken {
    const tok = this.peek();
    if (tok.kind !== 'eof') this.pos++;
    return tok;
  }

  private check(value: string, offset = 0): boolean {
    return this.peek(offset).value === value;
  }

  private match(value: string): boolean {
    if (this.check(value)) {
      this.advance();
      return true;
    }
    return false;
  }

  private expect(value: string): TsToken {
    const tok = this.peek();
    if (tok.value !== value) {
      throw new SyntaxError(
        `Expected '${value}', got '${tok.value || 'EOF'}' at ${tok.line}:${tok.column}`,
      );
    }
    return this.advance();
  }

  private eatSemi(): void {
    this.match(';');
  }

  private parseIdent(): TsIdentifier {
    const tok = this.peek();
    if (tok.kind !== 'ident' && tok.kind !== 'keyword') {
      throw new SyntaxError(
        `Expected identifier, got '${tok.value || 'EOF'}' at ${tok.line}:${tok.column}`,
      );
    }
    this.advance();
    return {
      type: 'Identifier',
      name: tok.value,
      start: tok.start,
      end: tok.end,
    };
  }

  private parseStringLiteral(): TsLiteral {
    const tok = this.peek();
    if (tok.kind !== 'string') {
      throw new SyntaxError(
        `Expected string literal, got '${tok.value || 'EOF'}' at ${tok.line}:${tok.column}`,
      );
    }
    this.advance();
    return {
      type: 'Literal',
      value: unquoteString(tok.value),
      raw: tok.value,
      start: tok.start,
      end: tok.end,
    };
  }

  parseProgram(): TsProgram {
    const start = this.peek().start;
    const body: TsStatement[] = [];
    while (!this.isEof()) {
      if (this.match(';')) continue;
      body.push(this.parseStatement());
    }
    const end = this.peek().end;
    return { type: 'Program', body, start, end };
  }

  parseProgramWithRecovery(): TsParseResult {
    const start = this.peek().start;
    const body: TsStatement[] = [];
    const errors: TsParseError[] = [];
    while (!this.isEof()) {
      if (this.match(';')) continue;
      const beforePos = this.pos;
      try {
        body.push(this.parseStatement());
      } catch (err) {
        const tok = this.peek();
        errors.push({
          message: err instanceof Error ? err.message : String(err),
          line: tok.line,
          column: tok.column,
          start: tok.start,
          end: tok.end,
        });
        // Synchronize to next statement boundary
        if (this.pos === beforePos) this.advance();
        while (!this.isEof()) {
          const cur = this.peek().value;
          if (cur === ';') {
            this.advance();
            break;
          }
          if (
            cur === '}' ||
            cur === 'export' ||
            cur === 'import' ||
            cur === 'function' ||
            cur === 'class' ||
            cur === 'interface' ||
            cur === 'const' ||
            cur === 'let' ||
            cur === 'var'
          ) {
            if (cur === '}') this.advance();
            break;
          }
          this.advance();
        }
      }
    }
    const end = this.peek().end;
    return { program: { type: 'Program', body, start, end }, errors };
  }

  private parseStatement(): TsStatement {
    const tok = this.peek();

    if (tok.value === 'import') return this.parseImport();
    if (tok.value === 'export') return this.parseExport();
    if (tok.value === 'declare') return this.parseDeclaredStatement();
    if (tok.value === 'class') return this.parseClass(false);
    if (tok.value === 'interface') return this.parseInterface(false);
    if (tok.value === 'type' && this.isTypeAliasStart())
      return this.parseTypeAlias(false);
    if (tok.value === 'enum') return this.parseEnum(false, false);
    if (tok.value === 'const' && this.check('enum', 1)) {
      this.advance();
      return this.parseEnum(true, false);
    }
    if (tok.value === 'const' || tok.value === 'let' || tok.value === 'var') {
      return this.parseVariableDeclaration(false);
    }
    if (
      tok.value === 'function' ||
      (tok.value === 'async' && this.check('function', 1))
    ) {
      return this.parseFunctionDeclaration(false);
    }
    if (tok.value === 'return') return this.parseReturn();
    if (tok.value === 'throw') return this.parseThrow();
    if (tok.value === 'break') return this.parseBreak();
    if (tok.value === 'continue') return this.parseContinue();
    if (tok.value === 'if') return this.parseIf();
    if (tok.value === 'switch') return this.parseSwitch();
    if (tok.value === 'try') return this.parseTry();
    if (tok.value === 'for') return this.parseFor();
    if (tok.value === 'while') return this.parseWhile();
    if (tok.value === '{') return this.parseBlock();

    const expr = this.parseExpression();
    this.eatSemi();
    return {
      type: 'ExpressionStatement',
      expression: expr,
      start: expr.start,
      end: expr.end,
    };
  }

  private isTypeAliasStart(): boolean {
    const next = this.peek(1);
    return (
      (next.kind === 'ident' || next.kind === 'keyword') &&
      (this.check('=', 2) || this.check('<', 2))
    );
  }

  private parseDeclaredStatement(): TsStatement {
    const start = this.expect('declare').start;
    const tok = this.peek();
    let stmt: TsStatement;
    if (tok.value === 'const' && this.check('enum', 1)) {
      this.advance();
      stmt = this.parseEnum(true, true);
    } else if (tok.value === 'enum') {
      stmt = this.parseEnum(false, true);
    } else if (
      tok.value === 'const' ||
      tok.value === 'let' ||
      tok.value === 'var'
    ) {
      stmt = this.parseVariableDeclaration(true);
    } else if (
      tok.value === 'function' ||
      (tok.value === 'async' && this.check('function', 1))
    ) {
      stmt = this.parseFunctionDeclaration(true);
    } else if (tok.value === 'class') {
      stmt = this.parseClass(true);
    } else if (tok.value === 'interface') {
      stmt = this.parseInterface(true);
    } else if (tok.value === 'type') {
      stmt = this.parseTypeAlias(true);
    } else {
      throw new SyntaxError(
        `Unexpected token after 'declare': '${tok.value}' at ${tok.line}:${tok.column}`,
      );
    }
    stmt.start = start;
    return stmt;
  }

  private parseImport(): TsImportDeclaration {
    const start = this.expect('import').start;
    let importKind: 'type' | 'value' = 'value';
    if (this.check('type') && !this.check('from', 1) && !this.check(',', 1)) {
      this.advance();
      importKind = 'type';
    }

    const specifiers: Array<
      TsImportSpecifier | TsImportDefaultSpecifier | TsImportNamespaceSpecifier
    > = [];

    if (this.peek().kind === 'string') {
      const source = this.parseStringLiteral();
      this.eatSemi();
      return {
        type: 'ImportDeclaration',
        importKind,
        specifiers,
        source,
        start,
        end: source.end,
      };
    }

    if (this.peek().kind === 'ident') {
      const local = this.parseIdent();
      specifiers.push({
        type: 'ImportDefaultSpecifier',
        local,
        start: local.start,
        end: local.end,
      });
      this.match(',');
    }

    if (this.match('*')) {
      this.expect('as');
      const local = this.parseIdent();
      specifiers.push({
        type: 'ImportNamespaceSpecifier',
        local,
        start: local.start,
        end: local.end,
      });
    } else if (this.match('{')) {
      while (!this.isEof() && !this.check('}')) {
        let specKind: 'type' | 'value' = 'value';
        if (
          this.check('type') &&
          !this.check(',', 1) &&
          !this.check('}', 1) &&
          !this.check('as', 1)
        ) {
          this.advance();
          specKind = 'type';
        }
        const imported = this.parseIdent();
        const local = this.match('as') ? this.parseIdent() : imported;
        specifiers.push({
          type: 'ImportSpecifier',
          imported,
          local,
          importKind: specKind,
          start: imported.start,
          end: local.end,
        });
        if (!this.match(',')) break;
      }
      this.expect('}');
    }

    this.expect('from');
    const source = this.parseStringLiteral();
    this.eatSemi();
    return {
      type: 'ImportDeclaration',
      importKind,
      specifiers,
      source,
      start,
      end: source.end,
    };
  }

  private parseExport():
    | TsExportNamedDeclaration
    | TsExportDefaultDeclaration
    | TsExportAllDeclaration {
    const start = this.expect('export').start;

    if (this.match('default')) {
      const decl =
        this.check('function') ||
        (this.check('async') && this.check('function', 1))
          ? this.parseFunctionDeclaration(false)
          : this.parseExpression();
      this.eatSemi();
      return {
        type: 'ExportDefaultDeclaration',
        declaration: decl,
        start,
        end: decl.end,
      };
    }

    let exportKind: 'type' | 'value' = 'value';
    if (this.check('type') && (this.check('{', 1) || this.check('*', 1))) {
      this.advance();
      exportKind = 'type';
    }

    if (this.match('*')) {
      const exported = this.match('as') ? this.parseIdent() : null;
      this.expect('from');
      const source = this.parseStringLiteral();
      this.eatSemi();
      return {
        type: 'ExportAllDeclaration',
        exportKind,
        source,
        exported,
        start,
        end: source.end,
      };
    }

    if (this.match('{')) {
      const specifiers: TsExportSpecifier[] = [];
      while (!this.isEof() && !this.check('}')) {
        let specKind: 'type' | 'value' = 'value';
        if (
          this.check('type') &&
          !this.check(',', 1) &&
          !this.check('}', 1) &&
          !this.check('as', 1)
        ) {
          this.advance();
          specKind = 'type';
        }
        const local = this.parseIdent();
        const exported = this.match('as') ? this.parseIdent() : local;
        specifiers.push({
          type: 'ExportSpecifier',
          local,
          exported,
          exportKind: specKind,
          start: local.start,
          end: exported.end,
        });
        if (!this.match(',')) break;
      }
      const close = this.expect('}');
      const source = this.match('from') ? this.parseStringLiteral() : null;
      this.eatSemi();
      return {
        type: 'ExportNamedDeclaration',
        exportKind,
        declaration: null,
        specifiers,
        source,
        start,
        end: source?.end ?? close.end,
      };
    }

    const declaration = this.parseStatement();
    return {
      type: 'ExportNamedDeclaration',
      exportKind,
      declaration,
      specifiers: [],
      source: null,
      start,
      end: declaration.end,
    };
  }

  private parseVariableDeclaration(
    isDeclare: boolean,
    eatSemicolon = true,
  ): TsVariableDeclaration {
    const kindTok = this.advance();
    const kind = kindTok.value as 'const' | 'let' | 'var';
    const declarations: TsVariableDeclarator[] = [];

    do {
      const id = this.parseIdent();
      if (this.check(':')) {
        id.typeAnnotation = this.parseTypeAnnotation();
      }
      const init = this.match('=') ? this.parseExpression() : null;
      declarations.push({
        type: 'VariableDeclarator',
        id,
        init,
        start: id.start,
        end: init?.end ?? id.typeAnnotation?.end ?? id.end,
      });
    } while (this.match(','));

    if (eatSemicolon) this.eatSemi();
    return {
      type: 'VariableDeclaration',
      kind,
      ...(isDeclare ? { declare: true } : {}),
      declarations,
      start: kindTok.start,
      end: declarations[declarations.length - 1]?.end ?? kindTok.end,
    };
  }

  private parseFunctionDeclaration(isDeclare: boolean): TsFunctionDeclaration {
    const start = this.peek().start;
    const isAsync = this.match('async');
    this.expect('function');
    const id = this.peek().kind === 'ident' ? this.parseIdent() : null;
    const typeParameters = this.check('<')
      ? this.parseTypeParameterDeclaration()
      : null;
    const params = this.parseParams();
    const returnType = this.check(':') ? this.parseTypeAnnotation() : null;
    let body: TsBlockStatement | null = null;
    if (this.check('{')) {
      body = this.parseBlock();
    } else {
      this.eatSemi();
    }
    return {
      type: 'FunctionDeclaration',
      id,
      ...(isAsync ? { async: true } : {}),
      ...(isDeclare ? { declare: true } : {}),
      ...(typeParameters ? { typeParameters } : {}),
      params,
      ...(returnType ? { returnType } : {}),
      body,
      start,
      end: body?.end ?? returnType?.end ?? id?.end ?? start,
    };
  }

  private parseParams(): TsParameter[] {
    this.expect('(');
    const params: TsParameter[] = [];
    while (!this.isEof() && !this.check(')')) {
      const start = this.peek().start;
      const rest = this.match('...');
      const name = this.parseIdent();
      const optional = this.match('?');
      if (this.check(':')) {
        name.typeAnnotation = this.parseTypeAnnotation();
      }
      const defaultValue = this.match('=') ? this.parseExpression() : null;
      params.push({
        type: 'Parameter',
        name,
        ...(optional ? { optional: true } : {}),
        ...(rest ? { rest: true } : {}),
        ...(defaultValue ? { defaultValue } : {}),
        start,
        end: defaultValue?.end ?? name.typeAnnotation?.end ?? name.end,
      });
      if (!this.match(',')) break;
    }
    this.expect(')');
    return params;
  }

  private parseInterface(isDeclare: boolean): TsInterfaceDeclaration {
    const start = this.expect('interface').start;
    const id = this.parseIdent();
    const typeParameters = this.check('<')
      ? this.parseTypeParameterDeclaration()
      : null;
    const extendsList: TsTypeReference[] = [];
    if (this.match('extends')) {
      do {
        const ref = this.parseTypeReference();
        extendsList.push(ref);
      } while (this.match(','));
    }
    const bodyStart = this.expect('{').start;
    const members = this.parseTypeMembers();
    const close = this.expect('}');
    return {
      type: 'TSInterfaceDeclaration',
      id,
      ...(isDeclare ? { declare: true } : {}),
      ...(typeParameters ? { typeParameters } : {}),
      ...(extendsList.length ? { extends: extendsList } : {}),
      body: {
        type: 'TSInterfaceBody',
        body: members,
        start: bodyStart,
        end: close.end,
      },
      start,
      end: close.end,
    };
  }

  private parseTypeMembers(): TsPropertySignature[] {
    const members: TsPropertySignature[] = [];
    while (!this.isEof() && !this.check('}')) {
      if (this.match(';') || this.match(',')) continue;
      const start = this.peek().start;
      const readonly =
        this.check('readonly') && !this.check(':', 1) && !this.check('?', 1)
          ? (this.advance(), true)
          : false;
      const key =
        this.peek().kind === 'string'
          ? this.parseStringLiteral()
          : this.parseIdent();
      const optional = this.match('?');
      const typeAnnotation = this.parseTypeAnnotation();
      members.push({
        type: 'TSPropertySignature',
        key,
        ...(readonly ? { readonly: true } : {}),
        ...(optional ? { optional: true } : {}),
        typeAnnotation,
        start,
        end: typeAnnotation.end,
      });
      if (!this.match(';')) this.match(',');
    }
    return members;
  }

  private parseTypeAlias(isDeclare: boolean): TsTypeAliasDeclaration {
    const start = this.expect('type').start;
    const id = this.parseIdent();
    const typeParameters = this.check('<')
      ? this.parseTypeParameterDeclaration()
      : null;
    this.expect('=');
    const typeAnnotation = this.parseType();
    this.eatSemi();
    return {
      type: 'TSTypeAliasDeclaration',
      id,
      ...(isDeclare ? { declare: true } : {}),
      ...(typeParameters ? { typeParameters } : {}),
      typeAnnotation,
      start,
      end: typeAnnotation.end,
    };
  }

  private parseEnum(isConst: boolean, isDeclare: boolean): TsEnumDeclaration {
    const start = this.expect('enum').start;
    const id = this.parseIdent();
    this.expect('{');
    const members: TsEnumMember[] = [];
    while (!this.isEof() && !this.check('}')) {
      const mId =
        this.peek().kind === 'string'
          ? this.parseStringLiteral()
          : this.parseIdent();
      const initializer = this.match('=') ? this.parseExpression() : null;
      members.push({
        type: 'TSEnumMember',
        id: mId,
        ...(initializer ? { initializer } : {}),
        start: mId.start,
        end: initializer?.end ?? mId.end,
      });
      if (!this.match(',')) break;
    }
    const close = this.expect('}');
    return {
      type: 'TSEnumDeclaration',
      id,
      ...(isConst ? { const: true } : {}),
      ...(isDeclare ? { declare: true } : {}),
      members,
      start,
      end: close.end,
    };
  }

  private parseBlock(): TsBlockStatement {
    const start = this.expect('{').start;
    const body: TsStatement[] = [];
    while (!this.isEof() && !this.check('}')) {
      if (this.match(';')) continue;
      body.push(this.parseStatement());
    }
    const close = this.expect('}');
    return { type: 'BlockStatement', body, start, end: close.end };
  }

  private parseReturn(): TsReturnStatement {
    const start = this.expect('return').start;
    if (this.check(';') || this.check('}') || this.isEof()) {
      this.eatSemi();
      return { type: 'ReturnStatement', argument: null, start, end: start + 6 };
    }
    const argument = this.parseExpression();
    this.eatSemi();
    return {
      type: 'ReturnStatement',
      argument,
      start,
      end: argument.end,
    };
  }

  private parseIf(): TsIfStatement {
    const start = this.expect('if').start;
    this.expect('(');
    const test = this.parseExpression();
    this.expect(')');
    const consequent = this.parseStatement();
    const alternate = this.match('else') ? this.parseStatement() : null;
    return {
      type: 'IfStatement',
      test,
      consequent,
      alternate,
      start,
      end: alternate?.end ?? consequent.end,
    };
  }

  private parseFor(): TsForStatement {
    const start = this.expect('for').start;
    this.expect('(');
    let init: TsVariableDeclaration | TsExpression | null = null;
    if (!this.check(';')) {
      if (this.check('const') || this.check('let') || this.check('var')) {
        init = this.parseVariableDeclaration(false, false);
      } else {
        init = this.parseExpression();
      }
    }
    this.expect(';');
    const test = !this.check(';') ? this.parseExpression() : null;
    this.expect(';');
    const update = !this.check(')') ? this.parseExpression() : null;
    this.expect(')');
    const body = this.parseStatement();
    return {
      type: 'ForStatement',
      init,
      test,
      update,
      body,
      start,
      end: body.end,
    };
  }

  private parseWhile(): TsWhileStatement {
    const start = this.expect('while').start;
    this.expect('(');
    const test = this.parseExpression();
    this.expect(')');
    const body = this.parseStatement();
    return { type: 'WhileStatement', test, body, start, end: body.end };
  }

  private parseThrow(): TsThrowStatement {
    const start = this.expect('throw').start;
    const argument = this.parseExpression();
    this.eatSemi();
    return {
      type: 'ThrowStatement',
      argument,
      start,
      end: argument.end,
    };
  }

  private parseBreak(): TsBreakStatement {
    const tok = this.expect('break');
    this.eatSemi();
    return { type: 'BreakStatement', start: tok.start, end: tok.end };
  }

  private parseContinue(): TsContinueStatement {
    const tok = this.expect('continue');
    this.eatSemi();
    return { type: 'ContinueStatement', start: tok.start, end: tok.end };
  }

  private parseSwitch(): TsSwitchStatement {
    const start = this.expect('switch').start;
    this.expect('(');
    const discriminant = this.parseExpression();
    this.expect(')');
    this.expect('{');
    const cases: TsSwitchCase[] = [];
    while (!this.isEof() && !this.check('}')) {
      const cStart = this.peek().start;
      let test: TsExpression | null = null;
      if (this.match('case')) {
        test = this.parseExpression();
        this.expect(':');
      } else {
        this.expect('default');
        this.expect(':');
      }
      const consequent: TsStatement[] = [];
      while (
        !this.isEof() &&
        !this.check('case') &&
        !this.check('default') &&
        !this.check('}')
      ) {
        if (this.match(';')) continue;
        consequent.push(this.parseStatement());
      }
      cases.push({
        type: 'SwitchCase',
        test,
        consequent,
        start: cStart,
        end: consequent[consequent.length - 1]?.end ?? cStart,
      });
    }
    const close = this.expect('}');
    return {
      type: 'SwitchStatement',
      discriminant,
      cases,
      start,
      end: close.end,
    };
  }

  private parseTry(): TsTryStatement {
    const start = this.expect('try').start;
    const block = this.parseBlock();
    let handler: TsCatchClause | null = null;
    if (this.match('catch')) {
      const cStart = this.tokens[this.pos - 1]!.start;
      let param: TsIdentifier | null = null;
      if (this.match('(')) {
        param = this.parseIdent();
        if (this.check(':')) param.typeAnnotation = this.parseTypeAnnotation();
        this.expect(')');
      }
      const body = this.parseBlock();
      handler = {
        type: 'CatchClause',
        param,
        body,
        start: cStart,
        end: body.end,
      };
    }
    const finalizer = this.match('finally') ? this.parseBlock() : null;
    return {
      type: 'TryStatement',
      block,
      handler,
      finalizer,
      start,
      end: finalizer?.end ?? handler?.end ?? block.end,
    };
  }

  private parseClass(isDeclare: boolean): TsClassDeclaration {
    const start = this.expect('class').start;
    const id = this.peek().kind === 'ident' ? this.parseIdent() : null;
    const typeParameters = this.check('<')
      ? this.parseTypeParameterDeclaration()
      : null;
    const superClass = this.match('extends') ? this.parseIdent() : null;
    const implementsList: TsTypeReference[] = [];
    if (this.match('implements')) {
      do {
        implementsList.push(this.parseTypeReference());
      } while (this.match(','));
    }
    this.expect('{');
    const body: Array<TsClassProperty | TsMethodDefinition> = [];
    while (!this.isEof() && !this.check('}')) {
      if (this.match(';')) continue;
      const mStart = this.peek().start;
      let accessibility: 'public' | 'private' | 'protected' | undefined;
      if (
        this.check('public') ||
        this.check('private') ||
        this.check('protected')
      ) {
        accessibility = this.advance().value as
          'public' | 'private' | 'protected';
      }
      const isStatic = this.match('static');
      const isReadonly = this.match('readonly');
      const isAsync = this.match('async');
      let kind: 'constructor' | 'method' | 'get' | 'set' = 'method';
      if (
        (this.check('get') || this.check('set')) &&
        !this.check('(', 1) &&
        !this.check(':', 1) &&
        !this.check('=', 1)
      ) {
        kind = this.advance().value as 'get' | 'set';
      }
      const key =
        this.peek().kind === 'string'
          ? this.parseStringLiteral()
          : this.parseIdent();
      if (key.type === 'Identifier' && key.name === 'constructor') {
        kind = 'constructor';
      }

      if (this.check('(')) {
        const params = this.parseParams();
        const returnType = this.check(':') ? this.parseTypeAnnotation() : null;
        const mBody = this.parseBlock();
        body.push({
          type: 'MethodDefinition',
          key,
          kind,
          ...(accessibility ? { accessibility } : {}),
          ...(isStatic ? { static: true } : {}),
          ...(isAsync ? { async: true } : {}),
          params,
          ...(returnType ? { returnType } : {}),
          body: mBody,
          start: mStart,
          end: mBody.end,
        });
      } else {
        const typeAnnotation = this.check(':')
          ? this.parseTypeAnnotation()
          : null;
        const value = this.match('=') ? this.parseExpression() : null;
        this.eatSemi();
        body.push({
          type: 'PropertyDefinition',
          key,
          ...(accessibility ? { accessibility } : {}),
          ...(isReadonly ? { readonly: true } : {}),
          ...(isStatic ? { static: true } : {}),
          ...(typeAnnotation ? { typeAnnotation } : {}),
          ...(value ? { value } : {}),
          start: mStart,
          end: value?.end ?? typeAnnotation?.end ?? key.end,
        });
      }
    }
    const close = this.expect('}');
    return {
      type: 'ClassDeclaration',
      id,
      ...(isDeclare ? { declare: true } : {}),
      ...(typeParameters ? { typeParameters } : {}),
      ...(superClass ? { superClass } : {}),
      ...(implementsList.length ? { implements: implementsList } : {}),
      body,
      start,
      end: close.end,
    };
  }

  // ─── Types ──────────────────────────────────────────────────────────────────

  private parseTypeAnnotation(): TsTypeAnnotation {
    const start = this.expect(':').start;
    const typeAnnotation = this.parseType();
    return {
      type: 'TSTypeAnnotation',
      typeAnnotation,
      start,
      end: typeAnnotation.end,
    };
  }

  private parseTypeParameterDeclaration(): TsTypeParameterDeclaration {
    const start = this.expect('<').start;
    const params: TsTypeParameter[] = [];
    while (!this.isEof() && !this.check('>')) {
      const name = this.parseIdent();
      const constraint = this.match('extends') ? this.parseType() : null;
      const defaultType = this.match('=') ? this.parseType() : null;
      params.push({
        type: 'TSTypeParameter',
        name,
        ...(constraint ? { constraint } : {}),
        ...(defaultType ? { default: defaultType } : {}),
        start: name.start,
        end: defaultType?.end ?? constraint?.end ?? name.end,
      });
      if (!this.match(',')) break;
    }
    const close = this.expect('>');
    return {
      type: 'TSTypeParameterDeclaration',
      params,
      start,
      end: close.end,
    };
  }

  private parseTypeArguments(): TsTypeParameterInstantiation {
    const start = this.expect('<').start;
    const params: TsTypeNode[] = [];
    while (!this.isEof() && !this.check('>')) {
      params.push(this.parseType());
      if (!this.match(',')) break;
    }
    const close = this.expect('>');
    return {
      type: 'TSTypeParameterInstantiation',
      params,
      start,
      end: close.end,
    };
  }

  private parseType(): TsTypeNode {
    return this.parseUnionType();
  }

  private parseUnionType(): TsTypeNode {
    this.match('|');
    const first = this.parseIntersectionType();
    if (!this.check('|')) return first;
    const types: TsTypeNode[] = [first];
    while (this.match('|')) {
      types.push(this.parseIntersectionType());
    }
    return {
      type: 'TSUnionType',
      types,
      start: first.start,
      end: types[types.length - 1]!.end,
    };
  }

  private parseIntersectionType(): TsTypeNode {
    this.match('&');
    const first = this.parsePrefixType();
    if (!this.check('&')) return first;
    const types: TsTypeNode[] = [first];
    while (this.match('&')) {
      types.push(this.parsePrefixType());
    }
    return {
      type: 'TSIntersectionType',
      types,
      start: first.start,
      end: types[types.length - 1]!.end,
    };
  }

  private parsePrefixType(): TsTypeNode {
    if (this.check('readonly') || this.check('keyof') || this.check('typeof')) {
      const op = this.advance();
      const inner = this.parsePrefixType();
      return {
        type: 'TSTypeOperator',
        operator: op.value as 'readonly' | 'keyof' | 'typeof',
        typeAnnotation: inner,
        start: op.start,
        end: inner.end,
      };
    }
    return this.parsePostfixType();
  }

  private parsePostfixType(): TsTypeNode {
    let node = this.parsePrimaryType();
    while (this.check('[') && this.check(']', 1)) {
      this.advance();
      const close = this.advance();
      node = {
        type: 'TSArrayType',
        elementType: node,
        start: node.start,
        end: close.end,
      };
    }
    return node;
  }

  private parsePrimaryType(): TsTypeNode {
    const tok = this.peek();

    if (KEYWORD_TYPES.has(tok.value as TsKeywordTypeName)) {
      this.advance();
      return {
        type: 'TSKeywordType',
        keyword: tok.value as TsKeywordTypeName,
        start: tok.start,
        end: tok.end,
      };
    }

    if (tok.kind === 'string') {
      const lit = this.parseStringLiteral();
      return {
        type: 'TSLiteralType',
        literal: lit,
        start: lit.start,
        end: lit.end,
      };
    }

    if (tok.kind === 'number') {
      this.advance();
      const lit: TsLiteral = {
        type: 'Literal',
        value: Number(tok.value.replace(/_/g, '')),
        raw: tok.value,
        start: tok.start,
        end: tok.end,
      };
      return {
        type: 'TSLiteralType',
        literal: lit,
        start: lit.start,
        end: lit.end,
      };
    }

    if (tok.value === 'true' || tok.value === 'false') {
      this.advance();
      const lit: TsLiteral = {
        type: 'Literal',
        value: tok.value === 'true',
        raw: tok.value,
        start: tok.start,
        end: tok.end,
      };
      return {
        type: 'TSLiteralType',
        literal: lit,
        start: lit.start,
        end: lit.end,
      };
    }

    if (tok.value === '[') {
      const start = this.advance().start;
      const elementTypes: TsTypeNode[] = [];
      while (!this.isEof() && !this.check(']')) {
        elementTypes.push(this.parseType());
        if (!this.match(',')) break;
      }
      const close = this.expect(']');
      return {
        type: 'TSTupleType',
        elementTypes,
        start,
        end: close.end,
      };
    }

    if (tok.value === '{') {
      const start = this.advance().start;
      const members = this.parseTypeMembers();
      const close = this.expect('}');
      return {
        type: 'TSTypeLiteral',
        members,
        start,
        end: close.end,
      };
    }

    if (tok.value === '(') {
      // Speculative: function type `(a: T) => R` vs parenthesized type `(T)`
      const saved = this.pos;
      try {
        const params = this.parseParams();
        if (this.match('=>')) {
          const ret = this.parseType();
          return {
            type: 'TSFunctionType',
            params,
            returnType: {
              type: 'TSTypeAnnotation',
              typeAnnotation: ret,
              start: ret.start,
              end: ret.end,
            },
            start: tok.start,
            end: ret.end,
          };
        }
      } catch {
        // Backtrack to parenthesized type
      }
      this.pos = saved;
      this.advance();
      const inner = this.parseType();
      const close = this.expect(')');
      return {
        type: 'TSParenthesizedType',
        typeAnnotation: inner,
        start: tok.start,
        end: close.end,
      };
    }

    return this.parseTypeReference();
  }

  private parseTypeReference(): TsTypeReference {
    const typeName = this.parseIdent();
    const typeArguments = this.check('<') ? this.parseTypeArguments() : null;
    return {
      type: 'TSTypeReference',
      typeName,
      ...(typeArguments ? { typeArguments } : {}),
      start: typeName.start,
      end: typeArguments?.end ?? typeName.end,
    };
  }

  // ─── Expressions ────────────────────────────────────────────────────────────

  private parseExpression(): TsExpression {
    return this.parseAssignment();
  }

  private parseAssignment(): TsExpression {
    const arrow = this.tryParseArrowFunction();
    if (arrow) return arrow;

    const left = this.parseConditional();
    const op = this.peek();
    if (ASSIGN_OPS.has(op.value)) {
      this.advance();
      const right = this.parseAssignment();
      return {
        type: 'AssignmentExpression',
        operator: op.value,
        left,
        right,
        start: left.start,
        end: right.end,
      };
    }
    return left;
  }

  private tryParseArrowFunction(): TsArrowFunctionExpression | null {
    const saved = this.pos;
    const start = this.peek().start;
    try {
      const isAsync = this.match('async');
      let typeParameters: TsTypeParameterDeclaration | null = null;
      if (this.check('<')) {
        typeParameters = this.parseTypeParameterDeclaration();
      }
      let params: TsParameter[];
      if (this.check('(')) {
        params = this.parseParams();
      } else if (!typeParameters && this.peek().kind === 'ident') {
        const name = this.parseIdent();
        params = [
          { type: 'Parameter', name, start: name.start, end: name.end },
        ];
      } else {
        this.pos = saved;
        return null;
      }
      const returnType = this.check(':') ? this.parseTypeAnnotation() : null;
      if (!this.match('=>')) {
        this.pos = saved;
        return null;
      }
      const body = this.check('{') ? this.parseBlock() : this.parseExpression();
      return {
        type: 'ArrowFunctionExpression',
        ...(isAsync ? { async: true } : {}),
        ...(typeParameters ? { typeParameters } : {}),
        params,
        ...(returnType ? { returnType } : {}),
        body,
        start,
        end: body.end,
      };
    } catch {
      this.pos = saved;
      return null;
    }
  }

  private parseConditional(): TsExpression {
    const test = this.parseBinary(1);
    if (!this.match('?')) return test;
    const consequent = this.parseExpression();
    this.expect(':');
    const alternate = this.parseExpression();
    return {
      type: 'ConditionalExpression',
      test,
      consequent,
      alternate,
      start: test.start,
      end: alternate.end,
    };
  }

  private parseBinary(minPrec: number): TsExpression {
    let left = this.parseUnary();

    while (true) {
      if (this.check('as') || this.check('satisfies')) {
        const kw = this.advance().value;
        const typeAnnotation = this.parseType();
        left =
          kw === 'as'
            ? {
                type: 'TSAsExpression',
                expression: left,
                typeAnnotation,
                start: left.start,
                end: typeAnnotation.end,
              }
            : {
                type: 'TSSatisfiesExpression',
                expression: left,
                typeAnnotation,
                start: left.start,
                end: typeAnnotation.end,
              };
        continue;
      }

      const op = this.peek().value;
      const prec = BINARY_PRECEDENCE[op];
      if (!prec || prec < minPrec) break;
      this.advance();
      const right = this.parseBinary(op === '**' ? prec : prec + 1);
      left = {
        type: 'BinaryExpression',
        operator: op,
        left,
        right,
        start: left.start,
        end: right.end,
      };
    }

    return left;
  }

  private parseUnary(): TsExpression {
    const tok = this.peek();
    if (
      tok.value === '!' ||
      tok.value === '-' ||
      tok.value === '+' ||
      tok.value === '~' ||
      tok.value === 'typeof' ||
      tok.value === 'void' ||
      tok.value === 'delete' ||
      tok.value === 'await'
    ) {
      this.advance();
      const argument = this.parseUnary();
      return {
        type: 'UnaryExpression',
        operator: tok.value,
        argument,
        prefix: true,
        start: tok.start,
        end: argument.end,
      };
    }
    if (tok.value === '++' || tok.value === '--') {
      this.advance();
      const argument = this.parseUnary();
      return {
        type: 'UpdateExpression',
        operator: tok.value,
        argument,
        prefix: true,
        start: tok.start,
        end: argument.end,
      };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): TsExpression {
    let expr = this.parsePrimary();

    while (true) {
      if (this.match('.') || this.match('?.')) {
        const optional = this.tokens[this.pos - 1]?.value === '?.';
        const property = this.parseIdent();
        expr = {
          type: 'MemberExpression',
          object: expr,
          property,
          computed: false,
          ...(optional ? { optional: true } : {}),
          start: expr.start,
          end: property.end,
        };
        continue;
      }

      if (this.match('[')) {
        const property = this.parseExpression();
        const close = this.expect(']');
        expr = {
          type: 'MemberExpression',
          object: expr,
          property,
          computed: true,
          start: expr.start,
          end: close.end,
        };
        continue;
      }

      // Speculative generic call: fn<T>(...)
      if (this.check('<')) {
        const saved = this.pos;
        try {
          const typeArguments = this.parseTypeArguments();
          if (this.check('(')) {
            const { args, end } = this.parseCallArgs();
            expr = {
              type: 'CallExpression',
              callee: expr,
              typeArguments,
              arguments: args,
              start: expr.start,
              end,
            };
            continue;
          }
        } catch {
          // Not a generic call; backtrack for '<' comparison
        }
        this.pos = saved;
      }

      if (this.check('(')) {
        const { args, end } = this.parseCallArgs();
        expr = {
          type: 'CallExpression',
          callee: expr,
          arguments: args,
          start: expr.start,
          end,
        };
        continue;
      }

      // Non-null assertion: expr! (not != or !==)
      if (this.check('!')) {
        const bang = this.advance();
        expr = {
          type: 'TSNonNullExpression',
          expression: expr,
          start: expr.start,
          end: bang.end,
        };
        continue;
      }

      if (this.check('++') || this.check('--')) {
        const op = this.advance();
        expr = {
          type: 'UpdateExpression',
          operator: op.value as '++' | '--',
          argument: expr,
          prefix: false,
          start: expr.start,
          end: op.end,
        };
        continue;
      }

      break;
    }

    return expr;
  }

  private parseCallArgs(): { args: TsExpression[]; end: number } {
    this.expect('(');
    const args: TsExpression[] = [];
    while (!this.isEof() && !this.check(')')) {
      args.push(this.parseExpression());
      if (!this.match(',')) break;
    }
    const close = this.expect(')');
    return { args, end: close.end };
  }

  private parsePrimary(): TsExpression {
    const tok = this.peek();

    if (tok.value === 'new') {
      const start = this.advance().start;
      let callee: TsExpression = this.parseIdent();
      while (this.match('.')) {
        const prop = this.parseIdent();
        callee = {
          type: 'MemberExpression',
          object: callee,
          property: prop,
          computed: false,
          start: callee.start,
          end: prop.end,
        };
      }
      let typeArguments: TsTypeParameterInstantiation | null = null;
      if (this.check('<')) {
        const saved = this.pos;
        try {
          typeArguments = this.parseTypeArguments();
        } catch {
          this.pos = saved;
          typeArguments = null;
        }
      }
      const { args, end } = this.check('(')
        ? this.parseCallArgs()
        : { args: [], end: callee.end ?? start };
      return {
        type: 'NewExpression',
        callee,
        ...(typeArguments ? { typeArguments } : {}),
        arguments: args,
        start,
        end,
      };
    }

    if (tok.kind === 'number') {
      this.advance();
      return {
        type: 'Literal',
        value: Number(tok.value.replace(/_/g, '')),
        raw: tok.value,
        start: tok.start,
        end: tok.end,
      };
    }

    if (
      tok.kind === 'string' ||
      tok.kind === 'template' ||
      tok.kind === 'regex'
    ) {
      this.advance();
      return {
        type: 'Literal',
        value: tok.kind === 'regex' ? tok.value : unquoteString(tok.value),
        raw: tok.value,
        start: tok.start,
        end: tok.end,
      };
    }

    if (tok.value === 'true' || tok.value === 'false') {
      this.advance();
      return {
        type: 'Literal',
        value: tok.value === 'true',
        raw: tok.value,
        start: tok.start,
        end: tok.end,
      };
    }

    if (tok.value === 'null') {
      this.advance();
      return {
        type: 'Literal',
        value: null,
        raw: 'null',
        start: tok.start,
        end: tok.end,
      };
    }

    if (tok.value === '[') {
      const start = this.advance().start;
      const elements: TsExpression[] = [];
      while (!this.isEof() && !this.check(']')) {
        elements.push(this.parseExpression());
        if (!this.match(',')) break;
      }
      const close = this.expect(']');
      return {
        type: 'ArrayExpression',
        elements,
        start,
        end: close.end,
      };
    }

    if (tok.value === '{') {
      const start = this.advance().start;
      const properties: TsObjectProperty[] = [];
      while (!this.isEof() && !this.check('}')) {
        const key =
          this.peek().kind === 'string'
            ? this.parseStringLiteral()
            : this.parseIdent();
        if (this.match(':')) {
          const value = this.parseExpression();
          properties.push({
            type: 'Property',
            key,
            value,
            start: key.start,
            end: value.end,
          });
        } else {
          properties.push({
            type: 'Property',
            key,
            value: key,
            shorthand: true,
            start: key.start,
            end: key.end,
          });
        }
        if (!this.match(',')) break;
      }
      const close = this.expect('}');
      return {
        type: 'ObjectExpression',
        properties,
        start,
        end: close.end,
      };
    }

    if (tok.value === '(') {
      const start = this.advance().start;
      const expression = this.parseExpression();
      const close = this.expect(')');
      return {
        type: 'ParenthesizedExpression',
        expression,
        start,
        end: close.end,
      };
    }

    if (tok.kind === 'ident' || tok.kind === 'keyword') {
      return this.parseIdent();
    }

    throw new SyntaxError(
      `Unexpected token '${tok.value || 'EOF'}' at ${tok.line}:${tok.column}`,
    );
  }
}

export function parseTs(source: string): TsProgram {
  const tokens = tokenizeTs(source);
  return new TsParser(tokens).parseProgram();
}

export function parseTsWithRecovery(source: string): TsParseResult {
  const tokens = tokenizeTs(source);
  return new TsParser(tokens).parseProgramWithRecovery();
}
