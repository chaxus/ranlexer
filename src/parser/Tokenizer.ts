import {
  isAlpha,
  isColumnColon,
  isDigit,
  isUnderline,
  isWhiteSpace,
} from '@/utils/char';
import type { Plugins } from '@/ast/Plugins';
import type { Loc } from '@/ast/NodeType';

// Lexical analyzer divides the code into lexical units for the convenience of subsequent syntax analysis
// Essentially, code strings are scanned character by character and then grouped according to certain syntactic rules.
/**
 * @description: Declare some necessary types
 */
export enum TokenType {
  Let = 'Let',
  Const = 'Const',
  Var = 'Var',
  Assign = 'Assign',
  Function = 'Function',
  Class = 'Class',
  Number = 'Number',
  ArrowOperator = 'ArrowOperator',
  QuestionOperator = 'QuestionOperator',
  BinaryOperator = 'BinaryOperator',
  UpdateOperator = 'UpdateOperator',
  Identifier = 'Identifier',
  LeftParen = 'LeftParen',
  RightParen = 'RightParen',
  LeftCurly = 'LeftCurly',
  For = 'For',
  Switch = 'Switch',
  Case = 'Case',
  If = 'if',
  RightCurly = 'RightCurly',
  LeftBracket = 'LeftBracket',
  RightBracket = 'RightBracket',
  Comma = 'Comma',
  Dot = 'Dot',
  Semicolon = 'Semicolon',
  Colon = 'Colon',
  StringLiteral = 'StringLiteral',
  Return = 'Return',
  Import = 'Import',
  Export = 'Export',
  Default = 'Default',
  From = 'From',
  As = 'As',
  Asterisk = 'Asterisk',
}

// Scanning mode
export enum ScanMode {
  Normal,
  Identifier, // Scan identifiers, words
  StringLiteral,
  Number,
}

// Lexical analysis, token type, value, start position, end position, text
export type Token = {
  type: TokenType;
  value?: string;
  start: number;
  end: number;
  loc: {
    start: Loc;
    end: Loc;
  };
  raw?: string;
};

export interface TokenizerOption {
  plugins?: Array<Plugins>;
}

const makeToken = (
  type: TokenType,
  loc: Loc,
  value: string,
  extra?: { length?: number; raw?: string },
): Token => {
  const len = extra?.length ?? value.length;
  const endIndex = loc.index + len;
  return {
    type,
    value,
    start: loc.index,
    end: endIndex,
    loc: {
      start: loc,
      end: { line: loc.line, column: loc.column + len, index: endIndex },
    },
    ...(extra?.raw !== undefined ? { raw: extra.raw } : {}),
  };
};

const fixedToken =
  (type: TokenType, value: string) =>
  (loc: Loc): Token =>
    makeToken(type, loc, value);

// Token generator object, keyword & punctuation mapping
const TOKENS_GENERATOR: Record<
  string,
  (loc: Loc, value?: string, raw?: string) => Token
> = {
  let: fixedToken(TokenType.Let, 'let'),
  const: fixedToken(TokenType.Const, 'const'),
  var: fixedToken(TokenType.Var, 'var'),
  for: fixedToken(TokenType.For, 'for'),
  switch: fixedToken(TokenType.Switch, 'switch'),
  case: fixedToken(TokenType.Case, 'case'),
  if: fixedToken(TokenType.If, 'if'),
  assign: fixedToken(TokenType.Assign, '='),
  QuestionOperator: fixedToken(TokenType.QuestionOperator, '?'),
  import: fixedToken(TokenType.Import, 'import'),
  export: fixedToken(TokenType.Export, 'export'),
  from: fixedToken(TokenType.From, 'from'),
  as: fixedToken(TokenType.As, 'as'),
  asterisk: fixedToken(TokenType.Asterisk, '*'),
  default: fixedToken(TokenType.Default, 'default'),
  class: fixedToken(TokenType.Class, 'class'),
  function: fixedToken(TokenType.Function, 'function'),
  return: fixedToken(TokenType.Return, 'return'),
  arrowOperator: fixedToken(TokenType.ArrowOperator, '=>'),
  comma: fixedToken(TokenType.Comma, ','),
  leftParen: fixedToken(TokenType.LeftParen, '('),
  rightParen: fixedToken(TokenType.RightParen, ')'),
  leftBracket: fixedToken(TokenType.LeftBracket, '['),
  rightBracket: fixedToken(TokenType.RightBracket, ']'),
  leftCurly: fixedToken(TokenType.LeftCurly, '{'),
  rightCurly: fixedToken(TokenType.RightCurly, '}'),
  dot: fixedToken(TokenType.Dot, '.'),
  semicolon: fixedToken(TokenType.Semicolon, ';'),
  colon: fixedToken(TokenType.Colon, ':'),
  number: (loc, value = '') =>
    makeToken(TokenType.Number, loc, value, { raw: value }),
  binaryOperator: (loc, value = '') =>
    makeToken(TokenType.BinaryOperator, loc, value),
  updateOperator: (loc, value = '') =>
    makeToken(TokenType.UpdateOperator, loc, value),
  stringLiteral: (loc, value = '', raw = '') =>
    makeToken(TokenType.StringLiteral, loc, value, {
      length: value.length + 2,
      raw,
    }),
  identifier: (loc, value = '') => makeToken(TokenType.Identifier, loc, value),
};

// Single-character token
type SingleCharTokens =
  | '('
  | ')'
  | '{'
  | '}'
  | '['
  | ']'
  | '.'
  | ';'
  | ','
  | '*'
  | '='
  | '<'
  | '>'
  | ':'
  | '?';

// Single-character mapping to Token generator
const KNOWN_SINGLE_CHAR_TOKENS = new Map<
  SingleCharTokens,
  (typeof TOKENS_GENERATOR)[keyof typeof TOKENS_GENERATOR]
>([
  ['(', TOKENS_GENERATOR.leftParen],
  [')', TOKENS_GENERATOR.rightParen],
  ['[', TOKENS_GENERATOR.leftBracket],
  [']', TOKENS_GENERATOR.rightBracket],
  ['{', TOKENS_GENERATOR.leftCurly],
  ['}', TOKENS_GENERATOR.rightCurly],
  ['.', TOKENS_GENERATOR.dot],
  [';', TOKENS_GENERATOR.semicolon],
  [':', TOKENS_GENERATOR.colon],
  [',', TOKENS_GENERATOR.comma],
  ['*', TOKENS_GENERATOR.asterisk],
  ['=', TOKENS_GENERATOR.assign],
  ['?', TOKENS_GENERATOR.QuestionOperator],
]);
// Quotation token
const QUOTATION_TOKENS = ["'", '"', '`'];
// 操作符token
const BINARY_OPERATOR_TOKENS = [
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '&',
  '|',
  '~',
  '<<',
  '>>',
  'in',
  'of',
  '**',
  'instanceof',
  '==',
  '!=',
  '===',
  '!==',
  '>',
  '<',
  '>=',
  '<=',
];

const UPDATE_OPERATOR_TOKENS = ['++', '--'];

/**
 * @description: Lexical analyzer, word divider
 * In the process of scanning characters, different characters need to be processed differently. Specific strategies are as follows:
 * 1. If the current character is a separator, such as a space, it is skipped.
 * 2. The current character is a letter, and you need to continue scanning to obtain a complete word:
 *  If the word is a syntax keyword, create a Token for the keyword
 *  Otherwise, it is treated as a normal variable name
 * 3. If the current character is a single character, such as {,}, (,), create a Token corresponding to the single character
 */
export class Tokenizer {
  private _tokens: Token[] = []; //  The final result is an array of tokens
  private _currentIndex: number = 0; // Scan the location of the current code snippet
  private _source: string; // The code snippet currently passed in
  private _scanMode = ScanMode.Normal; // Scan mode, and perform different operations on different types
  private _options: TokenizerOption;
  private _line: number;
  private _column: number;
  private _index: number;
  /**
   * @description: Parameters are snippets of code
   * @param {string} input
   */
  constructor(input: string, options: TokenizerOption = {}) {
    this._options = options;
    this._source = input; // Obtain source code
    this._line = 1;
    this._column = 0;
    this._index = 0;
  }
  /**
   * @description: Main program, scan string to generate token
   */
  tokenize(): Token[] {
    // scan
    while (this._currentIndex < this._source.length) {
      // exec plugins
      this._options.plugins?.forEach((element) => {
        const currentIndex = this._currentIndex;
        const tokens = element.tokenizer(currentIndex, this._source);
        if (tokens.length > 0) {
          this._tokens.concat(tokens);
          this._currentIndex += tokens[tokens.length - 1].end - currentIndex;
        }
      });
      const currentChar = this._source[this._currentIndex];
      const startIndex = this._currentIndex;
      const startLoc: Loc = {
        line: this._line,
        column: this._column,
        index: startIndex,
      };
      // 1. Determines whether it is a delimiter
      if (isWhiteSpace(currentChar)) {
        this._currentIndex++;
        this._index++;
        this._column++;
        continue;
      }
      if (isColumnColon(currentChar)) {
        this._currentIndex++;
        this._column = 0;
        this._line++;
        this._index++;
        continue;
      }
      // 2. instanceof
      if (
        BINARY_OPERATOR_TOKENS.includes(this._getNextNumberChar(9)) &&
        this._scanMode === ScanMode.Normal
      ) {
        this._tokens.push(
          TOKENS_GENERATOR.binaryOperator(startLoc, this._getNextNumberChar(9)),
        );
        this._currentIndex += 10;
        continue;
      }
      // 3. Determine if it is a single character () {}.; *
      else if (KNOWN_SINGLE_CHAR_TOKENS.has(currentChar as SingleCharTokens)) {
        if (this._getNextNumberChar() === '=>') {
          this._tokens.push(
            TOKENS_GENERATOR.arrowOperator(startLoc, currentChar),
          );
          this._currentIndex += 2;
          continue;
        }
        const previousToken = this._getPreviousToken();
        // * Character special processing
        if (
          previousToken &&
          currentChar === '*' &&
          previousToken.type !== TokenType.Import &&
          previousToken.type !== TokenType.Export
        ) {
          // If it is not import/export, it is considered to be a binary operator to avoid miscalculation {
          this._tokens.push(TOKENS_GENERATOR.asterisk(startLoc, currentChar));
          this._currentIndex++;
          continue;
          // Otherwise, follow the * in import/export
        }
        const token = KNOWN_SINGLE_CHAR_TOKENS.get(
          currentChar as SingleCharTokens,
        )!(startLoc);
        this._tokens.push(token);
        this._currentIndex++;
      }
      // 5. Determine the binary operator
      else if (
        BINARY_OPERATOR_TOKENS.includes(this._getNextNumberChar(2)) &&
        this._scanMode === ScanMode.Normal
      ) {
        this._tokens.push(
          TOKENS_GENERATOR.binaryOperator(startLoc, this._getNextNumberChar(2)),
        );
        this._currentIndex += 3;
        continue;
      } else if (
        BINARY_OPERATOR_TOKENS.includes(this._getNextNumberChar()) &&
        this._scanMode === ScanMode.Normal
      ) {
        this._tokens.push(
          TOKENS_GENERATOR.binaryOperator(startLoc, this._getNextNumberChar(1)),
        );
        this._currentIndex += 2;
        continue;
      } else if (
        UPDATE_OPERATOR_TOKENS.includes(this._getNextNumberChar()) &&
        this._scanMode === ScanMode.Normal
      ) {
        this._tokens.push(
          TOKENS_GENERATOR.updateOperator(startLoc, this._getNextNumberChar()),
        );
        this._currentIndex += 2;
        continue;
      } else if (
        BINARY_OPERATOR_TOKENS.includes(currentChar) &&
        this._scanMode === ScanMode.Normal
      ) {
        this._tokens.push(
          TOKENS_GENERATOR.binaryOperator(startLoc, currentChar),
        );
        this._currentIndex++;
        continue;
      }
      // 4. Determine whether it is quoted
      else if (QUOTATION_TOKENS.includes(currentChar)) {
        // If it's quotes, scan the string variable
        this.scanStringLiteral();
        // Skip the closing quotes
        this._currentIndex++;
        continue;
      }
      // 2. Tell if it's a letter
      else if (isAlpha(currentChar)) {
        // Scan identifier
        this.scanIdentifier();
        continue;
      }
      // 6. Judge number
      else if (isDigit(currentChar)) {
        this._scanNumber();
        continue;
      }
    }
    this._resetCurrentIndex();
    // Returns the resulting token array
    return this._getTokens();
  }
  /**
   * @description: Set the scanning mode
   * @param {ScanMode} mode
   */
  private _setScanMode(mode: ScanMode) {
    this._scanMode = mode;
  }
  /**
   * @description: Reset scan mode to normal mode
   */
  private _resetScanMode() {
    this._scanMode = ScanMode.Normal;
  }
  // Scan identifier
  scanIdentifier(): void {
    this._setScanMode(ScanMode.Identifier);
    // Continue scanning until you have collected complete words
    let identifier = '';
    let currentChar = this._getCurrentChar();
    const startIndex = this._currentIndex;
    const startLoc: Loc = {
      line: this._line,
      column: this._column,
      index: startIndex,
    };
    // If it is letters, numbers, and underscores, collect them as characters
    while (
      isAlpha(currentChar) ||
      isDigit(currentChar) ||
      isUnderline(currentChar)
    ) {
      identifier += currentChar;
      this._currentIndex++;
      currentChar = this._getCurrentChar();
    }
    let token;
    // 1. The result is a keyword
    if (identifier in TOKENS_GENERATOR) {
      token =
        TOKENS_GENERATOR[identifier as keyof typeof TOKENS_GENERATOR](startLoc);
    }
    // 2. The result is an identifier
    else {
      token = TOKENS_GENERATOR['identifier'](startLoc, identifier);
    }
    // Lexical analysis adds this._tokens
    this._tokens.push(token);
    this._resetScanMode();
  }
  // Scan string variable
  scanStringLiteral(): void {
    this._setScanMode(ScanMode.StringLiteral);
    const startIndex = this._currentIndex;
    const startLoc: Loc = {
      line: this._line,
      column: this._column,
      index: startIndex,
    };
    let currentChar = this._getCurrentChar();
    // Record quotes
    const startQuotation = currentChar;
    // Keep looking for strings
    this._currentIndex++;
    let str = '';
    currentChar = this._getCurrentChar();
    while (currentChar && currentChar !== startQuotation) {
      str += currentChar;
      this._currentIndex++;
      currentChar = this._getCurrentChar();
    }
    const token = TOKENS_GENERATOR.stringLiteral(
      startLoc,
      str,
      `${startQuotation}${str}${startQuotation}`,
    );
    // Lexical analysis adds this._tokens
    this._tokens.push(token);
    this._resetScanMode();
  }
  _scanNumber(): void {
    this._setScanMode(ScanMode.Number);
    const startIndex = this._currentIndex;
    const startLoc: Loc = {
      line: this._line,
      column: this._column,
      index: startIndex,
    };
    let number = '';
    let currentChar = this._getCurrentChar();
    let isFloat = false;
    while (isDigit(currentChar) || (currentChar === '.' && !isFloat)) {
      if (currentChar === '.') {
        isFloat = true;
      }
      number += currentChar;
      this._currentIndex++;
      currentChar = this._getCurrentChar();
    }
    if (isFloat && currentChar === '.') {
      throw new Error('Unexpected character "."');
    }
    const token = TOKENS_GENERATOR.number(startLoc, number);
    // Lexical analysis adds this._tokens
    this._tokens.push(token);
    this._resetScanMode();
  }
  /**
   * @description: Returns the current character
   * @return {string}
   */
  private _getCurrentChar() {
    return this._source[this._currentIndex];
  }

  private _getNextChar(index: number = 1) {
    if (this._currentIndex + index < this._source.length) {
      return this._source[this._currentIndex + index];
    }
    return '';
  }

  private _getNextNumberChar(index: number = 1) {
    const size = this._currentIndex + index;
    if (size < this._source.length) {
      let str = '';
      for (let i = this._currentIndex; i <= size; i++) {
        str += this._source[i];
      }
      return str;
    }
    return '';
  }

  private _resetCurrentIndex() {
    this._currentIndex = 0;
  }

  private _getTokens() {
    return this._tokens;
  }
  /**
   * @description: Returns the last Token
   * @return {Token}
   */
  private _getPreviousToken() {
    // front Token
    if (this._tokens.length > 0) {
      return this._tokens[this._tokens.length - 1];
    }
    // throw new Error('Previous token not found')
  }
}
