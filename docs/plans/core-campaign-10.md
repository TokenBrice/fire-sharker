# Fire Sharker — Core Campaign 10-Sector Expansion & Refinement Plan

- **Base SHA:** `46919da5ecbc4e757dfa72cf998b0f6c1e8a7fb4` (`balance-v5`)
- **Active Decisions Honored:** D-001..D-005, D-007, D-010, D-016, D-017, D-024..D-031, D-034, D-035, D-037..D-042, D-044..D-052, D-054, D-058, D-065, D-067..D-078.
- **Decisions Extended / Amended:**
  - Core Campaign expands from 6 sectors (3 Acts) to **10 sectors (5 Acts × 2 sectors)**.
  - Core Refit cadence aligns with the 10-stage Classic cadence while preserving **5 Overhaul picks** (after odd sectors S1/S3/S5/S7/S9) and **8 Module offers** (4 post-boss on even sectors S2/S4/S6/S8 + 4 missable Zeppelin crates on S1/S4/S6/S8 → 9 post-boss Refit pauses total; S10 goes straight to Victory; Threat 4–5 disables crates → 4 Modules).
  - Core S1 (`sec_1_emerald_foothills`) gains a deterministic **runway takeoff intro** (`takeoffIntro`) with a committed Emerald Foothills airbase runway opening chunk; Classic S1 (`classic_s1`) delays its opening enemy waves so fighters arrive ~0.8–1.0 s *after* liftoff and control handoff rather than while still lifting off the tarmac.
  - Core S1 Boss (`boss_s1_colossus`) keeps its unique siege-mortar and Phase-3 charge-lunge mechanics (D-016) while toning down Phase 2–3 overlap, telegraph speed, lunge depth/frequency, and add spawns so it sits cleanly below S2 Dreadnought in difficulty.
  - Existing player profiles with `boss_s6_otakebi` cleared keep Threat Ranks 0–5 unlocked and Threat badge eligibility intact (legacy grandfather), while `boss_s10_crimson_sovereign` becomes the canonical Core full-campaign final boss and clearing `boss_s6_otakebi` immediately unlocks **Act IV (Sector 7) Drop-In**.

---

## 1. Roster, Disjoint Ownership & Dependency Order

| Worker | Model / Isolation | Owned Paths (Disjoint) | Dependencies |
|---|---|---|---|
| **Coordinator / Integrator** (Antigravity) | Main worktree (`balance-v5`) | `docs/plans/core-campaign-10.md`, `src/sim/**`, `src/content/**`, `src/audio/**`, `src/platform/**`, `src/app/**`, `src/ui/**`, `src/render/{biomes,arcadeBanners,victoryDance,bossVisuals}.ts`, `src/render/terrain/sectorTerrainField.ts`, `src/render/terrain/stageTiles/registry.ts`, `tools/spritegen/genStagePacks.mjs`, `tools/uiart/build_r2_presentation.mjs`, `assets/sprites/packs.json`, `assets/ui/bosses/dossiers.manifest.json`, `tests/**` | Integrates Astra #1 & #2 outputs, regenerates derived manifests/freezes, runs full verification |
| **Astra #1 (`astra-boss-art`)** | `gpt-6.3-astra` (`xhigh`), isolated worktree | `tools/spritegen/units/bossS7/**`, `tools/spritegen/units/bossS8/**`, `tools/spritegen/units/bossS9/**`, `tools/spritegen/units/bossS10/**`, `tools/spritegen/buildCoreS7Boss.ts`, `tools/spritegen/buildCoreS8Boss.ts`, `tools/spritegen/buildCoreS9Boss.ts`, `tools/spritegen/buildCoreS10Boss.ts`, `assets/sprites/core-s7-boss/**`, `assets/sprites/core-s8-boss/**`, `assets/sprites/core-s9-boss/**`, `assets/sprites/core-s10-boss/**`, `src/render/bossVisualsCore/s7MagmaBehemoth.ts`, `src/render/bossVisualsCore/s8StormKraken.ts`, `src/render/bossVisualsCore/s9AegisMonolith.ts`, `src/render/bossVisualsCore/s10CrimsonSovereign.ts`, `assets/ui/bosses/sources/dossier_boss_s{7,8,9,10}_*.png`, `assets/ui/bosses/dossier_boss_s{7,8,9,10}_*.png` | Purely additive; adheres strictly to §2 exact Boss IDs, Part IDs, offsets & sprite conventions |
| **Astra #2 (`astra-terrain-art`)** | `gpt-6.3-astra` (`xhigh`), isolated worktree | `src/render/terrain/sector7Volcano.ts`, `src/render/terrain/sector8Tempest.ts`, `src/render/terrain/sector9Bastion.ts`, `src/render/terrain/sector10Apex.ts`, `assets/palettes/core_s{7,8,9,10}.json`, `tools/spritegen/buildCoreS{7,8,9,10}Landmarks.ts`, `assets/sprites/core_s{7,8,9,10}-landmarks/**`, `tools/tilegen/stage/configs/core_s{7,8,9,10}.mjs`, `assets/tiles/core_s{7,8,9,10}/**`, `assets/maps/core_s{7,8,9,10}.json`, `tools/tilegen/stage/configs/core_s1.mjs`, `assets/tiles/core_s1/**`, `assets/maps/core_s1.json` | Purely disjoint; adheres strictly to §3 exact Sector IDs, spawn-safe X-corridors, & palette/RAM caps |

**Shared-file owners (Integrator only — Astra workers MUST NOT touch these):**
- `src/content/types.ts`, `src/content/bosses.ts`, `src/content/registry.ts`
- `src/render/bossVisuals.ts`, `src/render/biomes.ts`, `src/render/terrain/sectorTerrainField.ts`, `src/render/terrain/stageTiles/registry.ts`
- `assets/sprites/packs.json`, `assets/ui/bosses/dossiers.manifest.json`
- `tests/**`

---

## 2. Locked Contracts for Core Bosses S7–S10 (Sim ↔ Visual Spec ↔ Sprite Pack)

Every boss visual spec in `src/render/bossVisualsCore/` MUST export `BOSS_S{7,8,9,10}_VISUAL_SPEC: BossVisualSpec` (self-contained like `src/render/bossVisualsClassic/c10MegaFortress.ts`) using its own committed `v8b_s{7,8,9,10}_*` sprites (via `const sid = (id: string): SpriteId => id as SpriteId;`) and manifest `dirSets` (`count: 16`) for aiming turrets.

> **Coordinate conversion:** `offsetXFx = offsetX * 256`, `offsetYFx = offsetY * 256`. Every part's `(offsetX, offsetY)` in `BossVisualSpec` MUST match `src/content/bosses.ts` identically!

### 2.1 Sector 7 Boss — `boss_s7_magma_behemoth` ("Caldera Behemoth")
- **Sector:** `sec_7_volcanic_caldera` · **Layer:** `'ground'` · **Pack:** `assets/sprites/core-s7-boss` · **Visual file:** `src/render/bossVisualsCore/s7MagmaBehemoth.ts` (`export const BOSS_S7_VISUAL_SPEC`)
- **Dossier files:** `assets/ui/bosses/dossier_boss_s7_magma_behemoth.png` (+ `sources/dossier_boss_s7_magma_behemoth.png`)
- **Silhouette & palette (`units.json`):** Massive obsidian-slate & foundry-iron armored volcanic siege crawler straddling basalt ridges, terracotta-oxide furnace plating, molten amber/gold kiln vents, heavy armored legs/treads, dorsal kiln shutter core.
- **Exact Parts & Logical Offsets `(offsetX, offsetY)` px:**
  - `boss_s7_magma_behemoth_turret_fl` (`armorGroup: 0`, aims): `(-34, 22)` (`-8_704, 5_632` Fx) — 16-dir `v8b_s7_tfl` (`replaces: 'v8b_s7_turret_fl'`)
  - `boss_s7_magma_behemoth_turret_fr` (`armorGroup: 0`, aims): `(34, 22)` (`8_704, 5_632` Fx) — 16-dir `v8b_s7_tfr` (`replaces: 'v8b_s7_turret_fr'`)
  - `boss_s7_magma_behemoth_kiln_l` (`armorGroup: 0`, fixed): `(-44, -14)` (`-11_264, -3_584` Fx) — `v8b_s7_kiln_l`
  - `boss_s7_magma_behemoth_kiln_r` (`armorGroup: 0`, fixed): `(44, -14)` (`11_264, -3_584` Fx) — `v8b_s7_kiln_r`
  - `boss_s7_magma_behemoth_core` (`role: 'core'`, `armorGroup: 0`): `(0, 0)` (`0, 0` Fx) — `v8b_s7_core_{locked,bay,exposed}` + shutters `v8b_s7_shutter_{l,r}`
- **Required Sprites:** `v8b_s7_hull`, `v8b_s7_dmg_{1,2,3}`, `v8b_s7_wreck`, `v8b_s7_shadow`, `v8b_s7_tread_{0..3}`, `v8b_s7_tfl_d00..15`, `v8b_s7_tfr_d00..15`, `v8b_s7_kiln_{l,r}`, `v8b_s7_turret_wreck_{0,1}`, `v8b_s7_core_{locked,bay,exposed}`, `v8b_s7_shutter_{l,r}`, plus overlay FX frames (magma vent glow, steam/smoke puffs, shuttered kiln blast covers).
- **Gameplay HP:** `26,400 HP` raw (`14,400` core + 4 × `3,000` parts), `bombDamageCapSub = 92_400`, `bossHpMultBps = 7_400` → `19,536 HP` eff.

### 2.2 Sector 8 Boss — `boss_s8_storm_kraken` ("Tempest Supercarrier")
- **Sector:** `sec_8_tempest_trench` · **Layer:** `'ground'` (naval/sea) · **Pack:** `assets/sprites/core-s8-boss` · **Visual file:** `src/render/bossVisualsCore/s8StormKraken.ts` (`export const BOSS_S8_VISUAL_SPEC`)
- **Dossier files:** `assets/ui/bosses/dossier_boss_s8_storm_kraken.png` (+ `sources/dossier_boss_s8_storm_kraken.png`)
- **Silhouette & palette (`units.json`):** Wide twin-hull catamaran storm dreadnought carrier in dark navy-steel & gunship-slate with pale steel flight decks, brass trim, twin armored bow prows, central bridge superstructure, animated churning bow/stern wakes, radar array & storm arc coils.
- **Exact Parts & Logical Offsets `(offsetX, offsetY)` px:**
  - `boss_s8_storm_kraken_turret_fl` (`armorGroup: 0`, aims): `(-44, 24)` (`-11_264, 6_144` Fx) — 16-dir `v8b_s8_tfl` (`replaces: 'v8b_s8_turret_fl'`)
  - `boss_s8_storm_kraken_turret_fr` (`armorGroup: 0`, aims): `(44, 24)` (`11_264, 6_144` Fx) — 16-dir `v8b_s8_tfr` (`replaces: 'v8b_s8_turret_fr'`)
  - `boss_s8_storm_kraken_turret_rl` (`armorGroup: 0`, aims): `(-48, -18)` (`-12_288, -4_608` Fx) — 16-dir `v8b_s8_trl` (`replaces: 'v8b_s8_turret_rl'`)
  - `boss_s8_storm_kraken_turret_rr` (`armorGroup: 0`, aims): `(48, -18)` (`12_288, -4_608` Fx) — 16-dir `v8b_s8_trr` (`replaces: 'v8b_s8_turret_rr'`)
  - `boss_s8_storm_kraken_catapult_l` (`armorGroup: 0`, fixed): `(-22, -24)` (`-5_632, -6_144` Fx) — `v8b_s8_cat_l`
  - `boss_s8_storm_kraken_catapult_r` (`armorGroup: 0`, fixed): `(22, -24)` (`5_632, -6_144` Fx) — `v8b_s8_cat_r`
  - `boss_s8_storm_kraken_core` (`role: 'core'`, `armorGroup: 0`): `(0, 4)` (`0, 1_024` Fx) — `v8b_s8_core_{locked,bay,exposed}` + shutters `v8b_s8_shutter_{l,r}`
- **Required Sprites:** `v8b_s8_hull`, `v8b_s8_dmg_{1,2,3}`, `v8b_s8_wreck`, `v8b_s8_shadow`, `v8b_s8_wake_{0..3}`, 4 × 16-dir turrets, `v8b_s8_cat_{l,r}`, `v8b_s8_turret_wreck_{0,1}`, `v8b_s8_core_{locked,bay,exposed}`, `v8b_s8_shutter_{l,r}`, plus overlay FX (bow spray, storm beacons, damage smoke/fire).
- **Gameplay HP:** `28,000 HP` raw (`14,800` core + 4 × `2,200` turrets + 2 × `2,200` catapults), `bombDamageCapSub = 98_000`, `bossHpMultBps = 7_200` → `20,160 HP` eff.

### 2.3 Sector 9 Boss — `boss_s9_aegis_monolith` ("Aegis Monolith")
- **Sector:** `sec_9_iron_bastion` · **Layer:** `'ground'` · **Pack:** `assets/sprites/core-s9-boss` · **Visual file:** `src/render/bossVisualsCore/s9AegisMonolith.ts` (`export const BOSS_S9_VISUAL_SPEC`)
- **Dossier files:** `assets/ui/bosses/dossier_boss_s9_aegis_monolith.png` (+ `sources/dossier_boss_s9_aegis_monolith.png`)
- **Silhouette & palette (`units.json`):** Towering twin-bastion fortified command rail-citadel in citadel-iron, gunmetal, ochre hazard trim & brass, with dual independent reactor bastions (left `armorGroup 0`, right `armorGroup 1`), sliding outer shield-pod cannons, and a high-voltage plasma tether bridge linking the twin cores.
- **Exact Parts & Logical Offsets `(offsetX, offsetY)` px:**
  - `boss_s9_aegis_monolith_pod_l` (`armorGroup: 0`, sliding `slideOffsetXFx: -4_096` = -16 px, aims): `(-54, 14)` (`-13_824, 3_584` Fx) — 16-dir `v8b_s9_pl` (`replaces: 'v8b_s9_pod_l'`)
  - `boss_s9_aegis_monolith_pod_r` (`armorGroup: 1`, sliding `slideOffsetXFx: 4_096` = +16 px, aims): `(54, 14)` (`13_824, 3_584` Fx) — 16-dir `v8b_s9_pr` (`replaces: 'v8b_s9_pod_r'`)
  - `boss_s9_aegis_monolith_turret_rl` (`armorGroup: 0`, aims): `(-44, -22)` (`-11_264, -5_632` Fx) — 16-dir `v8b_s9_trl` (`replaces: 'v8b_s9_turret_rl'`)
  - `boss_s9_aegis_monolith_turret_rr` (`armorGroup: 1`, aims): `(44, -22)` (`11_264, -5_632` Fx) — 16-dir `v8b_s9_trr` (`replaces: 'v8b_s9_turret_rr'`)
  - `boss_s9_aegis_monolith_core_l` (`role: 'core'`, `armorGroup: 0`): `(-34, 0)` (`-8_704, 0` Fx) — `v8b_s9_core_{locked,bay,exposed}` + shutters `v8b_s9_shutter_{l,r}`
  - `boss_s9_aegis_monolith_core_r` (`role: 'core'`, `armorGroup: 1`): `(34, 0)` (`8_704, 0` Fx) — `v8b_s9_core_{locked,bay,exposed}` + shutters `v8b_s9_shutter_{l,r}`
- **Required Sprites:** `v8b_s9_hull`, `v8b_s9_dmg_{1,2,3}`, `v8b_s9_wreck`, `v8b_s9_shadow`, 4 × 16-dir pods/turrets, `v8b_s9_turret_wreck_{0,1}`, `v8b_s9_core_{locked,bay,exposed}`, `v8b_s9_shutter_{l,r}`, plus overlay FX (plasma bridge arc glow between cores, sliding rail track sparks, alarm lamps, damage smoke/fire).
- **Gameplay HP:** `29,600 HP` raw (`2 × 8,800` cores + 4 × `3,000` parts), `bombDamageCapSub = 103_600`, `bossHpMultBps = 7_000` → `20,720 HP` eff.

### 2.4 Sector 10 Final Boss — `boss_s10_crimson_sovereign` ("Crimson Sovereign")
- **Sector:** `sec_10_apex_overlord` · **Layer:** `'air'` (AIRBORNE on `L3_AirBoss`!) · **Pack:** `assets/sprites/core-s10-boss` · **Visual file:** `src/render/bossVisualsCore/s10CrimsonSovereign.ts` (`export const BOSS_S10_VISUAL_SPEC`)
- **Dossier files:** `assets/ui/bosses/dossier_boss_s10_crimson_sovereign.png` (+ `sources/dossier_boss_s10_crimson_sovereign.png`)
- **Silhouette & palette (`units.json`):** Colossal 3-stage transforming stratospheric flagship flying-wing super-dreadnought in deep obsidian-slate, crimson-oxide armor plates & gleaming gold/brass command trim — wide forward-swept assault wings that sweep into overdrive delta configuration in Phase 2/3, twin heavy dorsal engine banks with glowing thruster plumes, unfolding inner storm-reactor pylons, and a radiant golden-amber central Sovereign Core. Casts high-altitude cloud shadow (`[28, 60]` px) via overlay.
- **Exact Parts & Logical Offsets `(offsetX, offsetY)` px (`phaseTrigger: 'parts_destroyed'`):**
  - Phase 1 (`activeFromPhase: 0`):
    - `boss_s10_crimson_sovereign_wing_fl` (`armorGroup: 0`, aims): `(-58, 18)` (`-14_848, 4_608` Fx) — 16-dir `v8b_s10_wfl` (`replaces: 'v8b_s10_wing_fl'`)
    - `boss_s10_crimson_sovereign_wing_fr` (`armorGroup: 0`, aims): `(58, 18)` (`14_848, 4_608` Fx) — 16-dir `v8b_s10_wfr` (`replaces: 'v8b_s10_wing_fr'`)
    - `boss_s10_crimson_sovereign_wing_rl` (`armorGroup: 0`, aims): `(-54, -20)` (`-13_824, -5_120` Fx) — 16-dir `v8b_s10_wrl` (`replaces: 'v8b_s10_wing_rl'`)
    - `boss_s10_crimson_sovereign_wing_rr` (`armorGroup: 0`, aims): `(54, -20)` (`13_824, -5_120` Fx) — 16-dir `v8b_s10_wrr` (`replaces: 'v8b_s10_wing_rr'`)
  - Phase 2 (`activeFromPhase: 1`):
    - `boss_s10_crimson_sovereign_pylon_l` (`armorGroup: 0`, fixed): `(-28, 6)` (`-7_168, 1_536` Fx) — `v8b_s10_pylon_l` (`wreckedSpriteId: 'v8b_s10_pylon_wreck_l'`)
    - `boss_s10_crimson_sovereign_pylon_r` (`armorGroup: 0`, fixed): `(28, 6)` (`7_168, 1_536` Fx) — `v8b_s10_pylon_r` (`wreckedSpriteId: 'v8b_s10_pylon_wreck_r'`)
  - Phase 3 (`activeFromPhase: 2`):
    - `boss_s10_crimson_sovereign_core` (`role: 'core'`, `armorGroup: 0`): `(0, 0)` (`0, 0` Fx) — `v8b_s10_core_{locked,bay,exposed}` + shutters `v8b_s10_shutter_{l,r}`
- **Required Sprites:** `v8b_s10_hull`, `v8b_s10_dmg_{1,2,3}`, `v8b_s10_wreck`, `v8b_s10_shadow`, outer wing sweep frames `v8b_s10_wing_l_{0..3}` / `v8b_s10_wing_r_{0..3}`, 4 × 16-dir wing batteries, `v8b_s10_pylon_{l,r}`, `v8b_s10_pylon_wreck_{l,r}`, `v8b_s10_turret_wreck_{0,1}`, `v8b_s10_core_{locked,bay,exposed}`, `v8b_s10_shutter_{l,r}`, thruster/afterburner/contrail/smoke/fire FX frames!
- **Gameplay HP:** `31,200 HP` raw (`14,400` core + 4 × `2,200` wing batteries + 2 × `4,000` pylons), `bombDamageCapSub = 109_200`, `bossHpMultBps = 6_800` → `21,216 HP` eff.

---

## 3. Locked Contracts for Core Terrain Fields & Stage Tiles (S1 Runway + S7–S10)

Every stage tileset MUST satisfy:
- `≤ 48` palette colors, **0 forbidden bullet-band colors**, OKLab bullet separation `ΔE (×100) ≥ 12` across all 5 vision paths (`raw`, `deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`).
- `≤ 10%` worst checkerboard dither per tile.
- Decoded stage RAM `≤ 2 MB` (`STAGE_TILE_RAM_CAP`).
- 100% water/solid agreement between the analytic `BiomeTerrainField.sampleSurface` and rendered tile water codes on every sampled checkpoint & spawn corridor.
- Byte-identical rebuild via `node tools/tilegen/stage/build.mjs <stage> --check`.
- Each landmark pack (`assets/sprites/core_s{7,8,9,10}-landmarks/`): schema v1, `pixelScale: 1`, `silhouette: false`, `≥ 4` sprites, `≤ 16` opaque colors per sprite, 0 forbidden magenta, 0 hazard yellow (`h ∈ [40, 62], s > 0.6, v > 0.7`), sprite IDs prefixed `v8p_lm_cs{7,8,9,10}_` and NEVER containing `hangar|bunker|depot|battery`, unified 45° SE hard cast shadow `#0b0d1a @ alpha 150`.

### 3.1 Core S1 Airbase Runway Addition (`core_s1`)
- Keep `Sector1TerrainField` water/solid truth 100% UNCHANGED (`west river` stays strictly `x ≤ 37.5 px`).
- In `tools/tilegen/stage/configs/core_s1.mjs`, add an opening `airbase_runway` overlay/body chunk for `seg 0` (covering `localY = 0..480 px`, i.e., `30` rows): concrete airbase tarmac apron & central military runway at `x ∈ [92, 178] px` with threshold zebra stripes, dashed centerline, blast pad, and clean transition into the golden supply road north of the runway threshold!

### 3.2 Sector 7 — `sec_7_volcanic_caldera` (`Sector7VolcanoField`, `core_s7`, `v8p_lm_cs7_`)
- **Theme:** Sunlit obsidian-basalt volcanic caldera with twin glowing lava/magma flank rivers & central geothermal bridgework.
- **Elastic-Invariant Spawn-Safe X-Corridors (LOCKED):**
  - Dual side `'slag'` magma channels strictly in `x ∈ [0, 38]` and `x ∈ [232, 270] px` across ALL segments.
  - Central basalt plateau (`'rock'`/`'deck'` solid land) strictly dry in `x ∈ [44, 226] px` across ALL segments (`xFracBps 1_700..8_300` — ALL ground spawns stay inside `[44, 226] px`, `moveSpeedFx: 0` or strictly inside safe bands).
  - Bridges: `slag_gantry` bridges spanning the side magma channels at `x = 19` and `x = 251` (strictly outside `[44, 226]`).
  - Segments `1, 3, 5` are `elastic_transit` (air-only).

### 3.3 Sector 8 — `sec_8_tempest_trench` (`Sector8TempestField`, `core_s8`, `v8p_lm_cs8_`)
- **Theme:** Stormy dark slate-teal ocean trench with weathered steel sea-fortress rig platforms on the flanks & stormy animated waves.
- **Elastic-Invariant Spawn-Safe X-Corridors (LOCKED):**
  - Open `'water'` shipping lane strictly in `x ∈ [80, 190] px` across ALL segments (`xFracBps 3_300..6_700` = `89..181 px` — ALL `surface: 'sea'` gunboats, destroyers, sea convoys, heavy cruisers spawn here!).
  - Transition-anchored steel sea-fortress islands/rigs (`'deck'` solid land) on segments `0, 2, 4, 6` at `left x ∈ [16, 70] px` and `right x ∈ [200, 254] px` for `localY ∈ [+24, +960] px` past segment start (`xFracBps 1_100..2_100` = `30..57 px` and `7_900..8_900` = `213..240 px` — ALL `surface: 'land'` coastal batteries, depots, hangars spawn here!).
  - Segments `1, 3, 5` are `elastic_transit` (air-only, open ocean).

### 3.4 Sector 9 — `sec_9_iron_bastion` (`Sector9BastionField`, `core_s9`, `v8p_lm_cs9_`)
- **Theme:** High-altitude fortified industrial bastion complex with 3 armored steel rail arteries and deep abyssal chasm trenches on both outer edges.
- **Elastic-Invariant Spawn-Safe X-Corridors (LOCKED):**
  - Dual outer `'water'` (chasm/moat) abyssal trenches strictly in `x ∈ [0, 34]` and `x ∈ [236, 270] px` across ALL segments.
  - 3 continuous vertical steel `'rail'` tracks at `x = 68, 135, 202 px` (`[60..76], [127..143], [194..210]`, `xFracBps = 2_519, 5_000, 7_481`).
  - Solid bastion concrete/steel deck strictly in `x ∈ [40, 230] px` across ALL segments (`xFracBps 1_700..8_300` — ALL non-rail ground spawns stay here!).
  - Segments `1, 3, 5` are `elastic_transit` (air-only).

### 3.5 Sector 10 — `sec_10_apex_overlord` (`Sector10ApexField`, `core_s10`, `v8p_lm_cs10_`)
- **Theme:** Upper-stratosphere twilight indigo-gold cloud sea rising onto the colossal crimson-and-steel flying **Sovereign Flagship** armored superstructure deck!
- **Elastic-Invariant Spawn-Safe X-Corridors (LOCKED — mirrors `Sector6SkyField` structure with distinct twilight stratosphere & crimson-gold flagship deck palette):**
  - Segments `0, 1` and `6, 7`: `'cloud_abyss'` (open stratosphere cloud sea — ZERO ground spawns!).
  - Segments `2, 3, 4, 5`: colossal flying flagship `'deck'` strictly spanning `x ∈ [28, 242] px` (`S10_DECK_MIN_X = 28, S10_DECK_MAX_X = 242`; ALL S10 ground spawns happen on `seg 2` & `seg 4` strictly inside `x ∈ [48, 222] px` = `xFracBps 1_800..8_200`, `atTick >= 60` on `seg 2`, `moveSpeedFx: 0`).
  - Segments `1, 3, 5` are `elastic_transit` (air-only).

---

## 4. Refit Schedule, Par Builds & Analytic TTK Proof

| Sector | ID | Act | Stage HP | Boss Effective HP | Post-Boss Refit | Zeppelin Drop | Entering Par Build (Lv / OH / Mod) |
|---|---|---|---:|---:|---|---|---|
| S1 | `sec_1_emerald_foothills` | I | `0.50×` | 6,800 (`×1.00`) | `['overhaul']` | `retrofit_crate` (deferred) | Lv 3 / 0 / 0 |
| S2 | `sec_2_azure_armada` | I | `0.65×` | 9,776 (`×0.94`) | `['module']` | `medal_cache` | Lv 4 / 1 / 1 |
| S3 | `sec_3_foundry_rail` | II | `0.80×` | 13,104 (`×0.91`) | `['overhaul']` | `medal_cache` | Lv 5 / 1 / 2 |
| S4 | `sec_4_scorched_dune` | II | `0.95×` | 14,256 (`×0.88`) | `['module']` | `retrofit_crate` (deferred) | Lv 5 / 2 / 2 |
| S5 | `sec_5_frostbound_perimeter` | III | `1.10×` | 16,932 (`×0.83`) | `['overhaul']` | `medal_cache` | Lv 6 / 2 / 4 |
| S6 | `sec_6_sky_citadel` | III | `1.25×` | 18,600 (`×0.75`) | `['module']` | `retrofit_crate` (deferred) | Lv 6 / 3 / 4 |
| S7 | `sec_7_volcanic_caldera` | IV | `1.32×` | 19,536 (`×0.74`) | `['overhaul']` | `medal_cache` | Lv 6 / 3 / 6 |
| S8 | `sec_8_tempest_trench` | IV | `1.38×` | 20,160 (`×0.72`) | `['module']` | `retrofit_crate` (deferred) | Lv 6 / 4 / 6 |
| S9 | `sec_9_iron_bastion` | V | `1.44×` | 20,720 (`×0.70`) | `['overhaul']` | `medal_cache` | Lv 6 / 4 / 6 |
| S10 | `sec_10_apex_overlord` | V | `1.50×` | 21,216 (`×0.68`) | `[]` (Victory!) | `medal_cache` | Lv 6 / 5 / 6 |

- Totals: **5 Overhauls**, **8 Modules (4 post-boss + 4 crates; 4 on T4–T5)**, **9 Refit pauses** (exact parity with Classic 10-stage cadence!).
- Every single Core S1–S10 analytic TTK cell lands strictly inside `(12, 70) s`.

---

## 5. Verification Plan

1. **Astra #1 Acceptance:** All 4 `buildCoreS{7,8,9,10}Boss.ts` build deterministically (byte-identical on re-run); all 4 packs pass full art-bible audit (schema v1, `pixelScale: 1`, `≤ 24` opaque colors, 0 forbidden magenta, 0 orphans, `darkEdge ∈ [0.45, 0.75]`, top-left light bias); all 4 `src/render/bossVisualsCore/s{7..10}*.ts` compile cleanly under `pnpm typecheck`; all 4 `64×40` boss dossiers pass palette & size audit.
2. **Astra #2 Acceptance:** All 4 `buildCoreS{7,8,9,10}Landmarks.ts` build cleanly; `node tools/tilegen/stage/build.mjs core_s1 --check` and `core_s{7..10} --check` print `identical` ×3; all 5 palettes pass `≤ 48` colors, 0 forbidden magenta, OKLab `ΔE ≥ 12` across all 5 vision paths, `≤ 10%` dither, RAM `≤ 2 MB`, and 100% water/solid parity across all spawn corridors.
3. **Integrator Verification (on integrated HEAD):**
   - `pnpm freeze:sim -- --write --reason "Expand Core campaign to 10 sectors (S7-S10), add Core S1 takeoff intro, fix Classic S1 opening enemy timing, tune S1 Colossus boss"`
   - `pnpm sim:probe` on S1, S2, S7–S10 + Classic S1
   - `pnpm build` + `PLAYWRIGHT_PORT=4195 pnpm gfx:capture` of Core S1 takeoff, Classic S1 takeoff, Core S7–S10 stages & bosses (visual inspection via `read_file`)
   - `PLAYWRIGHT_PORT=4196 pnpm verify:v1` (boundaries, typecheck, full Vitest, production build, Playwright smoke)
   - `PLAYWRIGHT_PORT=4197 pnpm exec playwright test tests/e2e/v07.spec.ts tests/e2e/v08.spec.ts tests/e2e/avCabinet.spec.ts --project=chromium`
