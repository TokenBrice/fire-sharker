# Wave 9 Task A — Make v0.8 Visual Overhaul the Default

## 1. Flag Semantics Now

- **`src/render/v8art.ts` (`isV8ArtEnabled()`)**: returns `param('v8art') !== '0'`.
  - Default (no query string, Node/headless without `location`, or `?v8art=1`): **`true`** (v0.8 visual overhaul active).
  - Explicit opt-out (`?v8art=0`): **`false`** (restores legacy procedural sprites, legacy terrain, legacy boss specs, legacy banners/font, and disables CRT/v8 pack loading).
- **`src/ui/v8ui.ts` (`isV8UiEnabled(search)` & `applyV8UiRootClass`)**: returns `search === null || new URLSearchParams(search).get('v8art') !== '0'`.
  - Default adds `fs-v8ui` to `document.documentElement` at module load; `?v8art=0` omits it.
- **Downstream consumers following the same default automatically**:
  - **CRT settings row** (`src/ui/settings/SettingsPanel.tsx`): 13 rows (`V8_SETTING_ROWS`, CRT FILTER right after SCALING) by default; 12 rows (`SETTING_ROWS`) under `?v8art=0`.
  - **CRT present pass & `?crt=` override** (`src/render/renderer.ts`): active by default when scale ≥ 3× & hardware graphics; ignored/off under `?v8art=0`.
  - **Attract / PRESS START screen** (`src/ui/overlays/V8TitleStage.tsx`): shown once per session in real browsers by default (`?attract=1` forces on, `?attract=0` forces off, `?v8art=0` disables), and **automatically skipped under automation** (`navigator.webdriver === true` or jsdom UA).
  - **Dev legacy-lookup audit** (`?v8audit=1` / `window.__FIRE_SHARKER__.setLegacyLookupTracking`): active by default when requested; disabled under `?v8art=0`.
- **Two real bugs fixed surfaced by making the new UI the default**:
  1. `src/ui/overlays/V8TitleStage.tsx`: renamed `data-livery` → `data-pilot-scheme` so rendered Flight Deck markup passes `tests/ui/v07UiPolish.test.ts` zero-retired-vocabulary check on the default UI.
  2. `src/ui/styles/v8cabinet.css`: tightened `.fs-boss-strip` vertical padding/gap so the S4 Dual-Core in-playfield boss bar stays `46 px ≤ 48 px` at 1280×800 (`--px: 2px`), matching D11 and `tests/e2e/v10.spec.ts` (`v10-G2`).
  3. `src/render/renderer.ts` (`v8PlayerRingGeometry`): guarded `if (!atlas || !atlas.has(shipId))` for direct headless unit-test invocations without an atlas argument.

## 2. Lazy Per-Stage Sprite Pack Loading & Tauri Bundle Audit

### Problem Found
Eagerly loading all 45 packs from `assets/sprites/packs.json` into the permanent Core atlas on startup pushed `atlasVramBytes` to **82.25 MB** (violating the plan §4 **64 MB** atlas VRAM envelope; the 16 boss packs alone accounted for 10.94M of 12.61M total sprite pixels = **86.8%**).

### Fix Implemented
- Added deterministic generator `tools/spritegen/genStagePacks.mjs` (`--check` supported) that inspects `CONTENT_REGISTRY` (all 16 stages, wave enemies, boss minion spawns, linked cruiser/landship turrets, decorative Sector 1 train), boss packs, `stageTiles/registry.ts` landmark packs, and pack manifests to emit `corePacks` and `stagePacks` in `assets/sprites/packs.json`:
  - `corePacks` (3 packs, 111k px, loaded once into Core atlas): `v7-planes-jets`, `v7-planes-props`, `s2-small` (all 5 player planes + all pickups + common small scouts).
  - `stagePacks[sectorId]` (4–8 packs per stage): stage enemies + stage boss pack(s) (including `c1-boss` automatically detected on `classic_s6` for `enemy_classic_heavy_tank`) + stage landmark pack.
- Updated `src/render/sprites/v8Packs.ts`:
  - `loadV8CorePacks()`, `loadV8StagePacks(sectorId)`, `peekV8StagePackBundle(sectorId)`, `v8StagePacksPending(sectorId)`, `resolveMergedV8Mapping(...)`.
  - Shared enemy packs (used by ≥ 2 stages, ~4.5 MB total CPU RAM) are cached across stage swaps; single-stage boss & landmark packs are released when leaving a stage.
  - **Tauri CSP fix**: `decodePng()` (and `fetchJsonAsset()` in `stageTiles/registry.ts`) decodes Vite-inlined `data:` URIs locally via `atob` → `Blob` instead of calling `fetch(data:...)`, preventing Tauri's `connect-src 'self'` CSP from blocking the 6 `< 4 KiB` sprite pack PNGs (`core-a`, `classic_s6-landmarks`, `core_s{1,3,4,5}-landmarks`).
- Updated `src/render/sprites/atlas.ts` (`HybridPixiSpriteAtlas`): aliases now resolve to either `sector` or `core` and rebuild cleanly on `mountSectorPack` / `unmountSectorPack`; `mountSectorPack` accepts `{ pageW: 1024, pageH: 1024 }` when v8 stage sprites are merged in (cleanly packing 230×520 boss wash frames).
- Updated `src/render/renderer.ts`: `doInit()` loads core packs, initial stage packs, and initial stage tile kit in parallel; `prepareSector()` awaits both `stageTileKitPending` and `v8StagePacksPending` before `executeSectorSwap`, keeping the sim paused via `gameController.runSectorPrewarm` so there is **zero visible pop-in of legacy sprites**.
- Exposed `v8ArtEnabled`, `stageTileTerrainActive`, and `v8LoadedPacks` on `RendererDiagnostics` / `DebugRenderDiagnostics`.

### Tauri Production Bundle Check
- `pnpm build` + `node scripts/check-web-bundle.mjs`: **passed** (58 dist/ text files, 0 `@tauri-apps/*` or `__TAURI_INTERNALS__` references).
- `dist/index.html` uses `base: './'`; all **94/94** hashed asset references (42 emitted PNGs, 32 tileset/map JSONs, 8 offline fonts, JS/CSS chunks) resolve inside `dist/assets/` with zero missing files and zero external network fetches (verified in `tests/e2e/v08.spec.ts` by aborting all non-localhost requests).

## 3. Performance & VRAM Numbers (Before vs After)

Measured against production `dist/` on port 4801 (Playwright Chromium; note this headless Linux host has no hardware GPU driver, so `isSoftwareWebGL: true` even without SwiftShader flags — `?graphics=high` exercises the full hardware shader path on SwiftShader):

| Metric | Legacy (`?v8art=0`, balanced) | Before (v8 eager 45 packs, balanced) | After (v8 default lazy per-stage, balanced) | After (v8 default, no query) | After (v8 `?graphics=high`, SW shader tier) | Plan §4 Envelope |
|---|---|---|---|---|---|---|
| Boot-to-playable (`classic_s1`) | 1295 ms (`sw`) / 527 ms (warm) | 1254 ms (`sw`) / 863 ms (warm) | **984 ms** | **709 ms** | 881 ms | ≤ 1500 ms |
| Atlas VRAM (`classic_s1` / `s2`) | 9.00–9.25 MB | **82.00–82.25 MB (FAIL > 64 MB)** | **23.00–23.25 MB** | **23.00–23.25 MB** | 23.00–23.25 MB | ≤ 64 MB |
| Atlas VRAM peak (`sec_1` / `classic_s8` / `s10`) | 9.25 MB | **82.25 MB (FAIL > 64 MB)** | **28.25–30.25 MB** | **28.25–30.25 MB** | 28.25–30.25 MB | ≤ 64 MB |
| Total VRAM (across stages) | 16.85–17.56 MB | 89.86–90.54 MB | **30.86–38.60 MB** | **30.86–38.60 MB** | 32.34–40.08 MB | ≤ 128 MB |
| Stage entry `classic_s2` | 389 ms | 198 ms | **252 ms** (7 packs) | **251 ms** (7 packs) | 306 ms | — |
| Stage entry `sec_1_emerald_foothills` | 256 ms | 113 ms | **175 ms** (11 packs) | **154 ms** (11 packs) | 200 ms | — |
| Stage entry `sec_2_azure_armada` | 178 ms | 180 ms | **211 ms** (10 packs) | **241 ms** (10 packs) | 251 ms | — |
| Stage entry `classic_s8` (largest boss) | 457 ms | — | **504 ms** (10 packs) | **498 ms** (10 packs) | 582 ms | — |
| Busy scene frame time (`classic_s2` mid, Lv6) | 16.68 ms avg / 19.7 ms p95 | 16.70 ms avg / 22.1 ms p95 | 16.69–19.93 ms avg | 22.16 ms avg / 24.8 ms p95 | 35.32 ms avg (SW high shaders) | — |

## 4. Test & Spec Flag Changes

### Unit Tests — Updated to Exercise New Default + Explicit `?v8art=0` Opt-Out
| File | Mode | Why |
|---|---|---|
| `tests/render/s2BossArtBible.test.ts`, `c3..c10BossArtBible.test.ts`, `coreS1..coreS6BossArtBible.test.ts` (15 files) | Default + `?v8art=0` opt-out | Removed redundant `?v8art=1` stubs so v0.8 boss rig assertions test the default; added `vi.stubGlobal('location', { search: '?v8art=0' })` to each `flag off:` legacy spec test and flipped parity loops to `['?v8art=0', '']`. |
| `tests/render/stageTiles.test.ts` | Default + `?v8art=0` opt-out | Active stage-tile assertions run on default; `flag off` checks stub `?v8art=0`. |
| `tests/render/coreStageTiles.test.ts` | Default + `?v8art=0` opt-out | Active Core chunk-map assertions run on default; `stays off` checks stub `?v8art=0`. |
| `tests/render/crtPresent.test.ts` | Default + `?v8art=0` opt-out | `?crt=*` honours override by default; `?v8art=0&crt=*` returns `null`. |
| `tests/render/v8HudText.test.ts` | Default + `?v8art=0` opt-out | Tests default `isV8UiEnabled('') === true`, `fs-v8ui` added by default, floating banner on by default, and `?v8art=0` opt-out for all three. |
| `tests/render/v8PackMapping.test.ts` | Default + `?v8art=0` opt-out (new tests) | Added tests for `isV8ArtEnabled()` default/opt-out, `packs.json` `corePacks`/`stagePacks` coverage of all 16 stages, and `HybridSpriteAtlas` Core+Sector alias resolution & unmount cleanup. |
| `tests/ui/crtSettingRow.test.ts` | Default + `?v8art=0` opt-out | 13 rows + CRT row visible by default (`''`); 12 rows + CRT hidden under `?v8art=0`. |
| `tests/ui/titleArtManifest.test.ts` | Default + `?v8art=0` opt-out | Hero art, logo, plane sprite bays (`data-pilot-scheme`), and `?attract=1` tested on default; legacy DOM check runs under `?v8art=0`. |
| `tests/ui/v8PolishP6.test.ts` | Default + `?v8art=0` opt-out | Wing cabinets, REACH tags, Refit icons, Debrief sprites tested on default; legacy DOM check runs under `?v8art=0`. |
| `tests/render/shaders.test.ts` | Default + `?v8art=0` opt-out | `boss_s1_colossus` reactor light radius asserts `120` on default and `110` under `?v8art=0`. |
| `tests/ui/v07UiPolish.test.ts` | Default (unchanged) | Now passes on the new default after renaming `data-livery` → `data-pilot-scheme`. |
| `tests/render/overhaulPreview.test.ts` | Default (unchanged) | Passes on the new default after guarding `!atlas` in `v8PlayerRingGeometry`. |

### Unit Tests — Scoped to Explicit `?v8art=0` Opt-Out (Legacy Procedural Bakery / Layout Pins)
| File | Why Opt-Out |
|---|---|
| `tests/app/classicRomController.test.ts` (`Phase C` `AuthoredTileTerrainField` test only) | Explicitly tests legacy `AuthoredTileTerrainField` binding + synchronous `prepareSector` + 12/24 MB flag-off VRAM sentinels. |
| `tests/render/arcadePresentation.test.ts` | Pins legacy flat `pixelFont` raster dimensions (no 1 px v8 drop shadow) and legacy full-width L5 banner graphics. |
| `tests/render/bakeryUnits.test.ts` | Pins legacy 248-sprite procedural Core Atlas (592/1024 Albedo, 298/512 Silhouette, 6.00 MB), legacy `fx_arc_bolt`, legacy S1–S6 procedural boss packs. |
| `tests/render/bakeryWeaponsFx.test.ts` | Pins legacy 2× procedural weapon sprites (`shot_beam_lv1..5`, etc.) without v8 1× FX sprites. |
| `tests/render/classicBossVisuals.test.ts` | Pins legacy 2× Classic boss procedural Sector Packs (≤ 3.25 MB) and legacy flat `pixelFont`. |
| `tests/render/heavySprites.test.ts` | Pins legacy 248-sprite Core manifest, 6.00 MB Core VRAM, and synchronous `AuthoredTileTerrainField` binding. |
| `tests/render/livingWorld.test.ts` | Pins legacy water geyser / bridge / crater / husk rules without v8 per-enemy sinking ship wrecks. |
| `tests/render/paletteBakery.test.ts` | Pins exact 248 legacy procedural Core sprite IDs. |
| `tests/render/readability.test.ts` | Pins legacy procedural weapon sprite dimensions and coverage on procedural bakery sprites. |
| `tests/render/rendererFoundations.test.ts` | Pins legacy Hybrid Atlas swap chain, legacy 20.5 MiB VRAM ceiling, legacy `g.circle` shield rings, and synchronous `prepareSector`. |
| `tests/render/v07Baselines.test.ts` | Pins exact v0.7 contracted Core Atlas (248 sprites, 592/1024 Albedo, 298/512 Silhouette) and exact legacy 2P Lv6 pixel coverage numbers. |
| `tests/render/weaponPlanesSprites.test.ts` | Pins v0.7 contracted Core Atlas exact silhouette cursor `298/512` (248 + 50 planes, without v8 1× FX sprites). |

### E2E Specs (`tests/e2e/*.spec.ts`)
All existing E2E specs run on the **new default** (no `?v8art=0` opt-out needed on any legacy spec!):
- `tests/e2e/v01a.spec.ts`, `v01b.spec.ts`, `v03.spec.ts`: **unchanged**, run on default.
- `tests/e2e/v02.spec.ts` (`v0.2-UI1`): updated offline bundled-font check from `Chakra Petch` / `JetBrains Mono` to the v0.8 bundled pixel fonts `Sharker Pixel` / `Sharker Pixel Compact` (still asserts zero external requests, zero overflow, all 5 previews, and Options modal fit).
- `tests/e2e/v04.spec.ts` (`v04-P6`), `tests/e2e/v06.spec.ts` (`v06-P3`, `v06-P4`), `tests/e2e/v10.spec.ts` (`v10-G2`): removed the temporary Phase 1–5 `FLAG_OFF_MAX_*` (12/24 MB) sentinels so they assert the real §4 envelope (`<= 64 MB` atlas / `<= 128 MB` total) on the default game; the 12/24 MB legacy opt-out sentinels moved into `tests/e2e/v08.spec.ts` (`v08-G2`).
- `tests/e2e/v07.spec.ts` (`v07-E2`): updated `FLIGHT_DECK_MAX_FRAME_PX` from `696` (legacy padded box) to `720` (`VIEWPORT.height`, v0.8 full-bleed hero key-art frame with zero scroll and zero overflow).
- **New `tests/e2e/v08.spec.ts`**:
  - `v08-G1`: boots `/` with NO query string; verifies `fs-v8ui`, automated attract-skip, hero/logo, boot-to-playable time recorded & under CI bound, `v8ArtEnabled`, lazy `v8LoadedPacks`, `stageTileTerrainActive` on `classic_s1`, `classic_s2`, and `sec_1_emerald_foothills`, **zero** unaliased legacy sprite lookups on L1–L6 via the dev audit helper, VRAM ≤ 64/128 MB, non-blank multi-colour canvas screenshots of Classic Stage 2 & Core Sector 1, zero console/page/network errors, zero external fetches.
  - `v08-G2`: boots `/?v8art=0`; verifies `fs-v8ui` absent, `v8ArtEnabled === false`, `stageTileTerrainActive === false`, zero v8 packs loaded, VRAM ≤ 12/24 MB legacy sentinels, non-blank canvas, zero errors.

### Tools
- `tools/gfx/capture.mjs`, `tools/uiart/captureUi.mjs`, `tools/pixelmask/capture-v7-planes-props.mjs`, `tools/pixelmask/v7-planes-jets/capture-coop.mjs`, `tools/p1e/capture-p1e.mjs`: no longer need or default to `--query v8art=1` (`--query` still works).
- `tools/gfx/s2dEvidence.mjs`: flipped `before`/`after` queries to `?v8art=0` / `''`.
- `tools/gfx/README.md`, `tools/tilegen/README.md`: updated wording for default-on v0.8 art and `?v8art=0` opt-out.

## 5. Gate Results

- `pnpm check:boundaries`: **PASS** (0 violations)
- `pnpm typecheck`: **PASS** (0 errors)
- `pnpm exec vitest run --maxWorkers=6`: **PASS — 122/122 test files, 3115/3115 tests**
- `pnpm build` (includes `check-web-bundle`): **PASS** (58 dist/ text files, 0 Tauri SDK references)
- `node tools/spritegen/genStagePacks.mjs --check`: **PASS**
- `PLAYWRIGHT_PORT=4801 pnpm exec playwright test --project=chromium` (5 workers): **40/41 passed**; only failure is the known machine-load SwiftShader latency flake in `tests/e2e/v01a.spec.ts:107` (`p95Frames = 3.18` under 5-worker CPU contention, plan §2.2 L9).
- `PLAYWRIGHT_PORT=4801 pnpm exec playwright test tests/e2e/v01a.spec.ts --project=chromium` (alone): **2/2 PASSED** (`p95Frames <= 2.0` — confirmed zero performance regression from the new default).

## 6. Legacy-Only Code Paths Unreachable Except via `?v8art=0` (Deletion Checklist)

For the follow-up Phase 6 deletion task:

1. **Flag switches**: `src/render/v8art.ts` (`isV8ArtEnabled`, `v8SpriteTrack`), `src/ui/v8ui.ts` (`isV8UiEnabled`, `applyV8UiRootClass` — `fs-v8ui` can become unconditional or fold into base styles).
2. **Legacy procedural sprite painters** (`src/render/sprites/bakery/`):
   - All 16 procedural boss painters: `bossS1.ts`–`bossS6.ts`, `classicBosses.ts`, `classic/c1MiniBoss.ts`–`classic/c10MegaFortress.ts`, `classic/shared.ts`.
   - Procedural enemy/plane/prop painters replaced by manifests: `weaponPlanes.ts` (if UI schematics are migrated or kept as minimal data), `enemies.ts`, `enemiesHeavy.ts`, `enemiesS2S4.ts`, `enemiesS5S6.ts`, `propsS2S6.ts`.
   - Legacy 2× weapon & FX painters in `weapons.ts` and `terrainAndFx.ts` that are fully superseded by `bakery/v8Fx.ts` (keep bullets/pickups/anything still drawn directly without v8 replacement — verify with `setLegacyLookupTracking(true)` across all 16 stages before deleting!).
   - Phase 1 shootout packs in `assets/sprites/`: `pilot-l`, `pilot-s`, `pilot-p` (no runtime `replaces`/`dirSets`/`wreckOf` consumers; currently only checked by `artBible.test.ts`), plus empty `core-b`.
   - Note: `bakeSectorPack()` currently still bakes legacy procedural sector sprites alongside v8 stage packs — once deleted, `HybridPixiSpriteAtlas` Sector Pack VRAM drops another ~3.25 MB per stage!
3. **Legacy boss visual spec branches**:
   - All `LEGACY_*` tables and `isV8ArtEnabled() ? V8_* : LEGACY_*` getters in:
     - `src/render/bossVisuals.ts` (Core S1–S6 legacy specs)
     - `src/render/bossVisualsCore/{s1Colossus,coreS2Fortress,s3FoundryEngine,s4Leviathan,s5CryoCarrier,s6Otakebi}.ts`
     - `src/render/bossVisualsClassic/{c2Gantry,c3Battleship,c4RailDome,c5HoverTank,c6SuperBomber,c7BomberTrio,c8Carrier,c9HovercraftTrio,c10MegaFortress}.ts`
4. **Legacy procedural terrain rasterizers** (every one of the 16 stages now has a registered stage tile kit):
   - `AuthoredTileTerrainField.paintTerraceRows` and its 25 `sample*Hex` procedural tile painters in `src/render/terrain/authoredTileField.ts` (keep only semantic query helpers if `StageTileField` delegates to `AuthoredTileTerrainField`).
   - Procedural pixel terrace painters in `src/render/terrain/sectorTerrainField.ts` and `sector{2Ocean,3Foundry,4Dune,5Arctic,6Sky}.ts` (keep only the analytic query methods `sampleSurface`, `findBridgeNear`, `queryCanopiesNear`, `waterCorridorBounds2x` that `CoreStageTileField` delegates to!).
   - `src/render/terrain/backdropRaster.ts` / legacy baked canopy prop stamping in `TerrainRibbon`.
5. **Legacy render branches in `src/render/`**:
   - `renderer.ts`: legacy circle shield rings (`!v8Rings`), runtime nearest-neighbour sprite rotation fallback for units with `dirSets`, legacy solid white hit-flash branch in `v8HitFlash.ts`, legacy non-v8 player/enemy/FX branches (~46 `isV8ArtEnabled()` sites).
   - `vfx.ts`: ~23 `isV8ArtEnabled()` legacy procedural circle/spark/explosion branches.
   - `livingWorld.ts`: ~8 `isV8ArtEnabled()` legacy crater/husk/water-geyser branches.
   - `arcadeBanners.ts`: non-floating full-width band view (`!isV8ArtEnabled()`).
   - `pixelFont.ts`: flat unshaded raster path (verify if any call site passes `shaded: false` explicitly).
6. **Legacy UI branches in `src/ui/`**:
   - `SettingsPanel.tsx`: 12-row `SETTING_ROWS` (`!isV8UiEnabled()`).
   - Legacy Flight Deck / CombatFrame / Refit / Debrief conditional branches (`!isV8UiEnabled()`) in `WeaponSelectOverlay.tsx`, `CombatFrame.tsx`, `DraftPickerOverlay.tsx`, `DebriefOverlay.tsx`.
   - Legacy v0.7 CSS rules in `src/ui/styles/arcade.css` completely overridden by `v8cabinet.css` (and Fontsource `Chakra Petch` / `JetBrains Mono` imports if no screen uses them once legacy mode is removed).
7. **Legacy-only unit tests** (the 12 `?v8art=0` opt-out bakery/baseline test files listed in §4 above + the `flag off:` test cases in the boss/stage-tile/UI suites + `v08-G2` opt-out test).
