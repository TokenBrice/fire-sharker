# `assets/sprites/core-s4-boss/`: Core Sector 4 boss `boss_s4_twin_leviathan` (v0.8 k4, Track L)

Two enormous armoured crawler hulls side by side, joined at the stern by a bridging superstructure with a command
castle, like a catamaran of land battleships. Each hull has its own core, so the fight reads as "kill both halves". The hulls are deep blue-grey
and dark steel with bone-white masses (barbettes, engine houses, bridge girders, castle) and signal-orange bands. Huge
outboard and inboard tracks churn the sand. When one core dies, that hull becomes a burning wreck: its outer track is
snapped and its turrets are wrecked, the bridge breaks at that hull's root, and the hull is dragged behind the survivor. The final wreck shows both
hulls broken and the bridge centre fallen. Built by `node tools/spritegen/buildCoreS4Boss.ts` from
`tools/spritegen/units/bossS4/`:

| Source | Contents |
|---|---|
| `lib.ts` | Materials (`steel`, `livery_ivory`, `livery_orange`, `dark_metal`, `core_amber`) and re-exported Track L helpers |
| `hull.ts` | Hull mesh per side, decals, tracks (4 frames), bridge sections and states (intact / broken left / broken right / wreck), sockets |
| `parts.ts` | Fore turret (twin long guns) and aft turret (four stubby tubes) as 16-direction sets, turret wrecks, core states, shutter leaves |
| `damage.ts` | Per-hull damage overlays (tiers 1–3, diff-only), the dead hull (dragged, burning), the dead-core cover, and the final wreck |
| `fx.ts` | Ground shadows, dust plumes and spray, and the shared fire, smoke and spark set (reused from `bossC5/fx.ts` and renamed) |
| `ground.ts` | Arena backdrop for the evidence sheets only (taken from an in-game capture, or a painted stand-in) |

Pack-wide properties:
- `pixelScale: 1`, key light from the top-left, a hard cast shadow to the lower-right, a selective `#0b0d1a` outline on the shadow side.
- No new ramps. Existing ramps only. `canvas_cream` is avoided because it reads as sand.
- Every sprite stays within 32 colours (the test checks this), and no pixel falls in the enemy-bullet hue band.
- The art is rendered with an oblique lift of 0.4. `slab` puts each roof at its screen position, so the sim sockets stay exact.

Sim sockets (read-only, `src/content/bosses.ts`, relative to the boss origin):
- turrets: fl (-46,18), rl (-46,-18), fr (46,18), rr (46,-18)
- cores: l (-34,0), r (34,0)

The hulls draw from x = -96..+96, and the tracks sit at x = ±82 (outer) and ±17 (inner).

## Legacy mapping (all 20 `boss_s4_*` sprite ids)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_s4_hull` | `v8b_s4_hull_l` | 100×138. With the flag on, the runtime overlay draws both hulls, the bridge and the tracks, and the spec's hull id becomes a non-atlas id. |
| `boss_s4_hull_scar_1..3` | `v8b_s4_dmg_l_1..3` | Diff-only overlays. The right hull uses `v8b_s4_dmg_r_1..3`. Each hull has its own tier: the count of turrets lost on it, or 3 once its core falls below 40 % HP. |
| `boss_s4_treads_0..3` | `v8b_s4_track_lo_0..3` | Outer-left track. `track_{l,r}{o,i}_0..3` cover all four tracks. |
| `boss_s4_turret_fl`, `_fr` | `v8b_s4_tf_d00..d15` | `dirSets` 16-direction set (d00 north, d08 south). Aims at the player, with recoil. |
| `boss_s4_turret_rl`, `_rr` | `v8b_s4_tr_d00..d15` | `dirSets` 16-direction set. |
| `boss_s4_turret_wreck`, `_wreck_1` | `v8b_s4_turret_wreck_0`, `_1` | Drawn by the overlay so they ride with a dragged hull (`hideWhenWrecked`). |
| `boss_s4_core_locked`, `_bay`, `_exposed` | `v8b_s4_core_locked`, `_bay`, `_exposed` | Clam-leaf hatch inside an IV collar with an orange ring, opening onto the amber pit. |
| `boss_s4_shutter_left`, `_right` | `v8b_s4_shutter_l`, `_r` | |
| `boss_s4_hulk_split` | `v8b_s4_wreck` | 204×156: both dead hulls, the bridge centre fallen, scorch. Drawn whole (`hulkWhole`). |

New ids with no legacy counterpart:
- `hull_r`, `dmg_r_1..3`, `dead_l`, `dead_r`
- `core_dead` (covers the exposed core sprite the wreck pass draws)
- `bridge_{intact,brk_l,brk_r,wreck}`
- `shadow_*`
- `plume_0..5`, `spray_0..3`
- the fx set: fire, smoke, soot, sparks, debris, lamps

Runtime rig: `src/render/bossVisualsCore/s4Leviathan.ts` (`withV8CoreS4`). It sits behind `isV8ArtEnabled()`, and every field falls through to the legacy spec when the flag is off.
