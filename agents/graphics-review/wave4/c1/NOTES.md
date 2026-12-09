# c1 — optional CRT / scanline present pass (D12)

Captures: Classic Stage 2 mid, `?v8art=1&graphics=high&crt=off|scanlines|crt` (headless Chromium is SwiftShader,
so `graphics=high` forces the present pass the way hardware WebGL gets it by default), port 4342.

- `s2-mid-<viewport>-<mode>.png` — full playfield canvas at native size (810×1080 = 3×, 1080×1440 = 4×).
- `crop-<viewport>-off-scanlines-crt.png` — 360×300 native-size crops side by side (off | scanlines | crt).
- `zoom4x-1080-off-scanlines-crt.png` — 96×96 native crop at 1080p, nearest ×4: 2 lit + 1 dim rows per logical row,
  R/G/B grille columns in `crt`, bright flame cores spill into the dim rows (no dark gaps on white).

Mean sRGB luma of the full canvas (off / scanlines / crt): 1080p 55.93 / 55.74 / 55.26; 1440p 55.93 / 55.77 / 55.22
(scanlines −0.3%, crt −1.2% incl. vignette).
