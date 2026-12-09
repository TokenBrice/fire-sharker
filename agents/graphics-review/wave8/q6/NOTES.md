# Wave 8 Task `q6` — Classic Stage 5 Overhaul & Landmark Lookalike Sweep

Own-art-only captures (`?v8art=1`, port 4706, seed 7). Semi-transparent player in captures is a known harness artefact. Total directory size < 1 MB (< 3 MB limit).

## 1. PixelLab Generations Used
- **Spent:** `125 / 300` subscription generations (`$0.00` USD credit touched; cached under gitignored `agents/graphics-review/phase1/p1c/raw/q6/`):
  - `q6_patch_straw_64` (10), `q6_patch_olive_irreg_64` (10), `q6_patch_redearth_64` (10): 30 gens
  - `q6_lm_motor_pool` (10), `q6_lm_water_tank` (10): 20 gens
  - 5 linked 16×16 Pro Wang corner sets (`q6_ts_grass_olive`, `q6_ts_grass_limestone`, `q6_ts_grass_redearth`, `q6_ts_grass_scrub`, `q6_ts_grass_olive_v2`): 75 gens

## 2. Classic 5 Before vs After In-Game Metrics (`--hold-fire`, `270×360`)

| Frame | Before V p05 | After V p05 | Before %V>0.6 | After %V>0.6 | Before cols95 | After cols95 | Before macro σV | After macro σV | Before mac/mic | After mac/mic |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `classic-s5-start` | 0.11 | **0.10** | 62% | **55%** | 25 | 25 | 0.161 | **0.174** | 1.05 | 1.02 |
| `classic-s5-mid` | 0.13 | 0.13 | 47% | 47% | 30 | **27** | 0.178 | **0.197** | 1.25 | **1.37** |
| `classic-s5-late` | 0.11 | **0.10** | 37% | **35%** | 19 | **17** | 0.166 | **0.188** | 0.99 | **1.23** |
| `classic-s5-boss` | 0.11 | **0.10** | 48% | **45%** | 34 | 34 | 0.165 | **0.184** | 0.94 | **1.04** |
| **Non-boss MEAN** | 0.11 | 0.11 | 49% | **46%** | 25 | **23** | 0.169 | **0.186** | 1.09 | **1.21** |

- **Tileset:** `1,730` unique tiles (fits 2 MB decoded RAM cap), `100%` semantic centre agreement (`5,440/5,440`), `99.93%` area agreement, `45 <= 48` authored terrain colours, all 5 CVD modes OKLab ΔE ≥ 12 vs enemy bullets.

## 3. Look-and-Fix Rounds (5 Rounds)
1. **R1:** Shifted `drygrass` ramp (`#bab054` → warm sun-bleached straw `#ccba7e`, V +0.07, S −0.17); built 3 irregular 48×48 PixelLab olive macro blocks (`raw_5`, `raw_0`, `raw_6` stripped of 2 px border) + `q6_ts_grass_olive_v2` Wang set; carved missing-tree soil pockets, dry-stone terrace walls, and E-W wooded gullies (`r36..40`); rebuilt runway with `05`/`23` numbers, aiming bars, expansion joints, repair patches, oil stains, and two E-W taxiway crossings; replaced `sem===14` X-lattice scaffolding with solid dark-roofed Command Depot blocks with lids; dropped isolated 1-cell `casemate` boxes; replaced lookalike `motor_pool` & `water_tank` landmarks.
2. **R2 (in-game eye check):** Fixed `hospital_tents` colliding with a flank wall stub in `late`; converted diagonal-striped hatch-like runway patches to matte mottled asphalt repairs painted *beneath* expansion joints and white lines; extended both E-W taxiways to full playfield width (`x=0..W`) with smooth 12 px curved fillets; carved open 5 px lower soil ledges beneath olive-grove dry-stone terrace walls so canopies step cleanly behind stone; calmed vertical bark streaks in `redearth_v0..2`.
3. **R3 (in-game eye check):** Cleared dashed runway centreline through mid-field `05` digits; skipped short flank wall stubs landing inside olive canopy (`late` east grove); placed a burnt-out charred hangar bay (`r209`) visibly on `late`'s west concrete apron; added paired shadowed barracks on `start`'s east apron; smoothed `wang_grass_redearth` streaks.
4. **R4 (in-game eye check + 5-weapon check):** Placed a vertical dark-slate barracks on `start`'s empty lower-right limestone terrace (`r13`, clear of `motor_pool`), notched straight vertical edges of `mid`/`late` olive groves, softened dry-stone wall foot alternation, and verified Spread, Beam, Seeker, Flame, and Fire Shark Flamer readability across all materials.
5. **R5 (RAM budget check):** Tile-aligned periodicity (`& 31` on straw scuffs & runway joints/skids, `& 15` on red-earth ruts, `% 48` on wooded-gully shade) reduced tile count from `2,341` → **`1,730`**, passing the 2 MB decoded RAM test with identical visual output.

## 4. Measured Unit Contrast Audit (Mean Body OKLab ΔE×100, Excl. Outline)

| Unit | Old Grass | New Straw | Limestone | Concrete | Red Earth | Asphalt | Olive Canopy |
|---|---:|---:|---:|---:|---:|---:|---:|
| `v8l_light_tank_hull_d00` | 24.9 | **28.7** | **32.1** | **28.3** | 11.6 | 15.8 | 11.9 |
| `v8l_light_tank_turret_d00` | 23.1 | **27.3** | **30.9** | **27.3** | 12.4 | 18.4 | 13.3 |
| `v8l_heavy_tank_hull_d00` | 22.3 | **24.7** | **27.3** | **23.5** | 14.4 | 19.3 | 18.5 |
| `v8l_aa_base` | 27.4 | **30.8** | **34.2** | **30.4** | 6.5 | 14.4 | 12.0 |
| `v8l_convoy_truck_d00` | 17.7 | **21.3** | **24.8** | **21.1** | 11.4 | 22.8 | 19.4 |
| `v8l_fuel_depot` | 13.2 | 13.5 | 15.6 | **11.7** | 20.8 | 31.3 | 29.9 |
| `v8l_hangar` | 22.1 | **25.1** | **28.5** | **24.7** | 6.8 | 19.8 | 17.6 |
| `v8l_heavy_landship_hull` | 26.3 | **29.6** | **32.9** | **29.2** | 5.2 | 15.9 | 14.1 |
| `v8l_shutter_bunker_closed` | 21.7 | **24.7** | **27.9** | **24.1** | 9.1 | 19.2 | 17.1 |
| `v8s_infantry_squad_0` | 22.7 | **25.8** | **28.8** | **25.0** | 12.2 | 17.8 | 15.8 |
| `v8l_coastal_battery_base` | 24.6 | **27.4** | **30.4** | **26.5** | 11.3 | 16.1 | 15.0 |
| `v8b_c5_hull` | 32.8 | **35.8** | **38.8** | **34.9** | 13.3 | 7.8 | 9.2 |

**Remaining weak unit pairings (unit packs not owned by `q6`):**
- `s2-ground` `v8l_fuel_depot` (pale grey tanks) on warm concrete (`ΔE 11.7`) & straw (`ΔE 13.5`); a darker rim or base pad in `s2-ground` would boost separation.
- `s2-ground` `v8l_light_tank_hull/turret` (`ΔE 11.6–12.4`) when driving across `red_earth` (`#964c24`) or clipping `olive_canopy` edges (`ΔE 11.9`).
- `s2-ground` `v8l_heavy_landship_hull` (`5.2`), `v8l_aa_base` (`6.5`), `v8l_hangar` (`6.8`) over `red_earth` (mitigated: all spawn on concrete/limestone/straw where `ΔE = 24.7–34.2`).

## 5. Evidence Files
- `LANDMARK_SWEEP.md` + `landmark-contact-sheet-1x.png` + `crops/` (13 flagged-piece crops)
- `classic-s5-before-after-ingame-1x.png` (4×2 `start/mid/late/boss` before vs after)
- `classic-s5-full-strip-before-after-1x.png` (side-by-side full 270×4352 1× strips)
- `classic-s5-details-3x.png` (3× olive groves, straw/tank contrast, motor pool, runway/taxiway/burnt hangar)
- `classic-s5-weapons-1x.png` (Flamer, Spread, Beam, Flame live readability)
