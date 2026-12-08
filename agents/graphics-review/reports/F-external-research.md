# External Research Report — Arcade Reference Bar, Modern Pipelines & PixiJS v8 Targets

**Seat F (External Research)** · Repo: `/home/ahirice/Documents/git/fire-sharker`

---

## 1. Findings — Ranked Root Causes & External Evidence

### Root Cause 1 (Critical): The Deficit Is Authored Craft & Scale, *Not* VRAM Tightness
Comparing **Fire Shark / *Same! Same! Same!*** hardware budgets against Fire Sharker disproves the hypothesis that small VRAM caused our visual gap:

| Spec | Fire Shark Arcade (Toaplan TP-017, 1989) | Fire Shark Mega Drive (VDP, 1990) | Fire Sharker Today (PixiJS v8) |
|---|---|---|---|
| **Active Playfield** | **240×320** vertical (~57.6 Hz, 7 MHz clock) | **240×224** inside 320×224 H40 (+80 px HUD) | **270×360** logical (`540×720` `RENDER_SCALE=2`, [display.ts:7-16](/home/ahirice/Documents/git/fire-sharker/src/content/display.ts:7-16)) |
| **Tilemaps** | 3–4 hardware layers via **BCU-2** ASIC (BG/FG/top + fixed text); 8×8 / 16×16 4bpp tiles | **2** scroll planes (A/B, 8×8 4bpp, 32 B/tile) + Window HUD | Procedural `30×30` logical (`60×60` render) noise tiles ([palette.ts:26](/home/ahirice/Documents/git/fire-sharker/src/render/palette.ts:26)) |
| **Sprites** | **FCU-2** ASIC: 256–512 sprites, 8×8–128×128, X/Y flip, layer priority | **80** max on screen; **20 / 320 px** per scanline; 8×8–32×32 | Unlimited WebGL2 quads; 100% code-painted at startup |
| **Palette** | **15-bit RGB** (32,768 master); 1,024–2,048 indexed (`colorram1`/`2`, 16-color banks) | **9-bit RGB** (512 master); **4×16** palettes (**61** visible + backdrop) | 24-bit RGBA8, muted by terrain clamp ([palette.ts:9](/home/ahirice/Documents/git/fire-sharker/src/render/palette.ts:9)) |
| **Art ROM / Live VRAM** | **1 MB** 4bpp GFX ROM for all 10 stages (`gfx1` 512 KB tiles + `gfx2` 512 KB sprites = **8 MB** as RGBA8) | **512 KB** (4 Mbit) full cartridge; **64 KB** live VRAM | **10 MB** atlas cap (`3,407,872 B`/sector), **22 MB** total VRAM ([atlas.ts:4-17](/home/ahirice/Documents/git/fire-sharker/src/render/sprites/atlas.ts:4-17)) |

*Sources: MAME `toaplan1.cpp` (`ROM_START(samesame)` / `fireshrk`, [github.com/mamedev/mame](https://github.com/mamedev/mame)); Toaplan hardware specs ([toaplan.org](https://toaplan.org)); Rodrigo Copetti Mega Drive Architecture ([copetti.org/writings/consoles/mega-drive/](https://www.copetti.org/writings/consoles/mega-drive/)); Plutiedev VDP docs ([plutiedev.com](https://plutiedev.com)).*

Fire Sharker's **10 MB** atlas cap is **160× Mega Drive VRAM** and **larger than the entire 10-stage arcade PCB's uncompressed pixel data (8 MB)**. Yet our exact `3,407,872 B` per-sector cap and `0 B extra VRAM` dogma still caused two self-inflicted wounds: stripping runtime normal maps (`includeNormals: false`, `-8 MB`, [atlas.ts:8-9](/home/ahirice/Documents/git/fire-sharker/src/render/sprites/atlas.ts:8-9)) and investing ~55k LOC in procedural painters instead of authored art assets.

### Root Cause 2 (Critical): Violation of Toaplan's Pixel-Art Craft
Comparing `ref-original/fireshark_md_demo_1,2,4,6.png` with `ref-current/v02-combat-flame-lv6.png`, `v10-s2-ocean.png`, `v10-s4-dune-boss.png`, and `v10-s6-otakebi.png` reveals five gaps documented in Toaplan staff interviews (Naoki Ogiwara, Koetsu Iwabuchi, Tatsuya Uemura, Masahiro Yuge — [shmuplations.com/toaplan1990/](https://shmuplations.com/toaplan1990/)):
1. **Muddy terrain vs. hue-shifted color masses:** [palette.ts:9](/home/ahirice/Documents/git/fire-sharker/src/render/palette.ts:9) clamps terrain to `S <= 0.45, V <= 0.48`, creating murky water (`v10-s2-ocean.png`) and blurry Perlin clouds (`v10-s6-otakebi.png`). Fire Shark uses saturated flat masses (deep royal-blue sea with crisp diagonal wave crests, bright warm-tan sand with dark cliff drop-edges, emerald tree canopies) shaded with **4–6 step hue-shifted ramps** (cool purple/blue shadows, warm yellow/white highlights).
2. **Tiny sprites vs. heroic arcade scale:** Fire Shark's red biplane is ~**32 px wide** on a 240 px field (**13.3% width**); ground tanks are ~32×24 px with crisp rotation frames (`fireshark_md_demo_2.png`). Our player is 16–28 px logical on 270 px (**5.9%–10.4% width**) at `RENDER_SCALE=2`, reading like a speck inside a thin UI ring.
3. **Timid weapons & explosions:** Fire Shark's spread capsules (~8×18 px vivid neon green + white specular bar) and roaring orange-yellow-white flamethrower ribbons command the screen (`fireshark_md_demo_1,4,6.png`). Our `v02-combat-flame-lv6.png` draws Shark Torch as pale grey-blue ghostly stamps due to coverage/palette caps. Arcade explosions open with 1–2 blinding white-yellow flash frames, expand through saturated orange-red into dark crimson/charcoal smoke rings (6–10 frames), and stamp **permanent charred craters** onto the ground (`fireshark_md_demo_2,6.png`).
4. **Hard sprite borders & non-POT tiles:** `v10-s2-ocean.png` shows a visible rectangular frame around the bottom-left island. Toaplan relied on hand-drawn `8×8`/`16×16` shoreline/cliff transitions; our `30×30` logical (`60×60` render) tile pitch breaks standard `16×16` Wang/autotile tools.
5. **Flat vector bosses vs. shaded pixel clusters:** `v10-s6-otakebi.png` reads like flat CAD polygons rather than riveted shaded metal with bold cast shadows (Toaplan even flickered shadows at 60 Hz on pre-alpha PCBs like *Tiger-Heli* — [shmuplations.com/toaplan1990/](https://shmuplations.com/toaplan1990/)).

### Root Cause 3 (High): Modern Retro Shmup Benchmarks & 2025–2026 Pipelines
- **Remasters (M2 ShotTriggers *Toaplan Arcade Garage* & Bitwave Games):** Preserve exact low-res grids via **integer scaling**, optional **TATE** mode, subtle **CRT scanline/phosphor** shaders, and side-gadget HUD framing ([nintendolife.com](https://www.nintendolife.com)).
- **Modern Indies:** **Earthion** (Ancient / Yuzo Koshiro / Makoto Wada, 2025) targets native Mega Drive **320×224**, 61 colors, ~64-Mbit (~8 MB) cart; **Super XYX** uses arcade **240×320** TATE; **ZeroRanger** uses **320×480** with a razor-focused limited palette; **Blazing Chrome** runs **427×240** (16:9 240p); **Crimzon Clover**, **Drainus**, **Devil Engine**, **Gunvein**, and **Andro Dunos II** render to fixed pixel buffers (240p–480p or crisp 720p pixel grids) integer-upscaled to desktop.
- **2025–2026 Automatable Pixel-Art Pipelines:**
  - **Blender 3D-to-Pixel (*Dead Cells* pipeline, Thomas Vasseur — [gamedeveloper.com](https://www.gamedeveloper.com/art/art-design-deep-dive-using-a-3d-pipeline-for-2d-animation-in-dead-cells)):** Low-poly mechanical models rendered via orthographic camera + stepped toon shader + simultaneous **albedo, normal, and emissive** passes. Guarantees **zero temporal flicker** for 16-angle rotating tanks, banking aircraft, and articulated bosses while enabling dynamic 2D lighting.
  - **Pixel-Native AI Generators:** **Retro Diffusion** (Astropulse — API/MCP + Aseprite extension, `RD Pro` / `RD Tile`, [github.com/Retro-Diffusion/api-examples](https://github.com/Retro-Diffusion/api-examples)) for grid-accurate, palette-locked terrain/props; **PixelLab** (API + MCP, [pixellab.ai](https://pixellab.ai)) for Wang/blob tilesets and VFX sheets.
  - **AI Failure Modes & Mitigations:** Raw diffusion yields **mixels** (mixed pixel sizes), **off-grid drift**, **palette bloat**, and **animation flicker**. Mitigations: (1) use **Blender 3D-to-pixel** (never pure AI) for rotating vehicles/bosses; (2) generate tiles/VFX at exact 1× target px; (3) enforce deterministic **PixelOE** grid-snap, **OKLab/CIELAB palette quantization** to locked 16–32 color biome ramps, 1 px selective outline pass, and **Aseprite CLI** (`aseprite -b --sheet`) + **LDtk/Tiled** Wang/47-tile blob export.

### Root Cause 4 (High): Underused PixiJS v8 Features & Outdated VRAM Caps
- **2026 WebGL2 / Tauri VRAM Reality:** Desktop WebGL2 (`MAX_TEXTURE_SIZE >= 8192`, safe atlas cap `2048×2048` = 16 MB RGBA8) on integrated GPUs comfortably sustains **128–256 MB** total texture VRAM (512 MB ceiling). Our **10 MB atlas / 22 MB total** cap is **5×–12× tighter than sane 2026 limits**.
- **PixiJS v8 Features to Adopt:** **`@pixi/tilemap` v5** (`CompositeTilemap`, [npmjs.com/package/@pixi/tilemap](https://www.npmjs.com/package/@pixi/tilemap)) batches scrolling `16×16` multi-layer terrain + craters into single draw calls; custom **Palette-Swap `Filter` (`GlProgram` GLSL ES 3.00)** samples a `Nx1` nearest LUT for 2P liveries/tiers/flashes at ~0 B VRAM; single low-res **`RenderTexture` (`scaleMode: 'nearest'`)** + integer upscale + optional **`pixi-filters` v6 `CRTFilter`** with explicit `filterArea` avoids 4K FBO bloat in Tauri.

### Root Cause 5 (Legal Guardrail): "Inspired By" Boundaries
Under U.S. copyright law (Idea–Expression dichotomy, *scènes à faire*) and *Tetris Holding v. XIO Interactive* (2012), vertical military shmup mechanics, biplane heroes, spread/flame weapons, and tank/ship waves are **unprotectable**, while **expressive art and trade dress ARE protected**: zero ROM/screenshot ripping, tracing, or Fire Shark img2img seeding; original silhouettes, boss designs, stage maps, HUD, and audio; and **trademark review of "Fire Sharker"** given Tatsujin Co., Ltd.'s active *Fire Shark* commercial releases.

---

## 2. Target — Measurable "Fire Shark Level or Better" Criteria

1. **Unified Pixel Grid:** All world art on a **1× arcade pixel grid** (`270×360` or integer-clean `240×320`–`288×384`, `scaleMode: 'nearest'`), **`16×16` tile pitch**, zero mixels.
2. **Heroic Sprite Scale:** Player aircraft **30–36 art px wide** (~12–13% playfield width, matching Fire Shark's 32/240 px); tanks **28–36 px** with ≥8–16 rotation frames; bosses **96–180 px** multi-part with cast shadows; bold, unmistakable weapons.
3. **Toaplan Color & Readability:** Curated **16-color hue-shifted ramps** per material; vibrant terrain (ocean `S 0.65–0.90`, foliage `S 0.65–0.95`, sunlit ground `V 0.55–0.85`) paired with **flashing white-core bullets (`V >= 0.95`) + 1 px dark rims** for high luminance contrast (`ΔL*`) without grey mud.
4. **Multi-Layer Tilemaps:** ≥2–3 composed layers via `@pixi/tilemap` v5 (ground/water + Wang/blob transitions + permanent crater decals + canopy/cloud parallax), zero rectangular tile borders.
5. **Explosions & Lighting:** 8–10 frame explosions (2 white-yellow flash frames → orange-red fireball → dark crimson/charcoal smoke) + runtime **normal-mapped 2D lighting** on craft/bosses.
6. **2026 VRAM & Display:** **64 MB** active atlas ceiling, **128 MB** total VRAM ceiling (`2048×2048` max RGBA8 pages, lossless PNG—no KTX2 pixel-art compression blur); playfield fills ≥85% viewport height at 1080p/720p + optional CRT toggle.
7. **Clean-Room Provenance:** Original 3D meshes, clean-room AI prompts, deterministic quantization, distinct title/trade dress.

---

## 3. Recommendations — Art Pipeline, Stack & Budget Relaxations

### Recommended Hybrid Pipeline (Agent-Automatable)
- **Track A — Aircraft, Rotating Tanks, Bosses (Blender 3D-to-Pixel):** Low-poly meshes rendered headlessly via Blender Python orthographic script → **albedo + normal + emissive + shadow** passes at exact 1× px → deterministic **OKLab quantization** + 1 px outline → **Aseprite CLI** atlas pack (`PNG + JSON`). *Zero flicker, instant 16-angle rotations, dynamic lighting.*
- **Track B — Terrain Tiles, Landmarks, Explosions, VFX (Retro Diffusion / PixelLab + Post-Process):** Generate `16×16` Wang/blob tilesets and VFX via API/MCP locked to biome ramps → **PixelOE** grid-snap audit → OKLab lock → **LDtk/Tiled** stage maps → `@pixi/tilemap` v5.

### Prioritized Plan

| Pri | Effort | Action | Affected Files & Constraints to Relax / Rewrite |
|---|---|---|---|
| **P0** | **S** | **Relax VRAM & Atlas Caps for 2026 WebGL2:** Raise Atlas cap `10 MB → 64 MB`, Total VRAM `22 MB → 128 MB`, remove exact `3,407,872 B` per-sector assertion, allow `2048×2048` pages, re-enable runtime normal maps (`includeNormals: true`). | [atlas.ts:4-35](/home/ahirice/Documents/git/fire-sharker/src/render/sprites/atlas.ts:4-35); [rendererFoundations.test.ts:42-43,825](/home/ahirice/Documents/git/fire-sharker/tests/render/rendererFoundations.test.ts:42-43); [bakeryUnits.test.ts:899,1079,1107](/home/ahirice/Documents/git/fire-sharker/tests/render/bakeryUnits.test.ts:899); [classicBossVisuals.test.ts:103,212,436](/home/ahirice/Documents/git/fire-sharker/tests/render/classicBossVisuals.test.ts:103); [v06.spec.ts:16-17,311-312](/home/ahirice/Documents/git/fire-sharker/tests/e2e/v06.spec.ts:16-17) |
| **P0** | **M** | **Replace Code-Painting with Authored Asset Pipeline:** Add `assets/` + `Assets.load` PNG/JSON atlases via Track A (Blender) and Track B (Retro Diffusion/PixelLab + OKLab + Aseprite CLI). Scale visuals to **~12–13% playfield width** (decoupled from `PLAYER_HITBOX_R_FX = 2 px`, [constants.ts:41](/home/ahirice/Documents/git/fire-sharker/src/sim/constants.ts:41)). | `src/render/sprites/atlas.ts`, `src/render/sprites/proceduralBakery.ts`, `src/render/sprites/bakery/*.ts`; replace procedural bake tests in `tests/render/bakeryUnits.test.ts` with asset-integrity & grid-purity CI checks |
| **P0** | **S** | **Reform Palette Law & Terrain Saturation:** Remove `S <= 0.45, V <= 0.48` mud clamp; allow saturated Toaplan biome ramps and fiery red-orange-yellow flames while enforcing bullet readability via flashing white cores + dark outlines. | [palette.ts:7-12](/home/ahirice/Documents/git/fire-sharker/src/render/palette.ts:7-12); update `tests/render/paletteBakery.test.ts`, `tests/render/readability.test.ts`, `tests/render/classicBossVisuals.test.ts:19,351` |
| **P1** | **M** | **Adopt `@pixi/tilemap` v5 & `16×16` Autotiled Maps:** Replace `30×30` procedural terrain with `@pixi/tilemap` v5 (`CompositeTilemap`) using `16×16` Wang/blob transitions, permanent craters, and parallax layers. | [package.json](/home/ahirice/Documents/git/fire-sharker/package.json), [palette.ts:26-28](/home/ahirice/Documents/git/fire-sharker/src/render/palette.ts:26-28), [constants.ts:22](/home/ahirice/Documents/git/fire-sharker/src/sim/constants.ts:22), `src/render/terrain/*` |
| **P1** | **S** | **Palette-Swap Shader & Optional CRT Pass:** Add PixiJS v8 `GlProgram` 1D LUT palette-swap filter (liveries/tiers/flashes) and optional `pixi-filters` v6 `CRTFilter` (or lightweight scanline shader) on playfield `RenderTexture` with explicit `filterArea`. | Present pass in `src/render/`, [display.ts:18-22](/home/ahirice/Documents/git/fire-sharker/src/content/display.ts:18-22), [package.json](/home/ahirice/Documents/git/fire-sharker/package.json) |
| **P2** | **S** | **Viewport Fill & TATE Mode:** Fix 1280×720 letterboxing via tighter M2-style side HUD + integer/sharp-fit zoom and TATE orientation. | `src/ui/*`, [display.ts](/home/ahirice/Documents/git/fire-sharker/src/content/display.ts) |

---

## 4. Risks & Open Questions for the Owner

1. **Trademark Risk ("Fire Sharker"):** Tatsujin Co., Ltd. actively markets *Fire Shark* via M2 and Bitwave. Evaluate renaming / further differentiating title trade dress before any public release.
2. **1× Arcade Grid vs. 2× Hi-Bit (`RENDER_SCALE`):** [display.ts:7](/home/ahirice/Documents/git/fire-sharker/src/content/display.ts:7) renders at `540×720` (`2×`). Authoring true `1×` chunky pixels at **`270×360`** costs **4× fewer art pixels** and hits Fire Shark/Earthion/ZeroRanger authenticity directly. Confirm `1×` (`270×360`) vs `2×` (`540×720`).
3. **Tooling Budget (Offline Blender vs. Paid AI APIs):** Track A (Blender + Python + OKLab quantizer + Aseprite CLI) is free, local, and copyright-clean. Track B (Retro Diffusion / PixelLab APIs) speeds up terrain/VFX but adds API cost and mixel QA overhead. Confirm whether paid API keys are approved.
4. **Readability Gate Rewrite:** Fire Shark-scale flames and vibrant biomes require relaxing `tests/render/readability.test.ts` (L4 ≤35% coverage cap) and [palette.ts:9](/home/ahirice/Documents/git/fire-sharker/src/render/palette.ts:9) in favor of bullet luminance/outline contrast (`ΔL*`) assertions.
