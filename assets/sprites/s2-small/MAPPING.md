# `s2-small` Sprite Pack Mapping (`assets/sprites/s2-small/`)

Track S (hand-authored palette-indexed 1× logical-pixel grids via `tools/pixelmask/s2-small/*.pm`, compiled by `node tools/pixelmask/compile-s2-small.mjs`), then `node tools/artgen/apply_nb3_pack.mjs --pack s2-small` (mandatory: a plain compile drops the `nb3_sources/` art). All entries use `pixelScale: 1`, ids prefixed `v8s_`, and ramps strictly from `assets/palettes/units.json`.

---

## 1. Direction-Frame Convention (`dirSets`)

Per the frozen Stage 2 wave shared interface, every 16-direction full-circle set in `manifest.json` follows:
- **`d00` = nose pointing UP (`-y`, North / `0°`)**, increasing **clockwise** in `22.5°` steps:
  - `d00` = UP (North, `0°`), `d04` = RIGHT (East, `90°`), **`d08` = DOWN (South, `180°` — flying toward player)**, `d12` = LEFT (West, `270°`).
- Every derived angle is re-lit for the fixed **top-left `45°` key light** (draw with `rotation = 0`; never runtime-rotate the sprite).
- **Loader note:** Legacy `ROTATING_ENEMIES` sprites were authored facing DOWN (`+y`) so `faceVelocity(vx, vy) = Math.atan2(vy, vx) - Math.PI / 2` returned `0` for DOWN. Converting velocity `(vx, vy)` to this `d00 = UP` clockwise index is:
  ```ts
  // angleCWFromNorth: 0 = UP (0, -1), +pi/2 = RIGHT (1, 0), pi = DOWN (0, 1)
  const idx = ((Math.round((Math.atan2(vx, -vy) / (Math.PI * 2)) * 16) % 16) + 16) % 16;
  ```
  When velocity is `(0, 0)` (stationary/fallback), default to `d08` (facing DOWN).

---

## 2. Small Enemy Roster

| Legacy `EnemyId` | Legacy Atlas Sprite ID(s) | `s2-small` Sprite ID(s) | Canvas (Opaque) | Anchor | Layer | `silhouette` | Manifest Wiring & Renderer Notes |
|---|---|---|---|---|---|---|---|
| `enemy_scout_fighter` | `enemy_fighter_scout` | `v8s_scout_fighter_d00..d15` | `26×26` (`26×24` at `d00/d08`) | `(13, 13)` | `L3_AirUnits` | `true` | Top-level `dirSets` (`count: 16, replaces: "enemy_fighter_scout"`). Air shadow & hit-flash from silhouette; draw with `rotation = 0`. No legacy wreck sprite. |
| `enemy_flank_interceptor` | `enemy_flank_interceptor` | `v8s_flank_interceptor_d00..d15` | `28×28` (`28×24` at `d00/d08`) | `(14, 14)` | `L3_AirUnits` | `true` | Top-level `dirSets` (`count: 16, replaces: "enemy_flank_interceptor"`). Twin-boom cool-teal fighter; draw with `rotation = 0`. No legacy wreck sprite. |
| `enemy_mirage_ace` | `enemy_mirage_ace` | `v8s_mirage_ace_d00..d15` | `28×28` (`28×25` at `d00/d08`) | `(14, 14)` | `L3_AirUnits` | `true` | Top-level `dirSets` (`count: 16, replaces: "enemy_mirage_ace"`). Pearl-ivory & orange cranked-delta ace; draw with `rotation = 0`. No legacy wreck sprite. |
| `enemy_dune_skimmer` | `enemy_dune_skimmer` | `v8s_dune_skimmer_d00..d15` | `26×26` (`24×21` at `d00/d08`) | `(13, 13)` | `L3_AirUnits` | `true` | Top-level `dirSets` (`count: 16, replaces: "enemy_dune_skimmer"`). Ochre twin-turbofan hover skimmer; draw with `rotation = 0`. |
| `enemy_dune_skimmer` *(optional wreck)* | *(legacy `livingWorld.ts` maps to shared `husk_desert_convoy`; air deaths spawn no husk)* | `v8s_dune_skimmer_wreck` | `24×24` (`18×17`) | `(12, 12)` | `L1_GroundFX` | `false` | Emitted **without** `wreckOf` so it does not collide with `s2-ground`'s `husk_desert_convoy`. Not drawn at runtime. |
| `enemy_infantry_squad` *(3-trooper fallback)* | `enemy_infantry`, `enemy_infantry_1` | `v8s_infantry_0`, `v8s_infantry_1` | `8×10` (`6×8`) | `(4, 5)` | `L2_GroundUnits` | `true` | Direct `"replaces": "enemy_infantry"` and `"enemy_infantry_1"`. Drawn by the `INFANTRY_OFFSETS` (`[-5,2], [5,2], [0,-4]`) loop in `renderer.ts` only when the composite squad is missing. |
| `enemy_infantry_squad` *(composite squad, drawn today)* | *(special case in `renderer.ts`)* | `v8s_infantry_squad_0`, `v8s_infantry_squad_1` | `22×18` (`21×15`) | `(11, 9)` | `L2_GroundUnits` | `true` | A single sprite at `(baseX, baseY)`, stepping `((world.tick >> 3) + uid) & 1`: 2 flanking riflemen + 2-man heavy tripod LMG weapon team with brass ammo feed. |

---

## 3. Pickups & Beacons (`L5_ExplosionsPickups`, `16×16`)

All pickups use `canvas = 16×16`, `anchor = (8, 8)`, `layer = "L5_ExplosionsPickups"`, `pixelScale = 1`, `silhouette = false`.

| Pickup Kind / Usage | Legacy Atlas Sprite ID(s) | `s2-small` Sprite ID(s) | Frames | Manifest `replaces` | Animation step (`renderer.ts`) |
|---|---|---|---|---|---|
| `power` (Power-Up `P`) | `pickup_p`, `pickup_p_glint` | `v8s_pickup_power_0..3` | 4 | `_0 → pickup_p`, `_1 → pickup_p_glint` | Cycles `_0..3` (`((vfxTick >> 2) + uid) & 3`) with a bob; the `replaces` glint pair is the fallback. |
| `bomb` (Bomb `B`) | `pickup_bomb` | `v8s_pickup_bomb_0..3` | 4 | `_0 → pickup_bomb` | Cycles `_0..3` (`((vfxTick >> 3) + uid) & 3`): sizzling fuse spark. |
| `medal` (Score Medal) | `pickup_medal` | `v8s_pickup_medal_0..5` | 6 | `_0 → pickup_medal` | **6-frame 3D coin spin:** `_0..5` (`((vfxTick >> 2) + uid) % 6`); also drawn for `medal_cache`. |
| `1-up` / Extend *(future pickup)* | *(none in legacy `PICKUP_SPRITES`)* | `v8s_pickup_1up_0..3` | 4 | *(none)* | Cycle `_0..3` (`(tick >> 3) & 3`) for emerald/gold `1UP` crest shimmer. |
| `salvage` (Currency Gear) | `pickup_salvage` | `v8s_pickup_salvage_0..3` | 4 | `_0 → pickup_salvage` | Cycle `_0..3` (`(tick >> 2) & 3`) for rotating machined gear (`12×12` compact inside `16×16`). |
| `blueprint_fragment` | `pickup_fragment` | `v8s_pickup_fragment_0..3` | 4 | `_0 → pickup_fragment` | Cycle `_0..3` (`(tick >> 3) & 3`) for pulsing crystalline circuit shard. |
| `retrofit_crate` | `pickup_blueprint` | `v8s_pickup_blueprint_0..3` | 4 | `_0 → pickup_blueprint` | Cycles `_0..3` (`((vfxTick >> 3) + uid) & 3`): gold ribbon sheen on a rolled blueprint scroll. |
| Co-op Rescue Beacon | `rescue_beacon_0`, `rescue_beacon_1` | `v8s_rescue_beacon_0..1` | 2 | `_0 → rescue_beacon_0`, `_1 → rescue_beacon_1` | Automatically alternates in `renderer.ts` (`(vfxTick >> 3) & 1`). |
