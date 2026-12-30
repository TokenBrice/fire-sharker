# `assets/sprites/core-s5-boss/`: Core Sector 5 boss `boss_s5_cryo_carrier` (v0.8 k5, Track L)

The Cryo-Carrier is a huge arctic crawler-carrier that breaks ice as it goes. It is seen from above, driving north
(bow up), so its vapour and snow spray trail back toward the player. It has:
- a long armoured gunmetal hull with ice-white plates on two wide snow tracks;
- a signal-orange ice-plough blade at the bow;
- a flat upper launch deck with two catapult lanes and bay hatches, aligned with the spawn points;
- a cryo-reactor core in the middle of the deck, behind sliding shutters. The cold cyan-white glow appears only here,
  except for the bridge glazing;
- coolant tanks along both flanks;
- a starboard bridge island with a funnel and radar mast;
- port vent stacks that blast white vapour;
- two heavy twin cannons forward and two fat mortars aft;
- frost on the lit edges.

The rest of the hull uses dark gunmetal, black iron, ice-white plates and signal orange (no `ace_navy`).
The wreck is the scorched hull, broken in two across the waist, sinking into cracked ice.

Built by `node tools/spritegen/buildCoreS5Boss.ts` from `tools/spritegen/units/bossS5/`. The build is deterministic and
blends in the committed `nb3_sources/` overlays itself, so it needs no separate `apply_nb3_boss.mjs` step. Known drift: a
rebuild (and `--check`) currently differs from the committed sheet in `v8b_s5_shadow` only, so do not commit a rebuild.
Pass `--studies <dir>` to write the A/B silhouette studies, or `--sheet <dir>` to write the state contact sheets over snow.

| Source | Contents |
|---|---|
| `hull.ts` | Hull, tracks, plough, deck and island geometry. Also the sim sockets (`SOCKETS`), the runtime geometry (`GEO`) and the rejected study B (`sledgeMesh`) |
| `parts.ts` | Twin cannon and mortar (16 directions), cryo pylon with the hand-stamped frost spike, reactor core, shutters, part wrecks |
| `damage.ts` | Damage spots and tank ruptures for tiers 1–3, the broken-hull wreck |
| `fx.ts` | Bay doors, track spray, vapour billows, coolant jets, ice hole, cracks, sink frames, fire, smoke, bursts, sparks, lamps, glows |
| `lib.ts`, `snow.ts` | Shared helpers and materials, and the evidence snowfield with its crevasse |

Pack-wide properties:
- Every sprite uses `pixelScale: 1`, a key light from the top-left, hard cast shadows to the lower-right and a selective `#0b0d1a` outline.
- Rendered with an oblique lift of 0.4, so roofs land on their sim sockets.
- Colour ramps come from `assets/palettes/units.json`. Machine: `crane_gunmetal`, `citadel_iron`, `cryo_frost`,
  `livery_orange`, `livery_ivory`, `marking_yellow`, `core_amber`, `glass`, plus `foundry_iron` in the wreck. Effects,
  lamps and the shadow also use `dark_metal`, `cryo_ice`, `livery_red`, `scout_amber` and `navy_hull`. No new ramps.
- The hull, its damage overlays and the tracks share at most 32 colours. Parts use at most 16. All pixels are opaque.

Sim sockets (read-only, `src/content/bosses.ts`, in px):
- core (0,0) r16;
- turrets: fl/fr (±34,+18) and rl/rr (±34,−18), r11;
- pylons (±18,−22) r9.

Sector 5 has a central crevasse at x 112..158. The tracks sit at x ±87, so they straddle it at every waypoint.

## Legacy mapping (`replaces`)

| Legacy id | v0.8 sprite | Size |
|---|---|---|
| boss_s5_hull | v8b_s5_hull | 224×180 |
| boss_s5_hull_scar_1..3 | v8b_s5_dmg_1..3 (full-size changed-pixel overlays) | 224×180 |
| boss_s5_treads_0..3 | v8b_s5_track_l_0..3 (v8b_s5_track_r_* drawn by the overlay) | 29×116 |
| boss_s5_turret_fl / _fr | dirSet v8b_s5_gun_d00..d15 (d08 = south); at runtime these parts are drawn as frost mirrors (see below) | 52×52 |
| boss_s5_turret_rl / _rr | dirSet v8b_s5_mortar_d00..d15 | 40×40 |
| boss_s5_turret_wreck / _1 | v8b_s5_turret_wreck_0 / _1 | 34×34 |
| boss_s5_pylon_l / _r | v8b_s5_pylon_l / _r | 28×40 |
| boss_s5_core_locked / _bay / _exposed | v8b_s5_core_locked / _bay / _exposed | 38×38 |
| boss_s5_shutter_left / _right | v8b_s5_shutter_l / _r | 18×32 |
| boss_s5_hulk_split | v8b_s5_wreck (whole broken hull) | 234×196 |

This covers all 22 legacy ids that `bakeBossS5Sprites2x` produces. The rig is
`src/render/bossVisualsCore/s5CryoCarrier.ts`. It uses `v8b_s5_pylon_wreck` for dead pylons.

## Overlay-only sprites

These are drawn by `v8S5Overlay`, are render-only and are never read by the sim:
- `v8b_s5_shadow`, `v8b_s5_track_r_0..3`;
- `bay_0..3`: doors cycling shut, open, shut, with the two bays half a cycle apart;
- `spray_0..5`, `vapour_0..5`, `jet_e/jet_w_0..3`;
- `fire/bigfire_0..3`, `smoke/soot/bigsoot_0..5`, `burst_0..5`, `spark_0..2`;
- `crack_0..3`, `icehole`, `sink_0..3`;
- `glow_core/pylon/amber/red/lamp`, `lamp_red/white/amber/off`.

## Boss Rig v2 parts (PixelLab W2B, `pl_sources/`)

Six native-1× sprites replace two stand-ins: the three orbiting frost mirrors had been drawn as cannons and cyan-tinted
shutter leaves at `scaleX 0.68`, and the Cryo-Pump had reused `pylon_l`. They come from PixelLab `generate-image-v2`
(style image: the NB3 hull; damaged and active frames also use the curated intact sprite as a reference image). They are
cleaned and committed as `pl_sources/<id>.png` by `node tools/artgen/pixellab_w2b_boss_s4_s5.mjs` (`--generate` is
online and costs credits; `--curate`, `--build` and `--check` are offline and deterministic). The builder packs them on
their own shelf below the existing sprites, so no existing rectangle moves, and `apply_nb3_boss.mjs` still restores
every `nb3_sources/` sprite exactly. They use no `glass` colour.

| Sprite | Size | Anchor | Drawn |
|---|---|---|---|
| `v8b_s5_mirror` | 28×28 | centre | Overlay, at each live mirror (`turret_fl/fr/rl`) on its orbit, unrotated, flashing with the part. |
| `v8b_s5_mirror_cracked` | 28×28 | centre | The same frame once the mirror is below 50 % HP (`V8_S5_MIRROR_CRACK_HP`). |
| `v8b_s5_mirror_wreck` | 26×25 | centre | The mirror parts' `wreckedSpriteId`, at the last offset until the pump regrows the mirror. |
| `v8b_s5_pump` | 30×31 | centre | Overlay, at the live Cryo-Pump (`pylon_l`) on its wing rail, flashing with the part. |
| `v8b_s5_pump_active` | 28×30 | centre | The same pump, venting, while any mirror is down and regrowing. |
| `v8b_s5_pump_wreck` | 26×25 | centre | `pylon_l`'s `wreckedSpriteId`. |

In the spec, the mirrors and the pump carry the non-atlas `liveSpriteId` `v8b_s5_part_overlay` (`V8_S5_OVERLAY_PART`),
so the renderer's static part pass skips them. The counter-lance (`turret_rr`) keeps its aiming mortar frames and the
Blizzard Turbine (`pylon_r`) keeps `v8b_s5_pylon_r` / `v8b_s5_pylon_wreck`.

The QA gate is `tests/render/coreS5BossArtBible.test.ts`. It pins the SHA-256 hashes of the sheet and the manifest.
