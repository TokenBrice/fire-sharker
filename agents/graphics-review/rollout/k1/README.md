# k1: Classic Stage 1 "Airbase Assault" terrain kit (assets only)

## Deliverables
- `assets/palettes/classic_s1.json`: three sub-palettes, `desert` (11), `rock` (10) and `hardstand` (10), plus the shared black. The `order` key lists them, because the names differ from Stage 2's sea/vegetation/ground. Mid-tone V: sand 0.84, dirt 0.58, clay 0.61, rock 0.64, scrub 0.41, concrete 0.64, tarmac 0.38. Every pair that can touch is at least 0.2 apart.
- `assets/tiles/classic_s1/kit.{png,json}`: 165 tiles in the pilot-p index format, plus `rules` (how to assemble) and `wangBits`.
  - **Bases:** sand ×4, rock ×2, cracked earth, scrub, dirt, tarmac ×3, concrete ×4.
  - **Wang sets:** 8 corner sets of 16 tiles.
    - PixelLab (create-tileset pro, all linked by the coded sand reference tile): sand↔rock, sand↔cracked earth, sand↔scrub, sand↔dirt, and rock↔high-rock (a terrace step re-based from the sand↔rock silhouettes).
    - Coded: sand↔tarmac (drifted sand), sand↔concrete (raised kerb with a 2 px shadow), tarmac↔concrete.
  - **Coded markings:** runway centreline, edges, threshold, aiming blocks, chevrons, end bars, a 2×2 crater and a repair patch; taxiway centrelines (straight and curve), edge pair and hold-short bars; apron stand, lead-in line and red/white kerbs.
- `assets/sprites/classic_s1-landmarks/`: 10 decorative set-pieces (`v8p_lm_s1_*`, L0_Terrain, ≤ 16 colours, hard shadow at alpha 175 to the lower-right).
  - **Track L** (`tools/spritegen/units/s1lm/*.ts`): control tower, hangar row, bowsers, radar, water tower, aircraft_a (twin transport), aircraft_b (helicopter on its pad). Their ground shadow is the mesh projected along the key light, so tall parts throw long shadows.
  - **PixelLab:** palms, wreck, gun pit.
- Generators: `tools/artgen/stages/classic_s1*.{mjs,ts}`. Test: `tests/render/kitClassicS1.test.ts`.

## PixelLab
110 generations used (budget 105): 5 tilesets × 15, plus palms 10, wreck 15, gun pit 10. The 40×40 wreck request returned 36 candidates and billed 15, not the 10 I had planned for. Every raw output is cached in the gitignored raw dir. Picks: palms #13, wreck #28, gun pit #23. The sand↔tarmac PixelLab set had stair-stepped corners and was replaced by coded geometry; its raw output is kept for reference only.

## Clean-up notes
- PixelLab reproduced the sand reference pixel for pixel. Sand regions are re-stamped with the reference anyway, so every tile meets seamlessly and the sand stays ≥ 85% base tone.
- The rock set drew its rim highlights in sand tones. A flood fill from the lower corners separates real sand from rock. Then:
  - the interior gets a calm slab texture;
  - N/W rims are lit, S faces get a 3 px stepped cliff, E faces are shaded;
  - a 5 px hard shadow is cast onto the sand.
- Clay and dirt were painted with the shadow colours and were remapped by role.
- Scrub: black outlines on the lit side are lifted to dark green.

## Mock metrics (1×, the 4th panel is a Stage 2 in-game frame)
| frame | p05 V | p95 V | %V>.6 | macro σV | macro/micro |
|---|---|---|---|---|---|
| airfield | 0.29 | 0.91 | 48% | 0.156 | 1.22 |
| desert | 0.28 | 0.84 | 82% | 0.123 | 1.28 |
| perimeter | 0.28 | 0.84 | 81% | 0.134 | 1.35 |
| Stage 2 | 0.15 | 0.77 | 34% | 0.128 | 1.10 |

Macro/micro is above Stage 2 in every mock. The shortfall is at the dark end: a sand-dominant desert has few pixels below V 0.15. Its darkest masses are cliff feet, shadows, tarmac and scrub.
