# Art pipelines

[Architecture index](../../ARCHITECTURE.md#topic-index) · [Runtime rendering](rendering.md)

### 4.3 Committed Art Assets & Generator Pipelines (`tools/` → `assets/`)
All world and UI art is committed as deterministic PNG sheets and JSON manifests under `assets/`, produced offline by scripts under `tools/`. Tests verify asset and manifest SHA-256 hashes. Some also run generators in read-only `--check` mode (`tests/tools/checkClassicStage.ts`, `tests/tools/nb3Bridge.test.ts`), but no test regenerates committed art.
* **`tools/spritegen/` (Track L — 3D-rendered hard-surface sprites):** Deterministic TypeScript software rasteriser (`mesh.ts`, `render.ts`, `build*.ts`, plain Node with type-stripping, zero external deps). Renders parametric low-poly meshes with material IDs from `assets/palettes/units.json` at 4× orthographic resolution with fixed top-left 45° key light and cast shadows → 1× box-downsample → per-material-ID ramp quantisation (never nearest RGB) → lit rims/creases + selective `#0b0d1a` shadow-side outline → jaggy/orphan cleanup → 2D decals. Direction frames re-render the rotated mesh so the key light stays top-left on every frame. Produces ≥ 40 px enemies, turreted vehicles/ships, destructible fortifications, 19 end bosses and the C1 mini-boss, and Track L landmarks.
* **`tools/pixelmask/` (Track S — hand-authored pixel-mask grids):** Compiles palette-indexed ASCII `.pm` files against `assets/palettes/units.json` (`compile*.mjs`, `lib.mjs`) with built-in art-bible linting (`lintSprite`: colour count, forbidden magenta, dark-edge fraction, top-left lighting bias, orphans). Produces all 6 weapon-bound player aircraft silhouettes (`v7-planes-jets`, `v7-planes-props`, repainted with NB3 overlays via `tools/artgen/planes/build_nb3_planes.mjs` + `apply_nb3_pack.mjs`), small air units (`s2-small`, `c-small`), pickups, beacons, and drones.
* **`tools/artgen/` (PixelLab v2 client & deterministic cleanup):** `pixellab.mjs` talks to `api.pixellab.ai/v2` reading credentials at runtime from gitignored `.env.local` (never logged or committed) with disk caching; `clean.mjs` runs deterministic grid detection/snapping, OKLab palette locking, orphan speck removal, selective outlines, and seamless tile edge verification; `landmarkShadow.mjs` normalises/recasts unified 45° SE hard shadows (`#0b0d1a` @ alpha `150`, ~59%). `nb3.mjs` is the shared NB3 repaint library. `apply_nb3_pack.mjs` and `bosses/apply_nb3_boss.mjs` lay the committed NB3 repaints over Track L and Track S sheets; re-run them after rebuilding an overlaid pack, or the rebuild drops the repaint. Stage scripts under `tools/artgen/stages/` produce organic terrain kits, Wang transition sets, static landmarks, and title coast/smoke sources.
* **`tools/tilegen/` (Stage tile pipeline — Classic & Core):** `stage/build.mjs` builds one stage config (`stage/configs/<stage>.mjs`) into `assets/tiles/<stage>/tileset.{png,json}` + `assets/maps/<stage>.json`. Without `--check` it writes those files. With `--check` it writes nothing and fails unless the PNG matches by decoded pixels (`pngPixelsEqual`) and the JSON matches by bytes.
  * *Classic recipe (`stage/assemble.mjs`):* stage palette + cleaned PixelLab kit (`kit.mjs`) + coded exact-geometry tiles (`coded.mjs`: concrete, asphalt, runways, quays) + Wang corner transitions → upsamples `classicTilemaps.ts` semantic grids onto a smoothed 16 px vertex lattice (`lattice.mjs`) → pins 100% of semantic cell centres to their water/solid class → places landmarks (`landmarks.mjs`) → paints coded woven sea (`sea.mjs`, or lagoon/shoal layers via `seaLagoon.mjs`) and optional `landPass` / stamp layers (`stamps.mjs`, `land.mjs`) → dedupes into 16×16 palette-code tiles.
  * *Core recipe (`stage/core.mjs`, `mode = 'core'`):* imports live analytic `BiomeTerrainField` modules (`sector1..10`), rasterises per-segment chunks (looping fillers, set-piece overlays, transition seams, padded 4 tile rows north/south for zero-seam stitching), pins 100% of sampled checkpoints to analytic water/solid truth, and emits `version: 4` chunk maps.
* **`tools/uiart/`:** `build_ui_art.mjs` generates 1× gunmetal cabinet plates, rivets, desaturated hazard stripes, HUD/Refit icons, and wing hardware plates (`assets/ui/*.png`). It has no `--check` mode and always writes, so review its diff before committing. `build_overhaul_icons.mjs`, `build_module_icons.mjs` and `build_trophy_icons.mjs` build the Refit icons; `build_plane_portraits.mjs` the 56×38 Flight Deck portraits; `build_r2_presentation.mjs` the boss dossiers and presentation art; `build_wing_plaques.mjs` the squadron plaques; `build_title_art.mjs` compiles the 640×400 4-layer hero art, 234×66 swept-fin logo, 46×48 plane card extracts, and `assets/ui/title/manifest.json`; `build_pixel_font.py` generates `assets/ui/fonts/SharkerPixel-{Regular,Heavy,Compact}.woff2` from `src/render/pixelFont.ts`.
* **`tools/simsize/enemyHitGeometry.mjs`:** Reads `assets/sprites/packs.json`, manifests, sheet alpha, `ENEMY_SPRITES`, and `ENEMIES` to generate `src/content/enemyHitGeometry.ts` (`--check` fails on drift).
* **`tools/gfx/` (Visual measurement harness):** `capture.mjs` (`pnpm gfx:capture`, Playwright fake-clock captures via `window.__FIRE_SHARKER__`), `metrics.mjs` (`pnpm gfx:metrics`, frame stats), `sheet.mjs` (`pnpm gfx:sheet`, 1×/4× contact sheets), `compare.mjs` (`pnpm gfx:compare`, HTML comparison boards), and zero-dependency `png.mjs`. See [tools/gfx/README.md](../../tools/gfx/README.md).

#### Sprite scale chart

The [v0.8 art brief](../archive/plans/IMPLEMENTATION_PLAN_V0.8.md#32-scale-chart-logical-px-on-the-270-px-field) compared these sizes in logical pixels on the 270 px field. Use the [current roster](../../CORE_DESIGN.md#41-roster), pack manifests and measured hit geometry for shipped dimensions.

| Class | Before v0.8 | v0.8 target |
|---|---|---|
| Player aircraft | 11.5–19.5 wide | **32–36 wide** (≥ 12%) |
| Small air (scout, interceptor) | 15–18 | 22–28 |
| Medium air (corvette, gunship) | 22–29 | 40–56 |
| Heavy air (bomber, frigate, zeppelin) | 27–48 | 72–110 |
| Light tank / turret | 17×18 / 9×13 | 26×30 / 16×20 |
| Heavy tank, crawler, bunker | 22–23 | 36–44 |
| Gunboat / destroyer / cruiser | 12×22 / 19×39 / 23×48 | 22×44 / 40×96 / 56×140 |
| Core bosses S1–S6 | 84–135 wide | 180–250 wide |
| Classic bosses | 147–245 wide, 2× density | same size, redrawn at 1× density |
| Pickups / enemy bullets | 10–12 / 6–10 | 16 / 8–13 |
| Explosions small / medium / large / boss | 16 / 32 / 32 upscaled / — | 24 / 44 / 72 / 128 native, 8 / 10 / 12 / 16 frames |

#### Visual review checklist

Use these 14 criteria from the v0.8 review to compare captures. The [current enforcement map](rendering.md#410-technical-envelope--enforcement-map) identifies automated limits and tests. The original size targets below are historical.

**Measure captured frames**

1. On mixed land, check p05 V ≤ 0.15 and p95 V ≥ 0.75. Bright biomes should have ≥ 20% of pixels above V 0.6. For open sea use water S ≥ 0.65 instead.
2. Check terrain mean S ≥ 0.45 outside industrial stages.
3. On mixed land, check macro σV ≥ 0.18 and macro/micro ≥ 1.5.
4. Count ≤ 48 authored background colours per stage and ≤ 512 distinct colours per frame before optional lighting.
5. Compare player hull width with 11.5–14.5% of the field and the smallest enemy with 20 px minimum.
6. Check solo player-fire cores for alpha ≥ 0.90, centre V ≥ 0.95 and no holes.
7. Measure the magenta bullet body against both terrain and opaque player fire in all five vision modes. Exclude the white core and dark rim, which can mask poor separation in a luminance test.
8. Check sparks, reticles, pickups and other sprites for the reserved hue or a matching bullet size and shape.
9. Compare each viewport with the [presentation policy](rendering.md#41-playfield-backbuffer-scale-modes--presentation-policy).

**Review each stage with the owner and a visual reviewer**

10. Compare side by side with local reference captures. Score vibrancy, silhouettes, terrain craft and weapon punch at least 4/5 each.
11. Check that the eye finds bullets first, then the player, enemies and terrain.
12. Check colour harmony against the terrain and consistency with the [art rules](rendering.md#49-palette-law--art-bible-rules).
13. Inspect filmstrips of player banking, turret sweep, explosion and surf loops plus a three-second scroll for stutter and shimmer.
14. Time bullet detection during 2P Lv 6 flamethrower fire and a 72 px blast over bright sand and snow. Bullets should be immediately visible, including in deuteranopia mode.

#### Provenance and release review

The [v0.8 provenance record](../archive/plans/IMPLEMENTATION_PLAN_V0.8.md) limits PixelLab v2 production art to static organic terrain kits, Wang corners, landmarks and title coast/smoke base plates. Reference captures stayed local for side-by-side review. No *Fire Shark* frames or references went into prompts or image-to-image generation. Raw results stayed in ignored caches. The cleanup steps above and `tools/uiart/build_title_art.mjs` produced the palette-locked, hash-pinned assets.

The later [P10 probe](../archive/plans/pixellab-p10-probe-verdict.md) rejected generated multi-frame units. The tested eight-direction tool lacked a 90° overhead view and a 16-direction mode. Rotation changed silhouettes and turret alignment. Only a static north-facing base passed conditionally. Use Track L or S for directional frames.

**Before any public release, obtain and record trademark clearance for “Fire Sharker”.** Clearance remains open in the provenance record. Confirm static-only PixelLab use and sign off the art on real Android and iOS touch devices and Steam Deck/gamepad hardware. Record those results and the live Cloudflare relay flight in the [external release checklist](../verification.md#external-release-checklist).

### 4.12 How to Add Content (Stages, Units, Bosses, Landmarks)
* **Add a stage:**
  1. Author `assets/palettes/<stage>.json` (`shared.black` + terrain ramps, ≤ 48 colours; 12-colour `sea` ramp or 20-colour lagoon ramp) and, if organic, generate/clean `assets/tiles/<stage>/kit.{png,json}` via `tools/artgen/` (`pixellab.mjs` + `clean.mjs`).
  2. Copy `tools/tilegen/stage/configs/_template.mjs` (Classic) or follow `tools/tilegen/stage/configs/core_s2.mjs` (`mode = 'core'`, Core chunk maps) to create `tools/tilegen/stage/configs/<stage>.mjs`.
  3. Build the stage with `node tools/tilegen/stage/build.mjs <stage>`, which writes the tileset and map. Then verify determinism with the same command plus `--check`, which never writes (see [tools/tilegen/README.md](../../tools/tilegen/README.md)).
  4. Register the kit in `src/render/terrain/stageTiles/registry.ts` (`BUILTIN_KITS`), add hash & blit checks in `tests/render/stageTiles.test.ts` or `tests/render/coreStageTiles.test.ts`, and capture in game with `pnpm gfx:capture`.
* **Add a unit:**
  1. Pick Track L (`tools/spritegen/`, see [tools/spritegen/README.md](../../tools/spritegen/README.md), examples `units/tank.ts` + `buildS2Ground.ts`) for ≥ 40 px / turreted units, or Track S (`tools/pixelmask/`, examples `s2-small/*.pm` + `compile-s2-small.mjs`) for ≤ 36 px units, using `assets/palettes/units.json`.
  2. Emit `assets/sprites/<pack>/{sheet.png,manifest.json}` (`version: 1`) with `replaces`, `wreckOf`, and `dirSets` (8, 9, or 16 frames), add `<pack>` to `assets/sprites/packs.json`, and add any non-manifest geometry (turret rings, wakes, pulse/bank/prop loops, `muzzleSockets`) to `V8_UNIT_RIGS` in `src/render/sprites/v8Packs.ts`.
  3. Add art-bible & hash pins under `tests/render/`, and re-run `node tools/simsize/enemyHitGeometry.mjs` (if an enemy's measured opaque bounds change past tolerance, regenerating `src/content/enemyHitGeometry.ts` changes `CONTENT_HASH` and requires a coordinated sim re-freeze).
* **Add a boss:**
  1. Build a Track L boss pack (`tools/spritegen/buildCoreS1Boss.ts` or `buildC4Boss.ts` as examples) and register it in `assets/sprites/packs.json`.
  2. Wire its `BossVisualSpec` and optional render-only `overlay(state, out)` hook under `src/render/bossVisualsCore/` or `src/render/bossVisualsClassic/` and `src/render/bossVisuals.ts`.
  3. Add the boss to `PACKS` and test its rig in the matching suite under `tests/render/` (`artBibleClassicBosses.test.ts`, `artBibleCoreBosses.test.ts` for Core S1–S6, or `artBibleCoreS7toS10Bosses.test.ts`).
* **Add a landmark:**
  1. Author or generate 1× landmark sprites locked to the stage palette, then run the unified 45° SE shadow pass (`tools/artgen/landmarkShadow.mjs`, `#0b0d1a @ 150`; see `tools/artgen/build_s2_landmarks.mjs` for an example) and emit `assets/sprites/<stage>-landmarks/{landmarks.png,manifest.json}`.
  2. Register the pack in `assets/sprites/packs.json` and the stage's `landmarks` block in `src/render/terrain/stageTiles/registry.ts`, place `v8_landmark_<type>` anchors in the stage's `tools/tilegen/stage/configs/<stage>.mjs`, and pin the hashes in `stageTiles.test.ts` / `coreStageTiles.test.ts`.
