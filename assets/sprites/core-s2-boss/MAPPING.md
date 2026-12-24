# `assets/sprites/core-s2-boss/`: Core Sector 2 boss `boss_s2_dreadnought` (v0.8 k2, Track L)

The "S-2 Dreadnought" of the Azure Armada, rebuilt as a brutal armoured sea fortress / monitor seen from above: a wide,
low, hard-chamfered armoured raft (212 px wide with its outriggers, 128 px long) holding station bow-up against the
scrolling sea, its wake trailing toward the player. Built by `node tools/spritegen/buildCoreS2Boss.ts` from
`tools/spritegen/units/bossS2/`:

| Source | Contents |
|---|---|
| `hull.ts` | Hull geometry (raft, armour belt, walkway skirt, raised deck, breakwater, barbettes, battery plinths, white citadel, conning tower, uptakes, outrigger pontoons on truss arms), deck decals, sockets |
| `parts.ts` | Twin turrets, missile batteries and hatch doors, core, shutters, turret and battery wrecks, secondaries, radar |
| `damage.ts` | Scar overlays (holes, scorch, tier-3 flooding) and the broken, sinking wreck |
| `fx.ts` | Wash frames (bow wave, side wash, twin-screw and pontoon wakes); smoke, fire, oil, debris, lamps and glows reuse the C3 painters |
| `lib.ts`, `sea.ts` | Materials, shared helpers (from `bossC3/lib.ts`) and evidence seas (legacy saturated blue, new dark woven) |

Pack-wide properties:
- `pixelScale: 1`, key light top-left, hard cast shadows lower-right, selective `#0b0d1a` outline.
- Existing ramps only (`assets/palettes/units.json` is not edited): `heavy_slate` (light armour deck), `navy_hull`
  (dark steel-blue belt, gun-houses, barrels), `ship_upper_pale` (white citadel, pontoons, roofs), `ship_boot_red`
  (red-oxide waterline), `marking_yellow` (signal markings), `dark_metal`, `core_amber`, plus `ship_foam` and `ace_navy`
  for water, foam and submerged plating.
- Hull, wreck and scar overlays at most 32 colours, the whole machine (structure + damage) 32; every other sprite <= 16.
- Oblique lift 0.4 screen px per model px of height; roofs are placed by screen position, so sockets are exact.

Sim sockets (read-only, `src/content/bosses.ts`): core (0,0) · twin turrets fl/fr (±36,18), rl/rr (±38,-16) ·
missile batteries aa_l/aa_r (±18,-22). The test pins them against both the sim and the generator's `SOCKETS`.

## Legacy mapping (all 22 ids of `bakeBossS2Sprites2x`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_s2_hull` | `v8b_cs2_hull` | 212×128. Also the water-shadow silhouette (rig `V8_CS2_HULL_SHADOW = (13, 14)` with `alphaScale: 0.68`; rotated broadside `0.58` and detached stern `0.55`). |
| `boss_s2_hull_scar_1..3` | `v8b_cs2_dmg_1..3` | Full-size, changed pixels only, cumulative. 1: shell holes. 2: burnt plating and soot. 3: glowing pits, the stern quarterdeck and port pontoon awash (flooding). |
| `boss_s2_wake_0..3` | `v8b_cs2_wash_0..3` | 250×330 wash; the overlay animates `wash_0..7` on the `under` layer and the rig drops the legacy wake strips. |
| `boss_s2_turret_fl/fr/rl/rr` | `v8b_cs2_turret_d00..d08` | One 9-direction twin-gun turret set for all four sockets (`dirSets`: d00 west, d04 south, d08 east). The renderer adds recoil. |
| `boss_s2_aa_l`, `_r` | `v8b_cs2_battery_l`, `_r` | Fixed six-cell missile batteries (the v8 rig sets `aimsAtPlayer: false`); doors are overlay frames. |
| `boss_s2_turret_wreck`, `_1` | `v8b_cs2_turret_wreck_0`, `_1` | Open turret pits with twisted barrels. Batteries use `v8b_cs2_battery_wreck` (v8 rig `wreckedSpriteId`). |
| `boss_s2_core_locked` / `_bay` / `_exposed` | `v8b_cs2_core_locked` / `_bay` / `_exposed` | Reactor well in the citadel roof: armoured leaves with a yellow hazard lip and glowing slits; open reactor head (orange, not the legacy cyan, so it never blends with the pilot's aqua shots). |
| `boss_s2_shutter_left`, `_right` | `v8b_cs2_shutter_l`, `_r` | 14×24 sliding leaves (pocket ±14). |
| `boss_s2_hulk_split` | `v8b_cs2_wreck` | 236×160. The raft broken across behind the citadel: bow half afloat and listing, stern half and the torn-off port pontoon going under. Drawn whole (`hulkWhole`). |

## Overlay-only sprites (`v8CoreS2Overlay`, `src/render/bossVisualsCore/coreS2Fortress.ts`)

- Machinery: `wash_4..7`, `radar_0..7` (mast radar), `sec_d00..d08` (four secondary mounts on the sponsons and
  pontoons, slow render-only traverse), `doors_1|2` (missile hatch doors cracking and swinging open, missile noses up).
- Smoke and fire: `smoke_0..5`, `soot_0..5`, `bigsmoke_0..5`, `bigsoot_0..5`, `fire_0..3`, `bigfire_0..3`,
  `spark_0..2`, `splash_0..3`.
- Water: `oil_0..2`, `debris_0..3` (trailing aft from tier 2, spreading around the wreck).
- Lamps: `lamp_red_on|white_on|green_on|off`; glows (additive) `glow_red|amber|lamp|core`.

## W2A Boss Rig v2 parts (`pl_sources/`, `v8CoreS2Overlay`)

Native 1× PixelLab (`/generate-image-v2`) sprites, curated by `tools/artgen/pixellab_w2a_boss_s1_s3.mjs`
(lane W2A). The committed 1× sources live in `pl_sources/<id>.png`: binary alpha, snapped to this pack's existing
machine palette, at most 16 colours, selective SE outline and zero orphans. The builder loads them deterministically
(`PL_PARTS`), and `apply_nb3_boss.mjs` then re-composites the untouched `nb3_sources/` overlays. Rebuild with
`node tools/artgen/pixellab_w2a_boss_s1_s3.mjs --build` and verify with `--check`. The overlay draws every part
unscaled (only rotation is allowed); no fractional `scaleX` / `scaleY` remains on these rig pieces.

| Sprite | Size, anchor | Use |
|---|---|---|
| `v8b_cs2_stern` | 104×56, (52,36) | Detached burning stern pontoon at `bodyPose(1)` (Phase 3), `under` + `shadow`, rotated to the body angle; transom north, torn bulkhead south like the flagship's own frame; flashes with the live catapult. Replaces the 0.48×0.44 shrunken `wreck` hull and the 0.9×0.72 `turret_wreck_0`. |
| `v8b_cs2_stern_wreck` | 104×56, (52,36) | The pontoon once every stern hardpoint (`turret_rl/rr`, `aa_l/r`) is down. |
| `v8b_cs2_bulkhead` | 88×24, (44,12) | Sheared bulkhead cap over the split seam at keel (0,−40) while the stern is detached, `over`, rotating with the keel pose, with seam sparks. |
| `v8b_cs2_bow_doors` | 36×16, (18,8) | Bow torpedo-door assembly on the transom deck at keel (0,52), `over`, while she lives; its twin red lamps blink through Phase 1 (`P1_BOW_TORPEDOES`). |

## Wiring

`src/render/bossVisuals.ts` wraps the legacy `BOSS_S2_VISUAL_SPEC` literal in `withCoreS2V8(...)` (marked `k2`). Every
v0.8 difference is a getter on `isV8ArtEnabled()`; with the flag off each getter returns the legacy value, so the
spec, the renderer path and the frames are unchanged.
