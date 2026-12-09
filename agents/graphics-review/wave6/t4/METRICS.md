# Core Sector 4 — "Scorched Dune Bastion" (`core_s4`, task `t4`)

## Visual Metrics (1× canvas, `?v8art=1`, port 4504)

| Checkpoint | Before (Legacy) mean S / V p05 / %V>0.6 / macro σV | After (v0.8 Tile Terrain) mean S / V p05 / %V>0.6 / macro σV |
|---|---|---|
| `core-s4-start` (Seg 0 dry canyon) | `0.42` / `0.21` / `12%` / `0.156` | **`0.53`** / **`0.10`** / **`77%`** / **`0.194`** |
| `core-s4-mid` (Seg 3 turquoise oasis) | `0.41` / `0.21` / `11%` / `0.154` | **`0.55`** / **`0.10`** / **`73%`** / **`0.189`** |
| `core-s4-late` (Seg 5 limestone bastion) | `0.41` / `0.20` / `11%` / `0.152` | **`0.48`** / **`0.08`** / **`58%`** / **`0.215`** |
| `core-s4-boss` (Seg 7 Twin-Hull Leviathan) | `0.43` / `0.19` / `14%` / `0.161` | **`0.46`** / **`0.08`** / **`44%`** / **`0.195`** |

- **Palette**: 43 colours (`shared.black` `#0b0d1a` + 12 `sea` turquoise weave + 15 `canyon` salt-sand/terracotta/palm + 15 `bastion` bleached limestone/basalt tarmac/convoy earth/amber-terracotta accents), 0 bullet-band colours.
- **Tileset**: 904 unique 16×16 tiles (`assets/tiles/core_s4/tileset.png`, well under 2 MB RAM cap; <= 10% dither per tile).
- **Gameplay agreement**: 5,952/5,952 = **100.0%** `centreWaterSolid` at build time + 100% live stepped-run agreement with `Sector4DuneField.sampleSurface` across 4 bot seeds/styles and synthetic elastic profiles.

## PixelLab Generations Used
- **140 / 200** subscription generations used (`$0` USD credit touched):
  - 4 Pro 16×16 Wang tilesets (60 gens): `cs4_ts_salt_alkali` (15), `cs4_ts_salt_rubble` (15), `cs4_ts_salt_oasis` (15), `cs4_ts_redrock_strata` (15) → cleaned & OKLab palette-locked via `tools/artgen/stages/core_s4_kit.mjs` into `assets/tiles/core_s4/kit.{png,json}`.
  - 7 decorative static landmarks (80 gens): `ruined_columns` (10), `caravan_camp` (10), `oasis_well` (15), `watchtower` (10), `dune_wreck` (10), `supply_dump` (15), `oasis_palms` (10) → cleaned & unified-shadow baked via `tools/artgen/stages/core_s4_landmarks.mjs` into `assets/sprites/core_s4-landmarks/{landmarks.png,manifest.json}`.

## Evidence Files
- `before-after-start-mid-late-boss.png`: Legacy vs v0.8 1× playfield captures (`start`, `mid`, `late`, `boss`).
- `weapons-readability.png`: All 5 weapons (`wpn_beam`, `wpn_spread`, `wpn_seeker`, `wpn_flame`, `wpn_flamer`) + Twin-Hull Leviathan boss separation.
- `full-stage-1x-strip.png`: Stitched 1× full-stage strip of all 7 chunks (`canyon_dry` → `oasis_enter` → `oasis_loop` → `bastion_enter` → `bastion_approach` → `boss_threshold` → `boss_arena`).
- `oasis-seam-filmstrip-24f.png`: 24-frame scroll filmstrip (rows 0–1: Seg 0→1 `oasis_enter` transition seam; rows 2–3: Seg 4→5 `bastion_enter` aqueduct gatehouse seam).
