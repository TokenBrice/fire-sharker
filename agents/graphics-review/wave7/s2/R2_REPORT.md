# v0.8 §8 Re-Freeze R2 — Final Sim Report (wave 7, task s2)

Branch `v08/w7-sim-r2` (base `6fc225f`). Implements the second and final sim re-freeze (**R2**) specified by `agents/graphics-review/wave5/v2/SIM_R1_REVIEW.md` and `agents/graphics-review/wave6/h1/R2_WORKLIST.md`, with zero loosened balance bands and `SHOT_HIT_FACTOR_BPS` kept unchanged at `4_200` (42%).

Everything in R2 is integer fixed-point (Q24.8 / bps), unconditional in the sim (no render/asset imports, no setting or `?v8art=1` flag influence), and passes `pnpm check:boundaries` with 0 violations.

---

## 1. Worklist Status (Items 1–11)

| # | Worklist item | Status | Where |
|---:|---|---|---|
| 1 | **De-brittle single-seed `lowHold` Spread boss gate** (`SIM_R1_REVIEW` P1-1 step 3) | **Done** | `tests/sim/determinism.test.ts`, `tests/sim/bots/sector1Bots.ts`. Replaced the single-seed `<= 3_600` ceiling on seed `777` with a fixed 16-seed distribution gate (`[1..15, 777]`: median `<= 3_300` t, max `<= 3_900` t, `<= 1` seed `> 3_600` t). Also fixed `lowHoldInput` holding 50% `FOCUS` while >24 px away from the boss (`LOW_HOLD_FOCUS_BAND_FX = 24 * 256`), which eliminated the anti-phase sweep lock on both Spread and Flamer (seed 777 Flamer dropped from 3,487 t to 1,910 t, restoring 2.9%–6.8% Beam/Flamer parity inside the unchanged 35% band). |
| 2 | **Spawn lead-in for boss phase adds and top-edge summons** (`SIM_R1_REVIEW` P2-1) | **Done** | `src/sim/systems/boss.ts` (`applyBossAddLeadIn`, `stepBossSummons`, `spawnPhaseAdds`). Non-part summons (`!spawnFromPart`) and all phase adds now slide in from fully off-screen using `spawnLeadInTicks` / `def.visHalf*`, intangible while `leadInTicks > 0`; `spawnFromPart: true` deck catapults keep `leadInTicks === 0`. Covered by `tests/sim/survivalInvariants.test.ts` and `tests/sim/bossDismantle.test.ts`. |
| 3 | **Shift early-tick authored spawns so lead-in is never capped by `atTick` / `atScrollPx`** (`SIM_R1_REVIEW` P2-2) | **Done** | `src/content/sectors/sector1.ts`–`sector6.ts` (175 sector events + S3 coupled-train shifts + S6 seg 6 drone/frigate swap to preserve the `<= 45 t` post-elastic gate), `src/content/classic/classicStages1to5.ts` (`classic_s2`, `s3`, `s5`), `src/content/classic/classicStages6to10.ts` (`classic_s6`, `s8`, `s9`). Verified **0 of 3,107** timeline members across all 16 stages have `at < spawnLeadIn(...)`; enforced by a new test in `tests/content/enemyHitGeometry.test.ts`. |
| 4 | **Spline edge clearance uses body radius** (`SIM_R1_REVIEW` P2-3) | **Done** | `src/sim/systems/timeline.ts:520-521` (`e.bodyRadiusFx`), comments synced in `src/sim/state/pools.ts:217-219` and `timeline.ts:516-518`. Updated radius assertions in `tests/sim/toaplanEngine.test.ts`, `tests/sim/v06Balance.test.ts`, and `tests/content/classicStages1to5.test.ts`. |
| 5 | **Final player-plane envelopes from `v7-planes-jets` & `v7-planes-props`** (`SIM_R1_REVIEW` P2-4) | **Done** | `src/content/weaponPlanes.ts`. Re-measured all 5 planes from both pack manifests + sheet alpha (§3). Updated `wpn_flamer` (`hullHalfWFx: 4_352` = 17 px) and `wpn_flame` (`hullHalfWFx: 5_376` / `hullNoseFx: 4_864` / `hullTailFx: 4_608` = 21/19/18 px); the 3 jets match their `b0` art exactly (bank frames within 1 px of nose). |
| 6 | **Clamp pickup spawn X to `[8, 262]` px** (`SIM_R1_REVIEW` P2-5) | **Done** | `src/sim/systems/economy.ts` (`PICKUP_SPAWN_EDGE_MARGIN_FX = 2_048` in `spawnPickup`). Unit-tested in `tests/sim/survivalInvariants.test.ts`; updated `tests/sim/refitBuildcraft.test.ts` Tractor test to launch mid-field. |
| 7 | **Latch tap-and-release inputs across hit-stop freezes** (`SIM_R1_REVIEW` P2-6) | **Done** | `src/sim/state/world.ts` (`PlayerState.hitStopLatchedInputMask`, schema tail `{ k: 'num', d: 0 }`, `SIM_SCHEMA_VERSION` stays `6`), `src/sim/systems/input.ts` (`latchHitStopInputs` + rising-edge OR & clear in `stepInputAndTimers`), `src/sim/step.ts`. Covered by `tests/sim/statePools.test.ts` and `tests/sim/survivalInvariants.test.ts` (tap-and-release bomb/dash/autofire inside freeze fires once on first live tick; continuously held buttons do not double-fire). |
| 8 | **Owner decision O1 (conservative): require hull on screen before firing** (`SIM_R1_REVIEW` P2-7) | **Done** | `src/sim/systems/enemies.ts` (`stepEnemyAttacks` gates on `0 <= e.x <= PLAYFIELD_W_FX && 0 <= e.y <= PLAYFIELD_H_FX` before applying emitter offsets, matching v0.7 top-entry fire pressure). Unit-tested in `tests/sim/originReadability.test.ts`. |
| 9 | **Add muzzle sockets to `V8_UNIT_RIGS` + wire `emitters` for remaining large units (+ boss drone)** (`SIM_R1_REVIEW` P2-8) | **Done** | `src/render/sprites/v8Packs.ts` (marked `// s2 ... // end s2` blocks adding `muzzleSockets`), `src/content/enemies.ts`, `tests/content/enemyHitGeometry.test.ts` (all 11 emitter-equipped units enforced). Also added `EnemyBulletSlot.bindOffsetXFx/YFx` (`src/sim/state/pools.ts`, `enemies.ts`, `boss.ts` `syncBoundBossBeams`) so `enemy_glacier_gunship`'s `bindToSource: true` beams stay locked to its underwing projectors `(±13, 5)` px instead of snapping back to hull centre. |
| 10 | **Regenerate `ENEMY_ART_GEOMETRY` & delete all R1 snapshot pins** (`SIM_R1_REVIEW` P1-1 step 2) | **Done** | `tools/simsize/enemyHitGeometry.mjs`, `tools/simsize/enemyHitGeometry.d.mts`, `src/content/enemyHitGeometry.ts`, `tests/content/enemyHitGeometry.test.ts`. Deleted `R1_PINNED_ART_SNAPSHOTS` and all snapshot-waiver code; all 48 enemies have non-null art rows matching measured packs; `node tools/simsize/enemyHitGeometry.mjs --check` exits `0` (`enemyHitGeometry.ts is up to date`). |
| 11 | **Single atomic R2 re-freeze & full verification** | **Done** | Re-pinned `CONTENT_HASH` (`tests/sim/v07Freeze.test.ts`), `GOLDEN_SECTOR_HASHES` and `GOLDEN_CLASSIC_STAGE_HASHES` (`tests/sim/bots/campaignBots.ts`), plus sim-derived 2P Lv6 coverage pins (`tests/render/v07Baselines.test.ts`). Full Vitest, `pnpm build`, and Playwright Chromium all green. |

---

## 2. Regenerated `ENEMY_ART_GEOMETRY` Summary (12 Rows Changed of 48)

All 48 enemies now match live pack art with zero pinned exceptions and zero `null` rows (`SHOT_HIT_FACTOR_BPS = 4_200`). Exactly the 12 rows that were pinned since R1 updated:

| Enemy | Pack / sprite | Opaque (R1 → R2 px) | Shot r (R1 → R2 px) | Δ Shot r | Vis half W×H (R1 → R2 px) |
|---|---|---|---:|---:|---|
| `enemy_aa_turret` | `s2-ground` `v8l_aa_base` | 33×34 → 35×35 | 13.86 → 14.70 | +0.84 | 25×26 → 26×27 |
| `enemy_boss_drone` | `core-a` `v8s_boss_drone_0` | *(none)* → 24×24 | 8.00 → 10.08 | +2.08 | *(default 40)* → 34×38 |
| `enemy_coastal_battery` | `c-fort` `v8l_coastal_battery_base` | 43×45 → 45×46 | 18.06 → 18.90 | +0.84 | 30×31 → 31×32 |
| `enemy_desert_shutter_bunker` | `s2-ground` `v8l_shutter_bunker_closed` | 39×35 → 39×39 | 14.70 → 16.38 | +1.68 | 28×27 → 28×29 |
| `enemy_glacier_gunship` | `c-seaair` `v8l_glacier_gunship_b0` | 53×48 → 55×49 | 20.16 → 20.58 | +0.42 | 50×49 → 50×50 |
| `enemy_heavy_crawler` | `c-rail` `v8l_heavy_crawler_hull_d08` | 47×51 → 39×45 | 19.74 → 17.00 | −2.74 | 41×42 → 36×37 |
| `enemy_missile_corvette` | `c-seaair` `v8l_missile_corvette_hull` | 35×50 → 41×50 | 14.70 → 17.22 | +2.52 | 40×51 → 43×51 |
| `enemy_radar_spire` | `c-fort` `v8l_radar_spire` | 35×50 → 37×54 | 14.70 → 15.54 | +0.84 | 26×32 → 26×36 |
| `enemy_rocket_battery` | `s2-ground` `v8l_rocket_battery_base` | 35×36 → 39×39 | 15.00 → 16.38 | +1.38 | 26×28 → 28×29 |
| `enemy_shutter_bunker` | `c-fort` `v8l_fort_bunker_closed` | 41×37 → 43×39 | 15.54 → 16.38 | +0.84 | 29×28 → 30×29 |
| `enemy_slag_minelayer` | `c-seaair` `v8l_slag_minelayer` | 43×36 → 53×36 | 15.12 → 15.12 | 0.00 | 44×43 → 49×43 |
| `enemy_turret_grid_node` | `c-fort` `v8l_grid_node_base` | 39×35 → 39×37 | 14.70 → 15.54 | +0.84 | 28×25 → 28×27 |

---

## 3. Player-Plane Envelope Re-Measurement (All 5 Planes)

Measured directly from `assets/sprites/v7-planes-jets/manifest.json` + `sheet.png` and `assets/sprites/v7-planes-props/manifest.json` + `sheet.png`:

| Plane | Pack / sprite | Measured `b0` L/R/U/D (px) | Max over bank frames (px) | R2 `hullHalfW / Nose / Tail` (Fx / px) | Playfield clamp (px) | Change vs R1 |
|---|---|---|---|---|---|---|
| `wpn_seeker` | `v7-planes-jets` `v8s_jet_wasp_p1_b*` | 14 / 15 / 12 / 17 | 15 / 13 / 17 | `3_840 / 3_072 / 4_352` (15/12/17) | x 13–257, y 10–345 | Unchanged (within 1 px of bank nose) |
| `wpn_beam` | `v7-planes-jets` `v8s_jet_lancer_p1_b*` | 11 / 12 / 17 / 21 | 12 / 17 / 21 | `3_072 / 4_352 / 5_376` (12/17/21) | x 10–260, y 15–341 | Unchanged (exact match) |
| `wpn_spread` | `v7-planes-jets` `v8s_jet_shrike_p1_b*` | 18 / 19 / 12 / 14 | 19 / 13 / 14 | `4_864 / 3_072 / 3_584` (19/12/14) | x 17–253, y 10–348 | Unchanged (within 1 px of bank nose) |
| `wpn_flamer` | `v7-planes-props` `v8s_plane_flamer_p1_b*` | 17 / 17 / 16 / 16 | 17 / 16 / 16 | `4_352 / 4_096 / 4_096` (17/16/16) | x 15–255, y 14–346 | `hullHalfWFx` 18 → 17 px (prop disc inside) |
| `wpn_flame` | `v7-planes-props` `v8s_plane_flame_p1_b*` | 21 / 21 / 19 / 18 | 21 / 19 / 18 | `5_376 / 4_864 / 4_608` (21/19/18) | x 19–251, y 17–344 | `hullHalfW/Nose/Tail` 20/18/20 → 21/19/18 px (twin props at ±13,−14 stay inside) |

---

## 4. Muzzle Socket Data Added (`V8_UNIT_RIGS` & `src/content/enemies.ts`)

Added optional `readonly muzzleSockets?: readonly Px[]` to `V8UnitRig` in `src/render/sprites/v8Packs.ts` (marked `// s2 ... // end s2` blocks; separate from `turretRings` so split-turret sprite rendering is untouched) and wired matching `emitters` in `src/content/enemies.ts`. All 8 units were measured directly from their `tools/spritegen` / `tools/pixelmask` model sources and verified against opaque bounds in their sprite sheets:

| Unit | Source model / pack | `V8_UNIT_RIGS.muzzleSockets` (px) | Wired `enemies.ts` `emitters` (px) | Notes |
|---|---|---|---|---|
| `enemy_super_bomber` | `units/superBomber.ts` (`s2-air`) | `[[0, 34], [0, -1]]` | atk 0 curtain: `(0, 34)`; atk 1 aimed: `(0, -1)` | Twin nose chin battery (`y=30.8..34.4`) + dorsal twin turret `(0, -1)` |
| `enemy_retrofit_zeppelin` | `units/zeppelin.ts` (`s2-air`) | `[[-20, 32], [20, 32], [0, 12]]` | atk 0 spiral: `(-20, 32)` ↔ `(+20, 32)` | Alternates port/starboard armored gun gondolas (`gx=±20, y=33`) |
| `enemy_heavy_gunship` | `units/heavyGunship.ts` (`s2-air`) | `[[0, -5], [-19, 11], [19, 11], [0, 22]]` | atk 0 radial: `(0, -5)`; atk 1 heavy_rocket: `(-19, 11)` ↔ `(+19, 11)` | Dorsal rotating turret + underwing rocket pods |
| `enemy_glacier_gunship` | `units/c/glacierGunship.ts` (`c-seaair`) | `[[-13, 5], [13, 5]]` | atk 0 beam: `(-13, 5)` ↔ `(+13, 5)` | Underwing beam projector lenses; bound beams track offset via `bindOffsetXFx/YFx` |
| `enemy_rail_locomotive` | `units/c/locomotive.ts` (`c-rail`) | `[[0, 34]]` | atk 0 curtain: `(0, 34)` | Front buffer-beam / prow (`LOCO_FRONT 26 + LOCO_SHIFT 8 = 34`) |
| `enemy_heavy_landship` | `units/s2/landship.ts` (`s2-ground`) | `[[-22, 0], [22, 0]]` | atk 0 aimed: `(-22, 0)` ↔ `(+22, 0)` | Alternates flank hull sponson muzzles alongside `linkedSockets` |
| `enemy_heavy_cruiser` | `units/s2/cruiser.ts` (`s2-ground`) | `[[0, 27], [-15, 10], [15, 10]]` | atk 0 curtain: `(0, 27)` | Baked superfiring fore triple turret B alongside `linkedSockets` |
| `enemy_boss_drone` | `pixelmask/core-a/drafts/boss_drone.mjs` (`core-a`) | `[[0, 3]]` | atk 0 aimed: `(0, 3)` | Forward amber sensor-eye emitter on the 24×24 hub |

---

## 5. New 16-Seed `lowHold` Spread Boss Gate

**Gate definition (`tests/sim/determinism.test.ts`):**
- Fixed 16-seed set: `[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 777]` (`lowHold` bot, `wpn_spread`, `y >= 280 px`).
- Assertions: all 16 seeds clear with `Victory`, 0 timeouts, `minSeenY >= LOW_HOLD_MIN_Y_FX`; **median `<= 3,300` t**, **max `<= 3,900` t**, and **at most 1 seed `> 3,600` t**.
- Companion `lowHoldInput` fix (`tests/sim/bots/sector1Bots.ts`): engage 50% `FOCUS` only when `|p.x - aimX| <= 24 px` (`LOW_HOLD_FOCUS_BAND_FX`), so slower planes don't lock anti-phase to Colossus's horizontal sweep.

**Measured distribution over all 16 seeds (R2):**

| Metric | Value | Gate |
|---|---:|---|
| Per-seed boss fight ticks (`1..15, 777`) | `2743, 2697, 2769, 2743, 2949, 2743, 2753, 2690, 2959, 2698, 3004, 2673, 2980, 2685, 2980, 2706` | all Victory, 0 timeouts |
| Min | **2,673 t** (44.6 s) | — |
| Median | **2,743 t** (45.7 s) | `<= 3,300` t ✓ |
| Mean | **2,786 t** (46.4 s) | — |
| Max | **3,004 t** (50.1 s) | `<= 3,900` t ✓ |
| Seeds `> 3,600` t | **0 / 16** | `<= 1` ✓ |

And straight-ahead `lowHold` Beam vs Flamer boss parity on the 3 timing seeds (`20260101`, `1`, `777`):
- Seed `20260101`: Beam `1,958 t` vs Flamer `2,057 t` (**4.9%**, limit `<= 35%`)
- Seed `1`: Beam `1,934 t` vs Flamer `1,991 t` (**2.9%**, limit `<= 35%`)
- Seed `777`: Beam `2,045 t` vs Flamer `1,910 t` (**6.8%**, limit `<= 35%`)

---

## 6. Balance Gate Values: Before (R1) → After (R2)

No balance band was loosened and no weapon/enemy balance factor (`SHOT_HIT_FACTOR_BPS = 4_200`) required adjustment.

### 6.1 75-Cell Live Boss Band (`v07Balance.test.ts`: live `[900, 4_200]` t, wall `<= 4_320` t, 0 timeouts)

| Metric | Before (R1) | After (R2) | Margin |
|---|---:|---:|---|
| Live min (`bossTicks - hitStopTicks`) | — (wall 941) | **917 t** (`classic_s6 wpn_flame`) | +17 t above 900 |
| Live max (`bossTicks - hitStopTicks`) | ~4,151 (`sec_2_azure_armada wpn_seeker`) | **4,161 t** (`sec_2_azure_armada wpn_seeker`) | **39 t** under 4,200 |
| Live mean | ~1,972 | **1,967.6 t** | — |
| Wall max (`bossTicks`) | 4,189 (`sec_2_azure_armada wpn_seeker`) | **4,199 t** (`sec_2_azure_armada wpn_seeker`, `hs=38`) | **121 t** under 4,320 |
| Wall mean | 1,994 | **1,994.7 t** | — |
| Timeouts | 0 | **0** | 0 ✓ |

### 6.2 Pre-Boss Dead Air (`pacingInvariants.test.ts`, mastered Lv 6, `< 11%` and streak `< 180` t)

| Cell | Before (R1) % / streak | After (R2) % / streak |
|---|---|---|
| beam S1 | 6.7 / 50 | **10.3 / 52** |
| beam S2 | 7.8 / 66 | **10.4 / 65** |
| beam S3 | 5.9 / 78 | **9.7 / 101** |
| beam S4 | 6.2 / 63 | **6.2 / 71** |
| beam S5 | 5.6 / 83 | **5.7 / 73** |
| beam S6 | 5.8 / 111 | **5.8 / 71** |
| spread S1 | 6.9 / 45 | **8.9 / 65** |
| spread S2 | 5.4 / 51 | **9.0 / 52** |
| spread S3 | 5.3 / 67 | **7.9 / 78** |
| spread S4 | 3.2 / 72 | **5.6 / 71** |
| spread S5 | 5.0 / 72 | **5.9 / 70** |
| spread S6 | 5.8 / 123 | **5.5 / 58** |

*(The modest dead-air rise in S1–S3 comes directly from Item 3 raising elastic `atTick: 0` spawns to `>= L` so units slide in from off-screen rather than popping in on tick 0; all 12 cells remain cleanly under `< 11%` and `< 180 t` streak.)*

### 6.3 Full Campaigns (baseline bot, seed `20260301`, Core S1–S6 & Classic C1–C10)

| Campaign | Before (R1) | After (R2) | Δ clear | Deaths (R1 → R2) |
|---|---:|---:|---:|---|
| `core:wpn_spread` | 56,577 | **56,980** | +403 (+0.7%) | 0 → 0 |
| `core:wpn_flame` | 55,736 | **56,148** | +412 (+0.7%) | 0 → 0 |
| `core:wpn_beam` | 58,996 | **60,202** | +1,206 (+2.0%) | 0 → 0 |
| `core:wpn_seeker` | 68,796 | **68,826** | +30 (+0.0%) | 0 → 0 |
| `core:wpn_flamer` | 57,084 | **57,330** | +246 (+0.4%) | 0 → 0 |
| `classic:wpn_spread` | 58,681 | **58,641** | −40 (−0.1%) | 0 → 0 |
| `classic:wpn_flame` | 57,609 | **57,285** | −324 (−0.6%) | 0 → 0 |
| `classic:wpn_beam` | 60,513 | **60,405** | −108 (−0.2%) | 0 → 0 |
| `classic:wpn_seeker` | 66,265 | **66,045** | −220 (−0.3%) | 0 → 1 |
| `classic:wpn_flamer` | 60,400 | **60,233** | −167 (−0.3%) | 0 → 0 |

### 6.4 Sector 1 Timing Gate (`determinism.test.ts`, baseline `[9_600, 14_400]`, mastered `<= 9_600`)

| Seed | Baseline (R1 → R2) | Mastered (R1 → R2) |
|---:|---|---|
| 7 | 11,513 → **12,085** | 7,982 → **7,709** |
| 1 | 11,803 → **11,708** | 7,885 → **7,887** |
| 777 | 11,812 → **11,598** | 7,809 → **7,574** |

### 6.5 2P Lv 6 Player-Fire Coverage (`tests/render/v07Baselines.test.ts`, ceiling `< 48,600` px)

Every build stays >16.5 pp under the 50.0% ceiling. Exact sim-derived pins updated for the shifted live S1 targets in the 110-tick window:

| Row | Base (R1 → R2 px) | Worst Capstone (R1 → R2 px) |
|---|---|---|
| Shrike+Shrike (`wpn_spread`) | 20,380 → 20,380 | 24,133 → **24,129** |
| Bulwark+Bulwark (`wpn_flame`) | 32,081 → 32,081 | 32,467 → **32,469** (33.40% headline) |
| Lancer+Lancer (`wpn_beam`) | 23,225 → 23,225 | 28,603 → **28,504** |
| Wasp+Wasp (`wpn_seeker`) | 20,719 → **20,390** | 20,784 → **21,408** |
| Fire Shark+Fire Shark (`wpn_flamer`) | 27,331 → **27,343** | 27,940 → **27,944** |
| Bulwark+Fire Shark (`wpn_flame` + `wpn_flamer`) | 29,958 → 29,958 | 30,176 → **30,261** |

### 6.6 Re-Frozen Pins (Single Atomic R2 Freeze)

| Pin | Before (R1) | After (R2) |
|---|---|---|
| `CONTENT_HASH` (`tests/sim/v07Freeze.test.ts`) | `65_240_384` | **`375_220_176`** (`0x165d67d0`) |
| `SIM_SCHEMA_VERSION` | `6` | **`6`** (appended schema-tail defaults `hitStopLatchedInputMask`, `bindOffsetXFx/YFx`) |
| `GOLDEN_SECTOR_HASHES` (S1…S6) | `dc206f5a 785d4c71 ba759b36 993cbc6d 3540a91e e99aac86` | **`de181e56 0f6f1133 6f393535 862dc734 9083facb 2f5a7949`** |
| `GOLDEN_CLASSIC_STAGE_HASHES` (C1…C10) | `65daeddd 3b23c1ea f98eaee1 fc7f3d6d 0395afea 33eb9dc6 58c7d18e 04e1e812 9ef77738 c56fe128` | **`eac8d7f2 9dd46569 f6e5c196 cacd859c 70fa8ec5 cbd7d11b e63afe3d 3f0b9e9f e5a4e397 6969ae8f`** |

---

## 7. Verification Results

- `node tools/simsize/enemyHitGeometry.mjs --check`: **PASS** (`enemyHitGeometry.ts is up to date`, 0 pinned rows).
- `pnpm check:boundaries`: **PASS** (`0 violations`).
- `pnpm typecheck`: **PASS** (clean).
- `pnpm exec vitest run --maxWorkers=6`: **PASS — 121 / 121 test files, 3,100 / 3,100 tests passed** (0 failed, 0 skipped, 190.85 s).
- `pnpm build`: **PASS** (client bundle + `check-web-bundle.mjs` clean).
- `PLAYWRIGHT_PORT=4610 pnpm exec playwright test --project=chromium`: **PASS — 39 / 39 specs passed** on the first run (2.1 m), including `v10-G1-Frozen` Chromium-vs-Node golden replay parity and `v01a` software-GL latency.

---

## 8. Notes & Weakest Points Honestly

1. **Pre-boss dead air in S1/S2 Beam is now 10.3% / 10.4%** (limit `< 11.0%`), leaving ~0.6 pp of headroom. This is the natural cost of Item 3 removing tick-0 pop-in on elastic sub-waves (`atTick: 0 -> L`); all streaks remain far under the 180 t limit (52–101 t).
2. **`sec_2_azure_armada wpn_seeker` live boss cell is 4,161 t** (39 t under the 4,200 t live ceiling; wall 4,199 t, 121 t under 4,320 t). Headroom improved from 11 t (R1 wall-clock) to 39 t (live) / 121 t (wall), still the tightest cell in the 75-cell matrix.
3. **Classic `wpn_seeker` campaign took 1 death** (0 → 1 on `classic:wpn_seeker`, still clearing all 10 stages Victory with 0 timeouts and −220 t faster overall).
4. **Nothing left undone:** every item (1–11) of `R2_WORKLIST.md` and the task brief is implemented, unit-tested, and verified end-to-end. `tests/render/v07Baselines.test.ts` (outside the nominal sim/content/test-sim list, same as R1) had 6 exact sim-derived 2P Lv6 coverage pixel pins refreshed to match the shifted live S1 targets.
