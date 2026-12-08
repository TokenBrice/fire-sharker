# C — Terrain & Backgrounds (lens report)

Evidence: code audit + new 1920×1080 captures (`agents/graphics-review/tmp/capture.mjs`: debug-bridge `startDirectCombat`, ×10 scroll fast-forward, boon-draft auto-dismiss) + `tmp/metrics.py`.

## 0. Measurements (native resolution)

Captures: 40 canvas+page sets (start/mid/late/boss, all 10 Classic stages, + Core S1 mid) in `ref-current/classic-*`, `core-s1-mid-*` (fast-forward piles up enemies; frames are busier than real play). Originals = MD frames ÷4, playfield crop 240×210. Ours = canvas resampled to 540×720 render-native. *9-bit colours* = colours covering 95 % of pixels after quantising to the MD's 3-bit/channel space (removes video noise from originals). *Macro σV* = std-dev of block-mean Value over 1/15-screen-width blocks (big-shape contrast); *micro σV* = mean in-block std (texture); *macro chroma σ* = same on an opponent-colour vector. Full per-frame table: `agents/graphics-review/tmp/metrics-output.md`.

| group | 9-bit cols | mean S | S p90 | V p95 | % V>0.6 | macro σV | macro/micro | macro chroma σ |
|---|---|---|---|---|---|---|---|---|
| Fire Shark, mixed land/sea (demo 3–6) | 20–28 | **0.62** | 0.93–0.99 | **0.83** | **39 %** | **0.233** | **1.79** | **0.189** |
| Fire Shark, open sea (demo 1,2,7,8) | 6–19 | **0.84** | 0.93–0.99 | 0.50 | 2 % | 0.045 | 0.44 | 0.116 |
| Ours, 13 frames (Classic S1–S10 mid, S3/S8 start, Core S1) | 11–21 | **0.33** | **0.32–0.44** | **0.47** | **2–4 %** | **0.070** (max 0.102) | **0.76** | **0.063** |
| Ours, open sea (S3 start, S8 start) | 11 | 0.39–0.40 | 0.43 | 0.47–0.48 | 3 % | 0.064 | 0.72 | 0.046 |
| Ours, desert S6 mid | 13 | 0.30 | 0.42 | 0.48 | 3 % | 0.089 | 0.96 | 0.077 |

What the numbers say:
1. **Hard value ceiling**: our V p95 is 0.42–0.50 on every stage; the only pixels above 0.6 are sprites/FX. Fire Shark land frames reach 0.83 and put ~39 % of pixels above 0.6.
2. **Hard saturation ceiling**: S p90 never exceeds 0.44 anywhere (a clamp, not an art choice). Our *sea* is S 0.39 vs theirs 0.84–0.93.
3. **No big shapes**: macro σV 0.07 vs 0.23 and macro chroma σ 0.06 vs 0.19 — 3× less large-mass separation. Macro/micro < 1 on every frame of ours: texture is as loud as shapes = "muddy/noisy".
4. **Not excess noise amplitude**: our micro σV (0.07–0.11) is *lower* than theirs (0.09–0.15; the MD sea is a high-contrast diagonal stroke). The difference is structure: theirs is regular, directional and tile-periodic on a saturated base; ours is aperiodic value-noise + Bayer dither.
5. **Palette size is not the problem** (11–21 vs 6–28 nine-bit colours). But raw unique colours are 10–22 k per frame because the always-on L0 sun-add / cloud-multiply / haze-mix pass (`atmosphereLightFilter.ts:451-472`) and non-integer scaling smear every authored colour into gradients.

## 1. Findings — ranked root causes

**F1 (dominant) — A global "figure-ground compression" law caps all terrain at S ≤ 0.45, V ≤ 0.48.** `TERRAIN_LIMITS` (`src/render/palette.ts:63`) is enforced three times: in palette data (all 16 `BIOME_THEMES`, `biomes.test.ts:144,179`), in every CPU rasteriser (tests `paletteBakery.test.ts:381-411,648`, `classicTilemaps.test.ts:92`), and on the GPU: water shader `maxValue 0.46` / `maxSat 0.45` (`renderer.ts:1273,2960`, `shaders/waterFilter.ts:9,53-60,120`) and `clampMaxValue(rgb, uCaps.x)` in the L0 atmosphere pass (`atmosphereLightFilter.ts:472`). Consequences: "Azure Archipelago" deep water is `#243340` (S 0.44, V 0.25); **every one of the 16 biomes uses the same grey foam** `#65–6d 73–7a 72–79` (S 0.10–0.17, V 0.47); the brightest sand in the game is `#78654b` (V 0.47) vs Fire Shark sand ≈ V 0.85. No art pass can fix this while the law stands.

**F2 — Terrain is per-pixel procedural shading, not tiles.** `AuthoredTileTerrainField.paintTerraceRows` (`authoredTileField.ts:2742`) calls one of 25 `sample*Hex` functions per 2× pixel (`:277-1990`): sin/cos "hill fields", `vnoise`, `ihash` micro-grain, then `pickRamp3/4/5` 4×4 Bayer dither between ramp stops (`:255`). Ramps are 4–6 stops spanning only ~0.2 V (e.g. sand `#362c20`→`#78654b`, `:120-125`). Result: dithered mush with no pixel clusters, highlights or material identity.

**F3 — Coarse semantic grid, ≤ 8 materials per stage, no land↔land transitions.** Classic maps are 20 cols × 13.5 logical px (27 native — not a multiple of 8/16) by 16 px rows (`classicTilemaps.ts:15-17`). Per-stage composition (parsed from the row data):

| stage | rows | distinct rows | kinds | top kinds |
|---|---|---|---|---|
| S1 | 256 | 158 | 8 | DIRT 59 %, RUBBLE 9 %, WALL 9 % |
| S2 | 256 | 118 | 5 | WATER 26 %, FOREST 26 %, GRASS 24 %, TARMAC 21 % |
| S3 | 272 | 55 | 4 | WATER_DEEP 80 % |
| S6 | 288 | 82 | **2** | DESERT 77 %, WALL 23 % |
| S8 | 288 | **30** | 4 | WATER_DEEP 84 %, SHALLOW 12 % |

Edges are only handled for solid↔water (`paintShoreBevelPixel`, 3–5 px bevel, `:1992-2250`); grass↔forest↔tarmac↔dirt are hard 13.5×16 staircases (`classic-s2-late-canvas.png`); even coastlines and chasm rims follow the cell staircase (`classic-s3-mid-canvas.png`, `classic-s4-start-canvas.png`) instead of Fire Shark's free-curving foam-edged coasts. A Fire Shark stage uses hundreds of unique 8×8 BG tiles; we have 2–8 materials × a flip bit.

**F4 — Almost no set-pieces/props.** The whole game owns ~16 prop sprites (palm ×3, radar/barge, gantry ×2, vat ×2, ruin ×2, ice spire ×3, pylon/arch ×4; `propsS2S6.ts:713-760`). Classic stages emit only one stamp kind, procedural `'canopy'` circles (`authoredTileField.ts:3276`). Bunkers/hangars are single-cell tile samplers (`sampleBunkerHex`, `:1833`) that cannot cast a shadow outside their 27×32 cell — no long diagonal bunker shadows, parked aircraft, deck markings or beach palms.

**F5 — Decals are deliberately invisible.** `napalm_scorch_*` capped at alpha ≤ 102 and V ≤ 0.35 (`terrainAndFx.ts:10`), drawn at alpha 0.9 (`renderer.ts:3216`) over V ≤ 0.48 ground → ~10 % value delta. Fire Shark's craters are bold near-black/maroon blotches.

**F6 — Weak or absent animation/parallax identity.** Water motion is a shader ripple capped at caustic ≤ 0.06 (`waterFilter.ts:9`); shore foam is a static raster bevel. The 0.55–0.85× deep layer (`biomes.ts`) shows only through water/chasm in the same dark band, so depth does not read.

**F7 — Presentation softening (shared with display lens).** Default `displayScaleMode: 'sharp_fit'` (`filters.ts:33`): 756×1008 canvas at 1920×1080 = 1.4 screen px per native px, uneven pixels.

## 2. Target — "Fire Shark level or better", measurable

Per mixed-terrain capture, sprites masked:
- V p95 ≥ 0.75, V p5 ≤ 0.15; ≥ 20 % of pixels V > 0.6.
- Mean S ≥ 0.45; dominant water S ≥ 0.6; sand/concrete may stay S 0.15–0.35.
- Macro σV ≥ 0.18 and macro/micro ≥ 1.5 (big shapes beat texture); macro chroma σ ≥ 0.15.
- ≤ 48 authored colours per stage background (≈ 3 sub-palettes × 16), raw unique colours per frame ≤ 512 *before* optional lighting (no continuous tone smear).
- Every material boundary has an authored transition (shoreline = dark wet band + light foam band ≥ 2 logical px, animated ≥ 4 frames; forest edge = irregular canopy silhouette; road/tarmac = kerb).
- Variety: ≥ 150 unique 16×16-native tiles per stage; no 64×64-px block repeated more than twice on one screen; ≥ 4 materials per stage.
- Set-pieces: ≥ 1 landmark every 1–1.5 screens (360–540 logical px) → 8–12 per stage, ≥ 3 distinct landmark types per stage.
- Ground objects: bunkers/buildings cast hard 1-colour shadows offset ≥ 6 logical px along a single stage sun direction; craters ΔV ≥ 0.25 vs ground.
- Bullet readability preserved by a *measured* contrast test against captured backgrounds (see P0-1), not by darkening the world.

## 3. Recommendations

**P0-1 Replace the terrain value/saturation law (S, needs owner sign-off).** Retire `TERRAIN_LIMITS` as a ceiling; keep the magenta forbidden band (H 275–345°) for terrain and the 4 CVD matrices. New rules: terrain S ≤ 0.85, V ≤ 0.90; and a new `tests/render/bulletContrast.test.ts` that composites every L6 bullet sprite over sampled terrain tiles of each biome and requires luminance contrast ≥ 3:1 for the outline-or-core ring (bullets already carry 2 px `#160520` outlines + white cores — outlines, not a dark world, are the Toaplan answer). Rewrite: `palette.ts:63,123`, `biomes.test.ts:144,164-179`, `paletteBakery.test.ts:381-411,648`, `classicTilemaps.test.ts:92`, water `maxValue`/`maxSat` (`renderer.ts:1273,2960`, `waterFilter.ts`), `uCaps.x` clamp. `high_contrast` mode may keep a darker variant.

**P0-2 Authored tile pipeline replacing per-pixel samplers (L).** Keep `TerrainRibbon`'s toroidal 540×780 buffers and incremental row painting — but `paintTerraceRows` becomes a blit from a CPU-side decoded stage tileset instead of calling `sample*Hex`. **0 B extra VRAM** (tilesets live in RAM, ~1 MB each, only the active stage). Base cell **8×8 logical (16×16 native)**, authored as 16×16-logical metatiles; visual map 34 cells (272 px) wide, 1 px cropped each side. Tileset per stage 256–512 tiles (512×512 RGBA sheet ≈ 1 MB, PNG ≈ 60–150 KB). Animated tiles: water 4–8 frames, shore foam 4 frames, at 8 fps by swapping tile ids in the ring buffer for rows on screen.

**P0-3 Decouple visual map from the sim semantic grid (M).** Keep the 20-col `SemanticTileKind` grid as gameplay truth (no golden-hash changes); author the visual map independently and add a test that every semantic cell agrees ≥ 90 % (water vs solid) with the visual layer under it. Required-by-visual note: no sim changes.

**P0-4 Authoring format: LDtk (M).** Its IntGrid layer maps 1:1 onto the existing semantic kinds; **auto-layer rules** give land↔land and land↔water transitions (47-blob/“Wang” rules) for free; an Entity layer places landmarks/props. Build step: LDtk JSON → `Uint16Array` TS module. Fallback: Tiled + Wang sets. Art: hand-pixeled tilesets; procedural code may generate first-pass bases, but the committed PNG is the source of truth and gets cleaned by hand (clusters, no isolated pixels, no dither between stops closer than ΔV 0.12).

**P1-1 Biome palette structure (S per biome).** 3 sub-palettes × 15 colours + shared black: e.g. Coast — sea S 0.7–0.9, V 0.35–0.65 + foam V 0.95; sand S 0.2–0.35, V 0.70–0.90; canopy S 0.55–0.8, V 0.15–0.45. Materials ≥ 0.2 V apart at mid-tone so masses separate in greyscale; per-biome foam.

**P1-2 Set-piece kit + cadence (L).** Multi-tile landmarks with baked cast shadows (single stage sun, ≥ 6 px offset): airfields with parked planes, carrier decks, piers, bunker clusters, tank farms, radar, bridges, rail yards. 8–12 per stage. Replace `sampleBunkerHex`/`HANGAR_BLUE`/`OVERPASS` samplers with entity art.

**P1-3 Decals (S).** Craters/scorches: alpha 1.0, 2–3 dark colours, ΔV ≥ 0.25, persist ≥ 30 s on screen-scroll; 4 size variants; rubble husks keep shadow. Drop the alpha ≤ 102 / V ≤ 0.35 rule in `terrainAndFx.ts`.

**P1-4 Layers (M).** L0a far (0.5–0.8×, sea floor/chasm, darker), L0c main 1.0×, plus a sparse cloud overlay layer (1.3–1.6×, ≤ 15 % coverage, above ground under air units) for depth; remove the always-on L0 sun/haze/cloud-shadow pass or quantise it to ≤ 2 discrete steps so authored colours survive.

**P2-1** Integer 3× presentation mode (360×3 = 1080) as default where height permits (coordinate with display lens). **P2-2** Optional ±9 px Toaplan horizontal camera drift with a 288-px-wide map — *gameplay-touching* (screen↔world mapping), only if owner wants it. **P2-3** Core sectors: port S1–S6 to the same tile pipeline after Classic.

Budgets: VRAM unchanged; add a RAM test (≤ 2 MB decoded tileset per active stage); `dist` +≈1–1.5 MB PNG; CPU per row drops (blit vs ~10 noise evals/px).

## 4. Risks / open questions

1. **Bullet readability on bright ground** is the real reason the law exists; P0-1's contrast test must land in the same PR as the brighter art, plus a playtest on S6 (77 % desert).
2. **Provenance:** `classicTilemaps.ts:3-9` states the Classic maps are "transcribed from the stitched plane-B maps of the original game (RE artifact)". Re-authoring visuals on top of 1:1 original layouts is a legal/originality risk; recommend new original layouts for the visual layer (and owner decision on the semantic grid).
3. Art production capacity: ~10 tilesets × 256+ tiles + 30–40 landmarks is the largest cost in the whole visual plan; decide hand-pixel vs generated-then-cleaned, and who reviews.
4. Golden replay hashes stay valid only if P0-3 leaves the semantic grid untouched — confirm.
