# Wave 3 m0: merge `main` (v0.7, 5f37e53) into `v08/merge-v07`

Integrator: m0 (port 4260). Done with `git merge main`: no rebase, and `main` was not touched.
The rule was: v0.7 wins on gameplay, content, storage, UI flows and tests; v0.8 wins on look.
No conflicted source file was resolved by taking one side whole.
`src/sim/**` and every hashed content file are byte-identical to `main`, so the golden sim hashes equal v0.7's.

## 1. Conflicted files (18) and how each was resolved

| File | Resolution |
|---|---|
| `src/platform/storage.ts` | Took main's re-export `export * from './storageV4'`. v0.7 deleted the v3 store. v0.8's settings work moved into `storageV4.ts`; see §2. |
| `src/render/livingWorld.ts` | Kept both import sets: v0.8's `isV8ArtEnabled` and v0.7's `bankSideScale` / `BankIdx` from `bakery/weaponPlanes`. v0.7's per-plane `halfSpanPx` contrail anchors are kept. |
| `src/render/palette.ts` | Kept v0.8's D10 colour-law comment, reworded for v0.7's `weaponPlanes.ts`. Kept v0.7's removal of `PICKUP.salvage` / `blueprint*`. Kept v0.8's `PLAYER_FIRE_GROUP_ALPHA` 1.0 / 0.85, `PLAYER_FIRE_MAX_COVERAGE` 0.5 and `PLAYER_FIRE_CORE_MIN_ALPHA`. |
| `src/render/sprites/atlas.ts` | Dropped the v0.6 livery API and LRU-8 livery cache (v0.7 removed them). Kept v0.8's `setAliases`, on both the interface and the implementation. |
| `src/render/sprites/proceduralBakery.ts` | Merged the imports: v0.7 `weaponPlanes` plus v0.8 `v8Fx`. The manifest keeps v0.8's 3-phase enemy-bullet strobe / HC frames and drops v0.7's retired `hitbox_p1/p2` / `graze_ring`. `SpriteId = ALL_SPRITE_IDS \| PlaneSpriteId \| V8FxSpriteId`. `bakeCoreAtlasSprites` gained v0.8's `includeV8Fx` pass-through. |
| `src/render/vfx.ts` | Flamer routing order: v0.7 dragon-focus (`OVERHAUL_BITS.flamerDragonCore`), then the v0.8 `?v8art=1` 8f ribbons / boil crowns, then the legacy path. Every v0.6 hammer/flag read moved to v0.7 helpers: `isSupernovaCrownShot`, `isCompactDroneShot`, `isOrbiter`, `isPlantedAnchor`, and `OVERHAUL_BITS.spreadOverpressure` for v8 spread overpressure. The v8 ribbon stitcher skips inactive and planted-anchor slots, so sample indices stay aligned, and excludes drones, orbiters, shrapnel, children and supernova. Muzzle lift is v0.7's `muzzleNoseDyPx(weaponId)`, except on the v8-hull plane (15 / 17 px). The v8 flamer forward push and nose clamp are gated on `v8PlayerPlaneArt`. `PLAYER_FIRE_CORE_MIN_ALPHA` opaque-core coverage is kept. |
| `src/render/renderer.ts` | v0.7 draws players from `planeSpriteId(weaponId, pilot, bank)` with per-plane prop and jet offsets. Under `?v8art=1`, P1 `wpn_flamer` draws `v8s_player_<bank>` with `V8_PLAYER.socketScale`. An `atlas.has` fallback goes to `plane_flamer_p1_b0`. There is no livery callback. The v8 pack is merged into Core via `setAliases`. L5 order: v0.7 `drawEnemyStatusAndLockFx`, then `drawOverhaulPrimitives`, then v0.8 shockwaves and sparks. `drawHitboxes` keeps v0.7's Graphics pass: dashed graze ring, brackets, shield pips and the `max(13, halfSpan+3)` rings. Under the flag, a new `v8PlayerRingGeometry` sizes the side arcs from the hull actually drawn. v8 pickups: `medal_cache` uses the medal frames; `bomb` / `retrofit_crate` use `v8s_pickup_bomb` / `v8s_pickup_blueprint`; the salvage and fragment branches are gone. |
| `src/ui/hud/CombatFrame.tsx` | Header merged: v0.8 zero vertical chrome plus the v0.7 pilot-panel description. The idle `BossStrip` returns `null` (v0.8). The boss bar shows only in-field during a boss. v0.7's pilot panel, P-segments, Overhaul pills and Module Bays are kept. |
| `src/ui/styles/arcade.css` | Header merged. v0.8's zero-chrome frame, in-field boss strip, `auto` scale well and `fs-playfield-frame` rules are kept over v0.7's Flight Deck / Refit Bay CSS (checked after the merge). |
| `tests/e2e/v03.spec.ts` | Scale cycling now expects `AUTO` and reads `__FIRE_SHARKER__.getHud().profileV4.settings`. v0.8's P0.5 test was ported to `__FIRE_SHARKER__` with no `airframeId`. |
| `tests/e2e/v06.spec.ts` | v0.7's Flight Deck contract, with the v0.8 VRAM title "64 MB / 128 MB … Abort to Flight Deck". |
| `tests/platform/storage.test.ts`, `storageV3.test.ts` | modify/delete: `git rm` (v0.7 deleted them, so they were not resurrected). v0.8's assertions are ported into `storageV4.test.ts`; see §2. |
| `tests/render/bakeryUnits.test.ts` | Kept v0.8's emissive expectations, with `plane_flame_p1_b0` in place of `airframe_*`. Took main's contracted-atlas test, rewritten to the v0.8 envelope (§3). |
| `tests/render/bakeryWeaponsFx.test.ts` | Kept the needle `_hc_1..3` sizes and dropped the hitbox sprite sizes. v0.8's 50% titles use v0.7's `upgradeMask` params. |
| `tests/render/readability.test.ts` | Applied v0.8's 48,600 / 50% gates to v0.7's weapons and Overhaul masks: `worstRatio(…, OH.flameBackdraft)` ≤ 0.5, 2P Lv6 cinderBurst / hydraSweep, and the Capstone test at 48,600. Titles that said "35%" while checking the constant were corrected. |
| `tests/render/rendererFoundations.test.ts` | Imports merged. Title: "Core Atlas & total VRAM <= 128 MB (v0.8 §4)". Core pin 5 → 6 MB (§3). v0.7's retired-livery assertions are kept. |
| `tests/ui/arcadeUi.test.ts` | Main's SettingsPanel import plus `stepFireOpacity`. The 12-row settings test uses `createHudFixture().settings`. The Classic test asserts: no idle `.fs-boss-strip`, stage name in `.fs-wing-left`, no `hud-act-mult` / `hud-mode-badge`. v0.8's D11 test was ported to v0.7's helpers (`mockActions`, `createHudFixture`, `mount`). |

Files that did not conflict but broke on the merge, and were fixed:
- `src/render/v8art.ts`: plane mapping (§4).
- `src/render/sprites/v8Packs.ts`: `BankIdx` now comes from `bakery/weaponPlanes`, because v0.7 deleted `bakery/airframes`.
- `src/platform/storageV4.ts`, plus the storage fixtures and tests (§2).
- `tests/ui/v07UiPolish.test.ts`: no idle boss strip; stage n/10 and name now asserted in the wing.
- `tests/render/v8Fx.test.ts`: `createV07WorldInit` replaces `loadouts`. Muzzle fixture players now carry `weaponId`, and `hammers` was dropped.
- `tests/render/v07Baselines.test.ts`, `weaponPlanesSprites.test.ts`, `tests/content/v07Catalog.test.ts`: re-pinned (§3).
- `tools/gfx/capture.mjs`, `tools/gfx/s2dEvidence.mjs`, `tools/p1e/capture-p1e.mjs`, `tools/gfx/README.md`: moved to the v0.7 bridge (§5).

## 2. Storage v4: the v0.8 save migration

`storageV4.ts` gains v0.8's two settings. `migrateSettingsV4` decodes every load, including V4 records.
- `playerFireOpacity`: default 1. Clamped to 0.5–1 and rounded to 0.01. If absent, the default is used. A non-number logs an issue.
- `displayScaleMode`: `'auto' | 'sharp_fit' | 'integer'`, default `'auto'`. `displayScaleModeRev` (`DISPLAY_SCALE_MODE_REV = 1`) migrates a pre-v0.8 `'sharp_fit'` to `'auto'` exactly once. The revision is always stamped, so a user who later picks `sharp_fit` keeps it.

Ported assertions:
- From `storage.test.ts` / `storageV3.test.ts` into `storageV4.test.ts`: "defaults to auto … migrates exactly once" and "player-fire opacity defaults to 100% and is clamped to 50–100%".
- Fixture `buildDecodedCustomSettings()` is the custom settings plus the two decoded v0.8 keys.
- Settings key count 14 → 16 (`storageV4.test.ts`, `v07LegacyFixtures.test.ts`).
- A clamped `displayScaleMode: null` now decodes to `'auto'`, not `'sharp_fit'`.

## 3. Pinned test values that changed, and why

All of these move to the v0.8 envelope (IMPLEMENTATION_PLAN_V0.8.md §4): pages up to 2048², sector pack ≤ 24 MB, atlas ≤ 64 MB, total ≤ 128 MB, opaque player-fire core ≤ 50%. The extra Core sprites are v0.8's 26 three-phase enemy-bullet strobe / high-contrast frames: `bullet_enemy_{orb,med,diamond,needle}{,_hc}_1..3`, `bullet_enemy_med`, `bullet_enemy_med_hc`. The extra MB is v0.8's decoupled runtime Emissive Core page (512²).

| Test | v0.7 pin | New pin | Why |
|---|---|---|---|
| `v07Baselines` / `weaponPlanesSprites`: static Core manifest | 222 | 248 | +26 v0.8 strobe frames |
| `v07Baselines` / `bakeryUnits`: runtime Core sprites | 272 | 298 | 248 + 50 planes |
| Core Albedo shelf cursor | 576 / 1024 | 592 / 1024 | +26 strobe frames |
| Core Silhouette cursor / unique shapes / mappings | 298 / 53 / 80 | unchanged | |
| Core VRAM (`v07Baselines`, `weaponPlanesSprites`, `bakeryUnits`, `rendererFoundations`) | exact 5.00 MB, no emissive page | exact 6.00 MB, 1 Emissive 512² | v0.8 runtime emissive / additive pass |
| `bakeryUnits` Core + S1 atlas | 8,650,752 B (≤ 10 MB) | 9,699,328 B, sector ≤ 24 MB, atlas ≤ 64 MB | v0.8 §4 envelope |
| `PLAYER_FIRE_MAX_COVERAGE_PX` (`v07Baselines`) | 34,020 (35%) | 48,600 (50%) | v0.8 opaque-core ceiling |
| `v07Baselines` 2P Lv6 per-row ratio gate | < 0.35 | < 0.5 | same |
| 2P Lv6 Shrike mirror, base / worst Capstone | 20,239 / 23,996 | 20,380 / 24,133 | re-measured on v0.8 shot art; sim unchanged |
| Bulwark mirror | 27,025 / 27,363 | 32,081 / 32,467 | same |
| Lancer mirror | 21,153 / 26,714 | 23,225 / 28,603 | same |
| Wasp mirror | 20,719 / 20,784 | unchanged | |
| Fire Shark mirror | 19,928 / 21,207 | 27,302 / 27,924 | same |
| Bulwark + Fire Shark | 23,599 / 24,195 | 29,952 / 30,179 | same |
| Headline worst case (Bulwark mirror) | 27,363 px (28.15%) | 32,467 px (33.40%), 16.6 pp headroom | same |
| Plane caps `PLANE_MAX_SIZE_2X` / `PLANE_MAX_HALF_SPAN_PX` | 56 / 14 | 72 / 18 | planes get redrawn at 32–36 px. Caps relaxed and every check kept (`v07Catalog`, `weaponPlanesSprites`, `bakeryUnits`, `biomes`). The constants live in `src/content/planeHulls.ts`, which is unhashed, render/UI-only and never imported by sim. No hull size or `halfSpanPx` changed. |
| `heavySprites`, `classicRomController`, e2e `v04` / `v10`: atlas / total VRAM ceilings | ≤ 10 MB / ≤ 22 MB | ≤ 64 MB / ≤ 128 MB (`ATLAS_VRAM_BUDGET_BYTES` / `TOTAL_VRAM_BUDGET_BYTES`; e2e uses literals) | v0.8 §4 envelope. `rendererFoundations` was already on these constants in v0.8. |
| e2e `v01b` G2 / `v02` COMBAT: in-browser 2P Lv6 coverage | ≤ 34,020 px / 35% | ≤ 48,600 px / 50% | v0.8 §4 opaque-core ceiling |
| `storageV4` settings key count | 14 | 16 | §2 |

Every measured 2P coverage value is still under v0.7's 35%; the worst is 33.4%. The rise comes from v0.8's wider rimmed shot sprites.
The e2e coverage and VRAM checks passed at v0.7's tighter 35% and 10 / 22 MB ceilings before they were moved to the envelope (full chromium run, 38 / 39 + 1 rerun). So with the flag off, the build still fits v0.7's old budgets; the envelope gives room for `?v8art=1` and the 32–36 px planes.
`heavySprites` keeps its measured 3.25 MB per-sector check, which still holds.

## 4. v8art player sprite mapping and the v0.7 plane sprite ids

> **Update (wave 4 p2 / wave 6 h1, MERGE_REVIEW P2-7):** the interim P1-only `V8_PLAYER_PLANE` / `v8PlayerPlaneArt` mapping described below is **retired**. All five planes (P1 and P2) now resolve their v0.8 art through pack `replaces` aliases (`assets/sprites/v7-planes-jets`, `assets/sprites/v7-planes-props`), with prop/socket attach points in `src/render/sprites/v8PlaneRigs.ts`. The 9 orphaned `v8s_player_*` frames in `pilot-s` and 8 orphaned salvage/fragment frames in `s2-small` are deferred to the next generator rebuild of those packs (never hand-edited).

There is one v0.8 player hull (historical wave 3 state): Track S `v8s_player_<bm2|bm1|b0|bp1|bp2>`, a red single-prop fighter. It mapped to the closest v0.7 plane, the **MK-I Fire Shark** (`wpn_flamer`, single nose prop, P1 Crimson), and only for **P1** (`V8_PLAYER_PLANE`, `v8PlayerPlaneArt()` in `src/render/v8art.ts`). Every other plane, and all of P2, drew its v0.7 sprite. With the flag off, every plane draws v0.7 art. If the hull is missing, the fallback is `plane_flamer_p1_b0`.

v0.7 plane sprite ids (`planeSpriteId(weaponId, pilot, bank)`, `PLANE_SPRITE_IDS`; 5 planes × P1/P2 × 5 banks = 50, all `L3_AirUnits`, 2×):

| Plane (weapon) | Kind, 2× size | P1 ids | P2 ids |
|---|---|---|---|
| VX-5 Volt Wasp (`wpn_seeker`) | jet, 32×32 | `plane_seeker_p1_{bm2,bm1,b0,bp1,bp2}` | `plane_seeker_p2_{…}` |
| PL-7 Prism Lancer (`wpn_beam`) | jet, 32×56 | `plane_beam_p1_{…}` | `plane_beam_p2_{…}` |
| FS-2 Cyan Shrike (`wpn_spread`) | jet, 52×32 | `plane_spread_p1_{…}` | `plane_spread_p2_{…}` |
| MK-I Fire Shark (`wpn_flamer`) | prop, 40×44 | `plane_flamer_p1_{…}` (v8 hull under the flag) | `plane_flamer_p2_{…}` |
| HG-9 Torch Bulwark (`wpn_flame`) | twin prop, 56×52 | `plane_flame_p1_{…}` | `plane_flame_p2_{…}` |

## 5. Tools on the v0.7 debug bridge

- `tools/gfx/capture.mjs`, `tools/gfx/s2dEvidence.mjs`, `tools/p1e/capture-p1e.mjs`: `window.__fireSharkerDebug` → `window.__FIRE_SHARKER__`. `airframeId` is gone; the plane is the `weapon`, and co-op runs add `p2Weapon`.
- The old `retrofit-picker` Enter-press is replaced: when the world is in `RefitOffer`, the tools call `dispatchDraftAction(pilot, 'pick_0')`.
- `capture.mjs` gains `--weapon` (default `wpn_flamer`, so `?v8art=1` shows the v8 hull) and records weapon and query in `manifest.json`.
- Only `capture.mjs` was run (classic-s2 mid, `--query v8art=1`, port 4260; evidence in this folder). `s2dEvidence.mjs` and `capture-p1e.mjs` were ported mechanically and not run.

## 6. Not reconciled, or left for later

- The v8s pickup frames `v8s_pickup_salvage_*` (and their `tools/pixelmask/s2-small/*.pm` sources) are now unused: v0.7 has no salvage or blueprint-fragment pickups. They are left in the pack so the art is not lost. `retrofit_crate` borrows `v8s_pickup_blueprint`; v0.7's `medal_cache` borrows the medal frames.
- Only the Fire Shark has a v0.8 hull. The other four planes, and every P2 plane, are still v0.7 art next to a v0.8 world under `?v8art=1`. This is the largest visual seam.
- `assets/sprites/PILOT_IDS.md` still lists the v0.6 `airframe_balanced_p1_*` ids as the old player ids. That is historical and was left alone; §4 above is the current list.
- `readability.test.ts` keeps v0.8's own stricter `maxRatio ≤ 0.35` guards on the 2P Lv6 flamer cases; they pass, so they were not loosened.

## 7. Verification

- `pnpm install --offline --frozen-lockfile`, `pnpm check:boundaries` (0 violations), `pnpm typecheck`: clean.
- `pnpm exec vitest run --maxWorkers=6`: **84 / 84 files, 2435 / 2435 tests passed** (249 s). `tests/sim/**` and `src/sim/**` are identical to `main`, so the golden replay / sector hashes in `determinism`, `v07Freeze` and the campaign bots are v0.7's.
  After that run, the e2e pin rewrites in `heavySprites`, `classicRomController` and `readability` (titles only) were re-run: 3 files, 112 tests passed.
- `pnpm build`: clean, web bundle check passed.
- `PLAYWRIGHT_PORT=4260 pnpm exec playwright test --project=chromium`:
  - 38 / 39 passed. `v02` UI1 (Title & Options fit) timed out at 60 s inside `page.evaluate` as the first test under 5 workers; rerun alone it passed in 8.6 s.
  - After the envelope rewrites, `v01b`, `v02`, `v04` and `v10` were re-run: 19 / 19 passed.
  - The `v01a` software-rendering latency check passed this time.
- Captures (port 4260, 1280×720, seed 7, `--weapon wpn_flamer`):
  - `capture/classic-s2-mid-{canvas,page}.png` (`?v8art=1`): v0.8 Track S hull on the P1 Fire Shark, v8 units and terrain, zero vertical chrome, no idle boss strip, v0.7 pilot panel.
  - `capture-flagoff/…`: the same tick (267) and scroll (1,607 px) with v0.7 art. Flag-off is intact, and the flag does not touch the sim.

## 8. `git bisect skip` candidates (wave 3 lead merges, MERGE_REVIEW P2-1)

Two later wave 3 lead merges on `v08/graphics` did not compile until subsequent repair commits (`8fb0817` fixed missing `classic_s6` closing lines in `stageTiles/registry.ts`; `9a72aac` fixed a duplicate `const overlay` in `renderer.ts`). When bisecting across wave 3, skip:

```sh
git bisect skip 36d2a67 d1e5f32 d6978ac 9a71637 2d71524 2df6fb5 1c6ab0c fa6b9cd
```

Process rule: run `pnpm typecheck` before every lead merge commit.

