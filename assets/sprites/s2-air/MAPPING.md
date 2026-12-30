# `assets/sprites/s2-air/` — Sprite Mapping (Task S2-E, Track L)

All sprites are `pixelScale: 1` (1 art px = 1 logical px), authored facing DOWN (`+y`), key light top-left, selective `#0b0d1a` shadow-side outline, ramps strictly from `assets/palettes/units.json`.

Built by `node tools/spritegen/buildS2Air.ts`, then `node tools/artgen/apply_nb3_pack.mjs --pack s2-air` (mandatory: a plain build drops the `nb3_sources/` art).

## Part 1 — Stage 2 Large Air Units

| Legacy Enemy ID | Legacy Sprite ID | Pack Sprite ID(s) | Size (w×h) | Anchor (x,y) | Layer | `replaces` / Notes |
|---|---|---|---|---|---|---|
| `enemy_red_blimp` | `blimp_red_carrier` | `v8l_blimp_red_carrier` | 48×60 (bbox 43×54) | 24, 30 | `L3_AirUnits` | `replaces: "blimp_red_carrier"`. No legacy wreck frame. |
| `enemy_retrofit_zeppelin` | `zeppelin_retrofit` | `v8l_zeppelin_retrofit` | 64×104 (bbox 59×97) | 32, 52 | `L3_AirUnits` | `replaces: "zeppelin_retrofit"`. No legacy wreck frame. |
| `enemy_super_bomber` | `enemy_super_bomber` | `v8l_super_bomber_bm1`, `v8l_super_bomber_b0`, `v8l_super_bomber_bp1` | 96×72 (bbox 86–96×72) | 48, 36 | `L3_AirUnits` | `b0` has `replaces: "enemy_super_bomber"`. Bank frames `bm1`/`bp1` (`bank: -1/+1`) ready for horizontal-velocity banking. No legacy split turret. |
| `enemy_super_bomber` (props) | *(none — new 4-frame overlay)* | `v8l_super_bomber_prop_0`…`3` | 96×72 (bbox 70×7) | 48, 36 | `L3_AirUnits` | 4-frame animated prop-disc overlay matching `b0` anchor `(48,36)` across all 4 nacelles (`x = ±29.5, y = +16.3` and `x = ±16.0, y = +19.6`). Draw over `b0` at `(bx, by)` cycling `(tick >> 1) & 3`. |
| `enemy_heavy_gunship` | `enemy_heavy_gunship` | `v8l_heavy_gunship_bm1`, `v8l_heavy_gunship_b0`, `v8l_heavy_gunship_bp1` | 56×48 (bbox 51–55×48) | 28, 24 | `L3_AirUnits` | `b0` has `replaces: "enemy_heavy_gunship"`. Bank frames `bm1`/`bp1` (`bank: -1/+1`). No legacy split turret. |

## Stage 2 boss

The Stage 2 boss (`boss_c2_gantry`) moved to its own pack, `assets/sprites/s2-boss/` (see its `MAPPING.md`). This pack carries no boss sprites and no `dirSets`.

## Renderer Special-Case Notes

1. **Optional air banking & bomber prop overlay:** the renderer can pick `*_bm1`/`*_bp1` from horizontal velocity on `enemy_super_bomber` and `enemy_heavy_gunship`, and overlay `v8l_super_bomber_prop_0..3` on `b0`.
