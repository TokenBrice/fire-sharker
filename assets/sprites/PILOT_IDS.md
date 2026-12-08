# v0.8 Phase 1 pilot sprite ids (tracks L / S / P)

Owner of the loader: task p1a (`src/render/sprites/v8Packs.ts` + `atlas.ts`). Packs live in
`assets/sprites/pilot-l/`, `pilot-s/`, `pilot-p/`, each with `manifest.json` (schema v1) and one PNG.
Prefixes: `v8l_`, `v8s_`, `v8p_`. The runtime picks the pack named by `?v8track=L|S|P` (only with `?v8art=1`);
a missing pack, or a missing id inside a pack, falls back to the current procedural sprite.

All coordinates are logical px (1 art px = 1 logical px, `pixelScale: 1`). `anchorX/anchorY` are integer
pixel offsets inside the frame (the loader normalises them). Every unit is authored **nose/bow/barrel facing DOWN**
(+y, toward the player), the same convention as today's sprites. Light from the top-left in every frame.

| Old procedural id (drawn today) | New id (`<prefix>` + …) | Size (canvas, w×h) | Anchor | Layer | Notes |
|---|---|---|---|---|---|
| `airframe_balanced_p1_bm2` | `player_bm2` | 36×32 | 18,16 | `L3_AirUnits` | bank -2 = hard left roll (left wing down, foreshortened) |
| `airframe_balanced_p1_bm1` | `player_bm1` | 36×32 | 18,16 | `L3_AirUnits` | |
| `airframe_balanced_p1_b0` | `player_b0` | 36×32 | 18,16 | `L3_AirUnits` | level, 32–36 px span; **nose UP** (player flies up) |
| `airframe_balanced_p1_bp1` | `player_bp1` | 36×32 | 18,16 | `L3_AirUnits` | |
| `airframe_balanced_p1_bp2` | `player_bp2` | 36×32 | 18,16 | `L3_AirUnits` | bank +2 = hard right roll |
| `enemy_tank_light` | `tank_light_hull` | 28×32 | 14,16 | `L2_GroundUnits` | ~26×30 opaque, facing down; still runtime-rotated to its velocity |
| `enemy_tank_light_turret` (runtime-rotated) | `tank_light_turret_d00`…`d15` | 30×30 | 15,15 | `L2_GroundUnits` | ~16×20; replaces runtime rotation |
| `husk_tank_light` | `tank_light_wreck` | 28×32 | 14,16 | `L1_GroundFX` | |
| `enemy_gunboat` | `gunboat_hull` | 24×46 | 12,23 | `L2_GroundUnits` | ~22×44, bow down |
| *(none today; gunboat had no split turret)* | `gunboat_turret_d00`…`d08` | 18×18 | 9,9 | `L2_GroundUnits` | deck turret, ±90° traverse |
| *(gunboat sinks today, no husk)* | `gunboat_wreck` | 24×46 | 12,23 | `L1_GroundFX` | |

Player frames are nose-up (unlike enemies); everything else is nose/bow/barrel down.

**Direction frame convention.** `dNN` = barrel rotated `NN × 22.5°` **clockwise on screen** from pointing straight
down (Pixi `rotation` sign). Light tank (16 frames, full circle): `d00` down, `d04` left (west), `d08` up, `d12` right.
The runtime picks `round(rotation / 22.5°) mod 16`, where `rotation = atan2(dy, dx) − 90°` for an aim vector (dx, dy).
Gunboat (9 frames, ±90° around the bow, in **hull-local** angle): frame `k` = `(k − 4) × 22.5°` clockwise from the bow,
so `d04` = along the bow (down), `d00` = 90° counter-clockwise from the bow (screen right when the bow is down), `d08` = 90° clockwise (screen left).
Aim outside ±90° clamps to `d00`/`d08`. Turret frames must keep the light top-left in every frame (re-lit, never rotated pixels).

**Turret rings.** Turret anchor = ring centre. Ring position on the hull (relative to the hull anchor, hull facing down):
light tank `(0, -2)` (2 px toward the rear), gunboat `(0, 9)` (9 px toward the bow). These are fixed in the loader
(`V8_UNITS` in `src/render/sprites/v8Packs.ts`); author turrets to match. The L pack also records them as `turretRing` (informational).

**Shadows and hit-flash** come from the atlas silhouette of each L2/L3 sprite (no `_shadow` ids needed).
Wrecks are on `L1_GroundFX` and get no silhouette.

Optional extras a pack may add (ignored if absent): `tank_light_hull_d00`…`d15` (pre-lit hull direction frames, same `dNN`
convention; the L pack uses 42×42, anchor 21,21; when present they replace runtime hull rotation). Without them the hull is
runtime-rotated to its velocity as today. The gunboat hull is always runtime-rotated (its turret frames are hull-local).

**QA.** `tests/render/artBible.test.ts` checks every pack present: required ids, same size/anchor within a frame set, size class
on the opaque bbox, ≤ 16 colours all from `assets/palettes/units.json` (or the shared outline), alpha 0/255 only, no orphan
pixels (no 8-neighbour of the same colour), no bullet-band pixels, dark-edge fraction 0.35–0.85 (V < 0.30), and edges facing
up/left brighter than edges facing down/right by > 0.12 V in every frame. If the manifest carries `imageSha256` it must match.
