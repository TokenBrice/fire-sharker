# `assets/sprites/core-s3-boss/`: Core Sector 3 boss `boss_s3_rail_fortress` (v0.8 k3, Track L)

An infernal foundry war-engine: a massive armoured smelter-locomotive in near-black iron and rust, driving north up the
rails while the ground scrolls under it. Its nose faces the player: a ram plough with a glowing firebox grille and
two headlamps, then a rust-banded boiler. The great furnace hearth sits amidships. It is the core, and its two
half-moon hatch leaves slide open to expose the molten crucible inside. Around the hearth stand four turret barbettes:
single-barrel howitzers forward and roof-launch rocket racks aft. At the north end is the smelter block, carrying two
open molten crucibles and two stacks. Steam cylinders sit at the front corners. Outboard, the driving wheels, rods and
crossheads roll with the ground, and two slag chutes pour molten slag over the flanks.

Built by `node tools/spritegen/buildCoreS3Boss.ts` from `tools/spritegen/units/bossS3/`:

| Source | Contents |
|---|---|
| `hull.ts` | Frame, deck, boiler, ram, barbettes, furnace hearth, smelter, crucibles, stacks, chutes, decals; sockets and the geometry constants the rig mirrors; the rejected study B |
| `parts.ts` | Howitzer and rocket rack (9 directions each), shutter hood, turret pits, core states (locked hatch / bay / exposed crucible), hatch leaves, drive wheels + motion (8 frames per side) |
| `damage.ts` | Furnace rim light, damage tiers 1–3 (holes, cracks, cracked crucibles spilling slag), the derailed burst-boiler wreck |
| `fx.ts` | Furnace, vent and eye glows, embers, slag pour, slag drops, the wreck's slag pool, plus smoke, soot, fire, steam and sparks reused from the Stage 4 painters |
| `floor.ts`, `lib.ts` | The foundry-floor evidence backdrop; materials and helpers (shared with the c3/c4 libs) |

Pack-wide properties:
- Every sprite uses `pixelScale: 1`, a key light from the top-left, hard cast shadows to the lower-right and a selective `#0b0d1a` outline. Furnace light adds warm rims on edges that face a glow source.
- Ramps from `assets/palettes/units.json`:
  - Machine: `foundry_iron` (new k3 ramp), `rust`, `core_amber`, `brass_bronze`, `crane_plate`, `dark_metal`. Together these stay at 32 colours or fewer.
  - FX also draw on the smoke and steam ramps.
- Colour limits:
  - The hull, the wreck and the scar overlays use at most 32 colours. Every other sprite uses at most 16.
  - Opaque pixels only. `tall_sil` is a solid silhouette that the rig draws at 70 % as the long shadow of the tall works.
- Oblique lift is 0.4 screen px per model px of height. Every roof is placed by its screen position, so parts land on their sim sockets.

Sim sockets (read-only, `src/content/bosses.ts`): core (0,0) r20 · turrets fl (-28,20) · fr (28,20) · rl (-28,-20) · rr (28,-20), r12.
`tests/render/coreS3BossArtBible.test.ts` checks them against the sim, the rig and the generator.

## Legacy mapping (all 20 `boss_s3_*` ids of `SECTOR_3_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_s3_hull` | `v8b_cs3_hull` | 196×190 frame, anchor = boss origin |
| `boss_s3_hull_scar_1..3` | `v8b_cs3_dmg_1..3` | full-size cumulative overlays (one layer at 0,0 in the v0.8 rig) |
| `boss_s3_hulk_split` | `v8b_cs3_wreck` | drawn whole (`hulkWhole`): slewed, west side dropped off the rails, boiler burst, stacks toppled |
| `boss_s3_core_locked` / `_bay` / `_exposed` | `v8b_cs3_core_locked` / `_bay` / `_exposed` | hatch, open hearth, raised molten crucible |
| `boss_s3_shutter_left` / `_right` | `v8b_cs3_door_l` / `_r` | half-moon hatch leaves, sliding into the hearth rim (shutter pocket 18, retract 0.94) |
| `boss_s3_turret_fl` / `_fr` | dirSet `v8b_cs3_cannon` ×9 | `d04` = south; runtime traverse ±90° and recoil |
| `boss_s3_turret_rl` / `_rr` | dirSet `v8b_cs3_rack` ×9 | `d04` = south |
| `boss_s3_turret_wreck` / `_1` | `v8b_cs3_pit_0` / `_1` | burning open barbettes |
| `boss_s3_bogie_0..3` | `v8b_cs3_drive_l_0` / `_2` / `_4` / `_6` | the v0.8 rig draws all 8 frames of both sides (`drive_l_*`, `drive_r_*`) from the overlay; the legacy bogie layers are off |

## Rig-only sprites (overlay, `src/render/bossVisualsCore/s3FoundryEngine.ts`)

| Sprite | Use |
|---|---|
| `v8b_cs3_drive_l_0..7`, `v8b_cs3_drive_r_0..7` | wheels, coupling and main rods, crossheads; frame advances every 2π·11.5/8 ticks so they roll without slipping at the 1 px/tick ground speed |
| `v8b_cs3_hood` | armoured clamshell over a live turret whose blast shutter is shut (`overlayDrawsShutteredParts`) |
| `v8b_cs3_tall_sil` | long shadow of the stacks, crucibles and smelter |
| `v8b_cs3_pour_0..3`, `v8b_cs3_drop_0..3` | slag pouring off the chutes; drops cooling on the track astern |
| `v8b_cs3_glow_vent` / `_eye` / `_furnace`, `v8b_cs3_glow_amber`, `v8b_cs3_ember_0..2` | furnace pulse, headlamps, crucible glow, embers (additive) |
| `v8b_cs3_smoke_*`, `_soot_*`, `_bigsmoke_*`, `_bigsoot_*`, `_fire_*`, `_bigfire_*`, `_steam_*`, `_spark_*` | stack smoke, damage fires by tier, cylinder steam (phase 2+), rail sparks while the engine changes track |
| `v8b_cs3_slagpool` | the molten pool the wreck lies in |

## W2A Boss Rig v2 parts (`pl_sources/`, `v8CoreS3Overlay`)

Native 1× PixelLab (`/generate-image-v2`) sprites, curated by `tools/artgen/pixellab_w2a_boss_s1_s3.mjs`
(lane W2A). The committed 1× sources live in `pl_sources/<id>.png`: binary alpha, snapped to this pack's existing
machine palette, at most 16 colours, selective SE outline and zero orphans. The builder loads them deterministically
(`PL_PARTS`), and `apply_nb3_boss.mjs` then re-composites the untouched `nb3_sources/` overlays. Rebuild with
`node tools/artgen/pixellab_w2a_boss_s1_s3.mjs --build` and verify with `--check`. The overlay draws every part
unscaled (only rotation is allowed); no fractional `scaleX` / `scaleY` remains on these rig pieces.

| Sprite | Size, anchor | Use |
|---|---|---|
| `v8b_cs3_car_slag` | 46×26, (23,13) | Slag mortar wagon (`turret_fr`) railcar hull under its turret at the live car offset, `under` + `shadow`. Art runs east-west and turns with the rail, folded into (−90°, 90°] so the NW key light holds. |
| `v8b_cs3_car_slag_wreck` | 46×26, (23,13) | Burst slag tanker at `lastPartOffset` (lying square to the track). |
| `v8b_cs3_car_rail` | 46×26, (23,13) | Railgun car (`turret_rl`) flatcar hull; the lead flak prow (`turret_fl`) rides the same armoured flatcar. |
| `v8b_cs3_car_rail_wreck` | 46×26, (23,13) | Flatcar wreck (railgun car and lead prow). |
| `v8b_cs3_car_crane` | 46×26, (23,13) | Caboose junction coupler (`turret_rr`, the interceptor launcher) drone crane car hull. |
| `v8b_cs3_car_crane_wreck` | 46×26, (23,13) | Crane car wreck. |
| `v8b_cs3_coupler` | 24×16, (12,8) | Live armoured knuckle coupler on the drawbar just past the car's buffer beam, turned to the link (replaces the 0.72×0.55 `glow_vent` spark-rail nodes; the embers stay). |
| `v8b_cs3_coupler_snapped` | 24×16, (12,8) | Snapped drawbar on an uncoupled runaway car (toward its lost anchor) and beside every car wreck. |

Flag off (`?v8art=1` absent), the spec's art fields resolve to the legacy values. Boss pixels are then byte-identical:
the k3 captures `full` and `full-b` match the pre-change set exactly.
