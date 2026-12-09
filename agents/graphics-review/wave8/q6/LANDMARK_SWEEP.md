# Wave 8 Task `q6` — Landmark Lookalike & Consistency Sweep (12 Non-Skipped Packs)

**Scope:** All decorative landmark packs across the 16 stages **except** `classic_s4`, `classic_s7`, `classic_s10`, and `core_s6` (fixed by sibling Wave 8 tasks).
**Contact sheet (1×, all 12 packs beside `c-fort` + `s2-ground` enemy targets):** `landmark-contact-sheet-1x.png`.

## 1. Automated Consistency Audit Summary (103 Sprites Across 12 Packs)

| Rule | Result (Before Fixes) | Result (After Fixes) |
|---|---|---|
| `<= 16` opaque colours | **103 / 103 pass** (max 16) | **103 / 103 pass** |
| Bullet-hue ban (`H 280–340, S>0.55, V>0.55`) | **103 / 103 pass** (0 px) | **103 / 103 pass** |
| Hazard-yellow ban (`H 40–62, S>0.6, V>0.7`) | **103 / 103 pass** (0 px) | **103 / 103 pass** |
| Unified shadow tint & alpha (`#0b0d1a @ 150`) | **103 / 103 pass** | **103 / 103 pass** |
| Shadow direction (`+dx, +dy` lower-right) | 2 anomalies (`s6_wreck`, `s9_mast`) | Reported (non-owned) |
| Selective outline (`darkEdge ∈ [0.45, 0.75]`, excluding white-foam sea islets) | Violated in `pilot-landmarks` (3), `classic_s5` (3), `classic_s8` (5), `classic_s9` (4 snow-padded), `core_s2` (5), `core_s3` (2) | **Fixed 100% in `pilot-landmarks` & `classic_s5`**; reported in non-owned packs |
| Enemy lookalikes | **15 flagged** across 9 packs (6 fixed in owned/sweep packs, 9 reported in `core_s1/s3/s4/s5`) | **0 lookalikes remaining** in owned + sweep-fix packs |

---

## 2. Owned Packs — Fixed by `q6`

### Classic 2 (`assets/sprites/pilot-landmarks`, build script `tools/artgen/build_s2_landmarks.mjs`)
- **`v8p_lm_crane` — FIXED (clear lookalike):** Vertical dark-grey boom extending straight north out of a boxy steel carriage closely resembled `v8l_coastal_battery_gun_d00`. Rebuilt as a horizontal weathered-teal harbour bridge gantry spanning wooden freight crates with a sideways-angled jib (exact `49×66` bounds, `15` colours, `de=0.50`, unified `#0b0d1a@150` shadow).
  ![Classic 2 crane fix](crops/c2-crane-fix.png)
- **`v8p_lm_boathouse` (`de 0.84 → 0.53`), `v8p_lm_lighthouse` (`de 0.81 → 0.54`), `v8p_lm_warehouse` (`de 0.77 → 0.52`) — FIXED (outline rule):** Lightened `#0b0d1a` pixels on purely lit NW edges to adjacent warm ramp tones without changing silhouette or bounds.
  ![Classic 2 selective outlines fix](crops/c2-outlines-fix.png)
- **Stage build verification:** `node tools/tilegen/stage/build.mjs classic_s2 --check` → `tileset.png`, `tileset.json`, `maps/classic_s2.json` **100% byte-identical**.

### Classic 5 (`assets/sprites/classic_s5-landmarks`, build script `tools/artgen/stages/classic_s5_landmarks.mjs`)
- **`v8p_lm_s5_motor_pool` — FIXED (clear lookalike + outline `de=0.92`):** Previously three olive-drab cargo trucks facing north — nearly identical to destructible `v8l_convoy_truck_d00` (which spawns in Classic 5!). Replaced with a PixelLab-generated L-shaped terracotta-roofed field workshop shed with rolled pale canvas tarps and timber bench (`66×56`, `13` colours, `de=0.51`).
  ![Classic 5 motor_pool fix](crops/c5-motor-pool-fix.png)
- **`v8p_lm_s5_water_tank` — FIXED (clear lookalike + outline `de=0.95`):** Previously a dark-steel circular cylinder on 4 black iron legs with a dark radial line that read like `v8l_coastal_battery_base` / gun pad. Replaced with a PixelLab-generated warm pale-limestone Mediterranean cistern & terracotta wellhouse (`58×58`, `12` colours, `de=0.52`).
  ![Classic 5 water_tank fix](crops/c5-water-tank-fix.png)
- **`v8p_lm_s5_farmhouse` — FIXED (outline `de 0.90 → 0.56`):** Applied selective-outline cleanup to purely lit NW roof/wall edges.
  ![Classic 5 farmhouse outline fix](crops/c5-farmhouse-outline-fix.png)

---

## 3. Sweep-Fix Packs (`classic_s1, s3, s6, s8, s9, core_s2`) — Clear Lookalikes Fixed Only

### Classic 6 (`assets/sprites/classic_s6-landmarks`, `tools/artgen/stages/classic_s6_landmarks.mjs`)
- **`v8p_lm_s6_radar_bastion` — FIXED (clear lookalike):** Grey armored square bunker block with a recessed circular dish/ring in the centre resembled `v8l_grid_node_base` / `v8l_rocket_battery_base`. Replaced with a sunlit stepped sandstone desert wind-catcher tower with rectangular slatted louver vents (`39×37` exact bounds, `12` colours, `de=0.51`).
  ![Classic 6 radar_bastion fix](crops/c6-radar-bastion-fix.png)
- **Stage build verification:** `node tools/tilegen/stage/build.mjs classic_s6 --check` → **100% byte-identical**.
- **Non-lookalike note (reported only):** `v8p_lm_s6_wreck` shadow centroid skews slightly lower-left (`shDx=-3.0, shDy=16.4`) due to shadow concentrating under the tailplane.

### Classic 8 (`assets/sprites/classic_s8-landmarks`, `tools/artgen/stages/classic_s8_landmarks.mjs`)
- **`v8p_lm_s8_buoy_beacon` — FIXED (clear lookalike + outline `de=1.00`):** Bright red circular target ring with 3 radial arms and red spheres read like a sea mine / `v8l_citadel_flak_base`. Replaced with a weathered timber floating channel-marker raft with pale slate/teal daymark pylon and corner fender floats (`51×53` exact bounds, `14` colours, `de=0.46`).
  ![Classic 8 buoy_beacon fix](crops/c8-buoy-beacon-fix.png)
- **Stage build verification:** `node tools/tilegen/stage/build.mjs classic_s8 --check` → **100% byte-identical**.
- **Non-lookalike note (reported only):** `sea_fort_crane` (`de=0.98`), `sea_fort_oct` (`de=0.92`), `net_pens` (`de=0.99`), `fishing_nets` (`de=0.93`) carry full dark outlines on lit NW edges.

### Classic 9 (`assets/sprites/classic_s9-landmarks`, `tools/artgen/stages/classic_s9.mjs`)
- **`v8p_lm_s9_snowcat_wreck` — FIXED (clear lookalike):** Upright bright orange-red tracked rectangular hull with symmetrical dark steel treads resembled `v8l_heavy_landship_hull`. Rebuilt in `lmSnowcat()` as a weathered cold-slate broken tractor hulk with collapsed charred bay and a heavy snowdrift burying the NW bow (`38×34` exact bounds, `10` colours).
  ![Classic 9 snowcat_wreck fix](crops/c9-snowcat-wreck-fix.png)
- **Stage build verification:** `assembleStage` on `classic_s9` matches untouched `main` **100% byte-identically** across `tileset.png`, `tileset.json`, and `maps/classic_s9.json`.
- **Non-lookalike notes (reported only):** `v8p_lm_s9_mast` cast shadow runs east (`shDx=12.2, shDy=0.9`) rather than 45° SE; `silo_a/b`, `pump_station`, `derrick` bake snow aprons around their base (`de <= 0.09`).

### Classic 1 (`classic_s1-landmarks`), Classic 3 (`classic_s3-landmarks`), Core 2 (`core_s2-landmarks`) — No Clear Lookalikes Modified
- **`classic_s1`:** `aircraft_a` & `aircraft_b` are bright white parked transports (already audited/recoloured in wave 4 `f3`); `water_tower` is sky-blue with a long diagonal tower shadow. Minor notes: `bowsers` has a very thin east shadow (`33` px, `shDy=0.9`); `palms` has `de=0.86`.
- **`classic_s3`:** All 13 sprites are clearly tropical coastal/civilian pieces. Minor notes: `beached_wreck` `de=0.90`, `radio_mast` `de=0.33`.
- **`core_s2`:** `sunken_cruiser` is tilted 35° in breaking white surf (clearly a wreck); `sea_bastion`, `sea_fort_mole`, `fort_tower` carry cargo crates and dock cranes (no turret rings or gun barrels). Minor notes: `sea_fort_mole` (`0.96`), `sea_bastion` (`0.90`), `fort_tower` (`0.91`), `buoy_line` (`0.97`), `buoy_boom` (`1.00`) have full black outlines on NW edges.

![Non-owned minor shadow/outline defects](crops/minor-shadow-outline-defects.png)

---

## 4. Report-Only Packs (Owned by Other Wave 8 Tasks)

### Core 1 (`assets/sprites/core_s1-landmarks`)
- **`v8p_lm_cs1_parked_trucks` — CLEAR LOOKALIKE:** Two parked olive/tan military cargo trucks closely resemble destructible `v8l_convoy_truck_d00`. Recommend replacing with a farm cart/tractor shed or tarped hay wagon.
- *(All 8 Core 1 sprites pass colour, shadow, outline, and bullet rules.)*
  ![Core 1 parked trucks lookalike](crops/core-s1-parked-trucks.png)

### Core 3 (`assets/sprites/core_s3-landmarks`)
- **`v8p_lm_cs3_smelter_vat` — CLEAR LOOKALIKE + OUTLINE (`de=0.86`):** Dark armored octagonal ring with a bright glowing orange centre strongly resembles `v8l_citadel_flak_base` / destructible core.
- **`v8p_lm_cs3_control_cabin` — LOOKALIKE:** Dark steel-blue rectangular armored box with a glowing horizontal orange slit resembles `v8l_fort_bunker_closed`.
- **`v8p_lm_cs3_ladle_car` — LOOKALIKE:** Grey steel railcar with bright orange circular centre vat reads like an active target railcar.
- **`v8p_lm_cs3_chimney_stack` — OUTLINE (`de=0.89`):** Full dark outline on NW lit side.
  ![Core 3 lookalikes](crops/core-s3-lookalikes.png)

### Core 4 (`assets/sprites/core_s4-landmarks`)
- **`v8p_lm_cs4_watchtower` — CLEAR LOOKALIKE:** Square pale-sand bunker/tower with an orange-red recessed central pit strongly resembles `v8l_rocket_battery_base` / `v8l_citadel_flak_base`.
- **`v8p_lm_cs4_dune_wreck` — LOOKALIKE:** Orange-winged aircraft silhouette on sand resembles enemy scout/bomber craft; desaturate hull to weathered grey and bury one wing under a sand drift.
  ![Core 4 lookalikes](crops/core-s4-lookalikes.png)

### Core 5 (`assets/sprites/core_s5-landmarks`)
- **`v8p_lm_cs5_weather_station` & `v8p_lm_cs5_radar_hut` — LOOKALIKES:** Enemy steel-blue armored rectangular boxes with orange-red slit windows resemble `v8l_fort_bunker` / `v8l_grid_node_base`. Shift roofs to bright civilian white/ice-teal or corrugated timber/canvas and remove bunker-slit openings.
- **`v8p_lm_cs5_beacon_mast` — LOOKALIKE:** Dark steel octagonal pedestal with orange hub reads as a turret base (`v8l_grid_node_base`).
  ![Core 5 lookalikes](crops/core-s5-lookalikes.png)
