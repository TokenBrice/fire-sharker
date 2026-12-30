# `assets/sprites/c6-boss/`: Classic Stage 6 boss `boss_c6_super_bomber` (v0.8 b6, Track L)

A gigantic six-engine super bomber seen from far above, nose down-screen toward the player. It fills almost the whole
270 px field (wingspan 262 px). Built by `node tools/spritegen/buildC6Boss.ts`, then
`node tools/artgen/bosses/apply_nb3_boss.mjs c6-boss` (mandatory: a plain build drops the `nb3_sources/` art), from
`tools/spritegen/units/bossC6/`:

| Source | Contents |
|---|---|
| `airframe.ts` | Wing planform and roof profile, fuselage, tail, nacelles, part collars, panel-break bevels, sockets, prop positions |
| `parts.ts` | Wing guns (9 directions), gun wrecks, core hatch states and leaves, dorsal turrets (16 directions), bomb-bay frames, props |
| `damage.ts` | Cumulative damage overlays, the burning centre section and the three falling sections |
| `fx.ts` | Smoke, soot, fire, sparks, vapour trails, impact bursts, debris, lamps and glows; the flying shadow offset |
| `lib.ts`, `sand.ts` | Materials and per-component oblique lift; the golden-dune evidence backdrop |

Pack-wide properties:
- `pixelScale: 1`, layer `L3_AirUnits`, key light top-left, hard cast shadows to the lower-right, selective `#0b0d1a` outline.
- Ramps (assets/palettes/units.json, no new ramps): `navy_hull` (upper surfaces), `naval_steel` (polished leading edges),
  `livery_ivory` (white bands, gun cupolas), `livery_red` (bands, cowl rings, tips), `glass`, `dark_metal`, `core_amber`,
  `marking_yellow` (prop tips), `pickup_emerald` (starboard lamp), `crane_gunmetal` and `scout_amber` (smoke, sand plume).
  No tan, sand or khaki ramps on the aircraft (the desert is golden).
- The whole machine (structure + damage + parts) uses at most 32 colours; every non-boss-size sprite at most 16.
- Oblique lift 0.3 px per model px, applied per component by its roof height so roofs sit on the sim sockets.

Sim sockets (read-only, `src/content/classic/bosses/c6SuperBomber.ts`): core (0,10); outer leading-edge guns (±84,14);
inner trailing-edge guns (±48,-16). The test checks them against both the sim definition and the generator's `SOCKETS`.

## Legacy mapping (all 16 `CLASSIC_C6_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c6_hull` | `v8b_c6_hull` | 272×196. Navy wing with a lit aft plane, steel leading edges, white bands and red tips; glazed nose; six nacelles with red cowl rings; tail with red tips. Its silhouette is also the ground shadow. |
| `boss_c6_hull_scar_1..3` | `v8b_c6_dmg_1..3` | Full-size overlays holding only changed pixels; cumulative. Holed panels with bare-metal lips and soot streaked aft; tier 2+ torn ailerons; tier 3 holes glow. |
| `boss_c6_thruster_0`, `_1` | `v8b_c6_trail_0`, `_1` | Wingtip vapour trails. The rig drops the legacy thruster layers; the overlay animates `trail_0..3`. |
| `boss_c6_wing_gun_f` | `v8b_c6_gunf_d00..d08` | Outer rotary cannon, pale cupola with a red band (`dirSets`, d04 south). |
| `boss_c6_wing_gun_r` | `v8b_c6_gunr_d00..d08` | Inner twin cannon (`dirSets`). |
| `boss_c6_turret_wreck`, `_1` | `v8b_c6_gun_wreck_0`, `_1` | Torn collar, burning well, bent barrel stubs. |
| `boss_c6_core_locked` / `_bay` / `_exposed` | `v8b_c6_core_locked` / `_bay` / `_exposed` | Armoured dorsal hatch over the bomb-bay reactor, amber slits; open amber reactor. |
| `boss_c6_shutter_left`, `_right` | `v8b_c6_shutter_l`, `_r` | Sliding navy leaves with red rims. |
| `boss_c6_hulk_split` | `v8b_c6_wreck` | 132×160 burning centre section (fuselage, wing roots, inner nacelles) with ragged breaks. Drawn whole (`hulkWhole`); its shadow is the twin `v8b_c6_wreck_sh`. |

## Overlay-only sprites (`v8C6Overlay` in `src/render/bossVisualsClassic/c6SuperBomber.ts`)

- **Flight:** `prop_{l,m,s}_0..3` spinning discs, `prop_{l,m,s}_x` feathered blades, `propsh_{l,m,s}` faint prop shadows,
  `trail_0..3`, `dorsal_d00..d15` (two dorsal turrets, slow traverse), `bay_1`, `bay_2` (bomb bay open in phase 2).
- **Damage:** `smoke_0..5`, `soot_0..5`, `bigsoot_0..5` (smoke trails streaming aft, up-screen), `fire_0..3`, `bigfire_0..3`.
- **Break-up:** `piece_{wingl,wingr,tail}_0..3` tumble frames (also drawn as their own closing shadows), `impact_0..5`,
  `spark_0..2`, `debris_0..3`.
- **Lamps and glows:** `lamp_red_on|green_on|white_on|off`, `glow_red|green|lamp|amber|core` (additive).

## Renderer contract

Uses the existing `overlay` hook and `hulkWhole` flag (no renderer changes). The rig sets
`shadowParts: []` and draws the ground shadow itself on the `shadow` layer at (28,54) ± a 1-2 px altitude breathing, so it
can close in as the wreck falls.
