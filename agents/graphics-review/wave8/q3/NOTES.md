# Wave 8 Task q3 — Core 1 (`core_s1`) & Core 3 (`core_s3`)

## Files in This Evidence Bundle
- `core-s1-before-after-1x.png`: Core 1 `start / mid / late / boss` (top: BEFORE on `main`, bottom: AFTER R5).
- `core-s3-before-after-1x.png`: Core 3 `start / mid / late / boss` (top: BEFORE on `main`, bottom: AFTER R4).
- `core-s1-full-strip-1x.png`: Core 1 full-stage 1× chunk strip (`valley_loop`, `valley_rail_loop`, `fortress_approach`, `boss_deck`, `rail_entry_overlay`).
- `core-s3-full-strip-1x.png`: Core 3 full-stage 1× chunk strip (`act1_yard`, `act2_smelter`, `act3_fortress`, `boss_arena`, seams).
- `weapons-5x4-1x.png`: All 5 weapons (`flamer`, `flame`, `spread`, `beam`, `seeker`) over `core-s1-mid`, `core-s1-boss`, `core-s3-mid`, `core-s3-boss`.
- `core-s1-seam-24f.png` & `core-s3-seam-24f.png`: 24-frame segment 0→1 seam filmstrips (ticks 1027..1171 / 1207..1351).

## Hold-Fire Metrics (Before → After)
| Frame | mean S | %V>0.6 | macro σV | micro σV | macro/micro |
|---|---|---|---|---|---|
| `core-s1-start` | 0.60 → **0.51** | 56% → **24%** | 0.149 → 0.134 | 0.140 → 0.138 | 1.07 → 0.97 |
| `core-s1-mid` | 0.59 → **0.51** | 56% → **21%** | 0.150 → 0.136 | 0.144 → 0.134 | 1.05 → 1.01 |
| `core-s1-late` | 0.57 → **0.48** | 58% → **21%** | 0.139 → 0.122 | 0.146 → 0.141 | 0.95 → 0.87 |
| `core-s1-boss` | 0.29 → 0.28 | 32% → 33% | 0.139 → **0.149** | 0.182 → **0.177** | 0.76 → **0.84** |
| `core-s3-start` | 0.39 → 0.42 | 26% → **18%** | 0.133 → **0.138** | 0.216 → **0.188** | 0.62 → **0.73** |
| `core-s3-mid` | 0.42 → 0.40 | 22% → 21% | 0.118 → **0.147** | 0.216 → **0.193** | 0.55 → **0.76** |
| `core-s3-late` | 0.38 → 0.40 | 19% → **15%** | 0.119 → 0.114 | 0.205 → **0.186** | 0.58 → **0.61** |
| `core-s3-boss` | 0.38 → 0.43 | 28% → **18%** | 0.143 → 0.112 | 0.242 → **0.229** | 0.59 → 0.49 |

## PixelLab Spend
- Total: **55 / 300** subscription generations (`$0.00` USD credit touched).
  - `core_s3_q3_pixellab.mjs`: 30 gens (3 lava/slag flow sheets → 4 seamless variants in `assets/tiles/core_s3/slag_variants.png`).
  - `core_s1_q3_pixellab.mjs`: 25 gens (`q3_cs1_ts_meadow_rock` Wang tileset + `q3_cs1_patch_rock_64` → rebuilt `assets/tiles/core_s1/kit.{png,json}`).

## Look-and-Fix Rounds
- **Core 3 (4 rounds):**
  - R1: Dark-iron grates with thin crimson ember slits, coolant vats off center, asymmetric bays, E-W gantries/pipe bridges/grated slag channels, 4-variant lava.
  - R2: Replaced round-blob lava with angular basalt crust + diagonal magma currents; moved E-W overhead bridges after `paintThreeRails()` so girders cross over rails with 13–14 px shadows; softened sleeper micro-noise.
  - R3: Expanded dark basalt chasms & raised sunlit steel aprons across outer rail shoulders for stronger macro contrast; smoothed 1-px lava specks; tuned boss arena dark pit vs pale-cream boss pop.
  - R4: Fixed copper pipe clearance beside basalt pits; added wall anchor shoes & crane trolley brackets. Final: 1,502 tiles, 100% agreement (7,056 checkpoints).
- **Core 1 (5 rounds):**
  - R1: Lowered meadow saturation, regenerated PixelLab sunlit limestone rocks with 4–5 px hard shadows, added E-W dry-stone hedgerow walls, mountain stream + arch culverts, elevated stone aqueduct, crossroads, and asymmetric boss arena with dark recessed blast-bay.
  - R2: Removed dark canyon-slit rock interior and Wang speck artefacts; framed mountain stream in `mid`/`late`; cleared landmark overlaps at E-W crossings.
  - R3: Calibrated meadow saturation to -15% (`mean S` 0.59 → 0.50); upgraded rock macro from PixelLab `raw_0.png`; upgraded 3-lobe pine groves, contoured weathered hedgerow walls, and boss blast scorch blooms.
  - R4: Added crag strata wobble on limestone tops, scalloped spruce grove-edge crowns, and shifted boss conduit cleanly into visible window.
  - R5: Tile deduplication pass (112-px swells, 32-px concrete/ballast, 16-px aligned blast-bay) to bring RAM well below 2 MB cap (`1,858 → 1,426` tiles, down from original 1,510) with identical visual finish. Final: 1,426 tiles, 100% agreement (8,313 checkpoints).

## Verification
- `node tools/tilegen/stage/build.mjs core_s1 --check` — identical
- `node tools/tilegen/stage/build.mjs core_s3 --check` — identical
- `node tools/tilegen/stage/build.mjs core_s2 --check` — identical
- `pnpm check:boundaries && pnpm typecheck && pnpm build` — passed
- `pnpm vitest run tests/render/coreStageTiles.test.ts --maxWorkers=2` — 59/59 passed
