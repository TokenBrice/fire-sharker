# Task g9 — v0.8 Title Screen Art (Owner Decision D12)

Flag-gated behind `?v8art=1` (`isV8UiEnabled()` / `html.fs-v8ui`); flag off leaves the v0.7 Flight Deck 100% unchanged.

## Deliverables
1. **Logo (`assets/ui/title/logo.png`, 234×66 logical px):** Chunky bevelled steel-chrome & white-hot-to-crimson flame-band arcade logotype (`FIRE SHARKER`) with integrated crimson dorsal shark fin (twin MK-I cream livery stripes + rivets), roaring flame tongues, dark `#0b0d1a` outline, and 3D drop block. Built deterministically in `tools/uiart/title_logo.mjs` across 4 look-and-fix rounds.
2. **Hero Key Art (`assets/ui/title/hero-*.png`, 640×352 / 640×180 logical px):** 43 unique colours (`<= 48`), 100% locked to `assets/ui/title/palette.json` (derived from `units.json` + `classic_s2.json`), 0 forbidden magenta pixels.
   - Layer 0 (`hero-sea.png`): coded Stage-2 dense diagonal woven sea (`weaveA`) + twilight sunset horizon.
   - Layer 1 (`hero-coast.png`): cleaned, OKLab palette-locked PixelLab burning coastal harbor, oil tanks, and enemy warships on the dark woven sea, with darkened upper-left logo safe area and lower menu safe area.
   - Layer 2 (`hero-smoke.png`): cleaned, palette-locked PixelLab rising battle smoke plumes + ember sparks.
   - Layer 3 (`hero-planes.png`): hand-authored pixel-grid banking hero **MK-I Fire Shark** matching `assets/sprites/v7-planes-props` (`v8s_plane_flamer_p1_b0`: crimson hull, painted white shark-mouth teeth on cowling, silver spinner + prop blades, bright blue glass canopy, twin cream wing stripes, cream tail band), flanked by P2 amber and P1 crimson wingmen.
   - Layer 4 (`hero-flame-0..2.png`): 3-frame animated D10 white-hot gold/orange flamethrower stream.
3. **Attract / Idle Treatment (CSS-only within UI layer):** Slow parallax drift across sea, coastline, smoke, and planes; pixel-stepped 3-frame flamethrower flicker; alpha-masked diagonal logo glint sweep; blinking `PRESS START` in `Sharker Pixel`. Freezes completely static under `prefers-reduced-motion: reduce` and `data-reduced-flash="on"`.
4. **Plane-Select Card Sprites (`assets/ui/title/planes/wpn_*_p{1,2}.png`, 46×48 logical px):** Integer-scaled 1:1 `--px` extracts from `v7-planes-jets` and `v7-planes-props` (with prop/exhaust & air shadow) replacing legacy schematics visually under `?v8art=1` while preserving DOM `schematic-*` testids. Supports P1 crimson, P2 amber, and dual P1+P2 wingman co-op display.

## PixelLab Spend
- **100.0 subscription generations used** (of 250 budget; $0.00 USD credit touched) across 5 cached `/generate-image-v2` jobs under gitignored `agents/graphics-review/phase1/p1c/raw/g9-title/`: `hero_scene_v1..v3` (3×25), `hero_smoke_v1` (15), `hero_warship_v1` (10). Cleaned intermediate sources committed in `assets/ui/title/sources/`.

## Look-and-Fix Rounds
- **Logo:** R1 initial lockup → R2 removed detached bottom flame, balanced SHARKER width to dorsal fin → R3 fixed flame root pinhole, added chrome horizon crease & fin rivets → R4 deepened 3D drop shadow in-context.
- **Hero Key Art & UI:** R1 plane roll sign & flamethrower shape → R2 corrected 3/4 banking pitch & wingman spacing → R3 bold painted cowling shark teeth, subtle prop arcs, horizon/smoke seam fixes → R4 framed hero plane cleanly inside unobstructed showcase above sortie strip, fixed Vite static URLs for plane card sprites → R5 eliminated active-card vertical scroll clipping at 720p/1080p/1440p and feathered upper-left sky seam.
