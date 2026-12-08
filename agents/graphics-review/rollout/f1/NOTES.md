# f1: Stage 2 polish (ships on the woven sea, boss value structure)

Own art only. The in-game captures use `?v8art=1` on port 4235. The translucent pilot is a capture artefact. The "3x" crops come from about 2.8x canvases.

## A. Ships (gunboat, destroyer, heavy cruiser)

**Measured first.** I compared the open sea at 1x (median L 0.13, V 0.28) with the sprites:
- Hull mean luma was already 0.25 to 0.39 above the sea. The failure was the edge.
- The outer ring was `naval_steel` bulwark plus the dark outline. Both are close to the sea's value, so the silhouette dissolved.
- The destroyer's deck was a grey-olive `naval_deck` (#867b64), which reads drab.
- The wrecks went navy/black. The gunboat wreck had 63 % of its pixels within 0.08 L of the sea.

**Fix.** All changes are in the generator sources. Sizes, anchors, ids and frame counts are unchanged.
- **Deck:** new ramp `ship_deck_warm`, a lighter and warmer planking, on the gunboat and destroyer. The destroyer's mean L rose from 0.43 to 0.52.
- **Upper works and turrets:** new ramp `ship_upper_pale`, pale grey.
- **Railing split by light:** `ship_upper_pale` +1 on the sunward edges, shaded steel on the others. This gives a light hull outline on the top-left.
- **Boot stripe:** new ramp `ship_boot_red`, a 1 px red stripe all the way round, just outside the deck line.
- **Bow wave:** new ramp `ship_foam`, a band curling back along the forward flanks. On the shadow side it falls to a mid foam-blue, not to black.
- **Contact shadow:** ship `shadowAlpha` raised from 0.48 to 0.62, which darkens the water shadow to the lower-right.
- **Gunboat deck line:** 5 % narrower and 6 % shorter, so the stripe and foam fit its fixed 24x46 frame. The turret ring stays at (0, 9).
- **Wrecks:** the deck chars one step but keeps its warm colour, and a broken white foam wash rings the hulk. The gunboat wreck is now 24 % near-sea, down from 63 %, and it reads clearly.

Files: `ships-sheet-{before,after}-{1x,3x}.png` (sheet over the real sea, including wrecks), `ships-ingame-before-after-{1x,3x}.png`, `gunboats-ingame-before-after-3x.png`.

## B. Boss `boss_c2_gantry`

Files: `boss-{before,after}-full-mid-near-1x.png`, `boss-{full,near}-before-after-3x.png`, `boss-rounds-before-r1-r2-r3-full-1x.png`, `boss-hull-wreck-before-after-2x.png`.

**Value range.** Hull V (outline excluded) went from p05 0.12, p50 0.22, p95 0.55 to p05 0.12, p50 0.22, p75 0.52, p95 0.73. The plate bevels now reach V 0.93. Darkest recess to brightest plate is 0.61 V (target ≥ 0.45).

**Masses:**
- dark deck recess (`crane_gunmetal` −2, V 0.12–0.22)
- mid wing plates (V 0.52), with 2 px bevels at V 0.73–0.93
- pale core housing (new ramp `crane_plate`: gunmetal one step up plus a near-white top, adding only 1 new colour; the machine now uses 27 of its 32)
- oxide machinery house and legs

**Noise cut:**

| Detail | Before | After |
|---|---|---|
| Rivets | 53 | 5 |
| Grilles | 3 | 1 |
| Pipe runs | 4 runs, 12 clamps | 2 runs, no clamps |
| Hatches | 3 | 1 |
| Bollards | 3 | 0 |
| Ladders | 2 | 0 |
| Stencils | 2 | 1 |
| Roof ribs and vents | 6 | 0 |
| Winch drums | 2 | 1 |

**Shadows:**
- `contrast: 'punchy'` on the hull, so shadows go deeper and edges brighter.
- Plates raised 4 px and the core housing to z 46 (was 36), so the cast shadows between levels are longer.
- Ground shadow offsets (render rig): track (5,6)→(8,10), hull (16,20)→(20,26). The shadow now clears the right tracks and the deck front.

**Rounds:**
- r1: masses and value plan, ground shadow. The housing read as a flat pale slab.
- r2: housing raised for a longer shadow onto the right wing; housing bevels.
- r3: lit bevels on the machinery house and the counterweight.

The wreck still reads as the crushed crane with the fallen boom.

## Honest shortfall

- The left wing sits almost entirely in the boom's and A-frame's cast shadow, so its plate bevels are lost. The value structure there is "dark", not "plate".
- The tracks still carry many cleats.
- The destroyer and the heavy cruiser now share the warm deck and differ mainly in size and layout.
- The cruiser's turrets still use the old `navy_grey`.
