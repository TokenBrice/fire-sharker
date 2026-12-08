# Phase 1C Verdict — PixelLab v2 + Deterministic Clean-Up Trial (D4)

**Scope:** Classic Stage 2 terrain tiles & Wang transitions (`assets/palettes/classic_s2.json`), 4 top-down landmarks with hard cast shadows, 4 shootout unit sprites (`v8p_*`, `assets/palettes/units.json`), and empirical multi-frame consistency tests (sea animation, turret 8-direction rotation, player fighter bank frames).  
**Account & Spend:** Starting balance **604.0 subscription generations** (`Tier 1: Pixel Apprentice`) + `$10.00` USD overflow. Ending balance **274.0 generations** + `$10.00` USD (**330.0 subscription generations used** across 42 API calls; **$0.00 of USD credit touched**). Every raw response is cached under gitignored `agents/graphics-review/phase1/p1c/raw/`.

---

## 1. Executive Summary (Per Asset Class)

| Asset Class | Verdict vs Alternatives | Why |
|---|---|---|
| **Organic tiles** (sea, sand, grass, lumpy forest canopy) | **Better** than coded motifs | Rich hand-crafted leaf clusters, scalloped silhouettes, and diagonal sea waves that avoid procedural noise/plasticity. Requires `clean.mjs` sub-palette locking (e.g., removing white foam specks from open sea) and avoiding standalone 16×16 `generate-image-v2` box frames. |
| **Hard-surface tiles** (tarmac/runway, concrete quay, wooden pier planks) | **Equal to slightly worse** than coded motifs | Crisp runway markings and planks are achievable by cherry-picking from 64-candidate grids, but `generate-image-v2` adds 1 px outer box frames and slight asymmetry on expansion joints that `deframe1px` and `cleanTarmacOuterFrame` had to strip. Code beats AI on mathematically crisp runway stripes and architectural symmetry. |
| **Transitions (Wang 16-tile sets)** (`sea<->sand`, `sand<->grass`, `grass<->forest`, `grass<->dirt`, `grass<->tarmac`) | **Strongly better** than coded motifs | `POST /create-tileset` (`mode: "pro"`, 16×16, `target_palette`, linked via `lower_reference_image` / `upper_reference_image`) is PixelLab's standout feature: 15 generations yields a complete, borderless, 16-tile Wang corner set matching shared terrain textures across pairs (foam + wet shoreline, lumpy canopy overhangs with shadows, dirt shoulders, concrete curbs). |
| **Static landmarks** (bunker, hangar + parked plane, wooden pier, radar station) | **Better** than Track L 3D for organic/weathered detail; **equal** on hard geometry | `generate-image-v2` (Pro, 10 gens → 16–25 candidates) produced genuine 16-bit arcade silhouettes (octagonal bunker, corrugated hangar + yellow hazard apron + parked fighter, timber pier, lattice radar dish) at exact 1× native pixels on our palette. However, `no_background: true` strips ground shadows, so deterministic lower-right cast shadows had to be baked in `clean.mjs`. |
| **Small static unit sprites** (player fighter, tank hull, tank turret, gunboat) | **Competitive / equal** to Track S hand-grid (for a single base frame) | At 10–15 gens per 25–64 candidates, single-frame quality is surprisingly high once canvas margin (~15%) is compensated and `clean.mjs` replaces the raw full black outline ring with selective shadow-side outlining. Still needs human/director cherry-picking and re-rolls (e.g., gunboat v1 was too dark over cobalt sea; v2 fixed deck contrast). |
| **Multi-frame consistency** (aircraft bank frames, turret 8/16-dir rotations) | **Worse — DO NOT USE for mechanical/player frames** | Hard empirical failure on precision shmup animation (see §3). Only **organic ambient loops** (`animate-with-text-v3` on deep sea waves, 1 gen) succeeded cleanly. |

**Recommendation for the Phase 1 Gate (D3 / D4):**
- **Adopt PixelLab v2 Pro (`create-tileset` + `generate-image-v2` + `clean.mjs`) as primary for organic terrain tiles, Wang transition sets, and static landmarks** (with coded motifs handling exact geometric overlays like runway markings/crisp curbs where symmetry matters).
- **Keep D4's ban on AI multi-frame units:** Track L (deterministic 3D rasteriser) must own rotating turrets and ≥40 px multi-direction machines; Track S (hand-edited pixel masks) must own 5-frame player banking and ≤36 px units.

---

## 2. Evidence & Measurements

All evidence sheets sit in `agents/graphics-review/phase1/p1c/` (~308 KB total):
- **Mock 270×360 screens:** `mock_terrain_1x.png` / `mock_terrain_3x.png` (tiles only) and `mock_diorama_1x.png` / `mock_diorama_3x.png` (tiles + 4 landmarks + 4 shootout sprites + offset air shadow).
- **Raw vs Cleaned contact sheets:** `sheet_tiles_raw_vs_clean_{1x,4x}.png` and `sheet_sprites_raw_vs_clean_{1x,4x}.png` (composited over real Classic S2 sea/sand/grass).
- **Multi-frame consistency board:** `sheet_multiframe_4x.png` (4 rows: turret 8-dir object, turret `/rotate`, fighter `animate-with-text-v3` bank, fighter `/rotate`).

### Automated Screen Metrics (`tools/gfx/metrics.mjs`)
| Frame | mean S | S p90 | V p05 | V p95 | %V>0.6 | uniq cols | macro σV | micro σV | macro/micro |
|---|---|---|---|---|---|---|---|---|---|
| `mock_terrain_1x` | 0.62 | 0.84 | 0.16 | 0.87 | 54% | 27 (≤48) | 0.143 | 0.122 | 1.17 |
| `mock_diorama_1x` | 0.59 | 0.84 | 0.16 | 0.87 | 50% | 77 (≤512) | 0.144 | 0.142 | 1.02 |

**Honest shortfall against §3.3 acceptance gates:** Saturation (`mean S 0.62`, `S p90 0.84`), bright range (`V p95 0.87`, `54% > 0.6`), and colour discipline (`27` terrain colours, `0` forbidden magenta pixels) match the Mega Drive reference bar well. However, **`macro/micro` (1.17) and `macro σV` (0.143) sit below the ≥1.5 / ≥0.18 mixed-land gate**, and `V p05` is `0.16` (target `≤0.15`), because PixelLab's sea waves and sand ripples still carry higher 1–2 px micro-contrast than Toaplan's ultra-flat sand/sea base masses. Pushing `macro/micro ≥ 1.5` in production will require flatter low-contrast base tiles (or reducing ripple contrast in `clean.mjs`) paired with darker deep-forest shadow masses.

### Cleaned Asset QA Metrics
- **Tileset (`assets/tiles/pilot-p/classic_s2.png`, 108 tiles, 16×16 @ 1×):** 100% locked to `classic_s2.json` sub-palettes, `0` forbidden magenta pixels, seamless tile mean edge-to-interior ratio improved from `1.67` → `1.35` via `clean.mjs`.
- **Shootout Sprites (`assets/sprites/pilot-p/sprites.png` + `sprites.json`):**
  - `v8p_player_fighter`: `36×32`, `L3_AirUnits`, 10 cols, 0 orphans, darkEdge `0.462`, 0 magenta.
  - `v8p_tank_light_hull`: `23×30`, `L2_GroundUnits`, 10 cols, 6 orphans, darkEdge `0.781` (treads count as dark boundary), 0 magenta.
  - `v8p_tank_light_turret`: `14×20`, `L2_GroundUnits`, 9 cols, 2 orphans, darkEdge `0.489`, 0 magenta.
  - `v8p_gunboat_hull`: `16×43`, `L2_GroundUnits`, 10 cols, 1 orphan, darkEdge `0.681`, 0 magenta.
- **Landmarks (`assets/sprites/pilot-landmarks/landmarks.png` + `landmarks.json`, all `L2_GroundUnits`):**
  - `v8p_lm_bunker`: `40×42` (`34×36` + 6×6 cast shadow), 10 cols, 0 orphans, darkEdge `0.363`.
  - `v8p_lm_hangar`: `59×54` (`52×48` + 7×6 roof shadow), 14 cols, 2 orphans, darkEdge `0.589`.
  - `v8p_lm_pier`: `32×67` (`27×63` + 5×4 shadow), 8 cols, 5 orphans, darkEdge `0.552`.
  - `v8p_lm_radar`: `42×44` (`36×38` + 6×6 cast shadow), 13 cols, 6 orphans, darkEdge `0.533`.

---

## 3. Observed Failure Modes & Multi-Frame Findings

1. **Standalone 16×16 tile box framing (`generate-image-v2`):** Even with `"no borders, seamless tileable"`, 16×16 single-tile prompts reliably draw a 1 px dark frame around the tile perimeter (visible on raw deep sea, shallow surf, tarmac, and pier planks in `sheet_tiles_raw_vs_clean_4x.png`). **Mitigation:** use `create-tileset` (`mode: "pro"`) for seamless terrain and `deframe1px()` + interior cropping from larger patches in `clean.mjs`.
2. **Background removal strips cast shadows:** `no_background: true` erased the prompted lower-right ground shadow from the bunker and radar and trimmed it on the hangar. **Mitigation:** deterministic `addHardCastShadow()` in `clean.mjs` (guarantees identical 45° shadow angle and opacity across every landmark).
3. **12–18% transparent canvas margin:** Requesting `28×32` or `24×44` yielded `19×27` and `13×36` opaque sprites. **Mitigation:** request ~`+8 px` canvas padding (`42×40` → `36×32`, `34×36` → `23×30`, `32×52` → `16×43`, `72×52` → `52×48`) rather than upscaling.
4. **Full black outline rings (dark-edge fraction ~0.95–1.00):** Raw sprites wrap lit top-left edges in `#0b0d1a`. **Mitigation:** `clean.mjs` `applySelectiveOutline()` lifts lit-side edge pixels to darkest material ramp steps while retaining `#0b0d1a` on the lower-right shadow side.
5. **Prompt keyword leakage (`create-image-pixen`):** Including `"shoot em up"` in the first sea tile probe caused Pixen to draw red aircraft/bullet shapes into the ocean water. Terrain prompts must describe purely physical terrain.
6. **Zero mixels / grid drift on v2 Pro:** Notably, PixelLab v2 Pro (`create-tileset` and `generate-image-v2`) produced native 1×1 pixel grids with `detectedGrid.scale = 1` and obeyed `target_palette` closely — mixels and off-grid blur were **not** major issues on v2 Pro (unlike generic diffusion models).
7. **Multi-frame consistency failures (`sheet_multiframe_4x.png`):**
   - **Tank turret via `POST /create-8-direction-object` (10 gens):** Best of the rotation tools — genuinely rotated the barrel across all 8 directions on-palette — but suffered **top-hatch drift** (0 cupolas at N, 1 large cupola at E/W, 2 diagonal dots at NE/SE/SW/NW, 2 mismatched hatches at S), **camera-pitch pop** (E/W appear 3/4 oblique while N/S are pure overhead), and 1–2 px barrel length/pivot wobble.
   - **Tank turret via `POST /rotate` (7 gens):** Complete failure — barrel stayed stuck pointing north and mutated into leaf/T shapes while the body barely shifted.
   - **Player fighter bank via `POST /animate-with-text-v3` (2 gens):** Yawed the wings diagonally instead of rolling along the fuselage axis, blew out the crimson palette to white glare on bank-left, and hallucinated a yellow wingtip explosion/muzzle flash on bank-right.
   - **Player fighter tilt via `POST /rotate` (4 gens):** Yawed the aircraft heading in 3/4 view instead of rolling wings while flying north, and broke the propeller into twin antennae.
   - **Sea wave shimmer via `POST /animate-with-text-v3` (1 gen):** **Success** — produced a coherent 4-frame diagonal shimmer loop matching the Wang sea tile's stroke angle and palette.

---

## 4. Repair Effort & Cost per Usable Asset

| Endpoint | Calls | Total Gens | Usable Assets Delivered | Effective Cost / Usable Asset |
|---|---:|---:|---|---|
| `POST /create-tileset` (pro, 16×16 Wang) | 5 | 75 | 80 Wang tiles (5 complete 16-tile pairs) | **15 gens / transition pair** (~0.94 gen / tile) |
| `POST /generate-image-v2` (terrain patches/bases) | 8 | 80 | 18 base tiles (after deframing/cropping) | **~4.4 gens / base tile** (shared across 16–64 candidates/call) |
| `POST /animate-with-text-v3` (sea wave loop) | 1 | 1 | 4 animated sea frames + 3 sea variants | **0.25 gens / frame** |
| `POST /generate-image-v2` (4 landmarks + 1 re-roll) | 5 | 50 | 4 landmarks (bunker, hangar, pier, radar) | **12.5 gens / landmark** |
| `POST /generate-image-v2` (4 units + 4 re-rolls) | 8 | 100 | 4 base shootout sprites | **25 gens / unit** (10–15 gens/call × 1–2 passes) |
| Multi-frame trials (`8-dir`, `/rotate`, fighter `anim`) | 14 | 23 | 0 ship-ready unit frames (research evidence) | N/A (rejected for production units) |
| Initial Pixen probe (discarded) | 1 | 1 | 0 | N/A |
| **Total** | **42** | **330** | **108 tiles + 4 landmarks + 4 units** | **~2.8 gens / delivered asset** (~170 gens/stage for full Classic terrain + landmarks) |

**Automation vs manual effort:** Once prompts and `target_palette` were tuned, `clean.mjs` handled grid verification, OKLab sub-palette locking, deframing, orphan removal, selective outlining, and deterministic cast-shadow baking with **zero manual pixel editing**. The remaining human/director work is curating the best candidate out of each 16–64 grid, compensating canvas margins, and tuning per-material cleanup flags (e.g., `orphanPasses: 0` on fine planks/grass tufts).
