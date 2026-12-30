# tools/gfx — visual measurement harness (plan §5.1)

Plain Node ESM, no extra dependencies (own PNG codec on `node:zlib`). Output defaults to `agents/graphics-review/captures/<label>/` (gitignored).
Reference frames (`agents/graphics-review/ref-original/`) are read in place, never copied or committed.

## Capture — `pnpm build` first, then:
```
pnpm gfx:capture -- --label after-0.4                          # 20 stages x start/mid/late/boss, 1920x1080, ~1 min
pnpm gfx:capture -- --stages classic-s6,core-s5 --checkpoints mid --viewport 1280x720
pnpm gfx:capture -- --stages classic-s2 --checkpoints mid --filmstrip 12 --step 4   # 12 frames, 4 sim ticks apart
```
Flags: `--out dir`, `--port 4195` (see below), `--seed 7`, `--stages all|classic|core|ids`, `--hold-fire` (pilot never shoots: unit art without hit-flash), `--no-iframes` (clear invuln frames before screenshots so planes render without invuln-blink dim), `--fast-forward`
(legacy 10x scroll, piles enemies up), `--query ...` (optional page query, e.g. `crt=off` or `graphics=high`; the legacy `?v8art=0` opt-out was removed in Phase 6), `--weapon wpn_flamer` (P1 plane = weapon; default MK-I Fire Shark), `--p2-weapon <id>`, `--level 1..6`, `--upgrade-mask <int>`. Needs `dist/` — it never builds. Stage ids: `classic-s1..s10`, `core-s1..s10`.
`--port` sets the port of capture's own `vite preview`. Without it capture uses `PLAYWRIGHT_PORT`, then `4195`. `4173` is always refused because Playwright uses it by default.
For parallel captures, give each its own `--port`.
With `--terrain-only`, capture also writes `<stage>-<cp>-terrain.png` and `-film-NN-terrain.png` beside the usual images.
The renderer hides combat and redraws at the same frozen tick, then restores combat before the page screenshot or next step.
The manifest records `terrainOnlyCompanions` and `holdFire`. A missing bridge method, changed tick or missing companion fails capture.
Use a fresh label for each run. Reusing a directory leaves stale PNGs, which `gfx:metrics --assert` rejects.

Files: `<stage>-<cp>-canvas.png` (playfield), `-page.png` (whole page), `-film-NN-canvas.png`, `manifest.json` (per frame: tick, segment, scroll, every PNG written in `files`, and the tick of each `filmstrip` image).

Capture requires a free preview port and a build (`dist/index.html`) at least as recent as `index.html`, `vite.config.ts` and every file in `src/`, `assets/` and `public/`.
Run `pnpm build` to refresh it, or pass `--allow-stale` to inspect an older build deliberately.
Capture continues after a checkpoint error and records errors in the manifest's `failures` array.
It exits 1 if any checkpoint fails, any requested canvas, page, or filmstrip PNG is missing, or the selection has no applicable checkpoints (Classic S1 has no boss capture).
Ctrl-C or `SIGTERM` records the interruption in the manifest, closes the browser and server, and exits 130 or 143.

The page clock is frozen and stepped by hand (Playwright fake timers). CSS animations in the cabinet can still vary in full-page screenshots outside the arena sequence.
Mid/late and `arena` approach on Classic stages purge active transient entities (non-boss enemies, enemy bullets, player shots, pickups, and non-permanent hazards) before teleporting the scroll cursor instead of fast-forwarding (no wave pile-up and no opening-wave ground units ghosting onto destination terrain; waves in the skipped span do not spawn).
The pilot is invulnerable and auto-picks the first card of any Refit Bay draft. Driven through the v0.7 debug bridge `window.__FIRE_SHARKER__` (`src/app/debugBridge.ts`).

### Core segments and mechanics

```
pnpm gfx:capture -- --port 4950 --label mechanics --stages core-s8,core-s9 --checkpoints mech --hold-fire
pnpm gfx:capture -- --port 4950 --label setpieces --stages core --checkpoints start,mid,late,boss,setpieces
pnpm gfx:capture -- --port 4950 --label storm --stages core-s8 --checkpoints seg2,seg2@290 --filmstrip-at seg2@290 --filmstrip 8 --step 3
```

`seg0` through `seg7` launch the zero-based Core segment directly through the debug bridge. They default to segment tick 150.
Use `seg<N>@<tick>` to select a positive segment tick. The harness records `segmentTick` in the manifest and fails if it misses that tick.
The segment clock pauses during hit-stop and resets between elastic transit subwaves. Direct launches start with fresh world scroll.
`setpieces` expands per Core stage to its ground set-piece checkpoints (`seg2@300`, `seg4@300`, `seg6@300`; `seg1@300`, `seg3@300`, `seg5@300` on Core S2 and `seg2@300`, `seg4@300`, `seg5@300` on Core S10) so they can be captured in one command alongside `start,mid,late,boss`.
`mech` selects the S8 Storm Wall lightning at `seg2@295` and the S9 blast doors at `seg2@510`, skipping other stages.
Use `--hold-fire` to keep the doors intact. These checkpoints use the segment clock and ignore `--wait`.
Classic stages skip Core segment, `setpieces`, and `mech` checkpoints.

### Classic boss arrival

```
pnpm gfx:capture -- --port 4950 --label c10 --stages classic-s10 --checkpoints arena,boss --terrain-only --viewport 1280x720
pnpm gfx:capture -- --port 4950 --label arenas --stages classic --checkpoints arena --terrain-only --viewport 1280x720
```

`arena` runs one continuous approach and fight per Classic stage from C2 through C10. It skips Core and C1.
The harness jumps once in segment 0, 120 px before the last full screen, then lets the simulation scroll and spawn the boss.
`boss` still launches the boss segment directly. Include both checkpoints for a comparison.

| File suffix before `-canvas.png`, `-page.png` or `-terrain.png` | Moment | C10 stage scroll |
| --- | --- | ---: |
| `-boss-approach` | One screen before transition | 4,440 px |
| `-boss-arrival` | First active boss tick | 4,801 px |
| `-boss-5s` | Boss segment tick 300 | 5,100 px |
| `-boss-20s` | Boss segment tick 1,200 | 6,000 px |
| `-boss-wreck` | Reactor rings at wreck age 68 | 6,001 px |

Use `stageScrollPx` and `segmentTick` in the manifest to compare frames. During hit-stop both pause while `tick` advances.
The original segment-local `scrollPx` resets to zero at entry. Arena shots disable CSS animations in the cabinet and boss bar.
After the 20-second shot the harness zeroes live core HP and waits for the simulation to settle defeat and advance the wreck.
An early kill, timeout or missed frame fails capture. Use `--hold-fire` if a stronger loadout kills the boss too soon.
Add `--filmstrip-at arena --filmstrip 12 --step 30` to sample the approach. The strip must fit within 360 ticks.
Omit `--wait` and `--fast-forward` for this sequence.

## Metrics
```
pnpm gfx:metrics -- agents/graphics-review/captures/baseline --ref <ref-original dir> --summary --md out.md --json out.json
pnpm gfx:metrics -- <dir> --assert        # plan §3.3 tests 1-4 per tagged frame (pre-light 512-colour cap); non-zero exit on failure
pnpm gfx:metrics -- <dir> --assert --lit  # post-lighting captures (tests 1-3, omits pre-light T4 512-colour cap)
```
Per frame on the playfield resampled to 270x360 (refs: 240x210 native crop): S mean/p90, V p05/p95, %V>0.6, colours for 95% (3-bit),
unique colours, macro/micro σV and ratio, macro chroma σ. `--match` selects files (default `canvas`). Frame tags for `--assert`
(mixed-land / open-sea / industrial / bright) live in `STAGE_TAGS` and `OPEN_SEA` in `metrics.mjs`; boss frames are skipped.
`--assert` exits 1 if no matching, tagged non-boss frame is available to check.
In a directory with a capture `manifest.json` it also exits 1 if the manifest records a failure, a measured PNG is not listed in it, or a listed one is missing.
Unknown flags and a run without input exit 2.
Only `start`, `mid` and `late` frames (and their filmstrips) carry tags. `--assert` skips `arena` (`<stage>-boss-*`), `setpieces`, `seg<N>` and `mech` frames,
so a directory holding only those exits 1 with "no applicable tagged frames found". Capture `start,mid,late` alongside them, or run metrics without `--assert`.
For `arena` and `setpieces` the automatic check is capture itself, which exits 1 on a missed tick or a missing frame. Review the art by eye.

### Separating terrain from combat

```
pnpm gfx:capture -- --label sea-test --stages core-s2 --checkpoints mid --terrain-only --filmstrip 3
pnpm gfx:metrics -- agents/graphics-review/captures/sea-test --paired --summary --json agents/sea-test.json --assert
pnpm gfx:metrics -- agents/graphics-review/captures/sea-test --terrain-only --assert
```

- Default metrics use the composited canvas. Holding fire changes enemies and effects too, so it cannot isolate terrain.
- `--terrain-only` measures just the rendered terrain PNGs. Both views include any filtering applied to their layers. T4 counts rendered RGB triples. The 48-colour authored palette limit requires a separate content check.
- `--paired` selects canvas files and requires the corresponding terrain PNG for each. Use `--match mid` to narrow the selection. Summary groups stay separate by view. With `--assert`, **both** views must pass the existing tagged checks. Failures identify the view, tag and threshold. Missing inputs fail with exit 1. Combining the two modes exits 2.
- The paired table reports the fraction of logical pixels whose RGB changed and mean absolute change in HSV value (0–1) over those pixels. This includes shadows, effects and filtered edges. A hue-only change can have zero value contrast. JSON adds `scope` per row and `combat` diagnostics on each composite row.
- For exposed background texture, any changed pixel excludes its entire 18×18 block. The table gives retained block count and value spread between and within clear blocks. No clear blocks or no changed pixels yields `n/a` for the corresponding statistic (`null` in JSON). The standalone `computeMetrics(img, { mask })` excludes marked pixels from colour statistics and touched blocks from all texture statistics. It rejects masks leaving no sample.

For sea lighting, compare terrain macro and micro spread at the same scroll position across runs. Inspect filmstrips for repeated bands or shimmer.
If only the composite fails T4, inspect translucent layering. If terrain also fails, inspect shading and filters before changing art.
Use changed area and value contrast to flag scenes for review at 1×. These diagnostics have no pass threshold and cannot identify individual bullets.
Run `tests/render/bulletContrast.test.ts` and inspect combat in all five vision modes for projectile separation.

## Contact sheets (headless pack slicer + core bakery, no browser)
```
pnpm gfx:sheet -- v8s_plane_flamer_p1_ --pack v7-planes-props --bg '#6f8f4a'
pnpm gfx:sheet -- bullet_enemy_ --core --cols 8
pnpm gfx:sheet -- v8s_ --pack s2-ground,s2-air --over agents/graphics-review/captures/baseline/classic-s2-mid-canvas.png --cols 10
```
Args are sprite ids or id prefixes (matched against sprite id and pack `replaces`). `--pack <id[,id...]|all>` slices committed packs from `assets/sprites/packs.json` directly; `--core` (or omitting `--pack`) bakes core/FX sprites from `proceduralBakery.ts`, the only mode that starts Vite. `--bg` takes `#rrggbb`. Writes `sheet-1x.png` (native scale), `sheet-4x.png`, `sheet.json`.

## Comparison board
```
pnpm gfx:compare -- --ours agents/graphics-review/captures/baseline --ref <ref-original dir> [--match mid-canvas] [--pairs classic-s6-mid:fireshark_md_demo_3]
```
`--pairs` takes file stems, not paths. Writes `board.html` (relative image paths) with captions and metric rows under each pair; open it in a browser.

Unit tests for the metric maths: `tests/tools/gfxMetrics.test.ts`.
