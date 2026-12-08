# k6: Classic Stage 6 "Dunes Maze" terrain kit (assets only)

Regenerate all of this with `node tools/artgen/stages/classic_s6.mjs build && node tools/artgen/stages/classic_s6.mjs evidence`
(deterministic given the gitignored PixelLab raw cache, keys `k6_*`).

## Files
- `mocks-1x.png`: the approved Stage 2 in-game frame, then the open dunes, maze (rampart ring + sunken court) and oasis mocks,
  plus the trench-only wall style. Sample magenta bullets and aqua shots are composited on every mock. `mocks-terrain-only-1x.png` is the same without fire.
- `mock-{dunes,maze,oasis}-3x-vs-s2.png`: each mock at 3x beside the Stage 2 frame at 3x.
- `kit-3x.png`: the whole kit sheet (294 tiles). `dunes-on-sand-2x.png`: the 8 crescent stamps. `landmarks-on-sand-{1x,4x}.png`: the 8 set-pieces.
- `palette-bullets-3x.png`: a bullet and a shot on every palette colour. `metrics.json`: `tools/gfx/metrics.mjs` on the terrain-only mocks.

## Look-and-fix rounds
1. First pass. The big wall regions read as flat grey concrete plazas (rampart) or black pits (trench). The dune stamps barely showed
   because their lit face used the base sand colour. The rocky reg was near-black and noisy, and the wadi was a thin dotted line.
2. Thick wall masses became a 16 px raised rampart ring around a sunken charcoal court: a second Wang layer inside all-wall
   tiles, 15 court tiles. The sand base moved one ramp step down (D5 to D4), so dune lit faces (D5/D6) and crests (D7) read as forms.
   Slip faces got wider. Reg black was lifted. In the 3x check the drifts looked like outlined glyphs, so they were redrawn as filled mounds.
   The hard-pan read as fish scales, so its highlight was flattened. The rampart-top slab grid now follows the wall direction.
3. Court floors lifted from near-black to charcoal plates with drains. The watchtower was tan on tan, so it was stepped down to darker sandstone.
   The coded wreck was redrawn: a larger airframe with its nose in a shaded mound. The palm well moved off the grass (green on green).

## Metrics (terrain only)
| mock | mean S | p05 V | p95 V | macro σV | macro/micro |
|---|---|---|---|---|---|
| dunes | 0.50 | 0.24 | 0.89 | 0.150 | 2.28 |
| maze | 0.36 | 0.16 | 0.85 | 0.221 | 1.73 |
| oasis | 0.55 | 0.24 | 0.85 | 0.182 | 2.57 |

The open-dunes screen misses the mixed-land gates (macro σV 0.150 < 0.18, p05 V 0.24 > 0.15). That is expected for a
screen of almost nothing but calm sand: the contrast there comes from the dune slip faces and the reg shelf.
In game it sits next to maze sections that pass.

## PixelLab
105 / 105 generations used (one 64 px dune-patch sheet, five `create-tileset` pro Wang sets linked by a sand reference tile,
two 48 px landmark sheets). Zero USD credit touched. The wreck and the radar bastion are coded.
