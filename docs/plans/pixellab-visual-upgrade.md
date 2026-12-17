# PixelLab Visual Upgrade Plan — Waves 1–3

- **Base SHA:** `bbd0a5017db08ba7347576da0fc5cd9f5ceb47d8` (`main`)
- **Date:** 2026-12-17
- **Starting PixelLab Balance:** `3,863.9 / 10,011` subscription generations (`Tier 3: Pixel Architect`, resets **Jan 9**); `$10.00` USD credit (**must remain untouched at `$10.00`**).
- **Usable Budget:** `3,810` generations (`53.9`-gen floor, enforcing `MIN_LEFT = 50` and `usage.type === 'generations'` on every API call).
- **Locked Decisions Preserved:** `D-001`, `D-002`, `D-037`, `D-038`, `D-039`, `D-040`, `D-041`, `D-044`, `D-047`, `D-048`, `D-065`, `D-079`, `D-081`, `D-083`.
- **Verified API Rates (`tools/artgen/pixellab.mjs`):**
  - `/generate-image-v2` (Pro, async multi-candidate batch, exact `1×` size, `target_palette`, optional `no_background`): `10` gens/call.
  - `/create-tileset` (Pro, 16-tile `16×16` Wang corner transition set): `15` gens/call.
  - `/create-image-pixen` (sync single image): `1` gen/call.
  - Unpinned endpoints (`/create-8-direction-object`, `/rotate`, `/animate-with-text-v3`, `/inpaint-v3`, `/create-tiles-pro`): benchmarked with a single probe call before scaling.

## Shared Contracts & Art-Bible Rules (All Lanes)

1. **Credentials & Billing Safety:** Never read, print, log, or commit `.env.local`. Import `generateCached`, `getBalance`, `pngFileToApiImage` from `tools/artgen/pixellab.mjs`. Every lane tracks its own `rawDir` (under gitignored `agents/pixellab-upgrade/<lane>/`), asserts its own hard lane cap before every call, checks `bal.subscription.generations >= job.cost + 50`, and throws immediately if any usage record has `type !== 'generations'`.
2. **Deterministic Two-Mode Scripts:** Every new generator script supports:
   - `--generate`: runs cached PixelLab API calls into `agents/pixellab-upgrade/<lane>/` (respecting lane budget cap), builds a 2×/4× candidate contact sheet PNG for visual inspection.
   - default / `--build`: reads ONLY curated, cleaned `1×` committed source PNGs from `assets/.../sources/` (or `assets/tiles/sources/`) and deterministically writes the committed sheet/manifest/tileset/kit without needing the PixelLab API or raw cache.
   - `--check` (or `node tools/tilegen/stage/build.mjs <stage> --check`): verifies byte-identical deterministic output.
3. **Mandatory Visual Inspection:** Every lane inspects candidate contact sheets and final built sheets/stage previews with `read_file` before finalizing selections (never blindly pick `raw_0.png`).
4. **Landmark & Sprite Contracts:**
   - Schema `v1`, `pixelScale: 1`, `silhouette: false`, `anchorX: 0`, `anchorY: 0`, `layer: 'L0_Terrain'` (for landmarks).
   - `<= 16` opaque unique colors per landmark sprite (`<= 24` for boss parts), zero forbidden magenta (`H ∈ [280°, 340°], S > 0.55, V > 0.55`), zero hazard yellow (`H ∈ [40°, 62°], S > 0.60, V > 0.70`) on decorative landmarks.
   - Landmark IDs must **never** match `/hangar|bunker|depot|battery/`.
   - Preserve every existing sprite ID in every modified landmark pack so existing references never break; add new IDs alongside them.
   - Unified 45° SE hard cast shadow (`#0b0d1a`, alpha `150`) via `tools/artgen/landmarkShadow.mjs` and top-left key-light selective outline via `tools/artgen/clean.mjs` (target dark-edge fraction `0.45–0.75`).
   - Clean `1×` selected PNGs committed under each pack's `sources/` directory (matching `assets/sprites/core_s10-landmarks/sources/`).
5. **Terrain Contracts:** `<= 48` authored colors per stage, `<= 10%` checkerboard dither per `16×16` tile, `<= 2 MiB` decoded stage tile RAM, `100%` water/solid agreement, byte-identical `node tools/tilegen/stage/build.mjs <stage> --check`.
6. **Worktree Dependencies:** If `node_modules` is absent in a worktree, run `pnpm install --frozen-lockfile --offline` first (~0.5 s).
7. **No Direct Edits to Shared Files by Lanes:** See shared-file matrix below. Run owning tests to confirm **only** pinned SHA-256 hashes (or `packs.json` / `seaLandmarks` if adding new IDs) fail; report exact new SHA-256 hashes and manifest deltas in the handoff.

## Coordinator-Owned Shared Files

The Coordinator exclusively edits/regenerates:
- `assets/sprites/packs.json` (via `node tools/spritegen/genStagePacks.mjs`)
- `src/content/enemyHitGeometry.ts` (via `node tools/simsize/enemyHitGeometry.mjs` only if enemy sprite geometry changes)
- `tests/render/coreStageTiles.test.ts` (pinned SHA-256 hashes)
- `tests/render/stageTiles.test.ts` (pinned SHA-256 hashes & `seaLandmarks` additions)
- `tests/render/artBible.test.ts` / `tests/render/coreS*BossArtBible.test.ts` (via `pnpm freeze:art` or manual update after reviewing)
- `tests/render/v07Baselines.test.ts` / `tests/render/bulletContrast.test.ts` (run only; never loosen gates)
- `tests/sim/v07Freeze.test.ts` (should remain unchanged — zero sim edits planned)
- `docs/plans/pixellab-visual-upgrade.md` (integration records)
- `src/content/registry.ts`, `src/render/renderer.ts` (only if a wave requires wiring)

---

## Wave 1 — Core S1–S5 Landmarks, High-Impact Terrain/Arenas & 16-Dir Probe (`1,300` gens cap)

| Lane | Scope | Hard Cap (gens) | Owned Paths |
| --- | --- | ---: | --- |
| **W1A** | `P1-S1` + `P4-S1`: Rebuild 9 + add 3 `core_s1` landmarks (`46–68 px`); `2` Wang sets (`grass↔tarmac_apron`, `grass↔dirt_road`) + `4` `64×64` tarmac/boss-deck plates; rebuild `core_s1` (`boss_deck` & `airbase_runway`) | `280` (`190+90`) | `tools/artgen/pixellab_w1a_core_s1.mjs`, `assets/sprites/core_s1-landmarks/**`, `assets/tiles/core_s1/**`, `assets/tiles/sources/pl_core_s1_*.png`, `assets/maps/core_s1.json`, `tools/tilegen/stage/configs/core_s1.mjs` |
| **W1B** | `P1-S3` + `P1-S4`: `core_s3` (rebuild 4 Track-L/small + add 6 = 10 generated, `46–64 px`); `core_s4` (keep 6 existing + replace `dune_wreck` + add 5 = 6 generated, preserve `oasis_well` `V <= 0.40`); rebuild both stages | `240` (`160+80`) | `tools/artgen/pixellab_w1b_core_s3_s4.mjs`, `assets/sprites/core_s3-landmarks/**`, `assets/tiles/core_s3/**`, `assets/maps/core_s3.json`, `tools/tilegen/stage/configs/core_s3.mjs`, `assets/sprites/core_s4-landmarks/**`, `assets/tiles/core_s4/**`, `assets/maps/core_s4.json`, `tools/tilegen/stage/configs/core_s4.mjs` |
| **W1C** | `P1-S5` + `P4-S2/C8/C6`: `core_s5` (replace 5 tiny + add 5 = 10); `core_s2` & `classic_s8` sea set-pieces (**no waves** per L6: 8 varied atolls/sea-stacks/reefs + 4 half-sunken wrecks/flak platforms = 12, break `seg1_atoll` mirror); `classic_s6` 3 `64×64` rock/scree patches (`pl_classic_s6_rock_*.png`, keep `nb3_classic_desert_rock.png` untouched) | `370` (`250+120`) | `tools/artgen/pixellab_w1c_s5_sea_c6.mjs`, `assets/sprites/core_s5-landmarks/**`, `assets/tiles/core_s5/**`, `assets/maps/core_s5.json`, `tools/tilegen/stage/configs/core_s5.mjs`, `assets/sprites/core_s2-landmarks/**`, `assets/tiles/core_s2/**`, `assets/maps/core_s2.json`, `tools/tilegen/stage/configs/core_s2.mjs`, `assets/sprites/classic_s8-landmarks/**`, `assets/tiles/classic_s8/**`, `assets/maps/classic_s8.json`, `tools/tilegen/stage/configs/classic_s8.mjs`, `assets/tiles/sources/pl_classic_s6_rock_*.png`, `assets/tiles/classic_s6/**`, `assets/maps/classic_s6.json`, `tools/tilegen/stage/configs/classic_s6.mjs` |
| **W1D** | `P4-S7`: `core_s7` Volcanic Caldera terrain + `pressure_vault` boss arena rescue (`4` Wang sets + `6` `64×64` patches + `4` craters + `4` arena plates). **Preserve all exported helpers** (`hardCoast`, `mod`, `textureOf`, `bays`, `chunksForSegments`) imported by `core_s8/s9/s10.mjs`. Preserve S7 lava luminance discipline (`outer-14% avgLum <= 0.16, bright(>0.65) <= 1.5%, hotOrange <= 14%`). | `260` (`200+60`) | `tools/artgen/pixellab_w1d_core_s7.mjs`, `assets/tiles/sources/pl_core_s7_*.png`, `assets/tiles/core_s7/**`, `assets/maps/core_s7.json`, `tools/tilegen/stage/configs/core_s7.mjs` |
| **W1E** | `P10`: Hard-capped gated R&D probe on `v8s_aegis_ace` (`c-small`) + `v8l_light_tank_hull` (`s2-ground`). Read-only on `assets/`. Measure exact costs of `/create-8-direction-object` and `/rotate`; emit PASS/FAIL verdict. | `150` (hard cap) | `tools/artgen/probe_w1e_16dir.mjs`, `docs/plans/pixellab-p10-probe-verdict.md` |

## Wave 2 — Core S1–S5 Boss Rig v2 Parts & Core S7–S9 Landmarks (`940` gens cap)

Dispatched after Wave 1 merges and passes verification on `main`.
- **W2A (`360` gens: `180+180`):** Core S1 (`6` parts), S2 (`4` parts), S3 (`8` parts) bespoke Boss Rig v2 parts & wrecks + wire into `buildCoreS{1,2,3}Boss.ts` and `s1Colossus.ts` / `coreS2Fortress.ts` / `s3FoundryEngine.ts`.
- **W2B (`220` gens: `110+110`):** Core S4 (`5` parts), S5 (`6` parts) bespoke Boss Rig v2 parts & wrecks + wire into `buildCoreS{4,5}Boss.ts` and `s4Leviathan.ts` / `s5CryoCarrier.ts`.
- **W2C (`360` gens: `240+120`):** Replace `19` Track-L landmarks in Core S7 (`4`), S8 (`8`), S9 (`7`) + `3` extra S7 volcanic + `2` extra S10 trench landmarks (`24` total); rebuild `core_s7..s10` maps/tilesets.

## Wave 3 — Dossiers, Remaining Terrain, Static Decals & UI Icons (`1,430` gens cap + reserve)

Dispatched after Wave 2 merges and passes verification (exact budget adjusted from live balance & `P10` verdict).
- **W3A (`300` gens: `200+100`):** `P5` — 20 native-`1×` (`56×32`) Boss Recon dossiers wrapped in existing `64×40` frame (including updated S1–S6 Boss Rig v2 silhouettes).
- **W3B (`340` gens: `250+90`):** `P6` — `classic_s2` (2 Wang + 3 apron), `classic_s6` (4 landmarks + 2 sand patches), `core_s9` (1 Wang + 3 patches + 2 arena stamps), `core_s10` (3 reactor-trench patches), `core_s8` (1 Wang + 2 trench/oil-slick patches).
- **W3C (`300` gens: `200+100`):** `P7` — Static VFX decals (`8` craters, `6` scorches/oil slicks, `6` cumulus clouds) + inspect/fix `v8_fx_exp_lg_5.png` brightness dip if clean.
- **W3D (`290` gens: `210+80`):** `P8` — `6` Boss Trophy Boon emblems + `15` Rank-III Capstone icons (`24×24`); wire trophy icons into `DraftPickerOverlay.tsx`.
- **W3E (`200` gens: `150+50`, or redirected if P10 passes):** `P9` — `15` Rank-II Overhaul icons, or promoted `c-small`/`s2-small` multi-dir upgrade if `P10` passes.

## Integration Record

### Wave 1 (2026-12-17)
- **Dispatch base:** `0ee20528a10877c1d77ee70eedf63eed20f87f1e`.
- **Merged branches (clean 5-way octopus, zero conflicts, zero path overlap):**
  - `pl-w1a-core-s1` @ `0af800aa` — `215 / 280` gens (Core S1: 12 PixelLab landmarks `1,019 → 3,326 px²` avg, 2 Wang sets, 4 `64×64` boss_deck/apron plates).
  - `pl-w1b-core-s3-s4` @ `204b757c` — `220 / 240` gens (Core S3: 12 PixelLab foundry landmarks `1,275 → 2,236 px²`; Core S4: 6 preserved + 6 PixelLab `1,655 → 2,012 px²`).
  - `pl-w1c-s5-sea-c6` @ `98c8dc3d` — `355 / 370` gens (Core S5: 13 landmarks `1,366 → 2,333 px²`; Core S2: 18 landmarks + asymmetric `seg1_atoll`; Classic S8: 16 landmarks + 6 `seaLandmarks`; Classic S6: 3 `64×64` seamless rock patches).
  - `pl-w1d-core-s7` @ `de864e78` — `215 / 260` gens (Core S7: 4 Wang sets, 6 `64×64` patches, 4 craters, 4 `pressure_vault` boss-arena plates; shared helpers preserved byte-compatibly; lava luminance `0.118–0.127 <= 0.16`, `0.00%` bright).
  - `pl-w1e-p10-probe` @ `83e310d0` — `74 / 150` gens (**VERDICT: FAIL** on multi-dir rotation — PixelLab lacks 90° ortho view enum and 16-dir endpoint; see `docs/plans/pixellab-p10-probe-verdict.md`. Wave 3 `W3E` stays on `P9` Rank-II Overhaul icons + reserve).
- **PixelLab Spend:** **`1,079 / 1,300` gens** (`221` under cap, `0` non-generation charges, USD credit **`$10.00` untouched**). Live remaining balance: **`2,784.9 / 10,011`**.
- **Pricing discovery:** `/generate-image-v2` billed `15` gens/call on many `>32 px` / `>64 px` / `no_background` canvases (not flat `10`). Wave 2 & 3 scripts must budget conservatively (`estCost = 15` for `>32 px` calls) and enforce actual ledger `usage.generations`.
- **Shared-file updates:** Re-pinned SHA-256 hashes in `tests/render/coreStageTiles.test.ts` (S1/S2/S3/S4/S5/S7), `tests/render/stageTiles.test.ts` (C6/C8 + 6 `classic_s8` `seaLandmarks`), `tests/render/kitClassicS8.test.ts`. `node tools/spritegen/genStagePacks.mjs --check` confirmed `packs.json` already up to date.
- **Verification:** 13 render/tile/contrast/VRAM Vitest suites: **13/13 passed, 380/380 tests** (exit `0`, 40.7 s). `PLAYWRIGHT_PORT=4912 pnpm verify:fast` on `422f7fe2`: **38/38 fast test files, 768/768 tests**, boundaries, typecheck, build, bundle check, Chromium smoke `1/1` (exit `0`, 31 s).

### Wave 2 (2026-12-17)
- **Dispatch base:** `422f7fe20e3c12117d5cc76a3c106d8c1cd03689` (all 3 lanes on Claude Opus 5.5; combined cap raised `940 → 1,100` to cover `15`-gen `/generate-image-v2` buckets using Wave 1 savings).
- **Merged branches (clean 3-way octopus, zero conflicts, zero path overlap):**
  - `pl-w2a-boss-s1-s3` @ `238b4215` — `230 / 420` gens (`20×10 + 2×15`, incl. 10g conservative entry for 1 job lost on restart). 18 native-`1×` Boss Rig v2 parts & wrecks (S1: brass/ram plows + tender; S2: stern pontoon + sheared bulkhead + bow torpedo doors; S3: slag/rail/crane cars + live/snapped couplers); `nb3_sources/` untouched; machine colors `27 / 31 / 30` (`<= 32`).
  - `pl-w2b-boss-s4-s5` @ `46975491` — `110 / 260` gens (`11×10`, zero retries). 11 native-`1×` Boss Rig v2 parts & wrecks (S4: Hammer ram prow, Harpoon twin-lance prow, submerged dorsal fin; S5: frost mirror intact/cracked/wreck, Cryo-Pump intact/active/wreck); `nb3_sources/` untouched; machine colors `24 / 28` (`<= 32`, unchanged).
  - `pl-w2c-s7-s10-landmarks` @ `46870fcb` — `320 / 420` gens (`14×10 + 12×15`, 2 rerolls). Replaced 19 procedural Track-L landmarks (S7: 4, S8: 8, S9: 7) + added 5 new (`obsidian_pylon`, `ash_collector`, `magma_turbine` in S7; `coolant_conduit`, `telemetry_spire` in S10); all NB3 sprites/sources and shared `buildCoreS7Landmarks.ts` / `core_s7.mjs` exports preserved; max widths S8 `43 px`, S9 `42 px` (new). Kept original S8–S10 `tileset.png` bytes (`0` pixel diff vs Node v26 rebuild).
- **PixelLab Spend:** **`660 / 1,100` gens** (`440` under cap, `0` non-generation charges, USD credit **`$10.00` untouched**; cumulative W1+W2 = **`1,739` gens**). Live remaining balance: **`2,124.9 / 10,011`** (exact `660.0` delta).
- **Shared-file updates:** Re-pinned `core-s{1..5}-boss` via `pnpm freeze:art -- --pack <id> --write`; updated `tests/render/bossRigCompositor.test.ts` lines 1548–1549 (`v8b_cs2_wreck` → `v8b_cs2_stern`); updated S7–S10 `mapJson`/`lmPng`/`lmManifest` hashes in `tests/render/coreStageTiles.test.ts`. `genStagePacks.mjs --check`, `enemyHitGeometry.mjs --check`, and `apply_nb3_boss.mjs core-s{1..5}-boss --check` all passed.
- **Verification:** 12 render/boss/tile/contrast Vitest suites: **12/12 passed, 232/232 tests** (exit `0`, 38.6 s). `PLAYWRIGHT_PORT=4913 pnpm verify:fast`: **38/38 fast test files, 768/768 tests**, boundaries, typecheck, build, bundle check, Chromium smoke `1/1` (exit `0`).

### Wave 3 (2026-12-17 / 2026-12-18)
- **Dispatch base:** `e6d6900b8e87e4c84e6923f40b6e8992408b6d66` (all 5 lanes on Claude Opus 5.5; combined hard cap `1,870` gens out of `2,124.9` remaining).
- **Merged branches (clean 5-way octopus, zero conflicts, zero path overlap, 169 files):**
  - `pl-w3a-dossiers` @ `17ec8bc1` — `340 / 400` gens (`34×10`). All 20 native-`1×` Boss Recon dossiers (`64×40` scope frame, `pl_sources/*.png`, `dossiers.manifest.json`); added `--only=<section>` to `build_r2_presentation.mjs` (bezels & debrief endings untouched) and rewired `buildCoreBossDossiers7to10.ts` offline (eliminating pre-existing `pocketHalfWPx` crash). Coordinator re-curated `boss_s4_twin_leviathan` (`#0 → #34`, Hammer/Harpoon prows visible) and `boss_s10_crimson_sovereign` (`#7 → #11`, winged silhouette, `gold=6.3%`, `15` cols) from W3A's existing cache for `0` extra gens.
  - `pl-w3b-terrain-polish` @ `710bc756` — `265 / 460` gens (`19×10 + 5×15`, incl. 4 Pro Wang sets). Polished `classic_s2` (`1011→914` tiles, `34` cols), `classic_s6` (`1750→1729` tiles, `2,075,234 / 2,097,152` B RAM, `48` cols, `0.0%` dither, +4 new landmarks `rock_arch`, `temple_ruin`, `palm_grove`, `hoodoos` = 11 total), `core_s8` (`1401→1547` tiles, `43` cols), `core_s9` (`1278→1227` tiles, `43` cols, +2 `last_redoubt` arena plates), `core_s10` (`1556→1588` tiles, `46` cols); 100% water/solid agreement; Wave 1 & Wave 2 assets preserved.
  - `pl-w3c-static-vfx` @ `407e6657` — `125 / 400` gens (`8×10 + 3×15`). 20 native-`1×` static decals (8 craters `12/20/28/40 × 2`, 3 water oil slicks, 3 napalm scorches, 6 cumulus clouds `64×48`) compiled to compact offline `src/render/sprites/bakery/plDecalsData.ts` (`11,579` B), plus `0`-gen brightness-dip fix on `assets/vfx/nb3_sources/v8_fx_exp_lg_5.png` (fire px `233→654`, energy `56→248`) and rebuilt `nb3ExplosionsData.ts`.
  - `pl-w3d-trophy-capstone-icons` @ `10e27bf2` — `250 / 350` gens (`25×10`). 6 `16×16` Boss Trophy Boon emblems (`trophy_*.png`, `trophies.manifest.json`, `build_trophy_icons.mjs`, wired into `refitIcons.ts` & `DraftPickerOverlay.tsx` with `COOP_TROPHY_LABEL_MAX_ITEMS = 3` so 2P pane heads keep zero scroll & full plane name room at `1280×720`) + 15 bespoke `24×24` Rank-III Capstone inner icons (`family_*_r3.png`, `wpn_flame` zero-blue verified).
  - `pl-w3e-rank2-icons` @ `5da8821d` — `240 / 260` gens (`24×10`). 15 bespoke `24×24` Rank-II Overhaul inner icons (`family_*_r2.png`, `89.4%–100%` distinct from R1, `wpn_flame` zero-blue verified).
- **PixelLab Spend:** **`1,220 / 1,870` gens** (`650` under cap, `0` non-generation charges, USD credit **`$10.00` untouched**).
  - **Grand Total (Waves 1–3, 13/13 lanes):** **`2,959` gens** (`1,079 + 660 + 1,220`; exact `3,863.9 → 904.9` delta). Live ending balance: **`904.9 / 10,011`** subscription generations; USD credit **`$10.00` untouched**.
- **Shared-file updates:** Wired optional `family_<id>_r{2,3}.png` rank-override sources into `tools/uiart/build_overhaul_icons.mjs` and rebuilt all 45 `overhaul_wu_*.png` + `overhauls.manifest.json` (`--check` OK: `45` unique sources + `45` unique `28×28` icons); updated stage/landmark pins in `tests/render/stageTiles.test.ts` (`classic_s2`, `classic_s6`), `tests/render/kitClassicS6.test.ts` (`7→11` IDs + hashes), `tests/render/coreStageTiles.test.ts` (`core_s8..s10`); bumped Core sprite counts `49→55` / `667→671` / `716→726` in `tests/render/paletteBakery.test.ts` and `tests/render/v07Baselines.test.ts`. All 10 builder/pack `--check` scripts passed.
