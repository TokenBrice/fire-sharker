# `assets/sprites/core-s7-boss/`: Core Sector 7 boss `boss_s7_magma_behemoth` (Track L)

**S-7 CALDERA BEHEMOTH** (Volcanic Caldera): a heavy hexagonal basalt-and-oxide caldera walker on four wide splayed
armored tread units, armed with twin copper/oxide-housed rotary mortar turrets forward, dual shuttered slag kilns
amidships, and a molten central caldera reactor core. Footprint `216×160` (`24,342` opaque px). Built by
`node tools/spritegen/buildCoreS7Boss.ts` from `tools/spritegen/units/bossS7/`:

| Source | Contents |
|---|---|
| `behemoth.ts` | Enlarged hexagonal furnace hull, splayed armored legs, 8-frame slag-skid treads, kiln pour animation, Phase-3 magma fissures, tread ash, and 3 detached wreck chunks |
| `metalwork.ts` | Shared Track L armor, bearings, vents, livery-matched turret batteries (`mortar` in `crane_oxide` + `crane_gunmetal`), shutters, and reactor core |
| `damage.ts` | Multi-shape structural damage overlays (`crater`, `breach`, `streak` + contour-breaking fissures), livery-preserving split wreck (`slope = -0.58`), 6-frame smoke/soot/bigsoot, scorch, debris, sparks, lamps |
| `pack.ts` | Deterministic sprite sheet packer, manifest emitter, and silhouette generator |

Pack-wide properties:
- `pixelScale: 1`, layer `L2_GroundUnits`, key light top-left, hard cast shadows lower-right, selective `#0b0d1a` outline.
- Ramps (`assets/palettes/units.json`): `crane_oxide` (hull/turret copper armor), `foundry_iron` (lower deck & treads),
  `aegis_obsidian` (splayed legs & armor skirts), `crane_gunmetal` (twin mortar barrels), `citadel_iron` (barbettes & torn
  metal lips), `core_amber` (furnace grates, kiln pours, magma fissures, core). Machine palette `30` colors (cap `32`).
- Turret-to-hull mean luminance ratio `1.43` (gate `[1.25, 1.60]`), brightest-10% turret luminance `174` (gate `≤ 215`).

Sim sockets (`src/content/bosses.ts`): core `(0, 0)`; front mortar turrets `(±34, +22)` (`aimsAtPlayer: true`); midship
kilns `(±44, -14)` (`aimsAtPlayer: false`).

## Pack Sprites

| Sprite(s) | Role | Notes |
|---|---|---|
| `v8b_s7_hull`, `v8b_s7_shadow` | Hull & ground shadow | `216×160` caldera walker hull + combined track footprint shadow. |
| `v8b_s7_dmg_1..3` | Cumulative damage scars | Radial plate-tear craters, petalled ribbed breaches, kinetic scorch streaks, and tier-3 contour fissures. |
| `v8b_s7_tfl_d00..d15`, `v8b_s7_tfr_d00..d15` | Front mortar turrets | 16-direction `dirSets` replacing `v8b_s7_turret_fl` / `v8b_s7_turret_fr` (`d08` south). |
| `v8b_s7_kiln_l`, `v8b_s7_kiln_r`, `v8b_s7_cover` | Shuttered slag kilns | Fixed midship kiln pits + armored blast-shutter cover. |
| `v8b_s7_turret_wreck_0..1` | Destroyed hardpoint sockets | Torn smoking barbettes with glowing slag pits. |
| `v8b_s7_core_locked` / `_bay` / `_exposed`, `v8b_s7_shutter_l` / `_r` | Central caldera core | Armored octagonal shutters + molten core states. |
| `v8b_s7_tread_0..7` | Animated tread belts | 8-frame staggered steel cleat tread layers (`under_hull`). |
| `v8b_s7_wreck`, `v8b_s7_piece_pod_l`, `_pod_r`, `_kiln` | Breakup hulk & chunks | Livery-preserving `-0.58` diagonal split (`52.8%` livery retained) + 3 detached chunks. |
| `v8b_s7_pour_0..3`, `v8b_s7_fissure_0..2`, `v8b_s7_ash_0..5` | Phase-reactive living FX | Phase 2 kiln magma pours, Phase 3 hull magma-crack fissures, tread ash plumes. |
| `v8b_s7_smoke_0..5`, `_soot_0..5`, `_bigsoot_0..5`, `_fire_0..3`, `_blaze_0..3`, `_scorch_0..1`, `_debris_0..3`, `_spark_0..2`, `_lamp_*`, `_glow_*`, `_heat`, `_ember` | Overlay FX (`v8S7Overlay`) | Stack soot scaling with `scarTier`, grate amber blinkers, corner pod red beacons, battle fires & debris. |
