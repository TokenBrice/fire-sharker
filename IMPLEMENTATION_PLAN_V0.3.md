# Fire Sharker v0.3 — "Living Hi-Bit Diorama" Implementation Plan (Approach E, Council-Finalized)

**Baseline:** `main` at `3cf9f06` (v0.2 complete: 574/574 Vitest passing, 9/9 Playwright E2E passing, 0 boundary/typecheck errors).  
**Selected Visual Direction:** **Approach E — Tactile 2× Hi-Bit Living Diorama** (top score `95.5/100` from the 6-agent `neon.xhigh` graphics committee), refined with 3 `neon.high` codebase audits and **100% of P0 + P1 findings from the 3-Model Plan Review Council** (`neon.xhigh` + `astra.6.2.high` + `opus.5.5xhigh`).  
**Core Mandate:** Modernize *Fire Sharker* from flat `270×360` square-tile combat into a living, depth-layered **32-bit `540×720` Hi-Bit arcade diorama** with true altitude separation, reactive destruction, all 4 distinct Hangar warbirds, articulated enemies & Boss Colossus, bake-time normal-lit pixel craft, lightweight WebGL2 water & dynamic weapon/reactor lighting, and a 6-sector `BiomeThemeDef` foundation—while keeping `src/sim/**` **100% untouched and bit-deterministic**.

---

## 1. Non-Negotiable Invariants & Architectural Guardrails

Every wave and 3-model review checkpoint MUST prove all 7 invariants:

1. **Zero `src/sim/**` Edits (100% Simulation & Replay Determinism):**
   - `src/sim/**` is strictly read-only (`git diff 3cf9f06 -- src/sim` = 0 lines). Every visual, terrain, animation, lighting, and aftermath system reads `WorldState` and `SimEventRing` strictly without mutation (`v01a-G1` bit-identical replay hash across Chromium & Firefox remains unchanged).
   - All cosmetic randomness uses `VfxSystem.rng` (`vfxRng`), never `Math.random()` or `world.rng`.
   - All shader time inputs use deterministic interpolated sim time `(world.tick + alpha) / 60` wrapped modulo wave period in JS Float64, never `performance.now()`.
2. **Strict Module Boundaries (`scripts/check-boundaries.mjs`):**
   - `src/ui/**` MUST NEVER import `@render/*`, `@audio/*`, or `@platform/*`.
   - Shared pure display constants (`RENDER_SCALE`, `RENDER_W`, `RENDER_H`, `RENDER_TILE_SIZE`, `DisplayScaleMode`) live in `src/content/display.ts`; shared pure airframe hull polygon geometry (`AIRFRAME_HULLS`) lives in `src/content/airframeHulls.ts` (consumed by both `ShipSchematic.tsx` and `bakery/airframes.ts`).
3. **Sacred 9-Layer Contract & Altitude Z-Order:**
   - `this.root.children` keeps the **exact 9 canonical `RENDER_LAYERS` labels** (`L0_Terrain` through `L8_InWorldHUD`), preserving `getLayerNames()`, `FILTERED_LAYERS` (`L0..L5`), and `UNFILTERED_LAYERS` (`L6..L8`).
   - `L4_PlayerFire` keeps **exactly 1 child** (`playerFireComposite`, `blendMode: 'normal'`, `0.70` solo / `0.40` 2P group alpha) backed by a single `540×720` `playerFireRT`.
   - `L5_ExplosionsPickups.children[0]` remains `L5_flak`.
   - **Boss Relocation & Air Shadow Z-Order:** Move `bossPool` out of `L3_AirUnits` into `L2_GroundUnits/L2a_GroundAndBoss`, followed by `L2a_GroundFlash`, followed by `L2b_AirShadows` (so air shadows visibly glide **over** terrain, water, trees, tanks, AND the Boss Colossus deck & flashes), followed by `L2c_MidAirClouds`.
   - **Single Render Pixel Grid:** Round shaken world transforms and all entity/terrain placements to native `540×720` render pixels cleanly so terrain and ground units never swim by ±1 px relative to each other.
4. **Toaplan Palette Law, Unlit `L6` Bullets & Post-CVD `chromaGate`:**
   - `L6_EnemyBullets`, `L7_PlayerHitboxes`, and `L8_InWorldHUD` are **100% unlit and unfiltered** (never processed by lighting, haze, CVD `ColorMatrixFilter`, or `chromaGate`).
   - All 6 `BiomeThemeDef` palettes (`emerald_foothills`, `ocean_fleet`, `iron_rail`, `sun_canyon`, `arctic_citadel`, `sky_armada`) obey `S <= 0.45`, `V <= 0.48`, with **0 forbidden-band (`H 275°–345°, S > 0.25, V > 0.30`) hits** raw and across all 4 accessibility matrices (`deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`).
   - **`chromaGate(vec3)` Wide Pre-Image Guard:** Guard **`H ∈ [258°, 352°]`** whenever `V > 0.22` (clamping saturation to `S <= 0.14` or snapping hue outside `[258°, 352°]`). Exhaustively verified `0` leaks on the `32³` RGB cube AND boundary-adjacent byte values across **all 5 paths** (`raw`, `deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`).
   - Cap lit `L0_Terrain` peak brightness `<= 0.52` (`<= 0.44` under `high_contrast`). Keep water geyser foam muted cyan-grey (never pure white), brass casings dark brass (never medal-bright gold), ground smoke dark (`alpha <= 0.40`), and enemy muzzle flashes brief amber (`<= 4` ticks at barrel tip).
5. **`L4_PlayerFire <= 35%` Coverage & Exact Logical-to-Render Conversion:**
   - `PLAYER_FIRE_MAX_COVERAGE = 0.35`, `PLAYER_FIRE_MAX_COVERAGE_PX = 34_020` (logical playfield equivalent) remain sacred.
   - Normalize `logicalW = sp.width / sp.pixelScale` and `logicalH = sp.height / sp.pixelScale` in `isFlameTipFrame()`, `shotScreenRect()` (returning logical `270×360` rect), and `shotRenderRect()` (returning native `540×720` rect used identically by both GPU draw and `rasterizePlayerVfxMask`).
   - `measurePlayerVfxCoverage()` rasterizes onto a `540×720` (`388,800 px`) native union mask when `pixelScale === 2` sprites are present, returning:
     - `coveredRenderPx` (exact hi-bit pixel count, `<= 136_080`),
     - `coverageRatio = coveredRenderPx / (RENDER_W * RENDER_H)` (`<= 0.35`),
     - `coveredPx = Math.ceil(coveredRenderPx / (RENDER_SCALE * RENDER_SCALE))` (`<= 34_020`).
   - `rasterizePlayerVfxMask()` auto-detects `270×360` (`97,200`) vs `540×720` (`388,800`) masks so logical-stride beam continuity (`>= 90%`) and nose-anchor (`0 px` below nose) tests stay green alongside new native-2× tests (`5`, `136_080`, `136_081`, mixed `1×`/`2×`).
6. **Display Presentation, `1280×720` UI Fit & Modal Regression Gate:**
   - Fix the v0.2 dual-scaling conflict between `CombatFrame.tsx`, `renderer.ts:applyIntegerScale`, and `arcade.css` (remove hardcoded `image-rendering: pixelated` on `.fs-playfield` and stale `left`/`top` offsets in `sharp_fit`; preserve exact device-pixel origin snapping in `'integer'` mode).
   - Keep `data-scale` on `[data-testid="playfield-mount"]` in logical `270×360` units (`>= 2` at `1280×800`, passing `v01a.spec.ts:81`).
   - **True 2-Stage Sharp-Bilinear Present Pass (Wave 3):** When `displayScaleMode === 'sharp_fit'` is non-integer (`outDevW !== 540 || outDevH !== 720`) AND `effectiveGraphicsQuality !== 'retro'`: render `this.root` (all 9 layers, `L6..L8` unfiltered) into a `540×720` `sceneRT` (`scaleMode: 'linear'`), resize `app.renderer` to physical `(outDevW, outDevH)` (`autoDensity: false`), and blit `presentSprite(sceneRT)` via `SharpBilinearFilter` (straight linear downscale when `scale < 1.0`, e.g., `486×648` at `1280×720`; **NO `chromaGate` on present pass**!). Bypass `sceneRT` completely on exact integer multiples (`540×720`, `1080×1440`) and `'retro'`.
   - **10-Row `SettingsPanel` (`AUDIO` + `DISPLAY & ACCESSIBILITY`) Verified in Wave 1:** Compact `@media (max-height: 800px)` row padding/steppers (`min-height: 25px`, `.fs-step: 20px`, `>= 11px` font preserved) and assert all 10 row bounds, close/action buttons, and **zero modal-local scrolling/clipping** in Solo, Co-op, and Co-op-Input-Blocked states at `1280×720` before Wave 1 merges!
7. **60 FPS Performance, `'auto'` Quality Provenance & Silent WebGL2 Validation:**
   - `GraphicsQuality = 'auto' | 'high' | 'balanced' | 'retro'` (default `'auto'`, persisted cleanly without mutating user choice).
   - Detect WebGL2 capability (`gl instanceof WebGL2RenderingContext`) + software WebGL (`gl.RENDERER` + optional `WEBGL_debug_renderer_info` matching `/SwiftShader|llvmpipe|Software|Basic Render Driver/i`). Under `'auto'`, hardware GPU resolves to `'high'` and software WebGL resolves to `'balanced'` (overridable via `?graphics=high|balanced|retro` or explicit user setting).
   - **Silent Pre-Attach Shader Probe (`probeGlProgram`):** Compile and link preprocessed GLSL source directly against `gl` right after `app.init()`, checking `COMPILE_STATUS`/`LINK_STATUS` silently without logging and deleting probe objects; downgrade to `'retro'` (`shaderFallback = true`) before attaching Pixi filters on any error → guaranteed **zero `console.error`**. Set `preferredFragmentPrecision: 'highp'` on all custom GLSL filters.
   - Preserve `v01a.spec.ts:76` `latency.p95Frames <= 2.0` on Chromium SwiftShader (under `'balanced'`, hardware WebGL runs `WaterFilter` + `AtmosphereLightFilter` on `L0_Terrain` with shader clouds & `<= 8` lights plus the `sceneRT` sharp-bilinear present pass while skipping `L2a`/`L3` lighting & rim passes; software WebGL `'balanced'` keeps `L0` dynamic lighting while bypassing the nested `WaterFilter` FBO, shader clouds, and `sceneRT` present pass only on software WebGL so SwiftShader passes `p95Frames <= 2.0`; full 3-layer lighting + rim light runs on `'high'`).

---

## 2. Target Visual & Technical Architecture

### 2.1 Altitude-Separated Container Tree (Exact 9 `RENDER_LAYERS`)
```text
playfield (this.root) — 9 canonical direct children (UNCHANGED)
├── [0] L0_Terrain               (a11y filtered, AtmosphereLightFilter on L0, terrainDimTint once, shaken)
│   ├── L0a_DeepGorge            (0.78× full-envelope deep riverbed — masked by opaque 1.00× L0c terrace banks)
│   ├── L0b_Water                (0.78× full-envelope river water surface; WaterFilter attached here)
│   ├── L0c_Terrace              (1.00× sim-locked terraced cliffs, inner walls, pier bases, turf, road, rail, concrete apron)
│   └── L0d_CanopyAndBridges     (1.00× organic destructible pine canopies, intact steel bridges, radar props)
├── [1] L1_GroundFX              (a11y filtered, shaken)
│   ├── L1a_ContactShadows       (1.00× tight +3,+4px ground-unit contact AO + 2 scrolling tiled Colossus tread-rut strips)
│   ├── L1b_GroundDecals         (1.00× craters, napalm scorch <= 0.40α, collapsed bridge spans, dedicated 48-slot charred husk pool)
│   └── L1c_GroundSmoke          (1.00× rising dark smoke plumes from husks/depots, alpha <= 0.40)
├── [2] L2_GroundUnits           (UNFILTERED parent container so L2b_AirShadows stays 100% isolated, shaken)
│   ├── L2a_GroundAndBoss        (strict [AtmosphereLightFilter (high), a11y ColorMatrixFilter]; ground enemies w/ split turrets, armored freight train, Boss Colossus)
│   ├── L2a_GroundFlash          (a11y filtered; pre-baked hit-flash silhouettes for ground units & boss parts)
│   ├── L2b_AirShadows           (+22,+26 logical px offset pre-baked dark silhouettes of ALL L3 air units & players — glides OVER Boss, 100% UNLIT & UNFILTERED!)
│   └── L2c_MidAirClouds         (a11y filtered; retro-mode cloud shadows <= 0.18α + wispy haze; shader cloud shadows disable L2c shadow sprites so no double-up)
├── [3] L3_AirUnits              (a11y filtered, AtmosphereLightFilter on high w/ smoothstep(0.6,0.9,a) rim gate, shaken)
│   ├── L3a_Contrails            (wingtip contrail ribbons & engine exhausts)
│   ├── L3b_AirUnits             (airborne enemies, blimps, zeppelins)
│   ├── L3c_AirFlash             (pre-baked airborne enemy hit-flash silhouettes)
│   └── L3d_Players              (4 distinct 5-bank Hangar airframes, drones, Lv 2–4 wing pods, wingtip pips)
├── [4] L4_PlayerFire            (a11y filtered, shaken once on composite)
│   └── playerFireComposite      (ONLY child, blendMode: 'normal', 540×720 single shared RT)
├── [5] L5_ExplosionsPickups     (a11y filtered, shaken)
│   ├── L5_flak                  (MUST stay child [0])
│   ├── L5a_WaterAndDebris       (muted cyan-grey water geysers, concentric ripples, spinning hull shards, dark-brass casings)
│   ├── fx                       (4-stage pyro fireballs, sparks, pickups, beacons, Destructible Ordnance, L5 callouts)
│   ├── L5_rings                 (bomb rings, power/level/aura shockwaves, beacon arcs)
│   └── bombFlash                (540×720 white flash overlay, reducedFlash-capped)
├── [6] L6_EnemyBullets          (UNFILTERED, UNLIT, shaken)
│   ├── L6a_Telegraphs           (Graphics using ENEMY_BULLET.telegraph driven from EnemySlot/Boss attackTimers; NO L6 entry in RUNTIME_COLORS!)
│   └── bullets                  (2× razor-sharp magenta/white-core bullets + _hc variants — exact 6 L6 sprite IDs preserved!)
├── [7] L7_PlayerHitboxes        (UNFILTERED, UNLIT, shaken)
│   ├── L7_halo                  (shield charge rings)
│   └── hitboxes                 (graze ring + 2× crisp pure-white core hitbox)
└── [8] L8_InWorldHUD            (UNFILTERED, UNSHAKEN (0,0))
    ├── L8_rings                 (shield shatter ring)
    ├── callouts                 (score / EXTEND! / FULL DISMANTLE! / BOSS WARNING / F3 readout)
    └── latencyMarker            (top-left white square for ?latencyMarker=1)
```

### 2.2 Continuous Organic Terrain, Parallax Continuity & Spawn-Safe River (`Sector1TerrainField`)
- **Zero-Drift Parallax Architecture:** Only `L0a_DeepGorge` and `L0b_Water` (painted across the full river envelope `[0..96]` logical px) scroll at `0.78×`. **All cliff faces, riverbanks, bridge abutments, pier bases, and spans live on `1.00×` (`L0c_Terrace` / `L0d_CanopyAndBridges`)**, with opaque `1.00×` terrace banks cleanly framing the meandering gorge cutout — zero seam drift or black voids!
- **Spawn-Safe Sector 1 Geometry (Verified by Automated Test):**
  - River centerline stays strictly in the west corridor (`riverX(worldY) = 32 + 8*sin(worldY*0.0045) + 4*sin(worldY*0.011)`, half-width `13 px` → water stays inside `x ∈ [7..51]`, keeping `x >= 54` ground spawns in `sector1.ts` 100% on dry land!).
  - Supply road sweeps gently through `x ∈ [135..178]` (aligning with convoy spawns at `x = 135`); dual-track rail corridor runs along `x ≈ 212–232` in Seg 5–6 with a **decorative Armored Freight Train** (`train_loco` + 3 `train_flatcar`s).
  - **Mandatory WT1B Invariant Test:** Simulate seeded Sector 1 runs and assert ZERO `scroll_ground` enemies ever occupy `'water'`!
- **Elastic-Transit Boundary Ledger:** Record `(segIdx, transitionWorldY = scrollAtEnter + PLAYFIELD_H)` whenever `world.timeline.segmentIndex` advances (and pre-seed `scrollPx - PLAYFIELD_H` on direct debug jumps like `segmentIndex = 7`). All terrain drawing and surface queries read from this ledger so visible rows NEVER teleport across elastic seams. Retain `prevActualScrollPx` in `renderer.ts` so scroll speed changes never jerk interpolation.
- **Keep `terrainTileAt` exported** for backward compatibility alongside `sampleSurface(x, y, scrollPx)`.

### 2.3 Exact Read-Only Sim Hooks (`LivingWorldSystem`, Zero `src/sim/**` Edits)
- **Reset & Jump Hygiene:** `renderer.resetVfx()` resets `LivingWorldSystem` completely (slot UID arrays, ground cache, bridge/pine/husk/wreck state, boundary ledger), plus auto-resets if `world.tick < lastTick`.
- **Exact Settled-Slot Ground Husks:** Preallocated slot-indexed ground enemy cache (`MAX_ENEMIES`). On `enemy_destroyed`, ignore ordnance intercepts (`e.kind === ''`); for `e.kind === 'ground'`, inspect newly inactive ground slots matching final fixed-point coordinates (`cached.x + vx`, `cached.y + vy + scrollSpeedFx`), consume each match once, and fall back by `e.size` for spawn-tick kills (`enemy_infantry_squad` → `crater_sm`, `enemy_aa_turret` → `husk_bunker`, depots → `husk_depot`). Route craters and husks through `sampleSurface()`: water kills spawn cyan-grey `fx_water_geyser` + `fx_water_ripple` instead of craters/husks!
- **Slot-Indexed Bullet Recoil & Dark-Brass Casings:** Track `lastSeenBulletUid[slot]` per `EnemyBulletSlot` (immune to `nextUid` restart at `1` and pool reuse!). Group newly fired bullets per `sourceEnemyUid` per tick (skipping `sourceEnemyUid <= 0`, boss core fire, and ordnance) → trigger `4 px` hydraulic recoil along normalized `(-vx, -vy)`, `<= 4`-tick amber barrel muzzle flash, and 1–2 dark-brass casings.
- **Shutter Bunker:** Guard `attackTimers[0] === undefined`; symmetric pose around `0 / 180` (`open: t <= 24 || t >= 164`; `half: t <= 38 || t >= 150`; else `closed`).
- **Boss Colossus Living Progression & 0–70 Tick Chain-Detonation:**
  - Always derive steady wrecked sockets & open/closed shutters from live `world.boss` (`destroyedHardpoints >= totalHardpoints`), using `boss_armor_broken` only to trigger the 24-tick sliding shutter animation + twin steam jets!
  - Render Colossus mud tread ruts as **2 dedicated scrolling tiled strips** on `L1a_ContactShadows` (never evicting craters or husks from `MAX_DECALS = 48`).
  - Clock the Boss Wreck Actor from **`age = 120 - world.timeline.sectorClearGraceTicks`** (pause/hit-stop safe, replaces legacy 4-burst handler to avoid double blasts, conditional `FULL DISMANTLE!` banner): **Ticks 0–12** seizure + socket arcs → **Ticks 12–68** 14-point port→starboard sweeping detonations + spinning steel shards → **Ticks 68–82** white-gold reactor implosion + dual shockwaves + `reducedFlash`-capped flash → **Ticks 82–119** split smoldering `boss_s1_hulk_split` drifting downward via sequencer ticks (`38` full visible aftermath ticks!).

### 2.4 Native 2× Hi-Bit Modular Sprite Bakery & Measurable Craft Gates
- **`Px2x` Triple-Buffer + Bake-Time Normal Shading (`src/render/sprites/bakery/px2x.ts`):**
  - Author geometry into `height` + material IDs + analytical `normal` (dome/cylinder/bevel/airfoil), then **shade albedo at bake time using fixed directional key + cool fill + specular rim light mapped onto hue-shifted per-material ramps** + selective crisp 1–2 px dark outlines! This directly eliminates flat programmer-art fills and ensures every 2× sprite reads with tactile 32-bit arcade volume even in `'retro'` mode!
  - Store paired `normalRgba` & `emissiveRgba` on `RawBakedSprite` for future normal-lit extensions and PNG/Aseprite sidecar overrides (`SpriteAtlas.override` / `loadAsepriteSheet` with safe `pageSources` `destroy(false)` lifecycle + `>= 1 px` frame extrusion gutter!).
- **4 Distinct Hangar Airframes (`40×44` × P1/P2 × 5 bank angles):** Driven from shared `src/content/airframeHulls.ts` (`chassis_balanced`, `chassis_interceptor`, `chassis_gunship`, `chassis_phantom`), with spinning props / jet afterburners, Lv 2–4 socketed wing pods, wingtip contrails, and **measurable craft tests**: pairwise silhouette **IoU `< 0.70`** across the 4 airframes + **anti-flatness gate (`>= 4` brightness steps & `>= 0.12` lit-vs-shadow value delta per 2× unit)**!
- **Pre-baked Flash & Shadow Silhouettes:** Pre-bake white flash & dark air-shadow textures at atlas init (eliminating mid-combat lazy `flashTexture()` allocations!).

### 2.5 PixiJS v8.23.0 WebGL2 Shaders, 6-Sector Biomes & HUD Swap Cue
- **`src/render/biomes.ts`:** Pure-data `BiomeThemeDef` for all 6 sectors (`emerald_foothills`, `ocean_fleet`, `iron_rail`, `sun_canyon`, `arctic_citadel`, `sky_armada`) + `biomeForSector(sectorId)` covering `sec_1_emerald_foothills` and `sec_2_test_fixture`, including structural biome settings (`waterPlane`, `waterKillGeysers`, `deepParallaxRatio`, `lightRig`, `hasRiverGorge`, `hasRailCorridor`, `hasDestructibleBridges`).
- **WebGL2 Shaders (`src/render/shaders/`):**
  - `chromaGate.ts` (pure TS mirror + GLSL snippet guarding `H ∈ [258°, 352°]`, proven `0` leaks raw + all 4 CVD/HC matrices).
  - `waterFilter.ts` on `L0b_Water` (highp precision, deterministic `uTime` & `uScrollPx` wrapped in JS, dual-octave caustics `<= 0.06`, bank/pier foam, `V <= 0.46` cap + `chromaGate`).
  - `atmosphereLightFilter.ts`: 3 separate instances (`L0_Terrain`, `L2a_GroundAndBoss`, `L3_AirUnits`) sharing one zero-GC `Float32Array(64)` light buffer; shake-compensated `filterArea.set(-shakeXPx, -shakeYPx, RENDER_W, RENDER_H)` + `clipToViewport: false` + `uInputClamp`; premultiplied alpha hygiene; directional sun + 1-texel alpha-edge rim (`L2a`, `L3` gated by `smoothstep(0.6, 0.9, a)`) on `high` tier; soft diagonal cloud shadows (`<= 0.18`) + cool altitude haze on `L0`; up to 16 point/capsule lights (`<= 8` on `L0` only in `balanced`); `chromaGate` + `L0` brightness clamp (`<= 0.52`, `<= 0.44` HC); managed by one `syncLayerFilters()` ensuring `[lighting, colorMatrix]` order always!
  - `sharpBilinearFilter.ts`: 2-stage `sceneRT` (`540×720`, `scaleMode: 'linear'`) → device-sized backbuffer present pass for non-integer `sharp_fit` (bilinear downscale when `scale < 1.0`, NO `chromaGate`, bypassed on integer multiples & `retro`).
- **HUD Swap Cue (`src/ui/hud/CombatFrame.tsx`):** Placed cleanly inside existing `.fs-weapon-sub` row with reserved space (zero layout reflow), reading rebound keys from `settings.keyBindings` + `promptGlyphs` from `kit.tsx`, driven by pure tick-based `swapCueReducer` (`600` ticks, pause-safe, dismisses on weapon change OR `swapRampTicksRemaining > 0`, pulse disabled under `reducedFlash` / `prefers-reduced-motion`).

---

## 3. Phased Parallel Execution & 3-Model Checkpoint Review Schedule

Every worktree compiles (`tsc --noEmit`), passes `pnpm check:boundaries`, and passes Vitest independently BEFORE merge!

| Stage | Execution Mode | Exclusive File Ownership | Automated Gate & Council Checkpoint |
| :--- | :--- | :--- | :--- |
| **Wave 0 — Frozen Contracts** | Coordinator (serial, committed before Wave 1 forks!) | `IMPLEMENTATION_PLAN_V0.3.md`, `src/content/display.ts` (new), `src/content/airframeHulls.ts` (new), `src/ui/viz/ShipSchematic.tsx`, `src/content/saveTypes.ts`, `src/platform/storage.ts`, `src/render/palette.ts`, `src/render/biomes.ts` (new), `src/render/terrain/types.ts` (new), `src/render/sprites/proceduralBakery.ts` (`pixelScale/normalRgba/emissiveRgba` type additions), `src/render/filters.ts`, `src/app/gameController.ts`, `tests/render/biomes.test.ts` (new) | `check:boundaries`, `typecheck`, full Vitest (`574+` + 6-biome Palette Law green) |
| **Wave 1 — Step 3A: `540×720` Stage, Altitude, Organic Gorge, Kinetic Destruction & UI** | **3 × `neon.high` parallel worktrees** | **WT1A:** `src/render/renderer.ts`, `src/render/pixelFont.ts`, `src/ui/format.ts`, `src/ui/hud/CombatFrame.tsx`, `src/ui/settings/SettingsPanel.tsx`, `src/ui/styles/arcade.css`, `tests/ui/arcadeUi.test.ts`, `tests/e2e/v02.spec.ts` (10-row `1280×720` modal fit gate in Solo + Co-op + Input-Blocked!)<br>**WT1B:** `src/render/terrain/sectorTerrainField.ts`, `src/render/terrain/terrainRibbon.ts`, `tests/render/terrainField.test.ts` (includes seeded Sector 1 zero-ground-unit-on-water proof + elastic-seam continuity proof!)<br>**WT1C:** `src/render/livingWorld.ts`, `src/render/vfx.ts`, `tests/render/livingWorld.test.ts` (uses semantic effect kinds & injected `TerrainSurfaceSampler` — compiles & tests cleanly standalone!) | Coordinator wires WT1B+WT1C into `renderer.ts` → full Vitest + `build` + Playwright `v01a` (`p95Frames <= 2.0`), `v01b`, `v02` (10-row modal checks) + Wave 1 Chromium visual captures → **3-Model Review Council #1** (`neon.xhigh` + `astra.6.2.high` + `opus.5.5xhigh`) + P0/P1 remediation |
| **Wave 2 Prep — `Px2x` + 2× Coverage Math** | Coordinator (serial commit) | `src/render/sprites/bakery/px2x.ts` (new, with bake-time normal-to-ramp shading), `src/render/vfx.ts` (`isFlameTipFrame`, `shotScreenRect`, `shotRenderRect`, `rasterizePlayerVfxMask` + `measurePlayerVfxCoverage` 1×/2× unit conversion), `tests/render/px2x.test.ts` (new) | `check:boundaries`, `typecheck`, full Vitest green (including 2× coverage unit tests for `5`, `136_080`, `136_081`, mixed `1×`/`2×`) |
| **Wave 2 — Step 3B: Native 2× Hi-Bit Bakery, 4 Airframes & Boss Articulation** | **2 × `neon.high` parallel worktrees** | **WT2A:** `src/render/sprites/bakery/{airframes,enemies,bossS1}.ts`, `src/render/sprites/atlas.ts` (shelf-packer, safe `destroy(false)` `pageSources`, `>= 1px` gutter, pre-baked shadow/flash silhouettes, sidecar normal/emissive overrides), `tests/render/bakeryUnits.test.ts` (new — silhouette IoU `< 0.70`, anti-flatness `>= 4` levels, single-frame override safety!)<br>**WT2B:** `src/render/sprites/bakery/{weapons,terrainAndFx}.ts`, `tests/render/bakeryWeaponsFx.test.ts` (new — Palette Law raw+3 CVD, exact 2× dimensions, hollow-core fill ratio!) | Coordinator wires `proceduralBakery.ts` facade (`boss_s1_*` layer → `L2_GroundUnits`), binds semantic kinds → 2× `SpriteId`s in `renderer.ts`, updates aggregate assertions in `tests/render/paletteBakery.test.ts` & `tests/render/readability.test.ts` → full Vitest + `build` + visual captures (all 4 airframes at fixed pose + Gorge + Boss + Armor Broken) → **3-Model Review Council #2** + P0/P1 remediation |
| **Wave 3 — Step 3C: WebGL2 Shaders, 2-Stage Sharp-Bilinear & Full v0.3 E2E Suite** | **2 × `neon.high` parallel worktrees** | **WT3A:** `src/render/shaders/{chromaGate,waterFilter,atmosphereLightFilter,sharpBilinearFilter,glProbe}.ts`, `src/render/renderer.ts` (2-stage `sceneRT` present pass, `syncLayerFilters()`, `probeGlProgram()`, `getRenderDiagnostics()`), `tests/render/shaders.test.ts` (new — exhaustive `32³` + boundary `chromaGate` across all 5 raw/CVD/HC paths!)<br>**WT3B:** `tests/e2e/v03.spec.ts` (new — Chromium visual/shader/airframe/CVD/persistence/stability suite; Firefox stays matched to `v01a.spec.ts` replay determinism per `playwright.config.ts`) | Full `check:boundaries`, `typecheck`, full Vitest, `build`, full Playwright Chromium (`v01a`, `v01b`, `v02`, `v03`) + Firefox (`v01a`) + visual inspection of every capture → **3-Model Final Review Council #3** + Final Polish Remediation & Re-Verification! |

---

## 4. Verification & Acceptance Criteria (v0.3 Done Definition)

1. `pnpm check:boundaries` → `0` violations (`git diff 3cf9f06 -- src/sim` = **0 lines**).
2. `pnpm typecheck` → `0` errors.
3. `pnpm test` → 100% suites green (574 baseline + new biome, terrain, living-world, `Px2x`, 2× bakery silhouette/anti-flatness, 2× coverage, `chromaGate` 5-path, HUD swap-cue, and shader unit tests).
4. `pnpm build` → clean production bundle with zero warnings/errors.
5. `pnpm test:e2e` → 100% passing across Chromium (`v01a` incl. `p95Frames <= 2.0`, `v01b`, `v02` incl. 10-row `1280×720` modal checks, `v03`) & Firefox (`v01a` bit-identical replay hash), zero `pageerror` and zero `console.error`.
6. **Visual Verification Artifacts (`test-results/v03-*.png`):** Inspected by coordinator and Review Council #3:
   - `v03-gorge-flame-1280x720.png` & `v03-gorge-flame-1920x1080.png` (organic sunken gorge, animated river, bridge/train, Shark Fire glow, HUD swap cue, `?graphics=high`).
   - `v03-boss-beam-shadow-1280x720.png` & `v03-boss-beam-shadow-1920x1080.png` (2× Colossus on `L2a`, player air shadow gliding over Boss deck, Emerald Beam speculars, recoiling turrets, scrolling tread ruts, razor-sharp `L6` bullets).
   - `v03-boss-armor-broken-1280x720.png` (retracted blast shutters, glowing molten reactor lighting hull, smoking wrecked sockets, unlit magenta danmaku).
   - `v03-airframe-{balanced,interceptor,gunship,phantom}-1280x720.png` (fixed-tick/fixed-pose comparison of all 4 Hangar airframes in flight + headless silhouette IoU `< 0.70`).
   - `v03-boss-deuteranopia-1280x720.png` & `v03-boss-highcontrast-1280x720.png` (color-blind readability with lighting shaders active + `0` console errors).
   - `v03-default-balanced-1280x720.png` (confirming default `'auto'` SwiftShader cap to `'balanced'` via `getRenderDiagnostics()`).
   - `v02-pause-1280x720.png` & `v02-title-1280x720.png` (10-row Settings panel cleanly fitting `1280×720` with zero modal-local overflow).
