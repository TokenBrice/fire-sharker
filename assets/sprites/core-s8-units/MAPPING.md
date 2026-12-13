# `assets/sprites/core-s8-units/`: Core Sector 8 Tempest Trench Bespoke Enemies (NB3)

Bespoke 1× Toaplan pixel-art enemy unit pack for **Core Sector 8 (Tempest Trench)**, generated via Nano Banana 3
and deterministically snapped, palette-locked (`<= 16` colors/unit to `assets/palettes/units.json`), selectively
outlined (`#0b0d1a` on SE rim, NW key light), and orphan-cleaned by `tools/artgen/enemies/build_nb3_core_s8_units.mjs`.

- **Sheet:** `sheet.png` (`30` sprites, `pixelScale: 1`, binary alpha, `0` orphans, `0` forbidden magenta)
- **SHA-256:** `b2adba9a3b5c5c52a932228921e9684d892f0da2bae86309d599de54b088615b`
- **Offline Rebuild:** `node tools/artgen/enemies/build_nb3_core_s8_units.mjs` (`--check` verifies byte-for-byte identity)

| Sprite ID | Size | Layer | Colors | Orphans | Role |
| --- | --- | --- | ---: | ---: | --- |
| `v8u_s8_abyssal_sub` | `36×48` | `L2_GroundUnits` | 8 | 0 | live |
| `v8u_s8_abyssal_sub_submerged` | `36×48` | `L2_GroundUnits` | 5 | 0 | submerged |
| `v8u_s8_abyssal_sub_surface` | `36×48` | `L2_GroundUnits` | 9 | 0 | surface |
| `v8u_s8_abyssal_sub_wreck` | `36×48` | `L2_GroundUnits` | 8 | 0 | wreck (`wreckOf: enemy_abyssal_sub`) |
| `v8u_s8_arc_link_pylon` | `22×26` | `L3_AirUnits` | 16 | 0 | live |
| `v8u_s8_arc_link_pylon_charged` | `22×26` | `L3_AirUnits` | 15 | 0 | charged |
| `v8u_s8_arc_link_pylon_wreck` | `22×26` | `L3_AirUnits` | 14 | 0 | wreck (`wreckOf: enemy_arc_link_pylon`) |
| `v8u_s8_squall_vortex_pod` | `30×30` | `L3_AirUnits` | 13 | 0 | live |
| `v8u_s8_squall_vortex_pod_0` | `30×30` | `L3_AirUnits` | 13 | 0 | spin |
| `v8u_s8_squall_vortex_pod_1` | `30×30` | `L3_AirUnits` | 13 | 0 | spin |
| `v8u_s8_squall_vortex_pod_2` | `30×30` | `L3_AirUnits` | 12 | 0 | spin |
| `v8u_s8_squall_vortex_pod_3` | `30×30` | `L3_AirUnits` | 13 | 0 | spin |
| `v8u_s8_squall_vortex_pod_wreck` | `30×30` | `L3_AirUnits` | 13 | 0 | wreck (`wreckOf: enemy_squall_vortex_pod`) |
| `v8u_s8_aegis_rig_projector` | `32×36` | `L2_GroundUnits` | 14 | 0 | live |
| `v8u_s8_aegis_rig_projector_active` | `32×36` | `L2_GroundUnits` | 13 | 0 | active |
| `v8u_s8_aegis_rig_projector_wreck` | `32×36` | `L2_GroundUnits` | 12 | 0 | wreck (`wreckOf: enemy_aegis_rig_projector`) |
| `v8u_s8_storm_buoy` | `20×20` | `L2_GroundUnits` | 12 | 0 | live |
| `v8u_s8_storm_buoy_0` | `20×20` | `L2_GroundUnits` | 13 | 0 | pulse |
| `v8u_s8_storm_buoy_1` | `20×20` | `L2_GroundUnits` | 12 | 0 | pulse |
| `v8u_s8_storm_buoy_2` | `20×20` | `L2_GroundUnits` | 12 | 0 | pulse |
| `v8u_s8_storm_buoy_3` | `20×20` | `L2_GroundUnits` | 12 | 0 | pulse |
| `v8u_s8_storm_buoy_wreck` | `20×20` | `L2_GroundUnits` | 10 | 0 | wreck (`wreckOf: enemy_storm_buoy`) |
| `v8u_s8_hydro_carrier` | `56×64` | `L2_GroundUnits` | 16 | 0 | live |
| `v8u_s8_hydro_carrier_submerged` | `56×64` | `L2_GroundUnits` | 8 | 0 | submerged |
| `v8u_s8_hydro_carrier_wreck` | `56×64` | `L2_GroundUnits` | 14 | 0 | wreck (`wreckOf: enemy_hydro_carrier`) |
| `v8u_s8_storm_skiff` | `28×30` | `L3_AirUnits` | 14 | 0 | live |
| `v8u_s8_storm_skiff_b0` | `28×30` | `L3_AirUnits` | 14 | 0 | bank |
| `v8u_s8_storm_skiff_bm1` | `28×30` | `L3_AirUnits` | 11 | 0 | bank |
| `v8u_s8_storm_skiff_bp1` | `28×30` | `L3_AirUnits` | 11 | 0 | bank |
| `v8u_s8_storm_skiff_wreck` | `28×30` | `L3_AirUnits` | 11 | 0 | wreck (`wreckOf: enemy_storm_skiff`) |
