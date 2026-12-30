# Core Campaign 10-Sector Quality Overhaul Plan (Post-Council Audit)

**Context:** A 6-agent review council (`2× claude-opus-5-5 xhigh`, `2× gemini-4-neon xhigh`, `2× gpt-6.3-astra high`) audited `main` (`c9f6ba0`) across Level Design & Balance, Stage Visuals & Landmarks, Track L Boss Art & Rigs, FM-Rock Music & Refit Audio, and Cross-Layer Cohesion. Every domain flagged concrete P0/P1 defects vs. Sectors 1–6 standards.

## Council Diagnosis Summary

1. **Gameplay & Balance (Opus #1, Astra #1, Astra #2):**
   - Continuous average-bot campaign clear rate dropped from `20/20` at S6 to **`0/20` at S10**.
   - **S9 Aegis Monolith** rear turrets `(±44, -22)` sit directly behind armored cores `(±34, 0)`, blocking narrow-stream weapons (Flamer/Shrike) and causing 120s boss timeouts.
   - **S10 Apex Overlord** copies 94% of S6's stage structure and Otakebi's boss loop while stacking extreme Aegis Ace density (`73–76%` of spawns) and overlapping boss hazards (wind + mortar + rotating beams + radial bursts).
   - **S7–S10 stages** repeat S6's exact segment durations (`1350/1350/1440/1260`) and centered `t=700` mini-bosses with single-enemy homogeneity (`57–76%`).
   - **S7 shutters & S8 catapults** disappear before Phase 2; **S1 Colossus** rear turrets are shielded by front turrets, keeping S1 slower than S2 on 4/5 weapons.
   - **UI/Progression parity:** Attract/launch strings still advertise 6 sectors; fresh S6 clears still unlock Threat instead of S10 (legacy grandfathering only); boss/sector banners disagree on S7/S8/S9/S10 names and phases.

2. **Stage Terrains, Palettes, Landmarks & Atmosphere (Neon #1, Astra #2):**
   - **P0 Campaign-only S8 terrain failure:** `ChunkTerrainField.observeTimeline` anchors `segmentIndex === 0` at `Math.min(0, scroll)` instead of sector-start scroll, floating all S8 opening coastal defenses over open ocean in campaign play; opening rig ends at Y960 before tick-770 defenses (`Y1130`).
   - **S7 lava** is 5.3× hotter / 15× more glaring than S3 (`avgLum=0.298`, `48.6%` hot orange-yellow), washing out Flamer/fireballs; `slag_gantry` spans lack abutments; Voronoi rock pavers & binary 45° craters look artificial.
   - **S9 Iron Bastion** has only 250 unique tiles (vs. 1,612 in S3), repetitive 96px checkerboards, and copy-pasted S3 `'slag'`/`'ember'` biome wiring contradicting its blue-black moats.
   - **S10 clouds** reach `23.9%` bright pixels (`>0.65` lum), washing out bullets; lacks `bossBackdropTint`, shader cloud drift/shadows, and asymmetric deck landmarks (`engine_farm` is landmark-free).
   - **S1 runway** has a modulo-hash speckle bug (`hash(a >> 1, b, 37)`), severed stone-wall stubs, and bare east apron.
   - **Atmosphere & landmarks:** S7–S10 lack `regionalAir` weather/plumes and S8 `seaLight` swells; each sector only has 6 tiny primitive landmarks.

3. **Track L Boss Sprites, Rigs, Damage & Dossiers (Opus #2, Astra #2):**
   - **S10 turrets** render as gold 3-pronged "gloved hands"; S7–S9 turrets are bleached near-white steel (`1.93–2.12×` hull luminance).
   - **All 4 bosses share one generic wreck & pimple damage stamp** (`breakUp` erases livery to charcoal with a `y%11` zigzag; `dmg_1..3` stamps are tiny identical circles).
   - **Missing living rig craft:** 0 lamps, 0 soot, 0 debris/scorch; S7/S8/S9 ignore `phaseIndex`; S8 lacks hull wake/bow splash/storm arcs; S9 lacks thick animated plasma tether & sliding pod rails; S10 lacks unfolding pylons, falling crown piece, overdrive heat lines, and uses module-level mutable state.
   - **Spatial/visual bugs:** 6 south-facing rear guns visually aim at the player; S9 sliding pod wrecks/fire snap back 16 px; S10 hull (`18.9k` px) is smaller than S1 (`23.7k` px); dossiers use wrong frame bg/grid/margins/colors.

4. **FM-Rock Music & Refit Bay (Neon #2, Astra #2):**
   - Outright chord clashes (S9 intro bar 2 `C#` over `D`; S7 `scaleNote` tritone bass corruption with 81 clash steps; S10 intro bar 2 `E5` vs `Bb–D–F` looping in Refit; Sovereign intro held-pad clashes).
   - `BGM_BOSS_SOVEREIGN` clones Otakebi's channels & kit verbatim, reuses S10's exact A-roots in the same key (D minor) and S2's B-roots, and is eclipsed by `BGM_BOSS_ACT`.
   - S7–S10 all collapse into 18–20 bar 4/4 `Intro + 8A + 8B` loops (`22–25s` over `135s` stages) with `76–81%` straight 8th-note lead wandering, 0 rests, and recycled drum kits; S7/S9 Refit loops go silent for 3 beats then slam 4 anvils.

## Locked Cross-Track Contracts

### Canonical Display Names
- **S7:** `Volcanic Caldera` · **`S-7 CALDERA BEHEMOTH`** (`boss_s7_magma_behemoth`)
- **S8:** `Tempest Trench` · **`S-8 TEMPEST SUPERCARRIER`** (`boss_s8_storm_kraken`)
- **S9:** `Iron Bastion` · **`S-9 AEGIS MONOLITH`** (`boss_s9_aegis_monolith`)
- **S10:** `Apex Overlord` · **`S-10 CRIMSON SOVEREIGN`** (`boss_s10_crimson_sovereign`)

### Locked S9 Boss Socket Coordinates (`src/content/bosses.ts` ↔ `tools/spritegen/units/bossS9/` ↔ `src/render/bossVisualsCore/s9AegisMonolith.ts`)
- `boss_s9_aegis_monolith_core_l`: `(-6_912, 0)` (`-27, 0` px), `r = 3_072` (`12` px)
- `boss_s9_aegis_monolith_core_r`: `(+6_912, 0)` (`+27, 0` px), `r = 3_072` (`12` px)
- `boss_s9_aegis_monolith_pod_fl`: `(-11_264, +3_584)` (`-44, +14` px), `r = 2_560` (`10` px), `slideOffsetXFx: -2_048` (`-8` px outward)
- `boss_s9_aegis_monolith_pod_fr`: `(+11_264, +3_584)` (`+44, +14` px), `r = 2_560` (`10` px), `slideOffsetXFx: +2_048` (`+8` px outward)
- `boss_s9_aegis_monolith_turret_rl`: `(-13_824, -4_608)` (`-54, -18` px), `r = 2_816` (`11` px), `aimsAtPlayer: false`
- `boss_s9_aegis_monolith_turret_rr`: `(+13_824, -4_608)` (`+54, -18` px), `r = 2_816` (`11` px), `aimsAtPlayer: false`

### Locked S7, S8, S10 Boss Socket Coordinates
- S7, S8, S10 retain their exact existing hardpoint `offsetXFx`/`offsetYFx` coordinates in `src/content/bosses.ts`, with `aimsAtPlayer: false` enforced on S8 `turret_rl`/`turret_rr` and S10 `wing_rl`/`wing_rr`.
- S10 hull expands to `234×172` (`≥ 26,000` opaque px — largest boss in the game) while keeping boss horizontal patrol excursion within `±54 px` (`x ∈ [81..189]`) so outer turrets stay cleanly inside the `270 px` playfield.

## Parallel Implementation Tracks (`neon.high` Worktrees)

- **Track A (Gameplay, Level Design, Bosses, Balance & UI Parity):** `src/content/sectors/sector{1,7,8,9,10}.ts`, `src/content/bosses.ts`, `src/content/draftSchedule.ts`, `src/content/strings.en.ts`, `src/content/profileAccess.ts`, `src/platform/storageV4.ts`, `src/ui/overlays/{WeaponSelectOverlay,V8TitleStage}.tsx`.
- **Track B (Stage Terrains, Palettes, Landmarks, Living World & Banners):** `assets/palettes/core_s{7..10}.json`, `tools/tilegen/stage/configs/core_s{1,7..10}.mjs`, `tools/spritegen/buildCoreS{1,7..10}Landmarks.ts`, `assets/tiles/core_s{1,7..10}/*`, `assets/maps/core_s{1,7..10}.json`, `assets/sprites/core_s{1,7..10}-landmarks/*`, `src/render/terrain/{sector7Volcano,sector8Tempest,sector9Bastion,sector10Apex}.ts`, `src/render/terrain/stageTiles/seaLight.ts`, `src/render/{biomes,regionalAir,arcadeBanners}.ts`, `tests/render/coreStageTiles.test.ts`.
- **Track C (Track L Boss Sprites, Bespoke Rigs, Wrecks, Dossiers & Art Bible Tests):** `tools/spritegen/units/bossS{7..10}/*`, `tools/spritegen/buildCoreS{7..10}Boss.ts`, `tools/spritegen/buildCoreBossDossiers7to10.ts`, `assets/sprites/core-s{7..10}-boss/*`, `assets/ui/bosses/*`, `src/render/bossVisualsCore/s{7..10}*.ts`, `tests/render/coreS7toS10BossArtBible.test.ts`.
- **Track D (FM-Rock OST Overhaul, Refit Bay & Audio Regression Suite):** `src/audio/patches.ts`, `src/audio/tracks/sector{7..10}.ts`, `src/audio/tracks/bosses.ts`, `src/audio/refitScore.ts`, `src/audio/tracks/registry.ts`, `tests/audio/{audioEngine,refitScore}.test.ts`.
- **Coordinator Integration (Post-Merge):** Wire `src/render/renderer.ts` hooks (Core sector scroll-origin handoff into `ChunkTerrainField`, S10 shader cloud drift/shadows, S8 `dreadnoughtWake`, per-socket co-op aim + S9 sliding-pod last-live wreck/fire coordinates), reconcile `assets/sprites/packs.json`, re-freeze `CONTENT_HASH` & sim goldens, capture fresh rendered visuals across all stages & bosses, audit visually, run full `pnpm verify:v1` + E2E + continuous campaign probes, and ship.
