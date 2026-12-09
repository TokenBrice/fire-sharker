# p2: player prop planes, critique log

Pack: `assets/sprites/v7-planes-props/` (see its MAPPING.md). Every image here shows only project art.
No reference originals were opened for tracing or copying.

Evidence layout:
- `rounds/`: offline previews per round (`flamer-f1…f5`, `flame-t1…t4`) on water/grass/concrete/sand with a test shadow.
- `pack/`: the final pack. Bank sheets at 4x over Stage 2 board crops (P1 on the left, P2 on the right), the 4-frame prop loop at 8x, and `lineup-vs-enemies-3x.png` with both planes next to every s2-small and c-small enemy.
- `ingame/`: `?v8art=1`, co-op, `classic_s2`, seed 7, P1 and P2 flying the same plane (`<plane>-<shot>-3x.png`, plus boards and `manifest.json`).
  The shots are calm (not firing), focus, bankL, bankR, edges (x=8 and x=262) and lv6 (level 6 fire).
- `before/`: the same calm shot with `?v8art=0` (the v0.7 procedural planes). Flag off is unchanged.

## MK-I Fire Shark (`wpn_flamer`, 34×32)

| Round | Look | Fix |
|---|---|---|
| R1 (`f1`) | A 3D solids raymarch draft. The silhouette and roll work. The grey canopy slab reads as a jet, it has no nose art, and the bm2/bp2 lighting goes black or orange. | Added a softer light roll (0.55). Decided to hand-author b0 and stop trusting the raymarch for detail. |
| R2 (`f2`,`f3`) | Hand b0. A shark grin of 8 ivory/outline teeth over 2 rows, eyes at row 6, a bubble canopy with a highlight, cream wing bands and a tail band. The grin reads at 1x and the canopy is now a bubble. The rolled frames from the raymarch no longer match b0. | Wrote `roll-from-b0.mjs`, which derives the banks from the hand b0. The nose slides, the wings foreshorten and the dipping wing darkens one step. |
| R3 (`f4`) | The rolled spinner gets chopped, and in the first in-game test the prop disc sits 6 px low. The wing pods float inside the wing. | Moved the nose rows with a full slide. Measured the spinner and moved the disc to (0,−15). Set pod `socketScale` to 1.6. |
| R4 (`f5`) | The flank flame emitters (±8/9) come out of bare wing. The pips overshoot. | Added steel wing-root flame ports at cols 8 and 25. Split `pipScale` out from `socketScale`. |
| R5 (in game, `ingame/`) | Banks read as a roll, and both edges and Lv6 look right. The core ribbon leaves the grin corners (±5). P2 amber is clearly different from P1, from the amber scout and from the rust foundry twin. | Final. |

## HG-9 Torch Bulwark (`wpn_flame`, 42×38)

| Round | Look | Fix |
|---|---|---|
| R1 (`t1`) | Raymarch draft. It is heavy and twin-prop as briefed. The nacelles stick out further forward than the nose, so it reads as a bomber with no visible projectors. | Hand-authored b0 (`tb_b0`): a steel projector head on the nose, two cheek nozzles with dark bores, an armored canopy with a frame bar and a steel spine. |
| R2 (`t2`) | The projector now leads, but the rolled frames mangle the cheek nozzles. | Gave `roll-from-b0` a half slide for the low rows (rows 4–10) and set `fuseHalf` to 7.5. |
| R3 (`t3`) | The nozzles survive the roll. In game, the prop discs are off the spinners and the pods sit on the nacelles. | Measured the spinners and set the per-bank attach points (±13,−14). Set `socketScale` to 1.8. |
| R4 (`t4`) | The nacelles are still too long against the projector. The pips overshoot the wingtips. | Shortened the nacelles so the projector clearly leads. Set `pipScale` to 1.4. |
| R5 (in game) | It reads as heavier than the Fire Shark in every bank, and the edges and Lv6 look right. The plume spawns at the hitbox, so at Lv6 it covers the cockpit (see the mismatch table). | Final for art. The plume origin is a sim item. |

## In-game checks (`ingame/`)

| Check | Fire Shark | Torch Bulwark |
|---|---|---|
| 2 px hitbox dot | On the fuselage, behind the canopy ✓ | On the spine, behind the canopy ✓ |
| Shield and focus arcs | Sized from the new art (ring geometry uses the b0 id) ✓ | ✓ |
| Prop discs | 4 frames, follow the bank ✓ | 2 discs, follow the bank ✓ |
| Muzzle and flamer ribbon | Clipped at `nozzleDy` 12, so the ribbon leaves the grin and the wing-root ports ✓ | Clipped at 18 (the projector tip). The Lv5 ±6 plumes leave the cheek nozzles ✓ |
| Screen edges | Clamped at x=8 and x=262, so about 9 px of wing goes off-screen | About 13 px off-screen |
| Shadow | Solid silhouette, lower right ✓ | ✓ |
| Flight deck (title) | Still the v0.7 SVG `ShipSchematic` (a twin-boom Fire Shark), not this art ✗ | Still the v0.7 schematic ✗ |

## Art vs sim mismatch table (for the sim re-freeze task; sim untouched)

| Item | Sim / v0.7 value | New art | Suggested |
|---|---|---|---|
| Fire Shark `noseOffset` | 8 px | Mouth at 12–13 px (render uses 12/13) | 12 |
| Fire Shark prop offset (v0.7) | (0,−9) | (0,−15) | rig value |
| Fire Shark pods | ±6, +2 | about ±9.6 (`socketScale` 1.6) | ±10, +2 |
| Fire Shark `halfSpan` | 10 | 17 | 16–17 |
| Fire Shark core / flank emitters | ±5 / ±8, ±9 | Grin corners / wing-root ports | match ✓ |
| Bulwark `noseOffset` | 10 px | Projector tip at −19 | 18 |
| Bulwark props (v0.7) | (±6.5,−8) | (±13,−14) | rig value |
| Bulwark pods | ±9.5, +1 | about ±17 (`socketScale` 1.8) | ±17, +1 |
| Bulwark `halfSpan` | 14 | 21 | 20–21 |
| Bulwark Lv5 emitters | ±6 | Cheek nozzles at ±6 | match ✓ |
| Bulwark plume origin | Ship centre (hitbox) | Projector at −18/−19 | Spawn at the nose; Lv6 plume covers the cockpit today |
| Player clamp x | 8..262 | Half-widths 17 / 21 | 17..253 / 21..249, or accept the overhang |
| Player clamp y max | 350 | Tails reach +15 / +18 | ≤345 / ≤342, or accept the overhang |

## Known weak points

- The grin is 2 rows of alternating ivory and outline pixels. At 1x it can read as a checker strip rather than teeth.
- The bm1, bm2, bp1 and bp2 frames are derived from b0 by a script and then checked by eye. They were not drawn pixel by pixel, so the rolled nacelle spinners on the Bulwark are slightly soft.
- P2 banks were checked in captures with P2 pinned at b0. The P2 rolled frames were only checked offline (the masks are identical to P1, which is tested).
- The flight deck schematic does not match the new art (UI files are not in this task's scope).
