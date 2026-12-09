# g4: Classic Stage 4 ("Chasm & Rail Yards", `classic_s4`) Tile Terrain

## Summary
- **Palette:** `assets/palettes/classic_s4.json` — 48 unique terrain colours (`shared.black` + `sea` 12 + `chasm` 8 + `canyon` 14 + `steel` 13; all sub-palettes ≤ 15, zero forbidden bullet-band pixels).
- **Kit:** `assets/tiles/classic_s4/kit.{png,json}` (100 tiles: 5 PixelLab Wang sets `water_canyon`, `chasm_canyon`, `canyon_scree`, `canyon_scrub`, `canyon_mesa` + quilted 48×48 `chasm_macro` abyss floor + plateau/mesa/scree/scrub bases).
- **Landmarks:** `assets/sprites/classic_s4-landmarks/{landmarks.png,manifest.json}` (all 8 requested set-pieces `v8p_lm_s4_*`: `signal_box`, `water_tower`, `mine_headframe`, `engine_shed`, `ore_hoppers`, `miners_huts`, `wrecked_wagon`, `rope_bridge_ruin`; 8–12 colours each, unified `#0b0d1a @ 150` 45° lower-right cast shadows; 12 placements spanning all 8 types).
- **Coded architecture:** `tools/artgen/stages/classic_s4_rails.mjs` + `tools/tilegen/stage/configs/classic_s4.mjs` (758 deduped tiles, ~1.0 MB decoded RAM; 100% semantic water/solid centre agreement, 99.87% area agreement).

## PixelLab Generations Used
- **200 / 300** subscription generations (0 USD overflow touched; cached under gitignored `agents/graphics-review/phase1/p1c/raw/g4/`):
  - 3 organic 64×64 patches (`canyon`, `scree`, `chasm`): 30 gens
  - 6 Wang corner tilesets (`chasm_canyon`, `canyon_scree`, `canyon_scrub` + `canyon_scrub_v2` re-roll, `canyon_mesa`, `water_canyon`): 90 gens
  - 8 landmarks (`signal_box`, `water_tower`, `mine_headframe`, `engine_shed`, `ore_hoppers`, `miners_huts`, `wrecked_wagon`, `rope_bridge_ruin`): 80 gens

## Rail Enemy Spawn & Path Audit (Read-Only Sim Data)
Every `enemy_rail_*` spawn in `S4_EVENTS` (`src/content/classic/classicStages1to5.ts`) now sits directly on a drawn steel rail track at spawn (verified by `tests/render/classicS4Terrain.test.ts`). Two sim-data mismatches found and reported without altering sim data:
1. **Eastward drift on `scroll_ground`:** All 10 rail enemy spawns in `S4_EVENTS` use `path: 'scroll_ground'` with `def.moveSpeedFx = 48` (`src/content/enemies.ts`), which `initPathVelocity` (`src/sim/systems/timeline.ts:300`) assigns to `e.vx = +48` (`+0.1875 px/tick` east ≈ +84 px diagonal drift across the 360 px viewport) instead of `path: 'rail'` (`vx = 0`). Cars start centered on drawn tracks and drift off-rail eastward as they scroll south.
2. **Off-`v` semantic columns:** Six spawns (`r=91 c=10`, `r=140 c=10`, `r=162 c=10`, `r=211 c=10`, `r=238 c=9`, `r=260 c=8`, plus 2nd cars of `groundColumn` at `r=84 c=10`, `r=123 c=11`, `r=192 c=10`) sit on semantic `w`/`q` rather than `v`. Authored tracks (`main_c`, `main_e`, `siding_c11`, `yard_c`) cover every spawn column cleanly.

## Look-and-Fix Rounds (4)
1. **R1:** Removed floating intro track stub; unified overlapping multi-track steel truss bridges; added recessed bastion tunnel mouths; raised landmark clearance to 22×26 px.
2. **R2:** Replaced geometric square chasm ledges with a quilted 48×48 organic PixelLab chasm floor macro block; closed interior holes in bastion decks (`r=209..213`) and removed half-clipped bushes on bastion rims; moved signal gantry clear of `r=117` shutter bunker; added depot bay bumper stops; filtered isolated 1–2 cell chasm potholes.
3. **R3:** Darkened chasm tone balance (70% `V0` abyss) for boss/bridge pop; anchored E-W canyon truss bridge into east cliff wall (`x=174`); added diagonal branch turnout feeding `east_viaduct`; filtered 3-cell `r=18` pothole; moved `water_tower` to start plateau and `rope_bridge_ruin` near chasm rim.
4. **R4:** Rendered tunnel mouths after tracks so `west_viaduct` plunges cleanly under a vaulted stone portal at `r=204`; added full crushed-gravel ballast + sleepers under diagonal switch crossovers; shifted `r=113` gantry to `r=108` clear of east turnout and `r=110` locomotive spawn (757 deduped tiles).

## Metrics (`tools/gfx/metrics.mjs`, Round 4)
| Frame | mean S | V p05 | V p95 | %V>0.6 | macro σV | macro/micro |
|---|---:|---:|---:|---:|---:|---:|
| `classic-s4-start` | 0.62 | 0.07 | 1.00 | 53% | 0.266 | 1.46 |
| `classic-s4-mid` | 0.59 | 0.11 | 0.95 | 68% | 0.180 | 1.06 |
| `classic-s4-at2150` | 0.50 | 0.07 | 0.97 | 41% | 0.223 | 1.24 |
| `classic-s4-late` | 0.48 | 0.11 | 0.95 | 42% | 0.193 | 1.04 |
| `classic-s4-boss` | 0.57 | 0.07 | 1.00 | 33% | 0.219 | 0.94 |
