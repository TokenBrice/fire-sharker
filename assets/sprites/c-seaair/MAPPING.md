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
| `enemy_glacier_gunship` | `enemy_glacier_gunship` | `v8l_glacier_gunship_bm1`, `_b0`, `_bp1` | 56×50 | 28, 25 | L3_AirUnits | `_b0` `replaces: enemy_glacier_gunship`; `bank: -1/0/+1`, q2: swapped in by rig `bank` |
| `enemy_torpedo_bomber` | `enemy_torpedo_bomber` (rotated to velocity, `ROTATING_ENEMIES`) | `v8l_torpedo_bomber_d00..d15` | 46×46 | 23, 23 | L3_AirUnits | dirSet → `enemy_torpedo_bomber` (no runtime pixel rotation) |
| `enemy_torpedo_bomber` (banks) | *(new)* | `v8l_torpedo_bomber_bm1`, `_bp1` | 46×46 | 23, 23 | L3_AirUnits | q2: swapped in for `_d08` by `V8_UNIT_RIGS.enemy_torpedo_bomber.bank` when \|vx\| ≥ 24 fx/tick |
| `enemy_torpedo_bomber` (props) | *(new)* | `v8l_torpedo_bomber_prop_<d00..d15\|bm1\|bp1>_0..3` | 46×46 | 23, 23 | L3_AirUnits | q2: 4-frame prop overlay for every drawn frame (rig `props`), hand-placed pixel bars, `silhouette: false` |

## Rigs (`V8_UNIT_RIGS`, src/render/sprites/v8Packs.ts, u3 append)

- `enemy_sea_convoy`: stern wake `wakeY -37`, bow wake `bowWakeY 34`, `wakeScale 1.1`, contact shadow `[4, 5]` at `0.55`.
  The hull also bakes its own bow wave and stern churn so it frames itself on the dark sea weave.
- `enemy_missile_corvette`: `turret: v8_missile_corvette_turret`, one ring.
- `enemy_sky_frigate`: `turret: v8_sky_frigate_turret`, three rings (one turret per ring, each aims at the player).

- q2: `enemy_torpedo_bomber`: `bank: { from: v8l_torpedo_bomber_d08, base: v8l_torpedo_bomber_, minVx: 24 }` and
  `props: { base: v8l_torpedo_bomber, overlay: v8l_torpedo_bomber_prop, count: 4, shift: 1 }`.
- q2: `enemy_glacier_gunship`: `bank: { from: v8l_glacier_gunship_b0, base: v8l_glacier_gunship_, minVx: 24 }`.
  The renderer (`drawEnemy`, marked q2) swaps the hull texture to `<base>bp1` while moving right (`bm1` left) before the
  shadow and hit flash take the silhouette, then draws `<overlay><frame suffix>_<n>` over the hull.

## q2 in-game pass (agents/graphics-review/wave3/q2/NOTES.md)

- Bank sign: `+1` (`bp1`) now drops the screen-right wing (moving right); both units' roll was the other way round.
  Bomber roll 20° (was 17°), gunship 17°.
- Bomber: the direction frames carry no static prop bar any more; the old rendered blades (1-px dark slivers, invisible
  in game) became hand-placed pale blur bars with a `#0b0d1a` lower-right edge, alternating long/short per frame.
  `_b0` and `_prop_0..3` were dropped (the facing-down pose is `_d08`).
- Sky frigate: wider dark keel band, pale planked teak deck, ivory engine pods with red nose caps and glass nozzle
  glow, dark navy barbettes and gun houses (were ivory on ivory), two-tone citadel with a glazed bridge. The hull is
  rendered at 11 colours (+ outline) and the rare details (bridge glass, nozzles, red caps, plank seams) are stamped on
  afterwards (`skyFrigateDetail` / `stampOver`) so the 16-colour cap stops dropping them.

## Notes

- The air units have no legacy wreck art (air deaths spawn no husk), so none is added for them.
- Liveries: convoy ivory hull + red boot stripe + mixed containers; corvette pale naval steel + teal missile sponsons;
  minelayer hazard ochre; frigate navy keel / ivory hull / brass rail / teak deck; glacier gunship dark navy +
  high-vis orange; torpedo bomber ivory + navy nacelles + yellow tips (unlike the amber scout and the red player).
- Contact sheets draw air shadows at one third of the runtime offset (22, 26) so they fit the cells.
