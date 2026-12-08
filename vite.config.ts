import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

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
        'vite-wgsl': resolve(__dirname, 'src/vite/wgsl.ts'),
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
  plugins: [
    dts({
      include: ['index.ts', 'src/**/*.ts'],
    }),
  ],
});
