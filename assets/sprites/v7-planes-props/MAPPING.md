# v7-planes-props — Track S + NB3 art for the two propeller aircraft (flamer, flame)

Loaded unconditionally at boot as a core pack in `assets/sprites/packs.json`. `sheet.png` + `manifest.json`
(schema v1, `generator: pixelmask/v1`, `pixelScale: 1`, 1 art px = 1 logical px). 28 sprites: 20 bank frames
(2 prop planes × 5 banks × P1/P2) + 8 spinning propeller disc frames.

| Plane | Weapon | Canvas | Anchor | b0 width | bm2/bp2 width |
|---|---|---|---|---|---|
| MK-I Fire Shark | `wpn_flamer` (Fire Shark Flamer) | 34×32 | 17,16 | 34 px | 30 px |
| HG-9 Iron Bastion | `wpn_flame` (Breach Flak Cannon) | 42×38 | 21,19 | 42 px | 37 px |

## Sprite ids → `replaces`

| Sprite id | Replaces (atlas alias) |
|---|---|
| `v8s_plane_flamer_p{1,2}_{bm2,bm1,b0,bp1,bp2}` | `plane_flamer_p{1,2}_{…same bank…}` |
| `v8s_plane_flame_p{1,2}_{bm2,bm1,b0,bp1,bp2}` | `plane_flame_p{1,2}_{…same bank…}` |
| `v8s_plane_flamer_prop_{0..3}` (18×3, anchor 9,1) | — (drawn by rig) |
| `v8s_plane_flame_prop_{0..3}` (14×3, anchor 7,1) | — (drawn by rig) |

All 20 prop-plane hull ids are replaced here; this is the single source of truth for player propeller aircraft art.
Bank: `bm2` = hard left … `bp2` = hard right (positive = moving right, right wing dips).
Hull sprites carry `silhouette: true` (solid air shadow); prop sprites do not.

## Liveries (D-100 & D-104)

- **MK-I Fire Shark (`flamer`):** P1 retains iconic 1989 crimson (`livery_red[0..4]`), cream wing/fuselage bands
  (`canvas_cream[2,3]`), and ivory teeth (`livery_ivory[4]`). P2 is cool white / pale steel + vivid cyan-teal
  invasion stripes (`livery_teal`, `naval_steel`, `jets_cyan`).
- **HG-9 Iron Bastion (`flame`):** P1 is armored battleship gunmetal steel (`carrier_deck`, `dark_metal`, lifted
  highlights to `#d8d6cc`) with gleaming solar-brass engine cowls, dorsal spine, canisters, and warm amber visor
  (`brass_bronze`, `marking_yellow`, 0 blue pixels matching D-098). P2 is pale naval-steel armor with rich teal-cyan
  engine cowls/trim and a darkened outer keyline (`#0b0d1a` / `#303d52` / `#1a4a64`) for C9 snow contrast (D-104).
- Both aircraft keep exact 0-px P1↔P2 alpha parity (verified by `artBibleUnitPacks.test.ts` and `build_nb3_planes.mjs --check`).

## Prop discs (attach points, px from hull anchor, per bank)

| Bank | MK-I Fire Shark (1 disc) | HG-9 Iron Bastion (2 discs) |
|---|---|---|
| bm2 | (−2,−15) | (−12,−14) (12,−14) |
| bm1 | (−1,−15) | (−12,−14) (13,−14) |
| b0 | (0,−15) | (−13,−14) (13,−14) |
| bp1 | (1,−15) | (−13,−14) (12,−14) |
| bp2 | (2,−15) | (−12,−14) (11,−14) |

Source of truth: `tools/pixelmask/v7-planes-props/attach.json`, mirrored in
`src/render/sprites/v8PlaneRigs.ts` (`PROP_PLANE_RIGS`). Frame = `(vfxTick >> 1) % 4`.
Disc x-scale follows the average bank side scale.

## Rig (render-only offsets, `v8PlaneRigs.ts`)

| | MK-I Fire Shark | HG-9 Iron Bastion |
|---|---|---|
| `socketScale` (wing pods) | 1.6 | 1.8 |
| `pipScale` (wingtip pips) | 1.6 | 1.4 |
| `muzzleDy` (muzzle flash lift) | 13 | 19 |
| `nozzleDy` (flamer ribbon clip) | 12 | 18 |

## Sources and rebuild

Committed 1× NB3 overlays live in `assets/sprites/v7-planes-props/nb3_sources/` (`config.json`: `alphaLock: true, p1p2Parity: true, zeroOrphans: false` to preserve Fire Shark's 1px nose cowl & Iron Bastion's brass/keyline rivets).

```sh
# 1. Optional: recompile Track S base silhouettes (only if hull silhouette changes).
#    `build_nb3_planes.mjs` reads `agents/graphics-review/nb3-raw/r2-w1-planes/orig/`
#    (falling back to `git HEAD`), so after a silhouette change copy the newly compiled
#    `assets/sprites/v7-planes-props/{sheet.png,manifest.json}` into
#    `orig/v7-planes-props.{sheet.png,manifest.json}` before running `--generate`/`--build`;
#    otherwise `apply_nb3_pack.mjs` `alphaLock` fails against the updated base silhouette.
node tools/pixelmask/compile-v7-planes-props.mjs --preview <dir>
# 2. Optional: regenerate raw NB3 inputs (requires GEMINI_API_KEY_FILE)
GEMINI_API_KEY_FILE=... node tools/artgen/planes/build_nb3_planes.mjs --generate

# Offline NB3 rebuild pipeline (unchanged silhouettes, or after refreshing `orig/` above):
# 3. Rebuild committed 1× nb3_sources/ overlays from raw NB3 inputs
node tools/artgen/planes/build_nb3_planes.mjs --build
# 4. Apply committed nb3_sources/ overlays into sheet.png & refresh manifest.json
node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-props
# 5. Verify committed overlays/P1↔P2 parity and packed sheet/manifest (zero writes)
node tools/artgen/planes/build_nb3_planes.mjs --check
node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-props --check
# 6. Only after both checks pass on an intentional sprite rebuild, update hash pins
pnpm freeze:art -- --pack v7-planes-props --write
```
