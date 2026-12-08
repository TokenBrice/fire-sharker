# A — Render Technical Envelope Audit

Seat A (technical envelope). This audit is read-only. Pixel statistics come from `agents/graphics-review/ref-*` frames, cropped to the playfield and sampled with HSV.

## 1. Findings: root causes, ranked

**Direct answer to the owner:** the VRAM budget is too strict in absolute terms. 22 MB is under 1% of the memory even a 2015-era iGPU can address, and the Steam Deck has 16 GB unified. **But VRAM is not what makes the game look bad today.** The Core albedo page uses only 576 of 1024 rows (`IMPLEMENTATION_PLAN_V0.7.md:160-161`), and sector packs leave 260–296 of their 512 rows free (`V0.4.md:49`). What actually drains colour from the image is a stack of **colour-law clamps**, plus a **presentation path that never lands on integer scale**. The budget will start to bind once sprites grow to Fire Shark size, because that means about 2.5× the area plus more frames.

| # | Root cause | Evidence |
|---|---|---|
| 1 | **The terrain is clamped dark and grey three separate times.** Bake time: `TERRAIN_LIMITS` S≤0.45, V≤0.48 (`palette.ts:60`). Terrain shader: `clampMaxValue(rgb, 0.52)` (`atmosphereLightFilter.ts:472,659`; `renderer.ts:1287,2990`). Water shader: V≤0.46 with caustics ≤0.06 (`waterFilter.ts:9,188,414`; `renderer.ts:1273,2960`). | Measured on our frames: mean S 0.14–0.39, p95 V 0.36–0.57, and only 0.2–3.5% of pixels have V>0.7. Fire Shark MD: median S 0.32–0.97, p95 V 0.80–0.84 on land stages, and 21–55% of pixels have V>0.7 (sand, foam). Our whole frame sits in a 0.16–0.40 value band (p05–p95). Fire Shark spans 0.01–0.84. |
| 2 | **`chromaGate` desaturates hues 258°–352° to S≤0.14 whenever V>0.22,** on L0 terrain, L2a ground/boss and L3 air units (`chromaGate.ts:17-20`). It adds to `FORBIDDEN_BULLET_BAND` 275–345° (`palette.ts:58`). | About 26% of the hue wheel is effectively banned outside enemy bullets: violet, purple, rose and crimson up to 352°. This is unnecessary. L6 bullets already draw above every filtered layer, with a dark outline and a white core. |
| 3 | **Player fire is composited at 0.70 alpha (0.40 in 2P) and capped at 35% coverage** (`palette.ts:45-48`; `readability.test.ts:198-212,364,544-702`). | Weapons are 30% see-through, so terrain dither shows through every flame and beam: the muddy look in `v02-combat-flame-lv6`. Fire Shark's shots and flames are fully opaque. Enemy bullets (L6) are always above L4, so the alpha buys no bullet readability. |
| 4 | **The presentation never hits integer scale on a 16:9 screen.** The 52 px boss strip plus 6 px padding and gaps (`arcade.css:421,479-481`) shrink the well below 720/1080/1440 px tall. Default `sharp_fit` mode (`filters.ts:30`, `format.ts:325-440`) then gives **0.9× at 720p (bilinear downscale)**, 1.4× at 1080p and 1.9× at 1440p. | At 1280×720 the 540×720 backbuffer is shrunk to 486×648 with plain bilinear (`sharpBilinearFilter.ts:47-52`), which blurs every pixel. At 1080p the playfield is 756×1008, 36.7% of the screen area. |
| 5 | **Pixel density is mixed and noisy.** The backbuffer is 540×720 (`display.ts:7-13`). Legacy 1× sprites are drawn at scale 2 next to native 2× sprites (`renderer.ts:8`). Bake-time Bayer4 dither appears in 78 places (`px2x.ts:73-120`). A 1-texel rim light runs on L2a/L3 (`atmosphereLightFilter.ts:477-484`). | Detail at half a logical pixel, shown at 0.9× or 1.4×, reads as shimmering noise instead of shape. Fire Shark uses one chunky pixel grid with flat colour masses. |
| 6 | **Nearest-neighbour sprites rotate freely** (`renderer.ts:3373,3389,3562,4097,4710`); only bullets are quantised to 16 directions (`4926`). | Jagged, shimmering edges. Fire Shark uses pre-drawn direction frames. |
| 7 | **Small sprites and effects:** player 16–28/270 px (6–10% of width) vs Fire Shark's ~30/240 (12.5%). Explosions 16 px/5 frames and 32 px/6 frames (`terrainAndFx.ts:1800-1803`); shadow alpha 0.42 (`renderer.ts:622`). | Fire Shark: 48–64 px explosions, near-opaque shadows. |
| 8 | **Budgets shaped the culture:** "0 B extra VRAM" as a goal (V0.4–V0.6 plans), 1024×512 sector pages, cold/warm bake <650/<150 ms (`bakeryUnits.test.ts:816-817`), SwiftShader `p95Frames ≤ 2.0` (`v01a.spec.ts:107`). | Art passes optimised for reuse and CPU-rasteriser speed. Hardware-GPU users already get `high` (`renderer.ts:2349`). |

**On 270×360 vs 240×320:** keep 270×360. 360 divides 720, 1080, 1440 and 2160 exactly (2×, 3×, 4×, 6×); 320 does not divide 1080. The resolution is fine. What is wrong is the chrome around it and the art density inside it.

**Layer order** (L0a–d terrain → L1 ground FX → L2a ground/boss, L2b air shadows → L3 air → L4 player fire RT → L5 explosions/pickups → L6 bullets → L7 hitbox → L8 in-world HUD) is sound. **The post chain costs more than it gives.** Up to six full-screen FBO passes (three lighting passes, water, the player-fire RT, the present pass) mostly *remove* contrast: haze up to 16% over the top 44% of the field, cloud shadows up to 18%, the value caps, and `chromaGate`.

### Every visual constraint

| Constraint | Where enforced | Current | Visual cost | Recommended |
|---|---|---|---|---|
| Sim playfield | `sim/constants.ts:18-21`, `palette.ts:24-28` | 270×360, 30 px tiles | none | **Keep** |
| Backbuffer | `content/display.ts:7-16`, `renderer.ts:1667-1673` | 540×720, `resolution:1`, AA off | mixed 1×/2× density | Keep the buffer; standardise art on a **1× logical "fat pixel"** grid, with 2× only for FX and highlights |
| Cabinet chrome | `arcade.css:421,479-481` | 52 px strip, 6 px padding, wings 176–236 px | breaks integer scale | Well height = viewport height; boss bar moves into a wing or in-field |
| Scale mode | `filters.ts:30`, `format.ts:325` | `sharp_fit`, ±3% snap | 0.9× blur at 720p | Integer-first; sharp-bilinear only at 1080p (1.5×) |
| Present filter | `sharpBilinearFilter.ts:47-62` | bilinear below 1× | blur | Never downscale; at <1× fall back to `integer` k=1 with a cropped HUD |
| Terrain bake clamp | `palette.ts:60`; tests `bakeryWeaponsFx:584`, `classicTilemaps:92`, `paletteBakery:381,648` | S≤0.45, V≤0.48 | grey, dark | Replace with a **relative law**: terrain mean luminance ≤0.55, V up to 0.90 in ≤20% of pixels, S up to 0.95 when V<0.6 |
| Terrain shader cap | `atmosphereLightFilter.ts:472,659`; `renderer.ts:1287,1810,2990` | V≤0.52 (0.44 HC) | caps highlights | Remove (1.0); HC 0.85 |
| Water cap | `waterFilter.ts:9,188,414`; `renderer.ts:1273,2960` | V≤0.46, caustic ≤0.06 | no foam | V≤0.95, caustic ≤0.25 |
| Haze, clouds, sun | `atmosphereLightFilter.ts:451-469` | haze ≤0.16, clouds ≤0.18 | top of field greyed | Haze 0 by default; clouds ≤0.25, kept as mood |
| `chromaGate` | `chromaGate.ts:17-20`; `shaders.test.ts` | 258–352°, S≤0.14 | no purple, rose or crimson | Drop, or narrow to 290–330° for pixels with S>0.6 and V>0.6 |
| Forbidden bullet band | `palette.ts:58`; `readability.test.ts:285-298` | 275–345°, S>0.25, V>0.3 | 19% of the hue wheel banned | 290–330°, S>0.55, V>0.55 (bullet-like pixels only) |
| Player-fire alpha | `palette.ts:45`; `readability.test.ts:198-212` | 0.70 solo / 0.40 2P | see-through weapons | 1.0 core; additive glow; 2P 0.85 |
| Player-fire coverage | `palette.ts:47-48`; `readability.test.ts:364-702` | ≤35% (34,020 px) | small weapons | Measure the opaque core only, ≤45% |
| Napalm decal alpha | `palette.ts:50` | ≤0.40 | faint scorch | ≤0.70 |
| Atlas pages | `atlas.ts:28-35` | core 1024², sector 1024×512, silhouette 512², emissive 256² | caps boss size and frames | **2048² pages** (2048 is WebGL2's guaranteed minimum `MAX_TEXTURE_SIZE`) |
| Atlas VRAM | `rendererFoundations.test.ts:41-43`; `classicBossVisuals.test.ts:103,212,436-440`; `v06.spec.ts:16` | ≤10 MB; sector ≤3,407,872 B | becomes binding once sprites grow | **≤64 MB**; sector ≤24 MB |
| Total VRAM | same, plus `v06.spec.ts:17` | ≤22 MB (terrain ribbon 5.05 MB, RTs 3.1 MB) | none yet | **≤160 MB** |
| Terrain ribbon | `backdropRaster.ts:14-15`, `terrainRibbon.ts:684-686,878` | 3 × 540×780 CPU-painted strips | fine | Keep, or add a GPU tilemap for authored tiles |
| Explosion sprites | `terrainAndFx.ts:1800-1803` | 16 px/5 frames, 32 px/6 frames | puny | 24/48/96 px logical, 8/10/12 frames |
| VFX pools | `vfx.ts:1226,1232` | 96 explosions, 64 debris | adequate | debris 128 |
| Air shadow | `renderer.ts:530-531,622` | alpha 0.42, offset (22,26) | washed-out | alpha 0.62, keep the offset |
| Rim light | `atmosphereLightFilter.ts:477-484` | 1-texel on 2× grid | fringe shimmer | Remove; bake light into the art |
| Dynamic lights | `atmosphereLightFilter.ts:28-29` | 16 high / 8 balanced | fine | Keep, but lights may exceed the value caps (caps removed) |
| Quality tiers | `renderer.ts:2346-2399,2560` | auto: hardware → high, software → balanced | fine | Keep; add `retro-crt` |
| Rotation | `renderer.ts:3373,3389,3562,4097,4710,4926` | continuous NN rotation | jaggies | Pre-baked 16-direction frames (32 for bosses), RotSprite at bake time |
| `roundPixels` | `renderer.ts:1040,1673` | snap to the 540 grid | fine | Snap terrain to whole logical px (scroll is already 1 px/tick) |
| Bake time | `bakeryUnits.test.ts:816-817` | cold <650 ms, warm <150 ms | limits detail | "Boot to playable ≤1.5 s" (also covers PNG decode if art becomes authored) |
| SwiftShader perf gate | `v01a.spec.ts:107` | p95 ≤2.0 frames | drove the architecture | Keep as a smoke test under `?graphics=balanced`; add a separate hardware-GPU perf check |

## 2. Target: "Fire Shark level", measurable

- **Value range:** playfield p05 V ≤0.15 and p95 V ≥0.78 on land and sea stages. At least 10% of pixels with V>0.7 on bright biomes (sand, ice, foam).
- **Saturation:** median S ≥0.45 on non-industrial stages.
- **Scale:** 1:1 at 720p (540×720). Exactly 3 screen px per logical px at 1080p (810×1080, 42.2% of the screen, up from 36.7%). 2× at 1440p (1080×1440). 3× at 2160p. No bilinear downscale at any supported resolution.
- **Sizes:** player 30–34 px wide (≥11% of field width). Large explosion ≥48 px with ≥10 frames. Shadow alpha ≥0.6.
- **Weapons:** player-fire core opaque (alpha 1.0).
- **Rotation:** no free nearest-neighbour rotation of non-radial sprites.
- **Bullet readability:** keep a law, but make it relative. Every enemy bullet sprite must have ≥4.5:1 luminance contrast against at least one of its outline or its core, sampled over each sector's terrain. Add this as a new test.

## 3. Recommendations

**P0**
1. **Rewrite the colour laws (S).** Remove the shader value caps (terrain 0.52, water 0.46). Narrow `chromaGate` and `FORBIDDEN_BULLET_BAND`. Replace `TERRAIN_LIMITS` with the relative law above. Files: `palette.ts`, `chromaGate.ts`, `atmosphereLightFilter.ts`, `waterFilter.ts`, `renderer.ts:1273,1287,1810,2960,2990`. Tests to rewrite: `paletteBakery`, `bakeryWeaponsFx:584`, `classicTilemaps:92`, `shaders` (the exhaustive gate sweep), `readability:285-298`. Render-only, so **zero golden-hash impact**. This only unlocks the change; the procedural palettes still have to be repainted brighter (other seats).
2. **Integer-first presentation (S).** Let the well fill the full viewport height. Move the boss strip into the right wing or an in-field top bar like Toaplan's. Make `integer` the default mode, with sharp-bilinear only at 1080p (1.5× of the buffer = 3× logical). Files: `arcade.css:421,479`, `CombatFrame.tsx`, `format.ts`, `filters.ts:30`. E2E layout tests for 1280×720/800 will change.
3. **Opaque player fire (S).** Group alpha 1.0 (2P 0.85). Coverage measured on the opaque core only, cap 45%. Files: `palette.ts:45-48`, `renderer.ts` L4 RT; `readability.test.ts`.

**P1**
4. **Raise the VRAM and atlas envelope (M).** 2048² pages, atlas ≤64 MB, total ≤160 MB. Replace the "0 B extra" comments with an honest per-sector budget table. Update the constants in `rendererFoundations`, `classicBossVisuals` and `v06.spec`.
5. **One pixel grid (M–L).** 1× logical "fat pixel" density for terrain and craft bodies. 2× only for FX, glows and highlights. No ordered dither in the baseline; dither only as authored transition bands. Remove the rim-light pass. Files: `px2x.ts`, the bakery, `atmosphereLightFilter.ts`.
6. **Rotation frames (M).** Bake 16 or 32 directions with RotSprite for rotating craft and turrets. Quantise `faceVelocity` the way bullets already are. This costs about 16× atlas area per rotating sprite, which the new budget covers.
7. **Trim the post chain (S).** Haze off, clouds as an option, a single lighting pass on L0. This also frees GPU for a CRT pass.

**P2**
8. **Optional CRT/scanline presentation (S)**, only at ≥3× logical (1080p and up). Scanlines keyed to the 360 logical rows, 2 lit + 1 dim screen px per row, a mild aperture mask, no curvature by default. Off on the Steam Deck.
9. **TATE (rotated-monitor) mode (M).** On a 1080×1920 portrait display the playfield is 1080×1440 (4×), 75% of the screen. Purely a presentation transform.
10. **Bigger sprites and effects (M).** These need sim changes, called out explicitly: enlarging player, enemy and boss art requires enemy `hitboxRadiusFx` (`content/enemies.ts:17ff`) and boss part radii to track the visuals. That changes `CONTENT_HASH` and requires re-freezing `GOLDEN_SECTOR_HASHES` (`tests/sim/determinism.test.ts`, `tests/e2e/v10.spec.ts`, bots). The player hitbox (2 px) stays unchanged.

**Migration cost of changing resolution (not recommended).** 240×320 touches 274 literal 270/360/135/180 hits in `src/sim`+`src/content` and 57 `PLAYFIELD_*` files, rewrites every flight path, tilemap and boss coordinate, and invalidates all replays and golden hashes; 320 also doesn't divide 1080. An 810×1080 backbuffer would scale 2× art by an uneven 1.5×. Keeping 270×360 / 540×720 costs nothing in the sim.

## 4. Risks and open questions for the owner

- **Art density:** do you want Toaplan-authentic chunky 1× pixels (recommended), or to keep the "hi-bit" 2× look? This decides how much of the roughly 55k lines of bakery code survives.
- **Readability law:** loosening the colour clamps puts the burden on bullet design: dark outline, white core, maybe a subtle glow. The relative-contrast test must land in the same change.
- **Tauri on Linux (WebKitGTK)** sometimes runs WebGL in software. Keep the `balanced` tier and the SwiftShader smoke test, but stop letting it gate `high`-tier quality.
- **Future mobile (ARCHITECTURE §1):** 2048² pages and ≤160 MB fit current iOS and Android WebGL2. 4096 pages would not be safe there.
- **2P co-op:** with opaque fire, overlapping plumes from two players need a tested cap. 0.85 is a proposal, not a measurement.
