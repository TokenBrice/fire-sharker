# Wave 3 Art Direction Review (n1)

**Scope:** Independent second opinion on `u1`–`u4`, `b1`, `b3`, `f1`, and stage kits `k1`, `k3`, `k6`, `k9` vs approved Stage 2 (`agents/graphics-review/stage2/final/*.png`, `rollout/summary/*.png`) and 1990 Mega Drive frames (`ref-original/*.png`). Scores `1–5` weigh silhouette, terrain contrast, material identity, top-left lighting, pixel-cluster craft, restraint, and sibling distinctness.

---

## 1. Units

### `u1` Fortifications (`assets/sprites/c-fort/sheet.png`, `rollout/u1/`)

- **`fort_bunker` — 4.0/5:** Crisp chamfered concrete, clear closed/half/open progression, punchy shutter. *Fix:* Pale top-left rim blends into sand/concrete (`sheet-final-3x.png` cols 1, 3)—add 1 px dark `crane_gunmetal` parapet bezel; brighten `open` barrel tops 1 steel step so they read at 1×.
- **`coastal_battery` — 4.0/5:** Bold circular pit and asymmetric breech. *Fix:* Pale concrete ring bleeds into snow/concrete—darken outer skirt 1 step; thicken 1 px barrel neck before muzzle brake to remove diagonal jaggies (`d01, d03, d11, d13`).
- **`citadel_flak` — 4.5/5:** Best in pack; octagonal oxide collar + twin guns pops on all 5 terrains. *Fix:* Widen dark gap between twin barrels 1 px on diagonals (`d05, d06, d10, d14`); breach 2–3 orange collar segments on wreck so it doesn't read intact at 1×.
- **`grid_node` — 3.0/5:** Flat pad + tiny dome feels toy-like. *Fix:* **Severe barrel corruption** in `c-fort/sheet.png` (`d13–d15` snap into L-hooks/nubs)—thicken tubes pre-downsample and hand-clean diagonals; add recessed dark deck panels for concrete/snow separation.
- **`radar_spire` — 3.0/5:** Clever oblique shadow, weak silhouette. *Fix:* Vast flat pad vanishes on concrete (`sheet-final-3x.png` col 3)—add dark curb/recessed floor and enlarge dish ~30%; shatter wreck's smooth fish-like white dish and expose truss ribs.
- **`bomb_depot` — 3.5/5:** Bold oxide cylinder + ammo rack. *Fix:* Add crisp upper-left specular stripe along tank curve; add charred curved tank ribs/rubble inside bare grey wreck cradle.
- **`destructible_bridge` — 3.5/5:** Clean E–W span and clear broken-center wreck. *Fix:* Darken roadway asphalt with subtle lane markings and thicken muddy 1 px truss X-braces into crisp 2 px girders.

### `u2` Rail & Vehicles (`assets/sprites/c-rail/sheet.png`, `rollout/u2/`)

- **`rail_locomotive` — 4.0/5:** Cohesive underframe, rich oxide/gunmetal livery, crisp hazard bumper. *Fix:* Unify split boiler highlight into one upper-left strip; add 1 px lit steel rim to front smokestack (currently a flat black hole).
- **`rail_flak_car` — 3.5/5:** Matches train kit cleanly. *Fix:* Lengthen short dark twin barrels 3 px and brighten upper edges; add steel ammo lockers or planked rear deck to distinguish hull from `rail_cannon_car` at 1×.
- **`rail_cannon_car` — 4.0/5:** Strong gun reach and train centerpiece. *Fix:* Lock shifting yellow corner pixel on orange breech cap across `d00–d15` (`c-rail/sheet.png` rows 3–4) to a centered hatch; thicken barrel tip 1 px.
- **`citadel_rail_drone` — 2.5/5:** Reads as a beetle/turret, not an L3 aircraft; dark side pods vanish on metal deck (`sheet-final-3x.png` col 2). *Fix:* Add swept stub wings or ducted rotor rings and lift pod highlights 1 steel step.
- **`heavy_crawler` — 2.5/5:** Oversized (`47×51`, `64×64` diag) and clones `s2-ground:heavy_landship`. *Fix:* Shrink to ~40×44, break up flat terracotta roof slab with stepped dark armor hatches/vents, shift livery to gunmetal-with-oxide-trim, and replace sparkling diagonal hazard chevrons (`d01–d03`) with solid yellow bumper blocks.
- **`classic_heavy_tank` (`c-rail`) — 2.0/5 (Dead Duplicate):** Overridden at runtime by `c1-boss:v8b_c1_hull`; flat ochre box with toy pipes. *Fix:* Delete from `c-rail` manifest/sheet.
- **`supply_truck` — 4.0/5:** Clean orange cab + cream canvas. *Fix:* Lit `canvas_cream` edge merges into sand (`sheet-final-3x.png` col 1)—add 1 px dark-brown tie-down rail; add roof rack or open tailgate to separate from `s2-ground:convoy_truck`.

### `u3` Sea & Large Air (`assets/sprites/c-seaair/sheet.png`, `rollout/u3/`)

- **`sea_convoy` — 4.0/5:** Ivory hull, red boot stripe, bow foam—pops cleanly on dark sea. *Fix:* Consolidate 6 busy containers into 3–4 bold blocks; remove stray bright cyan/orange side tabs on `v8l_sea_convoy_wreck` (`c-seaair/sheet.png` top-left #2) and replace with charred breached plates + dark oil.
- **`missile_corvette` — 3.0/5:** Crisp teal sponsons, but narrow (`35×50` vs 40–56 target). *Fix:* Pale hull fades into snow (`sheet-r4-3x.png` row 5)—add dark charcoal dorsal spine; scale `14×14` turret up ~25% and thicken barrels that collapse to 1 px nubs on diagonals (`d02–d03, d06–d07, d13–d15`).
- **`slag_minelayer` — 2.5/5:** Boxy barge with zero flight cues; ochre hull blends into sand (`sheet-r4-3x.png` row 4). *Fix:* Add swept stub wings or quad rotor ducts, dark gunmetal rim trim, and deeper shadow inside the 4 mine bays.
- **`sky_frigate` — 3.0/5 (4.0/5 once fixed):** Heroic 75×110 flying cruiser with teak deck, ivory bridge, navy keel, and 4 nacelles. *Fix:* **Critical bug in `c-seaair/sheet.png` row 2:** turret frames `d02, d06, d10, d14` (45° diagonals) lose barrels completely (bare circles)—thicken barrel mesh and verify all 16 frames; add 1 px dark recessed bevel to pale hull turret rings.
- **`glacier_gunship` — 3.5/5:** Dark navy + orange wingtips pops sharply on snow. *Fix:* Clones `s2-air:heavy_gunship` (same 53–55×48 twin-boom layout/palette)—differentiate silhouette (canards or ski-nacelles); author real wing-roll bank shading on `bm1/bp1` (currently ~2 px squeeze); lift upper-left boom ridges 1 step for dark sea.
- **`torpedo_bomber` — 3.0/5:** Clean twin-prop planform, rough finish. *Fix:* `torpedo_bomber_prop_0..3` are 3 px dark-navy smudges invisible on dark sea—redraw as light pale-steel blur discs (`super_bomber_prop_*` style); shade flat wings (2 px lit leading edge, dark trailing third, dark wing-walk stripe for snow); remove or wire unused mismatched bank frames.

### `u4` Small Fighters (`assets/sprites/c-small/sheet.png`, `rollout/u4/`)

- **`carrier_ace` — 3.5/5:** Crisp inverted-gull silhouette across 16 headings. *Fix:* Deep `ace_navy` sinks into dark sea (`carrier-headings-3x.png` row 2); lift mid/highlight stops +0.12 V and add pale-steel canopy framing or wing roundels.
- **`aegis_ace` — 4.0/5:** Unmistakable obsidian-and-brass flying-wing shield; pops everywhere. *Fix:* Add twin recessed dark/amber rear thruster notches so trailing edge reads aerospace, not heraldic; cool `aegis_obsidian` from purple toward blue-slate.
- **`cryo_interceptor` — 2.5/5:** Distinct forward-swept wings, broken terrain contrast. *Fix:* **Vanishes on glacier snow** (`cryo-headings-3x.png` row 4)—paint dark-navy or arctic-orange dorsal spine/wing roots (matching `glacier_gunship`); thicken spindly 1 px 45° tail tips.
- **`foundry_interceptor` — 4.5/5:** Model Track S unit—chunky twin-engine rust/steel fighter pops on all 5 terrains with spotless 16-heading lighting. *Fix:* Add 1 px dark crease between steel cowl and shadow wing on 45° frames (`d02, d06, d10, d14`).
- **`cryo_mine_drone` — 2.5/5:** Crisp mine silhouette and strong 4-frame amber core pulse. *Fix:* **Vanishes on glacier snow** (`mine-pulse-filmstrip-6x.png` frames 0–1)—recolour body to dark `crane_gunmetal` with `#0b0d1a` rim and cyan-white specular crescent.

---

## 2. Bosses & Ships

### `b1` Stage 1 Siege Tank (`c1-boss/sheet.png`, `rollout/b1/`) — **4.5/5**
Model miniboss: cohesive oxide/gunmetal/hazard livery, recoiling cannon, animated treads, smoke/dust/lamps, progressive hull scars, and a superb blown-turret/thrown-track wreck with burning ammo pit.
- *Fixes:* (1) Strictly symmetric 4-fender box—add one asymmetric detail (side jib, radio mast, or external fuel drum). (2) Bright cream-yellow grated cupola hatch reads as a flat sticker—tone down 1 step inside a dark gunmetal collar.

### `b3` Stage 3 Emerald Dreadnought (`c3-boss/sheet.png`, `rollout/b3/`) — **4.5/5**
Epic 143×268 centerpiece: 8-frame hull-hugging bow wash/wake, 4 triple main turrets, 6 casemates, spinning radar, stern floatplane, and an extraordinary split-flooded wreck (`v8b_c3_wreck`).
- *Fixes:* (1) Blinding `#eee6cc` deck with unbroken full-height 1 px vertical plank stripes reads like Venetian blinds and softens cyan shots—warm to `ship_deck_warm` (`#d2a66e` mid) with staggered plank joins matching `f1` warships. (2) Broaden `v8b_c3_dmg_1..3` beyond tiny peppercorn dots with soot plumes and torn barbette planks. (3) Break stark flat-white bridge roof band and L–R symmetry with an offset rangefinder/wing.

### `f1` Stage 2 Boss & Ships (`s2-boss`, `s2-ground`, `rollout/f1/`)
- **Stage 2 Boss (`s2-boss`) — 4.0/5 (core plinth regression):** De-cluttering turret decks and sharpening `C-2` bevels helped, and the gantry crane remains the benchmark. *Fixes:* (1) `f1` flattened the central core plinth (`boss-full-before-after-3x.png` right) into a blank pale octagon (`#a2adbb`/`#dfe6ee`) that washes out core fire (`boss-near-before-after-3x.png`)—restore darker stepped inner bevels (`#677284`/`#414a5a`). (2) Char and crater `v8b_c2_wreck`'s pale center slab under the buckled boom.
- **Stage 2 Ships (`patrol_gunboat`, `destroyer`, `heavy_cruiser`) — 4.0/5:** Huge upgrade; `ship_deck_warm` + `ship_boot_red` + pale steel + bow foam pops off dark sea. *Fixes:* (1) `heavy_cruiser` turrets (`ships-sheet-after-3x.png` bottom cols 2–4) merge triple barrels into grey bricks at 45°/90°, and pale barbettes blend into turrets like snowmen—cut 1 px dark barrel gaps, ring barbettes in dark gunmetal, and add plank/hatch breaks to the smooth cruiser deck. (2) Shift `destroyer`/`patrol_gunboat` `wakeY` 3–4 px aft so stern wakes clear the red transom.

---

## 3. Four New Stage Kits

### `k1` Desert Airfield (`classic_s1/`, `classic_s1-landmarks/`, `rollout/k1/`) — **4.0/5**
Strong Stage 2 sibling: crisp runway/apron, stepped red-brown mesas with deep shadows, warm sand, sharp twin-prop `aircraft_a` and palms.
- *Fixes:* (1) **`v8p_lm_s1_aircraft_b` is broken:** a 1 px black wireframe octagon around a tiny spindle (`landmarks-on-concrete-3x.png` #4) reads as a CAD diagram—replace with a shaded helipad and real aircraft/rotor silhouette. (2) Decorative `gun_pit`, bright-red `bowsers`, and `hangar_row` impersonate or out-contrast destructible Stage 1 structures (`landmarks-vs-enemy-structures-3x.png`)—mute decorative reds 1 step and remove turret-pit ring from `gun_pit`. (3) Break rigid 2 px sand dot grid, add mesa-top strata, soften cobblestone-like hardpan grout, and redraw shoe-shaped `s1_wreck`.

### `k3` Archipelago (`classic_s3/`, `classic_s3-landmarks/`, `rollout/k3/`) — **4.5/5**
Best kit in the wave—Toaplan-tier craft: deep woven sea, turquoise coral lagoons, lush layered jungle canopies, scalloped surf, and evocative landmarks (`beached_wreck`, `lighthouse_rock`, `sea_fort_ruin`, `stilt_huts`, `jetty`).
- *Fixes:* (1) `classic_s3.json` holds **57 unique hexes** (>48 cap) and beach sand hits `#f9ebc4` (V=0.98), washing out aqua shots (`mock-coast-3x.png`)—prune ≥9 tones, drop sand ~10% V, and add warm diagonal ripples. (2) Clean jagged 1 px dotted guy-wires on `radio_mast`; add water shadow/foam to `fishing_boats`. (3) Remove pure-white surf rims on submerged `mock-ocean` shoals so they don't read as islands.

### `k6` Dunes Maze (`classic_s6/`, `classic_s6-landmarks/`, `rollout/k6/`) — **3.0/5**
Split quality: riveted steel-and-concrete fortress maze (`mock-maze-3x-vs-s2.png`) is **4.5/5**; open desert (`mock-dunes`, `mock-oasis`) is **2.5/5**.
- *Fixes:* (1) Standalone dunes (`dunes.png`) read as **floating banana stickers** with harsh chocolate rims over flat sand—feather windward slopes into base sand with stepped ripple bands and longer leeward shadows. (2) `v8p_lm_s6_wreck` (`landmarks-on-sand-4x.png` #7) buries a plane nose in a smooth beige egg—sculpt a wind-carved sand crest with ripples. (3) Add miniature wave weave + shoreline foam to flat solid-teal oasis; cap sand ≤V 0.90 (currently `#fae6b2`, V=0.98).

### `k9` Glacier (`classic_s9/`, `classic_s9-landmarks/`, `rollout/k9/`) — **2.5/5**
Strong concept (dark fjord, crevassed blue ice, orange pipelines, red icebreaker), undone by blinding snow, broken coast, and rule breaches.
- *Fixes:* (1) **Snow & fjord coast:** Snow hits `#eae9de` (V=0.92 > 0.90), washing out cyan shots (`mock-ice-shelf-3x-vs-stage2.png`); snow-water edge (`mock-fjord-edge-3x-vs-stage2.png`) drops in a raw 90° staircase with zero ice-cliff or surf—lower snow to cool pale ice-grey (V≈0.82–0.85) with sculpted drifts and build a beveled ice-cliff + brash-ice coast. (2) **Rule violations:** `v8p_lm_s9_pump_station` uses **17 colours** (>16 cap); `v8p_lm_s9_derrick` omits `#0b0d1a` (darkest `#3a140b`) and hits V=1.00 pipe highlights (`#ffc47a`). (3) Remove razor-sharp triangular snow wedges slicing across `supply_huts`/`snowcat_wreck` (`landmarks-on-snow-3x.png` #6–7) and fix dotted `mast` wires.

---

## 4. Cross-Cutting Findings

- **Palette sprawl & rule breaches:** `units.json` has **12 overlapping grey/slate ramps** (`steel`, `dark_metal`, `navy_grey`, `navy_hull`, `field_grey`, `naval_steel`, `gunship_slate`, `heavy_slate`, `crane_gunmetal`, `crane_plate`, `ship_upper_pale`, `aegis_obsidian`) and 6 tans/teaks (`b3` pale `naval_deck` clashes with `f1` `ship_deck_warm`). Terrain law `V≤0.90` is breached in `s1` (0.92), `s3` (0.98), `s6` (0.98), `s9` (0.92–1.00); `classic_s3.json` exceeds 48 colours (57); `s9_pump_station` hits 17 colours; `s9_derrick` lacks `#0b0d1a`.
- **Shadow conventions:** Runtime ground contact shadows vary (4–5 px vs 7–8 px), while landmark baked shadows (10–18 px) clash in tint—warm brown (`k1`), charcoal (`k3`/`k6`), opaque steel-blue (`k9`), semi-transparent neutral (`pilot-landmarks`). Standardize landmark shadows to one cool neutral dark tint at 45° lower-right.
- **Duplicates & twins:** `c-rail:classic_heavy_tank` is dead-overridden by `c1-boss`; `heavy_crawler` clones `heavy_landship`; `glacier_gunship` clones `heavy_gunship`; `supply_truck` mirrors `convoy_truck`; `k1:gun_pit` mimics shootable `s2-ground:aa_base`.
- **Vanishing on intended terrain:** `cryo_interceptor` and `cryo_mine_drone` (ice on `k9` snow); `carrier_ace` and `torpedo_bomber_prop_*` (dark navy on dark sea); `missile_corvette` and `torpedo_bomber` (pale hulls on snow); `radar_spire` (flat pad on concrete); `slag_minelayer` (ochre on sand); cyan shots on `k9` V=0.92 snow and `k3` V=0.98 sand.
- **Scale vs Plan §3.2:** Ships (`23×44`, `39×98`, `57×142`), `sky_frigate` (`75×110`), `c-small` (`26–28`), and `c-fort` (`35–45`) match targets. Outliers: `missile_corvette` (`35×50`) undershoots 40–56 medium air; `heavy_crawler` (`47×51`, `64×64` diag) and `heavy_landship` (`55×64`) overshoot 36–44 heavy tank; `k1:aircraft_b`'s 40 px octagon dwarfs its 12 px fuselage.
- **Style drift & Stage 2 unity:** Track L and Track S harmonize well, though Track L's rasterizer drops thin diagonal turret barrels (`sky_frigate`, `grid_node`, `heavy_cruiser`, `missile_corvette`). Landmarks split between clean geometric (`k1`/`k9`) and heavily outlined organic (`k3`/`k6`). **`k3` and `k1` read as one game with Stage 2; `k6` matches in its maze but not its open dunes; `k9` does not yet match Stage 2** until its V=0.92 snow, staircase coast, V=1.00 pipes, and blue shadows are fixed.

---

## 5. Ranked Top-15 Fix List

1. **`c-seaair` `sky_frigate` turrets (`d02, d06, d10, d14`):** Restore missing barrels on all 45° frames.
2. **`c-small` `cryo_interceptor` & `cryo_mine_drone`:** Fix snow camouflage—dark `crane_gunmetal` mine, dark-navy/arctic-orange dorsal panels on `cryo_interceptor`.
3. **`k9` Glacier snow & fjord coast:** Drop snow to V≈0.83 cool ice-grey with drifts; replace 90° water staircase with beveled ice-cliff + brash-ice foam.
4. **`k6` Dunes (`dunes.png`), `s6_wreck`, oasis:** Feather wind-rippled dune slopes, sculpt `s6_wreck`'s egg into a sand drift, add wave weave to flat oasis.
5. **`c-small` `carrier_ace`:** Lift `ace_navy` mid/highlight +0.12 V and add pale wing/canopy accents for dark sea.
6. **`c-seaair` `torpedo_bomber`:** Replace dark-navy prop discs with bright pale-steel discs, shade wings (2 px lit leading edge, dark trailing third), drop unwired bank frames.
7. **`s2-boss` (`f1` regression):** Restore stepped darker inner bevels on the flat pale core plinth and char `v8b_c2_wreck`'s center slab.
8. **`k1` `aircraft_b` & enemy hierarchy:** Replace `aircraft_b`'s wireframe octagon with real aircraft/helipad art; mute `bowsers`/`hangar_row` reds and de-turret `gun_pit`.
9. **`c-fort` `grid_node` & `s2-ground` `heavy_cruiser` turrets:** Fix L-hooked diagonal barrels (`grid_node_gun_d13..15`) and fused brick barrels + snowman barbettes (`heavy_cruiser`).
10. **`c-rail` cleanup & de-cloning:** Delete dead `v8l_classic_heavy_tank`; downsize/redesign `heavy_crawler` away from `heavy_landship`; add stub wings/thrusters to `slag_minelayer`.
11. **`c3-boss` (`b3`) deck & damage:** Shift blinding `#eee6cc` deck to `ship_deck_warm` with staggered planks matching `f1`; broaden `dmg_2`/`dmg_3` soot/breaches.
12. **`k9` landmark rule fixes:** Trim `s9_pump_station` to ≤16 colours, add `#0b0d1a` outline and ≤V 0.90 cap on `s9_derrick`, fix sliced snow wedges on `supply_huts`/`snowcat_wreck`.
13. **`c-seaair` `glacier_gunship` & `missile_corvette`:** Differentiate `glacier_gunship` from `heavy_gunship` with real bank lighting; widen `missile_corvette` to 40+ px with dark spine and larger turret.
14. **`k3` palette cap & beach sand:** Trim `classic_s3.json` from 57 to ≤48 colours, darken sand ~10% V with ripples, clean `radio_mast` wires, soften shoal foam.
15. **`s2-ground` ship wakes & `c-fort` `radar_spire`:** Shift `destroyer`/`patrol_gunboat` `wakeY` 3–4 px aft off transom; frame `radar_spire` pad with dark floor/curb and enlarge dish.

---

## 6. Models to Follow

- **`k3` Archipelago (`classic_s3`):** Benchmark terrain craft, woven sea, jungle canopies, and landmarks (`beached_wreck`, `lighthouse_rock`, `sea_fort_ruin`).
- **`b1` Stage 1 Siege Tank (`c1-boss`):** Benchmark Track L miniboss—cohesive livery, recoiling gun, expressive damage, thrown-track/blown-turret wreck.
- **`b3` Stage 3 Dreadnought (`c3-boss`):** Benchmark epic boss—8-frame hull wash, layered turrets, animated radar, split-flooded hulk.
- **`u4` `foundry_interceptor` (`c-small`):** Benchmark Track S fighter—chunky silhouette, 5-terrain readability, spotless 16-heading lighting.
- **`u1` `citadel_flak` (`c-fort`), `u2` `rail_cannon_car` (`c-rail`), `f1` `destroyer` (`s2-ground`):** Benchmark Track L silhouette clarity and terrain separation.
