# `assets/sprites/s2-boss/` — Classic Stage 2 boss `boss_c2_gantry` (v0.8 r1b, Track L)

Harbour crane-fortress on twin crawler bogies. Built by `node tools/spritegen/buildS2Boss.ts`, then
`node tools/artgen/bosses/apply_nb3_boss.mjs s2-boss` (mandatory: a plain build drops the `nb3_sources/` art), from
`tools/spritegen/units/bossC2Crane.ts` (geometry) and `bossC2CraneFx.ts` (damage overlays and code-painted FX). All
sprites `pixelScale: 1`, key light top-left, selective `#0b0d1a` outline, ramps from `assets/palettes/units.json`
(`crane_gunmetal`, `crane_oxide`, `dark_metal`, `marking_yellow`, `core_amber`, `glass`, `livery_red`, `livery_ivory`,
`desert_tan`). Rendered with an oblique lift (0.4 screen px per model px of height), so roofs sit on their sim sockets
and the south walls show.

Sim sockets (read-only, `src/content/classic/bosses/c2Gantry.ts`): core (0,-16), turrets (±52,-30), lower casemates (±52,42), crawler (0,72).

## Legacy mapping (all 19 `CLASSIC_C2_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c2_hull` | `v8b_c2_hull` | 222×178, anchor (111,98). Deck, machinery house, core housing, A-frame pivot, counterweight. |
| `boss_c2_hull_scar_1..3` | `v8b_c2_dmg_1..3` | Full-size overlays (only the changed pixels), cumulative tiers. Drawn once at (0,0). |
| `boss_c2_treads_0`, `_1` | `v8b_c2_track_l_0`, `_1` | Bogie frames; the rig animates `track_l_0..3` at x=-98 and `track_r_0..3` at x=+98. |
| `boss_c2_turret_l`, `_r` | `v8b_c2_turret_d00..d08` | One 9-direction set for both sockets (`dirSets`; d00 west, d04 south, d08 east). |
| `boss_c2_tread_armor_l`, `_r` | `v8b_c2_casemate_l`, `_r` | Lower casemates (fixed, firing down). |
| `boss_c2_crawler` | `v8b_c2_crawler` | Forward missile crawler. |
| `boss_c2_turret_wreck`, `_1` | `v8b_c2_turret_wreck_0`, `_1` | No `wreckOf` (a `wreckOf` on a boss id re-points that legacy id). |
| `boss_c2_core_locked` / `_bay` / `_exposed` | `v8b_c2_core_locked` / `_bay` / `_exposed` | Locked core glows through four armoured slits. |
| `boss_c2_shutter_left`, `_right` | `v8b_c2_shutter_l`, `_r` | Sliding blast-door leaves. |
| `boss_c2_hulk_split` | `v8b_c2_wreck` | The real hull crushed and scorched, boom fallen across; 222×196 centred (split-hulk pass). |

## Overlay-only sprites (drawn by `v8C2Overlay` in `src/render/bossVisualsClassic/c2Gantry.ts`)

`v8b_c2_boom_intact|damaged|buckled` (lattice boom, own layer with a long detached ground shadow), `v8b_c2_trolley`,
`v8b_c2_hook`, `v8b_c2_cable`, `v8b_c2_radar_0..7`, `v8b_c2_smoke_0..5`, `v8b_c2_soot_0..5`, `v8b_c2_steam_0..3`,
`v8b_c2_fire_0..3`, `v8b_c2_dust_0..4`, `v8b_c2_spark_0..2`, `v8b_c2_lamp_red_on|off`, `v8b_c2_lamp_amber_on`,
`v8b_c2_glow_red|amber|lamp` (additive).

The overlay hook (`BossVisualSpec.overlay`, layers `shadow | under | over | top`) is called by `drawBoss` in
`src/render/renderer.ts` only when the spec provides it, as this one does.

## f5 (wave 4) fixes

- `v8b_c2_hull`: the core housing roof is a recessed well again: pale `crane_plate` rim with its near-white north/west
  bevel, one step down in `#677284`, a `#414a5a` floor, then the iris collar. The rim casts a hard shadow into the well.
- `v8b_c2_wreck`: `charWreckCentre` (bossC2CraneFx.ts) burns out the centre slab: a soot field charred to near-black
  with rust blotches, and a blown crater clear of the fallen boom, with peeled lit lips and embers.
- Rig: the exposed-core light is 64 / 0.32 (was 150 / 0.6), so it no longer floods the well a flat warm grey.
