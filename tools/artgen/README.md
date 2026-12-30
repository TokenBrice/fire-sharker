# tools/artgen — NB3 and PixelLab art builders

These builders turn committed 1× sources into packs. Only the exact `--check` commands in the [Active](#active) table are
guaranteed to be offline and read-only. Other modes can write committed assets or call a paid online API, and not every script
that calls one needs a `--generate` flag (see [Historical](#historical)). Raw API output stays gitignored.

## Active

| Script | Purpose | Offline check |
| --- | --- | --- |
| `apply_nb3_pack.mjs --pack <id>` | Overlay `nb3_sources/` on a unit or plane pack | `--all --check` |
| `bosses/apply_nb3_boss.mjs <pack>` | Same for a boss pack | `--all --check` |
| `planes/build_nb3_planes.mjs` | Player plane sources | `--check` |
| `enemies/build_nb3_core_s{7,8,9,10}_units.mjs` | Core S7–S10 unit packs | `--check` |
| `vfx/build_nb3_explosions.mjs` | Explosion frames | `--check` |
| `../uiart/build_title_art.mjs` | Title screen art | `--check` |

Some packs get their NB3 art from a separate overlay step. After rebuilding one of those with `tools/spritegen` or
`tools/pixelmask`, run the matching apply script, or the pack loses its NB3 art. Skip it for the boss builders that read
`nb3_sources/` themselves (listed in the [spritegen README](../spritegen/README.md)) and for `c-small`, which has no NB3
overlay (see the [pixelmask README](../pixelmask/README.md)).

Shared libraries: `nb3.mjs` (NB3 client, snapping, orphan cleanup), `clean.mjs` (palette lock, outlines, image audit),
`landmarkShadow.mjs` (the 45° landmark shadow) and `pixellab.mjs` (cached PixelLab client; see the
[API limits](../spritegen/README.md#pixellab-api-limits)).

## Historical

Kept for provenance. Do not run these to refresh art: many write by default and can overwrite newer committed assets.

**Paid API warning:** every `run_*.mjs` entry point (`run_terrain_p1.mjs`, `run_terrain_p2.mjs`, `run_sprites_p1.mjs`,
`run_s2.mjs`, `run_core_s3.mjs`, `run_r1a_sea.mjs`, `run_pass2_and_multiframe.mjs`) calls the paid PixelLab API as soon as it
starts. There is no `--generate` flag, `--check` mode or confirmation, and unknown flags exit 2. Only results already in the
gitignored local cache are reused, so a fresh checkout pays for every job. The cache is keyed by request: changing a job's body
pays again, while an accepted job is recorded in `job.json` and resumed without a second payment. The `stages/*_pixellab.mjs` scripts also generate without a flag.

- `stages/*`: per-stage kits and landmarks. Tilegen configs and tests still import some, so check before moving any.
- `run_*.mjs`, `build_terrain.mjs`, `build_s2_landmarks.mjs`, `build_core_s3_assets.mjs`, `build_sprites_and_evidence.mjs`: early passes, no `--check`.
- Entry points use `isMain` from [`../gfx/cli.mjs`](../gfx/cli.mjs), so importing a script never runs it and a flag it does not support stops it before it writes.
- `pixellab_w*.mjs`, `probe_w1e_16dir.mjs`: PixelLab wave lanes and the 16-direction probe. Some `--check` runs fail because later art replaced theirs.
