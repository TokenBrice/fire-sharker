# `assets/sprites/core-s8-boss/`: Core Sector 8 boss `boss_s8_storm_kraken` (Track L)

**S-8 TEMPEST SUPERCARRIER** (Tempest Trench): a twin-hull storm-navy armored catamaran carrier cutting through heavy
seas, with dual flight decks, twin forward triple-barrel broadside batteries, twin fixed south-facing rear rail lances,
dual aircraft launch catapults, a 16-frame rotating radar mast, and twin stern storm-conductor masts. Built by
`node tools/spritegen/buildCoreS8Boss.ts` from `tools/spritegen/units/bossS8/kraken.ts` + `bossS7/{metalwork,damage,pack}.ts`.

| Source | Contents |
|---|---|
| `kraken.ts` | Twin-hull catamaran deck (`210×156`), bow wakes, 4-frame bow spray, 6-frame catapult launch steam, 4-frame stern mast storm arcs, 16-frame radar dish, and 3 detached wreck chunks |
| `../bossS7/metalwork.ts` | `navy_hull` + weathered `navy_grey` triple broadside & fixed south lance turrets, brass muzzle rings, shutters, and cyan reactor core |
| `../bossS7/damage.ts` | Multi-shape structural scars + contour fissures, livery-preserving split wreck (`slope = +0.44`), 6-frame smoke/soot/bigsoot, scorch, debris, sparks, lamps |

Pack-wide properties:
- `pixelScale: 1`, layer `L2_GroundUnits`, key light top-left, hard cast shadows lower-right, selective `#0b0d1a` outline.
- Ramps (`assets/palettes/units.json`): `navy_hull` (catamaran hull & turret armor), `gunship_slate` (superstructure &
  flight deck), `navy_grey` (weathered steel gun barrels), `brass_bronze` (cutwaters, trims, muzzle rings), `jets_cyan`
  & `ship_foam` (wakes, bow spray, storm arcs, core). Machine palette `31` colors (cap `32`).
- Turret-to-hull mean luminance ratio `1.44` (gate `[1.25, 1.60]`), brightest-10% turret luminance `211.6` (gate `≤ 215`).

Sim sockets (`src/content/bosses.ts`): core `(0, +4)`; front broadsides `(±44, +24)` (`aimsAtPlayer: true`); rear lances
`(±48, -18)` (`aimsAtPlayer: false`, fixed south); catapults `(±22, -24)` (`aimsAtPlayer: false`).

## Pack Sprites

| Sprite(s) | Role | Notes |
|---|---|---|
| `v8b_s8_hull`, `v8b_s8_shadow` | Hull & sea shadow | `210×156` twin-hull catamaran carrier with flight strips `08` and twin stern storm masts. |
| `v8b_s8_dmg_1..3` | Cumulative damage scars | Craters, ribbed cyan-lit shell breaches, kinetic scorch streaks, and tier-3 flight-deck fissures. |
| `v8b_s8_tfl_d00..d15`, `v8b_s8_tfr_d00..d15` | Front broadside turrets | 16-direction `dirSets` replacing `v8b_s8_turret_fl` / `v8b_s8_turret_fr` (`d08` south). |
| `v8b_s8_turret_rl`, `v8b_s8_turret_rr` | Fixed south rear lances | Direct south-facing (`d08`) heavy weathered-steel rail lances (`aimsAtPlayer: false`). |
| `v8b_s8_cat_l`, `v8b_s8_cat_r` | Deck catapults | Twin midship fighter launch rails. |
| `v8b_s8_turret_wreck_0..1`, `v8b_s8_cat_wreck_0..1` | Destroyed hardpoints | Torn barbettes & wrecked catapult trenches. |
| `v8b_s8_core_locked` / `_bay` / `_exposed`, `v8b_s8_shutter_l` / `_r` | Central storm core | Armored sliding shutters + cyan reactor states. |
| `v8b_s8_wreck`, `v8b_s8_piece_prow_l`, `_prow_r`, `_island` | Breakup hulk & chunks | Livery-preserving `+0.44` diagonal split (`68.5%` livery retained) + sheared prows & toppled island. |
| `v8b_s8_wake_0..3`, `_spray_0..3`, `_steam_0..5`, `_storm_arc_0..3`, `_radar_0..15`, `_beacon` | Bespoke carrier FX | Bow spray at `(±53, 67)`, catapult launch steam along `y=-24..+20`, Phase 2+ storm arcs between `(±79, -66)`, rotating radar. |
| `v8b_s8_smoke_0..5`, `_soot_0..5`, `_bigsoot_0..5`, `_fire_0..3`, `_blaze_0..3`, `_scorch_0..1`, `_debris_0..3`, `_spark_0..2`, `_lamp_*`, `_glow_*`, `_heat`, `_corona` | Overlay FX (`v8S8Overlay`) | Deck warning beacons, progressive battle soot, scorch, debris & sparks. |
