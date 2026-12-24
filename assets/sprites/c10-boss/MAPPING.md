# `assets/sprites/c10-boss/`: Classic Stage 10 final boss `boss_c10_mega_fortress` (v0.8 b10, Track L)

A citadel seen from above that fills the top of the screen edge to edge: terracotta brick ramparts and near-black
riveted gunmetal, a keep stepping up in tiers to a colossal siege cannon on its crown, four drum bastions with
triple-barrel casemate guns, star-point outworks with gun galleries and searchlight towers, two tall smoke stacks, a
slag trench under the front wall, and a furnace core behind an armoured iris. Built by
`node tools/spritegen/buildC10Boss.ts` from `tools/spritegen/units/bossC10/`:

| Source | Contents |
|---|---|
| `hull.ts` | Citadel geometry per damage stage (collapses included), decals, sockets, render-only machinery positions |
| `parts.ts` | Bastion gun, main gun, core states, shutter leaves, gun and main-gun wrecks |
| `damage.ts` | Stage frames (breaches, shell holes, soot, the keep fissure, the burnt-out wreck) and the scar diff overlays |
| `fx.ts` | Smoke, soot, fire, sparks, masonry chunks, dust, gallery shutter plate, lamps, glows, searchlight cones and pool |
| `lib.ts` | Materials, bevelled `block` masses with roofs on screen sockets, the masonry pass, 2D pixel helpers |
| `studies.ts`, `floor.ts`, `compose.ts` | The rejected silhouette studies B and C, the citadel floor stand-in, evidence compositing |

Pack-wide properties:
- Every sprite uses `pixelScale: 1`, a key light from the top-left, a hard cast shadow to the lower-right and a selective `#0b0d1a` outline.
- Colour ramps come from `assets/palettes/units.json`: `citadel_iron` and `citadel_brick` (new in b10), `brass_bronze`, `core_amber`, `marking_yellow`, `livery_red`, `livery_ivory`.
- Hull, wreck, scar overlays and the shadow caster use at most 32 colours. Every other sprite uses at most 16.
- Rendered with an oblique lift of 0.45 screen px per model px of height. `block` places each roof on its screen position, so sim sockets stay exact while walls hang south.
- A masonry pass (from the recorded footprints) lays ashlar joints on the lit brick decks and brick courses on brick wall faces. It never draws inside cast shadows. Decks get lighter with height: outworks one tone down, upper keep terrace one tone up.

Sim sockets (read-only, `src/content/classic/bosses/c10MegaFortress.ts`):
- core: (0,36)
- quad (the main gun): (30,-36)
- bastions: (±58,62) and (±58,-54)

Core attacks leave the origin, which is where the furnace grate sits, at the foot of the keep's front wall. The test checks these sockets against both the sim definition and the generator's `SOCKETS`.

## Legacy mapping (all 17 `CLASSIC_C10_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c10_hull` | `v8b_c10_hull` | 280×252, anchor (140,132). Outworks reach past both screen edges. |
| `boss_c10_hull_scar_1..3` | `v8b_c10_dmg_1..3` | Full-size overlays holding only the changed pixels; tiers are cumulative. Tier 1: front wall breached, shell holes. Tier 2: right outworks and searchlight tower collapsed, left stack toppled, soot. Tier 3: left works and right stack down, upper keep tier's shoulders fallen in, the keep cracked to the core pit with a glowing fissure. |
| `boss_c10_hulk_split` | `v8b_c10_wreck` | The burnt-out shell: the crown fallen in as a rubble mound, burning pits at the bastions, keep and core. Drawn whole (`hulkWhole`). |
| `boss_c10_quad` | `v8b_c10_main_d00..d15` | One colossal siege cannon in a round gunhouse, as a 16-direction set (`dirSets`: d00 north, clockwise, d08 south). In v8 it aims at the player instead of spinning. |
| `boss_c10_bastion_f`, `_r` | `v8b_c10_gun_d00..d15` | A casemate with three long parallel barrels (the sim's 3-way fan). One 16-direction set serves all four bastions. |
| `boss_c10_turret_wreck`, `_1` | `v8b_c10_gun_wreck_0`, `_1` | Blown-open gun wells with buckled plates and a barrel stub. |
| `boss_c10_core_locked` | `v8b_c10_core_locked` | A six-blade camera iris swirled shut in a brass collar, with furnace light at the hub. |
| `boss_c10_core_bay` / `_exposed` | `v8b_c10_core_bay` / `_exposed` | A white-hot crucible in the furnace pit, clamped by four iron lugs. The exposed state has the bigger white-hot centre. |
| `boss_c10_shutter_left`, `_right` | `v8b_c10_shutter_l`, `_r` | Ribbed blast leaves with hazard-striped sealing edges. 20 px wide, so they meet over the pit (`pocketHalfWPx` 20). |
| `boss_c10_thruster_0`, `_1` | `v8b_c10_vent_0`, `_1` | Furnace-grate flicker. The v8 rig drops the legacy quad-bound thruster layer, and the overlay draws these at the grate. |

## Rig-only and overlay-only sprites

- `v8b_c10_main_wreck`: the wreck for the main-gun part in the v8 rig. A slumped gunhouse with one barrel snapped and lying askew.
- `v8b_c10_shadow_tall`: a shadow-only caster (the front bastions and corner turrets) for the longer ground shadow (`shadowParts`). It is never drawn itself.
- Drawn by `v8C10Overlay` in `src/render/bossVisualsClassic/c10MegaFortress.ts`:
  - **Searchlights:** `v8b_c10_beam_00..12` (cones from -48° to +48°, 0° = straight down) and `v8b_c10_pool`. During the entrance the cones sweep, then converge and lock on the player. In battle they wander round the player. Each tower's light dies when its tower collapses.
  - **Gun galleries:** `v8b_c10_gallery_shut` plates grind open during the entrance.
  - **Furnace glows (additive):** `v8b_c10_glow_slot|trench|core|amber|red|lamp|fissure`.
  - **Smoke and fire:** `v8b_c10_smoke_0..5`, `soot_0..5`, `bigsoot_0..5`, `fire_0..3`, `bigfire_0..3`, `spark_0..2`. Stacks smoke grey, then black once damaged. Fallen stacks burn at the stump.
  - **Falling masonry:** `v8b_c10_masonry_0..3` and `dust_0..3`, from the breaches and shattered works, more of it every tier.
  - **Alarm beacons:** `v8b_c10_lamp_red_on|amber_on|off`. Slow at first, fast during the entrance and from tier 2.

## Renderer contract

- The `overlay` and `hulkWhole` hooks are used as in b3 (Stage 3), only behind `isV8ArtEnabled()`.
- **v0.8 b10 addition:** `BossOverlayState.targetDx/targetDy` (optional) give the offset from the boss origin to the nearest drawn pilot. `drawBoss` sets them only for specs with an overlay, from the same `nearestPlayer` query the part aiming uses.
- With the flag off, every getter returns the legacy data unchanged (see `tests/render/c10BossArtBible.test.ts` and `tests/render/classicBossVisuals.test.ts`).
