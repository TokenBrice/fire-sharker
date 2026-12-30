# tools/artgen — NB3 and PixelLab art builders

Offline builders turn committed 1× sources into packs. Only `--generate` modes call an online API; their raw output stays gitignored.

## Active

| Script | Purpose | Offline check |
| --- | --- | --- |
| `apply_nb3_pack.mjs --pack <id>` | Overlay `nb3_sources/` on a unit or plane pack | `--all --check` |
| `bosses/apply_nb3_boss.mjs <pack>` | Same for a boss pack | `--all --check` |
| `planes/build_nb3_planes.mjs` | Player plane sources | `--check` |
| `enemies/build_nb3_core_s{7,8,9,10}_units.mjs` | Core S7–S10 unit packs | `--check` |
| `vfx/build_nb3_explosions.mjs` | Explosion frames | `--check` |
| `../uiart/build_title_art.mjs` | Title screen art | `--check` |

Run the matching apply script after every `tools/spritegen` or `tools/pixelmask` rebuild, or the pack loses its NB3 art.

Shared libraries: `nb3.mjs` (NB3 client, snapping, orphan cleanup), `clean.mjs` (palette lock, outlines, image audit),
`landmarkShadow.mjs` (the 45° landmark shadow) and `pixellab.mjs` (cached PixelLab client; see the
[API limits](../spritegen/README.md#pixellab-api-limits)).

## Historical

Kept for provenance. Do not run these to refresh art: many write by default and can overwrite newer committed assets.

- `stages/*`: per-stage kits and landmarks. Tilegen configs and tests still import some, so check before moving any.
- `run_*.mjs`, `build_terrain.mjs`, `build_s2_landmarks.mjs`, `build_core_s3_assets.mjs`, `build_sprites_and_evidence.mjs`: early passes, no `--check`.
- `pixellab_w*.mjs`, `probe_w1e_16dir.mjs`: PixelLab wave lanes and the 16-direction probe. Some `--check` runs fail because later art replaced theirs.
