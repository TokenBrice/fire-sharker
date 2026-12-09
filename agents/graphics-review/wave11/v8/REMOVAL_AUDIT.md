# Wave 11 v8: Audit of the Phase 6 legacy removal (cf28ccb..f2bc6c6, merged at 198603f)

Review only. This audit changes no source code. The scripts and probes are under `evidence/`. The baseline was a `git worktree` at cf28ccb (port 5011) and HEAD ran on port 5010. Captures used SwiftShader, seed 7 and a frozen clock.

**Recommendation: accept with the listed fixes.** The happy path is sound. Under hold-fire the captures are byte-identical, the sim is untouched, the build is clean and all 2,951 tests pass. The removal did break two failure paths that used to degrade gracefully, and it dropped four guards that still apply to surviving code. All four restored guards pass on HEAD today (`evidence/probe/`), so restoring them is cheap.

## P1: fix in this closing wave

### P1-1 A failed sprite-pack load now crashes the render loop

- **Where:** `src/render/renderer.ts:341-366`, called at `:3571` (drawEnemy) and `:3484` (death flash).
- **Cause:** `resolveAvailableEnemySprite` still falls back to legacy Core ids. Commit 55aafda deleted those ids: `enemy_tank_light`, `enemy_gunboat`, `enemy_aa_turret`, `enemy_bunker_{open,half,closed}`, `enemy_heavy_gunship`, … Only `enemy_fighter_scout` still resolves, through the `s2-small` core pack. When a pack is missing, `atlas.get()` throws `SpriteAtlas: unknown sprite id` (`atlas.ts:834`).
- **Reproduced:** `BLOCK='/assets/sheet-[^/]*\.png$' node evidence/tileFail.mjs`.
  - HEAD stops on the stage banner with 19 errors. Core-s2 never reaches combat (`packfail-strip.png`, right).
  - cf28ccb keeps playing on legacy art (left).
- **Why it matters:** a single stage-pack failure crashes at the first ground enemy. The v6 review found that failed loads are memoized for the session (P2-4), so the crash then persists until reload.
- **Fix (F1 scope):**
  - Make the fallback total. Return the primary id if `atlas.has()`, then a fallback only if `atlas.has(fallback)`, otherwise `null`. drawEnemy and the death flash skip the draw on `null`. Alternatively, point every fallback at an id that a *core* pack aliases.
  - Add a unit test: hybrid atlas with core packs only, one ground and one air enemy of a stage pack, `drawEnemies` must not throw.

### P1-2 A failed stage-tile-kit load now renders a black playfield

- **Where:** `src/render/terrain/stageTiles/registry.ts:597-600`. The log still says "using the legacy terrain".
- **Cause:** commit 7384b65 turned the legacy terrain painters into no-ops: `paintTerraceRows(){}` at `authoredTileField.ts:384`, `sectorTerrainField.ts:297`, `sector2Ocean.ts:440`, `sector3Foundry.ts:292`, `sector4Dune.ts:351`, `sector5Arctic.ts:309` and `sector6Sky.ts:271`. The `failed` set also memoizes the failure for the session.
- **Reproduced:** aborting the tileset/map JSON gives:
  - cf28ccb: procedural sea.
  - HEAD: pure black under the units on classic-s3 and core-s2 (`tilefail-strip.png`).
  - Gameplay queries still work.
- **Fix:**
  - Clear `failed` on the next `prepareSector`, so the load is retried.
  - Make the non-stage-tile `paintTerraceRows` fill the strip with the biome base or water colour (`biomeForSector(id).palette`) instead of nothing.
  - Reword the warning.
  - Add an e2e test: route-abort the kit JSON and assert that the canvas's mean V is above 0.05.

### P1-3 Four lost guards for code that still exists

Restore each one. The ready-made ports are in `evidence/probe/` and all pass on HEAD. I mutation-tested the turret probe: it fails when the draw-order passes are merged.

| Lost test (cf28ccb) | Guards | Surviving equivalent | Restore as |
|---|---|---|---|
| `heavySprites` "Rem-2B P1-2: drawEnemies renders linked mounted turrets AFTER parent hulls" | `renderer.ts:3460-3474` two-pass order | none | `turretOrder.probe.ts` → `tests/render/rendererFoundations.test.ts` (stub sector baker for `classic_s1`) |
| `classicBossVisuals` "P1-1 EVERY enemy … ZERO fallbacks" and `heavySprites` "every Classic pack resolves every emitted enemyId" | each stage's spawn list resolves in `corePacks ∪ stagePacks[stage]` | `classicRomController` checks 6 ids against the union of **all** packs, which is not per stage | `stageEnemyResolution.probe.ts` (16 stages, sprite plus ground wreck) → `tests/render/v8PackMapping.test.ts`. This also closes v6 P1-2 (F1). |
| `bakeryUnits` "shelf-packs … >= 1px extruded gutters" | `ATLAS_GUTTER_PX` inset, gutter = edge texel, padded boxes don't overlap | none (v07Baselines uses the gutter only for cursor maths) | `restoredGuards.probe.ts` "atlas gutter" → `paletteBakery.test.ts` |
| `paletteBakery` "reserves H 285–335 for the enemy-bullet palette" | `ENEMY_BULLET.{outerGlow,body,telegraph}` inside the band; P1/P2 colours; Seeker H 70–82; Flame/Flamer H 4–52; Aegis cobalt ≤ 225 | partial: `shaders.test.ts:181` covers the band widths only | `restoredGuards.probe.ts` "token pins" → `paletteBakery.test.ts` |

## P2

1. **Weakened ports.**
   - `paletteBakery.test.ts:361`: dropped the "≥ 2 ice-white warhead px" rule. The v0.8 rockets use `P1_ICE_*`, not `ORDNANCE.warhead`. The probe uses an HSV rule and passes.
   - `paletteBakery.test.ts:259`: the ≥ 17° hue-margin audit now covers only `L4_PlayerFire`. Before, it also covered weapon-hit and corona FX, so L5 v8 weapon FX only get the zero-violation check. Extend it to `v8_fx_{spread,seeker,beam,flamer,torch}_*` on L5.
   - `readability.test.ts:325`: tritanopia exempts `v8_fx_ordnance_heavy_rocket` from the amber band (V 0.48). The fix belongs in the art: darken `DEB_OLIVE_LIT` in the v8Fx heavy rocket. Then remove the exemption.
2. **The teardown and swap-chain tests run on test-only plumbing.**
   - `rendererFoundations.test.ts:212` drives `prepareSector` through `registerSectorPackBaker`.
   - In production `bakeSectorPack` always returns an empty map (`proceduralBakery.ts:196-203`), and the renderer still calls it (`renderer.ts:1998`, `:2239`).
   - So the 5-step teardown and the zero-leak guarantees are not exercised on the real v8 stage-pack mount and unmount.
   - **Fix:** inject a `V8LoadedPackBundle` stub into the renderer, then delete the `SECTOR_PACK_BAKERS` plumbing.
3. **Looser VRAM sentinel.** `classicRomController.test.ts:667-676` lost its 12/24 MB sentinels and now checks only 64/128 MB. Add ≤ 40/56 MB, as v6 P2-2 suggested.
4. **Docs.** `ARCHITECTURE.md:259` and the d NOTES say `?graphics=low|balanced|high`. The code (`renderer.ts:1297-1305`) accepts `high|balanced|retro`, and `low` is silently ignored (checked in a capture). Change the docs to `retro`.
5. **Dead or half-removed code.** Found with my scan (`evidence/deadExports.mjs`); the full list is in `dead-exports-render.txt`.
   - **Constant flags with no runtime readers.** `isV8ArtEnabled` (`v8art.ts:7`) and `isV8UiEnabled` (`v8ui.ts:8`) are called only from tests. The NOTES claim diagnostics use them, which is false: `renderer.ts:2874` hardcodes `v8ArtEnabled: true`. Delete both and their tests.
   - **No-op painters.** The seven `paintTerraceRows` no-ops above, plus `paintTerraceStripRgba` (`terrainRibbon.ts:58`), which has no callers. Remove them once P1-2 gives the fallback a real fill.
   - **Exports newly orphaned by this removal (no references anywhere):** `BOSS_S1` (`palette.ts:269`) and `shadeNormal`/`pickRampHex` (`px2x.ts:96,113`).
   - **Legacy-only and still dead:**
     - `isFlameTipFrame` (`vfx.ts:425`), `FLAME_PLUME_GROWTH_X/Y`, `BEAM_WING_MAX_RADIUS_FX_LV4` and `LV4_KILL_SPARK_SCALE` (`vfx.ts:329-1896`).
     - `loadV8SpritePacks` (`v8Packs.ts:277`, the eager loader).
     - `loadAsepriteSheet` and `createTextureFromBaked` (`atlas.ts:1279`, `:286`), and the `override(..., ownsSource)` API. That API has no src caller; its test was deleted with `bakeryUnits`.
     - `V8_TORCH_GOUT_SIZES` and `spriteLayer`/`CORE_SPRITE_ID_SET`.
   - **Stale comments.** 71 stale `?v8art=1` comments remain in src (98 at v6). `paletteBakery.test.ts:4,105` says "143 v0.8 FX"; the real count is 667.
   - **Reverse check, all clean:** no e2e or tool testid, no `fs-*` class and no debug-bridge method that existed at cf28ccb is missing at HEAD.
6. **Small NOTES inaccuracy.** The LSB-only frames are classic-s1-mid/late (8 px, inside the flamer) and core-s1-boss (699 px). They are not classic-s2/s6-boss. Core-s1-boss also differs head-vs-head, so it is harness noise and not caused by the removal (see below).

## (3) The non-identical captures: explanation confirmed, no bleed

- **Reproduced exactly:** 20/63 identical, 40 with diffs above 1 LSB, 3 LSB-only (`capture-diff-fire.txt`).
- **Hold-fire run: 63/63 canvas frames byte-identical** between cf28ccb and HEAD (`capture-diff-holdfire.txt`).
  - The page captures differ by 0 px outside the canvas and the CSS radar sweep in all 63 frames.
  - So every diff comes from player fire.
- **Location.** There are 83 diff clusters (`capture-diff-clusters.txt`), 4–8 output px each because of the 1.5× present upscale. Since hold-fire is byte-identical, every one is caused by player fire. The ones I inspected (core-s4-start, core-s6-boss, classic-s10-mid/late) sit on the rotated flamethrower: the ribbon interior, the crown sparks and the nozzle flare (`flamer-diff-*.png`, red = changed).
  - In 50 of 83 clusters, the old and new colours both occur within 4 px of each other.
  - The rest are additive-overlap sums. For example, (213,450) is (255,255,151)→(255,255,139) on every start frame, and (299,636) is a constant −(29,25,7) additive term.
  - None of the inspected clusters sits on an outer sprite silhouette or pulls colour from a different atlas frame.
- **Mechanism.** Nearest-neighbour sampling of rotated quads whose UVs moved when the Core atlas shrank to one page. Sample points that land on a half-texel boundary flip to the neighbouring *interior* texel.
- **Visibility.** I see nothing at 1×–3×. Even at 4–5× the frames look the same, and the peak per-pixel Δ (185) falls inside saturated flame.
- **Padding and extrusion.** The 1-px extruded gutter and nearest-only sampling are intact: `atlas.ts:54`, `:390-420`, every `scaleMode: 'nearest'`; `atlas.ts` is unchanged in the removal range. The restored gutter probe verifies the extrusion on all 715 Core frames.
- **No fix needed.** As a gate, compare captures with `--hold-fire` (atlas-layout-invariant), and treat firing frames as "small diffs allowed".

## (4) Behaviour, verified on the single path

`evidence/a11yTiers.mjs`, contact sheets `a11y-*-strip.png`, results in `a11y-report.json`:

- **Colour-vision modes.** Off, deuteranopia, protanopia, tritanopia and high_contrast each persist via `setProfileV4`. Each changes 67k–867k px against off. Bullet-band pixels survive (core-s3 11.3–11.5k). 0 errors.
- **Reduced flash, screen shake off and reduced-motion media:** applied, 0 errors.
- **`?graphics=high`** = the auto default. **`balanced`** changes 3.9k px. **`retro`** (query or setting) gives 0 dynamic lights. **`low`** is a no-op (P2-4).
- **Software WebGL.** Every capture ran on SwiftShader, so this is the software path. The 4 extra weapons (spread, beam, seeker, torch at Lv 6 with a P2 flamer) across 4 stages × mid/boss produced 0 page errors.
- **Storage v4 and settings.** No file under `src/platform`, `src/app` or `tests/platform` changed in the removal range. `storageV4`/`v07LegacyFixtures` pass, including v0.7 settings that decode with `crtMode: 'off'`. Settings have 13 rows (`arcadeUi:743`, `crtSettingRow:50`).
- **Bundle.** `pnpm build` passes on both commits, including boundaries, typecheck and the web-bundle guard. Diffing `dist/` (hashes stripped) shows only the removed `@fontsource` fonts and the 2 pilot `sheet.png` files gone. No CSS still names Chakra/JetBrains. Every remaining `assets/tiles/*/tileset.json` string inside map JSON is provenance metadata, the same as at cf28ccb.

## (5) The sim is untouched

`git diff cf28ccb 198603f --stat -- src/sim src/content tests/sim tests/fixtures` is empty (there is no top-level `fixtures/`). Golden hashes did not change.

## Port sample, checked line by line (14)

| Test | Verdict |
|---|---|
| Bullet sprite audit | stronger (adds UNLIT) |
| Determinism | kept (two independent bakes) |
| 5-path forbidden band | kept; margin scope narrowed (P2-1) |
| Ordnance | warhead dropped (P2-1) |
| Napalm | kept |
| v07Baselines atlas | exact 7 MB pin kept, despite the "≤ 8 MB" title |
| 2P coverage pins | re-pinned on v8 sprites |
| readability ordnance | tritanopia exemption (P2-1) |
| Coverage semantics | correctly re-derived for 1× sprites |
| Hit sparks `[3,4,4,5,5,6]` | re-pinned |
| rendererFoundations train silhouettes | now via manifest `silhouette: true`; equivalent |
| Teardown | stub plumbing (P2-2) |
| classicRomController heavies | union of all packs, not per stage (P1-3) |
| crtPresent `?crt=`, v8HudText, crtSettingRow | correct collapses |

The NOTES' "ported all surviving assertions" is therefore not quite accurate: the P1-3 and P2-1 items were dropped or narrowed, not ported.

## Could not verify

- `tauri build`: I checked only the web `dist/` that the shell embeds.
- A real GPU: SwiftShader only.
- Interactive gamepad and focus flows in a browser: the unit suites `focusNav`/`v8PolishP6` pass.
- Cold boot-time numbers.
- The exact effect of the 1.5× present scaler on the LSB-only frames.

## Commands

```
pnpm build                                  # pass on cf28ccb and HEAD
pnpm exec vitest run --maxWorkers=4         # 118 files, 2951/2951 pass
pnpm exec vitest run --config agents/graphics-review/wave11/v8/evidence/probe/vitest.probe.config.ts   # 3 files, 21/21 pass
node tools/gfx/capture.mjs --out <dir> --port 5010|5011 [--hold-fire]   # both commits
node agents/graphics-review/wave11/v8/evidence/diffcap.mjs <base> <head>
node agents/graphics-review/wave11/v8/evidence/a11yTiers.mjs <out> 5010
[BLOCK=...] node agents/graphics-review/wave11/v8/evidence/tileFail.mjs <out> <port> <tag>
```
