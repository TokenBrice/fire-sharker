# `core-b`: Core sectors 4-6 roster (wave 4, task r2)

**Result of the audit: every enemy whose first Core appearance is in sector 4, 5 or 6 is already fully covered by the
Classic roll-out packs, so `core-b` ships no sprites.** The directory holds only this file. With no manifest the loader
(`src/render/sprites/v8Packs.ts`, `manifestKey`) skips the pack, so the `core-b` entry in `assets/sprites/packs.json` is
harmless. `tests/render/coreBPack.test.ts` keeps the coverage true: it fails if Core content gains an S4-S6 enemy, if a
legacy id stops resolving, or if a pack loses a direction set, wreck or rig part. If `core-b` ever gains a manifest, the
same test checks its schema.

## Scope rule

An enemy belongs to the lowest-numbered Core sector that spawns it. Sector event lists (including linked turrets) and
the sector boss's summons all count. Enemies in S4-S6 that first appear in S1-S3 belong to the other agent (`core-a`):
`enemy_red_blimp`, `enemy_heavy_gunship` (the S4 "Dune Fortress Gunship" mini-boss), `enemy_fuel_depot`,
`enemy_bomb_depot`, `enemy_missile_corvette`, `enemy_heavy_landship` with its `enemy_heavy_turret` pods,
`enemy_destructible_hangar`, `enemy_super_bomber` and `enemy_retrofit_zeppelin`.

## Coverage table: enemy id -> legacy ids -> v0.8 ids

The legacy ids come from `renderer.ts`: `ENEMY_SPRITES`, the shutter poses in `drawEnemy`, `ENEMY_SPLIT_TURRETS`,
`ROTATING_ENEMIES` and the `V8_UNIT_RIGS` turret. Husk kinds come from `huskKindForEnemyId` in `livingWorld.ts`.
Under the flag, ground kills pass the enemy id, so the renderer draws the per-enemy wreck (`wrecks`) ahead of the
legacy husk.

| Core S | Enemy id | Legacy ids | v0.8 ids (pack) |
|---|---|---|---|
| 4 | `enemy_dune_skimmer` (air, rotating) | `enemy_dune_skimmer` | dirSet `v8s_dune_skimmer_d00..d15` (s2-small) |
| 4 | `enemy_mirage_ace` (air, rotating) | `enemy_mirage_ace` | dirSet `v8s_mirage_ace_d00..d15` (s2-small) |
| 4 | `enemy_rocket_battery` | `enemy_rocket_battery`, `enemy_rocket_battery_pod`, husk `husk_desert_bunker` | `v8l_rocket_battery_base`, dirSet `v8l_rocket_battery_launcher_d00..d15`, wreck `v8l_rocket_battery_wreck` (s2-ground) |
| 4 | `enemy_desert_shutter_bunker` | `enemy_desert_bunker_closed` / `_half` / `_open`, husk `husk_desert_bunker` | `v8l_shutter_bunker_closed` / `_half` / `_open`, wreck `v8l_shutter_bunker_wreck` (s2-ground) |
| 4 | `enemy_desert_convoy` (rotating) | `enemy_desert_convoy`, husk `husk_desert_convoy` | dirSet `v8l_convoy_truck_d00..d15`, wreck `v8l_convoy_truck_wreck` (s2-ground) |
| 5 | `enemy_cryo_interceptor` (air, rotating) | `enemy_cryo_interceptor` | dirSet `v8s_cryo_interceptor_d00..d15` (c-small) |
| 5 | `enemy_cryo_mine_drone` (air) | `enemy_cryo_mine_drone` | `v8s_cryo_mine_drone_0..3`, rig `pulse` (c-small) |
| 5 | `enemy_glacier_gunship` (air) | `enemy_glacier_gunship` | `v8l_glacier_gunship_b0` plus `_bm1` / `_bp1`, rig `bank` (c-seaair) |
| 5 | `enemy_turret_grid_node` | `enemy_turret_grid_node`, `enemy_turret_grid_node_gun`, husk `husk_turret_grid` | `v8l_grid_node_base`, dirSet `v8l_grid_node_gun_d00..d15`, `v8l_grid_node_wreck` (c-fort) |
| 5 | `enemy_radar_spire` | `enemy_radar_spire`, husk `husk_radar_spire` | `v8l_radar_spire` plus antenna loop `_a0..a7` (rig `pulse`), `v8l_radar_spire_wreck` (c-fort) |
| 6 | `enemy_aegis_ace` (air, rotating) | `enemy_aegis_ace` | dirSet `v8s_aegis_ace_d00..d15` (c-small) |
| 6 | `enemy_citadel_rail_drone` (air) | `enemy_citadel_rail_drone` | `v8l_citadel_rail_drone` plus rotor loop `_r0..r2` (rig `pulse`) (c-rail) |
| 6 | `enemy_sky_frigate` (air) | `enemy_sky_frigate`, rig turret `v8_sky_frigate_turret` | `v8l_sky_frigate_hull`, dirSet `v8l_sky_frigate_turret_d00..d15` on 3 rings (c-seaair) |
| 6 | `enemy_citadel_flak_turret` | `enemy_citadel_flak_turret`, `enemy_citadel_flak_turret_gun`, husk `husk_citadel_flak` | `v8l_citadel_flak_base`, dirSet `v8l_citadel_flak_gun_d00..d15`, `v8l_citadel_flak_wreck` (c-fort) |

All 14 are covered by other packs: s2-small (2), s2-ground (3), c-small (3), c-seaair (2), c-fort (3), c-rail (1). They
are all Classic Stage 6-10 enemies too, so the Classic roll-out (waves 2-3: u1-u4, q1, q2) already drew them, with
`V8_UNIT_RIGS` entries for every unit that needs one. `core-b` adds no rig.

Legacy ids that stay unmapped on purpose:
- `husk_desert_bunker` and `husk_desert_convoy` are legacy husk ids with no alias. Every ground enemy that uses them
  has its own wreck. `enemy_dune_skimmer` also maps to `husk_desert_convoy`, but it flies (`layer: 'air'`), and air
  kills never leave a husk. Under the flag, husks are spawned with the enemy id, and the fallback-by-size husks are
  `husk_tank_light/heavy`. Neither id can be drawn with `?v8art=1`.
- Ordnance is not an enemy, but the rocket battery, sky frigate and mine drone fire it: `ordnance_heavy_rocket` and
  `ordnance_mine`. These ordnance kinds first appear in S1 (heavy gunship) and S3 (slag minelayer), so they belong to
  the S1-S3 owner or to FX. They are still legacy art: no pack replaces `ordnance_*`. The grey spiked mines in Core S5
  are `ordnance_mine`, not the mine drone.

## In-game verification (`?v8art=1`, port 4362, seed 7, MK-I Fire Shark)

`agents/graphics-review/wave4/r2/census.mjs` launches every Core S4-S6 segment (0-6) on the debug bridge and captures
the playfield at +200, +500 and +800 ticks (63 frames, `--hold-fire`). It also records the enemies on screen.
`coverage.mjs` then resolves every legacy id of every enemy seen. Results (`wave4/r2/coverage.md`):
- All 14 enemies were seen in game. **Missing legacy ids: 0.** No legacy enemy sprite of the S4-S6 roster remains on
  screen. The S4-S6 frames do still show legacy ordnance (`ordnance_*`), the legacy terrain (by design for now) and
  the S1-S3-owned units, which are not this task's.
- Not reached: the boss segments' summoned escorts. With `--hold-fire` the bosses stay in phase 1. With fire on, the
  only S4-S6 summon seen in 3,600 ticks was `enemy_cryo_mine_drone` (S5). The summons are the same ids as above
  (`enemy_dune_skimmer`, `enemy_mirage_ace`, `enemy_aegis_ace`, `enemy_cryo_mine_drone`), so the same mapping applies.

## Contrast on the Core terrain (legacy terrain, still in use)

Median CIE L* of each unit's body against the ground ring around it, over every on-screen sample in the census. Blend is
the share of body pixels within 12 L* of the local ground.

| Enemy | Ground it sits on | Samples | Body / ground L* | Blend | Read by eye at 1x and 3x |
|---|---|---|---|---|---|
| `enemy_turret_grid_node` | S5 snow / dark deck | 8 | 41 / 81 | 47% | Pale concrete pad on snow is the weakest bit. The dark outline, cast shadow and orange dome carry it. Reads. |
| `enemy_citadel_flak_turret` | S6 grey deck | 7 | 31 / 35 | 38% | Grey gun on grey deck, but the orange armour ring frames it. Reads. |
| `enemy_sky_frigate` | S6 cloud | 16 | 40 / 27 | 33% | Warm deck, red pods, long shadow. Strong. |
| `enemy_cryo_interceptor` | S5 snow and dark river | 63 | 38 / 38 | 26% | Steel-blue body is the compromise between snow (L* ~80) and the dark river (~25). Dark outline and long shadow read on both. |
| `enemy_dune_skimmer` | S4 brown sand | 48 | 48 / 33 | 26% | Orange with dark outline. Reads. Warm on warm, but a full value step above the ground. |
| `enemy_cryo_mine_drone` | S5 snow | 8 | 31 / 75 | 25% | Dark spikes plus amber lamp. Reads. |
| `enemy_glacier_gunship` | S5 snow / river | 8 | 34 / 69 | 24% | Strong. |
| `enemy_aegis_ace` | S6 dark cloud | 55 | 50 / 25 | 21% | Slate shield with brass rim. Reads on dark cloud. Cream cloud patches are smaller than the sprite. |
| `enemy_desert_convoy` | S4 sand road | 4 | 54 / 35 | 20% | Tan bed with lime cab, outlined. Reads on the darker Core sand. |
| `enemy_mirage_ace` | S4 sand | 24 | 67 / 28 | 17% | Strong. |
| `enemy_radar_spire` | S5 snow | 8 | 31 / 84 | 17% | Strong. |
| `enemy_citadel_rail_drone` | S6 cloud | 14 | 67 / 27 | 11% | Strong. |
| `enemy_rocket_battery`, `enemy_desert_shutter_bunker` | S4 sand | 9 each | 66 / 33 | 9-11% | Strong. |

Look rounds (crops in `wave4/r2/weakest-crops-3x.png` and the census sheets):
1. Full census sheets at 1x: nothing vanishes. The candidates were the grid node, flak turret and cryo interceptor
   (highest blend).
2. 3x crops of those three plus the sky frigate: all read. The orange ring, dome and outline carry the two
   emplacements. No fix was justified.
3. 1x and 3x of the dune skimmer, cryo interceptor and aegis ace on their own terrain (warm on sand, pale on snow,
   light on cloud): all read. No fix was justified.

No fixes were made. These sprites belong to other packs and were tuned in game on Classic terrain (q2). Any override
from `core-b` would also change Classic Stages 6-10, because aliases are global. Two observations for the Core terrain
pass: the S5 grid-node pad and the S6 flak-turret gun are the closest to their ground. Re-check them when Core S5 and
S6 get new-style terrain, especially if the snow or deck values move.

## Re-run

```sh
pnpm build
node agents/graphics-review/wave4/r2/census.mjs --out <dir> --port 4362 --hold-fire --waits 200,500,800
node agents/graphics-review/wave4/r2/coverage.mjs <dir> --md <dir>/coverage.md   # exit 1 if any legacy id is unmapped
pnpm exec vitest run tests/render/coreBPack.test.ts
```
