# r1a: Classic Stage 2 water redesign and land value pass (`?v8art=1`)

## What changed

### Sea is now position-dependent codes, not tiles

Tiles carry sea codes (`>= 200`, see `src/render/terrain/pilotS2/geometry.ts`), and each one resolves per pixel:
- either to a palette colour through a 4-frame lookup table,
- or to a world-space weave pattern zone: 48 px repeat, 4 hashed interchangeable blocks, 4 frames.

Zones: deep, dark patch, shelf, deep shadow, shelf shadow, reef, foam edge, foam fringe.

The strip paints the sea at frame 0. `PilotS2Overlay` keeps one logical-resolution water buffer (272 × 376):
- On scroll it shifts the buffer and paints only the new rows.
- When the weave frame (10 ticks) or the glint step (14 ticks) changes, it repaints the buffer in full.
- Land pixels stay transparent.

Animated tile frames are gone. The tileset holds 1173 static tiles, and the RAM metric is 1.50 MB of the 2 MB cap.

### Weave (candidate A, coded)

Steep "\" strands on a sheared 6 px lattice, built as follows:
- Each strand has lit 2 px dashes, 6-7 rows long, with a dark trough on the lower-right.
- Neighbouring columns are offset by half a period, so lit and dark dashes interlock like a basket weave.
- Crest ticks are 2 px (D4, occasionally D5) and slide 0/1/2/1 px down their dash across the 4 frames.

Values: darkest D0 V 0.21, body 0.28-0.36, strand 0.45, crest 0.58, glint 0.80.

Mid-sea V distribution compared with the reference crop:

| | mean | p05 | p50 | p95 |
|---|---|---|---|---|
| ours | 0.30 | 0.21 | 0.28 | 0.45 |
| reference | 0.28 | 0.16 | 0.28 | 0.43 |

### Coast pass (`tools/tilegen/s2/sea.mjs`)

This pass runs on the whole-stage raster.
- **Waterline smoothing.** The signed distance is box-blurred to remove the 45° stair steps left by the Wang tiles. It is locked at semantic centres and never flips pixels within 3 px of a quay.
- **Shelf.** A 19-31 px turquoise shelf follows every beach, scaled down around small islands. Its boundary to deep water is dithered over a 2 px band only.
- **Foam.** A scalloped band: union of discs on 9 px anchors along the coast. It has a white core, a soft edge, two dither fringes and a D3 under-line, and it laps 2 px over 4 frames.
- **Wet sand.** A 3 px darker band on the land side of the waterline.
- **Open sea.** Large dark deep patches and a rare reef shoal. Both are kept only when larger than 1600-2400 px, and their edges are dithered within 1.5 px.
- **Quays.** They keep the 5 px hard shadow, now in the shadow zone, plus an animated lap line.
- **Glints.** Sparse sun glints, one cell in six of 40 px, on a slow 8-step twinkle with 4 lit steps. They appear on open water only.

### Land

- **Palette.** The grass moves cooler and deeper: body #3d8645, previously #4a9c42. The forest ramp is darker: D0 #071d10.
- **Grass.** Tufts survive only in low-frequency clusters.
- **Forest.** Canopy rims are lit (V3) where they face up-left and dark (V0) where they face down-right. Each forest casts a 3 px hard drop shadow onto the grass to its lower-right.
- **Concrete.** Slightly darker, with low-contrast G11 stains and tyre-mark pairs. It also gets two helipad rings with an "H" on the most open aprons, and one hazard-hatched apron stretch.

## Candidates (`candidates-A-B-C-3x.png`, in game at mid, same crop)

- **A, coded weave: chosen.** A regular, dense, directional surface with no seams. It is the closest to the reference's value distribution and stays calm under sprites.
- **B, PixelLab texture: rejected.** Source is `r1a_sea_weave_v1/raw_0`, made 48-periodic by min-cut quilting and rank-locked to the deep ramp. The PixelLab output is not periodic, so the row seams remain visible as horizontal tears every 48 px. Its strokes are also large-scale and busy, which reads as torn cloth rather than water.
- **C, hybrid: rejected.** The A weave plus crest slivers extracted from `r1a_crest_shapes_v1`. The slivers read as scattered scratches, which is the confetti problem again.

PixelLab spend was 30 of the 110-generation budget, all cached under the gitignored raw dir.

## Rounds against the reference (3x, same crop)

1. A1 against the reference showed three gaps: thin continuous lines that looked like rain, tiny ticks, and too little dark coverage. Fix: basket-weave offsets, 2 px ticks, more D0.
2. The basket weave was in, but the surface read as corduroy and was slightly too light. Fix: shorter interlocking dashes, wider troughs.
3. Measured stats showed the lower quartile too light (0.28 against 0.22). Fix: more D0 in the troughs.
4. Coast:
   - The foam was thin and pale, with no scallop. Fix: white core plus anchor bulges.
   - The waterline had a 45° stair step. Fix: smoothing.
   - The shelf read as a flat lagoon. Fix: woven shelf, darker H ramp.
5. Open sea:
   - The puddle-sized reefs were removed with the component filter.
   - The dark patches were made sparser.
   - Small islands got proportional shelves, so there are no round lagoon discs.

## Readability

Minimum OKLab ΔE×100 against the new sea tones:

| colour | ΔE |
|---|---|
| player aqua shot core | 34 |
| magenta enemy bullet | 35 |
| FX foam | 35 |
| FX splash body (#1f4aa8) | 9.5; it was 0, identical to the old sea |
| navy-grey ship hull | 7-15 against the D0-D3 body; it was 7.5-12 |

The ship hull separates mainly by value: L 0.49-0.56 against a sea at L 0.27-0.40.

Not fixed because I don't own these:
- The ship's shadow-side tones (#2d425f) sit close to the sea, at ΔE 4.9.
- The FX oil slick (#102042) nearly vanishes (ΔE 2.9).
- Aircraft cast shadows are dark navy, so they are now faint on the dark sea.

## Shimmer

`filmstrip-scroll-16f-*.png` holds 16 frames 4 ticks apart while scrolling at 1 px per tick. After scroll alignment, a sprite-free crop changes 0 % of its pixels between steps and 1.8-2.0 % on weave-frame steps. Only the crest ticks and glints change, so the sea does not shimmer.

## Files

| file | contents |
|---|---|
| `before-ingame-start-mid-late-1x.png`, `after-ingame-start-mid-late-boss-1x.png` | in game, before and after |
| `sea-before-after-3x.png` | sea, before and after |
| `land-before-after-3x.png` | land, before and after |
| `harbour-before-after-3x.png` | harbour, before and after |
| `candidates-A-B-C-3x.png` | the three water candidates |
| `filmstrip-scroll-16f-1x.png`, `filmstrip-scroll-16f-2x.png` | the scroll filmstrip, full frame and crop |
| `stage-1x.png` | full stage, start at the bottom of the left column; assembler render, frame 0, glints on |
