# Wave 6 v3: independent art review of current main (`9445b3b`)

**Method.** I built `9445b3b` and captured with `tools/gfx/capture.mjs` on port 4530, using `?v8art=1` and seed 7. The capture sets are under `agents/graphics-review/captures/v3-*` (gitignored):
- **Stage checkpoints:** all 16 stages at start, mid, late and boss, 1920×1080, canvas and full page.
- **Hold-fire sets:** mid and boss for all 16 stages, plus the S1 Siege Tank (`at2450`).
- **Weapons:** each of the 5 weapons at LV 1, 4 and 6 on Classic S2, S6 (desert) and S9 (snow), all at mid.
- **Co-op (2P):** flamer+spread on S2, S3 and Core 2; beam+flame on S2.
- **Filmstrips:** 20 frames, step 4, for S1, S2, S3, S6, S8, S9 and Core 2.
- **Other resolutions:** 1280×720 and 2560×1440.
- **CRT:** `crt=scanlines` and `crt=crt`.
- **UI screens:** flight deck, combat, pause, refit and debrief, from a one-off Playwright script at 720p, 1080p and 1440p (refit and debrief at 720p and 1080p).
- **Legacy sweep:** a legacy-sprite lookup pass using `setLegacyLookupTracking` on all 16 stages.

I compared everything with `stage2/final/*.png` and the 1990 frames, which I viewed in place. Coordinates are logical 270×360.

I did not report the known items:
- the translucent invulnerable player;
- legacy terrain on C4, C5, C7, C10 and Core 1, 3, 4, 5, 6;
- the scroll-teleport carry-over. It shows as the same hangar or hut at the same screen position in S2 and S9 mid/late, and as a light tank on open sea in S2 mid.

**About S8:** it now has **new** woven-sea and reef terrain, so I review it as a new-terrain stage.

Crops: `crop-1-terrain.png`, `crop-2-weapons-s2.png`, `crop-3-bosses-bottom5.png`, `crop-4-ui.png`.

---

## 1. Status of the wave-4 n2 top 20

| # | Item | Status | Evidence |
|---|---|---|---|
|1|Double elite banner, raw ids|**Fixed (one nit)**|S9 late shows a single canvas banner, `CAUTION // ELITE UNIT / PERMAFROST INTERCEPTOR`, with a human name. In S1 `at2450` the banner enters half-transparent and clipped at the right edge (`235..270,50..73`), behind the `[CHIME]` caption.|
|2|Missing `v7-planes-*` packs|**Fixed**|5 distinct new hulls. P2 flies a gold livery.|
|3|S8 blurry `WaterFilter`|**Fixed**|Woven sea. Unique colours on S8 mid with fire held went from 19,463 to 1,282.|
|4|S9 snow, fjords, snow-camo units|**Partly fixed**|Snow is now cool grey-lilac with drifts (hold-fire V p95 0.83, was 1.00). The fjord edges are still raw 90° staircases (`crop-1`, S9 at `0..90,250..360` and `120..270,226..315`).|
|5|S7 boss spacing and colour|**Fixed**|Three silver-white bombers with red and blue trim, spaced apart, no wing overlap.|
|6|S6 boss shadows and turrets|**Partly fixed**|The boss is now green-camo with a single cast shadow. Its wingspan (~265 px) fills the playfield, so the wingtips touch both edges (`0..6`, `264..270`, y 90..150).|
|7|Full-white hit flash|**Partly fixed**|Ships keep their outlines. Core 2 gun pads still flash to a blank cream disc in filmstrip frames 7–10 (`~190,85`).|
|8|Legacy terrain on C4/5/7/10|Not fixed|Known; being built now.|
|9|S6 banana dunes, V=1.0 sand, desert drones|**Partly fixed**|Sand V p95 is 0.86, and the dunes became rock outcrops. The **crosshatch salt patch is still there** (S6 mid `200..253,243..320`).|
|10|1080p HUD voids|**Partly fixed**|The void is now a plate-wall texture, but 55% of each wing below the panels is still empty (`crop-4`).|
|11|S2 boss pale core plinth|**Fixed**|Dark stepped bevels frame the shutter.|
|12|S8 carrier deck|**Fixed**|Plates, hazard pits, aircraft and markings.|
|13|S10 fortress edge clipping|**Not fixed**|The bastions are cut at x 0..14 and 256..270 (`crop-3`).|
|14|S3 Venetian-blind deck; island in the boss corridor|**Partly fixed**|The deck is now warm planks. The dreadnought still sits over the island (`0..60,40..200` in the boss frame).|
|15|S1 rubble, wafer mesas, loud props|**Partly fixed**|The props are muted. S1 mid is still **5 stacked horizontal bands**, mesa / grey wall / mesa / grey wall (`crop-1`). The rubble block with arrows at the top of S1 start is unchanged.|
|16|Infantry squad, boss drone|Fixed|Per a1. Nothing seen contradicts it.|
|17|Medals vs flamer|**Partly fixed**|Medals have dark rims now, but the chain sits *inside* the flamer column in most frames (S2 mid `135..150,95..110`).|
|18|One landmark-shadow tint|Mostly fixed|Per a5. S9's derrick and tower shadows still read bluer than S1's.|
|19|S5 hover-tank and cruiser barbettes|Partly fixed|Seams and rivets added. It is still rigidly symmetric left to right.|
|20|Stacked spawns, S9 wedges|Not verified|Masked by the teleport carry-over.|

**Score:** 6 fixed, 10 partly fixed, 2 not fixed (#8 known, #13), 1 not verified (#20), 1 per a1 (#16).

---

## 2. Stages with new terrain

Scores are 1–5: **T**errain, **U**nits, **B**oss, **F**X, **C**ohesion.

### Classic S1, Desert Airbase: T 3.0 · U 4.0 · B 4.5 (Siege Tank) · F 3.5 · C 3.3
Start is strong: the runway, a shell crater and a parked-plane shadow. Mid has collapsed into stripes.
1. **Mid is a layer cake** (mid, y 0..360): orange mesa, grey windowed wall, mesa, wall, mesa, each band running the full width. The filmstrip shows it holding for over a full screen, with no vertical break.
   - Break every band with a north–south feature: a taxiway, a canyon cut or a ramp.
   - Make the walls irregular in length, at most 60% of the width each, with stepped ends.
   - Turn the mesas into blobby plateau masses with long cliff shadows to the lower right, like the late frame.
2. **Late and `at2450` are flat sand.** %V>0.6 is 66–79% (S2 is 14–40%). A thin brown trench snake is the only mass.
   - Add one dark mass per screen: a rock field, a dark revetment or a parking apron.
   - Target V p05 ≤ 0.12 and %V>0.6 ≤ 55%.
3. **The start rubble block** (`60..115,0..25`) still carries the four "↖" arrow glyphs. They read as UI markers. Replace them with plain rubble shading.

### Classic S2, Swamp & Harbour (the approved bar): T 4.5 · U 4.0 · B 4.6 · F 3.5 · C 4.3
1. **The default weapon wrecks the approved look.** The reference frames are aqua Spread. On main, the default Fire Shark's LV4 flamer adds two arcs reaching both screen edges (y 200..330). It covers ~13% of the screen at LV4 and ~23% at LV6, which hides the swamp the owner approved. See §3.
2. **The medal chain overlaps the flame column** (mid `135..150,95..110`). Offset medal spawns ±18 px off the player's x line, or draw medals above the shot layer.
3. **The sea at mid is an empty sheet below y 140** (just the woven sea and cloud shadows). Add a set piece in the first open-sea screen: a buoy line, a wreck or a pier.

### Classic S3, Archipelago: T 4.6 · U 4.3 · B 4.5 · F 3.8 · C 4.5
1. **The boss covers the island** (boss frame `0..60,40..200`): the hull is drawn over the jungle canopy. Clear the last 360 px of `classic_s3.json` of islands.
2. **The lighthouse islet repeats** at start (`30..80,150..185`) and mid (`30..80,50..90`) with the same silhouette. Swap the second one for `sea_fort_ruin` or `beached_wreck`.
3. **The `sea_fort_ruin` interior** (late `25..60,55..95`) is a flat green square with grey walls that reads as a sticker. Add rubble and shadow inside the walls and a 3 px cast shadow to the lower right.

### Classic S6, Dune Fortress: T 3.4 · U 3.5 · B 3.6 · F 3.5 · C 3.3
The maze (late) is still excellent at 4.5. The open desert is still 2.5.
1. **Crosshatch salt patch** (mid `200..253,243..320`): a cobblestone hexagon of pale tiles. It looks like a different game. Replace it with dark cracked hardpan, or delete it.
2. **Open sand dominates.** Mid %V>0.6 is 79–81%, V p05 is 0.24–0.32 (S2 is 0.12), and the only darks are two rock outcrops.
   - Add a dark mass per screen: a ruined wall run, a dark oasis pool or a wreck field.
   - Lower base sand by one step.
3. **The orange flamer on orange sand** has the weakest shot contrast in the game (`crop`: S6 LV4/6). See §3, fix 2.

### Classic S8, Reef Armada (new woven sea): T 3.8 · U 4.2 · B 4.3 · F 3.8 · C 3.6
1. **S8 is a recolour of S3** (`crop-1`). It uses the same reef-island kit with the same tree clusters and coastline, the same lighthouse/fort islet slot, and the same boats. Only the navy is darker.
   - Give it its own shape language: coral atolls with pale sand rings, lagoon rings, sunken hulls, anti-ship nets and buoy lines.
   - Drop the jungle canopy entirely.
2. **The late offshore platforms repeat:** three identical 60×80 pads are stacked at x 0..60, cut by the left edge. Vary them (tank farm, helipad, crane) and pull them 10 px in from the edge.
3. **The supercarrier deck** is now detailed, but at ~38% of the frame it is still one flat grey slab. Add a darker angled landing area, tyre streaks and two tones of plate.

### Classic S9, Glacier: T 3.0 · U 3.6 · B 4.1 · F 3.5 · C 3.2
1. **Staircase geometry everywhere.** Rock outcrops and fjord edges are axis-aligned 8 px stair steps (mid `0..90,250..360`, `120..270,226..315`). The whole stage reads as a voxel map.
   - Bevel the cliffs with 45° and 22° chamfers.
   - Add brash ice and a 2 px foam line where ice meets water.
   - Give the rock masses rounded, cracked tops.
2. **The dark rock is the same dark-brown cutout as S1's trenches**, so it reads as a reused brush. Shift it to blue-black basalt with snow caps.
3. **Pale fighters and the seeker shot vanish on the snow.** The seeker swarm (yellow-green) covers 20% of the screen but has the lowest contrast there. See §3.

### Core S2, Azure Armada: T 3.6 · U 3.8 · B 3.4 · F 3.5 · C 3.6
1. **Mid and late are mostly empty sea.** There are 2–3 small pads per screen and no big mass. Add a large harbour mole, a dry dock or a sunken cruiser every 1–1.5 screens.
2. **Hit-flash on the gun pads** turns them into a blank cream disc (filmstrip frames 7–10, `~190,85`). Cap the flash at 55% tint, as on ships.
3. **The boss is clipped on the right** (`262..270,20..110`), and its white hull floats with no cast shadow onto the sea. Trim it to ≤ 250 px and add a lower-right hull shadow.

---

## 3. Planes and weapons

Coverage is the share of 270×360 pixels that differ from the hold-fire frame. It includes kills and explosions, so it is an upper bound.

| Weapon (plane) | S2 LV1/4/6 | S6 LV1/4/6 | S9 LV1/4/6 |
|---|---|---|---|
| Flamer (Fire Shark, red biplane) | 4.7 / 13.1 / **22.7** | 4.0 / 13.3 / **23.0** | 5.3 / 14.9 / **24.3** |
| Seeker (Volt Wasp) | 2.7 / 6.6 / 6.2 | 2.5 / 5.4 / 8.5 | 2.3 / **19.8 / 20.9** |
| Beam (Prism Lancer) | 4.3 / 7.4 / 11.4 | 4.1 / 9.7 / 14.1 | 4.2 / 10.2 / 14.7 |
| Spread (Cyan Shrike) | 2.9 / 5.8 / **22.4** | 2.5 / 6.8 / 12.9 | 1.5 / 4.8 / **23.9** |
| Flame (Torch Bulwark) | 2.1 / 5.7 / 10.0 | 2.8 / 7.6 / 10.3 | 2.0 / 6.2 / **24.0** |

**Planes.**
- **All five are distinct silhouettes:** biplane, small canard fighter, narrow dart, swept delta, twin-boom heavy. All read as the hero in hold-fire frames.
- **All five P1 hulls are the same red.** That is fine for P1, but enemies use red and orange accents too (S7 bombers, S1 fighters).
- **P2 gold separates cleanly from P1 red, but clashes with the enemy fighters.** S2's enemy fighters are gold and yellow (2P S2 mid: P2 at `140,325` against enemies at `140..175,30..60`), and medals are gold too. Move P2 to white/steel with a cyan trim.
- **The flamer and flame muzzles bury the plane.** At LV4+ the three muzzle bursts and the flame root cover the biplane: S2 boss `130..140,310..330`, 2P S3 boss P1 at `90,325` invisible. Cap the muzzle flare at 6 px and start the flame 8 px above the nose.

**Weapons.**
- **Flamer.** It looks powerful and has a strong identity. From LV4 it **carpets the screen**: two side arcs reach both screen edges at y≈200, and at LV6 five streams cover ~23%. It is orange on S6 sand and orange on orange explosions.
  - Clamp the arc span to ±80 px.
  - Thin the side streams to 50% width and 70% opacity.
  - Give it a white-yellow core and a dark-red rim, so it holds on sand.
- **Seeker.** A yellow-green dart swarm with a grey smoke trail. It reads as **confetti or noise, not power**, and it hides enemies in its target zone (S9 LV4 ~20%). On snow and sand it has almost no contrast.
  - Use fewer, bigger missiles (≤ 8 on screen at LV6) with a bright head and a short dark-outlined trail.
  - Cut the smoke particles by 70%.
- **Beam.** The best of the five: a compact green column with side rails, never bullet-like, at 11–15% coverage. Its only issue is that the LV6 side rails reach the full screen height. Fade them by y=60.
- **Spread.** Aqua darts, readable everywhere. At LV6 it fills a 270 px fan: 22–24% on S2 and S9, and it hides magenta bullets in its densest 60 px rows near the plane. Darts are inherently bullet-shaped, but aqua keeps them separate. Drop LV6 to 7 ways, or fade darts by 40% after 120 px.
- **Flame (Torch).** Rows of round orange-red fireballs. They are **bullet-like**, and they look like enemy explosions or orb shots. At LV6 on S9 it reaches 24%.
  - Make each pellet an elongated teardrop flame with a white core, merged into short wave arcs.
  - Never draw it as round balls.

**All five are mutually distinct by hue and shape. Only the Flame weapon is bullet-like.** Magenta enemy bullets stay readable on every material in every weapon capture.

---

## 4. Bosses, best to worst

1. **Rail Siege Dome (C4):** dome, rails, flanking car. Monumental and readable.
2. **Emerald Dreadnought (C3):** the warm deck fixed it. The wash and turrets are superb.
3. **Harbor Gantry Crawler (C2):** the plinth fix landed. The crane boom is a great silhouette.
4. **Airborne Otakebi (Core 6):** a bold rocket-pod sky fortress with clear weak points.
5. **S-1 Colossus (Core 1):** a crisp orange core in a grey treaded frame.
6. **Siege Tank (C1):** still a model miniboss. It needs its asymmetric detail.
7. **Glacier Hovercraft Trio (C9):** a clear trio with good spray, and they still echo S5.
8. **Reef Supercarrier (C8):** detailed now, but still a flat slab that dominates by size alone.
9. **Dune Camo Super-Bomber (C6):** the camo works, but the edge-to-edge wings clip.
10. **Vanguard Hover-Tank (C5):** riveted now, but a mirrored oval toy.
11. **Citadel Mega Fortress (C10):** strong brickwork and turrets, clipped on both edges, and the iris disc reads flat.
12. **Silver Heavy Bomber Wing (C7):** clean now but small (each bomber ~60 px), with no menace. It reads as an elite squad, not a stage boss.
13. **S-2 Dreadnought (Core 2):** a grey octagon catamaran, clipped right, with no shadow.
14. **S-4 Twin-Hull Leviathan (Core 4):** two grey tread boxes and a bar between them. A generic, symmetric silhouette.
15. **S-3 Rail-Fortress (Core 3):** a brown boiler on brown ground (V p05 0.09). The silhouette dissolves.
16. **S-5 Cryo-Carrier (Core 5):** a saturated royal-blue rectangle in a plastic finish, off-palette from every other unit.

**What the bottom five need** (`crop-3`):
- **#16 Cryo-Carrier:** repaint to the shared gunmetal ramp with ice-white plating and one cyan accent. Break the rectangle with a stepped bow and a shaped stern.
- **#15 Rail-Fortress:** add a pale steel rim and roof plating, so there is a light mass on top. Add a 45° cast shadow and 1 px `#0b0d1a` outlines.
- **#14 Leviathan:** asymmetric decks (one crane, one gun hull) and a shaped bow on each hull. Cut the tread mass by 30%.
- **#13 S-2 Dreadnought:** ≤ 250 px wide, a pointed bow, a lower-right hull shadow on the water and a coloured boot stripe.
- **#12 Bomber Wing:** scale the lead bomber up about 1.4× and add escort fighters for mass. Alternatively, make it a heavier single bomber with two wingmen.

---

## 5. HUD, frame, overlays and flight deck

**One game?** Mostly yes. The bezel, the pixel fonts, the amber/navy panels and the hazard stripes now match from 720p to 1440p. The layout scales by integer steps and looks identical at all three resolutions, so I found no resolution-specific breakage.

Clashes:
1. **The flight deck shows the planes as cyan CAD wireframes** (`crop-4`). The pixel-art hulls never appear before launch, so the most important sell, "this is your plane", is a schematic. Show the real sprite at 2–3× over the wireframe circle.
2. **The REACH tag overlaps the shot preview** on cards 04 and 05 (1080p: `REACH 87%` at x 1355–1480, y 415–445; `REACH 52%` at 1715–1835, 510–545), sitting on top of the pattern it describes. Pin it to the card header.
3. **The 1080p wings:** below the panels, about 55% of the left wing (y 530–1080) and 30% of the right is blank plating. Fill it with something useful: a medal/chain gauge, a pilot portrait, or a boss silhouette during the boss fight.
4. **The bezel's hazard stripes** sit 4 px from the playfield and are as saturated as the flamer. Desaturate them by 40%, or use dark-on-dark chevrons.
5. **Refit cards are text-only.** Two-thirds of each card is empty and there is no icon. Add the existing module and overhaul icons at 2× and a one-line stat delta.
6. **Debrief:** the left half below the stat grid is empty, and BOSS shows "NOT ENGAGED" in a grey pill. Put the build chips or a medal tally there.
7. **CRT modes:** both are readable. `crt=crt` adds RGB fringing on flame edges. It is acceptable, and no element became illegible.

---

## 6. Moment-to-moment readability

- **The player is not instantly findable** in these captures:
  - the S2/S3/S6 boss frames, flamer LV4, at `130..140,310..330`: muzzle bursts cover the plane;
  - 2P S3 boss, P1 at `~90,325`;
  - Core 5 boss: four overlapping cyan shield rings centred on the player (`~120,290..340`). Replace them with one 1 px ring.
- **Pickups:** the medal chain overlaps the flamer column (S2/S3/Core 2 mid, `135..150,95..110`).
- **Bullets are hidden only** inside the dense near rows of Spread LV6 (`105..165,300..340`) and Seeker LV6 (`100..175,150..300`). In every other capture, magenta reads first.

---

## 7. Technical art defects

- **Legacy sprites still drawn under the flag** (lookup sweep, all 16 stages):
  - `wing_pod_lv6`: the LV6 option pod, every stage;
  - enemy bullets `bullet_enemy_needle/orb/med/diamond_*`. They read well, but they are legacy art;
  - `ordnance_missile`, `ordnance_heavy_rocket`, `ordnance_mine`: S3, S4, S5, S6, S7, S9, S10, Core 2 and Core 4;
  - `fx_afterburner_0`;
  - `fx_steam_jet_0..2`: S8 boss.
- **Edge clipping:** S10 fortress (both sides), S6 bomber wingtips, Core 2 dreadnought (right), and S8 late platforms (left).
- **Banner:** the S1 elite banner is clipped and semi-transparent at the right edge (`235..270,50..73`).
- **Repetition:** S3 lighthouse islet (start and mid); S8 platform pads (3 identical).
- **Shadows:**
  - Core 2 boss has none;
  - S9 shadows are bluer than S1's;
  - I saw no doubled shadows this time.
- **Shimmer and seams:** none seen in the S1, S6, S9 and Core 2 strips at 1×. The sea weave scrolls cleanly, and no tile seams showed.
- **Mixed pixel density:** none in the playfield. The flight-deck wireframes are vector-thin lines on a 2× pixel UI.

---

## 8. Numeric consistency (`pnpm gfx:metrics`, hold-fire mid frames, 270×360)

| frame | mean S | V p05 | V p95 | %V>0.6 | uniq | macro/micro |
|---|---:|---:|---:|---:|---:|---:|
| classic-s1-mid | 0.42 | 0.13 | 0.84 | **66%** | 508 | **0.64** |
| classic-s2-mid | 0.88 | 0.12 | 0.54 | 4% | 279 | 0.63 |
| classic-s3-mid | 0.88 | 0.17 | 0.66 | 6% | 595 | 0.61 |
| classic-s6-mid | 0.50 | **0.24** | 0.86 | **79%** | 502 | 1.33 |
| classic-s8-mid | 0.87 | 0.12 | 0.80 | 8% | 1282 | 0.65 |
| classic-s9-mid | 0.20 | 0.18 | 0.83 | **74%** | 422 | 1.27 |
| core-s2-mid | 0.79 | 0.11 | 0.73 | 9% | 1298 | 0.55 |
| REF mixed land (n=4) | 0.62 | 0.05 | 0.82 | 39% | 3581 | 1.79 |
| REF open sea (n=4) | 0.84 | 0.14 | 0.49 | 3% | 3015 | 0.44 |

With flamer fire (all 48 non-boss frames), the means are: S 0.45, V p05 0.16, %V>0.6 28%, unique colours 5,076 (legacy stages 4.6k–8.7k).

**Outliers:**
- **S1, S6 and S9 are the bright sheets.** Their %V>0.6 is 66–79%, against 39% for the mixed-land reference. Their V p05 is 0.18–0.24, against 0.05. That is the "no dark anchor" problem from wave 4, still unsolved.
- **S1's macro/micro is 0.64.** That is the banding: big flat bands with fine detail inside them. Mixed land wants about 1.8.
- **The sea stages (S2, S3, S8, Core 2) sit right on the open-sea reference.** Good.
- **Unique colours:** S8 and Core 2 have 1.3k, about twice S2 and S3, from cloud shadows over the weave. That is acceptable.
- **Palette discipline is clean.** The 279–600 unique colours on S1, S2, S3, S6 and S9 confirm it.

---

## 9. Verdict against "at least the level of the 1990 original"

- **Clearly exceeds the original:**
  - Bosses: 6 of 16 beat anything in the original for detail, damage states and silhouette.
  - Sea and archipelago stages: S2 and S3, plus S8 as a stage.
  - Ships and fortress units, effects, explosions, magenta bullet readability, and the per-plane identity.
- **Level with it:**
  - S2 land, the S6 maze and S8 overall.
  - The HUD, which at last belongs to the game.
- **Still short of it:**
  - S1 mid (bands) and the open-desert and snow sheets. They lack the original's big dark masses (its V p05 is 0.01–0.05) and its set pieces every screen.
  - S9's voxel coastline.
  - The flamer default, which carpets the playfield. The original's shots never cover a fifth of the screen.
  - The bottom-five Core bosses.
  - The legacy terrain, still on 9 of 16 stages and the biggest gap of all (known).

### Ranked top-20 for the final polish wave
1. Finish the legacy terrain: C4, C5, C7, C10 and Core 1, 3, 4, 5, 6. This is in progress.
2. **Tame the flamer:** clamp the side-arc span to ±80 px, put the side streams at 50% width and 70% opacity, add a white core and dark-red rim, and start the flame 8 px above the nose.
3. **Rebuild S1 mid:** break the 5 full-width bands with N–S cuts, irregular walls and plateau masses. Targets: %V>0.6 ≤ 55%, V p05 ≤ 0.12.
4. **S9:** chamfer the staircase cliffs and fjords, add brash ice and a foam edge, and make the rock blue-black basalt.
5. **Give S8 its own shape language:** atolls, lagoon rings, wrecks, nets. No S3 jungle kit.
6. **Redesign the Flame (Torch) pellets** as teardrop wave arcs, not round balls.
7. **Seeker:** ≤ 8 large missiles with dark outlines, and 70% less smoke.
8. **Repaint Core 5 Cryo-Carrier** to the shared ramps and reshape its hull.
9. **Core 3 Rail-Fortress:** a pale top mass, outlines and a cast shadow.
10. **Stop boss edge clipping** on S10, S6 and Core 2: ≤ 250 px wide, or clamp the sway.
11. **S6:** delete the salt patch and add one dark mass per screen.
12. **Show the real plane sprites on the flight deck,** and pin the REACH tags to the card headers.
13. **Change P2's livery** to white/steel with cyan trim, away from gold enemies and medals.
14. **Core 4 Leviathan:** asymmetric decks and shaped bows.
15. **Core 2:** a big mass every 1–1.5 screens, and a shadow under the boss.
16. **Replace the legacy `wing_pod_lv6`, `ordnance_*`, `fx_afterburner_0` and `fx_steam_jet_*`.**
17. **Remove the Core 5 player shield stack**, the 4 rings, in favour of one 1 px ring.
18. **Fill the 1080p wing voids** and desaturate the bezel's hazard stripes by 40%.
19. **S3:** clear the boss corridor of islands, and replace the repeated lighthouse islet.
20. **Spread LV6:** 7 ways, or fade by 40% past 120 px. Keep medals off the shot column with a ±18 px offset.
