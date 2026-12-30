# `assets/sprites/c7-boss/` — Classic Stage 7 boss `boss_c7_bomber_trio` (v0.8 b7, Track L)

Three heavy bombers in formation over the metropolis, seen from above and flying down-screen toward the player
(glazed noses point down). The lead is drawn at full size with an ivory ID band; the two wingmen are drawn at 0.76 scale with an
orange (left) and a yellow (right) band on the nose, aft fuselage, tailplane and wing tips. All three share one
maroon airframe (`c7_maroon` ramp) with gunmetal nacelles, a glazed nose, a dorsal turret, a tail turret, twin fins
and four engines each.

Built by `node tools/spritegen/buildC7Boss.ts`, then `node tools/artgen/bosses/apply_nb3_boss.mjs c7-boss` (mandatory: a
plain build drops the `nb3_sources/` art), from `tools/spritegen/units/bossC7/`:

| Source | Contents |
|---|---|
| `airframe.ts` | Airframe A (single-fuselage heavy bomber, shipped) and study B (twin-boom), ID bands, bank roll, specs |
| `parts.ts` | Glove ball turret (9 dirs), glove wrecks, dorsal and tail turrets, bomb-bay core states, shutters |
| `damage.ts` | Per-ship damage tiers (strike pits, scorch, charred engines, holes through the wing) and wreck charring |
| `fx.ts` | Prop discs (spinning and stopped), break-up shards, smoke, soot, fire, sparks, lamps and glows |
| `city.ts` | Blue-grey city ground used only for the studies |

`--studies <dir>` writes `studies-A-B-{1x,2x}.png` (formation A and B over the city study ground).

Pack-wide properties:
- `pixelScale: 1`, one key light from the top-left, hard cast shadows to the lower-right (the in-flight air shadow is
  drawn by the overlay at (+26,+32)), and a selective `#0b0d1a` outline on the shadow side.
- Ramps from `assets/palettes/units.json`: `c7_maroon` (new), `crane_gunmetal`, `dark_metal`, `core_amber`,
  `livery_ivory`, `livery_orange`, `marking_yellow`, canopy glass.
- Ship frames use ≤32 colours; every other sprite uses ≤16. Every tone stays ≥40 ΔE from the enemy-bullet body
  colour, and nothing sits in the reserved bullet hue band (280–340°, S>0.55, V>0.55).

## Sim sockets (read-only, `src/content/classic/bosses/c7BomberTrio.ts`)

| Part | Socket | Visual |
|---|---|---|
| core | (0,6) | Lead bomb bay (brass frame, maroon doors) |
| wing_l | (−76,−22) sliding (−12,+16) | Left wingman, orange band |
| wing_r | (76,−22) sliding (+12,+16), half period out of phase | Right wingman, yellow band |
| turret_l / turret_r | (±24,34) | Ball turrets in the lead's wing-root gloves |

The test checks these against the sim definition and the generator constants.

## Legacy mapping (all 20 `boss_c7_*` sprite ids)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c7_hull` | `v8b_c7_lead_t0_b0` | 136×114 lead bomber, level. The v8 rig draws the lead from the overlay (`over` layer) so it can bank and age; the hull slot is pointed at an id that is not in the atlas. |
| `boss_c7_hull_scar_1..3` | `v8b_c7_lead_t1..3_b0` | Whole-ship frames with baked damage, not overlays. Tiers are cumulative: strike pits and scorch, then charred engines (their props stop) and a hole through the wing, then a larger wing hole and a hole near the tail. |
| `boss_c7_wing_l`, `_r` | `v8b_c7_wl_t0_b0`, `v8b_c7_wr_t0_b0` | 110×92 wingmen. They stay sim parts (so they keep the hit flash); the rig's `liveSpriteId` getters pick tier × bank (`_bm1`, `_b0`, `_bp1`) from the overlay state. |
| `boss_c7_turret_l`, `_r` | `v8b_c7_turret_d00..d08` | Glove ball turret, one 9-direction set for both sockets (`dirSets`: d00 west, d04 south, d08 east). |
| `boss_c7_turret_wreck`, `_1` | `v8b_c7_glove_wreck_0`, `_1` | Blasted glove sockets, drawn by the overlay under the lead. |
| `boss_c7_core_locked` / `_bay` / `_exposed` | `v8b_c7_core_locked` / `_bay` / `_exposed` | Bomb bay: closed doors, doors parted with amber seams, open with a glowing canister. |
| `boss_c7_shutter_left`, `_right` | `v8b_c7_shutter_l`, `_r` | Bay door leaves. |
| `boss_c7_thruster_0..3` | `v8b_c7_prop_0..3` | Spinning prop disc frames (R7). The small `prop_s_*` (R5) are for the wingmen. `prop_stop` and `prop_s_stop` are feathered props on dead engines. |
| `boss_c7_hulk_split` | `v8b_c7_lead_fall_s0_a0` | The hulk pass is kept alive by `splitHulkSpriteId: 'v8b_c7_blank'` (1×1 transparent); the overlay draws the break-up itself (`hulkWhole`). |

## Frames the overlay uses beyond the legacy ids

- `v8b_c7_{lead|wl|wr}_t{0..3}_{bm1|b0|bp1}`: 3 bank frames × 4 damage tiers per ship. Bank follows the ship's
  lateral velocity (hysteresis 0.2 in / 0.11 out px/tick).
- `v8b_c7_{ship}_fall_s{0..2}_a{0..7}`: the spiralling fall, at 8 roll angles × 3 shrink scales (it falls away from
  the camera), charred. `v8b_c7_{ship}_piece_l_a*` (and `lead_piece_r_a*`): the snapped outer wing panel.
- `v8b_c7_dorsal_d*`, `v8b_c7_dorsal_s_d*`, `v8b_c7_tail_d00..04`, `v8b_c7_tail_s_d*`: dorsal and tail gunner
  traverse frames (lead and wingman sizes).
- `v8b_c7_shard_*`, `smoke_*`, `soot_*`, `bigsmoke_*`, `bigsoot_*`, `fire_*`, `bigfire_*`, `spark_*`, `lamp_*`, `glow_*`.

## Animation and states (all render-only)

- Props spin at all times; dead engines show a stopped prop, smoke and fire.
- The dorsal and tail turrets sweep through their direction frames.
- Nav lamps (red on screen right, green on screen left, white tail) and a red beacon on the lead blink.
- Smoke trails thicken by damage tier.
- When a wingman dies it rolls inward and spirals down, shrinking, while its shadow converges on it. It trails soot,
  sheds its outer left wing panel, bursts into shards and hits the city.
- Defeat: any wingman still flying goes down at age 18. The lead burns in place until age 82, then breaks in three
  (fuselage plus both outer wing panels) and falls away as it fades.
