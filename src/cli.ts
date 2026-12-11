#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { stripTypes } from './ts/index';
import {
  generateWgslDts,
  generateWgslPacker,
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  reflectWgsl,
} from './wgsl/index';

const HELP = `ranlexer CLI — zero-dependency WGSL/WESL & TypeScript toolkit

Usage:
  ranlexer lint <file...>                 Static lint WGSL/WESL shaders
  ranlexer reflect <file> [--dts|--packer|--json]
                                          Reflect W3C Table 15.4.1 struct layouts
  ranlexer minify <file>                  Minify WGSL source (spec-compliant)
  ranlexer strip <file>                   Strip TypeScript types to JavaScript
  ranlexer --help                         Show this help message
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    process.stdout.write(HELP);
    return;
  }

  if (cmd === 'lint') {
    const files = args.slice(1).filter((a) => !a.startsWith('-'));
    if (files.length === 0) {
      process.stderr.write('Error: provide at least one WGSL/WESL file.\n');
      process.exitCode = 1;
      return;
    }
    let errorCount = 0;
    for (const file of files) {
      const abs = path.resolve(file);
      const src = await fs.readFile(abs, 'utf8');
      const diags = lintWgsl(src);
      for (const d of diags) {
        const tag = d.severity === 'error' ? 'ERROR' : 'WARN';
        process.stderr.write(
          `${file}:${d.line}:${d.column} [${tag}] ${d.rule}: ${d.message}\n`,
        );
        if (d.severity === 'error') errorCount++;
      }
    }
    if (errorCount > 0) {
      process.exitCode = 1;
    } else {
      process.stdout.write(
        `OK: 0 errors across ${files.length} ${files.length === 1 ? 'file' : 'files'}.\n`,
      );
    }
    return;
  }

  if (cmd === 'reflect') {
    const file = args.slice(1).find((a) => !a.startsWith('-'));
    if (!file) {
      process.stderr.write('Error: provide a WGSL/WESL file.\n');
      process.exitCode = 1;
      return;
    }
    const src = await fs.readFile(path.resolve(file), 'utf8');
    const refl = reflectWgsl(parseWgsl(src));
    if (args.includes('--dts')) {
      process.stdout.write(generateWgslDts(refl));
    } else if (args.includes('--packer')) {
      process.stdout.write(generateWgslPacker(refl));
    } else {
      process.stdout.write(`${JSON.stringify(refl, null, 2)}\n`);
    }
    return;
  }

  if (cmd === 'minify') {
    const file = args[1];
    if (!file) {
      process.stderr.write('Error: provide a WGSL file.\n');
      process.exitCode = 1;
      return;
    }
    const src = await fs.readFile(path.resolve(file), 'utf8');
    process.stdout.write(`${minifyWgsl(src)}\n`);
    return;
  }

  if (cmd === 'strip') {
    const file = args[1];
    if (!file) {
      process.stderr.write('Error: provide a TypeScript file.\n');
      process.exitCode = 1;
      return;
    }
    const src = await fs.readFile(path.resolve(file), 'utf8');
    process.stdout.write(stripTypes(src));
    return;
  }

  process.stderr.write(`Unknown command: '${cmd}'. Run 'ranlexer --help'.\n`);
  process.exitCode = 1;
}

void main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
