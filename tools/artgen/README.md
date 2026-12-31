# tools/artgen — NB3 and PixelLab art builders

These builders turn committed 1× sources into packs. Only the exact `--check` commands in the [Active](#active) table are
guaranteed to be offline and read-only. Other modes can write committed assets or call a paid online API (see
[Historical](#historical)). Raw API output stays gitignored.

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

**Paid API:** the `pixellab_w*.mjs` scripts call the paid PixelLab API only with `--generate`. Results already in the gitignored
local cache are reused, so a fresh checkout pays for every job. The cache is keyed by request: changing a job's body pays again,
while an accepted job is recorded in `job.json` and resumed without a second payment.

- `stages/*`: coded stage kits and landmark passes. Tilegen configs and tests still import most of them, so check before moving any.
- Entry points use `isMain` from [`../gfx/cli.mjs`](../gfx/cli.mjs), so importing a script never runs it and a flag it does not support stops it before it writes.
- `pixellab_w*.mjs` covers the historical PixelLab waves. Some `--check` runs fail because later art replaced theirs.
- The first-pass scripts (`run_*`, the first stage kits and their PixelLab jobs) were removed once their output was committed. Asset manifests may
  still name them as provenance; read them in git history.
