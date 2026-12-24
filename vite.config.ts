import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    minify: true,
    rollupOptions: {
      external: ['node:fs', 'node:path', 'node:fs/promises', 'vite'],
    },
    lib: {
      entry: {
        index: resolve(__dirname, 'index.ts'),
        wgsl: resolve(__dirname, 'src/wgsl/index.ts'),
        ts: resolve(__dirname, 'src/ts/index.ts'),
        markdown: resolve(__dirname, 'src/markdown/index.ts'),
        stream: resolve(__dirname, 'src/stream/index.ts'),
        'vite-wgsl': resolve(__dirname, 'src/vite/wgsl.ts'),
        bundler: resolve(__dirname, 'src/index.ts'),
        cli: resolve(__dirname, 'src/cli.ts'),
      },
      formats: ['es', 'cjs'],
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
    extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json'],
  },
});
