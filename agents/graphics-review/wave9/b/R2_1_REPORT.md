# v0.8 §8 Re-Freeze R2.1 — Audit Follow-Up Sim Report (wave 9, task b)

Branch `v08/w9-sim-pacing` (base `9f30fdc`). Implements every actionable fix listed by the independent R2 audit (`agents/graphics-review/wave8/v5/SIM_R2_AUDIT.md`) as one final small re-freeze (**R2.1**), with zero loosened balance bands, zero render/asset imports in sim or content, zero flag/setting influence on sim state, and integer fixed-point math only.

---

## 1. Audit Item Status (`SIM_R2_AUDIT.md`)

| Audit ID | Item | Status | Summary & Where |
|---|---|---|---|
| **P1-1** | Pre-boss dead air at gate edge + single-seed pacing gate | **Done** | Pulled small escorts to their exact lead-in `L` (`8–27 t`, typically `9–17 t`) across **76 affected elastic sub-wave variants** in `src/content/sectors/sector1.ts`–`sector6.ts` (S1: 6, S2: 9, S3: 18, S4: 12, S5: 14, S6: 17 — 81 event `atTick` edits including 5 mirror pairs; wave composition untouched, all large-unit lead-ins preserved, **0 of 3,107** timeline members lead-in-capped). Hardened `tests/sim/pacingInvariants.test.ts` to run all **8 fixed seeds** (`20260410 + index + 100 * off`, `off = 0..7`) per `(weapon, sector)` cell and assert the maximum against the unchanged `< 11%` dead-air and `< 180 t` empty-streak bounds. |
| **P2-1** | Redundant O1 "hull on screen" check (`enemies.ts:771–773`) | **Done (verified hash-neutral)** | Deleted the unreachable check in `src/sim/systems/enemies.ts` (the v0.4 `onScreen` gate at `:720/:733` already blocks firing when hull centre is off-screen). Verified before any hash-moving edits that `CONTENT_HASH`, all 6 `GOLDEN_SECTOR_HASHES`, all 10 `GOLDEN_CLASSIC_STAGE_HASHES`, and `tests/sim/originReadability.test.ts` stayed bit-identical. Reworded `tests/sim/originReadability.test.ts` as a regression test of the v0.4 hull-centre gate; O1 is recorded moot. |
| **P2-2** | Glacier gunship symmetric V beams | **Done** | Updated `stepEnemyAttacks` and `spawnEnemyAttack` in `src/sim/systems/enemies.ts` so when `emitters.length > 1 && emitters.length === attack.bulletCount`, bullet `i` fires from `emitters[i]` on the same volley (with per-emitter field/beam-Y fallback to hull centre and hull-centered target acquisition / aiming). Ordered `enemy_glacier_gunship` emitters in `src/content/enemies.ts` as `[+13, +5]` (starboard, bullet 0 `baseAng - 32` aiming down-right) and `[-13, +5]` (port, bullet 1 `baseAng + 32` aiming down-left) so both beams leave their respective wing lenses in an open, non-crossing symmetric V and track movement via `bindOffsetXFx/YFx`. Updated the unit assertion in `tests/sim/originReadability.test.ts`. |
| **P2-3** | Boss-add lead-in delays arrival (up to 53 t) | **Documented** | Added code documentation on `applyBossAddLeadIn` in `src/sim/systems/boss.ts` and recorded the behavior in §6 below (no behavior change requested). |
| **P2-4** | Per-boss drift vs v0.7 (Classic Seeker C2–C4, Core S5 Beam) | **Reported (owner awareness)** | Measured and reported in full in §4 below. No balance edits requested. |
| **P2-5** | `lowHold` bot improvement (optional canary) | **Noted (optional)** | Left gating logic unchanged; 16-seed distribution reported in §3.2 (`median 2,708 t`, `max 2,980 t`, `0 > 3,600 t`). |
| **P2-6** | Early Classic campaign bot ignores seed | **Done (test harness only)** | Added deterministic, integer-only stage-only aim jitter (`±3 px`) and baseline burst/weave phase variation keyed off `world.runSeed` for Classic stages (`isClassicSectorId`) in `tests/sim/bots/campaignBots.ts` (game sim and boss fights untouched). Added a determinism + multi-seed distinctiveness test in `tests/sim/classicCampaignLive.test.ts` proving seeds `20260301`, `7`, and `1` produce 3 distinct, repeatable Classic C1 trajectories. |
| **P2-7** | `verifyReplay` never compares `contentHash` | **Done** | Added optional `expectedContentHash?: number` guard before `createWorldFn` plus `replay.contentHash !== world.contentHash` guard after `createWorldFn` in `src/sim/replay.ts`, returning an explicit `incompatible content hash` failure reason before stepping. Passed `CONTENT_REGISTRY.contentHash` from replay verification helpers in `tests/sim/{replay,determinism,campaignClear,classicCampaignLive}.test.ts` and added unit tests in `tests/sim/replay.test.ts`. |
| **P2-8** | Outside-worklist items from R2 | **Verified untouched** | No changes. |

---

## 2. Pre-Boss Pacing Distribution (8 Seeds/Cell: v0.7 vs R2 vs R2.1)

Measured with the audit harness (`agents/graphics-review/wave8/v5/evidence/pacing.exp.ts`: mastered Lv 6, seeds `20260410 + sectorIndex + 100 * off` for `off = 0..7`). Gate bounds are unchanged: **dead air `< 11.0%`** and **longest empty streak `< 180 t`**, now enforced on the **worst of all 8 seeds** in `tests/sim/pacingInvariants.test.ts`.

### 2.1 Summary Range (Min–Max, Median) & Streak Range

| Weapon | Sector | v0.7 dead air (med) / streak | R2 dead air (med) / streak | **R2.1 dead air (med) / streak** | Headroom vs gate |
|---|---|---|---|---|---|
| `wpn_beam` | S1 Emerald Foothills | 7.6–9.1% (8.0%) / 57–61 t | 7.2–10.3% (7.9%) / 39–52 t | **7.4–10.3% (8.1%) / 41–55 t** | 0.7 pp / 125 t *(see §5)* |
| `wpn_beam` | S2 Azure Armada | 8.1–9.2% (8.4%) / 65 t | **10.3–10.7%** (10.6%) / 65 t | **9.3–10.1% (9.7%) / 65 t** | **0.9 pp** (mean +1.3 pp) / 115 t |
| `wpn_beam` | S3 Foundry Rail | 5.9–7.4% (6.8%) / 73–82 t | 8.5–9.7% (9.3%) / 91–101 t | **7.4–8.6% (7.8%) / 89–92 t** | **2.4 pp** / 88 t |
| `wpn_beam` | S4 Scorched Dune | 6.4–7.4% (6.9%) / 63–87 t | 5.7–7.1% (6.0%) / 61–88 t | **4.4–5.9% (4.7%) / 57–69 t** | **5.1 pp** / 111 t |
| `wpn_beam` | S5 Frostbound Perimeter | 4.6–5.9% (5.3%) / 79–98 t | 4.1–6.4% (5.7%) / 45–83 t | **3.5–5.0% (4.2%) / 42–81 t** | **6.0 pp** / 99 t |
| `wpn_beam` | S6 Sky Citadel | 4.3–5.5% (5.0%) / 73–93 t | 5.0–7.6% (6.1%) / **62–148 t** | **4.5–6.5% (5.4%) / 64–130 t** | **4.5 pp / 50 t** |
| `wpn_spread` | S1 Emerald Foothills | 8.3–8.9% (8.6%) / 43–45 t | 8.6–9.4% (9.0%) / 49–65 t | **8.2–9.2% (8.9%) / 49–60 t** | 1.8 pp / 120 t |
| `wpn_spread` | S2 Azure Armada | 6.0–7.2% (6.6%) / 49 t | 8.6–9.3% (9.0%) / 52–62 t | **7.7–8.8% (8.3%) / 52 t** | 2.2 pp / 128 t |
| `wpn_spread` | S3 Foundry Rail | 4.5–6.1% (5.2%) / 58–80 t | 7.3–8.0% (7.7%) / 70–87 t | **5.7–6.6% (6.2%) / 72–88 t** | 4.4 pp / 92 t |
| `wpn_spread` | S4 Scorched Dune | 4.0–5.4% (4.6%) / 50–92 t | 4.5–6.2% (5.6%) / 59–88 t | **3.8–4.6% (4.3%) / 66–75 t** | 6.4 pp / 105 t |
| `wpn_spread` | S5 Frostbound Perimeter | 3.6–5.9% (5.0%) / 63–88 t | 3.7–5.9% (5.5%) / 45–79 t | **3.5–4.7% (4.2%) / 37–75 t** | 6.3 pp / 105 t |
| `wpn_spread` | S6 Sky Citadel | 4.4–5.3% (5.2%) / 81–93 t | 4.7–5.6% (5.2%) / 58–76 t | **3.8–4.9% (4.2%) / 53–71 t** | 6.1 pp / 109 t |

### 2.2 Per-Seed Raw Values (R2.1, `off = 0..7`, `deadAir% / maxStreak`)

| Cell | `off=0` | `off=1` | `off=2` | `off=3` | `off=4` | `off=5` | `off=6` | `off=7` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Beam S1 | 10.3/55 | 8.0/49 | 10.0/45 | 9.3/41 | 8.2/49 | 7.4/49 | 8.1/53 | 8.1/51 |
| Beam S2 | 9.3/65 | 9.7/65 | 9.7/65 | 9.4/65 | 9.8/65 | 10.0/65 | 10.1/65 | 9.4/65 |
| Beam S3 | 8.0/90 | 7.4/92 | 8.3/92 | 7.5/92 | 7.5/92 | 8.6/92 | 7.9/89 | 7.6/89 |
| Beam S4 | 4.5/57 | 5.9/69 | 4.6/60 | 4.7/61 | 5.3/61 | 4.4/60 | 5.4/66 | 4.6/66 |
| Beam S5 | 4.6/66 | 3.5/42 | 4.2/44 | 3.8/45 | 5.0/81 | 4.1/43 | 4.5/76 | 4.2/44 |
| Beam S6 | 5.0/70 | 5.8/130 | 5.0/73 | 6.5/127 | 5.9/127 | 4.5/69 | 6.3/127 | 4.6/64 |
| Spread S1 | 8.8/55 | 8.6/49 | 9.2/60 | 8.6/60 | 9.0/54 | 8.9/54 | 8.2/49 | 9.1/49 |
| Spread S2 | 8.8/52 | 8.3/52 | 8.3/52 | 7.7/52 | 8.4/52 | 7.9/52 | 8.8/52 | 8.1/52 |
| Spread S3 | 6.3/85 | 6.0/72 | 6.5/88 | 5.7/72 | 6.2/80 | 6.0/83 | 6.2/81 | 6.6/88 |
| Spread S4 | 4.3/73 | 4.6/74 | 4.4/75 | 3.8/75 | 4.1/68 | 4.1/73 | 4.6/71 | 4.3/66 |
| Spread S5 | 4.7/64 | 3.5/43 | 4.3/47 | 4.0/39 | 4.3/75 | 3.5/37 | 4.1/63 | 4.3/58 |
| Spread S6 | 4.9/69 | 3.9/58 | 4.6/65 | 3.8/67 | 4.5/71 | 3.9/58 | 4.0/55 | 4.4/53 |

---

## 3. Balance Gates: Before (R2) → After (R2.1)

No balance band was loosened; `SHOT_HIT_FACTOR_BPS` remains `4_200`.

### 3.1 75-Cell Live Boss Band (`tests/sim/v07Balance.test.ts`: live `[900, 4_200] t`, wall `<= 4_320 t`, 0 timeouts)

| Metric | R2 | **R2.1** | Margin |
|---|---:|---:|---|
| Live min (`bossTicks - hitStopTicks`) | 917 t (`classic_s6 wpn_flame`) | **916 t** (`classic_s6 wpn_flame`) | +16 t above 900 |
| Live max (`bossTicks - hitStopTicks`) | 4,161 t (`sec_2_azure_armada wpn_seeker`) | **4,161 t** (`sec_2_azure_armada wpn_seeker`) | **39 t** under 4,200 |
| Live mean | 1,967.6 t | **1,959.2 t** | — |
| Wall max (`bossTicks`) | 4,199 t (`sec_2_azure_armada wpn_seeker`, `hs=38`) | **4,199 t** (`sec_2_azure_armada wpn_seeker`, `hs=38`) | **121 t** under 4,320 |
| Wall mean | 1,994.7 t | **1,986.4 t** | — |
| Timeouts | 0 | **0** | 0 ✓ |

### 3.2 16-Seed `lowHold` Spread Boss Gate & Straight-Ahead Parity (`tests/sim/determinism.test.ts`)

| Metric | R2 | **R2.1** | Gate |
|---|---:|---:|---|
| 16-seed Spread min | 2,673 t | **2,669 t** | all Victory, 0 timeouts |
| 16-seed Spread median | 2,743 t | **2,708 t** | `<= 3,300 t` ✓ (+592 t headroom) |
| 16-seed Spread max | 3,004 t | **2,980 t** | `<= 3,900 t` ✓ (+920 t headroom) |
| 16-seed Spread `> 3,600 t` | 0 / 16 | **0 / 16** | `<= 1` ✓ |
| Beam vs Flamer parity (seed `20260101`) | 4.9% (1,958 vs 2,057) | **4.1%** (1,958 vs 1,880) | `<= 35%` ✓ |
| Beam vs Flamer parity (seed `1`) | 2.9% (1,934 vs 1,991) | **3.9%** (1,925 vs 2,002) | `<= 35%` ✓ |
| Beam vs Flamer parity (seed `777`) | 6.8% (2,045 vs 1,910) | **2.9%** (2,045 vs 2,106) | `<= 35%` ✓ |

### 3.3 Sector 1 Timing Gate (`tests/sim/determinism.test.ts`: baseline `[9_600, 14_400]`, mastered `<= 9_600`)

| Seed | Baseline (R2 → R2.1) | Mastered (R2 → R2.1) |
|---:|---|---|
| `20260101` | 12,085 → **11,905 t** | 7,709 → **7,718 t** |
| `1` | 11,708 → **11,689 t** | 7,887 → **7,914 t** |
| `777` | 11,598 → **11,598 t** | 7,574 → **7,547 t** |

### 3.4 60-Campaign Aggregate (`campaign.exp.ts`: 5 planes × 3 seeds `[20260301, 7, 1]` × Core/Classic × baseline/mastered)

| Campaign / bot | v0.7 live | R2 live (vs v0.7) | **R2.1 live (vs v0.7)** | R2.1 boss live (vs v0.7) | Deaths (v0.7 / R2 / R2.1) | Timeouts |
|---|---:|---:|---:|---:|---|---:|
| Core baseline | 58,830 | 58,957 (+0.2%) | **58,763 (−0.1%)** | 12,936 (−0.9%) | 1 / 2 / **0** | 0 |
| Core mastered | 53,818 | 54,146 (+0.6%) | **53,834 (+0.0%)** | 10,598 (+0.5%) | 0 / 0 / **1** | 0 |
| Classic baseline | 59,408 | 59,650 (+0.4%) | **59,651 (+0.4%)** | 14,689 (+1.6%) | 0 / 3* / **0** | 0 |
| Classic mastered | 54,929 | 54,963 (+0.1%) | **54,750 (−0.3%)** | 9,818 (−1.6%) | 0 / 0 / **0** | 0 |

*\*In R2, the 3 Classic baseline deaths were a single seed-independent C1 Seeker event (`P2-6`). With Classic-only bot seed jitter in R2.1, all 3 seeds fly distinct trajectories (Seeker live clear times: `64,946`, `64,551`, `65,431 t`) and finish with 0 deaths.*

Seed `20260301` baseline campaign clear ticks (raw wall-clock, R2 → R2.1):
- `core:wpn_spread`: 56,980 → **56,562** (−418 t, 0 deaths)
- `core:wpn_flame`: 56,148 → **54,572** (−1,576 t, 0 deaths)
- `core:wpn_beam`: 60,202 → **59,771** (−431 t, 0 deaths)
- `core:wpn_seeker`: 68,826 → **68,522** (−304 t, 0 deaths)
- `core:wpn_flamer`: 57,330 → **56,871** (−459 t, 0 deaths)
- `classic:wpn_spread`: 58,675 → **58,521** (−154 t, 0 deaths)
- `classic:wpn_flame`: 56,688 → **57,397** (+709 t, 0 deaths)
- `classic:wpn_beam`: 60,261 → **60,413** (+152 t, 0 deaths)
- `classic:wpn_seeker`: 65,675 → **65,738** (+63 t, deaths 1 → 0)
- `classic:wpn_flamer`: 60,018 → **59,574** (−444 t, 0 deaths)

### 3.5 Re-Frozen Pins (Single Atomic R2.1 Freeze)

| Pin | Before (R2) | **After (R2.1)** |
|---|---|---|
| `CONTENT_HASH` (`tests/sim/v07Freeze.test.ts`) | `375_220_176` (`0x165d67d0`) | **`530_493_003`** (`0x1f9eae4b`) |
| `SIM_SCHEMA_VERSION` | `6` | **`6`** (unchanged) |
| `GOLDEN_SECTOR_HASHES` (S1…S6) | `de181e56 0f6f1133 6f393535 862dc734 9083facb 2f5a7949` | **`44a30dfe 39bb53db 936ef31d 664ee70c f2d0dc92 d12c9ec1`** |
| `GOLDEN_CLASSIC_STAGE_HASHES` (C1…C10) | `eac8d7f2 9dd46569 f6e5c196 cacd859c 70fa8ec5 cbd7d11b e63afe3d 3f0b9e9f e5a4e397 6969ae8f` | **`014a983d 1f789947 5e44184b e0011ddc b11d608a 0f54a628 41c66689 4e72439a 214d2fa5 6fd5a5f8`** |

*(2P Lv 6 player-fire coverage pins in `tests/render/v07Baselines.test.ts` were untouched and passed cleanly because S1 segment 0 was not modified.)*

---

## 4. Classic Seeker Boss-Fight Durations & Per-Boss Outliers (`P2-4`)

Live boss fight duration (`bossTicks - bossHitStopTicks`, excluding frozen hit-stop ticks) averaged across the 3 audit seeds `[20260301, 7, 1]` in full Classic campaigns, alongside the direct-boss par 75-cell gate (`[900, 4_200] t` live):

| Stage | 75-cell par live (`[900, 4_200]`) | Baseline v0.7 | Baseline R2 (vs v0.7) | **Baseline R2.1 (vs v0.7)** | Baseline R2.1 per-seed | Mastered R2.1 (vs v0.7) |
|---|---:|---:|---:|---:|---|---:|
| C2 | 2,858 t | 2,257 t | 2,789 t (+23.5%) | **2,795 t (+23.8%)** | `2874 / 2699 / 2811` | 2,329 t (−15.4%) |
| C3 | 2,848 t | 2,196 t | 2,804 t (+27.7%) | **2,850 t (+29.8%)** | `2962 / 2843 / 2744` | 1,952 t (−14.9%) |
| C4 | 2,333 t | 1,669 t | 2,089 t (+25.1%) | **2,105 t (+26.1%)** | `1985 / 2135 / 2194` | 1,827 t (−3.0%) |
| C5 | 2,748 t | 2,290 t | 2,318 t (+1.2%) | **2,293 t (+0.1%)** | `2257 / 2003 / 2620` | 1,891 t (+2.1%) |
| C6 | 1,839 t | 1,846 t | 1,899 t (+2.9%) | **1,925 t (+4.3%)** | `1922 / 1916 / 1938` | 1,511 t (−0.5%) |
| C7 | 1,644 t | 1,901 t | 1,929 t (+1.5%) | **1,881 t (−1.1%)** | `1875 / 1859 / 1909` | 1,501 t (+0.9%) |
| C8 | 1,984 t | 1,902 t | 1,943 t (+2.2%) | **1,905 t (+0.2%)** | `1903 / 1891 / 1922` | 1,599 t (−3.0%) |
| C9 | 1,987 t | 2,025 t | 2,051 t (+1.3%) | **2,012 t (−0.6%)** | `1962 / 2039 / 2034` | 1,824 t (+1.5%) |
| C10 | 1,922 t | 2,115 t | 2,110 t (−0.2%) | **2,128 t (+0.6%)** | `2124 / 2084 / 2177` | 1,764 t (−0.4%) |

And Core S5 Beam live boss time (3-seed mean):
- Baseline: v0.7 `2,526 t` → R2 `2,779 t` (+10.0%) → **R2.1 `2,786 t` (+10.3%)**
- Mastered: v0.7 `1,911 t` → R2 `2,126 t` (+11.2%) → **R2.1 `2,120 t` (+10.9%)**

Classic Seeker C2–C4 baseline durations remain ~24–30% above v0.7 (the same R1 D5 shot-radius effect on early Seeker add-sponging noted in the audit), while every Classic Seeker cell sits squarely in the middle of the `[900, 4_200] t` live boss band (worst C2–C10 direct-boss cell is `2,858 t`, leaving **1,342 t** of headroom; worst campaign run is `2,962 t`).

---

## 5. Band-Edge Assessment (Honest Summary)

- **Resolved off the edge in R2.1:**
  - **S2 Beam dead air:** dropped from `10.3–10.7%` (0.3 pp margin on all 8 seeds) to **`9.3–10.1%`** (median `9.7%`, 0.9–1.7 pp margin).
  - **S6 Beam empty streak:** worst streak dropped from `148 / 180 t` (3 of 8 seeds) to **`130 / 180 t`** (50 t margin; other seeds `64–127 t`).
  - **S3 Beam dead air:** dropped from `8.5–9.7%` to **`7.4–8.6%`** (2.4–3.6 pp margin).
- **Still tight (unchanged from R2, not regressions of R2.1):**
  - **75-cell live boss ceiling:** `sec_2_azure_armada wpn_seeker` remains at **4,161 / 4,200 t** live (**39 t** margin; wall 4,199 / 4,320 t, 121 t margin), identical to R2.
  - **75-cell live boss floor:** `classic_s6 wpn_flame` sits at **916 / 900 t** live (**+16 t** above floor; R2 was 917 t).
  - **S1 Beam dead air (seed `off=0` only):** sits at **10.3% / 11.0%** (0.7 pp margin; the other 7 seeds sit at `7.4–10.0%`, median `8.1%`). Every S1 elastic sub-wave now opens at its exact minimum lead-in `L` (`9–15 t`); the remaining ~1.6 pp above v0.7 on seed 0 comes from the three fixed-segment ground shifts (`seg2` `shutter_bunker` `5→30`, `seg4` & `seg6` `heavy_tank` `5→38`), which cannot be moved earlier without reintroducing ground-unit pop-in.
- **Not at an edge:** `lowHold` 16-seed Spread gate (median `2,708 / 3,300 t`, max `2,980 / 3,900 t`, `0 / 1` over `3,600 t`), Beam/Flamer parity (`2.9–4.1%` vs `35%`), Classic Seeker C2–C10 bosses (`1,644–2,858 t` vs `[900, 4_200] t`), and all S1–S6 Spread pacing cells (`3.5–9.2%`, streaks `37–88 t`).

---

## 6. Boss-Add Lead-In Arrival Timing (`P2-3`)

Unlike stage timeline spawns (which dispatch early by `L` ticks and land on their authored `atTick`), `applyBossAddLeadIn` (`src/sim/systems/boss.ts`) starts the off-screen slide-in on the authored boss phase-change or summon trigger tick. Consequently, non-part boss adds and top-edge boss summons arrive up to **53 ticks later** than the trigger tick (e.g., `enemy_red_blimp` +53 t, `enemy_missile_corvette` +36 t). While sliding (`leadInTicks > 0`), adds are intangible, count toward `maxAlive`, skip off-screen culling until landing, and are freed if the boss dies. Deck catapult summons (`spawnFromPart: true`) keep `leadInTicks = 0`.

---

## 7. Verification Results

- `node tools/simsize/enemyHitGeometry.mjs --check`: **PASS** (`enemyHitGeometry.ts is up to date`, 0 pinned rows).
- `pnpm check:boundaries`: **PASS** (`0 violations`).
- `pnpm typecheck`: **PASS** (clean).
- `pnpm exec vitest run --maxWorkers=6`: **PASS — 122 / 122 test files, 3,114 / 3,114 tests passed** (0 failed, 0 skipped, 287.41 s).
- Playwright: not run (deferred per wave 9 disjoint-ownership instructions).
- Diff scope: confined strictly to `src/sim`, `src/content`, `tests/sim`, and `agents/graphics-review/wave9/b/R2_1_REPORT.md`.
