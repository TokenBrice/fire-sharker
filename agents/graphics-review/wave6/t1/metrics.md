# Core Sector 1 (`core_s1` / `sec_1_emerald_foothills`) — Wave 6 `t1` Evidence

## In-Game Metrics (`pnpm gfx:metrics -- /tmp/cs1_r4 --summary`, port 4501, `?v8art=1`)

| frame | mean S | S p90 | V p05 | V p95 | %V>0.6 | cols95 | uniq | macro σV | micro σV | macro/micro | chroma σ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| core-s1-start | 0.63 | 0.88 | 0.11 | 1.00 | 58% | 46 | 2816 | 0.180 | 0.159 | 1.13 | 0.236 |
| core-s1-mid | 0.61 | 0.87 | 0.11 | 0.93 | 58% | 40 | 2362 | 0.176 | 0.156 | 1.13 | 0.224 |
| core-s1-late | 0.58 | 0.87 | 0.11 | 0.93 | 59% | 47 | 3000 | 0.159 | 0.165 | 0.96 | 0.217 |
| core-s1-boss | 0.33 | 0.77 | 0.10 | 0.95 | 38% | 46 | 4552 | 0.166 | 0.193 | 0.86 | 0.161 |
| MEAN non-boss (n=3) | 0.60 | 0.87 | 0.11 | 0.96 | 59% | 44 | 2726 | 0.172 | 0.160 | 1.07 | 0.226 |

## Asset & Budget Summary

- **Palette (`assets/palettes/core_s1.json`)**: 39 colours (1 black `#0b0d1a` + 12 jewel-teal `sea` + 11 `foliage` + 15 `earth`); 0 colours in enemy-bullet magenta band (`H 280-340, S>0.55, V>0.55`).
- **Tileset (`assets/tiles/core_s1/tileset.{png,json}`)**: 1,510 tiles, decoded RAM `~1.85 MB` (`<= 2.00 MB` cap), max checkerboard dither `<= 10%`.
- **Agreement**: 100.0% water/solid centre agreement across 8,313 build checkpoints, 100% synthetic agreement across segment-length variations, and 100% live sim bot spawn & path agreement across 4 seeds/playstyles.
- **PixelLab Generations Used**: 80 subscription generations (`$0.00` USD credit touched) for 4 Wang sets (`meadow_pine`, `meadow_rock`, `bank_meadow`, `meadow_dirt`) + 2 seamless macro patches (`pine_64`, `rock_64`), all cleaned and palette-locked via `tools/artgen/stages/core_s1_kit.mjs`.
- **Evidence Files (`1.4 MB` total)**:
  - `before-after-start-mid-late-boss.png` (top: flag-off legacy; bottom: `?v8art=1`)
  - `boss-readability.png` (`wpn_flamer`, `wpn_spread`, and 2× detail of Iron Colossus on `boss_deck`)
  - `full-stage-1x.png` (`valley_loop`, `valley_rail_loop`, `boss_deck` + `fortress_approach` + `rail_entry_overlay`)
  - `seam-filmstrip-24f.png` (24-frame scroll filmstrip across `seg 0 -> seg 1`, 6 ticks apart)
