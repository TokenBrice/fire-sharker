# B — Sprite Craft & Art Production Pipeline

Seat B (sprite craft). Evidence: I read every `ref-original` / `ref-current` frame. I also baked all **636 sprites** headless (`bakeProceduralSprites` + `bakeSectorPack s2..s6`, `includeClassic`) and measured opaque bounding boxes, unique colours, edge darkness and S/V statistics. I rendered contact sheets of the airframes, enemies, bosses and FX. All numbers below come from that bake.

## 1. Findings (ranked root causes)

**F1. Sprites are about half Fire Shark's scale relative to the field.** The player is the worst case.
- The FS biplane is ~30×25 px on a 240 px field, which is **12.5 %** of the field width (measured in `fireshark_md_demo_8.png`).
- Our `airframe_balanced_p1_b0` has a 40×44 hi-bit canvas, but the hull itself is only **16.5×19.5 logical px** on 270 px, which is **6.1 %**.
- Interceptor: 11.5 px (4.3 %). Gunship: 19.5 px (7.2 %).
- Enemies are 15–23 logical px. FS tanks and boats are 30–40 px (demo_6: tank ~31 px; demo_8: gunboats ~40×20).
- At 1280×720 our player covers ~30 screen px. FS at the same height covers ~96 px.
- Bosses are the exception. C3 is 147×208, C6 is 245×164 and S2 is 117×71, all close to the FS scale.

**F2. The 2× "hi-bit" art grid gets lost on screen.** Every sprite (636/636) has `pixelScale: 2`, which means 1 art pixel = ½ logical px, drawn into the 540×720 backbuffer (`src/content/display.ts:7`).
- `fitPlayfieldDisplay` (`src/ui/format.ts:346`) only gives an exact integer scale from 1080×1440 device px and up.
- At 1280×720 the well is ~650 px tall, so the 720-row buffer is **downscaled to ~0.9×** through SharpBilinear (`renderer.ts:2556-2586`).
- At 1920×1080 the scale is ~1.4×, which is still fractional.
- As a result the craft the bakery spends its effort on falls below 1 screen px: 1-px outlines (`outline()` on 173 call sites), 235 `rivet()`s, 92 `panelSeam()`s and the Bayer-dithered ramps (`px2x.ts:113`). These blend into grey. This is a large part of the "muddy" look.

**F3. Authoring is primitive geometry painted by coordinates, with no visual feedback.** There are no hand-typed grids and no image assets.
- `Px2x` (`px2x.ts:149`) offers rect/bevelPlate/dome/cylinder/shadePoly/fillPoly/line.
- Call counts across the bakery: `bevelPlate` 455, `px.set` 407, `rect` 398, `line` 250, `dome` 236, `rivet` 235.
- Symmetry is handled by hand-written `side of [-1,1]` loops (15), not a mirror pass.
- The contact sheets show the predictable result:
  - silhouettes built from boxes and capsules (`enemy_heavy_gunship` is a rectangle with dots; `enemy_missile_corvette` is a shield shape);
  - the same blue glass dome stamped on every aircraft;
  - Core bosses S1/S2 reading as rectangular plates with five black sockets (`boss_s1_hull` 232×152).
- The Classic bosses (`classic/*.ts`, 450–740 lines each) look clearly better. That shows the ceiling of this approach is effort-bound: roughly 700 lines of coordinates per boss.

**F4. The shading model is technically correct but visually flat and desaturated.**
- A single top-left key light (`KEY = (-0.56,-0.68,0.47)`, `px2x.ts:58`), a rim fill, specular, and 4–5-entry `MaterialRamp`s with Bayer dither. Light direction is consistent.
- But nearly all surfaces are bevel plates: a flat fill plus a 1-px highlight and shadow edge. There is little form shading across a volume.
- Measured mean saturation (S) and value spread (P10–P90) of value (V):

  | Group | Mean saturation | Pixels with S > 0.5 | Value spread (P10–P90) |
  |---|---|---|---|
  | Enemies, ground | 0.32 | 11 % | 0.41 |
  | Enemies, air | 0.32 | 13 % | 0.47 |
  | Player | 0.55 | 57 % | 0.62 |

- Colours per sprite are adequate: 14–29 for units and 26–44 for bosses (an FS sprite uses ≤ 15 per palette line). The problem is how the colours are distributed, not how many there are.

**F5. Outlines are total, not selective.** The dark-edge fraction is 1.00 on almost every unit sprite: every silhouette pixel touching transparency is near-black. FS outlines only the shadow side and lets lit edges break the line. A full black ring at sub-screen-pixel size reads as a dark halo, which adds to F2.

**F6. Animation is thin.**
- **Player banking:** 5 frames (`BANK_INDICES -2..2`, `airframes.ts:52`). They only foreshorten wing width (`leftScale 0.72..1.0`), so the bm2 and b0 frames differ by 3 logical px and show no underside or roll.
- **Turrets:** one sprite rotated at runtime, quantised to 16 steps (`turretBarrelRotation`, `renderer.ts:664`). Nearest-neighbour rotation of pixel art causes shimmer and inconsistent lighting, because the baked top-left light rotates with the barrel.
- **Propellers:** 3 frames (`fx_prop_blur_0..2`).
- **Destruction:** a single swap to a 6–10-colour `husk_*` sprite plus 2 debris plates.
- **Explosions:** 5 frames (sm, 16 logical) and 6 frames (lg, 32 logical). The frames themselves are good (concentric fireball clusters).
- **Bosses:** 3 scar tiers + `hulk_split`. Treads, wakes and thrusters run 2–4 frames.

**F7. Shadows are flat-tinted silhouettes.** Black at alpha 0.42 (`renderer.ts:622`), offset (22, 26) for air and (3, 4) for ground. This is the right idea, but sprites are so small that the shadows read as noise. FS demo_1 and demo_6 show solid dark shadows 1:1 with the sprite.

**F8. VRAM rules shape the art.**
- Per-sector cap: 3,407,872 B (`classicBossVisuals.test.ts:103`, `rendererFoundations.test.ts:825`).
- Atlas cap: 10 MB (`v06.spec.ts:16`).
- Air/player sprite sizes are frozen at `[40,44,2]` (`bakeryUnits.test.ts:160`).
- Because sprites use 2× density, each logical px costs 4 texels. The whole roster is 3.64 M texels (13.9 MB RGBA). That density is what made the budget feel tight.

## 2. Target: "Fire Shark level or better", measurable

| Class | Now (logical W×H) | Target (logical, 1 art px = 1 logical px) |
|---|---|---|
| Player airframes | 11.5–19.5 × 16.5–21.5 | **32–36 × 28–34** (≥ 12 % of field width) |
| Wing pods / drones | 3×5 / 10×10 | 8×12 / 16×16 |
| Small air enemies (scout, interceptor, ace) | 15–18 | **22–28** |
| Medium air (corvette, torpedo, gunship) | 22–29 | **40–56** |
| Heavy air (super bomber, sky frigate, zeppelin) | 27–48 | **72–110** |
| Light tank / turret top | 17×18 / 9×13 | **26×30 / 16×20** |
| Heavy tank, crawler, bunker | 22–23 | **36–44** |
| Gunboat / destroyer / cruiser | 12×22 / 19×39 / 23×48 | **22×44 / 40×96 / 56×140** |
| Core bosses S1–S6 | 84–135 wide | **180–250 wide** (Classic is already ≈ there) |
| Pickups | 10–12 | 16 |
| Explosions sm / lg | 16 (5 frames) / 32 (6 frames) | **24 (8 frames) / 48–64 (10 frames)**; bomb at multi-sprite 120+ |

The art bible rules each sprite must pass:

1. **Grid:** 1 art px = 1 logical px. Nothing smaller than 1 logical px. A pixel cluster under 2 px must be intentional, such as a highlight glint.
2. **Ramps:**
   - 3–5 tones per material.
   - Hue-shift the ramp: shadows toward blue/purple, but staying outside the Palette Law band, so use −10…−25° hue toward cyan/teal for cool steel and toward red-brown for warm materials. Highlights shift toward yellow.
   - Adjacent ramp steps must differ by ΔV ≥ 0.10.
   - ≤ 16 colours per sprite excluding emissives, ≤ 24 for bosses.
   - Enemy mean saturation ≥ 0.45.
   - Sprite value spread (P10–P90) ≥ 0.55.
3. **Light:** a single key light from top-left at ~45° elevation, shared by every sprite, including every rotation frame.
4. **Outline:** selective. The dark outline covers the shadow side (bottom/right) at 100 %. Lit-side edges use the darkest ramp step of the material, or nothing. Target dark-edge fraction is 0.45–0.75, not 1.00.
5. **Dither:** none on surfaces under 24 px. Dither is allowed only as 2-step checker on large boss plates and never as noise.
6. **Shadow:** every L2/L3 unit gets a baked shadow silhouette. For air, offset in proportion to altitude, solid colour, alpha 0.5–0.6. Ground units get a 2–3 px contact shadow.
7. **Frames:**
   - Player: 7 bank frames (−3..+3) showing real roll, including underside or fuselage side at ±3.
   - Turrets: 16 pre-rendered directions (32 for bosses). Runtime rotation is forbidden.
   - Propellers: 4 frames.
   - Every destructible: damaged → wreck frames plus ≥ 4 debris types.
   - Large air enemies: 3 bank frames.

## 3. Recommendations

### The strategic question: which production pipeline

**(a) Code-painted at 2× with a better shading kit.**
- This is essentially what exists today; px2x already has normals, ramps and a key light.
- Pros: deterministic, diffable, testable.
- Cons: the quality ceiling is set by agents placing coordinates blind. Roughly 700 lines per Classic boss, and organic forms (ribbed biplane wings, debris, foliage) come out boxy. Rotation and roll frames have to be re-authored by hand.
- Throughput: ~1 enemy per agent-hour.
- Risk: high, because it is "more of F3".

**(b) Image-gen → palettise / downscale / outline → committed PNG.**
- Pros: the highest ceiling for rich, organic surfaces.
- Cons:
  - No frame consistency across 7 bank frames or 16 turret angles.
  - Pseudo-pixels on an off-grid, with mixed perspective and lighting.
  - Non-reproducible.
  - Provenance and IP-mimicry risk, especially if prompted toward "Fire Shark".
  - Depends on an image model the agent fleet may not have.
- Risk: high for animated units. Acceptable for one-off static props.

**(c) Code-defined low-poly 3D models → deterministic build-time software rasteriser → palette quantise.**
- Pros:
  - Agents are good at writing parametric geometry: extrude, lathe, boxes, wings from aerofoil profiles.
  - Consistent lighting for free.
  - Free roll/bank, 16/32-direction turrets, propeller and rotor frames, and damage variants (material swap or CSG cuts).
  - Exact shadow silhouettes, plus AO and normal maps that feed the existing `AtmosphereLightFilter`.
  - Changing a model regenerates every frame.
- Cons:
  - Raw renders look "plastic CG" at 30 px unless quantised hard. That requires the post-pass: ramp quantisation, selective outline, orphan-pixel and jaggy cleanup, plus hand decals.
  - It is a new build step.
- Throughput: after the pipeline exists, ~3–5 unit families per agent-day, each with every frame.
- Risk: medium, concentrated in the post-pass.

**(d) Recommendation: a hybrid with (c) as the primary pipeline.** This is how the 1990s pre-render-plus-paint-over sprites (DKC, Battle Garegga-era) and modern 3D-to-pixel pipelines are made.
- A TS build script (`tools/spritegen/`) rasterises code-defined meshes at 4× target size with the key light from the bible. It box-downsamples to 1×, snaps each pixel to its material ramp by material ID (not nearest-RGB), applies the selective outline and a cleanup pass, then runs a **2D paint-over stage that reuses `Px2x`** for decals: cockpit glint, unit numbers, hazard stripes, emissives.
- Output is indexed PNG sheets plus a JSON manifest committed to `assets/sprites/`, loaded at runtime instead of baked at startup. Golden hashes cover the manifest.
- **Fallbacks:**
  - Keep improved code-painting (a) for tiny or flat items: bullets, pickups, infantry, hitbox and HUD pips.
  - Keep code-painting for FX, which is already the strongest output; scale it up and add frames.
  - Use (b) only for concept or reference images that an agent then models; never ship image-gen pixels in animated units.

**QA gate (automated):** a new `tests/render/artBible.test.ts` asserts, for every manifest entry:
- size class within the table;
- ≤ N colours, and every colour belongs to a declared ramp;
- S/V spread thresholds;
- dark-edge fraction within band;
- no isolated single pixels (orphans) outside an emissive whitelist;
- frame-count completeness;
- consistent lit-side brightness across rotation frames (the top-left quadrant mean V of the opaque pixels is ≥ the bottom-right quadrant in every frame);
- Palette Law forbidden band.

**QA gate (visual):** a script renders per-family contact sheets at 1×/3× on each sector's terrain, plus an in-game Playwright capture at 1280×720 and 1920×1080. A VLM reviewer scores silhouette, readability and material identity against a rubric and the `ref-original` frames side by side. A failure blocks merge. The owner signs off once per family.

### Prioritised work

| Priority | Item | Effort | Files / constraints |
|---|---|---|---|
| **P0** | Adopt the art grid 1 art px = 1 logical px (`pixelScale: 1`). Ban sub-logical detail. At equal *logical* size this cuts texels 4×, so doubling linear size **keeps VRAM roughly flat**. | M | `px2x.ts`, `renderer.ts:place()`, `atlas.ts`; rewrite `bakeryUnits.test.ts:160` (`[40,44,2]`) |
| **P0** | Re-scale the roster to the §2 table, starting with the player and the 10 most frequent enemies. **This is a gameplay-adjacent change:** sim hitboxes stay, but the bigger sprites occlude more of the field and shift readability. The owner or the gameplay seat must confirm. | M | `airframes.ts`, `enemies*.ts`; hitbox-vs-sprite readability tests in `readability.test.ts` |
| **P0** | Build the `tools/spritegen` rasteriser, quantiser, outline, cleanup and manifest. Pilot it on the player (7 bank frames) and the light tank (body + 16-direction turret). Compare against the current sprites in the visual gate before scaling up. | L | new `tools/spritegen/*`, `assets/sprites/*`, `atlas.ts` loader; startup bake path in `proceduralBakery.ts` |
| P1 | Replace runtime turret rotation with pre-rendered direction frames. | M | `renderer.ts:664`, `3562` |
| P1 | Selective outline and hue-shifted ramps: a new ramp table with ΔV and saturation floors. | S | `palette.ts` ramps, `px2x.outline()` |
| P1 | Raise budgets: sector albedo page 2048×1024 (8 MB) with silhouette and emissive pages sized to match, atlas cap 32 MB, total 64 MB. Delete the "0 B extra VRAM" assertions. Even WebGL2 iGPUs handle this easily. | S | `v06.spec.ts:16-17`, `classicBossVisuals.test.ts:103`, `rendererFoundations.test.ts:825`, `classicRomController.test.ts:599` |
| P1 | Rebuild the Core bosses S1–S6 through the 3D pipeline at 180–250 px. Their weak point is boxy plate silhouettes. | L | `bossS1..6.ts`, `bossVisuals.ts` |
| P2 | Destruction: damaged/wreck frames, 4+ debris types, larger explosions (8–10 frames), and a multi-sprite bomb fireball. | M | `terrainAndFx.ts`, `vfx.ts` |
| P2 | Shadows: baked from the 3D silhouette, solid alpha ≈ 0.55, offset scaled by altitude. | S | `renderer.ts:526-622` |
| P2 | Migrate the Classic bosses only after the Core roster is done. They already reach roughly the FS bar. | L | `classic/*.ts` |

## 4. Risks and open questions for the owner

1. **Pixel density.** Should 1× chunky pixels (FS-faithful, crisp at 1.8× and 2.8×) become canon, retiring the "hi-bit 2×" identity? I recommend yes. This depends on the display/scaling seat, because at 1280×720 even 1× art gets a 1.8× fractional scale. An integer-scale or HUD-overlay layout would help both.
2. **Gameplay-adjacent effects of bigger sprites.** Occlusion, bullet visibility, and the size of the player sprite relative to its unchanged hitbox. Needs a sign-off from the gameplay side.
3. **Committed binary assets.** This breaks the "100 % procedural, zero assets" convention and the startup-bake determinism tests; manifest hash tests replace them. Is that acceptable?
4. **Image-gen tooling.** If an image model is available, it is useful for concepts only. Please confirm we never ship its pixels in animated units, for both provenance and IP reasons.
5. **Pipeline risk.** The quantise and cleanup post-pass is where the 3D route can fail ("CG look"). Gate the full migration on the P0 pilot (player + tank) beating the current sprites in a blind VLM and owner comparison. If it fails, fall back to (a) at 1× with the new ramps and outline rules.
