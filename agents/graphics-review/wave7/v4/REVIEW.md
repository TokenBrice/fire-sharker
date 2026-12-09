# Wave 7 v4: independent review of the nine newest stages and the title (`6fc225f`)

**Method.** Built `6fc225f`; captured on port 4620 with `?v8art=1`, seed 7, 1920×1080 (sets `captures/v4-*`, gitignored): C4, C5, C7, C10 and Core 1, 3, 4, 5, 6 at start/mid/late/boss (canvas + page) with the default Fire Shark; mid and boss with Spread, Beam, Seeker and Flame; Classic `at600/1500/2400/3300`; 20-frame mid filmstrips (step 4); a 24-frame hold-fire Core run from segment 0 (step 40, ~960 px, crossing the segment-0/1 seam); hold-fire mid for all 16 stages (metrics); title/flight deck at 1280×720, 1920×1080 and 2560×1440 (4 attract frames each). I read the builders' 1× strips (g4, g5, t7, t10, t1, t3, t4, t5, g6). Judged against `stage2/final`, Classic 3 and the 1990 frames. Coordinates are logical 270×360. The translucent player is the capture artefact. Same scale as v3 (1–5).

Crops: `crop-1-landmarks-vs-enemies.png`, `crop-2-shots-on-materials.png`, `crop-3-geometry-repetition.png`, `crop-4-title-crop.png`.

**Headline.** The nine stages are competent and none is a placeholder, but only C4, C10 and Core 6 reach the C2/C3 bar on structure. Two Core stages are recolours of Classic ones: **Core 5 is C9** (snow, blue crevasse patches, dark rock) and **Core 4 is C6/C4** (orange sand, the same salt crackle v3 asked to delete in C6). Every Core stage is a **vertical-lane corridor**, and Core 3, 4 and 6 are bilaterally mirrored, so the six Core stages share one composition however different their palettes. The title has good assets that the layout hides: it shows about 25% of the key art's height.

## 1. Per stage

Scores: terrain craft / value structure / identity / units-on-terrain / boss-on-arena / cohesion.

### Classic 4 Rail Canyon: 3.5 / 3.5 / 4.0 / 3.5 / 4.5 / 3.5 (3.75)
Start and boss have the best dark mass of the nine (the near-black canyon, V≈0.05). The Rail Siege Dome on its own track over the canyon is the best boss-on-arena of the wave. Mid is an orange sheet (%V>0.6 61%).
1. **Canyon rims are 8 px staircases** (start `0..110,20..60`, full strip rows 140–700; `crop-3`). Chamfer them at 45° and 22°, and add a 2 px lit lip on the upper-left rim and a 3 px shadow band on the lower-right.
2. **Mid needs a dark mass**: give each screen a canyon arm or a rock field (target %V>0.6 ≤ 50%).
3. **The J-slot trench is a pure black void** (mid `185..215,205..350`). Give it a floor at V 0.08–0.15 and rim highlights, or turn it into a rail cutting.
4. **The pump house reads as a robot face** (mid `52..98,62..108`, two eye vents and a grille). Use a plain roof.
5. **Rails not followed:** at `at2400` the armoured car sits on sand at `192..228,32..75`, 10 px right of the nearest track, and the ore cart sits on scrub at `207..235,157..187`.

Regenerate: **yes.** The scrub clumps are cut-out green blobs. Generate a sand→cliff→void Wang set and scrub/rock-outcrop tiles.

### Classic 5 Military Base: 3.5 / 3.0 / 3.0 / 3.0 / 3.5 / 3.5 (3.25)
Tidy and well lit, but it reads as a map legend. Khaki ground, concrete pads, canals and a runway repeat for 4,352 px with no landmark you remember.
1. **Orchards are lollipop grids**: identical round trees in rows (start `0..60,0..170`). Use irregular canopy masses with gaps and a lower-right shadow.
2. **Olive tanks vanish on olive-khaki grass** (start `95..125,20..50`; at3300 `115..150,155..185`). Push the grass toward straw (V +0.08, S −0.1), or give tanks a 1 px dark outline.
3. **The runway is a wallpaper**: identical chevrons every 64 px for two screens (strip column 4). Add taxiways, parked transports, a burnt-out hangar row and a fuel farm.
4. **The container stacks are an X-lattice** (strip column 4, top `0..270,0..240`) that reads as scaffolding. Use solid blocks with lids.
5. **Tanks on canal water at mid** (`88..118,160..185`). This is probably teleport carry-over; check it in a natural run.

Regenerate: **yes**, for the tree canopy and grass/sand ground variation.

### Classic 7 City: 3.5 / 2.5 / 4.5 / 3.5 / 3.5 / 3.5 (3.5)
It is unmistakably its own place, the strongest identity of the nine. But it is a mid-value navy carpet: V p95 0.73, macro/micro 0.66 (the reference land frames are ~1.8). Every block is the same small rectangles, so nothing stands out at 1×.
1. **No bright mass.** Merge blocks into 2–3 big masses per screen: a pale concrete plaza or rail yard (V 0.75), one dark river or park block, and one set piece (stadium, station, tower) every screen. Today the stadium is the only one.
2. **The parked jet landmark is an enemy lookalike** (mid `196..244,288..356`). It is blue-grey like the blue fighters at `170..232,167..210` (`crop-1`). Replace it with a hangar, or desaturate it to a grey silhouette with a tarp.
3. **The diagonal highway** is hatch-filled with white diagonals (mid `0..120,0..360`) and has staircase edges. Cut the lane marks by 70%, chamfer the edges and add vehicles.
4. **The pier at the stage end is a comb**: the same notch every 48 px for ~1,100 px (strip column 4; `crop-3`). Vary it with moored ships, cranes and a breakwater.
5. **Tanks parked on roofs** (mid `200..240,40..75`; late `214..240,115..135`). Put them on streets.

Regenerate: **low value** (the city is geometric). Only the park greens would gain from generation.

### Classic 10 Citadel: 3.5 / 4.0 / 4.0 / 4.0 / 3.0 / 3.5 (3.67)
Good value structure: dark flagstone floor, salmon brick ramparts as the bright mass, a green moat. The pale grey tanks pop.
1. **Turret-ring bollards on every rampart corner** look like gun pads (mid `178..207,90..115`, `183..206,26..46`; dozens per screen; `crop-1`). Swap them for flat merlons or square bollards without a centre hub.
2. **The dirt floor is polka dots**: a regular grid of grey bolts on hex blotches (start and mid bottom, strip column 1). Remove 70% of the bolts and break the grid.
3. **The last ~1,000 px is an empty dark grid** (strip column 4, `at3300`). Add a gatehouse, reactor or marshalling yard before the boss.
4. **Diagonal brick runs are 8 px stairs** (strip column 2, bottom). Chamfer them.
5. **A ship-hulled rail cruiser sits on dry floor** at the left edge (mid `0..40,20..130`). Either run it in a moat channel or give it a tracked chassis.

Regenerate: **yes**, for the dirt/rubble floor (Wang set) and the moat bank.

### Core 1 Emerald Foothills: 4.0 / 3.5 / 3.5 / 4.0 / 3.0 / 3.5 (3.58)
Clean and pleasant. The late train on its rail is the only Core unit that obviously follows its infrastructure.
1. **Lime grass is a saturation outlier** (S 0.59, the highest land S). It is not C2's dark forest green. Drop it 15% toward the shared grass ramp.
2. **The grey rock blobs read as smoke clouds** (mid `200..270,5..90`; `at` frames throughout). Give them warm lit tops and a hard 4 px lower-right shadow.
3. **The layout is four N–S lanes** (canal | bank | grass | road) for 7 segments. Cross it with an E–W river or ridge every ~1.5 screens; the existing E–W road is the only one.
4. **The boss arena is a symmetric grey slab with a repeated octagon hatch** (boss frame, t1 strip column 3). Add scorch marks, an asymmetric gantry and one dark pit.

Regenerate: **moderate**, for the rock outcrops and field edges.

### Core 3 Foundry Rail: 3.5 / 3.5 / 4.0 / 3.0 / 3.5 / 3.0 (3.42)
It has a strong idea: lava trenches either side of a steel deck. The S-3 boss now reads on the cool steel. But the composition is mirrored left/right and micro-busy (macro/micro 0.54, the lowest of 16).
1. **Furnace grates under the player lane swallow orange fire.** Flamer and Flame vanish over the grates at mid `80..180,95..280` (`crop-2`). Make the grates dark iron with thin ember slits (≤ 20% orange area), or move them off x 100..170.
2. **Break the symmetry**: vary the lava trench widths and offsets, and put a different module on each side.
3. **Lava is a repeated crack tile** (full strip). Use a few large crust islands, two or three flow directions and brighter flow cores.

Regenerate: **yes**, for the lava (crust/flow Wang set).

### Core 4 Scorched Dune: 3.0 / 2.5 / 2.5 / 3.0 / 3.5 / 3.0 (2.92)
1. **It reuses the C6 salt crackle** that v3 told C6 to delete (start `90..190,0..300`; `crop-3`), on the same orange sand as C4 and C6. Delete the crackle; use dark basalt flats or a dry wadi.
2. **The canyon walls are mirrored** and repeat one bump profile on both edges for the whole stage. Give the two sides different profiles, put a plateau on one side, and add a dark shadow pool per screen.
3. **Too bright:** V p95 0.91 and %V>0.6 66%, the brightest of the 16. Lower the base sand one step.
4. **The oasis canal is cyan-teal at x 118..152, under the player's lane.** Spread darts and Beam lose separation on it (`crop-2`). Darken it to V ≤ 0.4 deep green-teal, or move it to x 30..60.
5. **Pale tan hovercraft and gold mines on pale sand** (late `209..244,190..230`). Add a dark outline or darken the hulls.

Regenerate: **yes, high value**: cliff edges, dune ripple, scrub.

### Core 5 Frostbound: 3.0 / 3.0 / 2.0 / 3.0 / 2.5 / 3.0 (2.75)
1. **It is Classic 9 again**: cool snow, blue crevasse patches, blue-black rock, the same scale and the same stair edges (`crop-3`). Give it its own idea: a frozen sea of pack-ice floes on the coded dark weave, an icebreaker lane, and a dark ice field instead of snow.
2. **Staircase ice edges with dotted rims** (mid `20..80,10..150`). Chamfer them, and replace the dotted 1 px rim with a solid 2 px foam/frost edge.
3. **Spread cyan and the small grey jets lose contrast on snow** (mid `50..100,80..160`; seam run frame 19 `x≈200,y≈60`). With darker ground (fix 1) this goes away.
4. **Boss arena:** the royal-blue Cryo-Carrier on a pale deck is the off-palette clash v3 reported, and the four shield rings still reproduce (boss `110..220,280..350`).

Regenerate: **yes, high value**: ice floe / pack-ice Wang set and pressure ridges.

### Core 6 Sky Citadel: 3.5 / 3.5 / 4.5 / 3.0 / 4.0 / 3.5 (3.67)
The clouds over a deep blue void are distinctive, and the Otakebi reads strongly over them.
1. **Cream wood airships on cream clouds lose their silhouette** (seam run frames 5–6, `0..60,60..170`). Give the clouds a cooler cast (lavender-grey tops), or give the hulls a dark 1 px outline.
2. **Moored blimp landmarks look like enemies** (late `198..236,98..162`; `crop-1`). Tether them to a deck mast or remove them.
3. **The deck repeats the same fan/tower/gear module** every ~128 px (mid; g6 strip column 2), and the gear discs read as gun pads.
4. **The deck casts no shadow on the clouds.** A floating citadel needs a long lower-right shadow on the cloud layer.

Regenerate: **moderate**, for cloud-top variety. The clouds are already the best organic material of the Core set.

## 2. Technical defects

- **Tile seams:** none seen at 1× in any capture.
- **Core chunk seams:** a 24-frame hold-fire run across the segment-0/1 boundary on Core 1/3/4/5/6 shows no straight cut (scan for ≥70 px horizontal discontinuities: only designed roads and beams). The black bars in the t1/t5 strips are strip separators, not in game. Feature cut-off at those bars (Core 5 strip, y≈2449: ice patches end flat) would show only if two segments abut without a transition. I could not reach the seg-6/7 boss seam with the harness.
- **Visible repetition:**
  - C5 runway chevrons and orchards;
  - the C7 pier comb;
  - C10 bolt grid and turret rings;
  - Core 4 canyon walls;
  - Core 6 deck modules;
  - Core 1 octagon hatches.
- **Staircase edges:** C4 canyon, C7 highway, C10 diagonal ramparts, Core 5 ice. Same lesson as v3's S9.
- **Shimmer:** none in the hold-fire run (no column changed in >50% of aligned frames except under enemy streams). The flamer-on mid filmstrips are dominated by shot change.
- **Landmarks colliding with or resembling enemies:**
  - C7 parked jets;
  - C10 turret rings;
  - Core 6 blimps and gear discs;
  - the C4 pump-house face (`crop-1`).
- **Shadows:**
  - consistent lower-right on C4, C10, Core 1, Core 4 and C7 blocks;
  - Core 6 deck: none;
  - the C4 trench and canyon floor are black voids with no shadow logic.
- **Rails and roads not followed:** C4 car and ore cart (`at2400`); C7 tanks on roofs; C5/C7 tanks on water (`at3300` `214..240,112..132`). These may be teleport carry-over, but the C4 rail units are not.
- **Wrong layer:** none found.
- **Title hero art:** a horizontal tone break in the sea between the coast and sea layers (art y≈230; `crop-4`). It is hidden by the crop today.

## 3. Readability (player shots, bullets, pickups)

Magenta enemy bullets read on all nine stages. The weakest are on C10 brick and Core 3 lava, which are still fine. Medals read everywhere.

| Stage | Weak shot / unit | Where |
|---|---|---|
| C4 | Flame (orange balls) on sand; Flamer on sand | mid `80..190,100..280` |
| C5 | olive tanks on olive grass | start `95..125,20..50` |
| C7 | Flame on terracotta roofs; parked jet vs enemy | mid `150..250,110..200` |
| C10 | Flame on brick | mid `81..181,150..195` |
| Core 1 | Seeker (yellow-green) and Beam rails on lime grass | mid `70..200,150..300` |
| Core 3 | Flame and Flamer on furnace grates (worst in the game) | mid `80..180,95..280` |
| Core 4 | Spread and Beam on the teal canal; tan units on sand | x `118..152` full height |
| Core 5 | Spread on snow; small grey jets on snow | mid `50..100,80..160` |
| Core 6 | cream airships on cream clouds | seam run frames 5–6 |

Spread (cyan) is the most robust shot overall. It fails only on Core 4's canal and on snow.

## 4. Cross-game metrics (`pnpm gfx:metrics`, hold-fire mid, all 16)

| frame | S | Vp05 | Vp95 | %V>.6 | cols95 | uniq | mac/mic |
|---|---|---|---|---|---|---|---|
| C1 | 0.42 | 0.13 | 0.84 | 66% | 14 | 508 | 0.64 |
| C2 | 0.88 | 0.12 | 0.54 | 4% | 10 | 279 | 0.63 |
| C3 | 0.88 | 0.17 | 0.66 | 6% | 18 | 595 | 0.61 |
| **C4** | 0.55 | 0.11 | 0.84 | **61%** | 21 | 552 | 1.11 |
| **C5** | 0.52 | 0.13 | 0.82 | 48% | **30** | 813 | 1.26 |
| C6 | 0.50 | 0.24 | 0.86 | 79% | 17 | 502 | 1.33 |
| **C7** | 0.44 | 0.10 | 0.73 | 15% | 23 | 720 | **0.66** |
| C8 | 0.87 | 0.12 | 0.80 | 8% | 23 | 1282 | 0.65 |
| C9 | 0.20 | 0.18 | 0.83 | 74% | 25 | 422 | 1.27 |
| **C10** | 0.44 | 0.07 | 0.83 | 11% | 25 | **1273** | 0.91 |
| **Core 1** | **0.59** | 0.11 | 0.85 | 56% | 25 | 730 | 1.06 |
| Core 2 | 0.79 | 0.11 | 0.73 | 9% | 21 | 1298 | 0.55 |
| **Core 3** | 0.42 | 0.10 | 0.83 | 23% | 16 | 528 | **0.54** |
| **Core 4** | 0.55 | 0.08 | **0.91** | **66%** | 22 | 339 | 1.19 |
| **Core 5** | 0.36 | 0.13 | 0.85 | **65%** | 16 | 341 | 1.43 |
| **Core 6** | 0.43 | 0.10 | 0.84 | 21% | 19 | 411 | 0.80 |
| REF land | 0.62 | 0.05 | 0.82 | 39% | 23 | 3581 | 1.79 |
| REF sea | 0.84 | 0.14 | 0.49 | 3% | 14 | 3015 | 0.44 |

The seven stages I did not re-review measure identically to v3, so their scores stand.

- **Value:** the new stages fixed the dark anchor (V p05 0.07–0.13, against 0.13–0.24 in v3's land stages). But **C4, Core 4 and Core 5 join C1, C6 and C9 as bright sheets** (61–66%, against 39% in the reference). **Core 4's V p95 0.91 is the brightest frame in the game.**
- **Saturation:** land spans 0.20 (C9) to 0.59 (Core 1). Core 1 is the high outlier; Core 5 at 0.36 sits with C9.
- **Detail:** Core 3 (0.54) and C7 (0.66) are the busiest land, with no macro structure. Nobody reaches the reference's 1.79; C5 and Core 5 come closest.
- **Colours:** C5's cols95 of 30 is the widest palette in use. C10's 1,273 unique colours come from glow and blending, not authored colours.
- **One game?** Units, bullets, HUD and shadow direction make it one game. The terrain splits into two families: the Classic "woven sea + chunky land" maps, and the Core vertical-lane corridors (all six; three mirrored). Within the Core family, Core 4 and Core 5 restate Classic biomes. The fix is composition (cross-cutting E–W features, asymmetry) more than palette.

## 5. Title / flight deck

Layout is identical at 1280, 1920 and 2560 (integer `--px` 2/3/4). It scales cleanly, and there is no breakage specific to one resolution.

- **Key art: cropped to ~25% of its height** at every resolution: a 170/260/350 px banner over 704/1056/1408 px of art. You see horizon, smoke and planes; the **burning harbour and three warships, the best pixels on the screen, are never visible** (`crop-4`). Give the art a press-start attract screen at full height, or make the banner ≥ 45% of the viewport and drift vertically through the harbour.
- **The hero plane is in a near-vertical bank.** The upper wing reads as a red slab and the plane reads as falling. The banner's bottom edge clips its cowling and prop (1080 `1180..1300,230..290`). Rotate it to a 30–40° bank showing the planform, and keep it inside the frame.
- **Logo:** chrome over flame with a dark outline. It is legible, on-genre and arcade-grade. But the **fin is a red half-disc that reads as a setting sun or dome**; make it a swept, asymmetric fin. The orange letter fills sit on the orange-brown cliff and sunset with poor figure-ground: put a dark scrim or vignette behind the logo only.
- **The smoke plumes are black "tentacle" shapes** that read as a creature at 1× and 2× (1080 `750..1000,60..250`). Use rounder billows with lit tops.
- **Attract:** parallax drift and flame flicker work, but nothing cycles: no demo, no high-score table, no sector preview. It does not yet feel like an arcade front.
- **Plane cards:** the real sprites are now shown, which is a clear upgrade on the wireframes. The REACH tags overlap the role subtitles at all three resolutions ("DODGER", "SNIPER", "SKIRMISHER"), which goes beyond v3's preview overlap. A ~1,500×45 px empty bar sits above the bottom hints (1080 `70..1560,925..970`).
- **Verdict:** the parts are finished-game quality; the composition is a settings screen with a banner. At 720p it reads most like a front end; at 1440p the empty bar and the thin banner are most obvious.

## 6. Ranking (overall = mean of my 6 categories; v3's 5-category mean for the seven I did not re-review)

1. C3 Archipelago 4.34
2. C2 Swamp & Harbour 4.18
3. C8 Reef Armada 3.94
4. **C4 Rail Canyon 3.75**
5. **C10 Citadel 3.67**
6. **Core 6 Sky Citadel 3.67**
7. C1 Desert Airbase 3.66
8. **Core 1 Emerald 3.58**
9. Core 2 Azure 3.58
10. **C7 City 3.50**
11. C9 Glacier 3.48
12. C6 Dune Fortress 3.46
13. **Core 3 Foundry 3.42**
14. **C5 Base 3.25**
15. **Core 4 Scorched Dune 2.92**
16. **Core 5 Frostbound 2.75**

## 7. Top 20 (my scope)

1. **Title:** show the full key art: a press-start attract at full height, or a banner ≥ 45% that drifts through the harbour; keep the hero plane in frame.
2. **Core 5:** new identity (pack-ice floes on the coded dark weave, icebreaker lane). Chamfer the ice, use solid frost rims, and regenerate the ice set.
3. **Core 4:** delete the salt crackle; asymmetric canyon walls; one dark mass per screen; base sand down a step (%V>0.6 ≤ 50%, V p95 ≤ 0.85).
4. **Core 3:** dark-iron grates with ember slits (≤ 20% orange), off the player lane.
5. **Landmark lookalikes:** C7 parked jets → hangars; C10 turret rings → merlons; Core 6 blimps tethered or removed; C4 pump-house face → plain roof.
6. **C7:** big value masses (pale plaza or rail yard, dark river or park), a set piece every screen, macro/micro ≥ 1.0.
7. **Staircases:** chamfer the C4 canyon, C7 highway, C10 diagonals and Core 5 ice at 45° and 22°.
8. **Core 4 canal:** dark green-teal at V ≤ 0.4, or move it off x 118..152.
9. **Core-family composition:** an E–W cross feature (river, ridge, bridge, viaduct) every ~1.5 screens on Core 1/3/4/5/6, and no mirrored halves.
10. **C5:** irregular canopies; straw grass so the olive tanks read; break the runway with taxiways, parked aircraft and a hangar row.
11. **C10:** drop 70% of the bolt grid; a set piece in the last 1,000 px.
12. **Core 6:** outline the cream airships or cool the cloud tops; deck cast shadow; vary the deck modules.
13. **C4:** dark mass on mid; trench floor and rims; keep the rail car and ore cart on track.
14. **Core 1:** grass S −15%; rocks with lit tops and hard shadows so they stop reading as smoke.
15. **Logo:** swept fin, and a dark scrim behind the letters.
16. **Hero plane:** a 30–40° bank showing the planform.
17. **Plane cards:** move the REACH tags off the role subtitles; fill or remove the empty bar.
18. **C7:** cut the highway hatch 70%; tanks onto streets; vary the pier comb.
19. **Core 1 boss arena:** asymmetric gantry, scorch, one dark pit.
20. **Generation pass (PixelLab):** C4/Core 4 cliff Wang sets, C5 canopies, C10 rubble floor, Core 3 lava, Core 5 ice floes, in that order of payoff.
