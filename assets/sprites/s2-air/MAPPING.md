# `assets/sprites/s2-air/` — Sprite Mapping (Task S2-E, Track L)

All sprites are `pixelScale: 1` (1 art px = 1 logical px), authored facing DOWN (`+y`), key light top-left, selective `#0b0d1a` shadow-side outline, ramps strictly from `assets/palettes/units.json`.

## Part 1 — Stage 2 Large Air Units

| Legacy Enemy ID | Legacy Sprite ID | Pack Sprite ID(s) | Size (w×h) | Anchor (x,y) | Layer | `replaces` / Notes |
|---|---|---|---|---|---|---|
| `enemy_red_blimp` | `blimp_red_carrier` | `v8l_blimp_red_carrier` | 48×60 (bbox 43×54) | 24, 30 | `L3_AirUnits` | `replaces: "blimp_red_carrier"`. No legacy wreck frame. |
| `enemy_retrofit_zeppelin` | `zeppelin_retrofit` | `v8l_zeppelin_retrofit` | 64×104 (bbox 59×97) | 32, 52 | `L3_AirUnits` | `replaces: "zeppelin_retrofit"`. No legacy wreck frame. |
| `enemy_super_bomber` | `enemy_super_bomber` | `v8l_super_bomber_bm1`, `v8l_super_bomber_b0`, `v8l_super_bomber_bp1` | 96×72 (bbox 86–96×72) | 48, 36 | `L3_AirUnits` | `b0` has `replaces: "enemy_super_bomber"`. Bank frames `bm1`/`bp1` (`bank: -1/+1`) ready for horizontal-velocity banking. No legacy split turret. |
| `enemy_super_bomber` (props) | *(none — new 4-frame overlay)* | `v8l_super_bomber_prop_0`…`3` | 96×72 (bbox 70×7) | 48, 36 | `L3_AirUnits` | 4-frame animated prop-disc overlay matching `b0` anchor `(48,36)` across all 4 nacelles (`x = ±29.5, y = +16.3` and `x = ±16.0, y = +19.6`). Draw over `b0` at `(bx, by)` cycling `(tick >> 1) & 3`. |
| `enemy_heavy_gunship` | `enemy_heavy_gunship` | `v8l_heavy_gunship_bm1`, `v8l_heavy_gunship_b0`, `v8l_heavy_gunship_bp1` | 56×48 (bbox 51–55×48) | 28, 24 | `L3_AirUnits` | `b0` has `replaces: "enemy_heavy_gunship"`. Bank frames `bm1`/`bp1` (`bank: -1/+1`). No legacy split turret. |

## Part 2 — Classic Stage 2 Boss (`boss_c2_gantry`)

All 19 legacy `CLASSIC_C2_BOSS_SPRITE_IDS` map 1:1 via `replaces`, preserving exact sim part offsets from `src/content/classic/bosses/c2Gantry.ts` (`hull 160×144`, `core (0,-16)`, `turret_l/r (±52,-30)`, `tread_l/r (±52,+42)`, `treads (±70,+34)`, `scars (±40,-16)`, `crawler (0,+72)`).

| Legacy Sprite ID | Pack Sprite ID(s) | Size (w×h) | Anchor (x,y) | Layer | `replaces` / `wreckOf` / `dirSets` |
|---|---|---|---|---|---|
| `boss_c2_hull` | `v8l_boss_c2_hull` | 160×144 | 80, 72 | `L2_GroundUnits` | `replaces: "boss_c2_hull"`. True hollow arch + open outer tread slots. ≤ 24 colours (23). |
| `boss_c2_hulk_split` | `v8l_boss_c2_hulk_split` | 92×86 | 46, 43 | `L2_GroundUnits` | `replaces: "boss_c2_hulk_split"`, `wreckOf: "boss_c2_hull"`. Split vertically down `x=46`. |
| `boss_c2_treads_0`, `_1` | `v8l_boss_c2_treads_0`, `_1` | 14×66 | 7, 33 | `L2_GroundUnits` | `replaces` 1:1. Drawn `under_hull` at `(±70, +34)`, right mirrored. |
| `boss_c2_hull_scar_1`…`3` | `v8l_boss_c2_hull_scar_1`…`3` | 46×82 | 23, 41 | `L2_GroundUnits` | `replaces` 1:1. Drawn at `(±40, -16)`, right mirrored; bounded off the hollow arch. |
| `boss_c2_turret_l` | `v8l_boss_c2_turret_l_d00`…`d08` | 24×24 | 12, 12 | `L2_GroundUnits` | `dirSets`: `{ base: "v8l_boss_c2_turret_l", count: 9, replaces: "boss_c2_turret_l" }`; `d04` also has `replaces: "boss_c2_turret_l"`. Convention: `d00` = west, `d04` = south (down toward player), `d08` = east. |
| `boss_c2_turret_r` | `v8l_boss_c2_turret_r_d00`…`d08` | 24×24 | 12, 12 | `L2_GroundUnits` | `dirSets`: `{ base: "v8l_boss_c2_turret_r", count: 9, replaces: "boss_c2_turret_r" }`; `d04` also has `replaces: "boss_c2_turret_r"`. |
| `boss_c2_tread_armor_l`, `_r` | `v8l_boss_c2_tread_armor_l`, `_r` | 24×28 | 12, 14 | `L2_GroundUnits` | `replaces` 1:1. Fixed downward-facing lower-leg rail-bunker pods. |
| `boss_c2_crawler` | `v8l_boss_c2_crawler` | 38×36 | 19, 18 | `L2_GroundUnits` | `replaces: "boss_c2_crawler"`. Independent patrolling arch-mouth escort. |
| `boss_c2_turret_wreck`, `_1` | `v8l_boss_c2_turret_wreck`, `_1` | 20×20 | 10, 10 | `L2_GroundUnits` | `replaces` 1:1 (`wreckOf: "boss_c2_turret_l"` / `"boss_c2_turret_r"`). |
| `boss_c2_core_bay` | `v8l_boss_c2_core_bay` | 30×28 | 15, 14 | `L2_GroundUnits` | `replaces: "boss_c2_core_bay"`. |
| `boss_c2_core_locked` | `v8l_boss_c2_core_locked` | 30×28 | 15, 14 | `L2_GroundUnits` | `replaces: "boss_c2_core_locked"`. |
| `boss_c2_core_exposed` | `v8l_boss_c2_core_exposed` | 30×28 | 15, 14 | `L2_GroundUnits` | `replaces: "boss_c2_core_exposed"`. |
| `boss_c2_shutter_left`, `_right` | `v8l_boss_c2_shutter_left`, `_right` | 13×24 | 6, 12 | `L2_GroundUnits` | `replaces` 1:1. Sliding blast-door leaves (`drawBoss` shutter crop path updated to scale by `RENDER_SCALE / spritePixelScale(id)`). |

## Renderer Special-Case Notes

1. **Boss sector-pack precedence:** `boss_c2_*` sprites live in the `classic_s2` sector pack (`mountSectorPack`), so the pack loader (task S2-B) must apply `replaces` overrides to sector sprites as well as core sprites (or check v8 overrides before sector atlas lookup).
2. **Boss 1× shutters:** `src/render/renderer.ts` `drawBoss()` now scales retracting core shutters by `RENDER_SCALE / spritePixelScale(id)` (byte-identical for legacy `pixelScale: 2`, exact logical size for `pixelScale: 1`).
3. **Boss ground shadow:** `src/render/bossVisualsClassic/c2Gantry.ts` applies `shadowDx: 6, shadowDy: 7` to `boss_c2_hull` behind `isV8ArtEnabled()` (flag off returns `undefined`, keeping legacy contact shadow byte-identical).
4. **Optional air banking & bomber prop overlay:** S2-B's renderer integration can pick `*_bm1`/`*_bp1` from horizontal velocity on `enemy_super_bomber` and `enemy_heavy_gunship`, overlay `v8l_super_bomber_prop_0..3` on `b0`, and index `boss_c2_turret_{l,r}_d00..d08` via `dirSets` instead of runtime rotation.
