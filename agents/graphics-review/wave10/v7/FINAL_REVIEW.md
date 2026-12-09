# Wave 10 v7: closing art review of the v0.8 overhaul (`cf28ccb`, default look)

## Method

**Captures** (`cf28ccb`, port 4920, seed 7, gitignored `captures/v7-*`):
- **Default look, 1080p:** 16 stages × start/mid/late/boss, canvas and page; hold-fire mid and boss; five planes × LV 1/4/6 on Core 1, C3, C6, C9 and C7 (grass, sea, sand, snow, city); 2P on C2, C6, Core 3 and C3; 20-frame mid filmstrips on C1, C4, C7 and C9; 20-frame runs across the Core 3 and Core 5 segment-0/1 seam; the C1 elite at `at2450`.
- **Legacy look (`?v8art=0`):** 16 stages at mid and boss, plus hold-fire mid.
- **UI** (`tools/uiart/captureUi.mjs`) at 720p, 1080p and 1440p: flight deck, start, warning, boss, pause, refit, debrief, game over, attract (`?attract=1`), co-op.
- **CRT:** both modes at 3× and 4×.

Metrics are in `final-metrics.md`; the 1990 frames were viewed in place. Coordinates are logical 270×360 unless a resolution is given. Not reported: the translucent invulnerable player and teleport carry-over (the C2 mid tank on open sea, repeated Classic props at mid and late).

**Headline.** Yes: the overhaul reached Fire Shark level and is clearly above it in units, bosses, water, planes, HUD and front end. Terrain is level on average. It falls short at the player's own shot column (medal pile, flamer root) and on three soft stages (C7, C9, the Core 2 transit). The must-fix list is short and cheap.

## 1. Verdict against the 1990 original, element by element

| Element | Verdict | Evidence |
|---|---|---|
| Terrain | **Level with it** | Value range matches (land V p95 0.83 vs 0.82, %V>0.6 35% vs 39%); big-shape contrast is weaker (macro/micro 1.11 vs 1.79). C2, C3, C6 and C8 out-build the original; C7, C9 and the Core corridors do not. |
| Water | **Clearly exceeds** | Woven sea with cloud shadows, wakes and lagoon rings; richer than the original's stripe sea at the same saturation (0.84). |
| Units | **Clearly exceeds** | Every enemy is lit upper-left with a 45° SE shadow and an outline, and reads at 1× on every material, with more detail than the 1990 sprites. |
| Bosses | **Clearly exceeds** | 11 of 16 score ≥ 4.0 (§2). The C3 Dreadnought, C2 Gantry, Core 6 Otakebi and C4 Dome are better than anything in the original. |
| Player planes | **Clearly exceeds** | Five distinct banking hulls; P1 red, P2 pale steel with cyan trim. The original had one biplane. |
| Weapons & effects | **Level with it** | Beam, Spread and Torch are excellent. The flamer's side arcs still reach both edges from LV4 (y≈190–250); Seeker LV6 is still 20–30 darts. |
| Explosions & aftermath | **Level with it** | Three explosion sizes with lit smoke (C9 boss, C10); opaque craters (C1 start). The original's scorch decals were bolder. |
| Readability under fire | **Still short of it** | Magenta bullets read everywhere, better than the original. But medals pile up *inside* the shot column on every stage, and the flamer root sits on the hero in boss and 2P frames. |
| HUD / frame | **Clearly exceeds** | Cabinet wings, shaded pixel font and in-field boss bar scale cleanly at 2×/3×/4×. The original had a plain text column. |
| Title / front end | **Clearly exceeds** | Full-height attract art, swept-fin logo, 35° hero bank, real sprites on the flight deck. |
| Animation | **Level with it** | Prop and exhaust frames, banks, flicker, wakes. No shimmer or popping in six strips. |
| Overall cohesion | **Level with it** | Units, bosses and UI are one hand. The terrain splits into a "Classic maps" family and a "Core corridors" family (§5). |

**Overall: reached, with margin in 6 of 12 elements, level in 5 and a deficit only in readability under fire.** Fixing the medal spawn (must-fix 1) and the flamer root (should-fix 2) would put every element at or above the 1990 bar.

## 2. Rankings (1–5, the v3/v4 scale)

### Stages

1. **C2 Swamp & Harbour 4.3.** The approved slice holds; the sea below y 140 at mid is sparse.
2. **C3 Archipelago 4.3.** Superb sea. The islands are a flat teal crackle (mid `0..120,40..160`) that reads as cracked mud rather than jungle.
3. **C8 Reef Armada 4.1.** Its own atoll and lagoon kit now. The late pads are stacked against the left edge (`7..90,30..360`).
4. **C6 Dune Fortress 4.0.** The maze plus new dark rock masses. %V>0.6 54% (was 79%). The salt patch is gone.
5. **C5 Military Base 3.9.** Big lift; tidy, still a little map-legend.
6. **C10 Citadel 3.9.** Brick, flagstone and moat; pale tanks pop.
7. **Core 6 Sky Citadel 3.9.** Distinctive clouds. The mid deck is another vertical corridor (`30..230,0..360`).
8. **C1 Desert Airbase 3.8.** The start runway is model work. The mid mesas have toothed, comb-like dark rims (`183..270,0..115`, `2..126,20..235`).
9. **C4 Rail Canyon 3.8.** Strong darks and rail yards. The canyon rims are still notched stairs (start `0..270,10..60`).
10. **Core 5 Frostbound 3.8.** It now has its own identity (pack-ice floes on dark sea). A floating bridge slab sits mid-lane (§4).
11. **Core 1 Emerald 3.7.** An E–W river now crosses it. The grey rocks are still smoke-like blobs (mid `88..111,310..345`).
12. **Core 3 Foundry 3.6.** The grates are fixed. The lava trenches still mirror at x 0..37 and 235..270 for the whole stage.
13. **Core 4 Scorched Dune 3.6.** Up from 2.9: dark canal, wadi, basalt. Two banded cliff walls still frame every screen.
14. **Core 2 Azure 3.5.** More set pieces, but mid and late show the same composition: the crescent lighthouse island at `201..256,190..250`, turret pad and tank farm.
15. **C7 City 3.4.** Unmistakable, but still a flat block carpet. Tanks are parked on roofs (mid `200..240,37..75`).
16. **C9 Glacier 3.4.** A two-tone jigsaw of white snow and black water. The edges are rounded stairs (mid `0..270,70..100`), and it is the brightest land at 65%.

### Bosses

1. **C3 Emerald Dreadnought 4.7.** Reference quality.
2. **C2 Harbor Gantry Crawler 4.6.** The crane silhouette reads instantly.
3. **Core 6 Airborne Otakebi 4.5.** Grey blob to rocket-pod warship: the biggest boss gain.
4. **C4 Rail Siege Dome 4.4.** Monumental on its track.
5. **Core 1 S-1 Colossus 4.3.** Crisp core in a tracked frame.
6. **C8 Reef Supercarrier 4.2.** It now has an angled deck, plate tones and parked aircraft.
7. **C10 Citadel Mega Fortress 4.1.** Strong brick and turrets. The platform touches x 270 (hold-fire boss).
8. **C1 Siege Tank (miniboss) 4.0.** Clean, still symmetric.
9. **C6 Dune Camo Super-Bomber 4.0.** Great camo. The left wingtip touches x 0.
10. **C9 Glacier Hovercraft Trio 4.0.** Clear trio with spray.
11. **Core 2 S-2 Dreadnought 4.0.** Now inside the frame (56..231), with a shadow and a bow wake.
12. **Core 3 S-3 Rail-Fortress 3.9.** The pale top mass and lamps read on steel. Busy.
13. **Core 5 S-5 Cryo-Carrier 3.9.** On the gunmetal ramp now, no longer royal blue.
14. **C5 Vanguard Hover-Tank 3.8.** Rich, but still rigidly mirrored.
15. **C7 Silver Heavy Bomber Wing 3.7.** The lead bomber is larger with wingmen. Still a squad, not a boss.
16. **Core 4 S-4 Twin-Hull Leviathan 3.7.** Decks are asymmetric now, but the hull is compressed and box-like at 1×.

No boss is below 3.7. All of the v3 bottom five (Core 5, 3, 4, 2 and C7) have left the bottom of the scale.

## 3. Status of the previous top-20 lists

### v3 (wave 6): 14 fixed, 6 partly, 0 not

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Legacy terrain | Fixed | All 16 stages run on tile or chunk kits. |
| 2 | Tame the flamer | **Partly** | Side streams are thinner. The LV4 arcs still reach both edges and the LV6 arcs reach the top corners (C1, C2 and C6 mid). |
| 3 | Rebuild S1 mid | Fixed | %V>0.6 32% and V p05 0.10 meet the targets. Remaining nit: the toothed rims (§4). |
| 4 | S9 chamfers, basalt, foam | **Partly** | Basalt and frost rims are in. The edges are still stair-stepped, and the stage is 65% bright. |
| 5 | S8 own shape language | Fixed | Atolls with sand rings and lagoons. |
| 6 | Torch teardrop arcs | Fixed | Chevron flame waves, not balls. |
| 7 | Seeker ≤ 8 missiles | **Partly** | Smoke is cut. LV6 is still 20–30 darts (C9 mid). |
| 8 | Core 5 boss repaint | Fixed | Gunmetal and ice-white. |
| 9 | Core 3 boss readability | Fixed | Pale top mass and lamps. |
| 10 | Boss edge clipping | **Partly** | Core 2 is fixed. The C6 wingtip still touches x 0 and the C10 platform touches x 270. |
| 11 | S6 salt patch, dark mass | Fixed | V p05 0.11, %V>0.6 54%. |
| 12 | Flight-deck sprites, REACH tags | Fixed | At all three resolutions. |
| 13 | P2 livery | Fixed | Pale steel with cyan trim; distinct in all 2P frames. |
| 14 | Core 4 boss asymmetry | Fixed | Crane deck vs gun deck. |
| 15 | Core 2 set pieces, boss shadow | **Partly** | The shadow is in. Mid and late repeat the same layout. |
| 16 | Legacy sprites | Fixed | Zero L1–L6 legacy lookups (Outcome §1). Enemy bullets stay code-baked by design and read well. |
| 17 | Core 5 single ring | Fixed | One 1 px ring at the boss. |
| 18 | 1080p wing voids, stripes | Fixed | Gauge, grille and vent bays fill the wings. |
| 19 | S3 corridor, islet | Fixed | The boss sits on open sea; the lighthouse appears only at start. |
| 20 | Spread LV6 fade, medals off the column | **Partly** | The far fade is in. **Medals still spawn in the shot column.** |

### v4 (wave 7): 10 fixed, 10 partly, 0 not

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Title key art, plane in frame | Fixed | The 1080p attract shows the harbour and three warships. |
| 2 | Core 5 identity | Fixed | Frozen sea; but see the floating slab (§4). |
| 3 | Core 4 crackle, walls, sand | Fixed | V p95 0.84, %V>0.6 43%. |
| 4 | Core 3 grates | Fixed | Dark iron with slits; the flamer reads. |
| 5 | Lookalikes | **Partly** | C10 rings are replaced and I saw no C7 jet or Core 6 blimp. The **C4 "pump-house face" is an enemy**, the shutter bunker (it fires from its grille in C4 film frames 01–02), so it is a style nit, not a lookalike. |
| 6 | C7 masses, macro/micro ≥ 1.0 | **Partly** | 1.09 is met. It still reads as a block carpet. |
| 7 | Chamfer staircases | **Partly** | Core 5 and the C7 highway are done. C4 rims and C9 are not. |
| 8 | Core 4 canal | Fixed | Dark green-teal. |
| 9 | Core E–W features, no mirroring | **Partly** | Core 1 river and Core 4 wadi are in. Core 3 is still mirrored; all six are still corridors. |
| 10 | C5 canopies, grass, runway | Fixed | Irregular canopies; olive tanks read. |
| 11 | C10 bolts, late set piece | **Partly** | Fewer bolts. The late set piece is a rail yard and a tower, which is thin. |
| 12 | Core 6 airships, clouds, deck | **Partly** | Cooler clouds and brown hulls read. The deck still repeats modules. |
| 13 | C4 dark mass, trench, rails | **Partly** | Mid 41% bright; the trench has a floor. |
| 14 | Core 1 grass, rocks | **Partly** | S 0.51 is met. The rocks are still pale blobs. |
| 15 | Logo fin, scrim | Fixed | |
| 16 | Hero bank | Fixed | |
| 17 | REACH tags, empty bar | Fixed | |
| 18 | C7 hatch, tanks on streets, pier | **Partly** | Tanks are still on roofs (mid `200..240,37..75`). |
| 19 | Core 1 arena | **Partly** | A dark pit band was added; the arena is still symmetric. |
| 20 | PixelLab pass | Fixed | Per the q2–q6 notes; the kits show it. |

## 4. Remaining defects

### Must-fix before calling it done (noticed in the first ten minutes)

1. **The medal chain piles into the shot column on every stage.**
   - Five overlapping coins form a "caterpillar" stacked on the player's own stream: C1 mid `132..178,187..222`, C2 mid `126..171,142..165`, C3 mid `105..150,140..155`; C5, C7 and Core 2 likewise.
   - On Stage 1 the "SQUADRON CLEAR +1500" text lands on the same spot (C1 mid `95..215,185..195`).
   - Spread medals ±18 px from the shot axis and space them 10 px apart. This was asked in v3 and never done.
2. **The Torch Bulwark is advertised as a cobalt torch but fires orange.**
   - The flight-deck card 05 draws a blue shot preview (720p `1180..1250,465..545`).
   - `WEAPON_HUE`, `WEAPON_TAGLINE` ("SHORT-RANGE COBALT TORCH") and the blurb in `src/ui/format.ts`, plus `ShotPatternPreview.tsx`, still say cobalt.
   - This is the first screen a player reads.
3. **Core 5 has a floating bridge slab in open water.** A grey grated slab with nothing to connect sits in the player's lane: start `107..172,110..137`, mid `102..167,205..230`, and it recurs in the late frame and the seam run. It looks like a rendering bug. Either draw it as a floe bridge between two floes, or suppress the sprite where the semantic bridge has no banks.

### Should-fix

1. **Flamer arcs.** At LV4 the two side arcs run from the nose to x 0 and x 270 (y≈190–250 in every mid frame). At LV6, four arcs reach the top corners. Clamp the arcs to ±80 px as v3 asked. The default plane sets the first impression.
2. **Flamer root on the hero.** In the 2P co-op boss frame (1080p), P1 at `103..130,300..347` is under the flame root. Opacity is an artefact, but the overlap is not. Start the stream 8 px above the nose.
3. **Seeker LV6 is confetti.** 20–30 yellow-green darts have almost no contrast on snow (C9 mid) or sand (C6 mid).
4. **Same-hue shots on terrain.**
   - Torch on sand: C6 mid `60..210,100..330`.
   - Beam on grass: Core 1, x 110..160. The green beam is weakest here.
5. **Core repetition.** Core 1's mid and late frames are **pixel-identical** in the terrain (x 0..50, y 0..200, RMSE 0). Core 2's are near-identical (the crescent island and turret pad at the same spots). This may be the direct-launch harness, so check a natural run. If it is real, elastic transits replay one chunk.
6. **Boss edge contact.** The C6 bomber's left wingtip touches x 0 and the C10 platform touches x 270 (hold-fire boss). Clamp the sway by 8 px.
7. **C1 elite banner** still slides in clipped and half-transparent at the right edge (`at2450`, `233..270,47..73`).
8. **The audio caption sticker** ("[CHIME]", a yellow box) sits inside the playfield: C9 late `229..270,2..12`, C1 `at2450`. It is on by default (`audioAlertBanners: true`) and reads as debug text. Fold it into the banner, or default it off.
9. **Staircase edges** on C4 canyon rims (start `0..270,10..60`) and C9 fjords (mid `0..270,70..100`). **Toothed mesa rims** on C1 mid (`183..270,0..115`).
10. **C8 mid sunken wreck** (`12..75,200..248`): a muddy, noisy hull that reads as a dog's face. Redraw it, or swap it for the C3 beached wreck.
11. **C7 tanks on roofs** (mid `200..240,37..75`). The heavy-tank turret's white blotch also reads as a skull.
12. **Refit Bay.** All three overhaul cards share one identical "atom" icon (720p `180..215`, `497..533`, `813..850` × `350..385`), and each card is about 40% empty below its text.

### Nice-to-have

- **Debrief:** "STAGE NO-HIT" and "FULL DISMANTLE!" wrap with a hyphen break at 720p (`605..710,255..292`).
- **Flight deck:** the selected card's LV tag overlaps its portrait frame (720p `655..705,515..540`; 1440p `1310..1395,1010..1060`).
- **Shapes and props:**
  - Core 2's crescent island is a toy "C" with a white sticker outline.
  - C3's island crackle reads as dried mud.
  - The C4 shutter bunker (an enemy) is a cartoon face (mid `54..97,67..106`).
  - Core 1's rocks need lit tops and hard shadows.
- **2P Core 3:** the pale-steel P2 is low-contrast on the pale deck (`130..150,305..330`).
- **C5 boss and C1 Siege Tank:** add one asymmetric detail each.
- **Attract screen:** a static curtain; add a demo or score loop.
- **Phase 6:** delete the `?v8art=0` paths. The opt-out renders the new flamer over old terrain, a hybrid nobody should ship.

**Checked and clean:**
- no tile seams or shimmer in four filmstrips;
- no break across the Core 3 or Core 5 segment seam;
- no doubled shadows, and every shadow falls lower-right;
- no mixed pixel densities in the playfield;
- no UI overflow at 720p, 1080p or 1440p (the tool's overflow check passed every scene);
- both CRT modes are legible at 3× and 4×.

## 5. Consistency: one game, one team?

**Yes for everything that moves or speaks.**
- Units, bosses, pickups and planes share the light direction, the `#0b0d1a` outline, the 45° SE shadow and one value ramp.
- The bullets are one system: magenta with a white core.
- The HUD and every overlay share the `--px` grid, the Sharker Pixel fonts and the navy/amber panels.
- The attract art and logo use the sprites' chunky-outline style.

**The drift is all in terrain, along two seams.**
1. **Classic maps vs Core corridors.** The Classic stages are compositions, with masses crossing the screen. All six Core stages are vertical lanes with a wall or trench at both edges (Core 3 mirrored lava, Core 4 cliff walls, Core 5 late and Core 6 mid steel decks). The Core campaign reads like a different level designer.
2. **Rendering family.**
   - C7 and C9 are flat, two-to-three-value geometric fills.
   - C2, C3, C6 and C8 are textured, painterly tiles.
   - The C8 wreck carries uncleaned noise.

Saturation drifts too: C9 (0.27) and C1 (0.36) sit far below the sea stages (0.84–0.88). As biome identity that is defensible, but C9 beside C8 looks like two palettes.

## 6. Protect from further "fixes"

- **The woven sea** (C2, C3, C8, Core 2, with the boss wakes): the best material in the game.
- **The magenta-core bullet system:** it read on every stage, every weapon and both CRT modes.
- **The bosses C3, C2, Core 6, C4 and Core 1.** Do not "balance" them smaller.
- **The planes and the P1/P2 liveries.**
- **The attract screen and the 1440p flight deck**, the most finished screen in the project.
- **The C6 maze, the C2 slice and the C1 start runway.**
- **Beam, the Torch chevrons, and the 1080p cabinet wings.**

## 7. Next steps (ranked, at most 12)

| # | Step | Impact | Effort |
|---|---|---|---|
| 1 | Medal spawn offset ±18 px and spacing, so medals stay out of the shot column | High: every stage, first minute | S (render/sim spawn tweak, re-freeze check) |
| 2 | Torch UI copy and preview to orange/gold | High: first screen, misleading | XS |
| 3 | Core 5 orphan bridge: draw banks or hide it | Med–High | S |
| 4 | Flamer: clamp arcs to ±80 px; start 8 px above the nose | High: default plane | S |
| 5 | Verify Core 1/2 transit repetition in a natural run; add chunk variants if real | Med | S to check, M to fix |
| 6 | Seeker: ≤ 8 larger outlined missiles | Med | M |
| 7 | C9 rebuild pass: chamfered fjords, brash ice, a dark mass per screen, S +0.1 | Med–High: weakest Classic | M |
| 8 | C7: 2–3 big value masses per screen, tanks off roofs | Med | M |
| 9 | Core family: break one wall per screen; unmirror Core 3 | Med: cohesion | M–L |
| 10 | Boss sway clamp (C6, C10); elite banner fully on-screen; caption sticker into the banner | Low–Med | XS–S |
| 11 | Refit Bay: per-family icons and a stat delta in the empty space | Low–Med | S |
| 12 | Phase 6: delete the `?v8art=0` legacy paths and tests | Low visible, high hygiene | M |

**Before/after images** (our game only, 2×, same stage, checkpoint and seed):
- `before-after-classic-s1-mid.png`
- `before-after-core-s5-mid.png`
- `before-after-core-s6-boss.png`
- `before-after-classic-s7-mid.png`
