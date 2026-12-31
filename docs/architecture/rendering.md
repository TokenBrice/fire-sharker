# Rendering

[Architecture index](../../ARCHITECTURE.md#topic-index)

## 4. Rendering & Visual Pipeline (`src/render/`, `assets/`, `tools/`)

### 4.1 Playfield, Backbuffer, Scale Modes & Presentation Policy
Author world art at **1 art px = 1 logical px**. The `270×360` playfield uses a `540×720` backbuffer (`RENDER_SCALE = 2` in `src/content/display.ts`). Snap terrain, landmarks, craters and ground units to even backbuffer coordinates. Interpolate airborne motion at 120/144 Hz. The extra resolution supports text, glow and CRT.

The well fills the cabinet height. Borders and the in-field boss bar (`src/ui/hud/BossStrip.tsx` inside `CombatFrame.tsx`) overlay the field. Titles and audio alerts sit in the wings.

`fitPlayfieldDisplay` (`src/ui/format.ts`) and `applyCanvasPresentation` (`src/render/pipeline/presentation.ts`) implement three modes.

* `auto` (default) chooses the largest whole device-pixel multiple of the logical field. Switch to a sharp fractional fit above 15% waste, or 5% on coarse pointers at DPR ≥ 2 (D-104). At 720/768/800p use 2×, 900p 2.5×, 1008p 2.8×, 1080p 3×, 1440p 4× and 2160p 6×. Older `sharp_fit` saves migrate once (`DISPLAY_SCALE_MODE_REV = 1`).
* `sharp_fit` fills `.fs-well` at 3:4, snapping down within 3% of a whole backbuffer multiple.
* `integer` fits whole backbuffer multiples, falling back to 3:4 below `540×720` device px.

Exact backbuffer multiples bypass `sceneRT` with CSS `image-rendering: pixelated` and device-pixel origin snapping. Other scales (including 3× logical at 1080p) use `sceneRT` and `SharpBilinearFilter` or `CrtPresentFilter` on `high` and hardware `balanced`. Software `balanced`, `retro` and shader fallback bypass `sceneRT` and use pixelated CSS at whole logical scales.

### 4.2 Layer Order & Sub-Layers
Strict bottom-to-top draw order (`RENDER_LAYERS` in `src/render/palette.ts`, constructed in `src/render/renderer.ts`):
1. **`L0_Terrain`** — `L0c_Terrace` (`TerrainRibbon` toroidal blitter + `L0c_StageTileOverlay` for animated sea and decorative landmarks), `L0d_CanopyAndBridges`, `L0e_RegionalAir` (regional cloud and air sprites).
2. **`L1_GroundFX`** — `L1a_ContactShadows` (tread ruts + ground/boss contact shadows), `L1b_GroundDecals` (`craters`, `husks`/wrecks), `L1c_GroundSmoke`.
3. **`L2_GroundUnits`** — `L2a_GroundAndBoss` (trains, ground/sea units, ground/sea bosses), `L2a_GroundFlash` (hit-flash silhouettes), `L2b_AirShadows` (**unfiltered** — never receives lighting or colour-blind matrices), `L2c_MidAirClouds` (wind streaks).
4. **`L3_AirUnits`** — `L3_AirBoss` + `L3_AirBossFlash` (airborne bosses, e.g. S6 Otakebi, strictly below player planes), `L3a_Contrails`, `L3b_AirUnits`, `L3c_AirFlash`, `L3d_Players` (6 weapon-bound planes, wing pods, propellers/afterburners, Classic S1 takeoff overpass at `zIndex: 100`).
5. **`L4_PlayerFire`** — shared group-composited `playerFireComposite` (`normal` blend, `1.0` solo / `0.85` 2P × user `playerFireOpacity` `50–100%`), un-dimmed `L4b_PlayerMuzzles`, and additive `L4c_PlayerFireEmissive` core sub-pass.
6. **`L5_ExplosionsPickups`** — flak, additive `L5_searchlight` wedges, `L5_hazardWalls`, `L5a_WaterAndDebris`, `fx` (native explosions, pickups, destructible ordnance, overhaul primitives), additive `L5_fxEmissive`, shockwave/status rings, banner graphics/text, `bombFlash`, `moduleFxGraphics` (all strictly below bullets/hitboxes).
7. **`L6_EnemyBullets`** *(UNFILTERED, UNLIT)* — telegraphs, enemy beams, and strobed magenta/white bullets.
8. **`L7_PlayerHitboxes`** *(UNFILTERED, UNLIT)* — dynamic per-frame true-scale core hitbox disc (`combatStats.hitboxRadiusFx`), 45-tick calibration pulse, Focus brackets, wingtip-arc shield rings sized from the drawn hull (`v8PlayerRingGeometry`), P1 crimson / P2 cyan-steel accents, and dashed graze ring (`combatStats.grazeRadiusFx`).
9. **`L8_InWorldHUD`** *(UNFILTERED, UNLIT)* — floating stencil stage/boss banners (`v8FloatBanner.ts`) and score/dismantle callouts kept clear of the top in-field boss bar.

Accessibility `ColorMatrixFilter` (`src/render/filters.ts`) applies only to `L0..L5` (excluding `L2b_AirShadows`); `L6..L8` and DOM HUD are never filtered. `AtmosphereLightFilter` runs dynamic bounce lights only (v0.3 altitude haze and 1-texel rim light are off; lighting is baked into the art), with `maxTerrainV = 1.0` (`0.85` in `high_contrast`).

For §4.3 and §4.12 see [art pipelines](art-pipelines.md).

### 4.4 Sprite Pack Manifest Schema, Loader & Rigs (`src/render/sprites/`)
* **Manifest schema (`SpriteManifestV1` in `atlas.ts`, mapping fields in `v8Packs.ts`):**
  * Top level: `version: 1`, `generator`, `image`, `sprites[]`, and optional `dirSets: [{ base, count: 8 | 9 | 16, replaces }]`.
  * Per sprite: `id`, `x`, `y`, `w`, `h`, integer pixel `anchorX`/`anchorY` (normalised on load), `layer`, `pixelScale: 1`, `silhouette: boolean`, `tags[]`, plus optional `replaces: "<legacySpriteId>"` and `wreckOf: "<legacyHuskId | enemyId>"`.
* **Loader & pack order (`src/render/sprites/v8Packs.ts`):** `loadV8CorePacks()` loads and caches the three session-resident core packs. `loadV8StagePacks(sectorId)` loads stage packs on demand, reuses shared enemy packs and drops outgoing boss and landmark packs. [packs.json](../../assets/sprites/packs.json) defines the registered packs and precedence. The loader uses Vite `import.meta.glob`, decodes straight RGBA8 PNGs and slices manifest sprites for the hybrid `SpriteAtlas` (`atlas.ts`). The atlas registers aliases with `setAliases()` so call sites can keep using `atlas.get(<legacyId>)`.
  * **Override rules (`resolveV8Mapping`):** later packs in `packs.json` override earlier ones; an explicit `replaces` drops an earlier pack's `dirSet`, while inside the same pack an explicit `replaces` sets the default frame without dropping its `dirSet`. `wreckOf` targeting an `EnemyId` registers a per-enemy wreck ahead of shared legacy husks.
  * **Direction sets (`v8DirIndex`):** replace runtime nearest-neighbour rotation. 16-frame sets run clockwise from `d00` (north) with `d08` south; 8-frame sets run clockwise from `d00` (north) with `d04` south; 9-frame sets span the lower half-circle (`d00` west, `d04` south, `d08` east, upper angles clamped).
* **Render-only unit & plane rigs:**
  * `V8_UNIT_RIGS` (`v8Packs.ts`): per-enemy render offsets manifests cannot express (`turret`, `turretRings`, `linkedTurret`/`linkedSockets`, `shadow`/`shadowAlpha`, `wakeY`/`bowWakeY`/`wakeScale`, looping `pulse`, banking `bank`, spinning `props`, and `muzzleSockets`).
  * `v8PlaneRigs.ts` (`wpn_flamer`, `wpn_flame` prop discs, wing-pod/pip spread, muzzle/nozzle lift) and `v7PlanesJets.ts` (`wpn_seeker`, `wpn_beam`, `wpn_spread`, `wpn_chakram` 4-frame exhaust attach points per bank). All 6 player planes fly distinct per-plane P1 signature liveries and high-contrast deterministic P2 wingman liveries (D-100), replacing `plane_<shortKey>_p{1|2}_<bank>` via manifests in `v7-planes-jets` and `v7-planes-props`.
* **Hybrid Atlas & Hit-Flash (`atlas.ts`, `v8HitFlash.ts`):** Shelf-packed Core + lazy active Sector Pack `BufferImageSource` pages, deduplicated premultiplied-alpha white `SilhouetteAtlas` (for shadows and hit-flash), and decoupled runtime `Emissive` sheets (`512×512` Core pages; §4.7). Hit-flash uses a translucent warm-ivory tint (`#fff0c8`, 36% peak / 20% reduced-flash). The normal peak falls with sprite area to about 15% on hulls of `96×96` and larger, so they keep their shading and outlines.

### 4.5 Stage Tile Runtime, Animated Sea, Landmarks & Unified Shadows
Classic C2–C10 continue beyond the last authored tile band with palette-code scanlines in [arenas](../../src/render/terrain/stageTiles/arenas). Both the strip and animated water read the same composed rows. The row cache holds 26 bands of 16 px for wet arenas, 24 for dry arenas with wet approaches (`classic_s5` and `classic_s10`), and 8 for fully dry stages. The dry arenas skip sea work once the approach leaves the screen. Direct boss entry supplies the missing scroll distance only to the visual origin. [Visibility adjustments](../../src/render/terrain/stageTiles/visibility.ts) are local to the selected vision filter and never mutate the decoded kit. Core S3 varies the yard by absolute pass and retains the authored rail heads.

* **Registry (`src/render/terrain/stageTiles/registry.ts`):** Registers all 20 stages (`classic_s1..s10` and `core: true` kits `sec_1..sec_10`) via lazy `stageJsonLoader`. `PixiRenderer.prepareSector()` awaits `stageTileKitPending(sectorId)`; the active stage has a **1.31 MiB** CPU typed-array cap (`STAGE_TILE_RAM_CAP`). `stageTileRamBytes` counts the decoded kit, field caches and, for animated seas, the RGBA ring, glint undo log and light map. It excludes the semantic tilemaps held by `content/`. When a boss activates, `prefetchSector()` also decodes the next stage's kit, so two kits can be resident until the stage changes.
* **Classic vs Core fields:**
  * `StageTileField` (`stageTileField.ts`) extends `AuthoredTileTerrainField`. Both `sampleSurface` and `sampleSurfaceAtWorld` read the semantic grid. The renderer calls `paintTerraceRows` to blit `16×16` tiles as 2×2 blocks onto `TerrainRibbon` at whole-logical-px scroll steps.
  * `CoreStageTileField` (`coreStageTileField.ts`) wraps each Core analytic `BiomeTerrainField` (`Sector1..10`) and stitches `version: 4` chunk maps (`fillerMode`, `bodyMode`, `seam`, `overlaySeam`/`overlayLoop`, `overlayShadow`) from the live segment-transition ledger. Segments marked `suppressBridges` omit analytic bridges from bridge queries and report water or Foundry slag for those surface samples.
* **Animated sea & landmarks (`stageTileOverlay.ts`):** `StageTileOverlay` (`L0c_StageTileOverlay`) owns a logical-resolution `272×376` RGBA `BufferImageSource`, used as a toroidal ring buffer and drawn at 2× through two wrapped sprites. Only pixels with sea codes (`>= SPECIAL_BASE`) are painted across 4 weave/foam frames plus sparse deterministic sun glints (`forEachGlint`). Scrolling paints and uploads only the newly entered rows. A glint step restores the previous glint pixels from an undo log and stamps the new ones. Only a wave-frame, ledger, palette or large scroll change repaints the whole buffer. Land stays transparent so `TerrainRibbon` shows through. The same overlay pools and draws the stage's landmark pack sprites (`v8_landmark_<type>` → `<spritePrefix><type>`).
* **Unified shadow pass:** Landmarks bake 45° SE shadows in `#0b0d1a @ 150` (`tools/artgen/landmarkShadow.mjs`). Runtime ground contact shadows render on `L1a_ContactShadows` and airborne shadows render on unfiltered `L2b_AirShadows` from `SilhouetteAtlas` (`tint = 0x000000`, `AIR_SHADOW_ALPHA = 0.62`, air offset `[22, 26]` logical px).

The pack list is available at boot. Rolldown groups the dynamically imported image URLs and JSON by pack directory, so selecting the first aircraft does not fetch all 20 stages of manifests. Inspect the production preload links when changing the grouping.

### 4.6 Boss Visuals & Render-Only Overlay Hook

The Core S2 wake follows a short history of hull positions. Texture views of the eight wash frames share the loaded atlas. The bow stays rigid and each successive band uses the earlier hull track. Teardown frees the views before unmounting the pack. The armor response reads armored hit events for live cores and draws a short cue at guarding emplacements in that group.
* All 20 boss visuals (10 Core in `src/render/bossVisualsCore/`, 9 Classic end bosses + Classic S1 Siege Tank mini-boss in `src/render/bossVisualsClassic/`) use committed Track L sprite packs wired through `BossVisualSpec` (`src/render/bossVisuals.ts`).
* Boss visuals may extend well beyond sim collision part footprints (up to ~200–250 px) while sim part coordinates stay frozen.
* **Render-only overlay hook (`BossVisualSpec.overlay(state: BossOverlayState, out: BossOverlaySprite[])`):** Allows per-boss layered animation across `'shadow' | 'under' | 'over' | 'top'` sub-passes (with per-sprite alpha, tint, and additive blend) reading read-only render copies of boss time/phase/scar/entry/wreck age, live part offsets/HP (`partInfo`, `partPose`), shutter states (`partShutterOpen`), lateral velocity (`bossVx`), and nearest-pilot offset (`targetDx/targetDy`) without ever mutating sim state.

### 4.7 Weapon / Effect Visuals & Additive Emissive Pass
* **1× FX bakery** (`src/render/sprites/bakery/v8Fx.ts`) paints all six weapons without Pixi or DOM imports. Flamer side streams are 9 px at 0.70 alpha with tail and outer fade. Iron Bastion sabots use gunmetal steel (`#222933 → #566272 → #c8d2dc`). Solar brass and tungsten white-gold bursts (`#f2ca38 → #fff099 → #ffffff`) stay within 150–180 px. Spread fades at range. Beam uses columns, rails, lances and arcs. Wing-Pods fire from hull and trailing pods. Chakram crescents glint on catch. The bakery also supplies explosions (24/44/72 px over 8/10/12 frames and boss blooms), opaque three-tone craters, splashes, debris, wing pods, afterburners, steam and ordnance.
* **Pure routing helpers:** `src/render/v8BeamSeeker.ts` and `src/render/v8OverhaulFx.ts` (zero Pixi imports, headless-testable alongside `overhaulVisuals.ts`) route every v0.7 weapon tier and Overhaul primitive (`FUSE`, `ANCHOR`, `ORBIT`, shrapnel) to 1× art with zero legacy L1–L6 lookups.
* **Additive emissive pass:** Core packs its runtime emissive art into `512×512` pages (`CORE_EMISSIVE_PAGE_W/H`). Committed stage packs carry no emissive art, so the Sector atlas allocates no emissive page. Boss glows use additive overlay sprites instead (§4.6). Weapon hot cores, muzzle flares, explosion flash frames and afterburners draw additively on `L4c_PlayerFireEmissive` and `L5_fxEmissive`.
* **Pickups & enemy bullets:** 16×16 1× pickups (`s2-small`: 6-frame gold medals, bomb, P, blueprint crate) draw with a dark backing halo/disc and pulsing ring for legibility over player fire; enemy bullets carry a crisp 1 px dark rim and 4-frame strobe (`reducedFlash` fallback). Destructible ordnance has a light gunmetal body, charcoal shadow, 1 px dark outline and ice-white warhead. Avoid amber and magenta. `tests/render/ordnanceContrast.test.ts` checks every stage palette including the S2 sea.

### 4.8 CRT / Scanline Present Pass (`src/render/shaders/crtPresentFilter.ts`)
* Optional present-pass filter on `presentSprite` (`crtMode: 'off' | 'scanlines' | 'crt'`, default `'off'`, URL override `?crt=`). Replaces `SharpBilinearFilter` only while active, so `'off'` costs zero GPU work.
* **`'scanlines'`:** energy-conserving horizontal scanlines keyed to the 360 logical rows (`dimRows = max(1, round(k/3))`, `CRT_SCANLINE_DIM = 0.50`), boosting lit rows and spilling overflow above `1.0` into dim rows so mean per-channel brightness is preserved.
* **`'crt'`:** adds a gain-compensated R/G/B screen-column aperture grille (`CRT_MASK_LEVEL = 0.80`, fading out on bright pixels), 4-neighbour logical phosphor bloom (`threshold 0.62`, `weight 0.30`), and a gentle `x⁴ + y⁴` vignette (`CRT_VIGNETTE = 0.06`, no curvature).
* **Gating:** Playfield canvas only (DOM HUD untouched). Runs only when scale `≥ 3×` logical (`CRT_MIN_LOGICAL_SCALE = 3`, i.e. 1080p+) and the present pass is active. Software WebGL is blocked under `balanced` but allowed when the player explicitly selects `high`. `retro` and shader fallback never run it.

### 4.9 Palette Law & Art-Bible Rules
* **Reserved enemy-bullet band (`src/render/palette.ts`, `src/render/shaders/chromaGate.ts`):**
  * Enemy bullets own `ENEMY_BULLET_HUE_BAND` (`285°–335°`) on unfiltered `L6_EnemyBullets`.
  * `FORBIDDEN_BULLET_BAND`: `H 280°–340°`, `S > 0.55`, `V > 0.55` is forbidden outside L6.
  * `chromaGate` (GLSL + TS mirror) guards the pre-image `H 270°–350°`, `S > 0.43`, `V > 0.53` → clamps `S` to `0.30` so no filtered pixel can drift into the forbidden band after any of the 5 colour-vision / high-contrast matrices (`tests/render/shaders.test.ts`).
* **Terrain colour ceiling:** `TERRAIN_LIMITS` is `S ≤ 0.90, V ≤ 0.90` (sanity ceiling, not a darkening clamp). Readability is enforced by **measured OKLab separation** (`tests/render/bulletContrast.test.ts` + per-stage kit tests): `ΔE (×100) ≥ 12` between bullet magenta body (excluding white core/dark rim) and terrain across all 5 vision paths (`raw`, `deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`), plus the clutter ban (`≤ 2%` bullet-like pixels on any non-bullet sprite; 0% in practice).
* **Art-bible mechanical checks (`tests/render/artBible*.test.ts`):** `1×` logical density, fixed top-left 45° key light (consistent across direction frames), pack-specific colour limits (16 opaque colours per unit sprite, up to 32 on large boss parts, up to 48 authored terrain colours per stage), palette/ramp membership, selective `#0b0d1a` shadow-side outlines (`darkEdge ∈ [0.45, 0.75]`), zero orphan pixels, zero forbidden-magenta pixels, and pinned SHA-256 hashes.

### 4.10 Technical Envelope & Enforcement Map

D-065 sets hard release ceilings of 64 MB for the desktop atlas, 128 MB total for the extended renderer and 24 MB for each terrain pack. D-081 catches regressions earlier with the default lazy packs. Both Classic and Core E2E check **40 MB atlas and 56 MB total** in each campaign. Exceeding either sentinel fails E2E even below the release ceilings.

| Limit | Value | Enforced In |
|---|---|---|
| Logical playfield / backbuffer | `270×360` / `540×720` | `src/sim/constants.ts`, `src/content/display.ts`, `tests/render/rendererFoundations.test.ts` |
| Presentation policy (`auto` / `sharp_fit` / `integer`) | `AUTO_INTEGER_MAX_WASTE = 0.15`, `0` vertical chrome | `tests/ui/arcadeUi.test.ts`, `tests/render/arcadePresentation.test.ts`, `tests/e2e/v03.spec.ts` |
| Atlas max page / Atlas VRAM / Sector VRAM / Total VRAM (hard ceiling, D-065) | `2048²` / `≤ 64 MB` / `≤ 24 MB` / `≤ 128 MB` | `src/render/sprites/atlas.ts`, `tests/render/{classicBossVisuals,paletteBakery,rendererFoundations,v07Baselines}.test.ts` |
| Atlas VRAM / Total VRAM (tighter lazy-pack regression sentinel, D-081) | `≤ 40 MB` / `≤ 56 MB` | `tests/e2e/{v04,v06,v08,v10}.spec.ts` |
| Active stage terrain typed arrays | `≤ 1.31 MiB` (`STAGE_TILE_RAM_CAP`) | `tests/render/stageTiles.test.ts`, `tests/render/coreStageTiles.test.ts` |
| Terrain colour ceiling & bullet separation | `S ≤ 0.90, V ≤ 0.90`; OKLab `ΔE ≥ 12` across 5 CVD paths; `chromaGate` `270°–350°` → `280°–340°` clear | `tests/render/{biomes,paletteBakery,bulletContrast,shaders,artBibleClassicKits}.test.ts` |
| Player-fire alpha & opaque-core coverage | `1.0` solo / `0.85` 2P × `0.5–1.0` setting; `≤ 50%` (`48,600 px`, `alpha ≥ 224`) + tighter per-weapon L4 guards | `src/render/palette.ts`, `tests/render/{readability,v07Baselines}.test.ts`, `tests/e2e/{v01b,v02}.spec.ts` |
| Scorch alpha / Air shadow alpha | `≤ 0.70` / `0.62` | `src/render/palette.ts`, `src/render/pipeline/renderHelpers.ts`, `tests/render/{livingWorld,readability}.test.ts` |
| Software-GL input-to-frame latency | `p95 ≤ 2.0` frames | `tests/e2e/v01a.spec.ts` |
| CRT activation floor | `≥ 3×` logical (`CRT_MIN_LOGICAL_SCALE = 3`) with the present pass active (software WebGL only under explicit `high`) | `tests/render/crtPresent.test.ts`, `tests/ui/crtSettingRow.test.ts` |
| Art-bible & sprite/tile/title hashes | Pinned SHA-256 + 100% semantic/analytic water-solid agreement | `tests/render/{artBible*,stageTiles,coreStageTiles}.test.ts`, `tests/ui/{titleArtManifest,v8PolishP6}.test.ts` |
| Hit-geometry sync & lead-in coverage | 83 enemies synced (`--check`), 0 capped timeline events | `tests/content/enemyHitGeometry.test.ts` |

### 4.11 Presentation Query Overrides (`?v8art=0` Removed)
The cabinet and 1× art are always enabled. See [URL query flags](../../ARCHITECTURE.md#url-query-flags) for the supported overrides.
