# Wave 11 Task F1 — Part A Review Fixes (Stage-Pack Race, Content Guard & P2s)

Branch: `v08/w11-f1-packs` (port `5001`).

## P1-1 Race Reproduction (Before vs After)

Reproduced via `agents/graphics-review/wave10/v6/evidence/race.pw.ts` logic on port `5001` (`classic_s10` warm -> `classic_s8` with 1 s PNG delay -> `sec_5_frostbound_perimeter` with 2.5 s map JSON delay):

- **Before (`repro-before-delayed.txt`):** `v8LoadedPacks = [s2-small, v7-planes-jets, v7-planes-props]` (core only, 7.00 MB atlas); crashed at tick 1 with `pageerror SpriteAtlas: unknown sprite id 'enemy_bunker_closed'` (hard crash post-legacy-removal).
- **After (`repro-after-delayed.txt`):** all 10 packs mounted (`s2-small, v7-planes-jets, v7-planes-props, s2-ground, s2-air, c-fort, c-seaair, c-small, core-s5-boss, core_s5-landmarks`), 19.00 MB atlas, `stageTileTerrainActive: true`, 0 errors, identical to `repro-after-control.txt`.

## Commits & Review Item Status

| Item | Status | Commit / Notes |
|---|---|---|
| **P1-1** Stage-pack & tile-kit slot race | Fixed + unit & E2E tests | `0bcb37e`, `be9b814` — per-request pack bundle & `StageTileData` carried through `prepareSector` -> `executeSectorSwap` / `buildTerrainField` with `prepareSectorSeq`; latest-request guards in `v8Packs.ts` & `stageTiles/registry.ts`; unit (`tests/render/stagePackRace.test.ts`, 6/6) & promise-gated E2E (`tests/e2e/v08StagePackRace.spec.ts`, 2/2). |
| **P1-2** `packs.json` content sync & husk/summon guard | Fixed + Vitest guards | `6b03733` — `tools/spritegen/genStagePacks.mjs` explicitly resolves `huskKindForEnemyId`, `wreckOf`, split/rig turrets, shutter poses, rig frames, boss `phases`/`enragePhases` `spawnEvents` + `summons`, and brace-balanced `BUILTIN_KITS` landmarks; Vitest guards in `tests/render/v8PackMapping.test.ts` (15/15) + CLI `--check`. |
| **P2-1** Default-path readability & teardown unit guards | Already resolved in `f7eaf37` + reinforced by P1-2 | All 119 Vitest files run unconditionally on v0.8 (no `?v8art=0` stubs); per-stage enemy resolution restored in `v8PackMapping.test.ts`. |
| **P2-2** Tighter default E2E VRAM sentinels | Fixed (VRAM); `v07` frame height deferred | `6f41954` — tightened `v04`, `v06`, `v08`, `v10` to `<= 40 MB` atlas / `<= 56 MB` total. `v07` `FLIGHT_DECK_MAX_FRAME_PX` left at `VIEWPORT.height` (intentional full-bleed v0.8 Flight Deck UI, outside F1 ownership). |
| **P2-3** `tests/e2e/v08.spec.ts` bounds | Fixed | `4a929ca` — exact `v8LoadedPacks` match vs `packs.json`, boot `<= 5 s`, Core S1 boss segment audit. |
| **P2-4** Do not memoize failed pack loads | Fixed + unit test | `46aad49` — evicts `null` from `sharedPackCache`, resets `coreBundlePromise` on null/partial failure, avoids pinning partial stage bundles. |
| **P2-5** +1.6 MB non-atlas high-water mark | Verified bounded | Pixi `TexturePool` FBO retention; Atlas VRAM returns identically to stage baseline across swaps. |
| **P2-6** Stale `?v8art=1` comments | Fixed in F1-owned files; others deferred | `72d689a` — cleaned 19 stale comments across F1-owned files; remaining 55 in `src/ui/**`, `bossVisuals*`, `v8Fx.ts`, etc. deferred to preserve disjoint task ownership. |

## Verification Gates

- `pnpm check:boundaries`: passed (0 violations)
- `pnpm typecheck`: passed
- `node tools/spritegen/genStagePacks.mjs --check`: `assets/sprites/packs.json is up to date.`
- `pnpm exec vitest run --maxWorkers=6`: **119/119 files, 2,961/2,961 tests passed**
- `pnpm build`: passed (58 `dist/` text files, 0 Tauri SDK references)
- `PLAYWRIGHT_PORT=5001 pnpm exec playwright test --project=chromium`: **41/42 passed** (only failure: known load flake `tests/e2e/v01a.spec.ts:107`, `p95Frames = 2.502`)
- `PLAYWRIGHT_PORT=5001 pnpm exec playwright test tests/e2e/v01a.spec.ts --project=chromium`: **2/2 passed**
