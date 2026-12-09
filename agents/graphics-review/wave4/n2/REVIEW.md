# Wave 4 In-Game Art Direction Review (`n2`)

**Method:** Independent review of all 10 Classic stages **as played** (`?v8art=1`, port 4371, seed 7, `wpn_flamer` P1): 1920×1080 `start/mid/late/boss` (plus `s1` Siege Tank `at2450` and tick-687 boss damage frames for S3/S6/S7/S8/S10), 20-frame mid filmstrips (`step=4`) for new-terrain stages (S1, S2, S3, S6, S9), and 1280×720 full-page captures (S2, S3). Judged against Stage 2 final (`agents/graphics-review/stage2/final/*.png`) and 1990 Mega Drive frames (`ref-original/*.png`, uncopied). Coordinates are logical `(x,y)` on `270×360`. Harness artefacts ignored: semi-transparent invulnerable player; `capture.mjs` scroll-teleport carryover (`s2-mid` carrying `s2-start` hangar/tank-wreck onto open sea, verified via filmstrip).

![UI Clashes](crop-1-ui-clashes.png) ![Terrain Defects](crop-2-terrain-defects.png) ![Boss Defects](crop-3-boss-defects.png) ![Sprite Readability](crop-4-sprite-readability.png) ![Boss Standouts](crop-5-boss-standouts.png)

---

## 1. Per-Stage Scores & Top 3 Defects

*Scale 1–5. S4, S5, S7, S8, S10 use LEGACY terrain (`—`); cohesion reflects how badly old terrain undercuts new sprites/bosses.*

|Stage|Terrain|Units|Boss|FX|Cohesion|Verdict|
|---|---:|---:|---:|---:|---:|---|
|**S1 Airbase**|3.5|4.0|4.5|4.0|3.8|Crisp desert airbase; striped mesas, loud props|
|**S2 Swamp/Harbor**|4.5|4.0|4.5|4.0|4.4|Approved bar; `f1` pale core plinth regression|
|**S3 Archipelago**|4.7|4.3|4.6|4.0|4.5|Best stage; white ship flash & pale boss deck|
|**S4 Foundry Rail**|—|4.0|4.9|4.0|2.6|#1 boss trapped over muddy 1995-noise ground|
|**S5 Industrial**|—|3.8|3.6|4.0|2.4|Smooth toy hovercraft over murky blotched asphalt|
|**S6 Dunes Maze**|3.0|3.3|3.4|4.0|3.1|4.5 maze vs 2.0 dunes; doubled boss shadows|
|**S7 Metropolis**|—|3.4|2.7|4.0|2.1|Weakest boss + tiny infantry lost on roof noise|
|**S8 Reef Armada**|—|4.2|4.1|4.0|2.5|19,463-colour blurry `WaterFilter` ruins crisp ships|
|**S9 Glacier Pipe**|2.4|3.0|4.1|3.5|2.8|Blinding snow swallows units; jagged fjords|
|**S10 Citadel**|—|4.2|4.4|4.0|2.7|Epic final fortress clipped at edges on dark grid|

- **S1 (`classic-s1`):**
  1. Repeating 4-column rubble block (`s1-start` `85..185,0..32`) and wafer-striped horizontal mesas + 64 px grates (`s1-mid` filmstrip): add 3–4 irregular rock tiles, stepped cliff ledges, and deeper cliff shadows (drop `V p05` from 0.28 to ≤0.16).
  2. Decorative landmarks out-contrast enemies (`s1-at2850` `190,38` red bowsers; `s1-start` `36,262` checkered tower; `s1-at2450` `168,12` `gun_pit`): mute landmark reds/oranges 25% S / 1 step V; remove turret ring from `gun_pit`.
  3. Uniform 2 px sand ticks & gridded bushes (`s1-late`): stagger wind ripples across 2×2 metatiles and round scrub clusters.
- **S2 (`classic-s2`):**
  1. Flat pale core plinth (`s2-boss` `115..170,48..105`): restore stepped dark gunmetal bevels (`#414a5a`/`#677284`) framing the shutter bay (`assets/sprites/s2-boss/`).
  2. Gold medals merge into yellow-orange `wpn_flamer` (`s2-mid` `140,150`): add 1 px `#0b0d1a` outer rim + cool-white glint ring on active medals.
  3. Hangar radial burst spawns inside white hit-flash roof (`s2-start` `222,75`): cap hit-flash to 55% warm-ivory tint and offset emitter 6 px south.
- **S3 (`classic-s3`):**
  1. Full-white hit-flash erases 98 px `enemy_destroyer` detail (`s3-mid` filmstrip f07–14 `100,10..110`) and `s3-boss` barrels (`115,170`): replace solid-white flash with 55% warm-ivory tint preserving `#0b0d1a` outlines.
  2. Dreadnought `#eee6cc` vertical-striped deck (`s3-boss` `95..235,12..230`) reads as Venetian blinds: warm to `ship_deck_warm` (`#d2a66e`) with staggered plank joins matching `f1` warships.
  3. Dreadnought clips over island beach/trees (`s3-boss` `88,145`; tick-687 `185,85`): keep boss scroll corridor clear of islands in `assets/maps/classic_s3.json`.
- **S4 (`classic-s4`, legacy terrain):** *Severe drag:* muddy brown noise, black voids, and concentric stripes (`s4-start` `y=270..360`; `%V>0.6` 13%, `uniq` 5,875) leave crisp v8 bunkers and #1 boss floating over mud.
  1. `heavy_crawler` flat terracotta roof (`s4-late` `62,71`): add dark recessed hatches/vents and shift chassis toward gunmetal with oxide trim.
  2. `coastal_battery` bright cream pit (`s4-start` `73,93`): darken outer skirt 1 step and add 2 px dark rubble apron.
  3. `s4-boss` shuttle casts straight-right shadow (`180..195,40..175`): angle 45° lower-right (`+6,+7`, alpha 0.62).
- **S5 (`classic-s5`, legacy terrain):** *Severe drag:* dark blotched asphalt (`mean S` 0.27, `%V>0.6` 13%) and streaky water (`s5-mid` left) flatten tanks and cruisers.
  1. `Vanguard Hover-Tank` (`s5-boss` `45..225,22..180`) reads smooth/plastic and strictly L–R mirrored: add asymmetric deck rig/radar, panel seams/bolts, and darker recessed turret aprons.
  2. `heavy_cruiser` pale barbette merges into turret (`s5-mid` `62,54`): ring barbettes in dark `crane_gunmetal` and cut 1 px barrel gaps.
  3. Olive `enemy_light_tank` sinks into grime (`s5-mid` `104,170`): lift turret top highlight +0.08 V and thicken lit bevel.
- **S6 (`classic-s6`):**
  1. Clipart "banana" dunes & crosshatch salt-patch (`s6-mid` `15..75,100..180`; `205..255,240..320`) clash with the 4.5/5 fortress maze: feather wind-rippled dune slopes into base sand (cap sand ≤V 0.88; currently `V=1.000 #fff4d8`) and replace diamond patch with varied hardpan.
  2. Tan `dune_skimmer` / `slag_minelayer` blend into sand (`s6-start` `62,82`, `208,82`): add dark gunmetal rims and oxide dorsal bands.
  3. `s6-boss` doubled oval shadows (`115..220,175..205`), navy hull vs "Dune Camo" name, and pasted white/red dome turrets: collapse sub-part ovals into one 45° lower-right silhouette shadow, recess turrets in dark barbettes, and reconcile livery or name.
- **S7 (`classic-s7`, legacy terrain):** *Catastrophic drag:* dark noisy rooftop grids (`mean S` 0.28, `uniq` 7,720, `%V>0.6` 13%) swallow airborne shadows (`s7-boss` `y=115..160`) and bury ground squads.
  1. `Silver Heavy Bomber Wing` (`s7-boss` tick-687 `45..70,95..135`) clips wings into center flagship, clips wingtips off-screen, is painted brick-red, has messy white tail blobs, and shows a blank beige flash-core (`152..172,82..112`): spread formation +14 px laterally (shrink span ~12%), repaint riveted silver-steel with crimson/gold stripes, clean tails, detail core bay.
  2. Tiny 8×10 `v8s_infantry` vanishes on dark grid (`s7-start` `104,115`, `104,138`): switch `renderer.ts:3515` to `v8s_infantry_squad_0/1` (`22×18`, already in `s2-small`) or brighten helmets +0.15 V.
  3. Chalky pale `enemy_heavy_tank` turret (`s7-mid` `218,58`): add dark hatches and drop top highlight 1 step.
- **S8 (`classic-s8`, legacy terrain):** *Severe drag:* `WaterFilter` paints smooth anti-aliased white wave bands (**19,463 unique colours**), breaking the 1× pixel grid beneath crisp warships.
  1. `Reef Supercarrier` flight deck (`s8-boss` `95..215,0..235`) is a flat untextured `#a5a7aa` slab; hit-flash turns elevator hazard pits into pale grey ghosts (`tick-687` `145..170,155..185`): add deck plate joints, tie-downs, blast deflectors, tire skids, and exclude hazard rims from flash.
  2. Full-white hit-flash turns ships into white blobs (`s8-mid` `115,30`, `s8-late` `86,265`): cap flash to 55% ivory tint.
  3. Legacy dotted pier (`s8-start` `122..162,325..342`) + blurry sea: swap S8 water to S3's coded woven sea immediately (zero PixelLab needed).
- **S9 (`classic-s9`):**
  1. Blinding snow (`71%` pixels `>0.6 V`, `tileset maxV 1.000 #ffc47a`) swallows `radar_spire` (`s9-mid/late` `75,240`), pale fighter (`s9-mid` `112,160`), `heavy_landship` (`108,42`), yellow callouts, and shockwaves (filmstrip f08–20): drop snow to cool blue-grey `V 0.80–0.84` with drifts; add dark charcoal curb to `radar_spire` and navy/orange stripes to `cryo_interceptor`.
  2. Jagged 90° fjord/crevasse staircases (`s9-start` `y=190..235`) & uniform 2 px dotted ponds (`s9-mid` `185..265,30..145`): author beveled ice-cliff + brash-ice transitions and layered pond depth.
  3. Sliced white snow wedges on `supply_huts`/`snowcat_wreck` (`s9-start` `140,315`, `s9-late` `120,125`) and stacked enemies (`s9-late` `196,126` `coastal_battery` atop `fort_bunker`): round landmark snow curves and separate stacked ground spawns.
- **S10 (`classic-s10`, legacy terrain):** *Severe drag:* monotonous dark-olive floor grates (`%V>0.6` 15%, `uniq` 8,364) and blurry moat (`s10-start` `y=195..360`) undercut crisp `aegis_ace`, `citadel_flak`, and the final fortress.
  1. `Citadel Mega Fortress` (~265 px wide) clips left/right bastions off-screen (`s10-boss` tick-367 `x=250..270`, tick-687 `x=0..15`): trim outer overhangs 10 px/side (≤242 px) or clamp sway ±12 px.
  2. Hit-flash turns golden mechanical iris core into a blank cream disc (`s10-boss` tick-367 `162,150` vs crisp tick-687 `104,148`): use 50% amber-white flash tint.
  3. Identical quad corner turrets (`FL/FR/RL/RR`): add asymmetric antennae/blast-shields on `FL`/`RR`.

---

## 2. Specific Defect Inventory

- **Legacy sprites under `?v8art=1`:** (1) `v7-planes-jets` and `v7-planes-props` are listed in `assets/sprites/packs.json` yet **missing on disk**, so 4/5 P1 planes (`wpn_seeker/beam/spread/flame`) and all 5 P2 planes still render tiny 2× legacy v0.7 sprites; (2) `enemy_boss_drone` (`renderer.ts:260`) is unreplaced; (3) legacy terrain/water shaders remain on S4, S5, S7, S8, S10.
- **Misaligned turret/part/shadow:** `s6-boss` (`115..220,175..205`) nacelle shadow ovals misaligned from wing shadow; `s7-boss` (`45..70,95..135` & `145..160,95..135`) wing-on-wing clipping; `s6-mid` (`206,58`) `aa_turret` perched on parapet corner; `s9-late` (`196,126`) `coastal_battery` stacked on `fort_bunker`; `s3-boss` (`88,145`) clipping island.
- **Doubled or missing shadow:** `s6-boss` (`115..220,175..205`) doubled dark ovals inside main shadow; `s7-boss` (`y=115..160`) triple shadows smearing into roof noise; `s4-boss` (`180..195,40..175`) straight-right shuttle shadow; mismatched landmark shadow tints (`s1` brown, `s3/s6` charcoal, `s9` opaque blue, `s2` translucent).
- **Sprite vanishing on terrain:** `s9` `radar_spire` (`75,240`), pale fighter (`112,160`), `heavy_landship` (`108,42`), and shockwaves on `V=0.92` snow; `s6-start` tan `dune_skimmer`/`slag_minelayer` (`62,82`, `208,82`) on sand; `s7-start` 8×10 `v8s_infantry` (`104,115`, `104,138`) on dark grid; full-white hit-flash erasing `destroyer` (`s3-mid` f07–14, `s8-mid` `115,30`).
- **Landmark mimicking/colliding with enemy:** `s1` bright red `bowsers` (`190,38`), checkered tower (`36,262`), `gun_pit` (`168,12`); `s9` razor-edged snow wedges on `supply_huts`/`snowcat_wreck` (`140,315`, `120,125`).
- **Tile seam / repetition / staircase:** `s1-start` 4-column rubble repeat (`85..185,0..32`), `s1-mid` wafer-striped mesas & 64 px grates; `s6-mid` banana dunes & crosshatch salt-patch; `s9` 90° fjord staircases & dotted ponds; legacy `s4-start` concentric bands & `s8` smooth `WaterFilter` waves.
- **Unreadable bullet/shot/pickup moment:** Enemy bullets stay **instantly readable everywhere** (magenta + white core + 1 px dark rim). Problem spots: gold medals merging into orange-gold `wpn_flamer` (`s1..s5` mid/late); `s9` yellow callouts & white shockwaves on snow; `s2-start` (`222,75`) burst spawning over solid-white hit-flash hangar.
- **UI clashes:** (1) **Double-firing colliding elite banner (`s1-at2450`, `s6-late`, `s10-late` `y=0..66`):** `gameController.ts:1315` HUD strip (`CAUTION // ELITE UNIT HEAVY SUPER-TANK`) fires alongside `arcadeBanners.ts:310-320`'s canvas strip where `CAUTION // ELITE UNIT` collides vertically behind raw code strings **`ENEMY CLASSIC HEAVY TANK`** / **`ENEMY SKY FRIGATE`**; (2) **1920×1080 630 px dead black voids & cold navy CAD HUD** (`*-page.png`) isolating the warm 3× (`810×1080`) playfield (1280×720 `2×` fits cleanly with ~130 px gaps); (3) hollow glyph box in right HUD `LV 4 · 0/4 P▯`.

---

## 3. Boss-by-Boss Critique & Ranking

|#|Boss (Stage)|Dominates|Unique Silhouette|Weak Points|Damage Reads|Score|
|---:|---|:-:|:-:|:-:|:-:|---:|
|1|**Rail Siege Dome** (S4)|Yes|Yes (bridge + side car)|Clear (4 guns+laser)|Excellent (fire/smoke)|**4.9**|
|2|**Emerald Dreadnought** (S3)|Yes|Yes (tall battleship)|Clear (4 triples+bay)|Excellent (burning pit)|**4.6**|
|3|**Harbor Gantry Crawler** (S2)|Yes|Yes (red crane boom)|Good (pale core hurts)|Excellent (scars/fire)|**4.5**|
|4|**Stage 1 Siege Tank** (S1)|Yes|Yes (4-fender tank)|Clear (cannon+cupola)|Strong (lamps/exhaust)|**4.5**|
|5|**Citadel Mega Fortress** (S10)|Yes|Yes (brick castle)|Clear (quad+gold iris)|Good (edge clip; flash)|**4.4**|
|6|**Glacier Hovercraft Trio** (S9)|Yes|Partial (S5 oval+fans)|Clear (3 guns+core)|Great (blast+spray)|**4.1**|
|7|**Reef Supercarrier** (S8)|Yes|Yes (port island)|Clear (4 pits+lift)|Mixed (flat deck/flash)|**4.1**|
|8|**Vanguard Hover-Tank** (S5)|Yes|Partial (shares S9)|Clear (fans/pods/core)|Good (pod fire+dust)|**3.6**|
|9|**Dune Camo Super-Bomber** (S6)|Yes|Yes (6-prop wing)|Fair (pasted domes)|Weak (doubled shadows)|**3.4**|
|10|**Silver Heavy Bomber Wing** (S7)|Clipped|Yes (3-plane V)|Fair (bland hatch)|Fair (wing clip ruins)|**2.7**|

**Bottom-three fixes:**
- **#10 S7 `Silver Heavy Bomber Wing`:** Separate bombers +14 px laterally (shrink span ~12%) to kill wing clipping and edge cutoff; repaint silver-steel with crimson/gold stripes; remove white tail blobs; add recessed core louvers.
- **#9 S6 `Dune Camo Super-Bomber`:** Replace overlapping nacelle oval shadows with one 45° lower-right silhouette shadow (`alpha 0.62`); recess white/red turrets in dark barbettes; align livery with name (or rename `Ironclad Super-Bomber`); add torn-wing damage overlays.
- **#8 S5 `Vanguard Hover-Tank`:** Break strict L–R symmetry (offset radar/crane); add rivets, plate seams, and grime to smooth rubber cushion; darken pale cream turret decks 1 step.

---

## 4. Cross-Stage Consistency & Metrics (`pnpm gfx:metrics`)

**Unity of the 5 new-terrain stages:** **3 of 5 feel like one game.** S2, S3, and S1 share a cohesive sunlit Toaplan craft; S6 breaks unity whenever open clipart dunes replace its 4.5/5 fortress maze; S9 breaks unity outright with blinding `V=0.92` snow, jagged blue fjords, and steel-blue landmark shadows.

**Shadows & Outlines:** Top-left 45° key light and selective `#0b0d1a` shadow-side outlines unify Track L and Track S well, but ground contact offsets drift `[3,4]`–`[7,9]`, landmark shadow hues clash across all 4 new kits, and S6/S4 bosses break 45° alignment.

|Stage/Group (`n2-1080`, `270×360`)|Kind|mean S|S p90|V p05|V p95|%V>0.6|uniq|macro σV|micro σV|ratio|chroma σ|
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|`classic-s1` (s/m/l)|NEW|0.43|0.62|0.28|0.90|67%|1464|0.126|0.118|1.19|0.130|
|`classic-s2` (s/m/l)|NEW|0.61|0.87|0.14|0.98|27%|2697|0.164|0.135|1.22|0.218|
|`classic-s3` (s/m/l)|NEW|0.85|0.96|0.17|0.98|16%|3119|0.150|0.140|1.08|0.242|
|`classic-s6` (s/m/l)|NEW|0.52|0.77|0.23|1.00|70%|3468|0.148|0.150|1.00|0.114|
|`classic-s9` (s/m/l)|NEW|0.29|0.80|0.22|1.00|71%|2972|0.187|0.156|1.21|0.188|
|`classic-s4` (s/m/l)|LEGACY|0.37|0.70|0.11|0.96|13%|5875|0.181|0.111|1.64|0.140|
|`classic-s5` (s/m/l)|LEGACY|0.27|0.68|0.15|0.97|13%|5082|0.177|0.107|1.66|0.162|
|`classic-s7` (s/m/l)|LEGACY|0.28|0.72|0.12|0.99|13%|7720|0.182|0.116|1.57|0.167|
|`classic-s8` (s/m/l)|LEGACY|0.70|0.88|0.25|0.99|21%|19463|0.140|0.137|1.02|0.250|
|`classic-s10` (s/m/l)|LEGACY|0.32|0.76|0.10|0.99|15%|8364|0.180|0.139|1.31|0.157|
|**MEAN NEW (n=15)**|**NEW**|**0.54**|**0.80**|**0.21**|**0.97**|**50%**|**2744**|**0.155**|**0.140**|**1.14**|**0.178**|
|**MEAN LEGACY (n=15)**|**LEGACY**|**0.39**|**0.75**|**0.14**|**0.98**|**15%**|**9301**|**0.172**|**0.122**|**1.44**|**0.175**|
|**REF mixed land (n=4)**|**ORIG**|**0.62**|**0.97**|**0.05**|**0.82**|**39%**|**3581**|**0.232**|**0.130**|**1.79**|**0.189**|
|**REF open sea (n=4)**|**ORIG**|**0.84**|**0.99**|**0.14**|**0.49**|**3%**|**3015**|**0.045**|**0.098**|**0.44**|**0.116**|

*Metrics diagnosis:* Pre-fire `s1-start` scores **358 unique colours** (<512), proving the 32–48 colour tilesets are clean; additive flame glow/smoke push combat frames to 1.8k–4.4k while legacy terrain explodes to **5k–19.9k** (`s8-late: 19,923`). Bright new stages (`s1`, `s6`, `s9`) lack dark anchors (`V p05 0.22–0.28` vs S2 `0.14`, REF `0.05`) and breach `V ≤ 0.90` (`s6` `#fff4d8` 1.00, `s9` `#ffc47a` 1.00, `s1` 0.92).

---

## 5. Most Damaging Problem & Top-20 Fix List

**Single Most Damaging Remaining Problem:** **Split-generation visual schism**—half the Classic stages (S4/S5/S7/S8/S10) drop crisp v0.8 units and monumental bosses onto murky 13%-brightness legacy terrain (and 19k-colour smooth sea on S8), compounded by missing `v7-planes-*` packs (4/5 P1 + all P2 planes still legacy) and cold dark-navy CAD panels stranded across 630 px of dead black void at 1080p.

1. **Fix double-firing colliding elite banner (`arcadeBanners.ts:310-320`, `gameController.ts:1315`):** Eliminate duplicate trigger, fix vertical overlap, map `enemyId` to human names (no `ENEMY CLASSIC HEAVY TANK`).
2. **Ship missing `v7-planes-jets` & `v7-planes-props` packs:** Replace 4 legacy P1 planes and all 5 P2 planes.
3. **Swap S8's blurry `WaterFilter` for S3's coded woven sea immediately:** Kills the 19,463-colour shader clash with zero PixelLab dependency.
4. **Fix `s9` snow, fjords & snow-camo units (`classic_s9`, `c-small`, `c-fort`):** Snow `V 0.80–0.84` with drifts, beveled ice-cliff coast, dark `radar_spire` curb, navy/orange `cryo_interceptor` stripes.
5. **Re-space & repaint `s7-boss` (`c7-boss`):** Fix wing-on-wing clipping and edge cutoff; repaint silver-steel; clean tail blobs; detail core bay.
6. **Fix `s6-boss` doubled shadows & turrets (`c6-boss`, `bossVisuals.ts`):** Single 45° lower-right silhouette shadow; recessed dark barbettes; reconcile navy hull vs name.
7. **Replace full-white hit-flash with 55% warm-ivory tint (`renderer.ts`):** Preserves detail on warships (`destroyer`, `s3-boss`), `s8-boss` hazard pits, and `s10-boss`'s golden iris.
8. **Author new tile terrain for legacy stages S4, S5, S7, S10** once image-gen returns.
9. **Fix `s6` banana dunes, `V=1.00` sand & vanishing desert drones (`classic_s6`, `c-seaair`, `s2-small`):** Wind-feathered dunes, sand ≤V 0.88, dark gunmetal trim on `dune_skimmer`/`slag_minelayer`.
10. **Restyle 1080p HUD wings & close 630 px dead black voids (`arcade.css`, `CombatFrame.tsx`):** Snug arcade-warm side panels; fix `0/4 P▯` glyph.
11. **Restore dark stepped core plinth on `s2-boss` (`s2-boss`):** Fix `f1` flat pale octagon regression.
12. **Texture `s8-boss` Supercarrier deck (`c8-boss`):** Add plate seams, tie-downs, tire skids, weathering across `#a5a7aa` slab.
13. **Stop `s10-boss` edge clipping (`c10-boss`, `bossVisuals.ts`):** Trim overhangs 10 px/side (≤242 px) or clamp sway ±12 px.
14. **Warm `s3-boss` Venetian-blind deck (`c3-boss`) & clear boss corridor of islands (`classic_s3.json`).**
15. **Break `s1` repeating rubble, wafer mesas & loud props (`classic_s1`, `classic_s1-landmarks`):** Varied rock tiles, deeper cliff shadows (`V p05 ≤ 0.16`), muted red bowsers/`gun_pit`.
16. **Wire `v8s_infantry_squad_0/1` (`22×18`) in `renderer.ts:3515`** and replace legacy `enemy_boss_drone`.
17. **Separate gold medals from warm flame streams (`s2-small`, `v8Fx.ts`):** Crisp dark rim + cool-white glint ring.
18. **Unify landmark shadow tint/angle across all kits** (one cool neutral dark 45° lower-right shadow) and angle `s4-boss` shuttle shadow 45°.
19. **De-flatten `s5-boss` hovercraft & `heavy_cruiser` barbettes:** Asymmetric deck rig/seams on S5; dark barbette rings + 1 px barrel gaps on cruiser.
20. **Fix stacked/misplaced spawns & `s9` wedges (`classicStages6to10.ts`, `classic_s9-landmarks`):** Separate `coastal_battery` + `fort_bunker` at `s9-late` `(196,126)`, move `s6-mid` `(206,58)` turret off wall corner, round `s9` landmark snow wedges.
