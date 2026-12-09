# Fire Sharker v0.8 — Visual Overhaul: "Fire Shark Level or Better"

> **Scope:** graphics and visuals only. Sim, balance, audio and UX flow are untouched except for the sim-adjacent items in §8, which need explicit owner approval.
> **Baseline:** `main` @ `492cd84`. v0.7 (`IMPLEMENTATION_PLAN_V0.7.md`) is planned but not implemented; §10 covers the overlap, which is large.
> **Evidence:** six-seat review (3× Opus 5.5 high, 3× Gemini 4 Neon high), reports `agents/graphics-review/reports/A…F-*.md`. Reference frames: `agents/graphics-review/ref-original/` (original Mega Drive Fire Shark, captured from dgen) and `ref-current/` (ours: Core S1–S6 plus all 10 Classic stages at 1920×1080). Metric scripts in `agents/graphics-review/tmp/`.
> **Review status:** hardened against a two-seat red-team (Opus technical, Neon art), reports `G-redteam-technical.md` and `H-redteam-art.md`. Their P0/P1 findings are resolved inline. The metric values, the 636-sprite census and the original-hardware figures come from the seat reports and were not independently re-verified.
> **Status:** approved through the Phase 1 gate. Owner decisions are locked in §2.

---

## 1. Diagnosis

### 1.1 The direct answer on VRAM

The VRAM budget is far too strict in absolute terms, but it is **not** what makes the game look bad today.

- The caps (10 MB atlas, 3,407,872 B per sector, 22 MB total) are roughly 5–12× tighter than a 2026 integrated GPU needs. The arcade Fire Shark board held all ten stages in 1 MB of 4bpp graphics ROM (about 8 MB as RGBA8) and the Mega Drive port ran in 64 KB of live VRAM, so we already have more memory than the original ever had.
- The atlases are not even full: the Core albedo page uses 576 of 1024 rows and sector pages are about half empty.
- The budget did do indirect damage. "0 B extra VRAM" became a design goal, sprite sizes were frozen by tests, and effort went into reuse instead of craft. It also becomes a real limit as soon as sprites grow to the right size.

### 1.2 What actually causes the gap, ranked

| # | Root cause | Evidence (ours vs original) |
|---|---|---|
| 1 | **Terrain is clamped dark and grey three times.** `TERRAIN_LIMITS` S ≤ 0.45, V ≤ 0.48 (`src/render/palette.ts:63`) at bake time; V ≤ 0.52 in the terrain shader; V ≤ 0.46 in the water shader. `chromaGate` additionally greys out hues 258°–352°, about 26% of the hue wheel. | Terrain mean saturation 0.33 vs 0.62 (land) and 0.84 (sea). Brightest 5% of pixels at V 0.47 vs 0.83 on land. Pixels above V 0.6: 2–4% vs 39%. Our "azure" sea is `#243340`; all 16 biomes share the same grey foam. |
| 2 | **Sprites are about half scale.** | Player hull 16.5 px on a 270 px field (6.1%) vs about 30–32 px on 240 px (12.5–13.3%). Enemies 15–23 px vs 30–40 px. Explosions 16/32 px with 5–6 frames. |
| 3 | **No large shapes; texture is as loud as form.** Terrain is shaded per pixel from sin/value-noise through Bayer dither (`authoredTileField.ts`, 25 `sample*Hex` functions) on a coarse 13.5×16 px grid with 2–8 materials per stage and staircase coasts. | Big-mass contrast (macro σV) 0.07 vs 0.23 on mixed land. Macro/micro ratio below 1 on every frame of ours, 1.79 on theirs. Classic S8 has 30 distinct rows out of 288. |
| 4 | **Player weapons are deliberately see-through and hollow.** Group alpha 0.70 solo / 0.40 in 2P and a 35% coverage cap (`palette.ts:45-48`); sprites have alpha holes carved in to pass the cap. Emissives are baked, then discarded for everything but boss cores. | Shark Torch reads as rows of pale blue blobs; the Lv6 beam as faint green rails. Fire Shark's flame is opaque orange-white and sweeps the screen. Enemy bullets already draw above player fire, so the transparency buys no readability. |
| 5 | **The playfield never lands on a clean scale.** 72 px of vertical chrome (52 px boss strip, padding, gap, border) shrinks the well. | 0.9× of the backbuffer at 720p (a bilinear downscale), 1.4× at 1080p, 1.9× at 1440p. At 1080p the playfield is 36.7% of the screen. |
| 6 | **Art is drawn at half-logical-pixel detail that never survives to the screen.** All 636 sprites use a 2× grid inside a 540×720 buffer shown at 0.9–1.4×. | 1 px outlines, 235 rivets and dithered ramps fall below one screen pixel and blur to grey. |
| 7 | **The production method caps quality.** All art is code placing primitives blind (455 bevel plates, 398 rects, 236 domes, 235 rivets). | Boxy silhouettes, the same glass dome on every aircraft, full black outline rings, flat plate shading. |
| 8 | **Little animation or impact.** | Banking only squeezes wing width; turrets rotate a nearest-neighbour sprite at runtime; the bomb is two vector circles (`fx_bomb_ring` is baked and never drawn); hit-stop fires only on level-up; wrecks and craters are capped at 40% alpha. |
| 9 | **Clutter that imitates bullets, and chrome that fights the art.** | Large cyan asterisk hit-sparks and magenta lock circles compete with bullets (`classic-s3-mid-canvas.png`); a fixed r=13 shield ring swallows the player; navy CAD-grid side panels and about 640 px of dead black at 1080p frame the field. |

Three things are fine and stay: the 270×360 logical playfield (360 divides 720/1080/1440/2160 exactly; 320 does not divide 1080), the 9-layer order, and the principle that enemy bullets own a reserved hue and the top layer.

---

## 2. Owner-locked decisions (2026-12-08)

| # | Decision | Locked |
|---|---|---|
| D1 | Pixel density of world art | **1 art pixel = 1 logical pixel** (270×360 grid) for terrain, units, bosses and solid FX. The 540×720 backbuffer stays for smooth airborne motion, additive glow, text and the CRT pass. |
| D2 | Committed art assets | **Yes.** PNG sheets + JSON manifests under `assets/`, produced by committed build tools. Tests check asset and manifest hashes and never run the generators. |
| D3 | Sprite pipeline | Split by size, settled by the Phase 1 blind shootout. **≥ 40 px hard-surface machines:** code-defined low-poly 3D → deterministic rasteriser → ramp quantise. **≤ 36 px units:** palette-indexed pixel-mask grids iterated against a vision-model critique. PixelLab output is an additional contender in the shootout for static sprites. |
| D4 | AI image generation | **Approved: PixelLab** (owner subscription). Credentials are in `.env.local` at the repo root, which is gitignored and must never be committed, logged or passed to other services. Used for static art (terrain tiles, props, landmarks, title art): generate → grid-snap → lock to the stage ramps → clean. Not used for multi-frame animated units unless it wins the shootout on frame consistency. Prompts never reference Fire Shark or use its frames as input. Trialled head to head against coded tile generators in Phase 1; the winner becomes primary for terrain. |
| D5 | Enemy and boss hit radii | **Split radii.** Shot-hit radius grows with the sprite; body-contact radius stays near today's. Player hitbox stays 2 px. One golden re-freeze (§8). |
| D6 | Combat hit-stop | **Yes**, on heavy kills, boss part breaks, boss death and bombs, respecting reduced-motion. Lands in the same re-freeze. |
| D7 | Classic stage layouts | **Keep for now, decide later.** The semantic grid stays gameplay truth; the visual layer is authored independently. Re-authoring is revisited before any public release (`classicTilemaps.ts:1-9` says the grids are transcribed from the original's maps). |
| D8 | Player-fire opacity | **1.0 solo, 0.85 in 2P**, plus a "player fire opacity" setting (50–100%), confirmed by the timed detection check in §3.3. |
| D9 | Relation to v0.7 | v0.7 is being built now in the `weapon-streamlining` worktree and is about half done. **v0.8 is built in parallel in its own worktree branched from `main`; the v0.8 lead does the merging** and is responsible for losing nothing from either side (§10). |
| D10 | Flame colour | **White-hot gold/orange** (crimson → orange → yellow → white core) for the flame weapons. |
| D11 | Boss bar | **Inside the playfield**: a slim arcade-style bar overlaid at the top of the play area. |
| D12 | Presentation extras in scope | HUD/frame restyle, title screen art, optional CRT/scanline mode. **TATE mode is out of scope.** |
| D13 | Go-ahead | Phase 0 and Phase 1 are approved. Work stops at the Phase 1 gate for owner sign-off on the six-panel board. |

### 2.1 Phase 1 gate outcome (owner sign-off, 2026-12-08)

Evidence: `agents/graphics-review/phase1/gate/board.html`, `agents/graphics-review/phase1/p1c/VERDICT.md`.

| # | Decision | Locked |
|---|---|---|
| G1 | Terrain source | **PixelLab + coded geometry.** PixelLab (`create-tileset` pro mode and image generation, then `tools/artgen/clean.mjs`) for organic tiles, transition sets and static landmarks, locked to each stage palette; coded tiles (`tools/tilegen`) only for exact geometry such as runway markings, kerbs and deck plating. PixelLab sea and sand need a flattening pass to meet the macro/micro test. |
| G2 | Sprite tracks | **Split by job.** Track L (3D-rendered, `tools/spritegen`) for anything with turrets or many frames and for units of 40 px and up, including bosses and destructible structures. Track S (hand-authored grids, `tools/pixelmask`) for player planes and small units. PixelLab for static props only; never for multi-frame units (it failed frame consistency in the trial). |
| G3 | v0.7 | Not finished. v0.8 continues with work that does not depend on it and merges `weapon-streamlining` when the owner says it is done. Player-plane roster work waits for that merge. |
| G4 | Next stop | **One finished stage.** Classic Stage 2 goes to final quality in game (PixelLab terrain and landmarks wired in, the stage's full enemy roster and boss at new size, effects), then work stops for the owner to play it before roll-out to the other 15 stages. |
| G5 | PixelLab capacity | Owner will upgrade the subscription for one month if needed; the 10k tier is the recommended fit (estimate 5,000–7,000 generations for the whole rework, extrapolated from one stage). |

Known gaps carried from the gate: enemy hit radii are unchanged until re-freeze R1, so enlarged enemies are only hit near their centre; the software-rendering latency check (`tests/e2e/v01a.spec.ts:107`) failed in full-suite runs under heavy machine load and passed alone, and must be re-run on a quiet machine.

### 2.2 Stage 2 sign-off and lessons (2026-12-08)

Classic Stage 2 was taken to final quality behind `?v8art=1`, refined once after owner feedback ("water poor, boss not epic"), and then approved ("much better"). Evidence: `agents/graphics-review/stage2/final/`. It is the style reference for the roll-out.

Lessons that override earlier sections where they conflict:

| # | Lesson | Consequence |
|---|---|---|
| L1 | The "big shapes over texture" metric (§3.3 test 3) pushed the sea toward a flat fill with specks, which looked poor. The original's own sea scores low on it because the weave is the surface. | Water is judged by eye against same-scale reference crops, not by test 3. Sea is a dense woven pattern in 4–5 close dark tones with a lighter shelf along coasts, scalloped animated foam and large depth patches. Test 3 applies to land only, as a diagnostic, not a gate. |
| L2 | Clean and correct is not enough; the first pass read as toy-like. | Every asset family needs strong value separation from the ground it sits on, a few big masses with bright lit bevels and long hard shadows, and restraint in small detail. No olive-on-green or grey-on-grey. |
| L3 | Bosses drawn at the sim's collision footprint look small and boxy. | Boss visuals may extend well beyond the collision parts (Stage 2: 222 px wide), with layered height, asymmetry, render-only animation and real damage states. Sim part positions never move. |
| L4 | A larger, brighter player shot carpeted the screen. | Player fire is compact; coverage is measured per weapon level and kept low (spread: about 8% at level 6 solo). |
| L5 | Art made before a terrain change can stop reading afterwards (ships on the darker sea, pickups on brighter ground). | Units are checked against the final terrain they appear on; pickups carry a backing disc and pulsing ring; ships are designed light-on-dark with wake and boot stripe. |
| L6 | The coded woven sea beat the PixelLab sea; PixelLab remained best for organic land tiles, transition sets and static landmarks. | G1 stands, with water moved to the coded side. |
| L7 | Agents converge on bland results unless forced to compare. | Briefs require same-scale side-by-sides against the reference and the Stage 2 result, two or three candidates for headline items, and several look-and-fix rounds. |
| L8 | The capture tool makes the pilot invulnerable, which draws the player semi-transparent. | Faded player sprites in captures are an artefact, not a defect. |
| L9 | The software-rendering latency check (`tests/e2e/v01a.spec.ts:107`) fails in full-suite runs on this machine on untouched `main` as well (3 of 3 runs). | Not a v0.8 regression. The limit or the suite's parallelism needs an owner decision. |

---

## 3. Target: the art bible

**Look in one sentence:** sunlit, saturated Toaplan-era dioramas with large flat colour masses, chunky boldly-shadowed machines, opaque white-cored weapons and multi-stage explosions, on one clean pixel grid.

### 3.1 Rules every asset must pass

| Rule | Requirement |
|---|---|
| Grid | 1 art px = 1 logical px for all world art including bosses and solid FX. Ground units, landmarks, craters and terrain snap to whole logical pixels. Half-pixel positions only for airborne motion and additive glow. |
| Ramps | 3–5 tones per material, hue-shifted (shadows cooler, highlights warmer), adjacent steps ΔV ≥ 0.10. ≤ 16 colours per sprite, ≤ 24 for bosses, excluding emissives. |
| Light | One key light, top-left at about 45°, identical in every sprite, every rotation frame and every tile. |
| Style unity | 3D-derived sprites, pixel-mask sprites and tiles share the same shadow hue, outline colour and ramp step size. |
| Outline | Selective: dark on the shadow side, darkest ramp step or nothing on the lit side. Dark-edge fraction 0.45–0.75 (today 1.00). |
| Dither | None on surfaces under 24 px. On terrain, ≤ 10% of pixels per tile and only in authored transition bands. No value noise. |
| Shadows | Air units: solid silhouette, alpha 0.60–0.70, offset by altitude (≥ 16 px). Ground units: 2–3 px contact shadow. Structures and cliffs: hard cast shadow ≥ 6 px along the stage sun direction. |
| Rotation | No runtime nearest-neighbour rotation of non-radial sprites. Direction frames instead (§5.2). |
| Bullets | Enemy bullets keep the reserved magenta band, white core, top layer, and gain a crisp 1 px dark rim and a 4-frame strobe. Nothing else on screen may use the bullet silhouette-plus-hue signature. |

### 3.2 Scale chart (logical px on the 270 px field)

| Class | Today | Target |
|---|---|---|
| Player aircraft | 11.5–19.5 wide | **32–36 wide** (≥ 12%) |
| Small air (scout, interceptor) | 15–18 | 22–28 |
| Medium air (corvette, gunship) | 22–29 | 40–56 |
| Heavy air (bomber, frigate, zeppelin) | 27–48 | 72–110 |
| Light tank / turret | 17×18 / 9×13 | 26×30 / 16×20 |
| Heavy tank, crawler, bunker | 22–23 | 36–44 |
| Gunboat / destroyer / cruiser | 12×22 / 19×39 / 23×48 | 22×44 / 40×96 / 56×140 |
| Core bosses S1–S6 | 84–135 wide | 180–250 wide |
| Classic bosses | 147–245 wide, 2× density | same size, redrawn at 1× density |
| Pickups / enemy bullets | 10–12 / 6–10 | 16 / 8–13 |
| Explosions small / medium / large / boss | 16 / 32 / 32 upscaled / — | 24 / 44 / 72 / 128 native, 8 / 10 / 12 / 16 frames |

### 3.3 Acceptance

The numeric tests are necessary, not sufficient: a frame of flat primary blocks could pass them. The reviewed gates decide.

**Automated, on captured frames:**

1. Mixed-land frames: terrain p05 V ≤ 0.15 and p95 V ≥ 0.75; ≥ 20% of pixels above V 0.6 on bright biomes. Open-sea frames instead: water S ≥ 0.65. (The original's own sea frames would fail the land rule.)
2. Terrain mean S ≥ 0.45 on non-industrial stages.
3. Mixed-land frames: macro σV ≥ 0.18 and macro/micro ≥ 1.5.
4. ≤ 48 authored background colours per stage; ≤ 512 unique colours per frame before optional lighting.
5. Player hull 11.5–14.5% of field width; smallest enemy ≥ 20 px.
6. Player-fire core alpha ≥ 0.90 solo, V ≥ 0.95 centre, no holes.
7. Bullet separation: colour difference (ΔE) between the bullet's magenta body, excluding its white and black, and both the terrain under it and opaque player fire, above a threshold in all five colour-vision modes. A plain luminance-contrast test is not used: any white-core, dark-rim sprite passes it trivially.
8. Clutter ban: no non-bullet sprite (hit-sparks, lock reticles, pickups) inside the bullet hue band or matching bullet size and shape.
9. Presentation matches the policy table in §4 at every listed viewport.

**Reviewed (vision-model reviewer plus owner), per stage:**

10. Side-by-side against `ref-original`: ≥ 4/5 on vibrancy, silhouettes, terrain craft, weapon punch.
11. Focal hierarchy: bullets, then player, then enemies, then terrain, readable in that order at a glance.
12. Colour harmony between sprites and the terrain they sit on; style unity per §3.1.
13. Motion filmstrips: player bank, turret sweep, explosion, surf loop, and a 3-second scroll clip, checked for stutter and shimmer.
14. Timed detection check: 2P Lv6 flamethrower plus a 72 px blast over bright sand and snow, bullets still found immediately, also in deuteranopia mode.

---

## 4. New technical envelope

| Constraint | Today | New | Enforced in |
|---|---|---|---|
| Logical playfield | 270×360 | **keep** | `src/sim/constants.ts` |
| Backbuffer | 540×720 | keep | `src/content/display.ts` |
| World art density | 2× | 1× logical; world layers snap to even backbuffer pixels | bakery, `atlas.ts`, `renderer.ts:3017` (`place()`), `bakeryUnits.test.ts:160` |
| Vertical chrome | 72 px | **0**: no padding, border as overlay, boss bar in-field | `arcade.css:418-421,480`, `CombatFrame.tsx` |
| Scale selection | `sharp_fit`, counted in backbuffer units | policy below, counted in logical units; new `auto` default with a save migration | `ui/format.ts:352-440`, `renderer.ts:2510-2590`, `filters.ts:30`, `storage.ts:893,1026` |
| Terrain colour law | S ≤ 0.45, V ≤ 0.48 | S ≤ 0.90, V ≤ 0.90, excluded only from the bullet band | `palette.ts:63` + tests in §7 |
| Shader value caps | terrain 0.52, water 0.46 | removed (high-contrast mode keeps 0.85) | `atmosphereLightFilter.ts`, `waterFilter.ts`, `renderer.ts` |
| `chromaGate` and forbidden band | 258–352° / 275–345°, low S and V floors | both **280–340°**, applying only to bullet-like pixels (S > 0.55, V > 0.55). Must stay wider than the bullet band (285–335°) by a margin. | `shaders/chromaGate.ts`, `palette.ts:57-58` |
| Player-fire alpha | 0.70 / 0.40 | 1.0 / 0.85 + additive core pass | `palette.ts:45` |
| Player-fire coverage | ≤ 35%, all pixels | ≤ 45–50%, opaque core only | `palette.ts:47` |
| Scorch / husk smoke alpha | ≤ 0.40 | ≤ 0.70; craters opaque | `palette.ts:50`, `terrainAndFx.ts` |
| Air shadow alpha | 0.42 | 0.62 | `renderer.ts:622` |
| Atlas pages | 1024², 1024×512 | up to 2048² | `atlas.ts:28-35` |
| Atlas VRAM | ≤ 10 MB; sector = 3,407,872 B | ≤ 64 MB; sector ≤ 24 MB | tests in §7 |
| Total VRAM | ≤ 22 MB | ≤ 128 MB | `v06.spec.ts:17` |
| Emissive | boss cores only | weapon cores, muzzles, explosion flash frames, afterburners, drawn additive | `atlas.ts:625`, `renderer.ts:1865` |
| Atmosphere pass | sun + haze + cloud shadow always on | haze off; one lighting pass; clouds optional, ≤ 2 discrete steps | `atmosphereLightFilter.ts` |
| Rim-light pass | on | removed; light is baked into art | same |
| Startup | cold bake < 650 ms | boot to playable ≤ 1.5 s, covering procedural bake plus PNG decode during migration | `bakeryUnits.test.ts:816` |
| Software-GL gate | drives all tiers | smoke test under `?graphics=balanced` only | `v01a.spec.ts:107` |

**Presentation policy.** Pick the largest whole number of screen pixels per logical pixel that fits the available height. If that would leave more than about 15% of the height unused, use a sharp fractional fit instead, so the playfield never gets smaller than it is today.

| Available height | Result |
|---|---|
| 720 (fullscreen 720p) | 2× → 540×720 |
| 768, 800 (incl. Steam Deck) | 2×, with 48–80 px spare |
| 900 | fractional 2.5× (2× would waste 20%) |
| about 1008 (windowed at 1080p, browser chrome) | fractional 2.8× |
| 1080 fullscreen | 3× → 810×1080 |
| 1440 / 2160 | 4× / 6× |

At 3× the backbuffer is scaled 1.5×. Because world art sits on even backbuffer pixels, each logical pixel still lands on exactly 3 screen pixels; only glow and text are filtered. This path must also work on software WebGL, where the sharpening present filter is currently disabled (`renderer.ts:2556`). Until direction frames ship in Phase 2, runtime-rotated sprites will shimmer more at 1× than today; this is an accepted interim state.

Resolution is deliberately not changed. Moving to 240×320 would touch 274 literals across sim and content and invalidate every flight path, boss coordinate and replay.

---

## 5. Production pipelines

### 5.1 Measurement harness (built first)

- `tools/gfx/capture.mjs`: promoted from `agents/graphics-review/tmp/capture.mjs`; frames for every stage at start/mid/late/boss via the debug bridge, plus short frame sequences for filmstrips.
- `tools/gfx/metrics`: the §3.3 statistics per frame.
- `tools/gfx/sheet.mjs`: contact sheets per sprite family at 1× and 4×, composited over each stage's terrain.
- `tools/gfx/compare.mjs`: side-by-side boards of ours vs `ref-original`.
- Every wave ends by running these and attaching the board and metric table.

### 5.2 Sprites

**Track L (≥ 40 px machines): `tools/spritegen`.**

1. Each unit is a small TypeScript module of parametric low-poly geometry with material IDs.
2. A deterministic TypeScript software rasteriser renders orthographic ID, normal and depth passes at 4× target size. Lighting and quantisation happen in TypeScript. Blender (`/usr/bin/blender`, 5.3) is optional for previews only: its output drifts between versions and it needs a GL context.
3. Box-downsample to 1×, snapping each pixel to its material's ramp by material ID, not nearest RGB. This is the step that removes the CG look.
4. Selective outline, orphan-pixel removal, jaggy cleanup.
5. 2D decal pass (reusing `Px2x`) for markings, hazard stripes and emissives.

**Track S (≤ 36 px units): pixel-mask grids.** Palette-indexed grids authored silhouette first, then clusters, then ramp shading. Each pass is rendered at 1× and 4× on its stage terrain next to the reference frames and critiqued by a vision model against a rubric; at most five passes before owner review. Frames (bank, wreck) are authored as edits of the base grid so they stay consistent.

**Frames.**
- Player: 5 bank frames showing real roll (matches today's `BankIdx`); 7 is a later option.
- Turrets with limited traverse (±90°): 9 direction frames. Free-rotating turrets and `faceVelocity` craft: 16. Boss turrets: 32.
- Propellers and rotors 4; every destructible gets damaged and wreck frames and at least 4 debris types.

**Manifest.** `atlas.get(spriteId)` stays the only interface, so renderer call sites do not change. Each entry must carry everything the hybrid atlas uses today: anchor, layer, pixel scale, silhouette eligibility (shadows and hit-flash, including the `husk_`, `_treads_`, `_wake_`, `_bogie_`, `_thruster_`, `_hull_scar_`, `_turret_wreck` families), emissive mask and runtime-emissive flag, P1/P2 and high-contrast variants, split-turret ring offsets, boss turret and core sockets, core-flash frames, wreck and scar overlays, and the generator version. The player outlines also feed the UI ship schematic (`airframeHulls.ts`), so one source must drive both. The loader interface is frozen at the end of Phase 1.

**Kept as code-painted** at 1× with the new ramps: bullets, pickups, HUD pips and all FX, which are the strongest part of the current art.

**QA gate.** `tests/render/artBible.test.ts` checks each entry: size class, colour count and ramp membership, S/V spread, dark-edge fraction, no orphan pixels, frame completeness, consistent lit side across direction frames, bullet band. The vision-model review of the contact sheet then scores silhouette, readability and material identity; a fail blocks the merge.

### 5.3 Terrain

- **Tile size:** 8×8 logical cells authored as 16×16 metatiles.
- **Vocabulary:** 8–12 base motifs per stage (roughly 40–80 base tiles), plus generated transition sets. Fire Shark gets its look from a small, strong vocabulary, not from tile count.
- **Palette:** 3 sub-palettes × 15 colours + shared black per stage, reviewed as a palette sheet before any tile is made. Materials sit ≥ 0.2 V apart at mid-tone.
- **Tile production:** two candidates run head to head in Phase 1. (a) `tools/tilegen`, structured motif generators with fixed ramps and no value noise: directional wave strokes, leaf-cluster canopies, stepped cliffs, sand ripples, deck plating. (b) The generate-then-quantise track from D4, if approved. Either way the committed PNG is the source of truth and passes the same seam, blob and dither checks.
- **Transitions:** 47-tile blob sets per material pair, including land-to-land (grass/forest/tarmac/dirt), which do not exist today. Coastlines get a dark wet band plus a light foam band ≥ 2 px.
- **Classic visual maps:** generated from the existing semantic grid by upsampling to 8 px sub-cells and smoothing with marching squares, so coasts curve. The semantic grid stays the gameplay truth. **Agreement must be 100% on spawn and path cells** (`terrainField.test.ts:1195` asserts zero spawn/surface mismatch) and ≥ 90% elsewhere.
- **Core visual maps:** Core S1–S6 have no grid; they are analytic `BiomeTerrainField` classes and segment length is decided at runtime. They get per-segment chunk maps rasterised from `sampleSurfaceAtWorld`, plus loopable filler chunks and seam tiles. The `BiomeTerrainField` API that `livingWorld.ts` queries (`sampleSurface`, `queryCanopiesNear`, `findBridgeNear`) is kept and answered from the visual map.
- **Runtime:** `TerrainRibbon` keeps its toroidal buffers and incremental row painting; `paintTerraceRows` becomes a blit from the decoded tileset. **Animated water and surf go on a separate sprite/tile layer above the ribbon**, because re-animating rows already painted would mean re-uploading the whole strip. Open water may keep a retuned `WaterFilter`; that is decided in the pilot.
- **Landmarks:** multi-tile set-pieces through Track L with baked cast shadows: bunkers, hangars with parked aircraft, piers, radar, tank farms, bridges, carrier decks. One every 1–1.5 screens, 8–12 per stage, ≥ 3 types per stage. Includes Classic Stage 1's takeoff overpass.
- **Layers:** far layer 0.5–0.8× (sea floor, chasm), main 1.0×, sparse cloud overlay 1.3–1.6× at ≤ 15% coverage.
- **Budget:** VRAM unchanged; RAM cap of 2 MB decoded tileset per active stage.

---

## 6. Phases

Each phase ends with the harness run, a comparison board and `pnpm verify:v1` green.

### Phase 0 — Unlock (render-only, no golden changes)

Removes the self-imposed limits. Expect a visible but partial improvement: existing art gets brighter, sharper and more solid, but keeps its noise and small scale.

| Step | Change | Verify |
|---|---|---|
| 0.1 | Harness (§5.1) and baseline metric table | table matches the review numbers |
| 0.2 | Budget constants raised to the §4 envelope; "0 B extra VRAM" assertions deleted | budget tests green at new values |
| 0.3 | New colour law: retire `TERRAIN_LIMITS` as a ceiling, remove shader caps, narrow `chromaGate` and the forbidden band to 280–340°. Add the bullet-separation and clutter-ban tests in the same change. | §3.3 tests 7–8 on all biomes and colour-vision modes |
| 0.4 | Re-tune **three probe biomes only** (sea, Classic S6 desert, Core S5 snow) on the existing rasterisers. Brightening all 16 noise palettes would only make the noise louder; the rest wait for new tiles. | tests 1–2 on the probes; bullet check on the two brightest |
| 0.5 | Presentation: zero vertical chrome, boss bar in-field, boss-strip banner states re-homed, policy table of §4, `auto` scale mode with save migration | test 9 at every listed viewport, including software WebGL |
| 0.6 | Opaque player fire, additive emissive core pass (needs 0.2), bullet 1 px dark rim and 4-frame strobe with a reduced-flash fallback, hit-sparks and lock reticles moved out of the bullet signature | tests 6–8; 2P Lv6 worst case captured |
| 0.7 | Trim post chain: haze off, rim light off, shadows to 0.62 alpha, scorch and crater alpha raised | before/after board |

### Phase 1 — Pilots and the vertical-slice gate

Proves the pipelines before committing the bulk of the work.

| Step | Deliverable |
|---|---|
| 1.1 | Sprite shootout at target scale: player and light tank each built three ways (Track L, Track S, current), plus one ≥ 40 px unit (gunboat with turret) in Track L |
| 1.2 | Tile pipeline, visual-map generator and blitter on **Classic Stage 2** (grass, forest, surf, sea, harbour: five materials and land-to-land transitions), with 4 landmark types. Plus a one-screen island strip in the style of the reference coast frames. Classic Stage 3 is not used as the slice: about 80% of it is open water. |
| 1.3 | Tile shootout: coded motifs vs generate-then-quantise (PixelLab, D4) on the same palette |
| 1.4 | Flamethrower rebuilt at full spec; small/medium/large explosions at native 24/44/72 px |
| 1.5 | Player shield ring and focus brackets redesigned for a 32–36 px hull (wingtip arcs instead of an r=13 circle) |
| 1.6 | Manifest and loader interface frozen; integration branch created for Phases 2–4 |
| **Gate** | Six-panel board: (1) island strip vs reference at 1080p 3×; (2) mixed land with transitions, landmarks and cast shadows; (3) the blind sprite shootout on terrain; (4) 2P Lv6 flamethrower, 72 px blast and bullets on bright sand, plus deuteranopia; (5) filmstrips and a 3 s scroll clip; (6) the full 1920×1080 page with HUD and wings. **Owner sign-off required.** The gate fixes D3 and D4 from results. If neither sprite track beats the current sprites, fall back to code-painted sprites at 1× with the new ramp and outline rules. |

### Phase 2 — Sprite roster

- Player aircraft (v0.7 roster per D9), the ten most frequent enemies, then the remaining Core and Classic enemies, ground vehicles, ships, turrets, pickups.
- Direction frames replace runtime rotation (`renderer.ts:664,3562`).
- Shadows from silhouettes.
- **Core boss geometry is designed here**, ahead of its art, so the sim part offsets land in the same re-freeze (§8).
- All sim-adjacent changes in §8 land together at the end of this phase: **re-freeze R1**.

### Phase 3 — Terrain, all 16 stages

- **Core S1 first** (it is the default campaign's opening), then the remaining Classic stages, then Core S2–S6.
- Palette sheets for every stage reviewed before tiles are made.
- Landmark kit grown to 30–40 set-pieces.
- Decals: opaque 2–3 colour craters in 4 sizes, ΔV ≥ 0.25, persisting to scroll-off.

### Phase 4 — Weapons, VFX and impact

- Remaining weapon sets (v0.7 roster): no alpha holes, 2–8 frames, sizes per report E §2.1. Flame weapons use the white-hot gold/orange identity (D10).
- Bomb: sweeping wall of animated fireballs plus the already-baked `fx_bomb_ring`, embers, ground scorch.
- Boss part breaks: turret debris, shockwave, permanent socket fire. Boss death: 128 px 16-frame bloom, 20–24 staggered blasts, burning split hulk.
- Sprite-based smoke, sparks and enemy muzzle flashes replace `Graphics.circle()` primitives.
- Damaged-enemy smoke below 50% HP, fire below 25%; burning wrecks.
- Animated pickups (6-frame medals), enemy propellers and rotors.
- Impact table from report E §2.2. Hit-stop visuals consume the sim hook added in R1.

### Phase 5 — Bosses, frame and presentation polish

- Core bosses S1–S6 art at 180–250 px on the geometry fixed in Phase 2.
- Classic bosses redrawn at 1× density; today they are 2× and would be the only mixed-density sprites left.
- Frame and UI: side panels, bezels and the refit, pause and debrief overlays restyled to the arcade palette so the playfield is not flanked by navy grids and black voids; shaded glyphs for the in-playfield pixel font; floating stage banners with slide-in; stage transitions.
- Title: hero aircraft art and an arcade-style attract screen.
- Optional CRT/scanline mode at ≥ 3× only, off by default.

### Phase 6 — Cleanup

- Delete procedural painters and tests with no remaining consumer.
- Update `ARCHITECTURE.md` §4 and `CORE_DESIGN.md`.
- Final full-campaign capture and metric table against the baseline.

---

## 7. Test and budget ledger

The readability intent survives as measured separation instead of a dark world.

| Tests | Today | Becomes |
|---|---|---|
| `biomes.test.ts:130-179`, `paletteBakery.test.ts:381-411,441,648`, `classicTilemaps.test.ts:92`, `bakeryWeaponsFx.test.ts:584` | terrain S/V ceiling, bullet band | new palette law, §3.3 tests 1–4 |
| `readability.test.ts:198-219,285-298,364,531-703,787,819` | 0.70/0.40 alpha, 35% coverage, 16×26 flame cap | opaque-core coverage, bullet separation over fire |
| `shaders.test.ts` | exhaustive chromaGate sweep | narrowed gate |
| `rendererFoundations.test.ts:41-43,527,825`, `classicBossVisuals.test.ts:103,212,436`, `bakeryUnits.test.ts:160,816,899,1079,1107`, `v06.spec.ts:16-17`, `tests/content/budgets.test.ts` | VRAM, sprite size, bake time, sim-to-render part binding | §4 envelope; binding re-pointed at the manifest |
| `tests/ui/arcadeUi.test.ts:143-240,1093`, `tests/platform/storage*.test.ts`, `v03.spec.ts:10,274,308`, `v01a.spec.ts:111`, other 1280×720/800 layout assertions | current chrome, fit fixtures, default scale mode, `presentPassActive`, `data-scale` meaning, 56 px airframe crop | new presentation policy |
| `terrainField.test.ts`, `authoredTileField.test.ts` (byte-for-byte `paintTerraceRows`, zero-extra-VRAM buffers) | per-pixel samplers | tile blit, map agreement |
| `heavySprites`, `px2x`, `arcadePresentation`, `livingWorld.test.ts` (crater alpha, `hitStopTicks` gating) | old sizes and caps | new values |
| At R1: `determinism`, `survivalInvariants`, `coopContract`, `bossDismantle`, `bossBudgets`, `campaignClear`, `pacingInvariants`, `originReadability`, `v10.spec.ts` | frozen goldens and balance bands | re-frozen once, bands re-checked |

**New:** bullet separation, clutter ban, `artBible.test.ts`, asset and manifest hash test, tileset RAM cap, visual/semantic agreement, screenshot metrics, presentation policy table.

---

## 8. Sim-adjacent changes

Phase 0 and Phase 1 are render-only: the sim imports nothing from render and uses no tilemap, so golden hashes do not move. Bigger sprites, however, drag several sim values with them. All of these land together in **re-freeze R1** at the end of Phase 2:

| Change | Why visuals need it |
|---|---|
| Shot-hit radius grows with sprite size; body-contact radius stays near today's (D5) | shots must connect where the sprite is drawn, without making collisions deadlier |
| Spawn clearance and despawn margins (fixed 40 px today, `enemies.ts:60-62`, `timeline.ts:434-478`) | 72–140 px enemies would pop in and out at the screen edge |
| Per-emitter bullet origins on large ships | bullets come from the hull centre today; on a 140 px cruiser they would leave mid-deck instead of from the turrets |
| Player bounds and pod/muzzle offsets (`constants.ts:24`, `weapons.ts:83-127`) | tuned for a 16 px hull; a 32–36 px hull overhangs the field edge by 8–10 px |
| Core boss part offsets (`content/bosses.ts:42-94`) | bosses grow from 84–135 px to 180–250 px |
| Hit-stop hook (D6, optional) | impact |

R1 changes `CONTENT_HASH`, re-freezes `GOLDEN_SECTOR_HASHES` and replay fixtures, and re-runs the bot campaign-clear, survival and boss suites to confirm difficulty has not moved materially. One re-freeze is planned; budget for a second, smaller one if Phase 5 boss art forces geometry changes. Any hitbox code that lands earlier behind a flag must be hash-neutral while off.

Bigger sprites also cover more of the field. This is the main thing to play-test at the Phase 1 gate.

---

## 9. Risks

| Risk | Mitigation |
|---|---|
| The result stalls at "clean programmer art" or "plastic pre-render": brighter, sharper, bigger, but not Toaplan craft. **This is the biggest threat to the goal.** | Size-split sprite tracks; a reviewer that looks at every asset; small motif vocabularies; palette approval before production; a Phase 1 gate on a mixed-land slice with a blind shootout and motion review; defined fallbacks |
| Hidden sim coupling turns one re-freeze into rolling rebalancing | Full ledger in §8, all landed at once, boss geometry pulled forward |
| Brighter ground hurts bullet readability, which is why the clamp existed | Separation and clutter tests land with the new law; crisp rim and strobe; timed detection check on sand and snow |
| Terrain is the largest art cost (16 stages, 30–40 landmarks), and Core needs its own map path | Shared motifs; one stage proven first; Core chunk-map approach specified up front |
| Tile generators drift back into noise | Macro/micro and dither-fraction tests are hard gates |
| Phases 2–4 all edit `renderer.ts`, `atlas.ts`, `palette.ts`, `readability.test.ts` | Loader interface frozen in Phase 1; shared integration branch |
| Tauri on Linux (WebKitGTK) sometimes runs WebGL in software | `balanced` tier kept and smoke-tested; the 1.5× present path must work there |
| Provenance | No ROM-derived pixels, tracing or image-to-image from Fire Shark. The captures in `agents/graphics-review/ref-original/` are for comparison only and must not be committed. Layout provenance per D7. The name "Fire Sharker" deserves a trademark check before any public release. |

---

## 10. Execution model and v0.7

**Order:** Phase 0 → Phase 1 gate → Phases 2, 3 and 4 on a shared integration branch with per-family worktrees → Phase 5 → Phase 6.

**Overlap with v0.7** is larger than file names suggest:

- v0.7 workstreams own `CombatFrame`, `src/ui/**`, `storage.ts` and `src/render/**`, and migrate all 12 render tests.
- v0.7 pins plane size at `halfSpanPx ≤ 14` and ≤ 56×56, which contradicts 32–36 px planes; its §2.1 caps must be amended.
- v0.7 pins albedo fill at 576/1024 rows and player-fire coverage at ≤ 34,020 px and 27.3% in 2P; these go with the old budgets.
- v0.7's Phase 4 time-to-kill lock (640 cells) is invalidated by D5. Either R1 lands before that lock, or the gate is re-run.
- The scale-mode save migration belongs in v0.7's storage v4.

**Merge plan (D9):**

1. v0.8 branches from `main` in its own worktree. Phases 0–1 are render, UI-layout and tooling changes.
2. The v0.8 lead merges `weapon-streamlining` into the v0.8 branch as soon as v0.7 is complete, and before Phase 2 starts, resolving the conflicts above in favour of v0.7's behaviour and v0.8's visual envelope. Both test suites must be green after the merge, with v0.7's size and coverage pins rewritten to the §4 values.
3. Phase 2 onward targets the v0.7 plane roster. Re-freeze R1 is coordinated with v0.7's balance lock: it lands before the lock, or the time-to-kill gate is re-run afterwards.
4. While both branches are live, v0.8 avoids gratuitous edits in files v0.7 is rewriting (`src/ui/**`, `storage.ts`, weapon catalogues) and keeps its changes there small and isolated.

**Agents:** implementation waves per family or stage in isolated worktrees; mechanical per-item stages on Sonnet or Haiku class models; palette design, QA and synthesis on top models; a vision-capable reviewer on every contact sheet and board. Every brief carries a report cap and a token budget.

---

## Appendix: source reports

| Report | Lens |
|---|---|
| `agents/graphics-review/reports/A-render-envelope.md` | every visual constraint with file:line and proposed value; scaling |
| `…/B-sprite-craft-pipeline.md` | measurements of all 636 sprites; pipeline options; art-bible rules |
| `…/C-terrain-backgrounds.md` | terrain metrics; tile pipeline; per-stage composition |
| `…/D-art-direction.md` | per-screenshot defects; palette and scale rules; direction for all 16 biomes |
| `…/E-vfx-animation.md` | per-effect audit table; effect specs; impact checklist |
| `…/F-external-research.md` | Fire Shark arcade and Mega Drive hardware numbers; modern pipelines; PixiJS options; legal guardrails |
| `…/G-redteam-technical.md` | feasibility findings folded into §4, §5, §7, §8, §10 |
| `…/H-redteam-art.md` | art-outcome findings folded into §2, §3, §5, §6 |

---

## Outcome

Summary of what v0.8 actually delivered through Wave 8 (`9f30fdc`) plus the Wave 9 closing wave (`v08/w9-default`, `v08/w9-sim-pacing`, `v08/w9-docs`). All counts below are measured directly from the repository; the test suite was not executed during this documentation pass.

### 1. Phase-by-Phase Status

| Phase | Plan | Built | Deviations & Why |
|---|---|---|---|
| **Phase 0 — Unlock** | Harness, raised VRAM/RAM caps, new colour law & narrowed `chromaGate`, 3 probe biomes, zero vertical chrome + `auto` scale migration, opaque fire + additive emissives + bullet rim/strobe, trimmed post chain. | **Done.** `tools/gfx/` harness, `64/24/128 MB` VRAM caps, `TERRAIN_LIMITS` `S/V ≤ 0.90`, `FORBIDDEN_BULLET_BAND` `280°–340°`, `chromaGate` `270°–350°`, `bulletContrast.test.ts`, zero vertical chrome, in-field boss bar, `auto` scale (`DISPLAY_SCALE_MODE_REV = 1`), `1.0/0.85` player fire + `512²` Core emissive page, rimmed strobed bullets, haze & rim-light removed. | `tests/render/bakeryUnits.test.ts` kept its tighter cold `< 650 ms` / warm `< 150 ms` CPU gate on `bakeCoreSprites` instead of raising to `1.5 s`. `tests/e2e/v01a.spec.ts` kept `/?latencyProbe=1&latencyMarker=1` (software GL auto-selects `balanced`) rather than forcing `?graphics=balanced`. |
| **Phase 1 — Pilots & Gate** | Blind sprite shootout (Track L / S / P), tile pipeline on one mixed-land stage, tile shootout, rebuilt flamer & explosions, player ring redesign, frozen manifest/loader, owner gate. | **Done & signed off.** `tools/spritegen` (Track L), `tools/pixelmask` (Track S), `tools/artgen` (PixelLab v2 + `clean.mjs`), `tools/tilegen`, `v8Fx.ts` flamer & `24/44/72 px` explosions, wingtip-arc shield rings, `SpriteManifestV1` + `v8Packs.ts`. | **Vertical slice:** Classic Stage 2 (5 materials, land-to-land transitions, harbour) was taken to final quality and approved instead of Classic Stage 3 (~80% open water). **Water:** coded woven sea (`sea.mjs`, `seaLagoon.mjs`) beat PixelLab sea (L1/L6), so water moved to coded generation while PixelLab stayed primary for organic land tiles and landmarks (G1). **Sprite split:** Track L for ≥ 40 px / turreted machines & bosses, Track S for player planes and ≤ 36 px units, PixelLab excluded from multi-frame units after failing frame consistency (G2). |
| **v0.7 Merge (D9)** | Merge `weapon-streamlining` before Phase 2; keep v0.7 behaviour and v0.8 visual envelope. | **Done** (Wave 3 `m0`, `9dc6360`). `src/sim/**` and hashed content stayed byte-identical to v0.7 at merge time; Storage V4 absorbed `playerFireOpacity` and `displayScaleModeRev`. | Re-pinned Core runtime sprites `272 → 298` (+26 bullet strobe/HC frames) and Core VRAM `5 → 6 MB` (+1 MB runtime emissive page). Later `planeHulls.ts` caps were restored to `56 / 14` since v0.8 planes load from packs rather than `PLANE_HULLS`. |
| **Phase 2 — Sprite Roster & Re-Freezes** | v0.7 planes, all Core & Classic enemies, direction frames, silhouette shadows, Core boss geometry, single sim re-freeze **R1** (D5 split radii, spawn clearance, turret emitters, plane clamps, D6 hit-stop). | **Done** across Waves 2–7. All 48 enemies, all 5 v0.7 planes (P1/P2 × 5 banks), pickups, 1× ordnance, wing pods, and direction sets committed; `enemyHitGeometry.ts` generated offline by `tools/simsize/enemyHitGeometry.mjs`. | **Two re-freezes + small follow-up:** R1 (`w4-sim-r1`) landed D5/D6/lead-in/clamps, but Wave 4 art edits drifted 12 rows and a brittle single-seed `lowHold` Spread bot check blocked regen. **R2** (`w7-sim-r2`) regenerated all 48 rows (0 waivers), added boss-add lead-in, shifted 194 early spawns so 0/3,107 members are lead-in-capped, finalised 5-plane clamps, clamped pickup X `[8, 262]`, added `hitStopLatchedInputMask`, wired 8 more emitter units + `bindOffsetXFx/YFx`, and switched the Spread gate to 16 seeds. Wave 9 Task B (`v08/w9-sim-pacing`) follows up on R2's pre-boss dead-air regression (`SIM_R2_AUDIT.md` P1-1). **P2 livery:** changed from Amber to White/Pale Steel + Cyan trim in Wave 7 (`p6`) because gold P2 blended with gold enemies and medals. **Bosses:** kept frozen sim part coords and scaled visuals via oversized hulls + render-only overlays (L3). |
| **Phase 3 — Terrain (16 Stages)** | Core S1 first, then Classic, then Core S2–S6; 30–40 landmarks; opaque craters; ≤ 2 MB RAM per active stage. | **Done** across Waves 2–8. All 10 Classic stages (`StageTileField`) and all 6 Core chunk-map stages (`CoreStageTileField`) built, hash-pinned, and verified at 100% water/solid agreement and ≤ 2 MB decoded RAM; 16 landmark packs (145 sprites, 198 map placements) with unified `#0b0d1a @ 150` 45° SE shadows. | Build order ran Classic (`S2`, then `S1/S3/S6/S9/S8`) and `Core S2` (chunk-map pilot) before `Core S1/S3/S4/S5/S6` and `Classic S4/S5/S7/S10`. Waves 7–8 reworked 13 stages after the `v3` and `v4` art reviews (e.g., Core 5 rebuilt as Frozen Sea, Classic 8 given its own coral-atoll kit, Classic 1/4/5/6/7/9/10 and Core 1/2/3/4/6 overhauled). |
| **Phase 4 — Weapons, VFX & Impact** | All 5 weapons + Overhauls at 1×, sweeping bomb, boss part breaks/death, sprite smoke/sparks, 6-frame medals, hit-stop consumption. | **Done** (`v8Fx.ts`, `v8BeamSeeker.ts`, `v8OverhaulFx.ts`, `v8HitFlash.ts`, Wave 7 `p1`). Zero legacy L1–L6 sprite lookups across all 5 weapons Lv 1–6 + Overhauls; translucent warm-ivory hit-flash (`#fff0c8`, 55% peak); pickup backing halo/ring. | Initial opaque fire carpeted the playfield (L4, `v3` review); Wave 7 `p1` narrowed Flamer side streams (9 px @ 0.70 alpha, solo Lv 6 `22.12% → 11.45%`), redrew Torch as directional teardrop waves, cut Seeker smoke ~70%, and added far-field fade on Spread/Beam Lv 6. |
| **Phase 5 — Bosses, Frame & Polish** | 6 Core bosses (180–250 px) + Classic bosses at 1×, cabinet UI restyle, shaded pixel font, floating banners, hero title art & attract screen, optional CRT at ≥ 3× (TATE out of scope). | **Done** (Waves 3–8). All 16 bosses redrawn in Track L + `BossVisualSpec.overlay`; `v8cabinet.css` unified `--px` grid + 3 `Sharker Pixel` WOFF2 fonts; `V8WingCabinet` hardware bays; `v8FloatBanner.ts`; `V8TitleStage` full-viewport Attract curtain + ≥ 45% hero banner + 35° hero plane + swept-fin logo + 46×48 plane cards; `CrtPresentFilter` (`scanlines`/`crt` at ≥ 3×). | **TATE mode** remained out of scope (D12). Attract screen shows key art and `PRESS START` once per session rather than a cycling gameplay demo / high-score loop. |
| **Phase 6 — Cleanup** | Delete obsolete procedural painters/tests, update `ARCHITECTURE.md` & `CORE_DESIGN.md`, final full-campaign capture & metric table. | **In progress (Wave 9).** Task A (`v08/w9-default`) flips `v8art` / `fs-v8ui` on by default with `?v8art=0` opt-out; Task B (`v08/w9-sim-pacing`) fixes R2 dead air; Task C (`v08/w9-docs`) updates `ARCHITECTURE.md`, `CORE_DESIGN.md`, and this Outcome section. | Legacy procedural painters are kept behind `?v8art=0` rather than deleted in Wave 9. A unified post-Wave-8 16-stage capture and metric table has not yet been committed. |

### 2. Final Asset Inventory (Repository Count)

| Category | Count | Details |
|---|---:|---|
| Listed sprite packs (`assets/sprites/packs.json`) | **45** *(44 manifested)* | `core-b` is an intentional empty coverage marker (all S4–S6 Core enemies already covered by other packs); 1 unlisted Phase 1 PixelLab candidate (`assets/sprites/pilot-p/sprites.json`, 4 sprites) also sits on disk. |
| Total committed sprites (44 manifests) | **3,012** | Breakdown below. |
| — Boss packs | **16 packs / 2,034 sprites** | 6 Core bosses (`core-s1-boss`..`core-s6-boss`: 782 sprites) + 10 Classic bosses/miniboss (`c1-boss`, `s2-boss`, `c3-boss`..`c10-boss`: 1,252 sprites). |
| — Unit packs | **8 packs / 675 sprites** | `s2-ground` (192), `s2-air` (12), `s2-small` (101), `c-fort` (72), `c-rail` (93), `c-seaair` (130), `c-small` (68), `core-a` (7). |
| — Landmark packs | **16 packs / 145 sprites** | One pack per stage (`pilot-landmarks` for Classic S2, `classic_s1/s3..s10-landmarks`, `core_s1..s6-landmarks`); **198** placed anchors across the 16 maps. |
| — Player-plane packs | **2 packs / 70 sprites** | `v7-planes-jets` (42), `v7-planes-props` (28): all 5 planes × P1/P2 × 5 banks + prop/exhaust frames. |
| — Phase 1 shootout packs | **2 packs / 88 sprites** | `pilot-l` (50), `pilot-s` (38). |
| Stage tilesets (`assets/tiles/`) | **16 stages** *(+ `pilot-p`)* | 10 Classic + 6 Core `tileset.{png,json}`; **23,540** total unique 16×16 tiles (`966–1,730` per stage, all ≤ 2 MB decoded RAM cap). |
| Stage visual maps (`assets/maps/`) | **16** | 10 Classic fixed maps + 6 Core v4 chunk maps. |
| Palette JSONs (`assets/palettes/`) | **17** | `units.json` + 16 stage palettes (`classic_s1..s10`, `core_s1..s6`). |
| UI & Title assets (`assets/ui/`) | **66 files** | 60 PNGs (cabinet bezels, icons, wing hardware, 4-layer 640×400 hero art, 234×66 logo, 10× 46×48 plane cards), 3 WOFF2 fonts (`SharkerPixel-{Regular,Heavy,Compact}`), 2 JSONs (`title/manifest.json`, `title/palette.json`), 1 README. |

### 3. Test Inventory (Static Layout Count — Suite Not Run)

| Suite / Directory | Test Files | Static `it`/`test` Calls | `.each` Blocks | Notes |
|---|---:|---:|---:|---|
| `tests/app/` | 2 | 62 | 0 | Controller & Classic flows |
| `tests/audio/` | 2 | 99 | 4 | FM engine & 20-track OST |
| `tests/content/` | 9 | 162 | 12 | Catalogs, TTK envelope, `contentHashCoverage`, `enemyHitGeometry` |
| `tests/platform/` | 5 | 153 | 3 | Storage V4, legacy fixtures, input, loop, Tauri host |
| `tests/render/` | 64 | 838 | 9 | Palette/bullet contrast, shaders, CRT, readability, 16 bosses, packs, stage/core tiles |
| `tests/sim/` | 23 | 491 | 9 | Determinism, `v07Freeze`, balance, pacing, survival, co-op, replay |
| `tests/tools/` | 7 | 25 | 0 | `gfxMetrics` & `tilegen` builders |
| `tests/ui/` | 10 | 214 | 2 | Cabinet UI, Refit Bay, CRT setting, title manifest, `v8PolishP6` |
| **Vitest total** | **122** | **2,044** | **39** | Last committed full run (`wave8/v5/SIM_R2_AUDIT.md`, `d744ec8`): **122 files / 3,110 tests passed**. |
| **Playwright E2E (`tests/e2e/`)** | **8** | **37** | **0** | Last committed full Chromium run (`wave7/s2/R2_REPORT.md`): **39 specs passed**. |
| **Quarantine (`tests/QUARANTINE.md`)** | — | **0** | — | 0 quarantined rows. |

### 4. Measured Results (Baseline vs Latest Committed Tables)

#### Frame Metrics (`pnpm gfx:metrics`, 270×360 playfield; REF = Mega Drive Fire Shark 240×210 crop)

| Dataset | Mean S | V p05 | V p95 | %V>0.6 | cols95 | Uniq | macro/micro | Source |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| **Baseline** all non-boss (n=48) | 0.31 | 0.15 | 0.47 | 3% | 14 | 9,380 | 0.82 | `phase0/baseline-metrics.md` (`492cd84`) |
| **Baseline** open-sea (n=10) | 0.39 | 0.19 | 0.48 | 3% | 13 | 11,348 | 0.66 | same |
| **Baseline** mixed-land (n=38) | 0.29 | 0.15 | 0.46 | 3% | 14 | 8,862 | 0.86 | same |
| **Latest 16-stage table** all mid (n=16, hold-fire) | 0.55 | 0.13 | 0.80 | 38.3% | 20.3 | 662 | 0.92 | `wave7/v4/REVIEW.md` §4 (`6fc225f`, pre-W7/W8 polish) |
| **Latest 16-stage table** sea mid (C2, C3, C8, Core 2) | 0.85 | 0.13 | 0.68 | 6.8% | 18.0 | 864 | 0.61 | same |
| **Latest 16-stage table** land/other mid (n=12) | 0.45 | 0.12 | 0.84 | 48.8% | 21.1 | 595 | 1.02 | same |
| **REF** Mega Drive mixed land/sea (n=4) | 0.62 | 0.05 | 0.82 | 39% | 23 | 3,581 | 1.79 | `phase0/baseline-metrics.md` |
| **REF** Mega Drive open sea (n=4) | 0.84 | 0.14 | 0.49 | 3% | 14 | 3,015 | 0.44 | same |

*Note on post-`6fc225f` changes:* No unified 16-stage `pnpm gfx:metrics` table has been committed after Waves 7–8. Committed per-task notes document substantial subsequent improvements on the weakest `v4` stages: Classic S1 mid `%V>0.6` `66% → 32%` & `mac/mic` `0.64 → 0.90` (`wave7/p2/NOTES.md`); Classic S6 mid `V p05` `0.24 → 0.11`, `%V>0.6` `79% → 54%`, `mac/mic` `1.33 → 1.66` (`p2`); Classic S9 mid `V p05` `0.18 → 0.11`, `%V>0.6` `74% → 65%`, `mac/mic` `1.27 → 1.43` (`wave7/p3/NOTES.md`); Core S4 mid `V p95` `0.91 → 0.84`, `%V>0.6` `66% → 43%` & Core S5 mid `V p05` `0.13 → 0.09`, `%V>0.6` `64% → 43%`, `mean S` `0.36 → 0.53` (`wave8/q2/NOTES.md`); Core S1 mid `mean S` `0.59 → 0.51`, `%V>0.6` `56% → 21%` & Core S3 mid `mac/mic` `0.55 → 0.76` (`wave8/q3/NOTES.md`); Classic S5 non-boss `mac/mic` `1.09 → 1.21` (`wave8/q6/NOTES.md`); Classic S7 mean `mac/mic` `0.58 → 1.23` and Classic S4 mid `%V>0.6` `61% → 41%` (`ab6d645`).

#### Net Sim Balance (R1 + R2 vs v0.7, `wave8/v5/SIM_R2_AUDIT.md`, 60 campaigns)
* Live clear time (excluding hit-stop): Core baseline `+0.2%`, Core mastered `+0.6%`, Classic baseline `+0.4%`, Classic mastered `+0.1%`.
* Boss live fight time: `−1.1%` to `+1.6%` in aggregate; `0` timeouts across the 75-cell boss matrix (`917–4,161 t` live vs `[900, 4,200] t`). Hit-stop adds ~`1.1–1.4%` wall-clock time.
* 2P Lv 6 opaque-core player-fire coverage (`wave7/s2/R2_REPORT.md` §6.5): headline worst case `Bulwark + Bulwark` Capstone `32,469 px` (`33.40%`, `16.6 pp` below the `50%` ceiling).

### 5. Known Remaining Weaknesses (Not Fixed as of `9f30fdc`)

Taken from `wave6/v3/REVIEW.md`, `wave7/v4/REVIEW.md`, `wave8/v5/SIM_R2_AUDIT.md`, and `wave8/q6/LANDMARK_SWEEP.md` (excluding items already resolved in Waves 7–8):

* **Art & visual review (`v3`, `v4`, `q6`):**
  1. **No independent post-Wave-8 art re-review or unified 16-stage metric pass** has verified Wave 8's terrain/title overhauls (`q1`–`q6`) end to end.
  2. **Unfixed landmark lookalikes & outline/shadow nits** outside `q6`'s ownership (`wave8/q6/LANDMARK_SWEEP.md`): `core_s1` `parked_trucks`; `core_s3` `smelter_vat`, `control_cabin`, `ladle_car`, and `chimney_stack` outline; `core_s4` `watchtower` and `dune_wreck`; `core_s5` `weather_station`, `radar_hut`, and `beacon_mast`; minor NW-outline/shadow nits in `classic_s6` (`wreck` shadow skew), `classic_s8`, `classic_s9` (`mast` shadow east), and `core_s2`. Also `s2-ground` `v8l_fuel_depot` has low body contrast (`OKLab ΔE 11.7–13.5`) on Classic S5 warm concrete/straw (`q6/NOTES.md`).
  3. **Boss & stage nits from `v3` not reworked in Wave 7:** Classic S1 Siege Tank lacks an asymmetric detail; Classic S5 Vanguard Hover-Tank remains rigidly mirrored; Classic S7 Silver Heavy Bomber Wing reads as an elite squad (~60 px per bomber); Classic S8 carrier deck remains a fairly uniform grey slab; Classic S2 mid lower sea (`y > 140`) is sparse; Classic S1 `at2450` elite banner enters clipped/half-transparent at the right edge; Core S2 gun-pad hit-flash cream-disc artefact.
  4. **Attract screen & pickup drops:** `V8TitleStage` shows the full-height `PRESS START` attract curtain, but has no cycling demo, high-score table, or stage preview loop (`v4` §5). Medal pickups gained a dark backing halo/ring (`p1`), but still spawn on enemy X rather than offsetting ±18 px from the player's shot column (`v3` §2).
  5. **Orphaned & legacy sprites:** 9 retired `v8s_player_*` frames in `pilot-s` and 8 unused salvage/fragment frames in `s2-small` remain packaged until those packs are regenerated (`MERGE_REVIEW.md` P2-7); enemy bullets (`bullet_enemy_*`) remain code-baked 2× sprites with v0.8 rim/strobe (`v3` §7).
  6. **Unresolved UI copy vs palette mismatch:** `src/ui/format.ts` (`WEAPON_HUE`, `WEAPON_TAGLINE`, `WEAPON_BLURB`) and `src/ui/viz/ShotPatternPreview.tsx` still label and draw `wpn_flame` (HG-9 Torch Bulwark) as a *cobalt* plasma torch, whereas live gameplay rendering uses the D10 gold/orange flame palette (`src/render/palette.ts`, `v8Fx.ts`).
  7. **Harness & render edge notes:** Core seg-6/7 boss-seam transition is not reached by `tools/gfx/capture.mjs` (`v4` §2); `bossPartsScratch` is not refreshed during boss wreck frames (`MERGE_REVIEW.md` §4).
* **Simulation & tests (`wave8/v5/SIM_R2_AUDIT.md`):**
  1. **P1-1 Pre-boss dead air at gate edge:** S2 Beam dead air sits at `10.3–10.7%` across 8 seeds (gate `< 11%`), S1 Beam up to `10.3%`, S6 Beam longest empty streak `148 t` on 3/8 seeds (gate `< 180 t`); single-seed pacing check hides proximity *(targeted by Wave 9 Task B `v08/w9-sim-pacing`)*.
  2. **P2-1 Dead O1 gate:** `src/sim/systems/enemies.ts:771–773` is unreachable because the v0.4 hull-centre `onScreen` gate (`:720`) already prevented off-screen bow-muzzle fire.
  3. **P2-2 Glacier gunship twin beams:** both beams of a volley emit from one underwing lens per volley instead of firing simultaneously from `(−13, 5)` and `(+13, 5)`.
  4. **P2-3 Boss-add lead-in timing:** `applyBossAddLeadIn` delays boss-add arrival by up to 53 t (unlike timeline spawns, which dispatch early and arrive on time).
  5. **P2-4 Per-boss drift & tight cell:** Classic Seeker C2–C4 live fight time `+24–28%` vs v0.7; Core S5 Beam `+10–11%`; `sec_2_azure_armada wpn_seeker` sits at `4,161 / 4,200 t` live (`39 t` headroom).
  6. **P2-6 Classic campaign bot seed invariance:** seeds `20260301`, `7`, and `1` hit an identical C1 Seeker death at tick `3,989` before RNG diverges.
  7. **P2-7 `verifyReplay` content-hash guard:** `src/sim/replay.ts:746` does not explicitly reject `replay.contentHash !== registry.contentHash` before running checkpoint comparison (pre-existing).

### 6. Open Provenance & Legal Notes

* **Classic stage semantic layouts (Owner Decision D7 — open before public release):** `src/content/classic/classicTilemaps.ts:1–9` documents that the 10 Classic 20-column semantic grids were transcribed from the stitched plane-B maps of the 1990 *Fire Shark* Mega Drive release (with hand-authored Stage 1 takeoff rows `0..35` and bridge additions). All v0.8 visual tilesets, landmarks, sprites, and bosses are independently authored, but whether to re-author the semantic layouts themselves remains an open owner decision before any public release.
* **Name trademark check:** *"Fire Sharker"* still requires a trademark clearance check before any public release (§9).
* **Reference captures:** `agents/graphics-review/ref-original/` is gitignored and contains **0** files tracked in git (`git ls-files`); reference captures were used locally for side-by-side comparison only and never committed or fed to image-to-image models.
* **AI-generated assets (PixelLab v2, D4):** used strictly for static art (organic terrain kits, Wang corner transition sets, static landmarks, and title coast/smoke base plates) — never for multi-frame animated units, and never prompted with *Fire Shark* references or frames. Raw API outputs were cached only in gitignored local directories and passed through deterministic local cleanup (`tools/artgen/clean.mjs`, `tools/artgen/landmarkShadow.mjs`, `tools/uiart/build_title_art.mjs`): 1× pixel-grid snapping, OKLab quantisation locked to each stage's committed palette JSON, orphan speck removal, selective `#0b0d1a` outlines, unified 45° SE `#0b0d1a @ 150` shadows, and SHA-256 hash pinning in Vitest. Credentials were loaded at runtime from gitignored `.env.local` and never logged or committed.
