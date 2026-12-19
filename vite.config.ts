import { attachRooms } from './server/rooms.mjs';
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
  plugins: [react(), {
    name: 'online-coop-rooms',
    configureServer(vite) { if (vite.httpServer) attachRooms(vite.httpServer); },
    configurePreviewServer(vite) { attachRooms(vite.httpServer); },
  }],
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
    // Keep Pixi intact to avoid initialization cycles across its class hierarchy.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Static (non-dynamic) chunks, evaluated before the entry chunk, so each
        // group must only read other groups' bindings lazily. Groups are processed in
        // order and pull in their dependencies, which keeps the deterministic
        // `sim`/`content` layer closed (sector packs read `@sim/constants` at module
        // scope) and the bakery closed with `palette.ts` (its tables are built at
        // module scope). Declare vendor groups first so app groups never swallow them.
        codeSplitting: {
          groups: [
            { name: 'pixi', test: /node_modules[\\/]pixi\.js[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            // Keep packs.json in the bootstrap, but load each sheet URL and manifest together
            // on demand. Grouping them with the static registry preloaded every boss on startup.
            {
              debugName: 'sprite-pack',
              test: /[\\/]assets[\\/]sprites[\\/][^\\/]+[\\/]/,
              name: (id) => 'pack-' + id.split(/[\\/]/).at(-2),
            },
            { name: 'content-sectors', test: /[\\/]src[\\/]content[\\/]sectors[\\/]/ },
            { name: 'content-catalog', test: /[\\/]src[\\/]content[\\/]/ },
            { name: 'sim-core', test: /[\\/]src[\\/]sim[\\/]/ },
            { name: 'audio-tracks', test: /[\\/]src[\\/]audio[\\/]tracks[\\/]/ },
            { name: 'render-bakery', test: /[\\/]src[\\/]render[\\/]sprites[\\/]/ },
            { name: 'render-terrain', test: /[\\/]src[\\/]render[\\/]terrain[\\/]/ },
            { name: 'render-core', test: /[\\/]src[\\/]render[\\/]/ },
            { name: 'ui', test: /[\\/]src[\\/]ui[\\/]/ },
          ],
        },
      },
    },
  },
});
