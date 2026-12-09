# Wave 7 Task `p3` — Classic Stage 9 (Glacier Pipe, #4) & Classic Stage 3 (Archipelago, #19)

Own-art-only in-game captures (`?v8art=1`, port 4603, seed 7). Total directory size < 3 MB. Semi-transparent player in captures is a known harness artefact.

## PixelLab Budget
- **Spent:** `75 / 200` subscription generations (`$0.00` USD credit touched).
- **Assets generated (cached in gitignored `agents/graphics-review/captures/w7-p3-raw/`, cleaned & committed to `assets/tiles/classic_s9/{kit,p3_materials}.png`):**
  - `p3_wang_chasm_snow` (15 gens) — deep blue-black chasm + brash ice to snow Wang set
  - `p3_wang_ice_snow` (15 gens) — sapphire glacier ice pond to snow Wang set
  - `p3_wang_snow_basalt` (15 gens) — snow to dark blue-black arctic basalt Wang set
  - `p3_patch_basalt_64` (10 gens, cherry-picked `raw_11.png`) — diagonal faceted basalt plates
  - `p3_patch_brash_64` (10 gens, cherry-picked `raw_1.png`) — deep abyssal water + brash ice shards
  - `p3_patch_snowdrift_64` (10 gens, cherry-picked `raw_6.png`) — wind-carved diagonal snowdrifts

## Before vs After In-Game Metrics (`--hold-fire`, `270×360`)

| Frame | Before V p05 | After V p05 | Before %V>0.6 | After %V>0.6 | Before macro σV | After macro σV | Before mac/mic | After mac/mic |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `classic-s9-start` | 0.15 | **0.10** | 64% | **57%** | 0.211 | **0.238** | 1.40 | **1.51** |
| `classic-s9-mid` | 0.18 | **0.11** | 74% | **65%** | 0.163 | **0.205** | 1.27 | **1.43** |
| `classic-s9-late` | 0.10 | **0.10** | 65% | **60%** | 0.203 | **0.215** | 1.24 | 1.23 |
| `classic-s9-boss` | 0.15 | **0.10** | 53% | **52%** | 0.187 | **0.207** | 0.97 | **1.07** |
| `classic-s3-boss` | 0.13 | 0.13 | 22% | **20%** | 0.119 | **0.121** | 0.75 | **0.79** |

## Look-and-Fix Logs

### Classic Stage 9 (`classic_s9`, #4 — 6 rounds)
1. **R1:** Shifted `ground` rock ramp (`R0..R4`) in `assets/palettes/classic_s9.json` from brown to dark blue-black arctic basalt (`#0b101b..#657d99`); remapped `kit.png` and `nunatak` landmark; added option-gated `smoothRadius` & `warp` (`noWarpKind: K_PIPE`) to `lattice.mjs`; wired PixelLab `chasm_snow`, `ice_snow`, `snow_basalt` Wang sets and 64×64 basalt/brash/snowdrift materials; added two-pass SDF chamfer smoothing, curved N/W lit ice-cliff faces, S/E hard shadows, and per-screen dark basalt/chasm anchors. (Tile count: 2,808 — over cap; spotted starry-sky brash dots and 16×16 snow border contrast.)
2. **R2:** Concentrated brash-ice floes near cliff bases (`dIn <= 14`) with deep calm abyssal water in chasm interiors; removed legacy square sastrugi blocks; switched coastal wobble to 64 px periodic noise; dropped tiny `< 320/420 px` puddle specks. (Tile count: 2,144; spotted 32 px diagonal snow stripe repeat.)
3. **R3:** Tightened SDF chamfer to 1-pass `R=6` zero wobble, increased lattice `smoothRadius: 16` + `warp.amp: 12` to bend 1-cell horizontal cliff runs, cleared stray outside-mask ice pixels. (Tile count: 2,189; diagnosed 64 px phase multiplication across border tiles.)
4. **R4:** Switched border cliff/brash/basalt sampling to 32 px periodic (4 phases), tightened basalt cast shadow to 6 px (`>= 6 px` per §3.1), clamped SDF to `±6`, normalized pure snow drifts to silky `S5/S4`. **Tile count dropped to 1,557** (5/5 S9 tests green). Captured in-game at 3×: spotted 32 px dark `V0` polka dots inside chasms, stray black Wang whiskers on snow, ragged lake cutout in `late`, and faint 64 px drift wrap seam.
5. **R5:** Replaced chasm `pNoise32` swell with smooth diagonal fjord bands (kills polka dots); cleared orphan black Wang pixels outside rock/void (kills floating specks/whiskers); closed 4 px holes in ice-lake masks; shifted snowdrifts to ~80% `S5` + ~20% `S4`.
6. **R6:** Tapered 64 px `DRIFT_TEX` with a smooth sine envelope (eliminates 64 px wrap seam on snow) and raised ice-lake hole close to `5.0 px` (smooths `late` lake corner). Final tile count: **1,548** (`100%` semantic agreement).

### Classic Stage 3 (`classic_s3`, #19 — 2 rounds)
- **Boss corridor audit (`classicTilemaps.ts`):** Semantic rows `22..48` (`wy 352..783`, where direct boss-segment start / `capture.mjs classic-s3-boss` scrolls at `wy 367..727`) and rows `247..271` (`wy 3952..4351`, final 360 px boss approach) are **100% semantic water (`kind 0`)** — no semantic land cells collide with the Emerald Dreadnought (`x ≈ 43..227`). All collisions were decorative open-sea landmarks and shoals.
- **R1:** Added option-gated `avoidBands` in `landmarks.mjs` and `clearBands` + `variedShapes` (seeded crescent/hook/twin-lobe/diagonal shoal archetypes) in `seaLagoon.mjs`; created `classic_s3_p3.mjs` adding 3 seeded organic sea-islet landmarks (`atoll_palms`, `watchtower_cay`, `coral_arch_islet`, all ≤ 15 colours) and upgrading `sea_fort_ruin` (courtyard flagstones, masonry rubble, 3 px lower-right inner wall shadow); softened the lone semantic sand cell at `(r10, c10)` to a low wet sandbar spit. Cleared both `wy 390..745` and `wy 3940..4360` of islands/landmarks.
- **R2:** Locked `lighthouse_rock` to start (`y: [0, 500]`), preserved `jetty` on Island 2's north coast (`y: 2992`), placed upgraded `sea_fort_ruin` at `late` (`y: 3494`), `beached_wreck` at `mid` (`y: 1891`), and tightened `clearBands[0].y1 = 740` so `coral_arch_islet` (`y: 787`) keeps its full lagoon shoal. Result: **10/10 landmarks are distinct types (zero repeated sea islets)**, **1,469 tiles** (down from 1,649), **100% semantic agreement**, `classic_s2` and `classic_s8` verified byte-identical.
