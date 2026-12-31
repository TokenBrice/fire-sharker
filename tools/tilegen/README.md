# tools/tilegen — stage tile terrain (plan §5.3, G1)

Deterministic Node ESM. One config module per stage → `assets/tiles/<stage>/tileset.{png,json}` + `assets/maps/<stage>.json`,
drawn at runtime by `src/render/terrain/stageTiles/` (the legacy procedural terrain path and `?v8art=0` opt-out were removed in Phase 6). Classic Stage 2 is the first config and the style reference.
```
node tools/tilegen/stage/build.mjs <stage> [--check] [--preview <dir>] [--frame 0-3] [--weave A|B|C]
node tools/tilegen/stage/build.mjs classic_s2 --check     # must print "identical" x3; writes nothing
node tools/tilegen/stage/seaRamps.mjs <dir>               # the woven sea in each preset tone ramp
node tools/tilegen/stage/smoke.mjs <stage> <ramp> --preview <dir>   # template config on a synthetic kit
```
`--check` compares the tileset JSON and the map JSON byte for byte. It compares the PNG by decoded pixels (`pngPixelsEqual`), so a different zlib
encoding of the same image still passes. **`--preview` is not a dry run:** without `--check` it also overwrites `assets/tiles/<stage>/tileset.{png,json}`
and `assets/maps/<stage>.json`. With `--check` the build exits before writing anything, previews included.

Pipeline (`stage/assemble.mjs`): palette → kit tiles locked to it (`kit.mjs`) → tile library (bases, Wang corner sets, coded
extras) → semantic grid (`classicTilemaps.ts`) smoothed onto the 16 px vertex lattice → derived materials + repair
(`lattice.mjs`) → tile selection → pinning (every semantic cell centre keeps its water/solid class, 100%) → landmarks
(`landmarks.mjs`) → woven sea + coast pass (`sea.mjs`) → land pass (`land.mjs`) → dedupe into 16×16 tiles → encode.

## Inputs a stage brings
- `assets/palettes/<stage>.json`: `shared.black` + terrain ramps (dark → light, ≤ 15 each). Tile codes follow the config's
  `palette.order`. The `sea` ramp holds 12 colours in `SEA_ROLES` order: SH, D0–D3 weave, D4 crest, D5 glint, H0–H2 shelf, F0–F1 foam
  (presets in `stage/seaRamps.mjs`: harbour navy = Stage 2, tropical turquoise, arctic slate). Keep it dark and saturated.
- `assets/tiles/<stage>/kit.{png,json}`: cleaned PixelLab tiles, same index format as `assets/tiles/pilot-p/classic_s2.json`
  (`tiles[]`: `id, x, y, w:16, h:16, material, variant, kind: base|transition, transitionPair: '<lower>_<upper>', maskBits`
  with NW=1 NE=2 SW=4 SE=8, set = upper). Colours must be exact palette colours (or set `kit.nearest: true`). Sea pixels
  of any sea-ramp colour become plain water; the woven sea repaints all water. A dry stage (no sea tile codes) ships an empty
  `sea.patterns`; the runtime rejects an empty one on any stage that has sea codes.
- `assets/sprites/<stage>-landmarks/` (manifest v1, top-left anchored, baked shadow alpha < 255) — optional.

## NB3 biome overlays
Most stages texture their land or sea from committed 1× sources, `assets/tiles/sources/nb3_*.png`. The stage configs load them during
`build.mjs` (`nb3_biome_tiles.mjs`, `nb3_classic_biomes_build.mjs`, `nb3_sea_build.mjs`), so tiles have no separate apply step, unlike sprite packs.
To change a texture, update its source first, then rebuild every stage whose config loads it:
```
node tools/tilegen/stage/nb3_core_biomes_build.mjs --check      # also nb3_classic_biomes_build.mjs, nb3_sea_build.mjs (offline)
node tools/tilegen/stage/build.mjs <stage>                      # bakes the sources into the tileset and map
node tools/tilegen/stage/build.mjs <stage> --check
```
`--generate` on those three scripts calls the online NB3 API (`GEMINI_API_KEY_FILE`) and replaces the sources.

## Config format (`stage/configs/<stage>.mjs`)
Exports `stage`, `palette: { file, order }`, `materials: [names]` (lattice ids = index) and `define({ P })` returning:
| key | meaning |
|---|---|
| `water` | `{ material, roles (rolesFromRamp(P.ramps.sea)), weave, beach: { isSand, fill, wet: [near, far] }, hardEdgeTiles?, coast?, lapLevel?, glint? }` |
| `semantic` | `{ classOf(kind) → class, defaultClass }`: semantic kinds → smoothing classes (water kinds 0/1 are fixed) |
| `material(ctx)` | land vertex material; `ctx = { i, j, k, wd }` (wd: vertex distance to water, 1–2, 9 = none). Helpers in `lattice.mjs`: `glade`, `copse`, `clearing`, `beachRag` |
| `repair(a, b)` | new material for vertex `a` sharing a tile with `b` and no Wang set (never across water/land) |
| `bases(kit)` | `{ [material]: [[name, codes], ...] }` — kit tiles (`kit.tile(id)`, `kit.bases(material)`) or coded tiles |
| `transitions` | `[{ lo, up, name, make(mask, kit) }]` — Wang sets (`kit.wang(pair, mask)`) or coded (`coded.mjs`) |
| `pickBase`, `extras`, `tileAt` | optional variant choice / extra named tiles / per-cell override (Stage 2: runway markings) |
| `landPass(r, W, H, ctx)` | optional raster pass after the sea: `canopyAndMeadow` (rims, hard drop shadows), `pavedDecals` |
| `landmarks` | `{ pack, spritePrefix, rules: { type: { on: [ids], landRows? } }, spawns: { file, from, to } }` or null |
| `kit` | optional `{ index, image?, lock?, lockCode?, nearest? }` (default `assets/tiles/<stage>/kit.json`, exact match) |
| `meta` | optional `{ generator, sources(weave) }` (Stage 2 pins its legacy provenance strings) |
Stamp layer (`stamps.mjs`, w6): `loadStamps(root, index, P)` reads an RGBA stamp sheet (e.g. `assets/tiles/classic_s6/dunes.json`)
as palette codes; `placeStamps(r, W, H, { pick, cell, jitter, tries, margin, canStamp, avoid })` places them deterministically on the
raster from a config's `landPass` (Classic Stage 6: crescent dunes on open sand, clear of walls and landmarks). Stage 6 also shows a
config with no open water (`water.roles` all on one reserved palette code that no tile uses) and a coded structure pass in `landPass`.
Clean-up helpers for PixelLab tiles (`tileops.mjs`): `makeFlattenSand`, `makeFlattenCanopy`, `regionsTo`. Coded exact
geometry (`coded.mjs`): `concreteSlab`, `asphalt`, `grassTarmac`, `grassConcrete`, `seaQuay`, all taking the stage's paving codes.

## Lagoon sea layers (w3, Classic Stage 3)
`water.layers: lagoonLayers(params)` (`stage/seaLagoon.mjs`) swaps what the sea zones hold and the coast pass, on the same
weave, zones, foam codes and runtime: SHELF = jade lagoon ripple, REEF = coral heads, SHELF_SH = sandbar, DEEP_SH = drop-off
shadow; lagoon shelves round every beach, semantic shallow (kind 1) as lagoon, authored open-water shoals (one under each
sea set-piece, free ones in every long gap, satellite lobes), lit/dark drop-off lips, reefs and sandbars, trench patches,
tide pools for small enclosed water. Roles: a 20-colour ramp (`lagoonRolesFromRamp`, `LAGOON_ROLES`). Landmark rules may
set `sea: true` (wholly on open water, `seaClear` px from land) and the config an `xScore(centreX, type, windowY)`.
Without `layers` the sea is Stage 2's. `tests/tools/tilegenClassic.test.ts` regenerates both stages and compares them with the
committed files: JSON byte for byte, PNG pixel for pixel.

## Add a stage
1. Commit the palette, kit and (optional) landmark pack above. Review the palette sheet first (plan §5.3).
2. `cp tools/tilegen/stage/configs/_template.mjs tools/tilegen/stage/configs/<stage>.mjs`; edit every `EDIT` line: palette
   order, materials, kit material names and `transitionPair`s, the stage's semantic kinds (`classicTilemaps.ts` letters
   a..y = kinds 0..24), derived rules (beach belts, glades, clearings, quays), `landPass` codes, landmark rules.
   Every material pair that can meet inside one tile needs a Wang set, or `repair` must keep them apart.
3. `node tools/tilegen/stage/build.mjs <stage> --preview /tmp/<stage>` (this also writes the stage's tileset and map); judge `stage-full.png` at 1× and 3× beside the
   Stage 2 result; iterate (≥ 3 rounds). The build fails loudly if a semantic centre cannot keep its class.
4. Register the kit in `src/render/terrain/stageTiles/registry.ts` (`BUILTIN_KITS`: `stageJsonLoader(new URL(...))`,
   landmark `spritePrefix`/`imageUrl`/`manifest`, `options` such as `legacyWaterFilter`, `glints`, `seaTicksPerFrame`).
5. Add the stage's row to `STAGES` in `tests/render/stageTiles.test.ts` (hashes, landmark counts, a blit band); run it.
6. Capture with `pnpm gfx:capture -- --stages <id>` and review in game.

## Core sectors (analytic fields, chunk maps — `core_s1`..`core_s10`)
All 10 Core sectors (`core_s1`..`core_s10` → `sec_1`..`sec_10`) have no semantic grid: their terrain is an analytic `BiomeTerrainField` whose segment lengths are decided at runtime by elastic transits. `stage/core.mjs` rasterises the live field into stitched v4 chunk maps sharing one tileset, reusing `sea.mjs`, Wang sets, `landmarks.mjs`, dedupe, and encoding unchanged (`build.mjs` dispatches when `export const mode = 'core'`). Core S2 (`configs/core_s2.mjs`) is the reference.

- **Config exports:** `mode = 'core'`, `stage = 'core_sN'`, `sectorId = 'sec_N_...'`, `palette`, `materials`, `define({ P, root })`. `build.mjs` installs TS path hooks (`@content/*`, `@sim/*`, `@render/*`) so configs import `src/render/terrain/sector*.ts` directly and call `sampleSurfaceAtWorld`. Set `kit: null` for coded-only stages.
- **`core.chunks[]`:** `{ id, rows, loop?, worldOriginY?, smoothR?, sample(x, worldY), checkPoints?, lockPixel?, southSeam?, northSeam?, landmarks? }`. Chunk local `wy ∈ [0, rows*16)` (no 8 px half-tile offset). Every chunk is padded 4 tile rows south/north during coast/land passes (cyclically for `loop: true`, or from seam profiles) and suppresses open-water `darkM`/`reefM` near joins (`seamMargin`), so chunks stitch with zero visible seams. Every `checkPoints` entry + 20-col grid is pinned to 100% water/solid agreement.
- **`core.segments[]`:** one entry per segment `0..7`: `{ filler, fillerMode?: 'world' | 'segment', body?, bodyMode?: 'replace' | 'overlay', seam?, suppressBridges? }`. Use `fillerMode: 'world'` + `bodyMode: 'overlay'` when periodic world-Y features run beneath segment-anchored set-pieces (S2: 105-row `ocean_loop` = 4×420 px bridge cycle + `seg1_atoll`/`seg3_drydock`/`seg5_fortress` overlays); use `seam` + `fillerMode: 'segment'` for cross-section changes (S3, S7 and S9).
- **Runtime:** register the kit in `stageTiles/registry.ts` with `core: true`. `getTerrainFieldForSector` wraps the analytic field in `CoreStageTileField`. Surface and bridge queries use the analytic field and respect `suppressBridges`. The wrapper returns no procedural props from `queryCanopiesInWorldYRange` so they do not overlap the stitched chunks and landmarks drawn by `paintTerraceRows` and `StageTileOverlay`.
- **Verify:** `node tools/tilegen/stage/build.mjs core_sN --check`, pin hashes + 100% spawn/path water/solid agreement test (`tests/render/coreStageTiles.test.ts`), and capture `core-sN` start/mid/late/boss + a 24-frame segment-seam filmstrip.
