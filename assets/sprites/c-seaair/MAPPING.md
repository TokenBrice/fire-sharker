# `assets/sprites/c-seaair/` — Sprite Mapping (v0.8 task u3, Track L)

Classic roll-out: the remaining SEA and LARGE AIR enemies. Built by `node tools/spritegen/buildCSeaAir.ts` from
`tools/spritegen/units/c/*.ts` (one model per unit, `contrast: 'punchy'`, plus a bright lit-side rim and a final
orphan pass from `units/c/common.ts`). All sprites `pixelScale: 1`, authored facing DOWN (+y), key light top-left,
`#0b0d1a` outline on the shadow side, ramps only from `assets/palettes/units.json` (no new ramps). Contact sheets:
`node tools/spritegen/sheetCSeaAir.ts` → `agents/graphics-review/rollout/u3/`. Test: `tests/render/cSeaAirPack.test.ts`.

16-direction sets: `d00` = facing up, clockwise, `d08` = facing down (toward the player).

| Enemy id | Legacy atlas id(s) | Pack sprite id(s) | Canvas | Anchor | Layer | Mapping |
|---|---|---|---|---|---|---|
| `enemy_sea_convoy` | `enemy_sea_convoy` | `v8l_sea_convoy_hull` | 34×82 | 17, 42 | L2_GroundUnits | `replaces: enemy_sea_convoy` |
| `enemy_sea_convoy` (wreck) | *(legacy husk `none`)* | `v8l_sea_convoy_wreck` | 34×82 | 17, 42 | L1_GroundFX | `wreckOf: enemy_sea_convoy` (sinking husk, fades over `V8_SINK_TICKS`) |
| `enemy_missile_corvette` | `enemy_missile_corvette` | `v8l_missile_corvette_hull` | 40×54 | 20, 27 | L3_AirUnits | `replaces: enemy_missile_corvette` |
| `enemy_missile_corvette` (turret) | *(new)* | `v8l_missile_corvette_turret_d00..d15` | 22×22 | 11, 11 | L3_AirUnits | dirSet → `v8_missile_corvette_turret`; rig ring `[0, 11]` |
| `enemy_slag_minelayer` | `enemy_slag_minelayer` | `v8l_slag_minelayer` | 44×42 | 22, 21 | L3_AirUnits | `replaces: enemy_slag_minelayer` |
| `enemy_sky_frigate` | `enemy_sky_frigate` | `v8l_sky_frigate_hull` | 84×112 | 42, 56 | L3_AirUnits | `replaces: enemy_sky_frigate` |
| `enemy_sky_frigate` (turrets) | *(new)* | `v8l_sky_frigate_turret_d00..d15` | 24×24 | 12, 12 | L3_AirUnits | dirSet → `v8_sky_frigate_turret`; rig rings `[0, 31]`, `[-10, -27]`, `[10, -27]` |
| `enemy_glacier_gunship` | `enemy_glacier_gunship` | `v8l_glacier_gunship_bm1`, `_b0`, `_bp1` | 56×50 | 28, 25 | L3_AirUnits | `_b0` `replaces: enemy_glacier_gunship`; `bank: -1/0/+1` |
| `enemy_torpedo_bomber` | `enemy_torpedo_bomber` (rotated to velocity, `ROTATING_ENEMIES`) | `v8l_torpedo_bomber_d00..d15` | 46×46 | 23, 23 | L3_AirUnits | dirSet → `enemy_torpedo_bomber` (no runtime pixel rotation) |
| `enemy_torpedo_bomber` (banks) | *(new)* | `v8l_torpedo_bomber_bm1`, `_b0`, `_bp1` | 46×46 | 23, 23 | L3_AirUnits | facing-down bank frames, no mapping (the dirSet owns the legacy id) |
| `enemy_torpedo_bomber` (props) | *(new)* | `v8l_torpedo_bomber_prop_0..3` | 46×46 | 23, 23 | L3_AirUnits | 4-frame prop overlay for the bank frames, `silhouette: false` |

## Rigs (`V8_UNIT_RIGS`, src/render/sprites/v8Packs.ts, u3 append)

- `enemy_sea_convoy`: stern wake `wakeY -37`, bow wake `bowWakeY 34`, `wakeScale 1.1`, contact shadow `[4, 5]` at `0.55`.
  The hull also bakes its own bow wave and stern churn so it frames itself on the dark sea weave.
- `enemy_missile_corvette`: `turret: v8_missile_corvette_turret`, one ring.
- `enemy_sky_frigate`: `turret: v8_sky_frigate_turret`, three rings (one turret per ring, each aims at the player).

## Notes

- The air units have no legacy wreck art (air deaths spawn no husk), so none is added for them.
- Liveries: convoy ivory hull + red boot stripe + mixed containers; corvette pale naval steel + teal missile sponsons;
  minelayer hazard ochre; frigate navy keel / ivory hull / brass rail / teak deck; glacier gunship dark navy +
  high-vis orange; torpedo bomber ivory + navy nacelles + yellow tips (unlike the amber scout and the red player).
- Contact sheets draw air shadows at one third of the runtime offset (22, 26) so they fit the cells.
