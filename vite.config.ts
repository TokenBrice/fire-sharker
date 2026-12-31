import { attachRooms } from './server/rooms.mjs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

export const { pathAliases }: { pathAliases: Record<string, string> } =
  await import(new URL('./scripts/path-aliases.mjs', import.meta.url).href);
const isTauriBuild = Boolean(process.env.TAURI_ENV_PLATFORM);

const TILESET_BUILD_ONLY_KEYS = ['names', 'sources', 'palette', 'generator', 'image'] as const;

const WEB_CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "script-src-elem 'self' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob: data:",
  "connect-src 'self' ws: wss: data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export function stripTilesetBuildMetadataPlugin(): Plugin {
  return {
    name: 'strip-tileset-build-metadata',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== 'asset' || !/(?:^|\/)tileset-[^/]+\.json$/.test(fileName)) continue;
        const raw = typeof output.source === 'string' ? output.source : Buffer.from(output.source).toString('utf8');
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        let changed = false;
        for (const key of TILESET_BUILD_ONLY_KEYS) {
          if (key in parsed) {
            delete parsed[key];
            changed = true;
          }
        }
        if (changed) {
          output.source = JSON.stringify(parsed);
        }
      }
    },
  };
}

export function webCspMetaPlugin(): Plugin {
  return {
    name: 'web-csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      // Tauri desktop builds enforce their own stricter HTTP-header CSP from src-tauri/tauri.conf.json
      // (including ipc:/asset: schemes); omit the web <meta> CSP there to avoid intersecting out IPC.
      if (isTauriBuild) return html;
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: WEB_CSP_POLICY },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
  };
}

export default defineConfig({
  base: './',
  // Tauri-safe: keep the CLI output readable.
  clearScreen: false,
  envPrefix: ['VITE_'],
  plugins: [
    react(),
    {
      name: 'online-coop-rooms',
      configureServer(vite) { if (vite.httpServer) attachRooms(vite.httpServer); },
      configurePreviewServer(vite) { attachRooms(vite.httpServer); },
    },
    stripTilesetBuildMetadataPlugin(),
    webCspMetaPlugin(),
  ],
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
    sourcemap: !isTauriBuild,
    // Keep Pixi intact to avoid initialization cycles across its class hierarchy.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      checks: { circularDependency: true },
      onwarn(warning, warn) {
        // Intercept cycles before Vite's default handler suppresses CIRCULAR_DEPENDENCY.
        if (warning.code === 'CIRCULAR_DEPENDENCY' || warning.code?.startsWith('CIRCULAR_CHUNK') ||
            /circular (?:chunk|dependency between chunks)/i.test(warning.message)) {
          throw new Error(warning.message);
        }
        warn(warning);
      },
      output: {
        // Static (non-dynamic) chunks, evaluated before the entry chunk, so each
        // group must only read other groups' bindings lazily. Groups are processed in
        // order and pull in their dependencies, which keeps the deterministic
        // `sim`/`content` layer closed (sector packs read `@sim/constants` at module
        // scope) and the bakery closed with `palette.ts` (its tables are built at
        // module scope). Declare vendor groups first so app groups never swallow them.
        codeSplitting: {
          groups: [
            {
              name: 'pixi',
              includeDependenciesRecursively: false,
              test: /node_modules[\\/](?:pixi\.js|eventemitter3|colord|ismobilejs|earcut|parse-svg-path)[\\/]/,
            },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            // Keep Vite's tiny preload helper out of async chunks (pixi/render-bakery/render-terrain)
            // so eager entry code never statically imports an async chunk just for __vitePreload.
            { name: 'vite-preload', test: /vite[\\/]preload-helper/ },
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
            // Keep non-title compositions out of Flight Deck boot in an async chunk without
            // swallowing shared audio runtime modules (`sequencer.ts`, `fmCore.ts`, `rockKit.ts`).
            {
              name: 'audio-tracks',
              includeDependenciesRecursively: false,
              test: /[\\/]src[\\/]audio[\\/]tracks[\\/](?:sector\d+|bosses|debrief|classic[\\/](?:stage\d+|endings))\.ts$/,
            },
            // The only render module Flight Deck startup needs: tiny, Pixi-free and dependency-free.
            { name: 'render-geom', test: /[\\/]src[\\/]render[\\/]simGeometry\.ts$/ },
            // Pixi-free render data shared by the async render chunks. Like `pixi`, `render-core`,
            // `render-bakery` and `render-terrain`, it loads only via rendererLoader.
            {
              name: 'render-shared',
              test: /[\\/]src[\\/]render[\\/](?:(?:arcadeBanners|bossVisuals|combatReadability|palette|biomes)\.ts$|bossVisualsCore[\\/](?!dreadnoughtWake\.ts$)|bossVisualsClassic[\\/](?!c1MiniBoss\.ts$))/,
            },
            { name: 'render-bakery', test: /[\\/]src[\\/]render[\\/]sprites[\\/]/ },
            { name: 'render-terrain', test: /[\\/]src[\\/]render[\\/]terrain[\\/]/ },
            { name: 'render-core', test: /[\\/]src[\\/]render[\\/]/ },
            // Online Lobby (+ qrcode-generator) and Combat UI (+ refitIcons/V8WingCabinet)
            // emit as async chunks, never preloaded on Flight Deck startup.
            {
              name: 'ui-online',
              includeDependenciesRecursively: false,
              test: /[\\/]src[\\/]ui[\\/]overlays[\\/]OnlineLobby\.tsx$|[\\/]src[\\/]ui[\\/]styles[\\/]online\.css$|node_modules[\\/]qrcode-generator[\\/]/,
            },
            {
              name: 'ui-combat',
              includeDependenciesRecursively: false,
              test: /[\\/]src[\\/]ui[\\/](?:hud[\\/](?:CombatFrame|V8WingCabinet|SlimHud|TouchHud|BossStrip|TouchControls|touchButton|touchStickMath|useSlimFlight|useTouchZones|activeModule|GuardPips|slim|combatTelemetry|touchSteering)\.(?:ts|tsx|css)$|overlays[\\/](?:CombatOverlays|DebriefOverlay|DraftPickerOverlay|PauseOverlay|SectorLoadErrorOverlay|refitIcons|refitModel|useCoopRefitNav|visibility)\.(?:ts|tsx)$|nav[\\/]refitPaneNav\.ts$|styles[\\/](?:r2Presentation|refitBay|touchRefit)\.css$)/,
            },
            { name: 'ui', test: /[\\/]src[\\/]ui[\\/]/ },
          ],
        },
      },
    },
  },
});
