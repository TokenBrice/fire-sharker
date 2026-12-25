# v7-planes-props — player propeller planes (v0.8, task p2)

Track S pack (hand-authored `.pm` grids → `tools/pixelmask`). Loaded only when
`isV8ArtEnabled()`; with the flag off, the v0.7 procedural planes render unchanged.

| Plane | Weapon | Canvas | Anchor | b0 width | bm2/bp2 width |
|---|---|---|---|---|---|
| MK-I Fire Shark | `wpn_flamer` | 34×32 | 17,16 | 34 px | 30 px |
| HG-9 Torch Bulwark | `wpn_flame` | 42×38 | 21,19 | 42 px | 37 px |

## Sprite ids → `replaces`

| Sprite id | Replaces (atlas alias) |
|---|---|
| `v8s_plane_flamer_p{1,2}_{bm2,bm1,b0,bp1,bp2}` | `plane_flamer_p{1,2}_{…same bank…}` |
| `v8s_plane_flame_p{1,2}_{bm2,bm1,b0,bp1,bp2}` | `plane_flame_p{1,2}_{…same bank…}` |
| `v8s_plane_flamer_prop_{0..3}` (18×3, anchor 9,1) | — (drawn by rig) |
| `v8s_plane_flame_prop_{0..3}` (14×3, anchor 7,1) | — (drawn by rig) |

All 20 hull ids are replaced here; this is the single source of truth for player
prop-plane art. The interim `v8s_player_*` → flamer mapping (`v8Packs.ts`
`V8_PLAYER`, `v8art.ts` `V8_PLAYER_PLANE`) was retired; the `pilot-s` pack files are
untouched, its `v8s_player_*` sprites are simply no longer referenced.

Bank: `bm2` = hard left … `bp2` = hard right (positive = moving right, right wing dips).
Hull sprites carry `silhouette: true` (solid air shadow); prop sprites do not.

## Liveries (D-100)

- **MK-I Fire Shark (`flamer`):** P1 retains iconic 1989 crimson (`livery_red[0..4]`), cream wing/fuselage bands
  (`canvas_cream[2,3]`), and ivory teeth (`livery_ivory[4]`). P2 is cool white / pale steel + vivid cyan-teal
  invasion stripes (`livery_teal`, `naval_steel`, `jets_cyan`).
- **HG-9 Iron Bastion (`flame`):** P1 is armored battleship gunmetal steel (`carrier_deck`, `dark_metal`) with
  gleaming solar-brass engine cowls, dorsal spine, canisters, and warm amber visor (`brass_bronze`, `marking_yellow`,
  0 blue pixels matching D-098). P2 is pale naval-steel armor with rich teal-cyan engine cowls and trim.
- Both aircraft keep exact 0-px P1↔P2 alpha parity (verified by `artBible.test.ts` and `build_nb3_planes.mjs --check`).

## Prop discs (attach points, px from hull anchor, per bank)

| Bank | Fire Shark (1 disc) | Torch Bulwark (2 discs) |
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

| | Fire Shark | Torch Bulwark |
|---|---|---|
| `socketScale` (wing pods) | 1.6 | 1.8 |
| `pipScale` (wingtip pips) | 1.6 | 1.4 |
| `muzzleDy` (muzzle flash lift) | 13 | 19 |
| `nozzleDy` (flamer ribbon clip) | 12 | 18 |

Sim offsets were NOT changed; see `agents/graphics-review/wave4/p2/critique-log.md`
for the art-vs-sim mismatch table.

## Rebuild

```sh
# round-1 only: 3D solids draft of the bank frames (skips the hand-authored b0; overwrites the others)
node tools/pixelmask/v7-planes-props/draft/draft-planes.mjs <flamer|flame>
# derive bm2/bm1/bp1/bp2 from the hand-drawn b0 — OVERWRITES those four .pm grids
node tools/pixelmask/v7-planes-props/draft/roll-from-b0.mjs <flamer|flame>
# compile P1 + generated P2, pack, lint, previews
node tools/pixelmask/compile-v7-planes-props.mjs --preview <dir>
# in-game evidence (after pnpm build)
node tools/pixelmask/capture-v7-planes-props.mjs --port 4302 --out <dir>
```

After recompiling, update the hash pins in `tests/render/artBible.test.ts` (`P2_PINNED`).
