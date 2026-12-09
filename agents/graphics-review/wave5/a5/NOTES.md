# Wave 5 Terrain Repairs (`a5`) — Audit, Fixes & Follow-Up Handoffs

All captures: `?v8art=1`, port 4405, seed 7. Three look-and-fix rounds per stage (`classic_s1`, `classic_s6`, `classic_s9`). Own-art-only before/after boards in this directory.

## 1. Before vs After Terrain Metrics (`--hold-fire`, `270x360`)

| Frame | Before V p05 | After V p05 | Before V p95 | After V p95 | Before macro/micro | After macro/micro |
|---|---:|---:|---:|---:|---:|---:|
| `classic-s1-start` | 0.29 | 0.29 | 0.84 | 0.84 | 2.08 | 2.07 |
| `classic-s1-mid` | 0.27 | **0.13** | 0.84 | 0.84 | 0.55 | **0.64** |
| `classic-s1-late` | 0.27 | **0.13** | 0.84 | 0.84 | 0.95 | **1.24** |
| `classic-s6-start` | 0.24 | 0.24 | 0.89 | **0.86** | 1.24 | **1.27** |
| `classic-s6-mid` | 0.24 | 0.24 | 0.89 | **0.86** | 1.34 | 1.33 |
| `classic-s6-late` | 0.17 | 0.17 | 0.92 | **0.89** | 1.01 | **1.03** |
| `classic-s9-start` | 0.15 | 0.15 | 0.83 | 0.83 | 1.47 | 1.40 |
| `classic-s9-mid` | 0.18 | 0.18 | 0.83 | 0.83 | 1.33 | 1.27 |
| `classic-s9-late` | 0.10 | 0.10 | 0.83 | 0.88 | 1.32 | 1.27 |

## 2. Item #9 Handoff — Desert Units Low-Contrast on Stage 6 Sand (Unit Packs Untouched)

Measured against Stage 6 body sand `#d8a866` (`V = 0.85`; retoned sand peaks at `#e0be7c`, `V = 0.88`) and brown rocky reg `#82634a`:

| Enemy ID | Pack / Sprite | Where Seen | Mean V | ΔV vs Sand | Mean OKLab ΔE vs Sand | % Pixels ΔE < 18 vs Sand | Notes |
|---|---|---|---:|---:|---:|---:|---|
| `enemy_mirage_ace` | `s2-small/v8s_mirage_ace_d04` | S6 mid/late air waves (`atScroll 976, 1744, 2768`) | 0.64 | 0.21 | **16.2** | 33% | Pale tan/cream wings merge into sunlit sand |
| `enemy_torpedo_bomber` | `c-seaair/v8l_torpedo_bomber_d04` | S6 mid/late (`atScroll 1104, 2000, 3408`) | 0.60 | 0.25 | **18.4** | 31% | Tan-olive hull + prop blur (65–73% near sand) |
| `enemy_fuel_depot` | `s2-ground/v8l_fuel_depot` | S6 start/mid/late (`R47 C3`, `R167 C15`, `R247 C6`) | 0.57 | 0.28 | **19.8** | **51%** | Sand-beige bund apron blends into sand |
| `enemy_dune_skimmer` | `s2-small/v8s_dune_skimmer_d04` | S6 start (`62,82` & `208,82`), mid over reg | 0.54 | 0.31 | **23.9** (reg: **1.1**!) | 31% | Tan delta hull nearly vanishes on sand & reg |
| `enemy_scout_fighter` | `s2-small/v8s_scout_fighter_d04` | S6 start/mid/late waves | 0.55 | 0.30 | 23.7 (reg: 2.8) | 24% | Golden-tan wings sink into sand/reg |
| `enemy_slag_minelayer` | `c-seaair/v8l_slag_minelayer` | Does **not** spawn in S6 (`classicStages6to10.ts`) | 0.45 | 0.40 | 29.7 | 26% | Flagged in n2; actually `enemy_dune_skimmer` pair at `s6-start` |

Recommended unit-pack fix (for unit owner): add dark gunmetal dorsal/wing-tip bands and oxide accents on `v8s_dune_skimmer`, `v8s_mirage_ace`, `v8s_scout_fighter`, and darker bund rim on `v8l_fuel_depot`.

## 3. Item #20 Handoff — Sim Spawn Locations (Sim/Content Untouched)

Audited all 38 ground spawns in `classic_s1`, 40 in `classic_s6`, and 38 in `classic_s9` (`src/content/classic/classicStages6to10.ts`). Zero landmarks sit under any spawn (all ≥ 22 px clear; Stage 9 clearance raised to `[28, 30]`).

- **Stage 6 wall-mounted/corner spawns (real sim coordinates; terrain now paints dark recessed octagonal bastion emplacements under wall turrets):**
  - `enemy_heavy_turret`: `atScrollPx=1552` (`R(119), C(15)`), `world=(209.3, 1912)` — seen at `s6-mid (209, 55)` on south rampart edge.
  - `enemy_heavy_turret`: `atScrollPx=2192` (`R(159), C(16)`), `world=(222.8, 2552)` — on wall corner.
  - `enemy_aa_turret`: `atScrollPx=3216` (`R(223), C(4)`), `world=(60.8, 3576)` — on wall edge.
  - Other `onWall=true` S6 spawns to check in a future sim pass: `enemy_light_tank` (`R23 C5`, `world=(74.3, 376)`), `enemy_desert_shutter_bunker` (`R143 C3`, `47.3, 2296`), `enemy_rail_cannon_car` (`R151 C14`, `195.8, 2424`), `enemy_fuel_depot` (`R167 C15`, `209.3, 2680`), `enemy_rocket_battery` (`R199 C15`, `209.3, 3192`), `enemy_classic_heavy_tank` (`R218 C10`, `141.8, 3496`).
- **Stage 9 stacked spawn audit (`s9-late (196, 126)`):**
  - **No real stacked ground spawns exist in `classic_s9`** (minimum inter-spawn ground distance is > 48 px) and `enemy_coastal_battery` does not appear in Stage 9.
  - The `n2` sighting at `s9-late (196, 126)` was a `capture.mjs` scroll-teleport carryover: `enemy_shutter_bunker` from `s9-start` (`atScrollPx=144`, `R(31), C(14)`, `world=(195.8, 504)`) stayed alive across teleport onto `C(14)` where `enemy_aa_turret` (`atScrollPx=3088`, `R(215), C(14)`, `world=(195.8, 3448)`) shares column `C(14)` (`x=195.8`).

## 4. Item #18 — Unified Landmark Shadow Audit (All 5 Packs)

Shared deterministic pass in `tools/artgen/landmarkShadow.mjs`: colour `#0b0d1a`, alpha `150`, angle `45°` lower-right (`dx === dy`), length `Math.round(h * 0.8)` for 3D/height-field meshes and height tiers (`minimal=3, low=4, lowMed=5, medium=6, medTall=7, tall=8`) for silhouettes. Verified across `pilot-landmarks`, `classic_s1-landmarks`, `classic_s3-landmarks`, `classic_s6-landmarks`, and `classic_s9-landmarks`.
