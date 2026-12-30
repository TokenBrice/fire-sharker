# `assets/sprites/c8-boss/`: Classic Stage 8 boss `boss_c8_carrier` (v0.8 b8, Track L)

An enormous fleet aircraft carrier seen from above, steaming north (bow up) against the down-scrolling sea, with its
wake trailing toward the player. The island stands on a port sponson, so its long hard shadow falls to the lower-right
across the pale flight deck. That asymmetry is the silhouette, and it keeps the boss distinct from the Stage 3
dreadnought. Built by `node tools/spritegen/buildC8Boss.ts`, then `node tools/artgen/bosses/apply_nb3_boss.mjs c8-boss`
(mandatory: a plain build drops the `nb3_sources/` art), from `tools/spritegen/units/bossC8/`:

| Source | Contents |
|---|---|
| `hull.ts` | Flight deck, hull, island, galleries, parked aircraft, deck markings (decals), sockets |
| `parts.ts` | Elevators (raised / lowered / wrecked), the centre lift (core), its doors, the island radar |
| `damage.ts` | Scar overlays, plus the broken-backed and sinking wreck |
| `fx.ts` | Wash and wake frames, smoke, fire, oil, debris, lamps and glows (adapted from the Stage 3 set) |
| `sea.ts` | Evidence backdrop only (the approved Stage 2 navy weave) |

The build reuses `tools/spritegen/units/bossC3/{lib,compose}.ts` helpers.

## Pack-wide properties

- Every sprite uses `pixelScale: 1`, a key light from the top-left, a hard cast shadow to the lower-right and a selective `#0b0d1a` outline. The oblique lift is 0.4 px per model px, so roofs sit on their sim sockets.
- Ramps come from `assets/palettes/units.json`: `carrier_deck` (new, b8), `naval_steel`, `crane_gunmetal`, `ship_boot_red`, `navy_hull`, `marking_yellow`, `livery_ivory`, `livery_teal`, `dark_metal` and `core_amber`.
- The hull is capped at 25 colours. A final build pass snaps every part and damage sprite onto the hull colours, plus the amber hangar fire, the drowned-deck teal and the charred deck tone. The whole machine therefore uses at most 32 colours.

## Sim sockets

These are read-only, from `src/content/classic/bosses/c8Carrier.ts`, and the test pins them:
- core (0,2), radius 17: the centre lift over the hangar magazine.
- four pop-up hatch silos at (±46,±58), radius 13: aircraft elevators lifting quad AA batteries.

## Legacy mapping (all 16 `CLASSIC_C8_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c8_hull` | `v8b_c8_hull` | 184×324. Pale grey flight deck with bold markings: a white edge line, a dashed centreline, a giant "8", hazard-striped lift wells, catapult lanes with blast deflectors, a dark landing area with four arrestor wires, and a foul line. Also: a port island (pale lit roofs, dark walls, a big dark funnel, mast), 11 deck-edge AA galleries, 9 parked folded-wing fighters, a red boot stripe and a clipper bow. |
| `boss_c8_hull_scar_1..3` | `v8b_c8_dmg_1..3` | Full-size and cumulative; they hold only the changed pixels. Tier 1 adds craters. Tier 2 adds scorch and burnt-out aircraft. Tier 3 adds craters glowing from hangar fires and the starboard deck edge awash (the ship is listing). |
| `boss_c8_wake_0`, `_1` | `v8b_c8_wash_0`, `_1` | 230×520 bow wave, side wash and long wake. The overlay animates all of `wash_0..7`, and the rig drops the legacy catamaran wake layers. |
| `boss_c8_hatch_l`, `_r` | `v8b_c8_lift_d00..d08` | A raised elevator in one 9-direction set (`dirSets`: d00 west, d04 south, d08 east). The platform and its hazard ring stay fixed; only the AA battery turns. |
| `boss_c8_turret_wreck`, `_1` | `v8b_c8_lift_wreck_0`, `_1` | A collapsed elevator: the platform has fallen askew into the glowing hangar. |
| `boss_c8_core_locked` / `_bay` / `_exposed` | `v8b_c8_core_*` | Armoured lift doors with chevrons and an amber seam. When open, they show magazine racks around a white-hot fire well. |
| `boss_c8_shutter_left`, `_right` | `v8b_c8_shutter_l`, `_r` | Sliding door leaves with hazard-banded inner edges. |
| `boss_c8_hulk_split` | `v8b_c8_wreck` | 204×340, broken-backed aft of the island. The bow section is charred and dips into the break. The stern section is drowned at the break, with its end lifting out of the water. Submerged plating shows as dark teal, with foam at the waterline. It is drawn whole (see `hulkWhole`). |

## Overlay-only sprites

These are drawn by `v8C8Overlay` in `src/render/bossVisualsClassic/c8Carrier.ts`:
- `v8b_c8_pit_0..3`: a lowered elevator at four depths, from shallow to deep. While the sim keeps a lift shut, it sinks into the hangar, and it rises again just before the cycle reopens it. Amber beacons blink while it moves.
- `v8b_c8_radar_0..7`: the island search radar.
- `v8b_c8_wash_2..7`
- Smoke, soot, fire and sparks: `smoke_0..5`, `soot_0..5`, `bigsmoke_0..5`, `bigsoot_0..5`, `fire_0..3`, `bigfire_0..3`, `spark_0..2`, `splash_0..3`.
- Water: `oil_0..2` and `debris_0..3`.
- Lamps: `lamp_red_on|white_on|green_on|amber_on|off`. These are the masthead beacon, the bridge signal lamp, the catapult ready light and the chasing stern deck-edge lights.
- Additive glows: `glow_red|amber|lamp|core`.

## Renderer contract (b8 additions)

- `BossOverlayState.partShutterOpen(partId)` is optional. The renderer fills it from the live part's `shutterOpen`.
- `BossVisualSpec.overlayDrawsShutteredParts` is optional. When it is set, the renderer skips shut live parts: no grey tint plate and no rectangle. The overlay draws the lowered lift instead. The carrier spec sets it only behind `isV8ArtEnabled()`.
- The b3 `overlay` and `hulkWhole` hooks are reused unchanged.
