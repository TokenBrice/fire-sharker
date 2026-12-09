# Wave 6 — Task `t5` (Core Sector 5: Frostbound Perimeter)

## Visual Direction & Distinct Identity
- **Theme**: Frozen arctic sea & fortified ice-base — distinct from Classic Stage 9 (warm brown rock & orange pipelines).
- **Palette** (`assets/palettes/core_s5.json`): 42 colours (≤ 48), 3 sub-palettes (`sea` 12, `ice` 14, `fort` 15) + shared black `#0b0d1a`. Snow body stays calm cool-ivory at V = 0.82–0.85 (`SN4 #b4c2d2`, `SN5 #c0ccd8`), reserving `SN6 #d0dae4` (V = 0.89) strictly for 1 px rims/cornices. Zero forbidden bullet-band or hazard-yellow pixels.
- **PixelLab Generations Used**: **120 / 200** (subscription only; USD credit untouched; all raw outputs cleaned and palette-locked through `tools/artgen/clean.mjs`):
  - 4 reference-linked Pro 16×16 Wang transition sets (`cs5_wang_ice_snow`, `cs5_wang_snow_rock`, `cs5_wang_sea_snow`, `cs5_wang_bunker_snow` — 60 gens).
  - 3 seamless 64×64 organic patches (`cs5_patch_dunes_64`, `cs5_patch_crevasse_64`, `cs5_patch_pressure_64` — 30 gens).
  - 3 static weathered landmarks (`cs5_lm_ice_wreck`, `cs5_lm_buried_ruin`, `cs5_lm_supply_sledge` — 30 gens) cleaned + unified lower-right shadow (`#0b0d1a` α 150) and merged with 3 Track L hard-surface buildings (`beacon_mast`, `weather_station`, `radar_hut`).
- **6-Chunk Core Layout** (1,729 unique tiles, under 2 MB RAM cap; 100% water/solid agreement):
  - `pack_sea_loop` (Seg 0–2, 1680 px = 4 × 420 px bridge cycle): frozen woven arctic sea lead with angular drifting pack-ice floes, brash ice, bright ice rims & dark SH under-lines; glacier-blue ice with bold diagonal sapphire crevasses; sculpted snowdrifts & pressure ridges; bridgehead piers aligned to `Sector5ArcticField`; half-buried dark-slate bunkers with amber beacons.
  - `gauntlet_loop` (Seg 3–4, 1120 px): denser sapphire-crevasse ice shelves & faceted dark-slate basalt cliffs.
  - `citadel_gate` & `arena_gate` (96 px edge-to-edge armored perimeter gate overlays with curved snowdrifts and amber beacons).
  - `citadel_loop` (Seg 5–6, 560 px = 5 asymmetric bays): armored staging decks with de-icing amber heat grates, blast doors, frosted helipads, snow-drifted casemates, and recessed sapphire cryo-conduits.
  - `boss_arena_loop` (Seg 7, 560 px, `suppressBridges: true`): bright frost-swept launch apron framed by dark-slate outer bastions, alternating deck vents/hatches, and tread guide rails aligned pixel-exact under the 224 px Cryo-Carrier treads.

## Four Look-and-Fix Rounds
1. **Round 1**: Built baseline PixelLab kit + 6 chunks; verified strong value separation (`V p05 = 0.11–0.16`, `V p95 = 0.85–0.89`) and boss contrast. Caught landmark overlap under Seg 0 hangar, sketchy pressure-ridge block, unaligned boss tread rails & bridgehead piers, and jagged citadel edges.
2. **Round 2**: Fixed spawn-lane landmark exclusions, aligned boss tread rails (`x ∈ [42..58], [212..228]`) & bridge piers (`crevasseCenterX ± 34`), smoothed citadel flanks, widened sea lead min width for 100% synthetic seam agreement.
3. **Round 3**: Replaced linear diagonal snow/rock waves with calm 64×80 organic crescent snowdrifts and 2D faceted slate crags; staggered snow feature stamps asymmetrically; downscaled & placed `ice_wreck` and `buried_ruin` landmarks; cleaned `citadel_loop` landmarks off heat grates; varied boss arena apron panels across the 7 bays.
4. **Round 4**: 24-frame Seg 4→5 seam filmstrip caught outer-flank cliff cutoffs behind `citadel_gate`; extended `citadel_gate` & `arena_gate` edge-to-edge (`[0..102]` & `[168..269]`) with organic curved parapet snowdrifts. Verified Phase 2 `ARMOR BROKEN!` exposed cold-cyan reactor vs aqua spread shots.

## In-Game Metrics & Readability (Round 4, `?v8art=1`, `wpn_spread`)
| Frame | S p90 | V p05 | V p95 | macro σV | micro σV | macro/micro |
|---|---:|---:|---:|---:|---:|---:|
| `core-s5-start` | 0.80 | 0.13 | 0.88 | 0.172 | 0.150 | 1.15 |
| `core-s5-mid` | 0.80 | 0.13 | 0.87 | 0.185 | 0.144 | 1.29 |
| `core-s5-late` | 0.81 | 0.17 | 0.86 | 0.180 | 0.157 | 1.15 |
| `core-s5-boss` | 0.80 | 0.10 | 0.89 | 0.160 | 0.191 | 0.84 |

- **OKLab ΔE**: Cryo-Carrier dark navy vs arena apron **0.412** (vs snow **0.519**); magenta bullets **0.291–0.526**; aqua spread core **0.137–0.641** + dark outline **0.675** on snow & **0.785** vs open cyan reactor; flame **0.213–0.531**; beam **0.225–0.674**; seeker **0.260–0.710**; P/medal pickups **0.181–0.607**.

## Files
- `before-after.png` — Legacy (`?v8art=0`) vs v0.8 (`?v8art=1`) across `start`, `mid`, `late`, `boss`.
- `full-stage-1x.png` — Complete 1× native strip of all 6 chunks in scroll order.
- `seam-filmstrip-24.png` — 24-frame Seg 4→5 scroll filmstrip across `citadel_gate` (zero sea-lead jump).
- `readability-and-boss.png` — Spread + pickups, Flamer, Beam, Seeker + pickups, and Phase 2 open cyan reactor with aqua spread shots.
