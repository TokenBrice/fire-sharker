# G — Red-team: technical feasibility & hidden costs of IMPLEMENTATION_PLAN_V0.8.md

Lens: does the plan work against the actual code, and what does it cost that it does not say? All refs at `main@492cd84`.

## P0 — plan would fail or mislead the owner

**P0-1. "Exact integer 2×/3×/4×/6× of logical, full viewport height" is not achievable as written, and windowed 1080p gets worse.**
- `fitPlayfieldDisplay` (`ui/format.ts:430-440`) and `applyCanvasPresentation` (`renderer.ts:2510-2590`) compute `k` in units of the 540×720 *backbuffer*. 3× logical at 1080p is 1.5× backbuffer, so it goes down the SharpBilinear present path. That path is disabled on software WebGL `balanced` (`renderer.ts:2556`), which falls back to CSS `imageRendering:auto` bilinear. The renderer file is not in §4's "Enforced in" column.
- `place()` positions at `Math.round(x*RENDER_SCALE)` (`renderer.ts:3017`), so 1× art lands on odd backbuffer pixels. At 1.5× that gives alternating 1- and 2-pixel-wide "fat pixels", the shimmer the plan is trying to remove. The "1 clean grid" and "540×720 for smooth motion" goals conflict, and the plan does not choose between them.
- Vertical chrome is 72 px: 6+6 cabinet padding, the 52 px strip, a 6 px gap and a 2 px well border (`arcade.css:418-419,480`). The 1080p well is 1008 px (fixture `arcadeUi.test.ts:172`). Moving the boss strip still leaves 14 px, so 3× at 1080 and 2× at 720 both stay out of reach. The integer path then drops to `makeFit`, which is a downscale.
- The Tauri window opens 1280×720 *windowed* (`tauri.conf.json:17-18`), and browsers have their own chrome. In integer mode, a 1080p desktop in a window snaps to k=1 (720 px tall), which is *smaller* than today's 1008 px.
- Other resolutions: 1366×768 reaches 2× only if chrome is 48 px or less. 1600×900 gives 2× with 180 px unused, or 2.5× non-integer. Steam Deck 1280×800 gives 2× with 80 px spare.
- `displayScaleMode:'sharp_fit'` is persisted (`storage.ts:893,1026`), so changing the default reaches no existing save without a migration.
- **Change:**
  - Add a policy table per viewport (720/768/800/900/1008-windowed/1080/1440/2160).
  - Specify zero vertical chrome: no padding, border drawn as an overlay, boss bar in-field.
  - Snap world layers to even backbuffer pixels, or render the world into a 270×360 RT and upscale it by nearest-neighbour by k_logical.
  - Never choose a smaller integer when that loses more than about 15% of height; use sharp fit instead.
  - Add the save migration and `renderer.ts` to §4.

**P0-2. "Everything except D5/D6 is render-only; one golden re-freeze" is false.**
- The Core boss rebuild at 180–250 px (Phase 5) has to move sim part offsets (`content/bosses.ts:42-94`, `offsetXFx`). `rendererFoundations.test.ts:527` binds render part specs to those sim offsets. That means a CONTENT_HASH change and a *second* re-freeze, after the Phase 2 one.
- Spawn clearance uses the hitbox, not the sprite (`timeline.ts:434-438,478`). Despawn margins are a fixed 40 px (`enemies.ts:60-62,501-509`). Heavy air at 72–110 px and 140 px cruisers will visibly pop in and out unless these sim margins change.
- Enemy bullets come from the enemy centre. Visible turret placement is render-only (`ENEMY_SPLIT_TURRETS`, `renderer.ts:336`). On 96–140 px ships, shots will leave mid-deck unless per-emitter offsets are added to the sim.
- Player pod and muzzle offsets (±12/15/22 px, `weapons.ts:83,116,127`) and `PLAYER_MIN_X_FX` = 8 px (`constants.ts:24`) are tuned for a 16 px hull. A 32–36 px hull overhangs the field edge by 8–10 px.
- D6 hit-stop is "folded into the Phase 2 re-freeze" but is delivered in Phase 4, which runs in parallel.
- D5 "proportional radius" also grows the *contact* radius, which is a large survival change. Split it into `shotHitRadius` and `bodyRadius`.
- **Change:** rewrite §8 as a full sim-adjacent ledger covering hitboxes, spawn/despawn margins, emitter offsets, player bounds and pod offsets, and boss sockets. Schedule either two named re-freezes, or the Core boss geometry before the Phase 2 freeze.

## P1 — significant gap or wrong claim

**P1-3. The terrain pipeline does not fit Core S1–S6.**
- Core fields are analytic `BiomeTerrainField` classes (`sectorTerrainField.ts:348`, `sector2Ocean.ts:202`, `sector5Arctic.ts:100`, …) with no semantic grid.
- Segment length is decided at runtime by elastic transits (`timeline.ts:4-8`), so no single precomputed map can exist.
- `livingWorld.ts:1141,1205` queries `sampleSurface`, `queryCanopiesNear` and `findBridgeNear`.
- `terrainField.test.ts:1195` asserts *zero* spawn/surface mismatch. The plan's "≥90% agreement" would allow tanks on visible water.
- Animated tiles at 8 fps conflict with incremental row painting (`terrainRibbon.ts:57,990-1030`). Animating rows that are already painted means re-uploading the full 540×780 strip.
- The plan never says whether L0b water stays shader-driven (`WaterFilter`) or becomes tiles.
- **Change:**
  - Core gets per-segment chunk maps rasterised from `sampleSurfaceAtWorld`, plus loopable filler chunks and seam tiles.
  - Keep the `BiomeTerrainField` API, answered from the visual map.
  - Require 100% agreement on spawn and path cells.
  - Put animated coast and water on a separate tile layer or a GPU tilemap shader.

**P1-4. The sprite manifest is under-specified, and Blender is the wrong primary.**
- The atlas needs, per entry: `anchorX/Y`, `layer` and `pixelScale` (`proceduralBakery.ts:811-828`); silhouette eligibility (`atlas.ts:199-216`, layer plus id-prefix rules for `husk_`, `_treads_`, `_wake_`, `_bogie_`, `_thruster_`, `_hull_scar_`, `_turret_wreck`); emissive masks and the runtime-emissive flag (`atlas.ts:97-101,194`); P1/P2 and `p2ContrastVariant` (`airframes.ts:266`); split-turret ring offsets; boss turret/core sockets (`proceduralBakery.ts:831-841`); core-flash frames; and wreck/scar overlays.
- The plan says 7 bank frames, but `BankIdx` has 5 (`airframes.ts:31`).
- Turrets traverse only ±90° (`turretBarrelRotation`, `renderer.ts:664`), so 9 frames are enough, not 16.
- `/usr/bin/blender` is 5.3 and there are no CI workflows. Headless EEVEE and Workbench still need a GL context, and output drifts between Blender versions.
- **Change:**
  - Make Report B's TS rasteriser (ID, normal and depth passes; lighting and quantisation in TS) the primary, with Blender optional.
  - Pin the tool version in the manifest.
  - Have vitest check only PNG/manifest hashes and never invoke the generator.

**P1-5. The forbidden band would be narrower than the bullet band.** The proposed band is 290–330, but `ENEMY_BULLET_HUE_BAND` is 285–335 (`palette.ts:57`). Real bullet glow/telegraph sit at 293.5–294.2°, which leaves only 3.5° of margin. **Change:** the forbidden band must contain the bullet band plus at least 10° (for example 280–340, S>0.55, V>0.55), or retune bullet hues first.

**P1-6. The §7 ledger omits these tests:**
- `tests/ui/arcadeUi.test.ts:143-240` (exact fit fixtures) and `:1093` (boss strip)
- `tests/platform/storage*.test.ts` (default scale mode)
- `v03.spec.ts:274,308` (`presentPassActive` true at 720/1080)
- `v01a.spec.ts:111` (`data-scale` meaning changes)
- `v03.spec.ts:10` (56 px airframe crop)
- `terrainField.test.ts`; `authoredTileField.test.ts` (byte-for-byte `paintTerraceRows`, palette-law header)
- `heavySprites`, `px2x`, `arcadePresentation`
- `livingWorld.test.ts` (crater alpha, `hitStopTicks` gating)
- `paletteBakery.test.ts:441` (bullet band); `rendererFoundations.test.ts:527` (sim↔render binding)
- `tests/content/budgets.test.ts`
- For P0-2: `survivalInvariants`, `coopContract`, `bossDismantle`, `bossBudgets`, `campaignClear`, `pacingInvariants`, `originReadability`

**P1-7. The v0.7 interaction is understated (§10 names only readability/palette).**
- v0.7 3.1C owns `CombatFrame`, `src/ui/**` and `storage.ts`; 3.1D owns `src/render/**`. 3.2E migrates *all 12 render tests*.
- 0C pins albedo fill at 576/1024 and 2P coverage at 27.3%; 4D pins coverage at ≤34,020 px.
- `v07Catalog` and invariant 14 pin `halfSpanPx ≤ 14` and ≤56×56, which directly contradicts 32–36 px planes.
- The v0.7 Phase 4 TTK lock (640 cells, [15,70] s) is invalidated by D5.
- **Change:** list these files and rules in §10. Amend v0.7 §2.1 caps. Run D5 before the v0.7 balance lock or re-run the TTK gate. Put the scale-mode migration into storageV4.

**P1-8. Sequencing.**
- 0.5 (additive emissive) needs `emissiveMode:'all'` and more VRAM, so it depends on 0.6. Reorder.
- 0.4 must re-home the strip's banner states (`arcade.css:576-662`), which the plan defers to Phase 5.
- 1.4's hitbox flag puts sim code in Phase 1. It must be CONTENT_HASH-neutral while off.
- Phases 2, 3 and 4 all edit `renderer.ts`, `atlas.ts`, `palette.ts` and `readability.test.ts`. They need an integration branch, or the manifest loader frozen in Phase 1.

## P2 — improvements
- Until Phase 2 ships direction frames, runtime-rotated 1× sprites at scale 2 shimmer *more* than they do today.
- During migration, boot cost is procedural bake plus PNG decode; budget for both.
- `airframeHulls.ts` and v0.7's `planeHulls.ts` are the shared SSoT with the hangar `ShipSchematic`. The 3D models need to feed it, or two outlines will drift apart.

## Checked and correct
- `palette.ts:45-48,63` values; `AIR_SHADOW_ALPHA` 0.42 (`renderer.ts:622`); atlas page sizes (`atlas.ts:28-35`).
- The 52 px strip; the 650 ms bake gate (`bakeryUnits.test.ts:816`); 10/22 MB caps (`v06.spec.ts:16-17`).
- `fx_bomb_ring` is never drawn; turret rotation is quantised to 16 steps.
- Sim imports nothing from render, and no tilemap is used by the sim, so Phase 0 is golden-neutral.
- `place()` already honours `pixelScale:1`, so 1× art loads with no renderer change.

## Not verified
Report metric values (S/V, macro σV), the 636-sprite census, chromaGate shader ranges, original hardware figures, and tile-blit frame cost.

## Verdict
On Classic land and sea stages the plan can plausibly reach Fire Shark level, *if* the Phase 1 pilot's art quality holds. Core terrain is unplanned. The biggest technical threat is hidden sim coupling: bigger sprites drag hitboxes, margins, emitters, player bounds and boss sockets into the sim. That collides with v0.7's frozen balance gates and turns "one re-freeze" into a rolling rebalance.
