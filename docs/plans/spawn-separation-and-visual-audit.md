# Spawn Separation Fix & 20-Stage / 20-Boss Visual Audit Plan

- **Base SHA:** `bb4056c6688d17ef175d2d1ae1485b8c88e45f72` (`main`)
- **Date:** 2026-12-24
- **Parallel-Session Boundary:** A sibling session owns the 5th/6th aircraft rework (`weaponPlanes.ts`, `weapons.ts`, `overhauls/`, `weaponUpgrades.ts`, `doctrineKits.ts`, `planeHulls.ts`, `storageV4.ts`, `WeaponSelectOverlay.tsx`, `src/sim/systems/weapons/**`). This plan makes **zero edits** to any player-aircraft or Refit-catalog files.
- **Locked Decisions Preserved:** `D-001`, `D-002`, `D-004`, `D-012`, `D-017`, `D-037`, `D-040`, `D-043`, `D-045`, `D-047`, `D-048`, `D-050`, `D-054`, `D-078`, `D-079`, `D-082`, `D-083`, `D-084`, `D-088`, `D-096`.

---

## 1. Diagnosis Summary (Baseline @ `bb4056c6`)

A Threat 5 live-sim sweep across all 20 stages (Core S1–S10 over seeds covering all elastic variants + co-op; Classic C1–C10 solo + co-op) found **114 target stacked-enemy violations** (113 in the initial sweep plus 1 pre-existing Core S5 seg4 hover stack discovered during integration) plus **5 boss catapult multi-add launches** (`src/sim/systems/boss.ts` `spawnFromPart`, which placed `count: 2` only `2_048 Fx = 8 px` apart on S2, S4, S5, S7, S8) and 1 boss escort overlap (`boss_s6_otakebi` Phase 2 Ace/Blimp):

| Stage | Target Violations | Primary Stacking Causes |
| --- | ---: | --- |
| `sec_1_emerald_foothills` | 6 | Seg4 `hover_then_leave` stacking (`corvette + gunship` 221t, `zeppelin + gunship` 181t); Seg6 ground overlaps (`hangar + infantry`, `aa_turret + heavy_tank`, `fuel_depot + heavy_tank`); Seg6 `super_bomber + corvette`. |
| `sec_2_azure_armada` | 3 | Seg0/Seg3 `destroyer + gunboat` `sea_drift` overlaps; Seg0 `torpedo_bomber` `dive_hook_left/right` overlap. |
| `sec_3_foundry_rail` | 2 | Seg0 `slag_minelayer` tight `sweep_right_low` spacing (185t); Seg3 co-op `foundry_interceptor` `sweep_right_wave` spacing (124t). |
| `sec_4_scorched_dune` | 3 | Seg4 `zeppelin + heavy_gunship` hover stack (102t); Seg2/Seg6 `dune_skimmer` + `mirage_ace` spline merges. |
| `sec_5_frostbound_perimeter` | 1 | Seg4 `retrofit_zeppelin + heavy_gunship` hover stack (`xFracBps: 5_000`) discovered in full elastic/co-op sweep. |
| `sec_6_sky_citadel` | 10 | Seg0/Seg1 `super_bomber + sky_frigate` fused on `bomber_cruise_sweep` (660t / 387t) & twin `sky_frigate` (630t) + crossing `red_blimp` & `citadel_rail_drone`; Seg2 `destructible_hangar + citadel_flak_turret` (357t); Seg4 `zeppelin + sky_frigate` hover stack. |
| `sec_7_volcanic_caldera` | 9 | Seg2/Seg4/Seg6 `slag_burrower` stacked on `slag_valve` / `caldera_phalanx` / sibling burrower (349–358t) + `ignis_drill` collisions; Seg0/Seg2 `pyro_cluster_pod` stacked on `red_blimp` / `zeppelin`. |
| `sec_8_tempest_trench` | 4 | Seg0/Seg2/Seg4 `storm_buoy + abyssal_sub` `sea_drift` overlaps (184–230t); Seg6 `hydro_carrier + abyssal_sub`. |
| `sec_9_iron_bastion` | 13 | Seg4 `blast_door_l + searchlight_tower` (352t); Seg5 `bastille_drone` tight `pincer_dive_right` (252t); Seg0/Seg2/Seg6 `rail_hound` riding through `rail_mortar_wagon` & `ironwake` train cars; air spline overlaps. |
| `sec_10_apex_overlord` | 42 | Center-lane (`x≈135`) pileup across `custom:2/5/7/12/13` splines + `hover_then_leave` (`red_blimp`, `zeppelin`, `aegis_warden`), plus tight `prism_relay` / `warden_shield` / `royal_guard` wave spacing. |
| `classic_s1` | 1 | `classic_heavy_tank` (`rail`) passing through `light_tank` (`scroll_ground`). |
| `classic_s2` | 1 | `retrofit_zeppelin + red_blimp` hovering stacked at `y=80`. |
| `classic_s3..s5` | 0 | Clean in baseline. |
| `classic_s6..s10` | 19 | `torpedo_bomber` pairs (`spacingTicks: 20` on `0.5×` speed `carrier_launch_left/right` = 12.5 px apart for 414t across C6–C10); C10 `sky_frigate + super_bomber` on `bomber_pause_broadside` (687t); C6/C9 `sweep_left_low` scouts; C7/C8/C10 `ace_loop_cw + s_curve_right` & C8 `heavy_gunship + red_blimp`. |

---

## 2. Spawn Separation Invariant (Acceptance Bar)

Checked across Threat 5 solo (Core seeds `1..8`, Classic seed `7`) and co-op (seed `7`), on-screen (`x ∈ [0, 270]`, `y ∈ [0, 360]`), for every pair of independent same-layer enemies (`bossPartId === null && parentEnemyUid <= 0`), exempting coupled articulated train/drill segments (`enemy_ignis_drill_*` with each other; `enemy_ironwake_*` with each other):

- Radius threshold:
  - Air layer: `thresh = min(26, max(14, 0.65 * (shotHitR_A + shotHitR_B)))` px
  - Ground/Sea layer: `thresh = min(22, max(12, 0.60 * (shotHitR_A + shotHitR_B)))` px
- **Same-path / co-moving pair** (`path + splinePathKey` identical):
  - **0 pairs** with `dist < thresh` for `>= 20` ticks OR `dist < 10 px` for `>= 10` ticks.
- **Cross-path pair** (different `path` or `splinePathKey`):
  - **0 pairs** with `dist < thresh` for `>= 40` ticks OR `dist < 10 px` for `>= 22` ticks.
- **Boss `spawnFromPart` multi-add summons (`src/sim/systems/boss.ts`):**
  - When `toSpawn >= 2`, space siblings symmetrically via `computeCatapultSpawnX` by `minInt(7_168, maxInt(4_096, hullR * 2 + 1_024))` (16–28 px, capped to fit the playfield width so oversized formations never collapse), shifting the formation center inward near edges; apply vertical echelon stagger for `dive` summons and distinct per-sibling `stateParam` strafe altitudes + outward headings for `strafe_h` catapult launches (`src/sim/systems/enemies.ts`) so siblings stay separated through sustained flight.

**Gameplay Preservation Rules for All Spawn Lanes:**
- Never remove enemies, `P` drops, Armored Zeppelins, crates, mini-bosses, squadrons (`formationId`), or stage mechanics; only adjust `atTick`/`atScrollPx`, `spacingTicks`, `xFracBps`, `xStepBps`, `entryOffsetFx`, or alternate spline lanes (`left`/`right` or custom path offsets) within the existing segment duration and pacing bounds.
- Preserve all Core pacing invariants (`tests/sim/pacingInvariants.test.ts`), terrain/river/trench/mechanic tests (`tests/sim/stageMechanics.test.ts`, `tests/sim/v06Balance.test.ts`), and Classic semantic-grid/water/land/budget tests (`tests/content/classicStages1to5.test.ts`, `tests/content/classicStages6to10.test.ts`).

---

## 3. Roster & Ownership

### Wave 1A — Spawn Separation Implementation (4 parallel `worktree` lanes, Gemini Neon)

| Lane | Isolation | Owned Paths | Target |
| --- | --- | --- | --- |
| **W1A-1 (`spawn-core-1to5`)** | `worktree` | `src/content/sectors/sector1.ts`, `sector2.ts`, `sector3.ts`, `sector4.ts`, `src/sim/systems/boss.ts` (`spawnFromPart` spread only) | 14 → 0 violations + boss catapult spacing |
| **W1A-2 (`spawn-core-6to8`)** | `worktree` | `src/content/sectors/sector6.ts`, `sector7.ts`, `sector8.ts` | 23 → 0 violations |
| **W1A-3 (`spawn-core-9to10`)** | `worktree` | `src/content/sectors/sector9.ts`, `sector10.ts` | 55 → 0 violations |
| **W1A-4 (`spawn-classic`)** | `worktree` | `src/content/classic/classicStages1to5.ts`, `src/content/classic/classicStages6to10.ts` | 21 → 0 violations |

### Wave 1B — 20-Stage & 20-Boss Visual Audit (5 parallel read-only `shared` lanes, Gemini Neon)

Captures live under gitignored `agents/graphics-review/captures/audit-2026-12-24/` (generated from `bb4056c6` build at `1280×720`):

| Lane | Isolation | Read-Only Audit Scope |
| --- | --- | --- |
| **W1B-1 (`audit-core-1to5`)** | `shared` (read-only) | `core-1to5/*`, `live-combat/core-s1-*`, `metrics-core-1to5.md` (Core S1–S5 + Bosses S1–S5) |
| **W1B-2 (`audit-core-6to10`)** | `shared` (read-only) | `core-6to10/*`, `live-combat/core-s6/s8/s9/s10-*`, `metrics-core-6to10.md` (Core S6–S10 + Bosses S6–S10) |
| **W1B-3 (`audit-classic-1to5`)** | `shared` (read-only) | `classic-1to5/*`, `live-combat/classic-s1-*`, `metrics-classic-1to5.md` (Classic C1–C5 + Bosses C2–C5) |
| **W1B-4 (`audit-classic-6to10`)** | `shared` (read-only) | `classic-6to10/*`, `live-combat/classic-s6/s9-*`, `metrics-classic-6to10.md` (Classic C6–C10 + Bosses C6–C10) |
| **W1B-5 (`audit-sprites-ui`)** | `shared` (read-only) | Legacy & benchmark sprite/landmark sheets (`assets/sprites/{c-small,s2-small,s2-air,s2-ground,core-a,core-s10-units,core_s6-landmarks,pilot-landmarks,classic_s*-landmarks,v7-planes-*}`) + full-page cabinet/HUD captures + `DebriefOverlay.tsx` / CSS |

### Coordinator-Owned Shared Files (Not Edited by Lanes)
- `tests/sim/spawnSeparation.test.ts` (new permanent invariant guard covering all 20 stages + boss `spawnFromPart`)
- `tests/sim/v07Freeze.test.ts` & `tests/sim/determinism.test.ts` (re-frozen via `pnpm freeze:sim -- --write --reason "..."` after reviewing full delta)
- `docs/plans/spawn-separation-and-visual-audit.md` (integration record & visual audit synthesis)
- `docs/archive/visual-audit-2026-12-24.md` (durable consolidated visual audit report)

---

## 4. Integration & Verification Plan
1. Merge W1A-1..W1A-4 in order onto `main`, verifying zero path overlap and zero unintended diff outside owned files.
2. Add `tests/sim/spawnSeparation.test.ts` and confirm `0` violations across all 20 stages and boss catapult launches.
3. Inspect `pnpm freeze:sim` drift (confirming only `CONTENT_HASH` and golden replay hashes shift due to wave-coordinate/spacing adjustments), then run `pnpm freeze:sim -- --write --reason "Separate stacked stage and boss-catapult enemy spawns"`.
4. Run full `PLAYWRIGHT_PORT=4960 pnpm verify:v1` on the exact integrated commit.
5. Synthesize W1B-1..W1B-5 into a ranked visual audit report with concrete P0/P1/P2 findings and recommended follow-up polish waves.

---

## 5. Integration Record

- **Wave 1A (4 parallel worktree lanes, merged cleanly onto `main`, all worktrees & child branches cleaned up):**
  - `W1A-1` (`07507152`): `sector1.ts`, `sector2.ts`, `sector3.ts`, `sector4.ts`, `src/sim/systems/boss.ts`
  - `W1A-2` (`16701dc2`): `sector6.ts`, `sector7.ts`, `sector8.ts`
  - `W1A-3` (`1421c8c5`): `sector9.ts`, `sector10.ts`
  - `W1A-4` (`2ea996cb`): `classicStages1to5.ts`, `classicStages6to10.ts`
- **Coordinator Integration (`cf270199`):**
  - Fixed pre-existing `sector5.ts` seg4 Zeppelin hover overlap (`5_000 -> 7_200`), added `tests/sim/spawnSeparation.test.ts`, ran initial sim re-freeze (`3_458_662_157 -> 3_266_652_330`), and committed the cross-reviewed 20-stage / 19-boss visual audit ([docs/archive/visual-audit-2026-12-24.md](../archive/visual-audit-2026-12-24.md), audited by 5 parallel Gemini Neon reviewers + cross-reviewed by `gpt-6.3-astra` high & `claude-opus-5-6` high).
- **Cross-Model Code Review Follow-Up (`gpt-6.3-astra` high + `claude-opus-5-6` high on `cf270199`):**
  - **P0 resolved:** Fixed all 10 TypeScript errors in `tests/sim/spawnSeparation.test.ts` and expanded co-op coverage to all elastic-variant seeds.
  - **P1 resolved (`sector10.ts`):** Restored the locked seg5 Reactor Trench wall-clearance contract (`minHullClearPx >= 8 px`, verified by a permanent test in `spawnSeparation.test.ts`), moved seg4 Zeppelin on-screen (`atTick: 15, xFracBps: 7_900`, clearing the 52 px hull half-width), and eliminated all 6 re-introduced seg4/seg5 overlaps.
  - **P1 resolved (`boss.ts`, `enemies.ts`, `coreS6.ts`):** Extracted `computeCatapultSpawnX` with compact `16–28 px` deck spacing + playfield-fit cap, kept `dive` vertical echelon stagger (S2 Dreadnought reconvergence `114t -> 0t`), added per-sibling `strafe_h` altitude lanes via existing `EnemySlot.stateParam` + outward fan launch (S4 Twin Leviathan Phase 2 & Harpoon Overdrive enrage `11t -> 0t`, S8 Kraken `21t -> 0t`), shifted S6 Otakebi Phase 2 `enemy_red_blimp` (`2_200 -> 5_000`, Ace/Blimp overlap `65t -> 0t`), and added permanent pure + live sustained-flight boss tests to `spawnSeparation.test.ts`.
  - **Regression fix (`sector7.ts`):** Kept seg4 `enemy_caldera_phalanx` on the left basalt column (`atTick: 340, X_L3`, clear of both the Ignis Drill bore line and the central/right fissures), restoring 100% pass on `tests/sim/originReadability.test.ts`.
  - **Cross-Model Re-Check Polish (`b20929e0` -> final):** Added cold-guns `custom:16` (`guard_trench_weave_cold`) so S10's closing trench pair (`trenchPods(724)`) fires zero shots through seg5/seg6 (asserted in `spawnSeparation.test.ts`), reconciled S10 trench header/lane comments with actual flight bounds (`[98, 173] px`, measured `>= 12.8 px` hull clearance), updated the live boss test to target the actual summoning phases (`S2 ph3`, `S4 ph2` & `harpoon_overdrive`, `S5 ph2/3`, `S6 ph2`, `S7 ph2`, `S8 ph2/3`) in both solo and co-op with `>= 2` concurrent-add assertions, added explicit per-test timeouts so multi-seed Core scans do not flake under `verify:v1` load, and aligned S1/S6/S10 seg0/seg4 lead-ins (`atTick >= L`) + center-lane S1/S6 Zeppelin crates (`enemyHitGeometry.test.ts`, `refitBuildcraft.test.ts`, `sectors2to4.test.ts`).
  - **Final Sim Re-Freeze:** `CONTENT_HASH = 1_095_623_512` (`SIM_SCHEMA_VERSION = 9`, `REPLAY_FORMAT_VERSION = 4` unchanged; only `sec_6_sky_citadel` shifts in gameplay state relative to `0e9244e8` due to the seg0 `enemy_sky_frigate` lead-in alignment `atTick: 60 -> 88`).
  - **Boundary check:** Zero edits to any aircraft / Refit-catalog / `src/sim/systems/weapons/**` files owned by the parallel aircraft session.
