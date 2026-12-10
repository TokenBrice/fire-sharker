# tools/gfx — visual measurement harness (plan §5.1)

Plain Node ESM, no extra dependencies (own PNG codec on `node:zlib`). Output defaults to `agents/graphics-review/captures/<label>/` (gitignored).
Reference frames (`agents/graphics-review/ref-original/`) are read in place, never copied or committed.

## Capture — `pnpm build` first, then:
```
pnpm gfx:capture -- --label after-0.4                          # 16 stages x start/mid/late/boss, 1920x1080, ~1 min
pnpm gfx:capture -- --stages classic-s6,core-s5 --checkpoints mid --viewport 1280x720
pnpm gfx:capture -- --stages classic-s2 --checkpoints mid --filmstrip 12 --step 4   # 12 frames, 4 sim ticks apart
```
Flags: `--out dir`, `--port 4195` (own `vite preview`; 4173 refused), `--seed 7`, `--stages all|classic|core|ids`, `--hold-fire` (pilot never shoots: unit art without hit-flash), `--fast-forward`
(legacy 10x scroll, piles enemies up), `--query ...` (optional page query, e.g. `crt=off` or `graphics=high`; the legacy `?v8art=0` opt-out was removed in Phase 6), `--weapon wpn_flamer` (P1 plane = weapon; default MK-I Fire Shark). Needs `dist/` — it never builds. Stage ids: `classic-s1..s10`, `core-s1..s6`.
Files: `<stage>-<cp>-canvas.png` (playfield), `-page.png` (whole page), `-film-NN-canvas.png`, `manifest.json` (tick, segment, scroll).

Capture requires a free preview port and a build at least as recent as every file in `src/` and `assets/`.
Run `pnpm build` to refresh it, or pass `--allow-stale` to inspect an older build deliberately.
Capture continues after a checkpoint error and records errors in the manifest's `failures` array.
It exits 1 if any checkpoint fails, any requested canvas, page, or filmstrip PNG is missing, or the selection has no applicable checkpoints (Classic S1 has no boss capture).

The page clock is frozen and stepped by hand (Playwright fake timers), so the same seed and checkpoint give byte-identical PNGs.
Mid/late on Classic stages teleport the scroll cursor instead of fast-forwarding (no wave pile-up; waves in the skipped span do not spawn).
The pilot is invulnerable and auto-picks the first card of any Refit Bay draft. Driven through the v0.7 debug bridge `window.__FIRE_SHARKER__` (`src/app/debugBridge.ts`).

## Metrics
```
pnpm gfx:metrics -- agents/graphics-review/captures/baseline --ref <ref-original dir> --summary --md out.md --json out.json
pnpm gfx:metrics -- <dir> --assert        # plan §3.3 tests 1-4 per tagged frame; non-zero exit on failure
```
Per frame on the playfield resampled to 270x360 (refs: 240x210 native crop): S mean/p90, V p05/p95, %V>0.6, colours for 95% (3-bit),
unique colours, macro/micro σV and ratio, macro chroma σ. `--match` selects files (default `canvas`). Frame tags for `--assert`
(mixed-land / open-sea / industrial / bright) live in `STAGE_TAGS` and `OPEN_SEA` in `metrics.mjs`; boss frames are skipped.
`--assert` exits 1 if no matching, tagged non-boss frame is available to check.
`computeMetrics(img, { mask })` has a marked sprite-mask hook (per-pixel stats only); masks are not generated yet.
Test 4's "≤ 48 authored colours per stage" is content-level, not frame-measurable, and is not checked here.

## Contact sheets (headless bake, no browser)
```
pnpm gfx:sheet -- plane_flamer_p1_b enemy_tank_light --bg '#6f8f4a'
pnpm gfx:sheet -- enemy_ --sector classic_s2 --over agents/graphics-review/captures/baseline/classic-s2-mid-canvas.png --cols 10
```
Args are sprite ids or id prefixes; core sprites always, `--sector` adds sector packs. Writes `sheet-1x.png` (as baked), `sheet-4x.png`, `sheet.json`.

## Comparison board
```
pnpm gfx:compare -- --ours agents/graphics-review/captures/baseline --ref <ref-original dir> [--match mid-canvas] [--pairs classic-s6-mid:fireshark_md_demo_3]
```
Writes `board.html` (relative image paths) with captions and metric rows under each pair; open it in a browser.

Unit tests for the metric maths: `tests/tools/gfxMetrics.test.ts`.
