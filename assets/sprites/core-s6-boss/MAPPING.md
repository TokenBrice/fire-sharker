# `assets/sprites/core-s6-boss/`: Core Stage 6 final boss `boss_s6_otakebi` (v0.8 k6, Track L)

"Otakebi", the Sky Citadel's flagship: a colossal sky dreadnought seen from far above, bow down-screen toward the
player. A long armoured keel with a brass ram beak, an armoured glove carrying the four gilded wing batteries, twin
enormous black engine booms with crimson bands and brass intake lips, swept outer wings with wingtip booster pods, and
a towering stepped citadel with gilded eave horns and a glazed bridge. Regal navy-black with brass and crimson trim.
Span 254 px at rest (hull 204×172 plus the outer wings), narrower in jet mode. Built by
`node tools/spritegen/buildCoreS6Boss.ts`, then `node tools/artgen/bosses/apply_nb3_boss.mjs core-s6-boss` (mandatory: a
plain build drops the `nb3_sources/` art), from `tools/spritegen/units/bossS6/`:

| Source | Contents |
|---|---|
| `ship.ts` | Keel, glove, booms (nacelles), citadel, outer wings at every sweep frame, booster pods, sockets, machinery positions |
| `parts.ts` | Front triple cannons and rear rail lances (16 directions each), wrecks, plasma pylons and wrecks, hatch leaves, core states, shutter leaves |
| `damage.ts` | Cumulative damage overlays (torn armour, glowing internals, the citadel fissure), the burning centre hull and the three falling sections |
| `fx.ts` | Engine flames (cruise, jet afterburner, booster, sputtering), smoke, soot, fire, sparks, contrails, cloud puffs, debris, lamps and glows; the flying shadow offset |
| `lib.ts`, `sky.ts` | Materials, per-component oblique lift and turns; the sky-and-cumulus evidence backdrop |

Pack-wide properties:
- `pixelScale: 1`, layer `L3_AirUnits`, key light top-left, hard cast shadows to the lower-right, selective `#0b0d1a` outline.
- Ramps (assets/palettes/units.json, no new ramps): `navy_hull` (armour plating: darkest on the broad glove, lighter
  on the glacis and citadel roofs), `citadel_iron` (near-black nacelles, citadel walls, barrels, bare-metal tear lips),
  `brass_bronze` (gilded turret roofs, trims, eave horns, crown), `livery_red` (bands, tips, missile cells), `glass`
  (bridge glazing, rail-lance coils), `core_amber` (core furnace, glowing internals). FX add `marking_yellow`,
  `livery_ivory`, `canvas_cream`, `crane_gunmetal`, `dark_metal`, `pickup_emerald`.
- The whole machine (structure + damage + parts) uses 27 colours (cap 32); every non-boss-size sprite at most 16.
- Oblique lift 0.34 px per model px, applied per component by its roof height so roofs sit on the sim sockets.

Sim sockets (read-only, `src/content/bosses.ts`): core (0,0); front batteries (±52,16); rear batteries (±50,-18);
phase-2 pylons (±26,6). The test checks them against both the sim definition and the generator's `SOCKETS`.

## Legacy mapping (all 22 legacy Core S6 boss sprite ids)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_s6_hull` | `v8b_s6_hull` | 204×172: keel, glove, booms, citadel. Its silhouette (plus the wing frames) is the shadow on the cloud deck. |
| `boss_s6_hull_scar_1..3` | `v8b_s6_dmg_1..3` | Full-size overlays holding only changed pixels; cumulative. Jagged torn plates (bright peeled lip on the lit rim, shadowed near wall, lit far wall) with soot streaked aft in columns; from tier 2 a hot amber heart with ribs across it in silhouette; tier 3 the citadel splits along a white-hot fissure. |
| `boss_s6_thruster_0..3` | `v8b_s6_flame_cruise_0..3` | Blue-white cruise cones. The rig drops the legacy thruster layers; the overlay draws every flame. |
| `boss_s6_wing_fl`, `boss_s6_wing_fr` | `v8b_s6_gunf_d00..d15` | Front heavy triple cannon: gilded house, crimson band, three thick barrels (`dirSets`, d08 south). |
| `boss_s6_wing_rl`, `boss_s6_wing_rr` | `v8b_s6_gunr_d00..d15` | Rear rail lance: gilded house, armoured lance with a glowing coil channel (`dirSets`). |
| `boss_s6_pylon_l`, `_r` | `v8b_s6_pylon_l`, `_r` | Armoured masts with three handed brass vanes and a hot emitter orb. |
| `boss_s6_turret_wreck`, `_1` | `v8b_s6_gun_wreck_0`, `_1` | Barbette with one big torn bite, glowing well, a snapped barrel lying askew plus a stub, a scrap of the gilded house. |
| `boss_s6_core_locked` / `_bay` / `_exposed` | `v8b_s6_core_locked` / `_bay` / `_exposed` | Shut layered shutters on a white-hot seam; the furnace well with the core in brass clamps; the core blazing. |
| `boss_s6_shutter_left`, `_right` | `v8b_s6_shutter_l`, `_r` | Two-layer navy leaves with crimson edges and brass bolts. |
| `boss_s6_hulk_split` | `v8b_s6_wreck` | 150×172 burning centre hull (both booms and the citadel crown torn away; the stump a glowing crater where the keep was wrenched out). Drawn whole (`hulkWhole`); its shadow is the twin `v8b_s6_wreck_sh`. |

## Overlay-only sprites (`v8S6Overlay` in `src/render/bossVisualsCore/s6Otakebi.ts`)

| Sprites | Use |
|---|---|
| `v8b_s6_wing_l_0..3`, `v8b_s6_wing_r_0..3` | Outer wings (with booster pods) at each sweep frame, anchored on the pivot; drawn under the hull and as shadows. |
| `v8b_s6_flame_jet_0..3`, `_pod_0..3`, `_sick_0..3` | Jet-mode afterburners (white core, shock diamonds), wingtip booster jets, failing engines coughing. |
| `v8b_s6_pylon_wreck_l`, `_r` | Dead pylons (the v8 part specs point at them). |
| `v8b_s6_hatch_l`, `_r` | Pylon deck hatch leaves sliding open at the start of phase 2. |
| `v8b_s6_piece_booml_0..3`, `_boomr_0..3`, `_crown_0..3` | Falling sections in tumble frames (also drawn as their own closing shadows). |
| `v8b_s6_smoke_*`, `_soot_*`, `_bigsoot_*`, `_fire_*`, `_bigfire_*`, `_spark_*`, `_debris_*` | Engine failures, torn armour, battery wrecks, death throes. |
| `v8b_s6_trail_0..3`, `v8b_s6_cloud_0..3` | Wingtip contrails; the cloud bank it breaks through on entry and the cloud deck that swallows the falling wreck. |
| `v8b_s6_lamp_*`, `v8b_s6_glow_*` | Port/starboard pod lamps, citadel beacon, bow light; nozzle, fire, pylon and core glows. |
