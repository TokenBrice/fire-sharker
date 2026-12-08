# v0.8 Stage 2 terrain, task s2a: PixelLab tileset and landmarks (`?v8art=1`)

The final Classic Stage 2 terrain (owner decision G1) is assembled deterministically by `node tools/tilegen/s2/assemble.mjs [--preview dir]`.

**Organic materials and transitions** come from the cleaned PixelLab set `assets/tiles/pilot-p`:
- deep sea, surf/coast, sand, grass, forest canopy and dirt
- the Wang corner sets sea|sand, sand|grass, grass|forest and grass|dirt

**Exact geometry** is coded in `tools/tilegen/s2/coded.mjs`:
- asphalt runway with edge line, centre dashes and threshold keys
- concrete slabs
- kerbed concrete on grass
- the quay wall, which has a lit lip, a wall face, a 5 px hard cast shadow on the water and an animated lap line

Every tile is locked to `assets/palettes/classic_s2.json`.

**Outputs:**
- `assets/tiles/classic_s2/tileset.{png,json}`: 260 tiles, 33 of them animated with 4 frames each; 266 KB decoded.
- `assets/maps/classic_s2.json`: a 17-column dual-grid map plus 10 landmark placements.
- `assets/sprites/pilot-landmarks/{manifest.json,landmarks.png}`: 8 decorative set-pieces built by `tools/artgen/build_s2_landmarks.mjs`, each with a baked hard shadow.

PixelLab spend for s2a is **75 generations**: 6 landmark batches of 10, plus 15 for one canopy tileset that was rejected. All of it came from the subscription; USD credit was not touched.

## How the visual map is built
1. The 20×256 semantic grid is resampled onto a 16 px vertex lattice and smoothed with a disc mode.
2. Visual materials are then derived:
   - a beach belt;
   - stone quays in the harbour;
   - meadow glades in big forests (value noise);
   - sparse copses;
   - pale sand and dirt clearings;
   - in the harbour, a runway, aprons, concrete lots and tree clumps.
3. The allowed-pair graph keeps every tile to one Wang set. It contains no triangles.
4. Pinning (nearest vertex, then a notch patch) keeps **100% of semantic cell centres** in their water/solid class, with 99.5% area agreement. This is tested.

## Metrics: in game, 270×360 backbuffer, `pnpm gfx:metrics`
| frame | mean S | V p05 | V p95 | macro σV | micro σV | macro/micro |
|---|---|---|---|---|---|---|
| start, flag off | 0.39 | 0.19 | 0.45 | 0.072 | 0.076 | 0.95 |
| start, p1d coded tiles | 0.59 | 0.13 | 0.85 | 0.200 | – | 1.56 |
| **start, s2a** | **0.56** | 0.16 | **0.87** | 0.151 | 0.124 | 1.22 |
| mid (open sea), s2a | 0.80 | 0.54 | 0.85 | 0.042 | 0.109 | 0.39 |
| late, flag off | 0.17 | 0.16 | 0.41 | 0.065 | 0.077 | 0.84 |
| late, p1d coded tiles | 0.47 | 0.11 | 0.82 | 0.190 | – | 1.52 |
| **late (harbour), s2a** | 0.37 | 0.25 | **0.76** | 0.125 | 0.108 | 1.16 |
| mock_diorama_3x (reference) | 0.59 | 0.16 | 0.87 | 0.144 | 0.142 | 1.02 |

Terrain-only windows of the 1x stage render (scroll offset, no sprites, bullets or FX):

| offset | 0 | 157 | 600 | 1000 (forest) | 1300 | 2800 | 3207 | 3500 |
|---|---|---|---|---|---|---|---|---|
| macro/micro | 1.76 | 1.54 | 2.18 | 1.54 | 1.60 | 2.07 | 1.49 | 1.44 |
| macro σV | 0.187 | 0.162 | 0.205 | 0.171 | 0.177 | 0.161 | 0.132 | 0.109 |

**Honest read**

The terrain is calmer than p1d: big masses, a forest that reads as one dark mass, foam-edged curved coasts and legible concrete. Every mixed-land terrain window except the harbour meets macro/micro ≥1.5.

In game, though, two things pull the numbers down:
- Shots, enemies and FX add micro contrast.
- The grass was moved to a deeper, cooler green on request (from p1d's lime #8fd05a to #4a9c42), which costs macro contrast against the canopy.

As a result, macro σV is 0.15 at start and 0.13 late, below the 0.18 target. Macro/micro is above the mock's 1.02 but below p1d's lime-grass 1.5.

The harbour is the weakest frame. It is mostly grey concrete, so mean S is 0.37, below the 0.45 target. Cyan shots and magenta bullets stay clear on every material.

## Files
| file | what |
|---|---|
| `ingame-{start,mid,late}-off-p1d-s2a.png` | flag off, Phase 1 coded tiles (p1d) and s2a side by side, 1x at 2x |
| `vs-mock-start-late.png` | the mock diorama, then s2a start and late in game (2x) |
| `stage-1x.png` | the whole stage at 1x in 4 columns (start at the bottom of the left column), with landmarks; this is the assembler render of the same tile and map data |
| `filmstrip-late-12f.png` | 12 frames 4 ticks apart (top-right of the late frame): whole-px scroll, quay lap line |
| `tileset-1x.png`, `tileset-4x.png` | the tileset sheet |
| `terrain-4x-*.png` | meadow clearings, forest glades, coast surf, harbour quay |
| `landmarks-on-terrain-1x.png`, `landmarks-on-terrain-4x-{a,b}.png` | each placed set-piece on its map cell |

## Look-and-fix passes
1. **Sea and coast.** Merged ramp steps and thinned short wave strokes, which removed shimmer. Surf frames now soften and spread by 1 px.
2. **Grass, three passes.**
   - Moved to a deeper, cooler green.
   - Mapped the meadow of the grass|forest Wang set to grass, which removed light patches.
   - Replaced dirt clearings with pale sand clearings (V p95 went from 0.61 to 0.87).
3. **Forest, four passes.**
   - Built a 7→4 tone map.
   - Added a majority pass.
   - Added value-noise glades, because the 2×2 block glades read as square holes.
   - Darkened the crowns; the forest-window ratio went from 0.95 to 1.54.
4. **Harbour, three passes.**
   - Tan brick paving was first replaced with tan stone. That stone read as sand, so it became pale grey concrete.
   - Narrowed the aprons.
   - Added tree clumps to the grass lots.
5. **Landmarks.**
   - Yellow is painted out.
   - Cast shadows went from 6 px to 4 px on low structures.
   - The hangar was dropped as an enemy look-alike.
   - The placement window was tightened to 360 px so set-pieces appear about once a screen.
