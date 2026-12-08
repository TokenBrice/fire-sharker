# tools/spritegen — Track L sprite build (plan §5.2)

Deterministic TypeScript, plain Node (type stripping, Node ≥ 23.6), no dependencies beyond `tools/gfx/png.mjs`.

```
node tools/spritegen/build.ts [--preview <dir>]     # -> assets/sprites/pilot-l/{sheet.png,manifest.json}
node tools/spritegen/sheet.ts --over agents/graphics-review/captures/<label>/classic-s2-start-canvas.png --crop 0,420,810,540 \
     [--out agents/graphics-review/phase1/p1a] [--packs l,s,p]   # contact sheet, 1x + 4x, every pack present
```

Pipeline (`render.ts`): `mesh.ts` low-poly parts with material ids (ramp names from `assets/palettes/units.json`) →
4× orthographic raster (material, normal, height; optional weak perspective for roll) → per-pixel top-left key light and
hard cast shadow → 1× box-downsample (majority material, mean light) → ramp step by material id (never nearest RGB) →
lit rims / dark creases at part edges → shadow-side outline (`#0b0d1a`) → silhouette jaggy and orphan cleanup → decals
(projected 3D anchors, small pixel lists).

Units live in `units/` (`player.ts`, `tank.ts`, `gunboat.ts`); direction frames re-render the rotated mesh, so the light
stays top-left in every frame. Ids and conventions: `assets/sprites/PILOT_IDS.md`. QA: `tests/render/artBible.test.ts`
(the hash pin there must be updated whenever the pack is rebuilt).
