# h1 — arcade cabinet HUD / frame / overlays (D12), behind `?v8art=1`

Flag: `src/ui/v8ui.ts` puts `fs-v8ui` on `<html>` when `?v8art=1` (mirrors `isV8ArtEnabled()`; ui/ may not import render/).
Every rule in `src/ui/styles/v8cabinet.css` is scoped under it; flag off = v0.7 look, no markup/testid/focus changes.

- Frame: gunmetal panelling tile (`assets/ui/bezel-plate.png`, 128×64, brick-staggered plates, rivets, vents, brass
  number plates) fills the whole cabinet incl. the old black voids; hazard-tape pillars hug the playfield; thin lit
  brass rim (outline / brass-4 / brass-2 / outline / gunmetal frame). Bezel px = playfield px (`--bz` 2/3/4 at 720/1080/1440p).
- Wings: riveted 9-slice score panels (`panel-frame.png`), `Sharker Pixel` font (own 5×7 glyphs → woff2), shaded score in a
  recessed screen, sprite-style life (red / ochre P2 / off) and bomb icons, bold segmented gauges and P pips. Wings
  widen to 300 px (450 px, zoom 1.5 at 1440p). Colours from units.json ramps (brass_bronze, livery_red, canvas_cream, crane_gunmetal).
- Boss bar: metal frame strip, pixel-font shaded red name, 16 px segmented armour bar with metal channel, pixel timer.
- Overlays: pause / debrief / game over on riveted plate 9-slice (`plate-frame.png`) with shaded stencil headings and
  hazard underline; Refit Bay re-skinned with rivets + palette only (geometry contract untouched).
- Playfield text: `pixelFont.ts` two-tone (lifted top 3 rows / deepened rest) + 1 px dark drop edge under the flag; stage,
  caution, phase and clear banners float as stencil text sliding in (`v8FloatBanner.ts`, slide offsets in
  `arcadeBanners.ts`), WARNING! keeps short hazard tapes only the width of its text. The duplicate DOM banner text
  is visually hidden under the flag (aria-live + testid kept; audio caption chip still shown).

Checked 1280×720, 1280×800, 1600×900, 1920×1080, 2560×1440 in solo and 2P: no horizontal overflow in wings/panels/modals.
Captures: `node tools/uiart/captureUi.mjs --port 4341 --out <dir> --viewports 1920x1080,1280x720 --modes solo,coop`.
