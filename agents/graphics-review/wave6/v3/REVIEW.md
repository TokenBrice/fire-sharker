# Wave 6 v3: independent art review of main (`9445b3b`)

**Method.** Built `9445b3b`; captured on port 4530 with `?v8art=1`, seed 7 (sets in `captures/v3-*`, gitignored): all 16 stages × start/mid/late/boss at 1080p; hold-fire mid and boss for all 16 plus the S1 Siege Tank (`at2450`); 5 weapons × LV 1/4/6 on S2, S6 (desert), S9 (snow); 2P (flamer+spread, beam+flame); 20-frame filmstrips for S1, S2, S3, S6, S8, S9, Core 2; 720p and 1440p; both CRT modes; flight deck, pause, refit and debrief via a one-off Playwright script; a legacy-sprite sweep with `setLegacyLookupTracking`. Judged against `stage2/final/*.png` and the 1990 frames (viewed in place). Coordinates are logical 270×360.

Not reported (known): translucent invulnerable player; legacy terrain on C4, C5, C7, C10 and Core 1, 3, 4, 5, 6; scroll-teleport carry-over (same hangar or hut in S2/S9 mid and late, a tank on open sea in S2 mid). S8 now has new terrain, so I review it with the new-terrain stages.

Crops: `crop-1-terrain.png`, `crop-2-weapons-s2.png`, `crop-3-bosses-bottom5.png`, `crop-4-ui.png`.

## 1. Wave-4 n2 top 20: status

1. **Double elite banner, raw ids — fixed (nit).** S9 late shows one canvas banner with a human name. In S1 `at2450` it enters clipped and half-transparent at the right edge (`235..270,50..73`).
2. **Missing plane packs — fixed.** Five distinct hulls; P2 is gold.
3. **S8 `WaterFilter` — fixed.** Woven sea; unique colours on S8 mid (fire held) fell from 19,463 to 1,282.
4. **S9 snow/fjords — partly.** Snow is cool grey with drifts (V p95 0.83, was 1.00). Fjords and rocks are still 90° staircases (`crop-1`).
5. **S7 boss — fixed.** Silver bombers, spaced, no wing overlap.
6. **S6 boss — partly.** Green camo and a single shadow now, but the ~265 px wingspan touches both edges.
7. **White hit-flash — partly.** Ships keep their outlines; Core 2 gun pads still flash to a blank cream disc (filmstrip frames 7–10, `~190,85`).
8. **Legacy terrain — not fixed** (known).
9. **S6 dunes/sand — partly.** Sand V p95 0.86, and the dunes are rock outcrops now, but the **crosshatch salt patch remains** (mid `200..253,243..320`).
10. **1080p HUD voids — partly.** Plate texture now, but ~55% of each wing below the panels is empty.
11. **S2 boss plinth — fixed.** Dark stepped bevels.
12. **S8 carrier deck — fixed.** Plates, pits, aircraft.
13. **S10 edge clipping — not fixed.** Cut at x 0..14 and 256..270 (`crop-3`).
14. **S3 deck and island corridor — partly.** The deck is warm planks; the hull still sits over the island (`0..60,40..200`).
15. **S1 rubble/mesas/props — partly.** Props are muted, but mid is **5 stacked full-width bands** and the start rubble still has "↖" arrow glyphs (`60..115,0..25`).
16. **Infantry squad, drone — fixed** per a1; nothing contradicts it.
17. **Medals vs flamer — partly.** Medals are rimmed but sit *inside* the flame column (S2 mid `135..150,95..110`).
18. **Landmark shadow tint — mostly.** S9 shadows are still bluer than S1's.
19. **S5 boss — partly.** Rivets added; still rigidly mirrored.
20. **Stacked spawns, S9 wedges — not verifiable** (masked by carry-over).

**Score: 6 fixed, 10 partly fixed, 2 not fixed (#8 known, #13), 1 not verifiable, 1 per a1.**

## 2. New-terrain stages

Scores are 1–5 for terrain / units / boss / FX / cohesion.

**Classic S1 Desert Airbase — 3.0 / 4.0 / 4.5 / 3.5 / 3.3.** Start is strong (runway, craters, plane shadows); mid collapses.
1. **Mid is a layer cake:** mesa, grey wall, mesa, wall, mesa, each full width, for over a screen (filmstrip). Break every band with N–S features (taxiway, canyon, ramp). Make walls ≤ 60% wide with stepped ends, and mesas plateau blobs with long lower-right shadows.
2. **Late and `at2450` are flat sand:** %V>0.6 is 66–79%, and a thin trench is the only mass. Add one dark mass per screen (rock field, revetment, dark apron). Target V p05 ≤ 0.12 and %V>0.6 ≤ 55%.
3. **Start rubble arrows** read as UI markers. Replace them with plain rubble shading.

**Classic S2 Swamp & Harbour — 4.5 / 4.0 / 4.6 / 3.5 / 4.3.**
1. **The default Fire Shark flamer buries the approved look.** At LV4 two side arcs reach both edges at y 200..330 (13% coverage; 23% at LV6). See §3.
2. **The medal chain overlaps the flame column.** Offset medal spawns ±18 px from the player's x, or draw them above shots.
3. **The open sea below y 140 at mid is an empty sheet.** Add a buoy line, wreck or pier.

**Classic S3 Archipelago — 4.6 / 4.3 / 4.5 / 3.8 / 4.5.**
1. **The boss hull covers the island.** Clear the last 360 px of `classic_s3.json` of islands.
2. **The lighthouse islet repeats** at start (`30..80,150..185`) and mid (`30..80,50..90`). Swap the second for `sea_fort_ruin` or `beached_wreck`.
3. **The `sea_fort_ruin` interior** (late `25..60,55..95`) is a flat green square. Add rubble and a 3 px lower-right shadow.

**Classic S6 Dune Fortress — 3.4 / 3.5 / 3.6 / 3.5 / 3.3.** The maze is still 4.5; the open desert is 2.5.
1. **The salt patch**, a pale cobblestone hexagon, looks foreign. Replace it with dark cracked hardpan, or delete it.
2. **Open sand dominates:** mid %V>0.6 is 79%, V p05 0.24 (S2 is 0.12). Add a dark mass per screen (ruined wall run, oasis pool, wreck field) and lower base sand one step.
3. **Orange flamer on orange sand** is the weakest shot contrast in the game (see §3).

**Classic S8 Reef Armada — 3.8 / 4.2 / 4.3 / 3.8 / 3.6.**
1. **It is a recolour of S3** (`crop-1`): the same reef kit, tree clusters, islet slot and boats in darker navy. Give it atolls with pale sand rings, lagoon rings, sunken hulls, nets and buoy lines. No jungle.
2. **Late platforms repeat:** three identical pads stacked at x 0..60, cut by the left edge. Vary them (tank farm, helipad, crane) and inset them 10 px.
3. **The carrier deck** is still one flat grey slab over ~38% of the frame. Add a darker angled landing area, tyre streaks and two plate tones.

**Classic S9 Glacier — 3.0 / 3.6 / 4.1 / 3.5 / 3.2.**
1. **Staircase geometry everywhere:** 8 px axis-aligned steps on rocks and fjords (mid `0..90,250..360`, `120..270,226..315`). Chamfer cliffs at 45° and 22°, add brash ice and a 2 px foam edge, and round the rock tops.
2. **The rock is S1's dark-brown cutout brush.** Shift it to blue-black basalt with snow caps.
3. **Pale fighters and the seeker swarm vanish on snow** (see §3).

**Core S2 Azure Armada — 3.6 / 3.8 / 3.4 / 3.5 / 3.6.**
1. **Mid and late are mostly empty sea**, with 2–3 small pads per screen. Add a mole, dry dock or sunken cruiser every 1–1.5 screens.
2. **Gun-pad hit-flash** turns them into a cream disc. Cap the flash at a 55% tint.
3. **The boss is clipped right** (`262..270,20..110`) and casts no shadow. Make it ≤ 250 px wide and add a lower-right hull shadow.

## 3. Planes and weapons

Coverage = % of 270×360 pixels that differ from the hold-fire frame, LV 1/4/6. It includes kills, so it is an upper bound.

| Weapon (plane) | S2 | S6 | S9 |
|---|---|---|---|
| Flamer (Fire Shark) | 4.7/13.1/**22.7** | 4.0/13.3/**23.0** | 5.3/14.9/**24.3** |
| Seeker (Volt Wasp) | 2.7/6.6/6.2 | 2.5/5.4/8.5 | 2.3/**19.8/20.9** |
| Beam (Prism Lancer) | 4.3/7.4/11.4 | 4.1/9.7/14.1 | 4.2/10.2/14.7 |
| Spread (Cyan Shrike) | 2.9/5.8/**22.4** | 2.5/6.8/12.9 | 1.5/4.8/**23.9** |
| Flame (Torch Bulwark) | 2.1/5.7/10.0 | 2.8/7.6/10.3 | 2.0/6.2/**24.0** |

**Planes.**
- All five silhouettes are distinct (biplane, canard fighter, dart, delta, twin-boom) and read as the hero when not firing.
- **P2 gold separates from P1 red but matches the gold enemy fighters and medals** (2P S2 mid: P2 at `140,325`, enemies at `140..175,30..60`). Use white/steel with cyan trim.
- **Flamer and Flame muzzles bury the plane from LV4:** three muzzle bursts plus the flame root (S2 boss `130..140,310..330`; in 2P S3 boss, P1 at `~90,325` is invisible). Cap the flare at 6 px and start the stream 8 px above the nose.

**Weapons.**
- **Flamer:** powerful and on-identity, but it **carpets the screen** from LV4 (arcs reach both edges) and reaches 23% at LV6. It is orange on sand and on explosions. Clamp the arc span to ±80 px, run side streams at 50% width and 70% opacity, and add a white-yellow core with a dark-red rim.
- **Seeker:** a yellow-green dart swarm with smoke. It reads as **confetti, not power**, hides targets (S9 ~20%) and has almost no contrast on snow or sand. Use ≤ 8 large missiles with a bright head and a short dark-outlined trail, and 70% less smoke.
- **Beam:** the best of the five: compact, never bullet-like, 11–15% coverage. Fade the LV6 side rails by y 60.
- **Spread:** aqua darts, readable everywhere, but LV6 fills a 270 px fan (22–24%) and hides bullets in its dense near rows. Drop it to 7 ways, or fade darts 40% after 120 px.
- **Flame (Torch):** rows of round orange balls. These are **bullet-like** and look like enemy orbs or explosions (24% on S9 at LV6). Redraw them as teardrop flames with white cores, merged into short wave arcs.

All five are mutually distinct by hue and shape; only Flame is bullet-like. **Magenta enemy bullets stayed readable in every weapon capture.**

## 4. Bosses, best to worst

1. **Rail Siege Dome (C4):** monumental, readable.
2. **Emerald Dreadnought (C3):** the warm deck fixed it; superb wash.
3. **Harbor Gantry Crawler (C2):** the plinth fix landed; great crane silhouette.
4. **Airborne Otakebi (Core 6):** bold pods, clear weak points.
5. **S-1 Colossus (Core 1):** crisp orange core in a grey frame.
6. **Siege Tank (C1):** model miniboss; needs one asymmetric detail.
7. **Glacier Hovercraft Trio (C9):** clear trio, but echoes S5.
8. **Reef Supercarrier (C8):** detailed, but dominates by size alone.
9. **Dune Camo Super-Bomber (C6):** good camo; the wings clip at the edges.
10. **Vanguard Hover-Tank (C5):** riveted but a mirrored oval toy.
11. **Citadel Mega Fortress (C10):** strong brickwork; clipped on both sides, flat iris.
12. **Silver Heavy Bomber Wing (C7):** clean but small (~60 px per bomber); an elite squad, not a boss.
13. **S-2 Dreadnought (Core 2):** grey octagon catamaran, clipped, no shadow.
14. **S-4 Twin-Hull Leviathan (Core 4):** two tread boxes and a bar; generic and symmetric.
15. **S-3 Rail-Fortress (Core 3):** a brown boiler on brown ground (V p05 0.09) that dissolves.
16. **S-5 Cryo-Carrier (Core 5):** a saturated royal-blue plastic rectangle, off-palette from everything.

**The bottom five** (`crop-3`):
- **#16:** repaint to the gunmetal ramp with ice-white plates and one cyan accent; add a stepped bow and a shaped stern.
- **#15:** pale steel rim and roof (a light top mass), a 45° shadow and `#0b0d1a` outlines.
- **#14:** asymmetric decks (crane vs. gun), shaped bows, 30% less tread.
- **#13:** ≤ 250 px wide, a pointed bow, a hull shadow and a boot stripe.
- **#12:** scale the lead bomber ×1.4 and add escort fighters, or make it one heavy bomber with two wingmen.

## 5. HUD, frame, overlays, flight deck

The bezel, pixel fonts, amber/navy panels and hazard stripes now belong to one game. The layout scales by integer steps and is identical at 720p, 1080p and 1440p; I found no breakage specific to one resolution. Clashes:
1. **The flight deck shows the planes as cyan CAD wireframes** (`crop-4`). The pixel hulls never appear before launch. Show the real sprite at 2–3×.
2. **The REACH tag covers the shot preview** on cards 04 and 05 (1080p `1355..1480,415..445` and `1715..1835,510..545`). Pin it to the card header.
3. **1080p wings:** below the panels, ~55% of the left wing (y 530–1080) and ~30% of the right is blank plate. Add a medal gauge, a pilot portrait, or a boss silhouette during the fight.
4. **Hazard stripes** 4 px from the playfield are as saturated as the flamer. Desaturate them 40%.
5. **Refit cards are text-only** and two-thirds empty. Add the module/overhaul icons at 2× and a stat delta.
6. **Debrief:** the left half below the stat grid is empty. Put build chips or a medal tally there.
7. **CRT modes:** both are legible. `crt=crt` fringes the flame edges, which is acceptable.

## 6. Readability

- **The player is not instantly findable** in: flamer LV4+ boss frames (S2, S3, S6, at `130..140,310..330`); 2P S3 boss (P1 at `~90,325`); and the Core 5 boss, where four overlapping cyan shield rings surround the player (`~120,290..340`). Use one 1 px ring.
- **Pickups:** the medal chain overlaps the flamer column (S2, S3 and Core 2 mid).
- **Bullets** hide only in the dense near rows of Spread LV6 (`105..165,300..340`) and Seeker LV6 (`100..175,150..300`).

## 7. Technical defects

- **Legacy sprites still drawn under the flag** (sweep of all 16 stages):
  - `wing_pod_lv6` (every stage);
  - `bullet_enemy_needle/orb/med/diamond_*` (they read well, but they are legacy art);
  - `ordnance_missile/heavy_rocket/mine` (S3–S7, S9, S10, Core 2, Core 4);
  - `fx_afterburner_0`;
  - `fx_steam_jet_0..2` (S8 boss).
- **Clipping:** S10 fortress, S6 wingtips, Core 2 boss, S8 late pads, S1 elite banner.
- **Repetition:** the S3 lighthouse islet; the three identical S8 pads.
- **Shadows:** the Core 2 boss has none; S9 shadows are bluer. I saw no doubled shadows.
- **Shimmer and seams:** none in the S1, S6, S9 and Core 2 strips at 1×.
- **Mixed density:** none in the playfield. The flight-deck wireframes are thin vector lines on a 2× pixel UI.

## 8. Metrics (`pnpm gfx:metrics`, hold-fire mid)

| frame | S | Vp05 | Vp95 | %V>.6 | uniq | mac/mic |
|---|---|---|---|---|---|---|
| s1 | 0.42 | 0.13 | 0.84 | **66%** | 508 | **0.64** |
| s2 | 0.88 | 0.12 | 0.54 | 4% | 279 | 0.63 |
| s3 | 0.88 | 0.17 | 0.66 | 6% | 595 | 0.61 |
| s6 | 0.50 | **0.24** | 0.86 | **79%** | 502 | 1.33 |
| s8 | 0.87 | 0.12 | 0.80 | 8% | 1282 | 0.65 |
| s9 | 0.20 | 0.18 | 0.83 | **74%** | 422 | 1.27 |
| core-s2 | 0.79 | 0.11 | 0.73 | 9% | 1298 | 0.55 |
| REF land | 0.62 | 0.05 | 0.82 | 39% | 3581 | 1.79 |
| REF sea | 0.84 | 0.14 | 0.49 | 3% | 3015 | 0.44 |

- **S1, S6 and S9 are bright sheets.** %V>0.6 is 66–79% against 39% for the reference, with V p05 0.13–0.24 against 0.05: no dark anchor, the wave-4 problem still unsolved.
- **S1's macro/micro of 0.64** is the banding: big flat bands with fine detail inside. Mixed land wants ~1.8.
- **The sea stages sit on the open-sea reference.** Good.
- **Unique colours:** S8 and Core 2 have twice as many (cloud shadows on the weave), which is acceptable.
- **Palette discipline is clean.**

With flamer fire, the all-stage non-boss mean is 5,076 unique colours, inflated by the legacy stages (4.6k–8.7k).

## 9. Verdict: "at least the 1990 original"

- **Exceeds it:**
  - bosses, where 6 of 16 out-detail anything in the original;
  - the S2, S3 and S8 seas;
  - ships, fortress units, explosions, bullet readability and plane identity.
- **Level with it:** S2 land, the S6 maze, and the HUD, which now belongs to the game.
- **Short of it:**
  - S1 mid's bands;
  - the bright desert and snow sheets, which lack the original's dark masses (V p05 0.01–0.05) and per-screen set pieces;
  - S9's voxel coast;
  - the default flamer, which carpets the playfield where the original never covered a fifth of the screen;
  - the bottom-five Core bosses;
  - the legacy terrain on 9 of 16 stages (known).

### Top 20 for the final polish wave
1. Finish the legacy terrain (in progress).
2. **Tame the flamer:** arc span ±80 px, side streams 50% width and 70% opacity, white core with a dark-red rim, start 8 px above the nose.
3. **Rebuild S1 mid** with N–S cuts, irregular walls and plateau masses (%V>0.6 ≤ 55%, V p05 ≤ 0.12).
4. **S9:** chamfered cliffs and fjords, brash ice and foam, basalt rock.
5. **S8:** its own shape language (atolls, lagoons, wrecks, nets); drop the S3 kit.
6. **Flame (Torch):** teardrop wave arcs instead of balls.
7. **Seeker:** ≤ 8 large outlined missiles, 70% less smoke.
8. **Core 5 Cryo-Carrier:** repaint to the shared ramps and reshape the hull.
9. **Core 3 Rail-Fortress:** a pale top mass, outlines and a shadow.
10. **Stop boss edge clipping** (S10, S6, Core 2): ≤ 250 px or clamp the sway.
11. **S6:** delete the salt patch; one dark mass per screen.
12. **Flight deck:** real plane sprites; REACH tags in the card header.
13. **P2 livery:** white/steel with cyan trim.
14. **Core 4 Leviathan:** asymmetric decks, shaped bows.
15. **Core 2:** a set piece every 1–1.5 screens and a boss shadow.
16. **Replace** `wing_pod_lv6`, `ordnance_*`, `fx_afterburner_0` and `fx_steam_jet_*`.
17. **Core 5:** one player shield ring, not four.
18. **Fill the 1080p wing voids** and desaturate the hazard stripes.
19. **S3:** clear the boss corridor; replace the repeated islet.
20. **Spread LV6:** 7 ways, or fade past 120 px. Keep medals off the shot column (±18 px).
