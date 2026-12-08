# k3: Classic Stage 3 archipelago terrain kit (assets only, no runtime wiring)

To regenerate everything in order:

`node tools/artgen/stages/classic_s3_kit.mjs`, then `classic_s3_landmarks.mjs`, then `classic_s3_mocks.mjs`

PixelLab jobs are in `classic_s3_pixellab.mjs`. They are cached under the gitignored `agents/graphics-review/phase1/p1c/raw/k3`.

## Deliverables

| path | content |
|---|---|
| `assets/palettes/classic_s3.json` | 43 terrain colours: sea 20 (SH, D0–D5, L0–L4, R0–R3, B0–B1, F0–F1), vegetation 7, ground 16, structures 14. Shared black is #0b0d1a. |
| `tools/artgen/stages/classic_s3_water.mjs` | Coded water style. `S3_WATER_STYLE` holds the parameters, `SEA_ROLES` and `ROLE_HEX` hold the tone ramps. Pattern functions are `deepWeave`, `lagoonRipple`, `reefMotif` and `sandbarMotif`. `buildWaterSheet()` builds the 48 px blocks: 6 zones × 4 variants × 4 frames. `paintWater(kind, W, H, {wy0, frames, salt})` runs the full-raster coast pass. It imports `hash` and `valueNoise` from `tools/tilegen/s2/lattice.mjs` and `distanceField` from `tools/tilegen/s2/sea.mjs`. The weave is re-implemented because S2 `weaveA` is not exported and is tied to the S2 palette. `tools/tilegen` is unchanged. |
| `assets/tiles/classic_s3/kit.{png,json}` | 74 tiles in the pilot-p index format. See the tile list below this table. |
| `assets/tiles/classic_s3/water.{png,json}` | 96 world-space 48 px water blocks, with 10 ticks per frame. |
| `assets/sprites/classic_s3-landmarks/` | Manifest v1 with 10 `v8p_lm_s3_*` decorative set-pieces. Each has a baked hard shadow (black at alpha 150) and uses at most 16 colours. See the piece list below this table. |
| `tests/render/kitClassicS3.test.ts` | 23 tests. See "Tests" below. |

**Kit tiles:**
- Sand: sand ×3, scrub ×2, wet sand.
- Jungle: a 48 px quilted macro block (3×3 tiles, min-cut made periodic) plus a Wang fill.
- Rock, and coral ×2.
- Wang sets of 16 tiles each:
  - lagoon↔sand with surf;
  - sand↔jungle with a baked 3 px shadow lip;
  - sand↔rock with a lip.
- Coded pier planks: vertical, horizontal, and piling end.
- Coded concrete gun-platform tiles: slab, NW and SE edges, turret ring.

**Landmark pieces:**
- From PixelLab, cleaned: stilt_huts, palms_a, palms_b, fishing_boats, beached_wreck.
- Coded: lighthouse_rock, rock_stacks, sea_fort_ruin, radio_mast, jetty.

The deep↔lagoon transition is coded in `paintWater` and has no tiles. It is built from:
- an area-scaled shelf;
- lit and shadow lips (L3 up-left, L0 down-right);
- a 3 px deep shadow band;
- scalloped foam on hashed anchors with a 4-frame lap;
- wet sand.

**Open-ocean interest** comes from:
- domain-warped shoals with a component filter;
- dark trench patches;
- reef heads and sandbars inside the shelves;
- rare glints.

## Evidence

| file | shows |
|---|---|
| `board-s2-vs-s3-1x.png` | The Stage 2 sea frame, then the S3 ocean, coast and lagoon mocks, all at 1×. |
| `mock-{ocean,coast,lagoon}-3x.png` | Each S3 mock at 3×, beside the S2 frame. |
| `terrain-*-1x.png` | Terrain and landmarks only, with no overlay. |
| `water-anim-4f-3x.png`, `water-anim-ocean-4f-3x.png` | 4-frame water drift strips. |
| `kit-3x.png`, `water-blocks-f0-2x.png`, `landmarks-over-terrain-{1x,3x}.png` | Sheets. |

Overlays reuse existing v8 sprites: the player, a gunboat, a pickup and bullets.

## Look-and-fix rounds (5)

1. **Lagoon.** The Voronoi net read as cracked ice. I warped it, then replaced it with sparse pale dashes over a faint net. Only half the nodes wobble, which keeps the per-frame change at or below 12%.
2. **Open ocean.** Shoals came out as pills and squares, and there were too many. Fixed with warped noise, a minimum area of 2600 and a larger cell. Added dark trenches.
3. **Reef and sandbars.** Coral read first as canopy and then as cobbles. Fixed with lobed heads, creases and sand gaps. Sandbars read as worms or ice; fixed with sheared blobs in warm pale colours and a lit rim.
4. **Jungle.** 16 px crops made a brightness patchwork. Replaced them with a quilted 48 px macro block, rank-remapped to fixed tone shares, plus a 1 px seam blend.
5. **Landmarks.**
   - Rock stacks read as bricks or crates; fixed with diagonal fissures.
   - Fort walls were invisible on sand; fixed with a dark overgrown courtyard.
   - Foam rings looked dotted; they are now solid scallops.
   - Moved the jetty and gunboat so they no longer overlap.

## Metrics (`tools/gfx/metrics.mjs`, terrain only)

| frame | mean S | V p05 | V p95 | macro σV | macro/micro |
|---|---|---|---|---|---|
| S3 ocean | 0.88 | 0.17 | 0.60 | 0.076 | 0.64 |
| S3 coast | 0.64 | 0.10 | 0.98 | 0.215 | 1.17 |
| S3 lagoon | 0.60 | 0.10 | 0.98 | 0.212 | 1.14 |
| S2 approved (reference) | sea 0.87 | | | start 0.15 | 1.09–1.15 |

## Bullet-safe palette

Test 7 in §3.3 requires an OKLab ΔE×100 of at least 12 between the enemy bullet body and glow (#ff38d4 / #d41ae8) and every terrain colour. The test checks raw colour, protan/deutan/tritan simulation through the `COLOR_BLIND_MATRICES` display filter, and high_contrast.

A grid search showed that mid-bright cyans at V 0.6–0.85 fail under deuteranopia (down to ΔE 2.2). For comparison, the approved S2 palette scores 5.3–10.8 under deuteranopia.

S3 therefore uses:
- a jade-teal lagoon body at V ~0.5;
- pale accents at V ≥ 0.9;
- a cobalt deep that tops out at #176399.

All checks pass. The cost is that the lagoon is less "postcard turquoise" than a free choice would give.

## PixelLab

- 105 of 105 generations used: 3 Wang tilesets × 15, then 6 image jobs × 10.
- The subscription balance afterwards was 81. No pay-as-you-go USD was used.
- Picks:
  - huts raw_2;
  - palms raw_0 and raw_9;
  - boats raw_0;
  - wreck raw_1;
  - jungle patch raw_1;
  - coral raw_1 and raw_0.
- No reference images were sent other than a self-made sand tile (`ref_sand16.png`).

## Weak spots

- The lagoon is muted because of the CVD constraint above.
- The water side of the lagoon_sand Wang tiles is a placeholder. Runtime should paint water through `paintWater` or `water.png`.
- The jungle macro repeats every 48 px. The Wang-edge jungle texture differs slightly from the macro interior.
- The huts and wreck are drawn in 3/4 view; the coded pieces are top-down.
- Coast and lagoon macro/micro is about 1.15, under the 1.5 gate, though in line with S2.
- Ramp role L4 is unused by the water module.
