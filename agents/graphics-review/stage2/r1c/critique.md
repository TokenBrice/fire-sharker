# Stage 2 Art Direction Critique — Task `r1c`

Blunt frame-by-frame audit of our current Stage 2 (`?v8art=1`) captures against the 1990 reference frames (`ref-original/fireshark_md_demo_1..8.png`). Scope: everything in Stage 2 that is **not** terrain and **not** the boss (player fire, FX, unit packs, air/ground shadows, impact choreography, pickups, in-field UI).

---

## Executive Verdict: Why Ours Reads Like a Toy and Theirs Like an Arcade Game

1. **Our player fire is an aqua-white snowstorm that swallows the screen.**
   - In `classic-s2-start`, `mid`, `late`, and every single frame of the 20-frame `mid` filmstrip, the default Lv 4 spread shot paints a **28 px-wide twin white-aqua wall** straight up the center (`14×24` × 2 bolts), flanked by four bloated `9×16` bright white-aqua side pills and constant `12×9` crescent waves, anchored by a `20×14` spiky white crown muzzle flash that literally buries the player plane's propeller and nose.
   - At Lv 6 solo, player fire covers **18.54% mean / 19.51% peak** of the entire playfield (`32.46% mean / 33.97% peak` in 2P!).
   - In `ref-original/demo_1` and `demo_2`, spread bolts are **compact, saturated, crisp capsules** (~5–7 px wide center, slimmer 3–5 px side shots) with a thin upper-left specular streak, rich body colour, dark shadow edge, and zero muzzle snowbank. Between every volley, the eye reads the entire ocean, coastline, and enemy formations effortlessly.

2. **Our machines camouflage into their own terrain and float without weight.**
   - **Scout Fighter (`v8s_scout_fighter`)** in `classic-s2-start` (hold-fire): mid-olive planes flying over mid-green grass and dark green forest literally disappear into the canopy. In `ref-original/demo_7`, enemy fighters are warm golden-ochre with bright top-left wing highlights and crisp dark shadow edges — unmistakable over both forest and dark sea.
   - **Patrol Gunboat (`v8l_patrol_gunboat`)** in `classic-s2-mid` (hold-fire): blue-grey `navy_hull` sitting on blue water has almost zero figure-ground separation, flat unshaded deck plates, no bow wake, and a black offset drop shadow that makes it look like it is hovering above the waves. In `ref-original/demo_7` and `demo_8`, naval hulls pop with bright sunlit khaki/steel deck rims, deep shaded undersides, and energetic foam wakes hugging the hull.
   - **Destroyer (`v8l_destroyer`)** and **Heavy Cruiser (`v8l_heavy_cruiser`)**: flat mid-grey/brown spatulas with low-contrast deck superstructures, no superstructure cast shadows on deck, and no bow wake.
   - **Light Tank (`v8l_light_tank`)** and **Heavy Tank (`v8l_heavy_tank`)**: mid-olive/field-grey hulls on green grass/forest with weak top-left armor highlights and soft shadows. Compare `ref-original/demo_2` & `demo_5`: even tiny 12 px tanks have punchy top-left highlights, dark shadow-side rims, and crisp lower-right cast shadows.
   - **Heavy Gunship (`v8l_heavy_gunship`)**: dark `gunship_teal` twin-boom mini-boss collapses into dark teal-navy sea (`#0c2a4a`–`#1a4a6a`) and dark forest canopy.
   - **Destructible Structures (`v8l_shutter_bunker`, `v8l_fuel_depot`, `v8l_hangar`)**: bunkers and fuel depots read flat on concrete/sand and lack the long, hard lower-right cast shadows that give `ref-original/demo_5`'s bunkers real architectural height.

3. **Kills feel weightless and undersized.**
   - Across `classic-s2-mid-film-00..19`: enemies vanish on the death tick with no 1–2 frame white death-silhouette flash; large units (96 px `super_bomber`, 104 px `zeppelin`, 96 px `destroyer`, 140 px `heavy_cruiser`, 60 px `hangar`/`landship`) die in a single explosion sized only by coarse sim `e.size` (`small`/`medium`/`large`) rather than actual unit bounds, with weak secondary chains and underwhelming structure eruptions (`fuel_depot`, `bunker`, `hangar`).
   - Compare `ref-original/demo_2` and `demo_4`: explosions are massive, layered orange-yellow-white fireballs with smoky charred rims that dwarf the destroyed machine and chain across big targets.

4. **Pickups are frozen and visually flat.**
   - In `classic-s2-start`, `mid`, `late` and the filmstrip, all 5 squadron-drop medals render frozen on `v8s_pickup_medal_0` (a flat static line of identical yellow circles), even though `s2-small` already contains 6-frame spinning medals (`v8s_pickup_medal_0..5`) and 4-frame animated bomb/power/salvage/blueprint/fragment sets. Pickups also lack a subtle drop shadow to lift them cleanly off bright sand/concrete without imitating enemy bullets.

5. **Air unit shadows & contrast over forest.**
   - Medium/large air units and scouts have solid offset shadows (`AIR_SHADOW_OFFSET_X=22, Y=26`, alpha `0.62`), which reads well over open sea and tarmac, but over dark forest the shadow blends in and the olive scout fighter vanishes. Brightening small air unit value contrast and verifying every air unit (including player, scouts, interceptors, aces, skimmers, blimp, gunship, bomber, zeppelin) carries a solid offset silhouette shadow fixes altitude readability everywhere.

---

## Baseline Measurements (Before)

Measured headlessly via `measurePlayerVfxCoverage` on `wpn_spread` (`v8Art = true`, ticks 35–99, `classic_s2`, seed 19):

| Mode & Level | Mean Playfield Coverage | Peak Playfield Coverage | Peak Covered Logical Px |
|---|---:|---:|---:|
| Solo Lv 1 | 1.13% | 1.35% | 1,312 px |
| Solo Lv 2 | 2.08% | 2.34% | 2,271 px |
| Solo Lv 3 | 5.52% | 5.93% | 5,764 px |
| Solo Lv 4 | 7.18% | 7.66% | 7,449 px |
| Solo Lv 5 | 13.70% | 14.32% | 13,919 px |
| Solo Lv 6 | 18.54% | 19.51% | 18,960 px |
| 2P Coop Lv 6 | 32.46% | 33.97% | 33,016 px |

---

## Five Worst Units Selected for 3+ Look-and-Fix Rounds

1. **`v8s_scout_fighter`** (`s2-small`) — Olive-on-forest camouflage; invisible in Stage 2 opening & late woodland waves.
2. **`v8l_patrol_gunboat`** (`s2-ground`, `pilot-l`, `pilot-s`) — Blue-grey hull vanishes on sea; flat deck, hovering shadow, no bow wake.
3. **`v8l_destroyer`** (`s2-ground`) — 40×96 flat grey spatula on sea; low superstructure/turret contrast, no deck cast shadow or bow wake.
4. **`v8l_light_tank`** (`s2-ground`, `pilot-l`, `pilot-s`) — Mid-olive block on green grass; flat armor plates, weak turret highlight & contact shadow.
5. **`v8l_heavy_gunship`** (`s2-air`) — Dark teal mini-boss collapses over dark teal-navy sea and forest canopy; needs crisp lit leading edges, warm command markings, and deep underside shadow.

---

## Action Plan (Priority Order)

1. **Spread shot & muzzle flash rework (`v8Fx.ts`, `atlas.ts`, `vfx.ts`):** Prototype 3 genuinely different candidates (compact emerald-jade Toaplan capsules, crisp electric-cyan needles/spears, hot solar-cyan faceted bolts), compare side-by-side at matching scale against `ref-original/demo_1..2` on grass, sand, tarmac, current sea, and dark teal-navy sea (`#0c2a4a`–`#1a4a6a`), run ≥ 5 look-and-fix rounds on the winner, cut Lv 3–6 coverage dramatically, clearly separate center vs side bolt sizes, reduce white wash, and shrink muzzle flashes so the player's nose is always crisp.
2. **Unit pack contrast, silhouettes, cast shadows & wakes (`tools/spritegen/**`, `tools/pixelmask/**`, `assets/palettes/units.json`, `v8Packs.ts`, `renderer.ts`):** Rework the 5 worst units through ≥ 3 look-and-fix rounds each, plus sharpen shadow/highlight ramps and silhouettes across all other Stage 2 units (excluding boss ids). Add consistent hard lower-right contact/cast shadows, grounded ship water-shadows, and animated bow wakes for ships.
3. **Air units & altitude (`renderer.ts`, `s2-small`, `s2-air`):** Audit every air unit's solid offset shadow silhouette and ensure small fighters pop clearly over dark forest.
4. **Impact without sim changes (`vfx.ts`, `renderer.ts`):** Add 1–2 frame white death-silhouette flash on medium/large kills before explosion, size explosion selection & 2–4 staggered chain blasts from actual unit bounds, add brief render-only screen shake on heavy kills within the existing shake cap, and give destructible structures (`fuel_depot`, `bunker`, `hangar`) dramatic multi-stage eruptions.
5. **Pickups, in-field UI & 2P Lv6 bullet clarity (`renderer.ts`, `s2-small`, `vfx.ts`):** Wire up the animated multi-frame pickups with crisp contrast, verify score popups/banners harmonize with the palette, and verify enemy bullets remain the clearest layer on screen in 2P Lv 6 over the brightest terrain.

---

## Final Results & Verification (After)

### 1. Spread Shot Candidates & 5-Round Look-and-Fix Log
- **Candidate A (Chosen) — Compact Electric Aqua-Teal Bolts (`#00445e` → `#0096a8` → `#08e8dc` → `#8efcf4` → tight `#ffffff` nose glint, `#0b0d1a` selective lower-right rim):** Best separation across ALL five terrains (grass, forest, sand, tarmac, current sea, and dark teal-navy `#0c2a4a`–`#1a4a6a`) while staying completely distinct from emerald beam, orange flamer, gold medals, and magenta enemy bullets.
- **Candidate B (Rejected) — Emerald-Jade Capsules:** Authentic over sea/tarmac, but lost hue contrast over Stage 2 grass/forest and collided with `wpn_beam`'s emerald identity.
- **Candidate C (Rejected) — Solar Amber-Gold Spears:** Clashed with `ham2_spread_overpressure` (already gold), `wpn_flamer`, gold medals, and bright sand.
- **5 Iteration Rounds:**
  - **R1:** Side-by-side candidate board across all 5 terrains + dark teal-navy sea mock.
  - **R2:** Cut center bolts (`10×18..18×28` → `5×11..8×16`), side bolts (`6×12..11×20` → `3×7..6×12`), crescents (`12×9/15×11` → `9×6/11×7`), muzzles (`14×10..26×18` → `8×5..12×8`), and slashed emissive wash.
  - **R3:** Tightened bolt tail taper, shifted nose specular cap upper-left, stripped dark outline from muzzle flash so it stopped reading like a dark octopus over the nose.
  - **R4:** Removed jagged black rim from rotated side bolts (deep teal rim instead) and shrank muzzle to `6×4 / 8×5 / 10×6` anchored at `shipY - 17`.
  - **R5:** Rebuilt outer horizon crescents as compact pointed `7×7 / 8×8` energy darts (clean under wide flank rotation), added tight 2 px dark tail anchor to side bolts for sand contrast, and pushed `ageTicks === 0` shots clear of the propeller (`scaleY = 0.78`).

### Before vs. After Player-Fire Coverage (`wpn_spread`, `v8Art = true`, ticks 35–99)

| Mode & Level | Before Mean | After Mean | Reduction | Before Peak | After Peak |
|---|---:|---:|---:|---:|---:|
| **Solo Lv 1** | 1.13% | **0.42%** | **−62.8%** | 1.35% (1,312 px) | **0.49%** (475 px) |
| Solo Lv 2 | 2.08% | **0.90%** | −56.7% | 2.34% (2,271 px) | **1.02%** (987 px) |
| Solo Lv 3 | 5.52% | **2.21%** | −60.0% | 5.93% (5,764 px) | **2.41%** (2,345 px) |
| **Solo Lv 4** | 7.18% | **3.25%** | **−54.7%** | 7.66% (7,449 px) | **3.48%** (3,385 px) |
| Solo Lv 5 | 13.70% | **5.77%** | −57.9% | 14.32% (13,919 px) | **6.05%** (5,884 px) |
| **Solo Lv 6** | 18.54% | **8.09%** | **−56.4%** | 19.51% (18,960 px) | **8.49%** (8,248 px) |
| **2P Coop Lv 6** | 32.46% | **15.27%** | **−53.0%** | 33.97% (33,016 px) | **15.83%** (15,384 px) |

### 2. Five Reworked Worst Units (3 Look-and-Fix Rounds Each)
All built from generator sources (`tools/spritegen/units/**`, `tools/pixelmask/**`) with 6 new named high-contrast ramps appended to `assets/palettes/units.json` (`scout_amber`, `armor_khaki`, `naval_steel`, `naval_deck`, `gunship_slate`, `heavy_slate`). Exact sizes, anchors, IDs, and frame counts preserved across all 5 packs; **0 pixel diffs on `boss_c2_*`**.
1. **`v8s_scout_fighter`** (`s2-small`): R1 switched olive → `scout_amber` + red squadron bars; R2 brightened red bar contrast; R3 tightened shadow-side elevator & fuselage seam in `d08`.
2. **`v8l_patrol_gunboat`** (`s2-ground`, `pilot-l`, + `v8s_gunboat` in `pilot-s`): R1 switched to `naval_deck` + `naval_steel` + taller bridge + punchy shading; R2 tamed chalky bridge/turret tops & darkened starboard hull wall; R3 widened bridge overhang & added bright bow capstan + runtime bow/stern wakes & grounded water shadow (`alpha 0.48`).
3. **`v8l_destroyer`** (`s2-ground`): R1 switched to `naval_deck` + `naval_steel` + taller bridge & funnels casting long deck shadows; R2 tamed turret top blowouts & added deck ribs/walkways; R3 narrowed dark funnel mouths to expose sunlit steel funnel casings + runtime bow/stern wakes.
4. **`v8l_light_tank`** (`s2-ground`, `pilot-l`, + `v8s_tank_light` in `pilot-s`): R1 switched to `armor_khaki` + punchy contrast; R2 added glacis driver slit, sharpened turret bevels & muzzle brake; R3 tuned left/right tread contrast & enabled punchy mode in `s2/lightTank.ts`.
5. **`v8l_heavy_gunship`** (`s2-air`): R1 switched dark teal → `gunship_slate` + orange stripes; R2 separated dark gunmetal nacelles, slate wings, and steel dorsal turret; R3 added dark turret collar + outboard forward autocannon barrels.

### 3. Remaining Non-Boss Units, Impact Choreography & Pickups
- Upgraded contrast & silhouettes on `heavyTank`, `cruiser`, `landship`, `aaTurret`, `rocketBattery`, `convoy`, `fuelDepot`, `bunker`, `hangar`, `superBomber`, `zeppelin`, `redBlimp`, `player`, `flank_interceptor`, and `infantry`.
- Added 1–2 frame white death-silhouette flashes (`deathFlashes`), bounds-matched explosion sizing (`resolveV8KillProfile`), 2–4 staggered chain blasts across large/huge units (`super_bomber`, `destroyer`, `zeppelin`, `heavy_cruiser`), fiery structure eruptions (`fuel_depot`, `shutter_bunker`, `hangar`), and brief render-only heavy-kill shake within `MAX_SHAKE_PX`.
- Wired animated 6-frame spinning medals & 4-frame power/bomb/salvage/fragment/blueprint pickups with cascading phase and 2 px drop shadows; confirmed magenta enemy bullets remain the clearest layer in `worst-2p-lv6-sand.png` and `worst-2p-lv6-s2-late.png`.

### Evidence Files (`agents/graphics-review/stage2/r1c/`, total 932 KB)
- `ingame-before-1x.png`, `ingame-after-1x.png`, `ingame-before-after-crops-3x.png`
- `filmstrip-mid-20f-before-1x.png`, `filmstrip-mid-20f-after-1x.png`
- `units5-before-1x.png`, `units5-before-3x.png`, `units5-after-1x.png`, `units5-after-3x.png`
- `spread-after-1x.png`, `spread-after-3x.png`
- `worst-2p-lv6-sand.png`, `worst-2p-lv6-s2-late.png`

