# v0.9 m1 — Human-Like Bot Calibration, Baseline Measurement & Balance Proposals

**Scope:** Measurement and counterfactual analysis only — **zero edits under `src/`**. All simulations run Threat 0 solo against `CONTENT_REGISTRY` (counterfactuals via test-side cloned registries). Raw JSON and full Markdown tables live under `agents/graphics-review/v09/m1/data/`.

---

## Executive Summary (Headline Numbers)

- **Classic HP scales (found):** Stages 1–5 are `0.60×, 0.85×, 1.10×, 1.40×, 1.75×` (`H_S1..H_S5`); Stages 6–10 dip then climb gently: **`1.35×, 1.50×, 1.65×, 1.80×, 1.95×`** (`classicStages6to10.ts`). Main campaign (Core) runs `1.00× (0.60× seg0), 1.50×, 2.20×, 2.90×, 3.50×, 4.00×` **on top of higher base-HP fighters** (`carrier_ace` 95 HP, `aegis_ace` 110 HP vs `scout_fighter` 45 HP) — making Core S2 basic fighters **3.7×** tankier than Classic C2 and Core S6 **2.05×** tankier than Classic C10.
- **Hidden par-build defect:** Core S1 spawns only 5 total P-icons (4 stage + 1 boss), while reaching Weapon Lv 4 requires **6 P-icons** (`1+2+3`). Entering Core S2 at `PAR_BUILD_BY_SECTOR[1] = Lv 4` is **mathematically impossible**; real runs enter S2 at Lv 3.0.
- **Proposed Main-Campaign (Core) S1–S6 HP scales:** **`[0.60×, 0.80×, 1.10×, 1.40×, 1.70×, 1.95×]`** (`6_000, 8_000, 11_000, 14_000, 17_000, 19_500` bps, removing the S1 `seg0` exemption).
  - HP alone raises `skilled` Core clear rate to **100%** on all 4 non-Wasp planes (and **91.7%** on Volt Wasp, up from 8.3%), and raises `average` 4-weapon clear rate from **2.1% → 31.3%** (`−10%` HP → **47.9%**, `+10%` HP → **20.9%**).
  - **HP alone does not fully match Classic's 79.2% `average` clear rate:** adding **+1 P-drop in S1 & S2** (fixing the unreachable Lv 4 par arrival) doubles `average` clear rate to **60.4%**, and pairing it with **−9% enemy bullet rate** (`cooldownTicks × 1.10`) reaches **62.5%** (Fire Shark 75%, Prism Lancer 75%, Torch Bulwark 83.3%) and brings S6 hits/min down to Classic C10's `1.40/m`.
- **Proposed Classic Boss `bossHpMultBps` (C2–C10):** **`[9_000, 18_000, 12_200, 20_500, 25_000, 27_500, 31_500, 16_100, 23_000]`** (1.15×–2.35× current), lifting `average` 4-weapon fight times from **25–43 s → 47–68 s** across 2-phase C2–C9 and **42 → 92 s** on 3-phase C10 (`skilled` Fire Shark C6–C9: **14–18 s → 32–37 s**, C10: **32 → 70 s**). **Requires raising `timeoutTicks`** (C6–C9 → 120 s, C10 → 150 s), otherwise 60% of C10 runs time out into instant `GameOver` at 90 s.
- **Core bosses** under the re-curve already average **53–68 s** at `average` (`35–48 s` `skilled`) and need **no HP buff**, but raising Core boss `timeoutTicks` from 85–90 s to **120 s** prevents zero-death `wpn_spread` timeouts on S2 Dreadnought and S5 Cryo-Carrier.
- **Volt Wasp (`wpn_seeker`)** fails early even in Classic (`8.3%` `average` clear) due to Lv 1–2 DPS (126/201 HP/s) and 0 bombs; stage HP tuning alone cannot fix Lv 1–2 Wasp.

---

## 1. Human-Like Bot Model & Explicit Skill Presets

Existing bots (`tests/sim/bots/campaignBots.ts`, `sector1Bots.ts`) clear current `main` because they evaluate all bullets over a 14-tick exact lookahead with zero reaction delay, zero perceptual error, 100% 3-tick deathbomb execution, exact path-formula lead prediction (`predictX`), and point-blank boss standoffs (`41 px`).

Our test-side model (`tests/sim/bots/humanBots.ts`, harness in `tests/sim/bots/balanceHarness.ts`) is pure-integer and 100% deterministic per seed (`@sim/math/rng`). It models reaction latency before noticing enemies or newly fired bullets, sticky nearest-threat attention (no global EDF scheduling), lagged target position + sinusoidal aim drift + horizontal overshoot, cognitive-load-limited dodging (tracks only the `maxTrackedBullets` nearest threats, commits for `dodgeCommitTicks`, adds bullet-position perceptual noise, and scales slip probability with local bullet count), safe pickup diversion, imperfect panic bombing/deathbombing, and human-plausible Refit picks (deepening an Overhaul family favoring boss DPS; ranking System Modules by survival > utility > mobility).

| Parameter | Units | `novice` | `average` | `skilled` | Mechanism |
|---|---|---:|---:|---:|---|
| `enemyNoticeTicks` / `noticeMinYFx` | ticks / px | 22 / 24 | 16 / 18 | 10 / 12 | Delayed perception on screen entry |
| `retargetDelayTicks` / `targetStickyTicks` | ticks | 20 / 48 | 16 / 38 | 10 / 26 | Reaction lag on kill + lane attention span |
| `aimLagTicks` / `aimErrorFx` / `aimDeadzoneFx` | t / ±px / px | 10 / 14 / 9 | 7 / 8 / 6 | 4 / 5 / 4 | Imperfect moving-target tracking |
| `overshootTicks` / `holdYFx` | ticks / px | 6 / 310 | 4 / 272 | 2 / 260 | Horizontal slide overshoot; cruising depth |
| `stageFireDutyBps` / `fireWhileDodgingBps` | % | 86% / 65% | 93% / 78% | 97% / 90% | Brief firing lapses when dodging |
| `bulletReactionTicks` / `maxTrackedBullets` | ticks / count | 16 / 3 | 11 / 4 | 8 / 7 | Bullet latency; tunnel vision under accumulation |
| `dodgeHorizonTicks` / `dodgeCommitTicks` | ticks | 8 / 10 | 10 / 6 | 12 / 5 | Lookahead & input commitment |
| `dodgePerceptErrorFx` / `dodgeSlipBps` | ±px / % | 5.0 / 18% | 2.5 / 9.5% | 1.5 / 3.5% | Gap misjudgment (scales with bullet load) |
| `deathbombChanceBps` / `panicBombChanceBps` | % | 5% / 25% | 12% / 35% | 30% / 70% | Imperfect 3t deathbomb & panic bombing |
| `pickupReachFx` / `pickupMaxNearbyBullets` | px / count | 90 / 1 | 120 / 2 | 160 / 4 | Safe power/crate/bomb collection |

---

## 2. Calibration Against Owner's Real Runs (Threat 0)

Twelve continuous seeds (`101..1212`) per cell on unmodified `main`:

| Benchmark | Owner's Real Run | `novice` (12 seeds) | `average` (12 seeds) | `skilled` (12 seeds) |
|---|---|---|---|---|
| **Classic — Fire Shark** | **Clear**, 16:16 (976 s), 1,387 kills, Lv 6, 5 ovh, 8 mod | 0% clr, 115 s, 95 k (C1–C3) | **83.3% clr**, 17:33 (1,053 s), 1,160 k, Lv 6, 4.8 ovh, 7.9 mod, 2.4 lives | **100% clr**, 16:37 (997 s), 1,320 k, Lv 6, 5.0 ovh, 8.0 mod, 5.0 lives |
| **Core — Prism Lancer** | Died **S2**, 3:29 (209 s), 262 k, Lv 4, 1 ovh, 2 mod | 0% clr, 81 s (12/12 S1) | **8.3% clr**, **8/12 die S2** (2 S1, 1 S6), 335 s, 240 k, Lv 3.5, 1.5 ovh | 100% clr, 1,029 s, 944 k |
| **Core — Cyan Shrike** | Died **S2**, 4:32 (272 s), 320 k, Lv 4, 1 ovh | 0% clr, 88 s (12/12 S1) | **0% clr**, **10/12 die S2** (1 S1, 1 S3), 255 s, 140 k, Lv 3.3, 1.0 ovh | 66.7% clr, **4/12 die S2** |
| **Core — Torch Bulwark** | Died **S2**, 2:41 (161 s), 196 k, Lv 3, 1 ovh | 0% clr, 78 s (12/12 S1) | **0% clr**, **7/12 die S2** (3 S1, 1 S4, 1 S5), 296 s, 200 k, Lv 3.5, 1.2 ovh | 100% clr, 1,062 s, 947 k |
| **Core — Volt Wasp** | Died **S1** very early (2,042 score) | 0% clr, 59 s, 13 k (12/12 S1) | **0% clr**, **10/12 die S1** (2 S2), 112 s, 29 k, Lv 1.8, 0.2 ovh | **8.3% clr**, **10/12 die S2** |

**Calibration assessment & honest gaps:**
- **What fits well:** `novice`, `average`, and `skilled` cleanly bracket every owner run. `average` reproduces the exact qualitative cliff: comfortable Classic Fire Shark clear (83.3%, 2.4 lives left), heavy Sector 2 death clustering on Prism Lancer (67% S2), Cyan Shrike (83% S2), and Torch Bulwark (58% S2) at Lv 3.3–3.5 and ~1 overhaul, and early Sector 1 collapse on Volt Wasp (83% S1). Notice even `skilled` loses 4/12 Cyan Shrike, 2/12 Fire Shark, and 10/12 Volt Wasp runs exclusively in Sector 2.
- **Where calibration is off:** (1) The owner's Classic Fire Shark kill count (1,387) and time (16:16) sit slightly above `average` (1,160 k, 17:33) and closer to `skilled` (1,320 k, 16:37), suggesting the owner has stronger offensive tracking than `average` while sharing `average`'s bullet-overload vulnerability when screens clog. (2) `average` Cyan Shrike logs fewer Core kills (140 vs owner's 320) because the bot holds at `y = 272 px` instead of pushing forward to tighten the spread fan. (3) One `average` Prism Lancer seed (1/12) escaped S2 and cleared Core by rolling early Aegis survival modules + medal extends.

---

## 3. Baseline Side-by-Side Tables (Current `main`, Threat 0)

Full per-stage × per-weapon × per-preset tables and common-enemy TTK breakdowns are in [`baseline_tables.md`](data/baseline_tables.md) and [`baseline_continuous.json`](data/baseline_continuous.json) / [`baseline_stage_par.json`](data/baseline_stage_par.json).

### 3.1 Continuous Full-Campaign Clear Rates (`12 seeds` per cell)

| Campaign | Preset | Fire Shark | Prism Lancer | Cyan Shrike | Volt Wasp | Torch Bulwark | 4w Non-Wasp Mean |
|---|---|---:|---:|---:|---:|---:|---:|
| **Classic** | `novice` | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | **0.0%** |
| **Classic** | `average` | 83.3% | 58.3% | 75.0% | **8.3%** | 100.0% | **79.2%** |
| **Classic** | `skilled` | 100.0% | 100.0% | 100.0% | 83.3% | 100.0% | **100.0%** |
| **Core** | `novice` | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | **0.0%** |
| **Core** | `average` | 0.0% | 8.3% | 0.0% | **0.0%** | 0.0% | **2.1%** |
| **Core** | `skilled` | 83.3% | 100.0% | 66.7% | **8.3%** | 100.0% | **87.5%** |

### 3.2 Classic C1–C10 vs Core S1–S6 Stage Trajectory (`average`, 4 Non-Wasp Planes Mean)

Because continuous `average` Core runs rarely survive S2, per-stage metrics below use par-entry single-stage probes (`baseline_stage_par.json`, 48 runs/stage across the 4 non-Wasp planes) alongside continuous arrival weapon levels (`cont Arr Lv`).

| Stage | HP Scale | Par Clr % | Killed % | Leaked /m | On-Screen Mean / p90 | Hits /m | Common Small Fighter Eff HP → Live TTK (s) | Cont Arr Lv vs Par | Boss Fight (s) |
|---|---:|---:|---:|---:|---|---:|---|---|---:|
| **C1** | 0.60× | 100% | 78.2% | 17.8 | 3.16 / 5.7 | 0.59 | `scout_fighter` 27 HP → 0.35 s | 1.0 vs 2 | — |
| **C2** | 0.85× | 100% | 86.2% | 12.5 | 3.15 / 5.4 | 0.67 | `scout_fighter` 38 HP → 0.44 s | 3.0 vs 3 | 42.3 |
| **C3** | 1.10× | 100% | 89.4% | 8.2 | 2.81 / 4.9 | 0.49 | `scout_fighter` 50 HP → 0.44 s | 3.9 vs 4 | 60.3 |
| **C4** | 1.40× | 100% | 92.5% | 5.7 | 2.17 / 4.0 | 0.50 | `foundry_int` 112 HP → 0.90 s | 4.9 vs 5 | 30.0 |
| **C5** | 1.75× | 96% | 90.8% | 7.3 | 2.71 / 4.8 | 0.83 | `scout_fighter` 79 HP → 0.65 s | 5.4 vs 5 | 51.7 |
| **C6** | **1.35×** | 100% | 87.9% | 12.9 | 3.17 / 5.6 | 0.40 | `dune_skimmer` 122 HP → 0.68 s | 6.0 vs 6 | 27.0 |
| **C7** | **1.50×** | 100% | 91.5% | 7.7 | 2.70 / 4.9 | 0.25 | `carrier_ace` 143 HP → 0.73 s | 6.0 vs 6 | 26.8 |
| **C8** | **1.65×** | 100% | 92.0% | 8.8 | 3.24 / 5.6 | 0.80 | `carrier_ace` 157 HP → 0.84 s | 6.0 vs 6 | 28.4 |
| **C9** | **1.80×** | 100% | 87.7% | 13.2 | 3.27 / 5.6 | 0.46 | `cryo_int` 180 HP → 0.89 s | 6.0 vs 6 | 32.9 |
| **C10** | **1.95×** | 100% *(cont 84%)* | 84.5% | 17.7 | 4.12 / 7.1 | 1.40 | `aegis_ace` 215 HP → 1.06 s | 6.0 vs 6 | 43.2 |
| **S1** | 1.00× *(0.60× seg0)* | **73%** | **61.5%** | **32.5** | **4.14 / 8.4** | **1.19** | `scout_fighter` 45 HP → 0.58 s | 1.0 vs 3 | 58.7 |
| **S2** | **1.50×** | **48%** *(cont 17%)* | **62.2%** | **32.5** | **3.93 / 7.0** | **2.58** | `carrier_ace` 143 HP → 0.99 s (43% k!) | **3.0 vs 4** | 53.6 |
| **S3** | **2.20×** | 88% | **60.1%** | **34.6** | **4.06 / 8.6** | 1.49 | `foundry_int` 176 HP → 1.01 s (52% k) | **4.0 vs 5** | 53.0 |
| **S4** | **2.90×** | 85% | **43.7%** | **52.0** | **4.19 / 8.6** | 1.48 | `dune_skimmer` 261 HP → 1.29 s (38% k) | 5.0 vs 5 | 74.3 |
| **S5** | **3.50×** | **50%** | **48.9%** | **45.0** | **4.10 / 7.8** | **2.14** | `cryo_int` 350 HP → 1.38 s (37% k) | 6.0 vs 6 | 68.8 |
| **S6** | **4.00×** | **44%** | **49.3%** | **45.7** | **4.36 / 8.7** | **3.38** | `aegis_ace` 440 HP → 1.50 s (39% k) | 6.0 vs 6 | 65.7 |

**Key structural findings:**
1. **Even Core S1 is more congested than Classic C10:** S1 (`on = 4.14 / p90 8.4`, `kill = 61.5%`, `leak = 32.5/m`) already exceeds Classic C10 (`on = 4.12 / p90 7.1`, `kill = 84.5%`, `leak = 17.7/m`).
2. **Core S2 is a triple-compounded wall:** (a) base fighter HP jumps +111% (`scout_fighter` 45 → `carrier_ace` 95, `torpedo_bomber` 140), (b) stage HP multiplies ×1.50 (total **3.2×** jump from S1!), and (c) continuous runs arrive at **Lv 3.0** instead of par Lv 4 (only 5 P-icons exist in S1, vs 6 needed for Lv 4). At Lv 3 arrival in S2, 4-weapon clear rate collapses to **29%** (`hits/m = 3.79`).
3. **Classic C6–C10 scales drop at C6 (`1.75× → 1.35×`)** and top out at `1.95×` — less than half of Core S6 (`4.00×`), while Classic players hit Weapon Lv 6 by Stage 5 boss (Core hits Lv 6 entering S5).
4. **Hidden human-standoff boss timeout:** On S2 and S5, `wpn_spread` (Cyan Shrike) loses 0 lives in the stage yet times out at 85–90 s on the boss because at human standoff (~180 px below the boss, vs `campaignBots.ts`'s 41 px point-blanking) only ~30% of its 57° fan lands on a single part. Intermediate boss timeouts strip the post-boss Refit Bay; final-sector timeouts trigger instant `GameOver`.

---

## 4. Proposed Main-Campaign Re-Curve (Matching Classic's Feel at Threat 0)

### 4.1 Definition of Classic "Feel" (`average`, 4 non-Wasp planes)

Classic C1 → C10 defines a crisp target envelope:
- **Stage clear rate:** 95–100% on C1–C9, ~84% on finale C10 (**79.2%** full-campaign clear).
- **Kill / leak balance:** **78–92%** enemies killed; **6–18 leaked/min**.
- **On-screen accumulation:** **2.2–3.3 mean** (p90 **4.0–5.7**) through C1–C9, rising to **4.1 mean / 7.1 p90** in C10.
- **Damage pressure:** **0.25–0.85 hits/min** through C1–C9, rising to **1.40 hits/min** in C10.

### 4.2 Proposed Core S1–S6 HP Scales & Stage Response

From the 150-job Phase 5A response sweep ([`sweep_core_hp_grid.json`](data/sweep_core_hp_grid.json)), the monotonic curve that aligns Core S1–S6's effective enemy HP and feel trajectory to Classic C1–C10 is:

| Core Sector | Current Scale | **Proposed Scale (`bps`)** | Ratio | Matches Classic | S1–S6 `average` 4w Stage Feel (Continuous, HP-only) |
|---|---:|---:|---:|---|---|
| **S1** (`sec_1_emerald_foothills`) | `10_000` *(6_000 seg0)* | **`6_000` (0.60×)** uniform | 0.60× | C1 (`0.60×`) | clr 88%, kill 75.4%, leak 22.2/m, on 3.70/7.4, hit 0.77/m |
| **S2** (`sec_2_azure_armada`) | `15_000` | **`8_000` (0.80×)** | 0.53× | C2 (`0.85×`) | clr 74%, kill 69.3%, leak 27.6/m, on 3.76/6.9, hit 2.34/m |
| **S3** (`sec_3_foundry_rail`) | `22_000` | **`11_000` (1.10×)** | 0.50× | C3 (`1.10×`) | clr 94%, kill 77.5%, leak 20.4/m, on 3.27/6.5, hit 1.04/m |
| **S4** (`sec_4_scorched_dune`) | `29_000` | **`14_000` (1.40×)** | 0.48× | C4/C6 (`1.35–1.40×`) | clr 93%, kill 73.4%, leak 25.8/m, on 3.09/6.1, hit 0.87/m |
| **S5** (`sec_5_frostbound_perimeter`) | `35_000` | **`17_000` (1.70×)** | 0.49× | C5/C8 (`1.65–1.75×`) | clr 93%, kill 74.5%, leak 23.6/m, on 3.20/6.2, hit 1.15/m |
| **S6** (`sec_6_sky_citadel`) | `40_000` | **`19_500` (1.95×)** | 0.49× | C10 (`1.95×`) | clr 60%, kill 71.0%, leak 27.7/m, on 3.55/7.1, hit 2.50/m |

*No `seg0` exemption is needed once S1 is uniformly `6_000`. Exempt economy/supply carriers remain `10_000`. Optional mini-boss trim: S6 mini-boss `85_000 → 65_000` to match Classic C10's mini-boss (`65_000`).*

### 4.3 Continuous Verification, ±10% Sensitivity & Non-HP Levers (12 Seeds Each)

| Variant | Preset | 4w Clr % | 5w Clr % | Fire Shark | Prism Lancer | Cyan Shrike | Volt Wasp | Torch Bulwark |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Current `main` | `average` | **2.1%** | 1.7% | 0.0% | 8.3% | 0.0% | 0.0% | 0.0% |
| Classic reference | `average` | **79.2%** | 65.0% | 83.3% | 58.3% | 75.0% | 8.3% | 100.0% |
| **Proposed HP only** | `novice` | **0.0%** | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| **Proposed HP only** | `average` | **31.3%** | 26.7% | 33.3% | 58.3% | 16.7% | 8.3% | 16.7% |
| **Proposed HP only** | `skilled` | **100.0%** | **98.3%** | 100.0% | 100.0% | 100.0% | **91.7%** | 100.0% |
| Sensitivity `−10%` HP | `average` | **47.9%** | 40.0% | 58.3% | 50.0% | 16.7% | 8.3% | 66.7% |
| Sensitivity `+10%` HP | `average` | **20.9%** | 16.7% | 16.7% | 25.0% | 16.7% | 0.0% | 25.0% |
| Proposed + **+1 P-drop/sector** | `average` | **60.4%** | 51.7% | 58.3% | 50.0% | 41.7% | 16.7% | 91.7% |
| Proposed + **−13% bullet rate (`1.15×` cd)** | `average` | **54.2%** | 45.0% | 75.0% | 50.0% | 0.0% | 8.3% | 91.7% |
| Proposed + **−15% spawn density** | `average` | **60.4%** | 50.0% | 75.0% | 75.0% | 25.0% | 8.3% | 66.7% |
| **Recommended Pkg** *(HP + 1 P-drop + `1.10×` cd)* | `average` | **62.5%** | 50.0% | **75.0%** | **75.0%** | 16.7% | 0.0% | **83.3%** |

**Does HP alone suffice? Quantified answer: No — two surgical non-HP fixes are needed to reach Classic parity:**
1. **P-drop / Par-build pacing (+1 P-drop in S1, and optionally S2):** Fixing the impossible `PAR_BUILD_BY_SECTOR[1] = Lv 4` arrival lifts S1 clear `88% → 98%`, S2 clear `74% → 89%` (`hits/m 2.34 → 1.56`), and **doubles** full-campaign `average` clear (`31.3% → 60.4%`).
2. **S2 & S6 bullet pressure (`cooldownTicks × 1.10..1.15` on S2/S6 combat enemies, or ~10–15% wave thinning):** Even at `−10%` HP (`1.755×`), S6 hits/min remains `2.30/m` (clear 59%) vs Classic C10's `1.40/m`; slowing enemy fire cooldown by 13% drops S6 hits/min directly to **`1.39/m`** (clear **79%**).
3. **Volt Wasp (`wpn_seeker`)** is a weapon-side issue: at `average`, it clears only 8.3% even in Classic (`0.60–1.95×` HP), though in S3–S6 of our re-curve it clears **92–100%** once Lv 4+! Raising Lv 1–2 seeker DPS or tightening early target focus is required separately.

### 4.4 Impact on Existing v0.7 Gates

- **`tests/sim/pacingInvariants.test.ts`:** `EXPECTED_COMBAT_HP_SCALE` moves from `[10_000, 15_000, 22_000, 29_000, 35_000, 40_000]` (+ `seg0 = 6_000`) to **`[6_000, 8_000, 11_000, 14_000, 17_000, 19_500]`** (delete `EXPECTED_S1_SEG0_COMBAT_HP_SCALE`). If `+1 P-drop` is added to S1/S2, raise `countStageAndBossPowerDrops` ceiling from `<= 5` to `<= 6`. Re-verify live mastered Lv 6 `< 11%` dead-air invariant (faster kills increase brief clear gaps).
- **`tests/sim/campaignClear.test.ts`:** Full 6-sector `baseline` Spread clears cleanly in `53,680 t` (well under `FULL_CAMPAIGN_MAX_TICKS = 97_200`), `mastered` in `49,951 t`. However, per-sector clear time drops to `7,982–9,640 t`, so isolated S5/S6 `BASELINE_MIN_TICKS = 10_800` will need lowering to **`~9_000 t`** (`MASTERED_MAX_TICKS = 14_400` stays safe).
- **`tests/sim/bossBudgets.test.ts` & `tests/sim/survivalInvariants.test.ts`:** **Unaffected** — `bossBudgets` derives caps dynamically from `stageMultBps` (and S6's hard-coded `8_500` check is unchanged); `survivalInvariants` tests quiet-world survival mechanics.
- **`tests/sim/v07Freeze.test.ts` / `GOLDEN_*_HASHES`:** Re-pin `CONTENT_HASH` and golden hashes once content values are committed.

---

## 5. Proposed Classic Boss HP (and Main-Campaign Boss Check)

### 5.1 Current Fight Lengths & Structural Rationale

In continuous Classic runs, players arrive at C2–C5 bosses **+1 weapon level ahead of `CLASSIC_PAR_BUILD_BY_STAGE`** (Lv 4 at C2, Lv 5 at C3, Lv 6 by C5) and melt C6–C9 bosses in **14–18 s** at `skilled` (**21–27 s** at `average`).

Two structural facts shape the target duration curve:
1. **Classic C1 has no end boss** (`bossId: null`; 2 Super-Tank mini-bosses). **C2–C9 are 2-phase bosses**; **C10 (`boss_c10_mega_fortress`) is a 3-phase finale**. Stretching 2-phase loops past ~70 s feels repetitive, so we target a smooth ramp of **47 → 68 s** across C2–C9 at `average` 4-weapon mean (**27 → 37 s** `skilled` Fire Shark — 2× longer than today!) and **~92 s** on 3-phase C10 (**70 s** `skilled` Fire Shark).
2. **All 9 Classic bosses currently have `timeoutTicks = 5_400` (90 s).** At C10 `×2.15`, **60%** of `average` fights exceed 90 s (and `novice` reaches 114 s). Raising `timeoutTicks` alongside HP (100–120 s on C3–C9, **150 s** on C10) is mandatory to avoid timeout `GameOver`s.

### 5.2 Proposed Classic Boss Multipliers (`sweep_classic_boss_hp.json`, 12 Seeds Each)

| Stage | Boss ID (Phases) | Old → **New `bossHpMultBps`** | Rel Mult | Eff HP (Old → New) | `average` 4w (Old → New) | `skilled` FS (Old → New) | `novice` 4w New (Clr%) | `baseline` Bot Live (Par) | Rec. `timeoutTicks` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| C2 | `boss_c2_gantry` (2) | `7_840` → **`9_000`** | 1.15× | 7,903 → 9,072 | 40.8 → **47.0 s** | 23.3 → **27.2 s** | 76.7 s (100%) | 30.3–52.5 s | 5,400 (90 s) |
| C3 | `boss_c3_battleship` (2) | `14_500` → **`18_000`** | 1.24× | 8,213 → 10,195 | 41.7 → **50.3 s** | 40.5 → **51.1 s** | 69.0 s (98%) | 58.6–86.0 s | 6,000 (100 s) |
| C4 | `boss_c4_rail_dome` (2) | `6_800` → **`12_200`** | 1.79× | 9,139 → 16,397 | 29.6 → **53.3 s** | 18.9 → **34.9 s** | 82.2 s (79%) | 27.8–63.7 s | 6,000 (100 s) |
| C5 | `boss_c5_hover_tank` (2) | `14_200` → **`20_500`** | 1.44× | 9,997 → 14,432 | 38.2 → **56.5 s** | 16.2 → **28.5 s** | 93.8 s (37%) | 24.1–63.4 s | 6,600 (110 s) |
| C6 | `boss_c6_super_bomber` (2) | `11_400` → **`25_000`** | 2.19× | 10,579 → 23,200 | 26.8 → **58.0 s** | 15.1 → **32.3 s** | 91.3 s (100%) | 27.9–58.5 s | 7,200 (120 s) |
| C7 | `boss_c7_bomber_trio` (2) | `11_700` → **`27_500`** | 2.35× | 11,232 → 26,400 | 26.8 → **60.9 s** | 15.8 → **35.3 s** | 96.6 s (100%) | 31.4–61.5 s | 7,200 (120 s) |
| C8 | `boss_c8_carrier` (2) | `14_500` → **`31_500`** | 2.17× | 11,832 → 25,704 | 30.7 → **64.5 s** | 17.3 → **36.0 s** | 102.0 s (100%) | 30.5–66.9 s | 7,200 (120 s) |
| C9 | `boss_c9_hovercraft_trio` (2) | `7_500` → **`16_100`** | 2.15× | 12,480 → 26,790 | 31.6 → **67.9 s** | 18.1 → **36.7 s** | 108.4 s (100%) | 35.4–67.3 s | 7,200 (120 s) |
| C10 | `boss_c10_mega_fortress` (3) | `10_700` → **`23_000`** | 2.15× | 13,097 → 28,152 | 42.4 → **91.7 s** | 31.9 → **69.6 s** | 114.2 s (52%) | 62.8–130.9 s | **9,000 (150 s)** |

*(Note: C4/C5 effective HP order flips slightly from strict monotonicity because C5's Hover Tank has high uptime on 2 wide hardpoints; if strict monotonic effective HP is desired for content tests, C4 can use `11_000` [14,784 HP, ~48 s] and C5 `21_500` [15,136 HP, ~59 s].)*

**v0.7 Boss Gate Re-Basing Needed:**
- **`tests/content/v07TtkEnvelope.test.ts`:** All 540 Classic analytic cells stay safely above the 15 s floor (`min = 17.3 s`), and peak at `87.3 s` (Refit) / `91.0 s` (Pure T5). Re-base Classic `V07_TTK_BAND_SEC.max` from `70 s` to **`95 s`** (keep Core at `[15, 70] s`).
- **`tests/sim/v07Balance.test.ts`:** 35 of 45 Classic live `baseline` cells (C2, C4–C9) stay inside `[24.1, 67.3] s` (passing the current 70 s cap!). Only C3 (`86.0 s` at par Lv 4) and C10 (`62.8–130.9 s`) exceed `4_200 t` — re-base Classic `LIVE_BOSS_MAX_TICKS` to **`5_400 t` (90 s)** for C2–C9 and **`8_400 t` (140 s)** for C10.

**Main-Campaign Boss Durations Under Proposed Re-Curve:**
Core S1–S6 bosses average **`57.9, 68.1, 52.7, 57.4, 68.5, 65.6 s`** at `average` (`35–48 s` `skilled`). They already sit squarely inside our target proportion and need **no HP increase** — only raising Core boss `timeoutTicks` to **7,200 (120 s)** to eliminate `wpn_spread` standoff timeouts on S2/S5.

---

## 6. Proposed New Human-Bot Balance Gates

Keep all existing `baseline` / `mastered` gates as upper-bound DPS & survival ceilings, and add a 12-seed `average` human-preset gate suite (e.g., `tests/sim/humanBalanceGates.test.ts`, run in CI/release checks) on the 4 ballistic/beam planes (plus Volt Wasp once Lv 1–2 Wasp is tuned):

| Scope | Metric (`average` preset, 12 seeds, Threat 0) | Proposed Band | Catches |
|---|---|---|---|
| **Per-stage (S1–S5, C1–C9)** | Stage clear rate (par/realistic arrival, per non-Wasp plane) | **≥ 75%** (mean **≥ 85%**) | Sector 2-style difficulty cliffs |
| **Finale (S6, C10)** | Stage clear rate (per non-Wasp plane) | **≥ 60%** (mean **≥ 75%**) | Finale overtuned bullet/HP walls |
| **Every stage** | On-screen enemies **mean / p90** | Mean **≤ 3.8** (finale **≤ 4.3**), p90 **≤ 7.5** | Enemy accumulation / bullet-sponge drag |
| **Every stage** | Enemies killed % & leaked/min | Killed **≥ 70%** (mid-game **≥ 75%**), Leaked **≤ 26/m** | Unkillable waves slipping off-screen |
| **Every stage** | Stage hits taken per minute (`shatters + deaths`) | S1–S5/C1–C9 **≤ 1.6/m**; finale **≤ 2.0/m** | Excessive enemy bullet density |
| **Full campaign (continuous)** | Campaign clear rate (`average` 4w mean; `skilled` 4w; `novice` 4w) | `novice` **≤ 15%**, `average` **55–85%**, `skilled` **≥ 90%** | Collapse of difficulty bracket |
| **Every end boss** | Engaged fight duration (`average` 4w mean) & timeout rate | 2-phase **42–75 s**, 3-phase **50–100 s**; timeouts **≤ 10%** | Trivial boss melts or unfair timeout walls |

---

## 7. Uncertainties & What Could Not Be Measured

1. **Human spatial intuition vs. bot heuristics:** Our bot does not read authored wave choreography, herd aimed bullets intentionally, or point-blank bosses with `wpn_spread` / `wpn_flame`. Real experienced players will kill bosses faster with Spread/Flame than `average` did (making `average` boss timeouts conservative).
2. **Fire Shark weapon rework interaction:** The owner plans to rework `wpn_flamer` toward wide sweeping flames; all Fire Shark tables here reflect current `main`'s core-heavy `wpn_flamer` and must be re-run after that rework.
3. **Volt Wasp (`wpn_seeker`) Lv 1–2 viability:** Because Wasp fails early even in Classic (8.3% `average`), its Core re-curve behavior in continuous runs is masked by S1 deaths until Wasp's early DPS is addressed.
4. **Threat Ranks 1–5 & 2P Co-op:** All runs were solo Threat 0; Threat 1–5 revenge bullets, extra waves, and 1.8× co-op boss HP were only checked analytically via `v07TtkEnvelope`.
5. **Single-owner sample size:** Calibration anchored to 5 human runs from one player (1 Classic, 4 Core); variance across broader playtesters is unmeasured.

---

## Raw Data Artifacts

- [`baseline_tables.md`](data/baseline_tables.md) — Full baseline tables (continuous, stage-par, arrival vs par, enemy TTK, all 15 bosses).
- [`recurve_and_boss_tables.md`](data/recurve_and_boss_tables.md) — Core HP grid, continuous re-curve + ±10% sensitivity + non-HP levers, Classic boss sweep.
- JSON datasets: [`baseline_continuous.json`](data/baseline_continuous.json), [`baseline_stage_par.json`](data/baseline_stage_par.json), [`sweep_core_hp_grid.json`](data/sweep_core_hp_grid.json), [`sweep_core_recurve_continuous.json`](data/sweep_core_recurve_continuous.json), [`sweep_classic_boss_hp.json`](data/sweep_classic_boss_hp.json), [`gate_impact_and_pkg.json`](data/gate_impact_and_pkg.json).
