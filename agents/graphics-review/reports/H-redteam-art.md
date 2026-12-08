# Red-Team Art Direction & Production Review (Seat H)

**Target:** `IMPLEMENTATION_PLAN_V0.8.md` | **Evidence:** `ref-original/fireshark_md_*.png` vs `ref-current/{classic-s*,core-s1,v02,v10}*.png`, Reports A–F, and code audit.

## P0 — Plan Would Fail or Mislead the Owner

### P0-1: 3D-to-pixel small sprites + coded tile motifs will miss Toaplan craft; excluding AI image-gen by default hurts static art
- **Problem:** §2 (D3–D4) and §5.2–5.3 bet on low-poly Blender renders downsampled to 1× and coded "motif generators" for 256–512 tiles/stage. Comparing `fireshark_md_demo_1..8.png` with `classic-s3-mid-canvas.png` shows three failures:
  1. **Small sprites (22–36 px):** At 32 px wide, struts are 1 px and canopies 3×4 px. 4×→1× downsampling destroys ribbed wing rhythm (`demo_1,3`), geometric bunker faces (`demo_5`), and boss personality; `Px2x` decals (§5.2 step 5) revert to blind coordinate painting.
  2. **Organic terrain:** Coded motifs struggle with scalloped canopies (`demo_3,5,6`), wave rhythm, wet-sand cliffs, and craters—risking a crisper version of `authoredTileField.ts`'s repetition.
  3. **D4 over-excludes AI image-gen:** Frame flicker disqualifies diffusion for *animated units*, not *committed static PNGs* (approved under D2).
- **Change:**
  - **Split §5.2 by scale:** Use Blender 3D-to-pixel for hard-surface mechanicals ≥ 40 px (medium/heavy air, heavy tanks, ships, 16-dir turrets, bosses, landmarks). Author ≤ 36 px units via **silhouette-first, palette-indexed pixel-mask grids** edited cluster-by-cluster in a **VLM critique loop** (1× & 4× on biome terrain vs `ref-original`, ≤ 5 passes before owner sign-off).
  - **Revise D4 / §5.3:** Make a **generate-then-quantise-and-clean track** (Retro Diffusion / PixelLab → PixelOE grid-snap → OKLab lock to 15-colour ramps → seamless/blob QA) **co-primary** for organic tiles, static props, and title hero art, keeping `tools/tilegen` as fallback. Cut per-stage scope from 256–512 tiles to a curated **40–80 tile vocabulary** (8–12 motifs), matching *Fire Shark*'s tile economy.

### P0-2: Acceptance tests (§3.3) are gameable, fail *Fire Shark*'s sea frames, and rely on a vacuous bullet gate
- **Problem:**
  1. **Vacuous bullet gate (§3.3 #7, Phase 0.2):** "Outline-or-core luminance contrast ≥ 4.5:1" is automatically passed by *any* sprite with `#FFFFFF` (`L=1.0`) and `#160520` (`L≈0.005`, already in `terrainAndFx.ts:1634-1654`), because worst-case background `L≈0.18` still yields `4.58:1` against both. Real bullet loss over opaque white-cored flames and 72 px blasts comes from **clutter and white-core crowding**. A soft `0.65α` 2–3 px halo (§3.1, Report E §2.1) blurs dense curtains and breaks the 1× grid, while **4-frame bullet animation** waits until Phase 4 (§6 line 229).
  2. **Broken terrain metrics:** Report C §0 shows *Fire Shark*'s sea frames (`demo_1,2,7,8`) hit V p95 `0.50`, `% V>0.6 = 2%`, macro σV `0.045`, and macro/micro `0.44`—failing §3.3 #1 and #3.
  3. **Gameable & static-only:** Flat primary blocks + 34 px triangles pass #1–9; #8 (≥ 25% squint delta) penalises readable olive tanks on grass (`demo_2`); static screenshots hide animation stutter and scroll shimmer.
- **Change:**
  - Replace §3.3 #7 with: (a) **chromatic-ring ΔE separation** (magenta body excluding white/black vs terrain & player fire across CVD modes); (b) a **clutter-signature ban** stopping hit-sparks/reticles from mimicking bullets (fix the giant cyan asterisks and magenta lock circles in `classic-s3-mid-canvas.png`); (c) **timed 2P Lv6 Flamer + desert/snow detection check**. Move **4-frame bullet strobe** (crisp `reducedFlash` fallback) to **Phase 0.5**, using a **crisp 1-logical-px dark rim** instead of a soft halo.
  - Scope §3.3 #1/#3 to **mixed-land frames** (open-sea rule: water S ≥ 0.65).
  - Add §3.3 gates: **4-tier focal hierarchy**, **colour-temperature harmony**, **3D-vs-2D style unity** (shared shadow hue/outline/ramp ΔV), and **motion filmstrips** (bank, turret sweep, blast, surf loop, 3 s scroll).

### P0-3: Classic Stage 3 is the wrong Phase 1 vertical slice and the gate board hides key risks
- **Problem:** Phase 1.2 (§6 line 202) pilots terrain on Classic Stage 3. `src/content/classic/classicTilemaps.ts:478-543` reveals **203/272 rows (`114*` + `89*`) are empty `WATER_DEEP` (~80% ocean)** with only **4 tile kinds** (`classic-s3-start/late-canvas.png`). It skips land↔land transitions, architecture, and tanks; fails §3.3 #1/#3 on start/late frames; and leaves default campaign **Core S1** (`v02-title-1920x1080.png`) untouched until late Phase 3.
- **Change:** Pilot Phase 1 on **Classic Stage 2** (grass, forest, surf, ocean, harbor; 118 distinct rows, 5 kinds) or **Core S1**, plus a **1-screen Classic S3 island strip** for `demo_3,5` parity. Move **Core S1** to the start of Phase 3. Require a **6-panel Gate Board**: (1) S3 island vs `demo_3,5` at 1080p 3×; (2) mixed land↔land + landmarks + cast shadows; (3) blind shootout of 3D vs hand-grid 1× vs current player/tank sprites on terrain; (4) 2P Lv6 Flamer + 72 px blast + bullets on bright sand (+ deuteranopia); (5) animated filmstrips + 3 s scroll clip; (6) full 1920×1080 page frame with HUD/wings.

## P1 — Significant Gap or Wrong Claim

### P1-1: D1 (1× grid) is right, but the plan permits mixels and scroll jitter
- **Verdict on D1:** **Commit firmly to 1× (`270×360`).** Seat D's 2× hi-bit (`540×720`) scales by fractional **1.5×** at 1080p (shimmer/blur) vs clean **3× integer** (`810×1080`) for 1×; at 1440p, 1× hits **4×** (`1080×1440`) at ¼ the art-pixel cost.
- **Problem:** Phase 5 (§6 line 234) calls Classic bosses "close to the bar" and only re-lights them, yet `classic-s3-boss-canvas.png` and `src/render/sprites/bakery/classic/` show **2×-density (`pixelScale: 2`)** CAD-box hulls. Mixing 2× bosses or 2× solid FX/text (§3.1) over 1× terrain causes **mixels**, and ½-px ground motion on 540×720 causes scroll shimmer.
- **Change:** Enforce 1× density on *all* world sprites (including Classic bosses and solid FX); restrict 540×720 to smooth airborne motion, additive glow, and CRT; snap ground units, landmarks, and craters to the 1× scroll grid.

### P1-2: Chrome clash, 1080p dead gutters, broken player rings, and weak typography
- **Problem:** Framing gets one Phase 5 bullet, missing four defects: (1) `renderer.ts:5492-5515` hardcodes an `r=13` shield circle and `r=15` focus brackets (`classic-s3-mid-canvas.png`), slicing through 32–36 px wings; (2) `tokens.css:22-57` and `arcade.css:421` wrap the playfield in navy CAD grids, `JetBrains Mono`, and `176–236 px` wings—leaving **~638 px of dead void** at 1080p (`classic-s3-mid-page.png`), while Phase 0.4 relocates the dense 52 px boss strip (`v02-combat-flame-lv6.png`) without a layout spec; (3) `pixelFont.ts:7-63` is a flat 5×7 font vs *Fire Shark*'s shaded metallic glyphs; (4) **Refit/Pause/Debrief modals** (`src/ui/overlays/`), **stage transitions**, and **Stage 1's takeoff overpass** (`classicTilemaps.ts:67-78`, `renderer.ts:617`) are omitted.
- **Change:** Add a **Frame & In-World UI track** in Phase 0.4/1: replace the shield ring with subtle wingtip arcs/HUD pips and scale focus brackets; spec the relocated boss bar; reskin wings, 1080p/1440p bezels, and modals to match the arcade palette; upgrade `pixelFont.ts` to shaded glyphs; cover Stage 1 overpass and transitions in Phase 3/5.

## P2 — Improvements

- **P2-1 (Phase 0.3, §6 line 189):** Don't re-tune all 16 legacy noise palettes; brightening sine/Bayer noise makes mud louder. Tune only 3 probe biomes (sea, desert S6, snow S5) for Phase 0.2/0.5 validation.
- **P2-2 (Phase 5, §6 line 236):** `v02-title-1920x1080.png` reads like a SaaS matrix vs `fireshark_md_title.png`; replace the late logo tweak with an arcade attract splash or hero aircraft art in the launch deck.

## Verification Ledger

- **Confirmed in code:** `TERRAIN_LIMITS` (`palette.ts:63`), `PLAYER_FIRE_GROUP_ALPHA`/35% cap (`palette.ts:45-48`, `readability.test.ts:198-219`), `FORBIDDEN_BULLET_BAND` (`palette.ts:59`), `NAPALM_MAX_ALPHA` (`palette.ts:50`), `chromaGate` (`chromaGate.ts:17-20`), shader caps (`atmosphereLightFilter.ts:450-486`, `waterFilter.ts:9-10,54-61`), `AIR_SHADOW_ALPHA`/turrets (`renderer.ts:622,664`), `wpn_flame` cutouts (`weapons.ts:264-268`), unused `fx_bomb_ring`/explosions (`terrainAndFx.ts:1799-1805`), `RENDER_SCALE=2` (`display.ts:7-13`), `sharp_fit` (`filters.ts:33`), 52 px strip/wings (`arcade.css:419-421,480`), atlas caps/emissives (`atlas.ts:16,28-35`), `/usr/bin/blender` 5.3.0, `classicTilemaps.ts:3-17`, v0.7 5 planes (`IMPLEMENTATION_PLAN_V0.7.md:22,44-50`).
- **Wrong/incomplete:** Classic S3 composition (`classicTilemaps.ts:478-543`), Classic bosses' 2× density (`classic-s3-boss-canvas.png`), tautological 4.5:1 contrast math, unscaled shield/focus rings (`renderer.ts:5492-5515`).
- **Not verified:** Aggregate bakery counts (636 sprites, 455 bevels, 576/1024 rows, 274 literals), WebKitGTK perf, trademark status.

## Verdict

**No as drafted — Yes with P0 fixes.** V0.8 delivers a brighter, sharper, larger-scaled game, but risks stalling at **"clean programmer art / plastic pre-render"** short of *Fire Shark*. **Single biggest threat:** over-trusting code-only production (3D downsampling on tiny sprites + procedural tile motifs) behind numeric gates that cannot detect bad art—scaling mediocrity across 16 stages unless Phase 1 gates on a mixed-land slice with a pixel-mask + generate-then-quantise hybrid and motion review.
