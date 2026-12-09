# x2 — wpn_flame "Torch" v0.8 visuals and flame/flamer/spread overhaul pass

Behind `?v8art=1`. Render/tooling only; sim untouched.

## Look

wpn_flame now fires rolling napalm gouts:
- 4 size classes (13/15/18/21 px), picked from the shot radius, so they grow with level.
- 6 frames that billow and cool along travel distance: white-hot core, then gold core, then crimson.
- Lumpy per-lobe shading, key light top-left, `#0b0d1a`-family selective rim.
- Detached embers on frames 3–5.
- A 3-frame triple-puff nozzle blast (t1, t2, t3).
- Opaque-crater scorch decals at range end on solid ground.

D10: white-hot / gold / orange. Only the hot core is emissive.

## Coverage

Mean playfield coverage, ticks 35–99, seed 19, classic_s2, v8 on. Peak in px.

| Case | Lv1 | Lv4 | Lv6 | 2P Lv6 (mean / peak) |
|---|---|---|---|---|
| flame base, before | 0.36% | 6.47% | 16.96% | 27.27% / 27,755 |
| flame base, after | 0.29% | 2.89% | 6.29% | 11.04% / 11,366 |
| backdraft (mask 56), before | – | – | 17.15% | 27.64% / 28,144 |
| backdraft, after | 0.60% | 3.42% | 7.06% | 12.34% / 12,710 |
| lance (mask 448), before | – | – | 5.52% | 10.47% / 11,164 |
| lance, after | 0.44% | 2.23% | 4.34% | 8.16% / 8,692 |
| flamer hydra Lv6, before → after | | | 22.41 → 22.31% | 43,577 → 43,298 |
| spread flak Lv6, before → after | | | 9.96 → 8.72% | 18,409 → 16,253 |

Everything stays under `PLAYER_FIRE_MAX_COVERAGE_PX` (48,600).

## Look-and-fix rounds

1. **r1.** Gouts read as smooth rocks and late frames were heart-shaped. Rewrote with per-lobe cauliflower shading.
2. **r2.** In game they looked bead-sized. Enlarged the size classes. Napalm primaries were routed to the orb sprite; fixed by payload, and frames now use distance travelled.
3. **r3.** Late frames looked like flowers and small classes like "+" signs. Made lobes asymmetric, used a gold core once cooled, and tightened the spread. The slag anchor read as a mine; rewrote it as a lava puddle.
4. **r4.** Slag refresh procs were too noisy (now 2 sparks). Flak burst ring replaced by a sprite.
5. **r5.** Flak sparks drowned the aqua burst (6 → 2). Final round captured from the final build.

## Evidence (own art only)

- `flame_levels_before_after.png`: Lv1/4/6, 2P and land. Before = HEAD with the flag on (legacy Shark Torch art).
- `flame_lv6_fullres_before_after.png`.
- `overhaul_families_after.png`: one capture per touched family.
