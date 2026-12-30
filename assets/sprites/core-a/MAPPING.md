# core-a: Core campaign sectors 1-3 roster gaps (v0.8 wave 4, task r1)

One sheet, two tracks, built by `node tools/spritegen/buildCoreA.ts`, then
`node tools/artgen/apply_nb3_pack.mjs --pack core-a` (mandatory: a plain build drops the `nb3_sources/` art; Track L
models in `tools/spritegen/units/core/`, Track S grids in `tools/pixelmask/core-a/*.pm`, compiled through
`tools/pixelmask/lib.mjs` inside the same build). All sprites `pixelScale` 1, `silhouette: true`. Tests:
`tests/render/artBibleUnitPacks.test.ts` (rules, hash pins, and a coverage audit of every legacy sprite Core S1-3 enemies draw
across all listed packs). Evidence: `agents/graphics-review/wave4/r1/`.

## Ownership rule

An enemy belongs to the lowest-numbered Core sector that spawns it (sector scripts plus that sector's boss summons).
Ids were collected from `src/content/sectors/sector1..3.ts` and `src/content/bosses.ts`, then confirmed in game
(`agents/graphics-review/wave4/r1/audit.mjs`: every segment 0-7 of each sector played with an invulnerable pilot,
active enemy ids logged).

## What this pack adds

| Enemy / prop | Legacy id(s) | core-a id(s) | Track | Opaque size | Frame @ anchor | Notes |
|---|---|---|---|---|---|---|
| `enemy_boss_drone` (S-1 Colossus summon, phase 2-3; first appears Core S1) | `enemy_boss_drone` (12 px) | `v8s_boss_drone_0` (`replaces`), `_1.._3` | S | ~22x22 | 24x24 @12,12 | Quad drone: pale light-steel dome with a red armour collar, amber sensor eye facing the player, four red ducted rotors with pale blur discs and dark blades. 4-frame rotor loop (blades +45 deg per frame, diagonal pairs counter-rotate) via `V8_UNIT_RIGS.enemy_boss_drone.pulse` (2 ticks per frame, staggered per uid). Air kill: no wreck. Non-rotating (not in `ROTATING_ENEMIES`), so no direction set. |
| S1 decorative freight train, locomotive (Seg 5-6 rail corridor; not an enemy) | `train_loco` | `v8l_freight_loco` | L | 21x32 | 26x38 @13,19 | Red-oxide rounded long hood (lit left, shaded right), gunmetal cab with oxide roof and dark visor, grille + stack, hazard nose band and chevrons, amber headlamp. Nose = +y (the train runs south, locomotive first). |
| S1 freight train, car 0 | `train_flatcar_0` | `v8l_freight_tarp_car` | L | 21x28 | 26x34 @13,17 | Teak flatcar, pale canvas tarp lashed with dark straps. |
| S1 freight train, car 1 | `train_flatcar_1` | `v8l_freight_tank_car` | L | 21x28 | 26x34 @13,17 | Pale steel tank wagon, yellow hazard band, red-oxide filler dome. |

The train lengths are fixed by the renderer (`FREIGHT_LOCO_HALF_H` 16, `FREIGHT_CAR_HALF_H` 14, 3 px coupler gap), so
the models keep 32 / 28 px along y; the width grew from 15-16 px to 21 px (fits the 25 px ballast bed). Only the
locomotive nose carries hazard chevrons; car ends are plain dark beams so the coupled train reads as one line.
Contrast: drone light-on-dark with saturated red (reads on the S1 valley green and the grey boss apron); train
light/warm masses on the dark ballast. No pixel in the enemy-bullet band. No new ramps in `units.json`.

## Core S1-3 enemies already covered by other packs (verified, nothing added here)

| Enemy id | First Core sector | Legacy ids drawn | Covered by |
|---|---|---|---|
| enemy_infantry_squad | 1 | enemy_infantry, enemy_infantry_1 | s2-small |
| enemy_light_tank | 1 | enemy_tank_light (+dirs), enemy_tank_light_turret (+dirs), husk_tank_light | s2-ground |
| enemy_heavy_tank | 1 | enemy_tank_heavy (+dirs), enemy_tank_heavy_turret (+dirs), husk_tank_heavy | s2-ground |
| enemy_aa_turret | 1 | enemy_aa_turret, enemy_aa_turret_gun (+dirs), wreck (enemy) | s2-ground |
| enemy_fuel_depot | 1 | enemy_fuel_depot, wreck (enemy) | s2-ground |
| enemy_destructible_hangar | 1 | enemy_destructible_hangar, husk_destructible_hangar | s2-ground |
| enemy_heavy_landship (+ linked enemy_heavy_turret) | 1 | enemy_heavy_landship, enemy_heavy_turret (+dirs), husk_heavy_landship | s2-ground |
| enemy_shutter_bunker | 1 | enemy_bunker_closed/_half/_open, wreck (enemy) | c-fort |
| enemy_supply_convoy_truck | 1 | enemy_supply_convoy (+dirs), husk_convoy | c-rail |
| enemy_scout_fighter | 1 | enemy_fighter_scout (+dirs) | s2-small |
| enemy_flank_interceptor | 1 | enemy_flank_interceptor (+dirs) | s2-small |
| enemy_missile_corvette | 1 | enemy_missile_corvette, v8 turret set | c-seaair |
| enemy_heavy_gunship | 1 | enemy_heavy_gunship (+bank) | s2-air |
| enemy_red_blimp | 1 | blimp_red_carrier | s2-air |
| enemy_retrofit_zeppelin | 1 | zeppelin_retrofit | s2-air |
| enemy_super_bomber | 1 | enemy_super_bomber (+bank, props) | s2-air |
| enemy_gunboat | 2 | enemy_gunboat, v8 turret set, wreck (enemy) | s2-ground (Core `sea_drift` moves straight down, so the single hull frame never rotates) |
| enemy_destroyer | 2 | enemy_destroyer, enemy_destroyer_turret (+dirs), wreck (enemy) | s2-ground |
| enemy_heavy_cruiser | 2 | enemy_heavy_cruiser, v8 linked turret set, wreck (enemy) | s2-ground |
| enemy_sea_convoy | 2 | enemy_sea_convoy, wreck (enemy) | c-seaair |
| enemy_torpedo_bomber | 2 | enemy_torpedo_bomber (+dirs, bank, props) | c-seaair |
| enemy_carrier_ace | 2 | enemy_carrier_ace (+dirs) | c-small |
| enemy_coastal_battery | 2 | enemy_coastal_battery, _gun (+dirs), husk_coastal_battery | c-fort |
| enemy_bomb_depot | 2 | enemy_bomb_depot, wreck (enemy) | c-fort |
| enemy_rail_locomotive / _flak_car / _cannon_car | 3 | hulls, turret mounts (+dirs), wrecks (enemy), husk_rail_car | c-rail |
| enemy_heavy_crawler | 3 | enemy_heavy_crawler (+dirs), turret (+dirs), husk_heavy_crawler | c-rail |
| enemy_slag_minelayer | 3 | enemy_slag_minelayer (air, no husk) | c-seaair |
| enemy_foundry_interceptor | 3 | enemy_foundry_interceptor (+dirs) | c-small |

Not covered, out of scope: enemy ordnance (`ordnance_missile`, `ordnance_mine`, `ordnance_heavy_rocket`) stays in
the code-painted bullet family (plan §5.2); terrain props (`prop_rock_*`, `prop_s3_gantry_*`, `prop_s3_vat_*`) stay
with the legacy Core terrain; the Core bosses belong to the core-sN-boss packs.

## Renderer special cases (`V8_UNIT_RIGS`, block marked `r1`)

`enemy_boss_drone: { pulse: { base: 'v8s_boss_drone_', count: 4, shift: 1 } }`. The freight train needs no rig: the
renderer places `train_*` by id, so the `replaces` aliases are enough (contact shadow from the silhouette).

## Rebuild

```sh
node tools/pixelmask/core-a/drafts/boss_drone.mjs   # redraft the drone grids (overrides: blocks survive)
node tools/spritegen/buildCoreA.ts                  # sheet.png + manifest.json (both tracks)
node tools/artgen/apply_nb3_pack.mjs --pack core-a  # mandatory: re-apply the nb3_sources/ overlays
```
Then update the hash pins in `tests/render/artBibleUnitPacks.test.ts`.
