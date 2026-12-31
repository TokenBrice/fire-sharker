---
name: art-pipeline-check
description: Check Fire Sharker sprite, tile, map and dossier changes. Use before editing assets/ or running spritegen, pixelmask, artgen, tilegen, uiart or PixelLab tools.
---

# Art pipeline check

- First read `assets/sprites/<pack>/MAPPING.md` (where present), the pack's `manifest.json` and the tool's README under `tools/`.
- After rebuilding a pack with an NB3 overlay, always re-apply it with `tools/artgen/apply_nb3_pack.mjs` or `tools/artgen/bosses/apply_nb3_boss.mjs`.
- Tiles: `node tools/tilegen/stage/build.mjs <stage> --check`. PNGs compare by pixels (`pngPixelsEqual`), JSON by bytes. Without `--check` it writes.
- `tools/spritegen/buildCoreBossDossiers7to10.ts` owns the Core S7–S10 boss dossiers.
- PixelLab: read the [API limits](../../../tools/spritegen/README.md#pixellab-api-limits) first. Only `--generate` calls the paid API in `tools/artgen/pixellab_w*.mjs`. Bare runs default to an offline `--build` that writes assets. Use `--check` alone for read-only verification where supported.
- Then follow [verify-and-freeze](../verify-and-freeze/SKILL.md) for hashes and hit geometry.
