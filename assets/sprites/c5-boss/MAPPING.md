# `assets/sprites/c5-boss/`: Classic Stage 5 boss `boss_c5_hover_tank` (v0.8 wave 3 b5, Track L)

A giant armoured hovercraft fortress seen from above, riding a black rubber skirt on an air cushion. It is painted deep
blue-grey, bone white and signal orange, so it stands clear of the olive military complex it fights over. Built by
`node tools/spritegen/buildC5Boss.ts`, then `node tools/artgen/bosses/apply_nb3_boss.mjs c5-boss` (mandatory: a plain
build drops the `nb3_sources/` art), from `tools/spritegen/units/bossC5/`:

| Source | Contents |
|---|---|
| `hull.ts` | Skirt, fender, deck, slide channels, glacis plates, barbette, lift-fan ducts, bridge, radar dome; sockets and rig constants |
| `parts.ts` | Heavy core turret (locked / bay / exposed), hatch leaves, shield pods with 5-tube launchers, pod wrecks, secondary mounts |
| `damage.ts` | Scar overlays (holes, scorch, torn and sagging skirt) and the dropped, broken wreck |
| `fx.ts` | Fan blades, dust ring, ground shadow, exhaust, smoke, soot, fire, glows, lamps, sparks, debris, scorch marks |
| `lib.ts`, `ground.ts` | Materials (re-using the Stage 3 boss geometry kit) and the evidence backdrop |

Pack-wide properties:
- `pixelScale: 1`, key light top-left, hard cast shadows to the lower-right, selective `#0b0d1a` outline.
- Ramps from `assets/palettes/units.json` (no new ramps): `steel`, `canvas_cream`, `livery_orange`, `dark_metal`,
  `core_amber`; FX also use `desert_tan`, `marking_yellow`, `livery_red`, `livery_ivory`.
- Hull, wreck and scar overlays use at most 32 colours, the union of all machine sprites stays within 32, every other sprite uses at most 16.
- Oblique lift 0.4 screen px per model px of height, so the roofs land on their sim sockets.

Sim sockets (read-only, `src/content/classic/bosses/c5HoverTank.ts`): core (0,2); shield pods (±34,4), gliding out
to (±62,4). The pods glide in two deep slide channels cut across the deck, so they sit on the hull at every point of
their travel. The test pins all of these against the sim definition.

## Legacy mapping (all 19 `CLASSIC_C5_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c5_hull` | `v8b_c5_hull` | 192×178. Skirt, fender, deck, channels, glacis, barbette, fan ducts, bridge. |
| `boss_c5_hull_scar_1..3` | `v8b_c5_dmg_1..3` | Full-size overlays holding only the changed pixels. Tiers are cumulative: shell holes, then scorched armour, then glowing pits with the skirt torn open and the starboard skirt sagging. |
| `boss_c5_hulk_split` | `v8b_c5_wreck` | 196×180. Dropped onto its deflated skirt, broken by a crack with embers, the bow section knocked askew, the bridge cab gone, every plate scorched. Drawn whole (`hulkWhole`). |
| `boss_c5_thruster_0`, `_1` | `v8b_c5_dust_0`, `_1` | The rig drops the legacy plume layers; the overlay animates `dust_0..7`. |
| `boss_c5_turbine_thruster_0..2` | `v8b_c5_fan_0..2` | The overlay spins `fan_0..5` in the two lift-fan ducts. |
| `boss_c5_pod_l`, `_r` | `v8b_c5_podl_d00..d08`, `v8b_c5_podr_d00..d08` | `dirSets`, one per side (d00 west, d04 south, d08 east). The launcher traverses toward the player and the renderer adds recoil. |
| `boss_c5_turret_wreck`, `_1` | `v8b_c5_pod_wreck_0`, `_1` | Burnt-out pods with torn shells. They have no `wreckOf`. |
| `boss_c5_core_locked` / `_bay` / `_exposed` | `v8b_c5_core_locked` / `_bay` / `_exposed` | The heavy turret: twin long guns (the sim's twin needle streams) and a roof hatch ringed in orange. The hatch glows amber through its slits while sealed, opens to a dim pit, then shows a white-hot reactor. |
| `boss_c5_shutter_left`, `_right` | `v8b_c5_shutter_l`, `_r` | Hatch leaves, 10×18, sliding apart over the hatch (`pocketHalfWPx` 10). |

## Overlay-only sprites (`v8C5Overlay`, `src/render/bossVisualsClassic/c5HoverTank.ts`)

- **Ground shadow:** `v8b_c5_shadow` and `v8b_c5_shadow_soft` on the `shadow` layer: a dark core with a soft penumbra at (18,24).
  - Alive, it bobs ±1 px.
  - At tier 3 it sits lower, at (12,15), and wobbles as the hull lists.
  - Through the defeat sequence it settles to the ground.
- **Air cushion:** `v8b_c5_dust_0..7` (haze band and grit blown out from the skirt), `v8b_c5_bigdust_0..5` (the burst when the hull slams down) and `v8b_c5_scorch_0..1` under the hulk.
- **Machinery:**
  - `v8b_c5_fan_0..5` in the two lift fans. The port fan stalls and smokes at tier 2 and burns at tier 3.
  - `v8b_c5_sec_d00..d08`, two secondary mounts with a slow render-only traverse.
  - `v8b_c5_exhaust_0..2`, the rear jets.
- **Damage:** `v8b_c5_smoke_*`, `soot_*`, `bigsoot_*`, `fire_*`, `bigfire_*`, `spark_*`, `debris_*`.
- **Lamps:** `v8b_c5_lamp_red_on|white_on|amber_on|off`.
- **Glows (additive):** `v8b_c5_glow_red|amber|lamp|core`.

## Renderer contract

The overlay hook and `hulkWhole` are the ones introduced by b3, and this pack changes neither.

In this rig:
- The pods aim (`aimsAtPlayer: true`).
- The rig has no hull-bound shadow pieces: the overlay draws the shadow.
- The core light is amber rather than cyan, because cyan would blend into the pilot's aqua shots.
