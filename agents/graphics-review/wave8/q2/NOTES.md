# Wave 8 Task q2 — Core 4 (`core_s4`) & Core 5 (`core_s5`)

## PixelLab Budget
- Used: **235 / 450** subscription generations (USD credit untouched; all responses cached in gitignored `agents/graphics-review/captures/w8-q2-raw/`).
  - `core_s5`: 120 gens (4 Pro Wang sets, 4 seamless 64×64 ice/floe patches, 2 iceberg landmarks) → cleaned into `assets/tiles/core_s5/{kit,q2_materials}.png` & `assets/sprites/core_s5-landmarks/`.
  - `core_s4`: 115 gens (5 Pro Wang sets, 4 seamless 64×64 red-rock/basalt/rubble/dune patches) → cleaned into `assets/tiles/core_s4/{kit,q2_materials}.png` (removed all Classic S1/S6 kit imports) & harmonized `oasis_well` landmark water.

## Metrics (in-game 270×360 `--hold-fire`, BEFORE → AFTER)
| Checkpoint | V p95 | %V > 0.6 | mean S | V p05 | macro σV |
| --- | --- | --- | --- | --- | --- |
| `core-s4-start` | 0.94 → **0.84** | 76% → **51%** | 0.48 → **0.57** | 0.08 → **0.08** | 0.194 |
| `core-s4-mid` | 0.91 → **0.84** | 66% → **43%** | 0.55 → **0.62** | 0.08 → **0.08** | 0.191 |
| `core-s4-late` | 0.94 → **0.85** | 51% → **37%** | 0.43 → **0.46** | 0.08 → **0.08** | — |
| `core-s4-boss` | 0.91 → **0.85** | 40% → **31%** | 0.42 → **0.44** | 0.08 → **0.08** | — |
| `core-s5-start` | 0.85 → **0.85** | 66% → **34%** | 0.34 → **0.58** | 0.13 → **0.09** | 0.207 |
| `core-s5-mid` | 0.85 → **0.85** | 64% → **43%** | 0.36 → **0.53** | 0.13 → **0.09** | 0.215 |
| `core-s5-late` | 0.85 → **0.85** | 42% → **16%** | 0.34 → **0.51** | 0.17 → **0.10** | — |
| `core-s5-boss` | 0.89 → **0.83** | 41% → **16%** | 0.30 → **0.41** | 0.17 → **0.10** | 0.112 |

## Look-and-Fix Rounds
- **Core 5 (5 rounds):** R1 frozen-sea Voronoi chamfered floes + dark sea + E-W leads/ridges + dark steel boss berth → R2 exact `weaveA` dark arctic sea seamless across 0..270, borderless snow/ridge sampling, multi-tier icebergs, natural jammed belts → R3 faceted polygon icebergs, tapered lead chamfers, anchored bridge shelves, landmark clearance → R4 chamfered octagonal bridge pads, E-W/diagonal pressure ridges (no vertical pinstripes), berth cast shadows, inner walkway contrast → R5 560-px periodic base weave & 32×32 sampling reducing tiles from 2,256 → **1,653** (under 2 MB RAM cap; 7,590/7,590 = 100% water/solid agreement).
- **Core 4 (4 rounds):** R1 deleted pale salt-crackle & Classic S1/S6 imports, lowered sand (V ≤ 0.84), darkened oasis canal (V ≤ 0.40), built asymmetric west 3-tier mesa vs east recessed box-canyon + E-W wadi/trenches → R2 SDF-smoothed basalt, broad stepped travertine E-W terrace + 14 px shadow band, bastion trench cliff extensions, landmark x-bound fix → R3 sculpted organic volcanic basalt outcrops per screen + stone convoy ramps → R4 full seamless 64×64 dune wrapping (removed 52 px seam), organic oasis foliage gaps, centered boss E-W trench (**1,462** unique tiles; 5,952/5,952 = 100% water/solid agreement).

## Evidence Files
- `core_s4-before-after-1x.png`, `core_s5-before-after-1x.png`
- `core_s4-full-strip-1x.png`, `core_s5-full-strip-1x.png`
- `core_s4-weapons-boss-1x.png`, `core_s5-weapons-boss-1x.png`
- `core_s4-seam-24f.png`, `core_s5-seam-24f.png`
