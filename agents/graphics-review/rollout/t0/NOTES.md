# t0 — stage tile-kit runtime + stage-parameterised tilegen

- `classic_s2-before-after-start-mid-late-1x.png`: pairs (before | after) at start, mid, late, `?v8art=1`, resampled to 270x360.
  The captured canvases were byte-identical before and after for classic-s2 and classic-s3 (control), flag on and off
  (12/12 files, `cmp`), and `node tools/tilegen/stage/build.mjs classic_s2 --check` reports all three assets identical.
- `sea-ramps-{1,3}x.png`: the woven sea (`tools/tilegen/stage/seaRamps.mjs`) in the three preset tone ramps: harbour navy (Stage 2),
  tropical turquoise, arctic slate. Dark patch / deep weave / shelf / foam edge bands.
- `smoke-classic_s3-turquoise-{1,3}x.png`: the unedited template config built for classic_s3 from a synthetic kit in the roll-out
  `kit.{png,json}` shape (Stage 2 PixelLab tiles re-saved in the target palette) with the turquoise ramp
  (`node tools/tilegen/stage/smoke.mjs classic_s3 tropicalTurquoise --preview <dir>`). Pipeline proof only, not a stage look:
  the template applies no canopy clean-up, so copses show the raw Wang squares.
