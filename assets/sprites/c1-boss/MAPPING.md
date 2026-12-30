# `assets/sprites/c1-boss/` — Classic Stage 1 mini-boss `enemy_classic_heavy_tank` (v0.8 roll-out b1, Track L)

Heavy desert siege tank: wide twin tracks, a dark gunmetal hull, one big red-oxide turret carrying a single long main
gun, hazard chevrons on the glacis, an amber reactor vent on the turret roof (the weak point).
Built by `node tools/spritegen/buildC1Boss.ts`, then `node tools/artgen/bosses/apply_nb3_boss.mjs c1-boss` (mandatory: a
plain build drops the `nb3_sources/` art), from `tools/spritegen/units/bossC1/tank.ts` (geometry), `fx.ts` (damage
overlays, wreck breach, muzzle flashes; smoke/fire/dust/spark/lamp/glow painters shared with the Stage 2 boss) and
`parts.ts`. Design studies: `tools/spritegen/units/bossC1/studies.ts`. All sprites have `pixelScale: 1`, key light
top-left, selective `#0b0d1a` outline, and ramps from `assets/palettes/units.json` (`crane_gunmetal`, `crane_oxide`,
`dark_metal`, `marking_yellow`, `core_amber`, plus `livery_red` / `livery_ivory` / `desert_tan` in the FX). No new
ramps. Oblique lift is 0.4 screen px per model px of height, so the south walls show.

Sim truth (read-only, `src/content/enemies.ts`): one hitbox of radius 18 px around the unit centre, and every bullet
spawns at the unit centre. So the **turret pivot is the unit centre** and every direction frame is anchored on it.

## Legacy mapping (both `CLASSIC_S1_MINIBOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `enemy_classic_heavy_tank` | `v8b_c1_hull` | 82×104, anchor (41,56) = unit centre. Tracks (tread phase 0), deck, engine deck, bins, mudguards, empty turret ring. |
| `enemy_classic_heavy_tank_husk` | `v8b_c1_wreck` | Broken machine: turret blown off and flipped, gun snapped, track thrown, glowing breach. Layer `L1_GroundFX`, no silhouette. |

## Direction sets (`dirSets`, 16 frames: d00 up, clockwise, d08 south)

The legacy tank has no separate turret id, so each set "replaces" its own base id. The overlay picks frames directly.

| Set | Use |
|---|---|
| `v8b_c1_turret_d00..d15` | Turret housing (HP above 40 %). |
| `v8b_c1_turretx_d00..d15` | Battle-damaged turret (HP below 40 %): holes and scorch turned with the frame. |
| `v8b_c1_gun_d00..d15` | Main gun only. It is drawn under the turret, so recoil slides it into the mantlet. |

## Overlay-only sprites (drawn by `v8C1Overlay`, `src/render/bossVisualsClassic/c1MiniBoss.ts`)

- `v8b_c1_tread_1..3`: rolling tread phases. Changed pixels only, drawn over the hull. Phase = ground-space y mod 4.
- `v8b_c1_dmg_1..3`: cumulative hull damage at HP below 70 / 40 / 15 %. Changed pixels only.
- `v8b_c1_muzzle_0..2`: main-gun blast at the barrel tip.
- `v8b_c1_coax_0..2`: coaxial flash beside the mantlet.
- Shared FX: `v8b_c1_smoke_0..5`, `v8b_c1_soot_0..5`, `v8b_c1_steam_0..3`, `v8b_c1_fire_0..3`, `v8b_c1_dust_0..4`, `v8b_c1_spark_0..2`.
- Lamps and glows: `v8b_c1_lamp_red_on|off`, `v8b_c1_lamp_amber_on`, `v8b_c1_glow_red|amber|lamp` (the glows are additive).

The enemy path in `src/render/renderer.ts` (edits marked `b1`) asks for this overlay only when a v8 pack is loaded
and the pack has the turret frames. The overlay draws in three layers:

- `under`, before the hull: track dust.
- `over`, after the hull: treads, damage, and the turret and gun shadow cast onto the deck and the ground.
- `top`: gun, turret, the pulsing vent glow, muzzle flashes, exhaust, fires, smoke, sparks and lamps.

Fire events come from jumps in the sim attack timers (curtain = main gun, aimed = coaxial pair). The turret slews toward
the pilot at 0.07 rad/tick. Both values live in render-side memory only. The hull ground shadow comes from
`V8_UNIT_RIGS.enemy_classic_heavy_tank` (`shadow: [7, 9]`).
