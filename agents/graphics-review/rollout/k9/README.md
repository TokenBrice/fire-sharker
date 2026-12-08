# k9: Classic Stage 9 "Glacier Pipe" terrain kit and landmarks (assets only)

Rebuild everything with `node tools/artgen/stages/classic_s9.mjs build --evidence`. The build is deterministic given the gitignored PixelLab cache `agents/graphics-review/phase1/p1c/raw/k9_*`.

## Deliverables

| path | contents |
|---|---|
| `assets/palettes/classic_s9.json` | 3 terrain sub-palettes plus shared black: water 10, ice 12 (snow S0-S5, bare ice I0-I5), ground 10 (rock R0-R4, concrete C0-C4). Structures: pipe 6, steel 5, hull 4. |
| `assets/tiles/classic_s9/kit.png` + `kit.json` | 245 entries in the pilot-p index format (details below) |
| `assets/sprites/classic_s9-landmarks/` | manifest v1 + `landmarks.png`, 9 sprites `v8p_lm_s9_*` |
| `tools/artgen/stages/classic_s9.mjs` | the `gen` step (budgeted PixelLab jobs) and the `build` step (clean-up, coded geometry, packing, evidence) |
| `tests/render/kitClassicS9.test.ts` | palette rules, kit schema and completeness, palette lock, landmark rules, pinned hashes |

### Kit contents (`kit.json`)

All entries are 16 px tiles unless noted.

- **Snow:** 6 base tiles. Four come from the pure corners of the Wang sets; two are calmed copies.
- **Bare ice:** 3 base tiles.
- **Rock:** 1 base tile.
- **Concrete:** 4 tiles. One is the flattened Wang slab; three are coded stain, track and drift variants.
- **Wang corner sets:** 4 sets of 16 masks each.
  - snow/bare ice
  - snow/rock
  - fjord water/snow, with a 1 px bright ice-edge line and an SH under-line plus a 2 px SH shadow on the lower-right
  - concrete/snow, with drifted snow
- **Blocks:** 3 sastrugi blocks and 4 crevasse blocks, each 3x3 or 2x2 tiles. Their edges fade into the plain body, so they drop into a field of base tiles without seams.
- **Fjord weave:** a 48 px pattern of 3x3 tiles in 4 frames, plus a dark variant. The geometry is Stage 2's weave A on a slate-teal ramp.
- **Pipelines:** 19 pieces each on snow, on concrete, and as an overlay with a translucent shadow:
  - straight
  - 4 elbows and 4 tees
  - cross
  - 4 caps
  - trestle and valve variants
- **Walkways:** 6 steel walkway tiles.
- **Ice floes:** 6 decals with alpha, at 32 px and 16 px.

## PixelLab: 105 of 105 generations

Every call was preceded by a balance check. The shared pool went from 436 to 201 during this task, from all agents combined. No USD credit was used.

| job | calls | gens | used for |
|---|---|---|---|
| Wang sets (`create-tileset` pro) | 4 | 60 | All 4 sets, linked through a palette-locked snow reference tile |
| Sastrugi patch, 64 px | 1 | 10 | 3 sastrugi blocks |
| Crevasse patch, 64 px | 1 | 10 | 4 crevasse blocks and 2 bare-ice variants |
| Icebreaker | 1 | 10 | `v8p_lm_s9_icebreaker` |
| Nunatak | 1 | 10 | `v8p_lm_s9_nunatak` |
| Supply huts (pixen) | 5 | 5 | Rejected: oblique view, unreadable. The huts were coded instead. |

The coded parts are pipelines, walkways, concrete variants, weave, floes, silos (2), pump station, derrick, mast/weather station, huts and the wrecked snowcat. They are drawn by a small height-field painter with one key light at the top-left. Hard shadows are extruded per pixel height to the lower-right; wires cast only their projected line. A selective `#0b0d1a` outline sits on the lower-right rim.

## Shot readability: what I chose

I shifted the bare ice to a cooler blue: hue 205-222 against hue 177 for the aqua shot, at mid value (I4 `#7eaad0`, V 0.82). Its crevasses are dark sapphire. I did not use darker ice shadows under the shots.

The aqua shot reads on every material because of its dark `#0b0d1a` rim plus its saturation (S 0.97 against at most 0.39 for ice and 0.09 for snow). Bright-on-bright hue distance is low on the palest snow tones: OKLab ΔE×100 is 12.5-17 against `#b6d1e5`, `#c9d7de` and `#eae9de`. The rim keeps the shot clearly separated in `mock-*-3x-vs-stage2.png`.

The magenta bullet's lowest ΔE×100 against any terrain colour is 27.5, against the I3 ice `#4a7fb8`. The full table is in `readability.md`.

## Look-and-fix rounds (judged at 1x and 3x beside the Stage 2 final frames)

1. **Round 1.**
   - The snow streaks read as wallpaper. Fix: calm variants, with streak tiles only in low-frequency clusters.
   - The bare ice had light squares. Fix: remapped the frost tone to the body.
   - Trestles were invisible. Fix: dark steel.
   - The mast, derrick, huts and snowcat were weak. Fix: redrawn. The PixelLab huts were dropped.
   - The coded landmarks were over 16 colours. Fix: reduced ramps.
2. **Round 2.**
   - The mast's guy-wire shadows filled triangles. Fix: thin shadows.
   - The white shelf band was too wide. Fix: bright line on the 1 px rim only.
   - The rock was loose gravel. Fix: closing pass.
   - The concrete had repeated marks. Fix: flattened slab, coded variants weighted 64/12/14/10.
3. **Round 3.**
   - Sastrugi blocks showed square outlines. Fix: irregular round feather.
   - Translucent shadows were darkened when packed. Fix: blit bug.
   - The snow lit crest was V 0.922. Fix: lowered to V 0.918.

## Honest gaps

- **Rock.** The snow/rock Wang set is still a scree of boulders rather than a bold dark mass. The nunatak landmark carries the "exposed dark rock" read. This is the weakest kit family.
- **Coastline.** The fjord coast shows the 45° Wang stair-step at 1x. The Stage 2 runtime fixed this with a stage-raster smoothing pass, which is the runtime task's job here.
- **Metrics.** Snow frames are bright by design. The ice-shelf and pad mocks have p05 V 0.35-0.40 and macro/micro 1.25-1.29, below the mixed-land gate of 0.15 and 1.5. The fjord mock passes (p05 0.15, macro/micro 3.4).
- **Water pixels.** Wang water pixels carry a tile-local weave window. The runtime should resample D0-D5 from the world-space weave and keep SH.

## Files

| file | contents |
|---|---|
| `mocks-1x-vs-stage2.png` | Stage 2 land frame, the 3 mocks (ice shelf with pipelines, fjord edge with floes, industrial pad) with shots, bullets and a pickup, then the Stage 2 sea frame |
| `mocks-1x-terrain-only.png` | the 3 mocks without sprites |
| `mock-*-3x-vs-stage2.png` | the same crop size at 3x, Stage 2 on the left |
| `kit-1x.png`, `kit-3x.png` | kit sheet |
| `landmarks-on-snow-{1x,3x}.png` | landmarks over snow |
| `readability.md` | ΔE table and screen metrics |
