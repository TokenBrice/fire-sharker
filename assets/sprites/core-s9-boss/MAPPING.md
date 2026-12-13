# `assets/sprites/core-s9-boss/`: Core Sector 9 boss `boss_s9_aegis_monolith` (Track L)

**S-9 AEGIS MONOLITH** (Iron Bastion): a twin-keep gunmetal-and-ochre armored bastion fortress linked across a central
transformer trench by an animated dual-polarity plasma tether, with rail-mounted outward-sliding forward shield pods
and fixed south-facing rear bastion batteries. Built by `node tools/spritegen/buildCoreS9Boss.ts` from
`tools/spritegen/units/bossS9/monolith.ts` + `bossS7/{metalwork,damage,pack}.ts`.

| Source | Contents |
|---|---|
| `monolith.ts` | Twin-keep hull (`202×154`) synced to locked S9 sockets, horizontal armored slide rails under pods, `54×14` 6-frame plasma tether arc, 4-frame broken tether stubs, rail sparks, and 3 detached chunks (leaning `±6°` bastion halves + bridge) |
| `../bossS7/metalwork.ts` | `crane_gunmetal` + `livery_ochre`-capped sliding shield pods (`aimsAtPlayer: true`) & fixed south twin batteries (`aimsAtPlayer: false`), shutters, dual cores |
| `../bossS7/damage.ts` | Multi-shape structural scars + contour fissures, livery-preserving split wreck (`slope = -0.38`), 6-frame smoke/soot/bigsoot, scorch, debris, sparks, lamps |

Pack-wide properties:
- `pixelScale: 1`, layer `L2_GroundUnits`, key light top-left, hard cast shadows lower-right, selective `#0b0d1a` outline.
- Ramps (`assets/palettes/units.json`): `crane_gunmetal` (bastion steel & gun housings), `citadel_iron` (heavy bulkheads
  & bare-metal tears), `livery_ochre` & `brass_bronze` (armored turret caps, rail chevrons, trims), `core_amber` &
  `jets_cyan` (dual-polarity cores & plasma tether). Machine palette `28` colors (cap `32`).
- Turret-to-hull mean luminance ratio `1.44` (gate `[1.25, 1.60]`), brightest-10% turret luminance `202.3` (gate `≤ 215`).

Locked S9 socket coordinates (`BOSS_S9_VISUAL_SPEC` ↔ `src/content/bosses.ts`):
- `core_l` / `core_r`: `(±27, 0)`
- `pod_l` / `pod_r`: `(±44, +14)` (`aimsAtPlayer: true`, `8 px` outward horizontal rail slide to `±52`)
- `turret_rl` / `turret_rr`: `(±54, -18)` (`aimsAtPlayer: false`, fixed south)

## Pack Sprites

| Sprite(s) | Role | Notes |
|---|---|---|
| `v8b_s9_hull`, `v8b_s9_shadow` | Hull & ground shadow | `202×154` twin-keep monolith with dedicated horizontal slide rails & hazard chevrons under `(±44..±52, +14)`. |
| `v8b_s9_dmg_1..3` | Cumulative damage scars | Craters, petalled ribbed breaches, kinetic scorch streaks, and tier-3 bastion contour fissures. |
| `v8b_s9_pl_d00..d15`, `v8b_s9_pr_d00..d15` | Sliding shield pods | 16-direction `dirSets` replacing `v8b_s9_pod_l` / `v8b_s9_pod_r` (`d08` south). |
| `v8b_s9_turret_rl`, `v8b_s9_turret_rr` | Fixed south rear turrets | Direct south-facing (`d08`) gunmetal + ochre twin-gun batteries (`aimsAtPlayer: false`). |
| `v8b_s9_pod_wreck_0..1`, `v8b_s9_turret_wreck_0..1` | Destroyed hardpoints | Torn sockets; pod wreck fire tracks last-live pod X from `ctx.partInfo`. |
| `v8b_s9_core_locked` / `_bay` / `_exposed`, `v8b_s9_shutter_l` / `_r` | Dual bastion cores | Shared twin core bay sprites at `(±27, 0)`. |
| `v8b_s9_wreck`, `v8b_s9_piece_bastion_l`, `_bastion_r`, `_bridge` | Breakup hulk & chunks | Livery-preserving `-0.38` diagonal split (`46.8%` livery retained) + leaning `±6°` bastion halves & bridge. |
| `v8b_s9_arc_0..5`, `_stub_l_0..3`, `_stub_r_0..3`, `_rail_spark_0..3` | Bespoke tether & rail FX | `54×14` 6-frame plasma tether (`1 px` white core + `2 px` amber/cyan aura + core blooms), broken single-core stubs, rail sparks. |
| `v8b_s9_smoke_0..5`, `_soot_0..5`, `_bigsoot_0..5`, `_fire_0..3`, `_blaze_0..3`, `_scorch_0..1`, `_debris_0..3`, `_spark_0..2`, `_lamp_*`, `_glow_*`, `_heat`, `_corona` | Overlay FX (`v8S9Overlay`) | Bastion beacons (enraged red when single-core), progressive battle soot, scorch & debris. |
