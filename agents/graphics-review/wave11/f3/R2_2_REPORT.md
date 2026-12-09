# v0.8 Closing Wave — Re-Freeze R2.2 Report (wave 11, task f3)

Branch `v08/w11-f3-medals` (base `198603f`). Resolves closing art review **must-fix 1** (`agents/graphics-review/wave10/v7/FINAL_REVIEW.md` §4): multi-medal drops from destroyed squadrons and heavy enemies no longer pile into an overlapping "caterpillar" inside the player's shot column.

Everything is pure integer fixed-point (`Q24.8 Fx`), deterministic with **zero** new PRNG draws, carries zero render/asset imports in `src/sim` or `src/content`, has zero settings/flag coupling, and leaves pickup values, counts, magnet radius, fall speed, and chain rules untouched. `CONTENT_HASH` did not change (`530_493_003`); no display-string note existed under `agents/graphics-review/wave11/f2/`.

---

## 1. Root Cause & Change Summary

**Before (R2.1):**
- `MEDAL_CACHE_ARC_OFFSETS` in `src/sim/systems/combat.ts` placed 5 coins at `dx = [-16, -8, 0, +8, +16] px` centred directly on the dying enemy (`e.x ≈ pilot.x` for shot-column kills), spacing 16×16 medal sprites only `8 px` apart horizontally (`8.25–8.94 px` centre-to-centre), causing 5 overlapping coins right inside the player's fire stream.
- Enemies with `medalCount >= 2` (and convoys/mini-bosses with both `guaranteedDrop: 'medal_cache'` and `medalCount: 3..5`) spawned all `medalCount` coins at the exact same `(e.x, e.y)` coordinate (`0 px` spacing).

**After (R2.2):**
- `src/sim/systems/economy.ts`: exported `PICKUP_SPAWN_MIN_X_FX` (`8 px`), `PICKUP_SPAWN_MAX_X_FX` (`262 px`), `PICKUP_CLUSTER_SPACING_FX` (`2_816` = `11 px`), `PICKUP_CLUSTER_ROW_SPACING_FX` (`2_560` = `10 px`), `PICKUP_CLUSTER_LATERAL_BIAS_FX` (`4_608` = `18 px`), `resolvePickupCreditPilotX`, and `spawnPickupCluster`.
- `src/sim/systems/combat.ts`: unified per-kill drops in `spawnKillDrops` (used by `settleKills` and `cascadeDestroyLinkedTurrets`). Single non-medal drops (`power`, `bomb`, `retrofit_crate`) and single-medal drops (`count === 1`) continue to spawn directly via `spawnPickup`. All medals from a single kill event (`medal_cache` = 5 + `medalCount` + squadron-wipe `formationBonusDrop` = 5) spawn as one `spawnPickupCluster` credited to `e.lastHitPilot` (with cascade-destroyed linked turrets inheriting `parent.lastHitPilot` when `turret.lastHitPilot === -1`).
- `tests/sim/pickupCluster.test.ts`: 5 unit tests covering spacing (`count = 2..10`), lateral bias & side choice, exhaustive `[8, 262] × [10, 350] px` edge clamping without pile-up, 2P co-op kill credit (squadron wipe, combined cache+medalCount, linked turret cascade), and zero-RNG determinism.
- `tests/sim/bots/campaignBots.ts`: re-pinned `GOLDEN_SECTOR_HASHES` and `GOLDEN_CLASSIC_STAGE_HASHES` once.

---

## 2. Deterministic Layout Rule

For any multi-pickup event (`count >= 2`, integer Q24.8 Fx):
1. **Credited pilot X:** in co-op, read `world.players[creditPilot].x` if active and not `SittingOut`/`Eliminated`; otherwise fall back to the first `Alive` / active pilot (or playfield centre `135 px`).
2. **Compact staggered short arc:**
   - Row capacity `rowCap = count <= 6 ? 3 : 4`, giving a compact `3 + 2` staggered arc for the standard 5-medal cache (`22 × 12 px` bounding box, fits inside one `24 px` pickup diameter sweep) and `4 + 4 + …` staggered rows for 8–10 medal convoys/mini-bosses.
   - Horizontal step `11 px` (`2_816 Fx`), vertical row step `10 px` (`2_560 Fx`), top-row inner coins lifted `2 px` (`512 Fx`) into a gentle arc, odd full rows shifted `+5.5 px` (`halfStep`). Every pairwise centre-to-centre distance is **`>= 10.0 px`** (`>= 11.0 px` for `count = 2..8, 10`, including all 5-medal caches).
3. **Lateral bias & side selection inside `[8, 262] px`:**
   - Compute `roomLeft = pilotX - 8 px` and `roomRight = 262 px - pilotX` (`max(roomLeft, roomRight) >= 127 px`, always wide enough for `18 px` bias + cluster span `<= 38.5 px`).
   - If `x` is already clear of `pilotX` on its own side by `>= 18 px + spanX / 2` and that side has `>= 18 px + spanX` room, keep the drop on `x`'s side near the kill; otherwise choose the side with more room (`roomRight >= roomLeft ? +1 : -1`, deterministic right tie-break at exact centre).
   - Clamp the cluster's anchor `(leftX, baseY)` as a rigid group so **every** coin stays inside `[8, 262] × [10, 350] px`, **every** coin stays `>= 18 px` (`4_608 Fx`) from `pilotX`, and **no** edge clamping ever collapses inter-coin spacing.

---

## 3. Before / After Bot Medal Statistics (8 Seeds × 4 Stages × 2 Bots × 2 Weapons = 128 Runs)

Measured with `tests/sim/bots/campaignBots.ts` over fixed seeds `1..8` on four stages (`sec_1_emerald_foothills`, `sec_2_azure_armada`, `classic_s1`, `classic_s2`), both `baseline` and `mastered` bots, and both `wpn_flamer` and `wpn_spread` (full `18 px` lateral bias retained — no reduction needed).

### 3.1 Aggregate Summary (128 Runs)

| Metric | Before (R2.1) | **After (R2.2)** | Delta |
|---|---:|---:|---:|
| Mean medals collected / run | 12.79 | **13.85** | **+8.3%** |
| Mean medals missed / run | 29.55 | **28.47** | **−3.7%** |
| Mean peak medal chain (steps, 0–10) | 5.97 | **6.31** | **+5.7%** |
| Mean chain step on medal collect | 3.19 | **3.29** | **+3.1%** |
| Mean stage score | 114,398 | **117,666** | **+2.9%** |

### 3.2 Per-Cell Breakdown (8-Seed Means: `collected / missed | maxChain / avgChain | score`)

| Bot | Weapon | Stage | Before (R2.1) | **After (R2.2)** | Δ Collected |
|---|---|---|---|---|---:|
| baseline | `wpn_flamer` | `sec_1_emerald_foothills` | `13.13 / 23.63 \| 7.50 / 3.67 \| 109,574` | **`13.50 / 23.25 \| 7.00 / 3.07 \| 107,866`** | +0.37 |
| baseline | `wpn_flamer` | `sec_2_azure_armada` | `6.13 / 21.75 \| 3.75 / 2.08 \| 172,618` | **`6.25 / 21.63 \| 3.13 / 1.81 \| 170,476`** | +0.12 |
| baseline | `wpn_flamer` | `classic_s1` | `15.75 / 38.63 \| 5.75 / 2.87 \| 72,675` | **`22.13 / 32.13 \| 8.00 / 4.14 \| 84,084`** | +6.38 |
| baseline | `wpn_flamer` | `classic_s2` | `17.13 / 27.00 \| 8.50 / 4.97 \| 110,930` | **`14.88 / 29.25 \| 5.88 / 3.11 \| 101,502`** | −2.25 |
| baseline | `wpn_spread` | `sec_1_emerald_foothills` | `3.75 / 23.88 \| 2.50 / 1.57 \| 85,965` | **`4.88 / 22.75 \| 4.00 / 2.42 \| 89,899`** | +1.13 |
| baseline | `wpn_spread` | `sec_2_azure_armada` | `1.25 / 11.88 \| 1.00 / 0.70 \| 136,064` | **`3.00 / 10.13 \| 2.00 / 1.35 \| 139,527`** | +1.75 |
| baseline | `wpn_spread` | `classic_s1` | `21.63 / 34.50 \| 9.25 / 4.73 \| 72,740` | **`20.50 / 35.63 \| 9.63 / 4.62 \| 68,834`** | −1.13 |
| baseline | `wpn_spread` | `classic_s2` | `10.50 / 25.63 \| 6.63 / 3.47 \| 92,408` | **`8.38 / 27.75 \| 4.13 / 2.16 \| 84,510`** | −2.12 |
| mastered | `wpn_flamer` | `sec_1_emerald_foothills` | `8.13 / 43.13 \| 3.88 / 2.07 \| 103,914` | **`18.50 / 32.75 \| 9.25 / 5.37 \| 146,822`** | +10.37 |
| mastered | `wpn_flamer` | `sec_2_azure_armada` | `7.38 / 12.75 \| 6.38 / 3.47 \| 175,561` | **`7.50 / 12.63 \| 6.63 / 4.08 \| 185,685`** | +0.12 |
| mastered | `wpn_flamer` | `classic_s1` | `28.38 / 44.63 \| 9.38 / 4.24 \| 96,813` | **`28.88 / 44.13 \| 9.63 / 3.61 \| 88,657`** | +0.50 |
| mastered | `wpn_flamer` | `classic_s2` | `18.13 / 37.88 \| 9.88 / 4.96 \| 108,861` | **`15.75 / 40.25 \| 6.88 / 4.04 \| 117,164`** | −2.38 |
| mastered | `wpn_spread` | `sec_1_emerald_foothills` | `5.38 / 43.88 \| 4.00 / 2.38 \| 100,491` | **`11.50 / 37.75 \| 4.75 / 2.74 \| 108,237`** | +6.12 |
| mastered | `wpn_spread` | `sec_2_azure_armada` | `6.88 / 9.25 \| 4.88 / 2.91 \| 142,141` | **`8.00 / 8.13 \| 5.63 / 3.33 \| 152,029`** | +1.12 |
| mastered | `wpn_spread` | `classic_s1` | `24.38 / 44.88 \| 6.00 / 2.94 \| 90,401` | **`21.25 / 48.00 \| 5.75 / 2.47 \| 77,372`** | −3.13 |
| mastered | `wpn_spread` | `classic_s2` | `16.88 / 29.25 \| 7.00 / 3.34 \| 104,659` | **`16.75 / 29.38 \| 8.75 / 4.27 \| 109,984`** | −0.13 |

---

## 4. Balance Gates: Before (R2.1) → After (R2.2)

No balance bands were loosened.

### 4.1 75-Cell Live Boss Band (`tests/sim/v07Balance.test.ts`: live `[900, 4_200] t`, wall `<= 4_320 t`, 0 timeouts)

Direct boss-segment launches have no multi-medal squadron drops; all 29 tests in `tests/sim/v07Balance.test.ts` passed unchanged (live min `916 t`, live max `4,161 t`, wall max `4,199 t`, 0 timeouts; all 60 end builds in `[1.00×, 1.35×]`).

### 4.2 Pre-Boss Pacing Distribution (`tests/sim/pacingInvariants.test.ts`: 8 seeds × 12 cells, `< 11%` dead air, `< 180 t` streak)

All 96 cells (12 cells × 8 seeds) are **bit-identical** to R2.1:

| Weapon | Sector | R2.1 dead air / streak | **R2.2 dead air / streak** |
|---|---|---|---|
| `wpn_beam` | S1 Emerald Foothills | 7.4–10.3% / 41–55 t | **7.4–10.3% / 41–55 t** (identical) |
| `wpn_beam` | S2 Azure Armada | 9.3–10.1% / 65 t | **9.3–10.1% / 65 t** (identical) |
| `wpn_beam` | S3 Foundry Rail | 7.4–8.6% / 89–92 t | **7.4–8.6% / 89–92 t** (identical) |
| `wpn_beam` | S4 Scorched Dune | 4.4–5.9% / 57–69 t | **4.4–5.9% / 57–69 t** (identical) |
| `wpn_beam` | S5 Frostbound Perimeter | 3.5–5.0% / 42–81 t | **3.5–5.0% / 42–81 t** (identical) |
| `wpn_beam` | S6 Sky Citadel | 4.5–6.5% / 64–130 t | **4.5–6.5% / 64–130 t** (identical) |
| `wpn_spread` | S1 Emerald Foothills | 8.2–9.2% / 49–60 t | **8.2–9.2% / 49–60 t** (identical) |
| `wpn_spread` | S2 Azure Armada | 7.7–8.8% / 52 t | **7.7–8.8% / 52 t** (identical) |
| `wpn_spread` | S3 Foundry Rail | 5.7–6.6% / 72–88 t | **5.7–6.6% / 72–88 t** (identical) |
| `wpn_spread` | S4 Scorched Dune | 3.8–4.6% / 66–75 t | **3.8–4.6% / 66–75 t** (identical) |
| `wpn_spread` | S5 Frostbound Perimeter | 3.5–4.7% / 37–75 t | **3.5–4.7% / 37–75 t** (identical) |
| `wpn_spread` | S6 Sky Citadel | 3.8–4.9% / 53–71 t | **3.8–4.9% / 53–71 t** (identical) |

### 4.3 Sector 1 Timing, `lowHold` 16-Seed Gate & Straight-Ahead Parity (`tests/sim/determinism.test.ts`)

| Metric | Before (R2.1) | **After (R2.2)** | Gate |
|---|---|---|---|
| Sector 1 baseline (`20260101 / 1 / 777`) | `11,905 / 11,689 / 11,598 t` | **`11,905 / 11,689 / 11,598 t`** (identical) | `[9_600, 14_400] t` ✓ |
| Sector 1 mastered (`20260101 / 1 / 777`) | `7,718 / 7,914 / 7,547 t` | **`7,718 / 7,914 / 7,547 t`** (identical) | `<= 9_600 t` ✓ |
| 16-seed `lowHold` Spread min / median / max | `2,669 / 2,708 / 2,980 t` (`0 > 3,600`) | **`2,669 / 2,708 / 2,980 t`** (`0 > 3,600`, identical) | med `<= 3,300`, max `<= 3,900` ✓ |
| Beam vs Flamer parity (`20260101 / 1 / 777`) | `4.1% / 3.9% / 2.9%` | **`4.1% / 3.9% / 2.9%`** (identical) | `<= 35%` ✓ |

### 4.4 Full Campaign Clears (Baseline Bot, Seed `20260301`)

| Campaign | Before (R2.1) | **After (R2.2)** | Δ Clear | Deaths (R2.1 → R2.2) | Timeouts |
|---|---:|---:|---:|---|---:|
| `core:wpn_spread` | 56,562 | **56,562** | 0 | 0 → 0 | 0 |
| `core:wpn_flame` | 54,572 | **54,572** | 0 | 0 → 0 | 0 |
| `core:wpn_beam` | 59,771 | **59,771** | 0 | 0 → 0 | 0 |
| `core:wpn_seeker` | 68,522 | **68,522** | 0 | 0 → 0 | 0 |
| `core:wpn_flamer` | 56,871 | **56,871** | 0 | 0 → 0 | 0 |
| `classic:wpn_spread` | 58,521 | **58,701** | +180 (+0.3%) | 0 → 0 | 0 |
| `classic:wpn_flame` | 57,397 | **57,704** | +307 (+0.5%) | 0 → 0 | 0 |
| `classic:wpn_beam` | 60,413 | **60,139** | −274 (−0.5%) | 0 → 0 | 0 |
| `classic:wpn_seeker` | 65,738 | **66,131** | +393 (+0.6%) | 0 → 0 | 0 |
| `classic:wpn_flamer` | 59,574 | **59,579** | +5 (+0.0%) | 0 → 0 | 0 |

### 4.5 Re-Frozen Pins (Single Atomic R2.2 Freeze)

| Pin | Before (R2.1) | **After (R2.2)** |
|---|---|---|
| `CONTENT_HASH` (`tests/sim/v07Freeze.test.ts`) | `530_493_003` (`0x1f9eae4b`) | **`530_493_003`** (unchanged) |
| `SIM_SCHEMA_VERSION` | `6` | **`6`** (unchanged) |
| `GOLDEN_SECTOR_HASHES` (S1…S6) | `44a30dfe 39bb53db 936ef31d 664ee70c f2d0dc92 d12c9ec1` | **`ada20aa6` `39bb53db 936ef31d 664ee70c f2d0dc92 d12c9ec1`** *(S1 moved)* |
| `GOLDEN_CLASSIC_STAGE_HASHES` (C1…C10) | `014a983d 1f789947 5e44184b e0011ddc b11d608a 0f54a628 41c66689 4e72439a 214d2fa5 6fd5a5f8` | **`aee6c129 2fcd3461` `5e44184b e0011ddc` `3cdb6351 978f28f8` `41c66689 4e72439a` `eeb0fecd b54db42e`** *(C1, C2, C5, C6, C9, C10 moved)* |

---

## 5. Verification Gates

- `pnpm check:boundaries`: **PASS** (`0 violations`).
- `pnpm typecheck`: **PASS** (clean).
- `pnpm exec vitest run --maxWorkers=6`: **PASS — 119 / 119 test files, 2,956 / 2,956 tests passed** (0 failed, 0 skipped, 228.08 s).
- Playwright: not run per task instructions.
- Diff scope: strictly confined to `src/sim/systems/{economy,combat}.ts`, `tests/sim/bots/campaignBots.ts`, `tests/sim/pickupCluster.test.ts`, and `agents/graphics-review/wave11/f3/R2_2_REPORT.md`.
