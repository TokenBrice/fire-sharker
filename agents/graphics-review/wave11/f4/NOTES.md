# Wave 11 Task F4 — Phase 6 Legacy Removal Audit Fixes

Branch: `v08/w11-f4-failure-paths`

## Audit Item Status & Commits

| Audit Item | Status | Commit(s) / Details |
|---|---|---|
| **P1-A / P1-1** Pack-load failure crashes render loop | Fixed + unit & E2E tests | `84656c9`, `8df40de` — Added bounded exponential-backoff retry (`V8_PACK_MAX_RETRIES = 2`) and failure tracking in `v8Packs.ts` + `renderer.ts`; removed dead legacy-id fallbacks in `resolveAvailableEnemySprite`; made sprite resolution total with code-painted Core hazard-striped placeholder (`sprite_missing_placeholder`, sized to unit bounds, logged once per id); surfaced `SectorLoadErrorOverlay` (`role="alertdialog"`, matching `PauseOverlay` modal pattern) with Retry, Continue With Fallback, and Return to Title actions; Core atlas rebuilds cleanly on retry recovery. |
| **P1-B / P1-2** Tile-kit failure gives black playfield & caches failure | Fixed + unit & E2E tests | `e88a559`, `8df40de`, `2e64952` — Added bounded retry (`STAGE_TILE_MAX_RETRIES = 2`) in `stageTiles/registry.ts`; deleted session-permanent `failed` set; reworded warning; replaced the 7 no-op `paintTerraceRows` methods and dead `paintTerraceStripRgba` with `paintNeutralGroundRows` in `TerrainRibbon` filling stage `palette.baseMid` (never black); wired to `SectorLoadErrorOverlay`; updated `terrainField.test.ts` S6 Seg 6 fallback assertion. |
| **P1-C / P1-3** Four lost test guards | Restored & mutation-tested | `791c9ce` — Ported and mutation-tested all four guards (each confirmed to fail when its invariant is broken, then restored): (1) linked turret drawn after parent hull in `tests/render/rendererFoundations.test.ts`; (2) consolidated unconditional per-stage enemy + ground-wreck + `stagePackDirsForSector` + recursive `enemy_*` check into the single authoritative guard in `tests/render/v8PackMapping.test.ts`; (3) Core atlas gutter extrusion & padded non-overlap in `tests/render/paletteBakery.test.ts`; (4) Toaplan Palette Law token pins in `tests/render/paletteBakery.test.ts` (seeker volt-lime band updated to H 69–88° for Wave 11 F2's `0x223604`/`0x529206`/`0xeeff96` contrast ramp). |
| **P2-1** Weakened ports | Fixed | `eba665f` — Restored `>= 2` bright cool ice-white warhead px HSV rule on `v8_fx_ordnance_*` and extended `>= 17.0°` hue-margin audit to L5 `v8_fx_{spread,seeker,beam,flamer,torch}_*` in `tests/render/paletteBakery.test.ts`; darkened heavy rocket olive casing (`0x5e763c`/`0x445a30`) in `src/render/sprites/bakery/v8Fx.ts` and removed the tritanopia exemption in `tests/render/readability.test.ts`. |
| **P2-2** Teardown tests on test-only `SECTOR_PACK_BAKERS` plumbing | Fixed | `8403998` — Switched `tests/render/rendererFoundations.test.ts` teardown & 6-sector swap-chain tests to real `V8LoadedPackBundle` stubs via `setV8PackLoaderForTest` and deleted `SECTOR_PACK_BAKERS`, `registerSectorPackBaker`, `unregisterSectorPackBaker`, and `bakeSectorPack` from `proceduralBakery.ts` and `renderer.ts`. |
| **P2-3** Looser VRAM sentinel in `classicRomController.test.ts` | Fixed | `12f671e` — Added `<= 40 MB` atlas / `<= 56 MB` total VRAM sentinels to `tests/app/classicRomController.test.ts`. |
| **P2-4** Docs `?graphics=low` inaccuracy | Fixed | `7d4ebd4` — Updated `ARCHITECTURE.md` from `?graphics=low|balanced|high` to `?graphics=retro|balanced|high`. |
| **P2-5** Dead constant flags, dead exports, no-op painters, stale comments | Fixed | `e88a559` (7 no-op `paintTerraceRows` + `paintTerraceStripRgba`), `c74a7af` (deleted `src/render/v8art.ts` and `isV8UiEnabled` + tests), `0607d3f` (deleted `BOSS_S1`, `shadeNormal`, un-exported `pickRampHex`, deleted `isFlameTipFrame`, `FLAME_PLUME_GROWTH_X/Y`, `BEAM_WING_MAX_RADIUS_FX_LV4`, `LV4_KILL_SPARK_SCALE`, `loadV8SpritePacks`, `loadAsepriteSheet`, `createTextureFromBaked`, unused `override(..., ownsSource)` API, `V8_TORCH_GOUT_SIZES`, `spriteLayer`, `CORE_SPRITE_ID_SET`), `229b5a7` (cleaned all remaining `?v8art=1`/`isV8ArtEnabled`/`isV8UiEnabled` comments in `src/` and fixed `143` -> `667` v0.8 FX counts). |
| **P2-6 & Non-identical captures (§3)** | No code change (benign) | Audit confirmed 63/63 hold-fire frames are byte-identical, 1-px extruded gutter and `scaleMode: 'nearest'` are intact (now guarded by the restored gutter test), and firing diffs are benign half-texel interior nearest-neighbour flips inside rotated flamethrower quads after Core atlas repacking with zero bleed or visibility at 1×–3×. No fix needed. |

## Verification Gates

- Scope check (`git diff main --stat -- src/sim src/content`): empty (golden hashes untouched).
- `pnpm check:boundaries`: passed (0 violations).
- `pnpm typecheck`: passed.
- `pnpm exec vitest run --maxWorkers=6`: **121/121 files, 2,973/2,973 tests passed** (including new `tests/render/assetFailurePaths.test.ts`).
- `pnpm build`: passed (58 `dist/` text files, 0 Tauri SDK references).
- `pnpm exec playwright test --project=chromium`: **43/44 passed** (including both tests in new `tests/e2e/v08AssetLoadFailure.spec.ts`; sole failure: known parallel-load latency flake `tests/e2e/v01a.spec.ts:107`, `p95Frames = 2.73`).
- `pnpm exec playwright test tests/e2e/v01a.spec.ts --project=chromium`: **2/2 passed** (12.5 s).
