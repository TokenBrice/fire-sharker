# `assets/sprites/c3-boss/`: Classic Stage 3 boss `boss_c3_battleship` (v0.8 b3, Track L)

A dreadnought seen from above, steaming north (bow up) against the down-scrolling sea, with its wake trailing toward the
player. Built by `node tools/spritegen/buildC3Boss.ts` from `tools/spritegen/units/bossC3/`:

| Source | Contents |
|---|---|
| `hull.ts` | Hull and superstructure geometry, deck decals, sockets |
| `parts.ts` | Turrets, hatch, core, shutters, turret wrecks, secondaries, radar |
| `damage.ts` | Scar overlays, plus the broken and sinking wreck |
| `fx.ts` | Bow wave and wake frames, smoke, fire, oil, debris, lamps and glows |
| `lib.ts`, `compose.ts`, `sea.ts` | Shared helpers and evidence compositing |

Pack-wide properties:
- Every sprite uses `pixelScale: 1`, a key light from the top-left, a hard cast shadow to the lower-right and a selective `#0b0d1a` outline.
- Colour ramps come from `assets/palettes/units.json`: `naval_deck`, `naval_steel`, `crane_gunmetal`, `crane_oxide`, `dark_metal`, `core_amber`, `livery_teal`, `livery_ivory`, `livery_orange`, `pickup_emerald`.
- Hull, wreck and scar overlays use at most 32 colours. Every other sprite uses at most 16.
- Rendered with an oblique lift of 0.4 screen px per model px of height, so roofs sit on their sim sockets. Tall structures (pagoda bridge, funnel) are kept south of every part socket, because parts always draw over the hull.

Sim sockets (read-only, `src/content/classic/bosses/c3Battleship.ts`):
- core (0,12)
- main turrets (sim `flak_*`): (±50,-58) and (±50,58)
- mortar hatch: (0,-56)

The test checks these against both the sim definition and the generator's `SOCKETS`.

## Legacy mapping (all 17 `CLASSIC_C3_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c3_hull` | `v8b_c3_hull` | 150×272. Pale planked deck, oxide boot stripe, sponson bastions, pagoda bridge, funnel, catapult and seaplane, launches, crane. |
| `boss_c3_hull_scar_1..3` | `v8b_c3_dmg_1..3` | Full-size overlays that hold only the changed pixels; tiers are cumulative. Tier 1 adds shell holes. Tier 2 adds burnt planking and soot. Tier 3 adds glowing pits and the starboard deck edge awash (the ship is listing). |
| `boss_c3_wake_0`, `_1` | `v8b_c3_wash_0`, `_1` | 210×450 bow wave, side wash and long wake. The overlay animates all of `wash_0..7` on the `under` layer, and the rig drops the legacy wake layers. |
| `boss_c3_flak_l`, `_r` | `v8b_c3_turret_d00..d08` | Triple-gun main turret in one 9-direction set for all four sockets (`dirSets`: d00 west, d04 south, d08 east). The renderer handles recoil. |
| `boss_c3_hatch` | `v8b_c3_hatch` | Six-tube mortar hatch, matching the sim's 6-orb curtain. |
| `boss_c3_turret_wreck`, `_1` | `v8b_c3_turret_wreck_0`, `_1` | Burning open barbette pits with twisted barrel stubs. They have no `wreckOf`. |
| `boss_c3_core_locked` / `_bay` / `_exposed` | `v8b_c3_core_locked` / `_bay` / `_exposed` | An armoured boiler skylight. It is amber rather than cyan so it never blends into the pilot's aqua shots. |
| `boss_c3_shutter_left`, `_right` | `v8b_c3_shutter_l`, `_r` | Sliding armoured leaves. |
| `boss_c3_hulk_split` | `v8b_c3_wreck` | 180×280. The hull broken in two: a scorched bow section sagging toward the break, and a stern section heeling and sinking under teal water, with foam and fire along the break. It is drawn whole (see `hulkWhole`). |

## Overlay-only sprites

These are drawn by `v8C3Overlay` in `src/render/bossVisualsClassic/c3Battleship.ts`:
- **Hull machinery:**
  - `v8b_c3_wash_2..7`
  - `v8b_c3_radar_0..7`: masthead radar sweep.
  - `v8b_c3_sec_d00..d08`: four secondary mounts with a render-only traverse.
- **Smoke and fire:**
  - `v8b_c3_smoke_0..5` and `soot_0..5`
  - `v8b_c3_bigsmoke_0..5` and `bigsoot_0..5`: the funnel plume and heavy damage smoke.
  - `v8b_c3_fire_0..3`, `bigfire_0..3`, `spark_0..2` and `splash_0..3`
- **Water:** `v8b_c3_oil_0..2` and `debris_0..3`, oil and debris trailing aft from tier 2 and on the wreck.
- **Lamps:** `v8b_c3_lamp_red_on|white_on|green_on|off`
- **Glows (additive):** `v8b_c3_glow_red|amber|lamp|core`

## Renderer contract

- **`overlay` hook** (`BossVisualSpec.overlay`, layers `shadow | under | over | top`). `drawBoss` calls it only when the spec provides it. This spec provides it only behind `isV8ArtEnabled()`.
- **`hulkWhole`** (new optional field on `BossVisualSpec`, v0.8 b3). When it is set, the renderer:
  - does not pre-split `splitHulkSpriteId` into left and right halves;
  - draws the hulk whole in the split-hulk pass, drifting and fading as usual;
  - keeps calling `overlay` during that pass, so the wake, oil slick, fires and smoke continue while the wreck sinks.

  With the flag off the field is `false`, so legacy output is byte-identical.
- **Hull shadow:** the rig sets `shadowDx/Dy = 10,12` and alpha 0.95. This is the darker water shadow to the lower-right.

## f5 (wave 4) fixes

- Deck: `ship_deck_warm` (mid `#d2a66e`, the f1 warships' ramp) instead of `naval_deck` `#eee6cc`. Plank seams are
  dashes broken by butt joints, staggered from line to line, every 5 px.
- `v8b_c3_dmg_1..3`: wide, mottled soot fields dragged aft. Tier-2/3 hits are real breaches: a dark interior lit on its
  far rim, a broken beam and a bent frame, and thrown splinters. Tier-3 breaches glow from below.
- Bridge: gunmetal wing platforms (no flat white band), a long port wing, and a starboard rangefinder tower off-centre.
- Stage 3 sea: `bootStripe` paints a continuous red-oxide boot topping round the hull, and lifts the shadowed flare.
  The oil slicks are a dark, ragged film (no teal or red outline). The wash fades in during the entry. The core light
  is 104 / 0.42. The contact-sheet backdrop (`units/bossC3/sea.ts`) is now the real `classic_s3` water.
- Wreck: the planking chars two steps.
