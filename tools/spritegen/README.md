# tools/spritegen — Track L sprite build

Deterministic TypeScript, plain Node (type stripping, Node ≥ 23.6), no dependencies beyond `tools/gfx/png.mjs`.

```
node tools/spritegen/buildS2Ground.ts               # example unit pack -> assets/sprites/s2-ground/{sheet.png,manifest.json}
node tools/spritegen/buildCoreS1Boss.ts             # example Core boss pack -> assets/sprites/core-s1-boss/
node tools/spritegen/buildC4Boss.ts                 # example Classic boss pack -> assets/sprites/c4-boss/
node tools/spritegen/genStagePacks.mjs              # regenerate stagePacks map in assets/sprites/packs.json
```

Pipeline (`render.ts`): `mesh.ts` low-poly parts with material ids (ramp names from `assets/palettes/units.json`) →
4× orthographic raster (material, normal, height; optional weak perspective for roll) → per-pixel top-left key light and
hard cast shadow → 1× box-downsample (majority material, mean light) → ramp step by material id (never nearest RGB) →
lit rims / dark creases at part edges → shadow-side outline (`#0b0d1a`) → silhouette jaggy and orphan cleanup → decals
(projected 3D anchors, small pixel lists).

Unit, boss, and landmark mesh definitions live under `units/`; direction frames re-render the rotated mesh so the
top-left key light stays consistent in every frame. Packs are registered in `assets/sprites/packs.json`, and many unit
and boss packs receive deterministic NB3 overlays via `tools/artgen/apply_nb3_pack.mjs` and
`tools/artgen/bosses/apply_nb3_boss.mjs`. QA & hash pins live in `tests/render/artBible.test.ts` and the per-boss
`*BossArtBible.test.ts` suites (`pnpm freeze:art -- --pack <id> [--write]`).
