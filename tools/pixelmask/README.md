# tools/pixelmask — Track S pixel-mask sprites

Hand-authored `.pm` text masks compiled to sprite packs by plain Node ESM ([lib.mjs](lib.mjs)).

## `.pm` syntax

```
id: v8s_example
layer: L2_GroundUnits
anchor: 2, 1
mirrorX: true
mirrorCenter: even
legend:
  . = transparent
  k = shared.outline
  g = armor_khaki[2]
grid:
  kg
  kg
```

- Lines starting with `#` are comments. Colours are `ramp[index]` from `assets/palettes/units.json`.
- `mirrorX` mirrors the left half; `mirrorCenter: odd` shares the centre column.
- `from: <id>` derives a sprite, with optional `transform` (`rot90cw`, `flipX`, …) and `relight`.
- `patch: x, y` blocks edit a region (`.` keeps, `!` erases). `overrides:` lines set pixels (`x, y = chars`).

## Build

Compile, **then apply the NB3 overlay**. The compilers always write and drop NB3 art.

```
node tools/pixelmask/compile-s2-small.mjs && node tools/artgen/apply_nb3_pack.mjs --pack s2-small
node tools/pixelmask/compile-v7-planes-props.mjs && node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-props
node tools/pixelmask/v7-planes-jets/compile.mjs && node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-jets
node tools/spritegen/buildCoreA.ts && node tools/artgen/apply_nb3_pack.mjs --pack core-a
node tools/pixelmask/compile-c-small.mjs    # no NB3 overlay
```

Verify with `node tools/artgen/apply_nb3_pack.mjs --all --check`, then review pins with `pnpm freeze:art -- --pack <id>`.

## Other scripts

- **Drafting:** `draft-masks.mjs`, `v7-planes-jets/draft.mjs`, `*/drafts/`.
- **Review only:** `render-{c,s2}-small-sheets.mjs`, `v7-planes-jets/{sheets,capture-coop}.mjs`, `capture-v7-planes-props.mjs`.
- **Historical:** `compile.mjs` and `render-sheets.mjs` target the deleted `pilot-s` pack. Do not run `compile.mjs`: it recreates it. Keep `sprites/*.pm`; the review renderers read them.
