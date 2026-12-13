# `assets/sprites/core-s10-boss/`: Core Sector 10 final boss `boss_s10_crimson_sovereign` (Track L)

**S-10 CRIMSON SOVEREIGN** (Apex Overlord): the largest war machine in the campaign — a `234×172` (`26,438` opaque px;
`256 px` wingspan at rest, `236 px` swept) airborne stratospheric command dreadnought in obsidian-navy, imperial
crimson, and restrained brass trim. Armed with angular octagonal crimson-oxide forward twin heavy cannons, fixed
south-facing rear heavy rail lances with `4×6` muzzle brakes, unfolding Phase-2 dorsal plasma pylons, and a vaulted
triple-spired command crown. Built by `node tools/spritegen/buildCoreS10Boss.ts` from
`tools/spritegen/units/bossS10/sovereign.ts` + `bossS7/{metalwork,damage,pack}.ts`.

| Source | Contents |
|---|---|
| `sovereign.ts` | Enlarged `234×172` flagship hull, 4-frame variable-geometry outer wings + pivot-clipped shadows, cruise/afterburner plumes, contrails, 4-frame unfolding pylon collars, 4-frame stratospheric cloud puffs, 3-frame overdrive heat veins, 4-frame tumbling command crown (`piece_crown_0..3`), and detached swept tail fins |
| `../bossS7/metalwork.ts` | Angular octagonal `livery_red` + pointed pentagon cowl turrets, dark `crane_gunmetal` barrels (twin `r=2.4` with `≥2 px` dark gap forward; single `r=3.6` + `4×6` muzzle brake aft), 1 px gold rim & muzzle rings |
| `../bossS7/damage.ts` | Multi-shape structural scars + 3 contour-breaking fissures, livery-preserving split wreck (`slope = +0.52`), 6-frame smoke/soot/bigsoot, scorch, debris, sparks, lamps |

Pack-wide properties:
- `pixelScale: 1`, layer `L3_AirUnits`, key light top-left, hard cast shadows lower-right, selective `#0b0d1a` outline.
- Ramps (`assets/palettes/units.json`): `aegis_obsidian` (armored wing glove & command spine), `livery_red` (imperial
  crimson hull plates & angular turret bodies), `crane_gunmetal` (heavy twin & lance gun barrels, aft cowls),
  `brass_bronze` (1 px turret rims, muzzle rings, crown/ram accents), `core_amber` & `jets_cyan` (core, overdrive veins,
  thrusters). Machine palette `31` colors (cap `32`).
- Turret-to-hull mean luminance ratio `1.34` (gate `[1.25, 1.60]`), brightest-10% turret luminance `210.1` (gate `≤ 215`).

Sim sockets (`src/content/bosses.ts`): core `(0, 0)`; front wing cannons `(±58, +18)` (`aimsAtPlayer: true`); rear wing
rail mounts `(±54, -20)` (`aimsAtPlayer: false`, fixed south); Phase-2 dorsal pylons `(±28, +6)` (`aimsAtPlayer: false`).

## Pack Sprites

| Sprite(s) | Role | Notes |
|---|---|---|
| `v8b_s10_hull`, `v8b_s10_shadow` | Flagship hull & cloud shadow | `234×172` (`26,438` opaque px) crimson/obsidian titan + silhouette shadow. |
| `v8b_s10_dmg_1..3` | Cumulative damage scars | Craters, petalled ribbed breaches, kinetic scorch streaks, and 3 tier-3 contour-breaking wing/crown fissures. |
| `v8b_s10_wfl_d00..d15`, `v8b_s10_wfr_d00..d15` | Front twin heavy wing cannons | 16-direction `dirSets` replacing `v8b_s10_wing_fl` / `v8b_s10_wing_fr` (`d08` south). |
| `v8b_s10_wing_rl`, `v8b_s10_wing_rr` | Fixed south rear rail lances | Direct south-facing (`d08`) heavy single lance + `4×6` muzzle brake (`aimsAtPlayer: false`). |
| `v8b_s10_pylon_l`, `_r`, `_pylon_unfold_0..3` | Phase-2 unfolding pylons | Armored dorsal pylons + 4-frame unfolding bay collar animation. |
| `v8b_s10_turret_wreck_0..1`, `_pylon_wreck_l`, `_r` | Destroyed hardpoints | Torn barbettes & snapped dorsal pylons. |
| `v8b_s10_core_locked` / `_bay` / `_exposed`, `v8b_s10_shutter_l` / `_r` | Sovereign Apex Core | Heavy crimson/gold sliding shutters + blazing solar core. |
| `v8b_s10_wing_l_0..3`, `_r_0..3`, `*_shadow` | Variable-geometry wings | Outer feathered wing panels (`256 px` span at rest → `236 px` swept) + non-overlapping shadow masks. |
| `v8b_s10_wreck`, `_wreck_shadow`, `_piece_crown_0..3`, `_piece_fin_l`, `_fin_r` | Breakup hulk & falling pieces | Livery-preserving `+0.52` diagonal split (`59.3%` livery retained) + 4-frame tumbling crown (`silhouette: true`) & detached fins. |
| `v8b_s10_thruster_0..3`, `_afterburner_0..3`, `_trail_0..3`, `_cloud_0..3`, `_heatvein_0..2` | Stratospheric & Overdrive FX | Cruise/afterburner plumes, contrails, entry/thruster/death clouds, Phase-3 crimson overdrive heat veins. |
| `v8b_s10_smoke_0..5`, `_soot_0..5`, `_bigsoot_0..5`, `_fire_0..3`, `_blaze_0..3`, `_scorch_0..1`, `_debris_0..3`, `_spark_0..2`, `_lamp_*`, `_glow_*`, `_heat`, `_corona` | Pure stateless overlay (`v8S10Overlay`) | Zero module-level mutable state; deck beacons, battle soot, scorch & hull debris. |
