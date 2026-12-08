import type {
  WgslAliasDecl,
  WgslAttr,
  WgslCallSite,
  WgslConstAssertDecl,
  WgslDeclaration,
  WgslDirective,
  WgslFnDecl,
  WgslImport,
  WgslLocalDecl,
  WgslModule,
  WgslParam,
  WgslSpan,
  WgslStructDecl,
  WgslStructMember,
  WgslToken,
  WgslTypeRef,
  WgslVarDecl,
} from './ast';
import { tokenizeWgsl } from './tokenizer';

class WgslParser {
  private readonly tokens: WgslToken[];
  private pos = 0;

  constructor(tokens: WgslToken[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): WgslToken {
    return (
      this.tokens[this.pos + offset] ?? this.tokens[this.tokens.length - 1]!
    );
  }

  private next(): WgslToken {
    const tok = this.peek();
    if (tok.kind !== 'eof') this.pos++;
    return tok;
  }

  private is(value: string, offset = 0): boolean {
    const tok = this.peek(offset);
    return tok.kind !== 'eof' && tok.value === value;
  }

  private expect(value: string): WgslToken {
    const tok = this.peek();
    if (tok.value !== value) {
      throw new SyntaxError(
        `Expected '${value}', got '${tok.value || 'EOF'}' at ${tok.line}:${
          tok.column
        }`,
      );
    }
    return this.next();
  }

  private expectIdent(): WgslToken {
    const tok = this.peek();
    if (tok.kind !== 'ident' && tok.kind !== 'keyword') {
      throw new SyntaxError(
        `Expected identifier, got '${tok.value || 'EOF'}' at ${tok.line}:${
          tok.column
        }`,
      );
    }
    return this.next();
  }

  private spanFrom(startTok: WgslToken, endTok: WgslToken): WgslSpan {
    return {
      start: startTok.start,
      end: endTok.end,
      line: startTok.line,
      column: startTok.column,
    };
  }

  parseModule(): WgslModule {
    const directives: WgslDirective[] = [];
    const imports: WgslImport[] = [];
    const declarations: WgslDeclaration[] = [];

    while (this.peek().kind !== 'eof') {
      if (this.is(';')) {
        this.next();
        continue;
      }

      if (this.is('enable') || this.is('requires') || this.is('diagnostic')) {
        directives.push(this.parseDirective());
        continue;
      }

      if (this.is('import')) {
        imports.push(this.parseImport());
        continue;
      }

      const attrs = this.parseAttributes();
      const tok = this.peek();

      if (tok.value === 'struct') {
        declarations.push(this.parseStruct(attrs));
      } else if (tok.value === 'alias') {
        declarations.push(this.parseAlias());
      } else if (
        tok.value === 'var' ||
        tok.value === 'const' ||
        tok.value === 'override' ||
        tok.value === 'let'
      ) {
        declarations.push(this.parseVarDecl(attrs));
      } else if (tok.value === 'fn') {
        declarations.push(this.parseFn(attrs));
      } else if (tok.value === 'const_assert') {
        declarations.push(this.parseConstAssert());
      } else {
        throw new SyntaxError(
          `Unexpected token '${tok.value}' at module scope (${tok.line}:${tok.column})`,
        );
      }
    }

    return { directives, imports, declarations, tokens: this.tokens };
  }

  private parseDirective(): WgslDirective {
    const startTok = this.next();
    const kind = startTok.value as WgslDirective['kind'];
    const values: string[] = [];
    if (kind === 'diagnostic') {
      if (this.is('(')) {
        values.push(this.consumeBalancedRaw('(', ')'));
      }
    } else {
      while (!this.is(';') && this.peek().kind !== 'eof') {
        const t = this.next();
        if (t.value !== ',') values.push(t.value);
      }
    }
    const endTok = this.is(';') ? this.next() : this.peek(-1);
    return { kind, values, span: this.spanFrom(startTok, endTok) };
  }

  private parseImport(): WgslImport {
    const startTok = this.expect('import');
    const path: string[] = [];
    let items: Array<{ name: string; alias?: string }> | undefined;
    let alias: string | undefined;

    while (!this.is(';') && this.peek().kind !== 'eof') {
      if (this.is('{')) {
        this.next();
        items = [];
        while (!this.is('}') && this.peek().kind !== 'eof') {
          const name = this.expectIdent().value;
          let itemAlias: string | undefined;
          if (this.is('as')) {
            this.next();
            itemAlias = this.expectIdent().value;
          }
          items.push(itemAlias ? { name, alias: itemAlias } : { name });
          if (this.is(',')) this.next();
        }
        this.expect('}');
        break;
      }
      if (this.is('as')) {
        this.next();
        alias = this.expectIdent().value;
        break;
      }
      if (this.is('::')) {
        this.next();
        continue;
      }
      path.push(this.next().value);
    }

    const endTok = this.is(';') ? this.next() : this.peek(-1);
    return {
      path,
      ...(items ? { items } : {}),
      ...(alias ? { alias } : {}),
      span: this.spanFrom(startTok, endTok),
    };
  }

  private parseAttributes(): WgslAttr[] {
    const attrs: WgslAttr[] = [];
    while (this.is('@')) {
      const atTok = this.next();
      const nameTok = this.expectIdent();
      const args: string[] = [];
      let endTok = nameTok;
      if (this.is('(')) {
        this.next();
        let current = '';
        let depth = 0;
        while (this.peek().kind !== 'eof') {
          const t = this.peek();
          if (depth === 0 && t.value === ')') {
            if (current.trim()) args.push(current.trim());
            endTok = this.next();
            break;
          }
          if (depth === 0 && t.value === ',') {
            if (current.trim()) args.push(current.trim());
            current = '';
            this.next();
            continue;
          }
          if (t.value === '(' || t.value === '[' || t.value === '<') depth++;
          else if (t.value === ')' || t.value === ']' || t.value === '>')
            depth--;
          current += (current ? ' ' : '') + this.next().value;
        }
      }
      attrs.push({
        name: nameTok.value,
        args,
        span: this.spanFrom(atTok, endTok),
      });
    }
    return attrs;
  }

  private parseTypeRef(): WgslTypeRef {
    const startTok = this.expectIdent();
    const templateArgs: Array<WgslTypeRef | string> = [];
    let endTok = startTok;

    if (this.is('<')) {
      this.next();
      while (!this.is('>') && this.peek().kind !== 'eof') {
        if (
          this.peek().kind === 'ident' &&
          (this.is('<', 1) ||
            this.is(',', 1) ||
            this.is('>', 1) ||
            this.is('>>', 1))
        ) {
          templateArgs.push(this.parseTypeRef());
        } else {
          let raw = '';
          let depth = 0;
          while (this.peek().kind !== 'eof') {
            const t = this.peek();
            if (
              depth === 0 &&
              (t.value === ',' || t.value === '>' || t.value === '>>')
            ) {
              break;
            }
            if (t.value === '(' || t.value === '[' || t.value === '<') depth++;
            else if (t.value === ')' || t.value === ']') depth--;
            raw += (raw ? ' ' : '') + this.next().value;
          }
          if (raw.trim()) templateArgs.push(raw.trim());
        }
        if (this.is(',')) this.next();
        else if (this.is('>>')) {
          // Split `>>` into two closing `>` tokens when nested templates close together
          const gt2 = this.peek();
          this.tokens.splice(
            this.pos,
            1,
            { ...gt2, value: '>', end: gt2.start + 1 },
            {
              ...gt2,
              value: '>',
              start: gt2.start + 1,
              column: gt2.column + 1,
            },
          );
          break;
        }
      }
      endTok = this.expect('>');
    }

    const raw =
      templateArgs.length > 0
        ? `${startTok.value}<${templateArgs
            .map((a) => (typeof a === 'string' ? a : a.raw))
            .join(', ')}>`
        : startTok.value;

    return {
      name: startTok.value,
      templateArgs,
      raw,
      span: this.spanFrom(startTok, endTok),
    };
  }

  private parseStruct(attrs: WgslAttr[]): WgslStructDecl {
    const startTok = this.expect('struct');
    const name = this.expectIdent().value;
    this.expect('{');
    const members: WgslStructMember[] = [];
    while (!this.is('}') && this.peek().kind !== 'eof') {
      const mAttrs = this.parseAttributes();
      if (this.is('}')) break;
      const mNameTok = this.expectIdent();
      this.expect(':');
      const mType = this.parseTypeRef();
      const endTok = this.is(',') ? this.next() : this.peek(-1);
      members.push({
        attrs: mAttrs,
        name: mNameTok.value,
        type: mType,
        span: this.spanFrom(mAttrs[0]?.span ? mNameTok : mNameTok, endTok),
      });
    }
    const endTok = this.expect('}');
    if (this.is(';')) this.next();
    return {
      kind: 'struct',
      attrs,
      name,
      members,
      span: this.spanFrom(startTok, endTok),
    };
  }

  private parseAlias(): WgslAliasDecl {
    const startTok = this.expect('alias');
    const name = this.expectIdent().value;
    this.expect('=');
    const type = this.parseTypeRef();
    const endTok = this.expect(';');
    return {
      kind: 'alias',
      name,
      type,
      span: this.spanFrom(startTok, endTok),
    };
  }

  private parseVarDecl(attrs: WgslAttr[]): WgslVarDecl {
    const startTok = this.next();
    const kind = startTok.value as WgslVarDecl['kind'];
    let addressSpace: string | undefined;
    let accessMode: string | undefined;

    if (kind === 'var' && this.is('<')) {
      this.next();
      addressSpace = this.expectIdent().value;
      if (this.is(',')) {
        this.next();
        accessMode = this.expectIdent().value;
      }
      this.expect('>');
    }

    const name = this.expectIdent().value;
    let type: WgslTypeRef | undefined;
    if (this.is(':')) {
      this.next();
      type = this.parseTypeRef();
    }

    let init: string | undefined;
    if (this.is('=')) {
      this.next();
      init = this.consumeUntilSemicolon();
    }

    const endTok = this.is(';') ? this.next() : this.peek(-1);
    return {
      kind,
      attrs,
      ...(addressSpace ? { addressSpace } : {}),
      ...(accessMode ? { accessMode } : {}),
      name,
      ...(type ? { type } : {}),
      ...(init !== undefined ? { init } : {}),
      span: this.spanFrom(startTok, endTok),
    };
  }

  private parseConstAssert(): WgslConstAssertDecl {
    const startTok = this.expect('const_assert');
    const expr = this.consumeUntilSemicolon();
    const endTok = this.is(';') ? this.next() : this.peek(-1);
    return {
      kind: 'const_assert',
      expr,
      span: this.spanFrom(startTok, endTok),
    };
  }

  private parseFn(attrs: WgslAttr[]): WgslFnDecl {
    const startTok = this.expect('fn');
    const name = this.expectIdent().value;
    this.expect('(');
    const params: WgslParam[] = [];
    while (!this.is(')') && this.peek().kind !== 'eof') {
      const pAttrs = this.parseAttributes();
      if (this.is(')')) break;
      const pNameTok = this.expectIdent();
      this.expect(':');
      const pType = this.parseTypeRef();
      const endTok = this.is(',') ? this.next() : this.peek(-1);
      params.push({
        attrs: pAttrs,
        name: pNameTok.value,
        type: pType,
        span: this.spanFrom(pNameTok, endTok),
      });
    }
    this.expect(')');

    let returnAttrs: WgslAttr[] = [];
    let returnType: WgslTypeRef | undefined;
    if (this.is('->')) {
      this.next();
      returnAttrs = this.parseAttributes();
      returnType = this.parseTypeRef();
    }

    const { locals, calls, endTok } = this.parseFnBody();
    return {
      kind: 'fn',
      attrs,
      name,
      params,
      returnAttrs,
      ...(returnType ? { returnType } : {}),
      locals,
      calls,
      span: this.spanFrom(startTok, endTok),
    };
  }

  private parseFnBody(): {
    locals: WgslLocalDecl[];
    calls: WgslCallSite[];
    endTok: WgslToken;
  } {
    const locals: WgslLocalDecl[] = [];
    const calls: WgslCallSite[] = [];
    this.expect('{');
    let depth = 1;

    while (this.peek().kind !== 'eof' && depth > 0) {
      const tok = this.peek();
      if (tok.value === '{') {
        depth++;
        this.next();
        continue;
      }
      if (tok.value === '}') {
        depth--;
        const closed = this.next();
        if (depth === 0) {
          return { locals, calls, endTok: closed };
        }
        continue;
      }

      // Record local declarations (`let x`, `var x`, `const x`)
      if (
        (tok.value === 'let' || tok.value === 'var' || tok.value === 'const') &&
        this.peek(1).kind === 'ident'
      ) {
        const kwTok = this.next();
        const nameTok = this.next();
        locals.push({
          kind: kwTok.value as WgslLocalDecl['kind'],
          name: nameTok.value,
          span: this.spanFrom(kwTok, nameTok),
        });
        continue;
      }

      // Record function call sites (`ident(...)`) without skipping inner nested calls
      if (tok.kind === 'ident' && this.is('(', 1)) {
        const calleeTok = this.next();
        const args = this.peekCallArgs();
        calls.push({
          callee: calleeTok.value,
          args,
          span: {
            start: calleeTok.start,
            end: calleeTok.end,
            line: calleeTok.line,
            column: calleeTok.column,
          },
        });
        continue;
      }

      this.next();
    }

    throw new SyntaxError('Unterminated WGSL function body');
  }

  /** Non-destructively reads top-level call arguments starting at `(` so nested calls are still visited. */
  private peekCallArgs(): string[] {
    const args: string[] = [];
    let i = 1; // offset 0 is '('
    let depth = 1;
    let current = '';
    while (this.pos + i < this.tokens.length && depth > 0) {
      const t = this.peek(i);
      if (t.kind === 'eof') break;
      if (t.value === '(' || t.value === '[') {
        depth++;
        current += (current ? ' ' : '') + t.value;
      } else if (t.value === ')' || t.value === ']') {
        depth--;
        if (depth === 0) {
          if (current.trim()) args.push(current.trim());
          break;
        }
        current += (current ? ' ' : '') + t.value;
      } else if (t.value === ',' && depth === 1) {
        args.push(current.trim());
        current = '';
      } else {
        current += (current ? ' ' : '') + t.value;
      }
      i++;
    }
    return args;
  }

  private consumeUntilSemicolon(): string {
    let raw = '';
    let depth = 0;
    while (this.peek().kind !== 'eof') {
      const t = this.peek();
      if (depth === 0 && t.value === ';') break;
      if (t.value === '(' || t.value === '[' || t.value === '{') depth++;
      else if (t.value === ')' || t.value === ']' || t.value === '}') depth--;
      raw += (raw ? ' ' : '') + this.next().value;
    }
    return raw.trim();
  }

  private consumeBalancedRaw(open: string, close: string): string {
    let raw = '';
    let depth = 0;
    while (this.peek().kind !== 'eof') {
      const t = this.next();
      if (t.value === open) depth++;
      else if (t.value === close) depth--;
      raw += (raw ? ' ' : '') + t.value;
      if (depth === 0) break;
    }
    return raw;
  }
}

export function parseWgsl(source: string): WgslModule {
  const tokens = tokenizeWgsl(source, { includeComments: false });
  return new WgslParser(tokens).parseModule();
}
