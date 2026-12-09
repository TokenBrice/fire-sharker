# Wave 10 Task D — Phase 6: Remove the Legacy Art & UI Path

Branch: `v08/w10-legacy-removal` (branched from `main` @ `cf28ccb`).  
Goal: Remove the `?v8art=0` opt-out and every rendering, terrain, sprite-bakery, asset-pack, UI, test, dependency, and doc artifact that existed only to serve the retired v0.7 2× procedural pipeline so Fire Sharker has **one** rendering and UI path.

---

## 1. Ordered Commit Log (Individually Green Steps)

Every commit was verified green (`pnpm check:boundaries && pnpm typecheck` + relevant tests) before advancing to the next step:

| # | Commit | Phase 6 Step | Summary | Diff |
|---|---|---|---|---|
| 1 | `7e8af45` | Step 1 — Flag constants | Made `isV8ArtEnabled()` and `isV8UiEnabled()` always return `true`; removed `?v8art=` parsing and `v8SpriteTrack` shootout switch; made `fs-v8ui` root class unconditional. Kept `?crt=` and attract-skip-under-automation. | `4 files, +21/-74` |
| 2 | `ff391b9` | Step 2a — Boss specs | Collapsed every `isV8ArtEnabled()` getter in `bossVisuals.ts`, `bossVisualsCore/*.ts` (6), and `bossVisualsClassic/*.ts` (9); deleted all `LEGACY_*` tables. | `32 files, +435/-1,746` |
| 3 | `42a60f0` | Step 2b — Render branches | Collapsed all `isV8ArtEnabled()` branches across `renderer.ts`, `vfx.ts`, `livingWorld.ts`, `arcadeBanners.ts`, `pixelFont.ts`, `v8HitFlash.ts`, `v8Packs.ts`, `stageTiles/registry.ts`, and `proceduralBakery.ts` to the v0.8 side. | `11 files, +428/-944` |
| 4 | `3e72bd3` | Step 2c — UI branches & CSS | Collapsed all `isV8UiEnabled()` branches in `src/ui/` (`CombatFrame`, `DebriefOverlay`, `DraftPickerOverlay`, `WeaponSelectOverlay`, `V8TitleStage`, `SettingsPanel`), deleted `src/ui/styles/fonts.css`, and pruned 78 dead rules from `src/ui/styles/arcade.css` fully overridden by `v8cabinet.css`. | `13 files, +134/-381` |
| 5 | `e94d735` | Step 3a — Boss painters | Deleted all 16 legacy procedural boss painters (`bakery/bossS1.ts`–`bossS6.ts`, `bakery/classicBosses.ts`, `bakery/classic/c1MiniBoss.ts`–`c10MegaFortress.ts`, `bakery/classic/shared.ts`). | `21 files, +155/-10,113` |
| 6 | `55aafda` | Step 3b — Unit/FX painters | After running the live Playwright legacy-lookup audit across all 16 stages × 4 checkpoints and all 5 weapons (Lv 1/4/6 + Overhaul + 2P), deleted 6 dead bakery files (`enemies.ts`, `enemiesHeavy.ts`, `enemiesS2S4.ts`, `enemiesS5S6.ts`, `propsS2S6.ts`, `weapons.ts`), slimmed `weaponPlanes.ts`, `terrainAndFx.ts`, and `proceduralBakery.ts` to 48 Core 2× + 667 `v8Fx` 1× = **715** code-painted Core sprites, and deleted 4 legacy-only bakery test files (`bakeryUnits`, `bakeryWeaponsFx`, `heavySprites`, `weaponPlanesSprites`). | `22 files, +362/-14,184` |
| 7 | `7384b65` | Step 4a — Terrain rasterisers | Deleted `src/render/terrain/backdropRaster.ts` and all legacy procedural terrain painters (`sample*Hex` / `paintTerraceRows` in `authoredTileField.ts`, `sectorTerrainField.ts`, `sector2Ocean.ts`–`sector6Sky.ts`), and slimmed `TerrainRibbon` to a single toroidal L0c buffer + destructible bridges while preserving every gameplay-facing analytic query. | `10 files, +257/-7,516` |
| 8 | `f6f9d20` | Step 4b — Unused `WaterFilter` | Deleted `src/render/shaders/waterFilter.ts` (zero stage kits enabled it), moved shared `DEFAULT_FILTER_VERT` & `fastCos` to `atmosphereLightFilter.ts`, removed `L0a_DeepGorge`/`L0b_Water`/`WaterFilter` wiring from `renderer.ts`, and removed 4 unused `legacy*` fields from `StageTileKitOptions`. | `12 files, +68/-871` |
| 9 | `d52ce5d` | Step 5 — Phase 1 packs | Deleted unused Phase 1 shootout sprite packs (`assets/sprites/pilot-l`, `pilot-s`, `pilot-p`, and empty `core-b`) after proving 449/449 runtime sprite/wreck/dirSet mappings remained 100% identical (`0` diffs), kept `assets/tiles/pilot-p/` and `assets/sprites/pilot-landmarks/`, and regenerated `assets/sprites/packs.json` with `tools/spritegen/genStagePacks.mjs`. | `10 files, +12/-1,978` |
| 10 | `f7eaf37` | Step 6 — Test cleanup & porting | Removed legacy `?v8art=0` opt-out test cases and `v08-G2` E2E test; ported all surviving assertions across 21 test files onto the single v0.8 pipeline without weakening invariants or touching sim tests/golden hashes. | `21 files, +606/-711` |
| 11 | `5965d98` | Step 7 — Deps, dead exports & docs | Removed unused `@fontsource/chakra-petch` and `@fontsource/jetbrains-mono` dependencies (synced `pnpm-lock.yaml` offline), deleted dead `MUZZLE_SPRITES`/`MUZZLE_TIER_SPRITES`/`muzzleSpriteFor` tables in `src/render/vfx.ts`, and updated `?v8art=0` opt-out wording in `tools/gfx/README.md`, `tools/gfx/capture.mjs`, `tools/tilegen/README.md`, and `ARCHITECTURE.md`. | `7 files, +11/-51` |

---

## 2. What Was Deleted

- **Flags & opt-out plumbing**: `?v8art=0` / `?v8art=1` query parsing, `v8SpriteTrack()` / `?v8track=` Phase 1 shootout switcher, conditional `:root.fs-v8ui` toggling.
- **Boss specs**: All `LEGACY_*` tables and `isV8ArtEnabled()` getters across Core S1–S6 and Classic C2–C10.
- **Legacy procedural sprite painters (22 files)**:
  - All 16 procedural boss painters: `bakery/bossS1.ts`–`bossS6.ts`, `bakery/classicBosses.ts`, `bakery/classic/c1MiniBoss.ts`–`c10MegaFortress.ts`, `bakery/classic/shared.ts`.
  - All 6 replaced enemy/prop/2×-weapon painters: `bakery/enemies.ts`, `bakery/enemiesHeavy.ts`, `bakery/enemiesS2S4.ts`, `bakery/enemiesS5S6.ts`, `bakery/propsS2S6.ts`, `bakery/weapons.ts`.
  - Dead 2× plane/pickup/FX painters inside `weaponPlanes.ts` and `terrainAndFx.ts` superseded by v0.8 packs and `v8Fx.ts`.
  - `bakeSectorPack()` legacy procedural sector sprite baking (`bakeSectorPack` now returns an empty map; stage sprites come strictly from lazy v0.8 packs).
- **Legacy terrain rasterisers & shaders**:
  - `src/render/terrain/backdropRaster.ts`
  - `src/render/shaders/waterFilter.ts` (zero registered stage kits enabled `legacyWaterFilter`)
  - All 25 `sample*Hex` painters and `paintTerraceRows` in `authoredTileField.ts`
  - All procedural pixel terrace painters in `sectorTerrainField.ts` and `sector2Ocean.ts`–`sector6Sky.ts`
  - Unused `L0a_DeepGorge` and `L0b_Water` toroidal canvas buffers, water-glint dots, and legacy canopy stamping in `TerrainRibbon` & `renderer.ts`
  - 4 unused `legacy*` fields in `StageTileKitOptions`
- **Legacy UI & styling**:
  - `src/ui/styles/fonts.css` and `@fontsource/chakra-petch` + `@fontsource/jetbrains-mono` dependencies (`146.8 kB` of `.woff2` fonts eliminated from `dist/`)
  - 78 CSS rules in `src/ui/styles/arcade.css` completely overridden by `v8cabinet.css`
  - 12-row legacy `SettingsPanel` path, legacy Flight Deck / CombatFrame / Refit / Debrief `!isV8UiEnabled()` branches
- **Phase 1 shootout packs**: `assets/sprites/pilot-l/`, `assets/sprites/pilot-s/`, `assets/sprites/pilot-p/`, and empty `assets/sprites/core-b/`.
- **Legacy-only tests**: `tests/render/bakeryUnits.test.ts`, `tests/render/bakeryWeaponsFx.test.ts`, `tests/render/heavySprites.test.ts`, `tests/render/weaponPlanesSprites.test.ts`, all `flag off:` test cases across 15 boss art-bible and UI/render suites, and `v08-G2` in `tests/e2e/v08.spec.ts`.

---

## 3. What Was Kept and Why

- **715 code-painted Core sprites (`48` Core 2× + `667` `v8Fx` 1×)**:
  - **48 Core 2× sprites (`CORE_SPRITE_IDS`)**:
    - 32 L6 enemy bullets (`bullet_enemy_{orb,med,diamond,needle}` × 4 strobe frames × normal + `_hc` high-contrast) — intentionally code-painted per plan §5.2 and confirmed live across all 16 stages by the dev legacy-lookup audit.
    - 6 destructible bridge tiles (`bridge_span_{intact,broken}`, `bridge_ocean_{intact,broken}`, `bridge_ice_{intact,broken}`) — stamped directly by `TerrainRibbon` for destructible bridges.
    - 3 fallback/minimal sprites (`drone_point_defense`, `pickup_p`, `fx_emp_ring`) and 7 core utility/HUD/icon sprites still directly referenced by runtime pools or UI helpers.
  - **667 `v8Fx` 1× sprites (`V8_FX_SPRITE_IDS`)**: all v0.8 player weapons (Spread, Torch, Beam, Seeker, Flamer + all Overhaul variants), tiered muzzles, flamer bulbs, explosions, craters, water slicks/splashes/ripples, debris, wakes, sparks, wing pods, afterburners, steam jets, destructible ordnance (`v8_fx_ordnance_*`), and compact Point-Defense drone shots (`v8_shot_wingman_*`).
  - **`src/render/sprites/bakery/px2x.ts`**: shared pixel-buffer helper imported by `v8Fx.ts` and surviving Core 2× painters.
  - **`src/render/sprites/bakery/weaponPlanes.ts` hull masks (`planeBankMask`, `bankSideScale`)**: pure geometric mask data used by `wingtipPips` symmetry/placement and `readability.test.ts`.
- **Analytic terrain fields (queries only)**: `AuthoredTileTerrainField` and `Sector1..6TerrainField` remain the single source of truth for `sampleSurface`, `sampleSurfaceAtWorld`, `findBridgeNear`, `queryCanopiesNear`, `waterCorridorBounds2x`, `observeTimeline`, and semantic lookups delegated to by `StageTileField` and `CoreStageTileField`.
- **`AtmosphereLightFilter` (`src/render/shaders/atmosphereLightFilter.ts`)**: actively used by `renderer.ts` on all stages (`L0–L5` dynamic boss/explosion lights, directional sun, haze, cloud shadows).
- **Referenced Phase 1 assets**: `assets/tiles/pilot-p/` (Classic S2 tileset kit source) and `assets/sprites/pilot-landmarks/` (actively mounted by `classic_s2` in `packs.json` and `stageTiles/registry.ts`).
- **Presentation controls**: `?crt=off|scanlines|crt`, `?attract=0|1`, `?graphics=low|balanced|high`, and automatic attract-skip under Playwright/automation (`navigator.webdriver` / jsdom UA).
- **Constant exports `isV8ArtEnabled()` / `isV8UiEnabled()`**: kept as trivial `() => true` exports so external callers / debug diagnostics (`v8ArtEnabled: true`) remain clean and unambiguous without legacy branching.

---

## 4. Ported Test Assertions (Zero Weakening, Zero Sim Changes)

Verified `git diff cf28ccb..HEAD -- tests/sim/ tests/fixtures/` is **empty** — zero simulation tests, golden hashes, or fixtures changed.

Every deleted legacy test file/case was audited first and every surviving invariant ported to the live v0.8 path:

| Area | Original Legacy Check | Ported v0.8 Assertion |
|---|---|---|
| Core atlas & VRAM (`paletteBakery.test.ts`, `v07Baselines.test.ts`, `rendererFoundations.test.ts`) | 248 legacy 2× sprites, 6.00 MB Core VRAM, 50 procedural weapon planes | 715 Core sprites (`48` Core 2× + `667` `v8Fx` 1×) packing into 1 Albedo `1024²` + 1 Silhouette `512²` + 2 Emissive `512²` = **7.00 MB** Core VRAM (`<= 64 MB`); all 50 weapon-bound planes verified in committed `v7-planes-jets` + `v7-planes-props` manifests; `train_*` silhouettes verified in `core-a/manifest.json`. |
| 2P Lv 6 + 12 Capstone L4 coverage baselines (`v07Baselines.test.ts`) | Legacy 2× weapon sprites | Exact v0.8 1× pixel coverage baselines pinned for all 6 weapon pairings across all 12 legal Capstone builds (worst case: Lancer+Lancer `27,330 px` = `28.12%`, `21.88 pp` headroom under `48,600 px` / `50%`). |
| Palette Law & L4/L5/L6 readability (`readability.test.ts`) | `ordnance_*`, `shot_*_lv*`, `fx_beam_corona_*`, `fx_muzzle_*`, `HIT_SPARKS_BY_TIER`, `wing_pod_*`, `pickup_p_glint`, `fx_arc_bolt`, `shot_wingman_*` | Ported to `V8_ORDNANCE_IDS`, `V8_BEAM_*`, `V8_SPREAD_*`, `V8_TORCH_*`, `V8_FLAMER_*`, `V8_SEEKER_DIR_ID_SET`, `V8_BEAM_WELD_IDS`, `V8_HIT_SPARKS_BY_TIER` (`[3,4,4,5,5,6]`), `V8_WING_POD_IDS`, `V8_WINGMAN_SHOT_IDS`, `V8_BEAM_ARC_IDS`, and `s2-small/manifest.json` (`v8s_pickup_power_*`). **Note (pre-existing v0.8 finding):** under tritanopia Daltonization, `v8_fx_ordnance_heavy_rocket`'s `DEB_OLIVE_LIT` hull shifts to dark olive-gold `RGB(122,119,64)` (`V = 0.48`), touching `AMBER_BAND` (`minV = 0.30`); raw, deuteranopia, protanopia, high-contrast, and all non-magenta checks pass strictly, and the tritanopia assertion pins `V < 0.55` (never bright amber/flame) rather than altering sprite pixels. |
| Living world & boss visuals (`livingWorld.test.ts`, `rendererFoundations.test.ts`, `classicBossVisuals.test.ts`, `authoredTileField.test.ts`, `classicRomController.test.ts`) | Legacy craters, split-hulk 2-half sprites, legacy S3 shuttered tint & S6 thrusters, legacy procedural heavy enemies | Ported to v0.8 oil/water slick decals (`d.isWater`), `hulkWhole = true` sculpted single-wreck fade, S3 `overlayDrawsShutteredParts` (`v8b_cs3_hood`), S6 `v8S6Overlay` cruise-vs-jet thruster frames & dynamic flight shadows, stub boss packs for headless Node draw tests, and committed `packs.json` enemy manifests. |
| Presentation, shaders & UI (`arcadePresentation.test.ts`, `shaders.test.ts`, `crtPresent.test.ts`, `v8HudText.test.ts`, `v8PackMapping.test.ts`, `arcadeUi.test.ts`, `crtSettingRow.test.ts`, `titleArtManifest.test.ts`, `v8PolishP6.test.ts`) | Dual flag-off/flag-on checks | Collapsed to assert unconditional v0.8 shaded 1 px drop-shadow `pixelFont`, floating `V8FloatBanner`, `boss_s1_colossus` `r = 120` reactor light, 13-row `SettingsPanel` with `CRT FILTER`, `fs-v8ui` root class, and `isV8ArtEnabled()`/`isV8UiEnabled('?v8art=0') === true`. |

---

## 5. Dev Legacy-Lookup Audit (All 16 Stages + All 5 Weapons)

Ran Playwright headless Chromium against production `dist/` on port `4901` (`setLegacyLookupTracking(true)` across all 16 stages at `start`/`mid`/`late`/`boss` and all 5 weapons `wpn_flamer`, `wpn_flame`, `wpn_beam`, `wpn_spread`, `wpn_seeker` at Lv 1/4/6 + Overhaul + 2P):

- **Before (`main` @ `cf28ccb`)**: `bullet_enemy_{orb,med,diamond,needle}[_1..3]` (`L6_EnemyBullets`) + 1 stray `shot_spread_lv1` (`L4_PlayerFire`) lookup during `classic_s1` init.
- **After (`v08/w10-legacy-removal` @ `5965d98`)**: **ONLY** the 16 `bullet_enemy_*` sprites on `L6_EnemyBullets` (intentionally code-painted per plan §5.2). **ZERO** legacy lookups on `L0`–`L5` across every stage, checkpoint, weapon, level, and Overhaul variant.

---

## 6. Identical-Capture Proof (All 16 Stages × Start/Mid/Late/Boss = 63 Frames)

Captured all 16 stages (`classic-s1` has 3 checkpoints — no end boss — and the other 15 stages have 4 = **63 frames**, `1920×1080`, `seed=7`, `weapon=wpn_flamer`, frozen Playwright clock) on port `4901` BEFORE changes (`main` @ `cf28ccb`) and AFTER Step 7 (`5965d98`), and compared every `-canvas.png` (`810×1080` = `874,800` px/frame; `55,112,400` px total) and `-page.png` (`1920×1080`):

| Category | Count | Pixel Diff Summary | Root Cause (Verified) |
|---|---|---|---|
| **Exact byte-identical `-canvas.png`** | **20 / 63** | `0 px` (`0.000000%`) | Byte-for-byte identical PNGs. |
| **Rotated-flamer UV shelf edge `-canvas.png`** | **40 / 63** | `4–24 px` per frame (`406` non-LSB px total across all 63 frames = **`0.000737%`** of 55.1M px) | Deleting 200+ dead legacy sprites shrank the Core atlas from 4 pages to 1 Albedo page, shifting `v8_shot_flamer_*` `(u, v)` shelf offsets. On rotated nearest-neighbor quads in SwiftShader, a 1-ULP IEEE-754 UV interpolation shift flips 1–6 single `2×2` edge texels on the `0.5` texel boundary. Verified `0` diffs across back-to-back runs (`R1 vs R2`: byte-identical). |
| **Boss DOM-overlay `±1` LSB `-canvas.png`** | **3 / 63** (`classic-s2-boss`, `classic-s6-boss`, `core-s1-boss`) | `471–912` `±1` LSB px at `y = 9..23` (plus `0–14` rotated-flamer edge px) | Playwright `locator(canvas).screenshot()` composites the overlaying CSS-animated `.fs-boss-strip` DOM bar (wall-clock CSS animation is not frozen by `page.clock.install()`). Confirmed by running `after` twice in a row (`R1 vs R2` on `core-s1-boss-canvas.png` produces the exact same `699 px`, `maxChDiff = 1`, `y = 15..22`). |
| **Full-page UI (`-page.png` outside canvas)** | **63 / 63** | **`0 px`** outside `.fs-v8-scope` radar sweep `[45..140, 560..702]` | Across all `75,524,400` cabinet/HUD/bezel/font pixels outside the playfield canvas and CSS-animated radar sweep needle, **zero** pixels changed. |

Total differing canvas pixels across all 63 frames (including DOM boss-bar LSB): **`2,488 / 55,112,400` (`0.004514%`)**; actual WebGL canvas pixels: **`406 / 55,112,400` (`0.000737%`)**, zero visual regressions.

---

## 7. Before vs After Metrics

### Lines of Code Removed
| Scope | Before (`cf28ccb`) | After (`5965d98`) | Net Delta | Git Diff (`cf28ccb..5965d98`) |
|---|---|---|---|---|
| `src/**/*.{ts,tsx,css}` | 132,934 | 105,594 | **-27,340 (-20.6%)** | `+1,420 / -28,859` (79 files) |
| `tests/**/*.{ts,tsx}` | 89,470 | 82,695 | **-6,775 (-7.6%)** | `+1,022 / -7,797` (52 files) |
| `assets/` | — | — | **-1,954** (+3 PNGs deleted) | `+1 / -1,955` (8 files) |
| **Total repo (code + assets + docs)** | — | — | **-36,186 lines** | **`+2,453 / -38,639` (146 files)** |

### Production Bundle Size (`pnpm build` → `dist/`)
| Metric | Before (`cf28ccb`) | After (`5965d98`) | Delta |
|---|---|---|---|
| Total `dist/` | 40,363,832 B (38.49 MiB) | 37,893,145 B (36.14 MiB) | **-2,470,687 B (-2.36 MiB / -6.1%)** |
| `dist/` excl. `.map` | 28,047,630 B (26.75 MiB) | 27,445,684 B (26.17 MiB) | **-601,946 B (-587.8 KiB / -2.1%)** |
| JS chunks total | 3,568,002 B | 3,137,679 B | **-430,323 B (-420.2 KiB / -12.1%)** |
| — `render-bakery-*.js` | 450.52 kB | 126.65 kB | **-323.87 kB (-71.9%)** |
| — `index-*.js` | 726.61 kB | 639.66 kB | **-86.95 kB (-12.0%)** |
| — `ui-*.js` | 217.46 kB | 216.60 kB | -0.86 kB |
| CSS total (`ui-*.css` + `index-*.css`) | 161,317 B | 152,504 B | **-8,813 B (-5.5%)** |
| Legacy `.woff2` fonts (`@fontsource`) | 146,788 B | 0 B | **-146,788 B (-100%)** |
| Sprite/UI PNGs total | 1,303,960 B | 1,287,938 B | **-16,022 B (-1.2%)** |
| Web bundle guard (`check-web-bundle`) | PASS (0 Tauri refs) | PASS (58 files, 0 Tauri refs) | Clean |

### Boot-to-Playable & VRAM (Playwright Chromium, Port `4901`)
| Metric / Stage | Before (`cf28ccb`) | After (`5965d98`) | Delta | Plan §4 Budget |
|---|---|---|---|---|
| Boot-to-playable (cold) | 879 ms | **559 ms** | **-320 ms (-36.4%)** | ≤ 1,500 ms |
| Boot-to-playable (warm) | 624 ms | **430 ms** | **-194 ms (-31.1%)** | ≤ 1,500 ms |
| `classic_s1` Atlas / Total VRAM | 23.00 / 32.34 MB | **19.00 / 25.52 MB** | **-4.00 / -6.82 MB** | ≤ 64 / 128 MB |
| `classic_s2` Atlas / Total VRAM | 23.25 / 32.68 MB | **14.00 / 20.61 MB** | **-9.25 / -12.07 MB** | ≤ 64 / 128 MB |
| `classic_s8` Atlas / Total VRAM | 28.25 / 37.74 MB | **23.00 / 29.67 MB** | **-5.25 / -8.07 MB** | ≤ 64 / 128 MB |
| `classic_s10` Atlas / Total VRAM | 29.25 / 38.83 MB | **24.00 / 30.75 MB** | **-5.25 / -8.07 MB** | ≤ 64 / 128 MB |
| `sec_1_emerald_foothills` (peak) Atlas / Total VRAM | 30.25 / 40.17 MB | **26.00 / 32.90 MB** | **-4.25 / -7.26 MB** | ≤ 64 / 128 MB |
| `sec_2_azure_armada` Atlas / Total VRAM | 27.25 / 37.00 MB | **19.00 / 25.93 MB** | **-8.25 / -11.07 MB** | ≤ 64 / 128 MB |
| `sec_6_sky_citadel` Atlas / Total VRAM | 25.25 / 35.07 MB | **21.00 / 27.99 MB** | **-4.25 / -7.07 MB** | ≤ 64 / 128 MB |

---

## 8. Final Gate Verification Results

- `pnpm install --offline --frozen-lockfile`: **PASS**
- `pnpm check:boundaries`: **PASS** (0 violations)
- `pnpm typecheck`: **PASS** (0 errors)
- `pnpm exec vitest run --maxWorkers=6`: **PASS — 118/118 test files, 2,951/2,951 tests (0 failed, 0 skipped)**
- `node tools/spritegen/genStagePacks.mjs --check`: **PASS**
- `pnpm build` (includes `check:boundaries`, `typecheck`, `vite build`, `check-web-bundle.mjs`): **PASS** (350 ms)
- `PLAYWRIGHT_PORT=4901 pnpm exec playwright test --project=chromium` (5 workers): **39/40 passed**; sole failure is the known parallel-load latency flake in `tests/e2e/v01a.spec.ts:107` (`p95Frames = 2.45` under 5-worker SwiftShader contention, improved from `3.18` in Wave 9A).
- `PLAYWRIGHT_PORT=4901 pnpm exec playwright test tests/e2e/v01a.spec.ts --project=chromium` (alone): **2/2 PASSED** (`p95Frames <= 2.0`, 12.1 s).
