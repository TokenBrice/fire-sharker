import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

export const pathAliases = {
  '@sim': resolve(rootDir, 'src/sim'),
  '@content': resolve(rootDir, 'src/content'),
  '@render': resolve(rootDir, 'src/render'),
  '@audio': resolve(rootDir, 'src/audio'),
  '@platform': resolve(rootDir, 'src/platform'),
  '@app': resolve(rootDir, 'src/app'),
  '@ui': resolve(rootDir, 'src/ui'),
};

export default defineConfig({
  base: './',
  // Tauri-safe: keep the CLI output readable and expose the CLI's TAURI_ENV_* hints.
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  plugins: [react()],
  resolve: { alias: pathAliases },
  css: {
    modules: { localsConvention: 'camelCaseOnly' },
  },
  // Rust build artifacts churn on every cargo build; never trigger HMR for them.
  server: {
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/pixi.js')) return 'pixi';
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) return 'react';
          return undefined;
        },
      },
    },
  },
});
