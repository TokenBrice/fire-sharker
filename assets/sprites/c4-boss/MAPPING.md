# `assets/sprites/c4-boss/`: Classic Stage 4 boss `boss_c4_rail_dome` (v0.8 b4, Track L)

An armoured railway fortress traversing the chasm east-west on two trestles. Its single dominant mass is a great
segmented dome (lit crown top-left, deep shadow lower-right) on a low gunmetal chassis with red-oxide wing plates and
engine house, hazard-striped buffer beams, two louvred radiator banks on the dome's shoulders, twin rail cannons on the
gun deck, and on the right an outrigger cradle carrying the spur the gun-train car shuttles along.
Built by `node tools/spritegen/buildC4Boss.ts`, then `node tools/artgen/bosses/apply_nb3_boss.mjs c4-boss` (mandatory: a
plain build drops the `nb3_sources/` art), from `tools/spritegen/units/bossC4/`:

| Source | Contents |
|---|---|
| `hull.ts` | Chassis, dome, engine house, cradle and spur, decals, sockets, trestle rows, bogie positions, study B |
| `parts.ts` | Crown (5 opening frames), core states, radiator banks and their wrecks, rail cannons (9 directions), gun car, trucks, car wreck, bogies (8 rolling frames), trestle |
| `damage.ts` | Scar overlays (holes, scorch, dome cracks) and the broken machine (wreck) |
| `fx.ts` | Steam, plus smoke, soot, fire, sparks, lamps and glows reused from the Stage 3 painters; shadow silhouettes |
| `lib.ts`, `gorge.ts` | Materials, the segmented-dome mesh, shared helpers; the rust-gorge evidence backdrop |

Pack-wide properties:
- Every sprite uses `pixelScale: 1`, a key light from the top-left, hard cast shadows to the lower-right and a selective `#0b0d1a` outline.
- Ramps from `assets/palettes/units.json`: `crane_gunmetal`, `crane_plate`, `crane_oxide`, `brass_bronze`, `marking_yellow`, `dark_metal`, `core_amber` (machine, 32 colours or fewer); the trestle adds `teak` and `naval_steel`; FX add `livery_red`, `livery_ivory`, `pickup_emerald`.
- Hull, wreck and scar overlays use at most 32 colours; every other sprite at most 16. Opaque pixels only: the `*_sil` sprites are solid outline-colour silhouettes the rig draws at 45–50 % as ground shadows.
- Oblique lift 0.4 screen px per model px of height; every roof is placed by its screen position, so parts land on their sim sockets.

Sim sockets (read-only, `src/content/classic/bosses/c4RailDome.ts`): core (0,-8) · radiator banks (sim `armor_*`) (±36,-10) ·
rail cannons (±26,44) · gun car (72,8), sliding 0–34 px south. The test checks them against the sim and the generator.

## Legacy mapping (all 21 `CLASSIC_C4_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c4_hull` | `v8b_c4_hull` | 176×168 frame, anchor = boss origin |
| `boss_c4_hull_scar_1..3` | `v8b_c4_dmg_1..3` | full-size cumulative overlays (one layer at 0,0 in the v0.8 rig) |
| `boss_c4_hulk_split` | `v8b_c4_wreck` | drawn whole (`hulkWhole`) |
| `boss_c4_core_locked` / `_bay` / `_exposed` | `v8b_c4_core_locked` / `_bay` / `_exposed` | the reactor rising out of the dome well |
| `boss_c4_shutter_left` / `_right` | `v8b_c4_shutter_l` / `_r` | single petal leaves; the v0.8 rig uses the crown frames instead of sliding shutters |
| `boss_c4_armor_l` / `_r` | `v8b_c4_bank_l` / `_r` | static (`aimsAtPlayer: false`) |
| `boss_c4_cannon_l` / `_r` | dirSet `v8b_c4_cannon` ×9 | `d04` = south; runtime recoil |
| `boss_c4_turret_wreck` / `_1` | `v8b_c4_pit_0` / `_1` | burning open barbettes |
| `boss_c4_gun_car` | `v8b_c4_gun_car` | |
| `boss_c4_gun_car_bogie_0` / `_1` | `v8b_c4_truck_0` / `_1` | animated layer bound to the car |
| `boss_c4_bogie_0` / `_1` | `v8b_c4_bogie_0` / `_1` | frames 0–7 roll with the boss x in the overlay |

Rig-only sprites: `v8b_c4_crown_0..4`, `v8b_c4_bank_wreck_l/_r`, `v8b_c4_gun_car_wreck`, `v8b_c4_bogie_2..7`,
`v8b_c4_trestle`, `v8b_c4_{hull,trestle,wreck}_sil` and the FX frames (`smoke`, `soot`, `bigsmoke`, `bigsoot`, `steam`, `fire`,
`bigfire`, `spark`, `lamp_*`, `glow_*`).

QA gate: `tests/render/c4BossArtBible.test.ts` (pinned manifest and sheet hashes).
