# tools/spritegen — Track L sprite build

Deterministic TypeScript, plain Node (type stripping, Node `^22.22.2 || ^24.15.0 || >=26.0.0` as in `package.json`), no dependencies beyond `tools/gfx/png.mjs`.

```
# unit pack -> assets/sprites/s2-ground/{sheet.png,manifest.json}
node tools/spritegen/buildS2Ground.ts && node tools/artgen/apply_nb3_pack.mjs --pack s2-ground
# Core boss pack -> assets/sprites/core-s1-boss/
node tools/spritegen/buildCoreS1Boss.ts && node tools/artgen/bosses/apply_nb3_boss.mjs core-s1-boss
# Classic boss pack -> assets/sprites/c4-boss/
node tools/spritegen/buildC4Boss.ts && node tools/artgen/bosses/apply_nb3_boss.mjs c4-boss
# stagePacks map in assets/sprites/packs.json (--check verifies, --print shows)
node tools/spritegen/genStagePacks.mjs
```

**The apply step is mandatory.** These builders write the plain mesh render and drop the committed NB3 art in the pack's `nb3_sources/`; the apply
script puts it back. Verify the whole result with `--check` on the builder (`node tools/spritegen/buildC4Boss.ts --check`): it renders in memory,
adds the overlay and compares with the committed pack without writing (`nb3Pack.ts`; `buildC9Boss.ts` does not support it yet). `--check` on the
apply command, or `--all --check` for every pack, verifies the overlay alone. Exceptions: the `core-s5-boss` and
`core-s7-boss` to `core-s10-boss` builders read `nb3_sources/` themselves. Each pack's `MAPPING.md` gives its exact rebuild commands.

Pipeline (`render.ts`): `mesh.ts` low-poly parts with material ids (ramp names from `assets/palettes/units.json`) →
4× orthographic raster (material, normal, height; optional weak perspective for roll) → per-pixel top-left key light and
hard cast shadow → 1× box-downsample (majority material, mean light) → ramp step by material id (never nearest RGB) →
lit rims / dark creases at part edges → shadow-side outline (`#0b0d1a`) → silhouette jaggy and orphan cleanup → decals
(projected 3D anchors, small pixel lists).

The builders share one sheet packer and pack writer (`pack.ts`); its layout is part of every committed sheet.

Unit, boss, and landmark mesh definitions live under `units/`; direction frames re-render the rotated mesh so the
top-left key light stays consistent in every frame. Packs are registered in `assets/sprites/packs.json`. The `PACKS` tables in
`tests/render/artBibleUnitPacks.test.ts`, `artBibleClassicBosses.test.ts`, `artBibleCoreBosses.test.ts` and
`artBibleCoreS7toS10Bosses.test.ts` hold the unit and boss hash pins (`pnpm freeze:art -- --pack <id> [--write]`).

## PixelLab API limits

Read this before planning PixelLab work for rotating units (measured in the P10 probe):

- `view` accepts only `side`, `low top-down` and `high top-down`. There is no 90° orthographic view, which these packs need.
- `/create-8-direction-object` returns 8 oblique (about 50–56°) directions. No endpoint returns 16.
- `/rotate` breaks geometry and facing, so it cannot fill in the missing directions.
- `/generate-image-v2` costs 10 generations up to 32 px and 15 above that (measured at 34×38). Set `estCost >= 15`.
- Only a single north-facing (0°) base from `/generate-image-v2` passed, conditionally. Render direction frames from meshes here.
