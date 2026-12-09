# v0.9 e1: Volt Wasp speed fix, Wasp boss multiplier, Cyan Shrike single-target delivery

Branch `v09/e1o-wasp-shrike`, based on `v09/balance` (`a55f049`). Spec: `v09/m2/WEAPONS.md` §A, §C and §D
(changes 1, 4 and 5). Three commits, one per step. All numbers below were measured with the m2 harness
(`v09/m2/evidence`) driven by `evidence/vitest.e1.config.ts`. Raw rows are in `evidence/out/`.

| step | change | applied |
|---|---|---|
| 1 | `seekerSteerSpeedFx` always returns `intSqrt(vx² + vy²)` (the mask-0 Chebyshev branch is removed) | yes |
| 2 | `SEEKER_BOSS_PART_DAMAGE_BPS = 13_500`: Wasp damage on boss parts ×1.35, every tier | yes, tuned from ×1.25 |
| 3 | Shrike inner fan tightened at Lv4-6 (Lv4 62→34, Lv5 54→34, Lv6 46→30 and 68→34 Ang) | Lv4-6 only |

## 1. Wasp speed bug (`src/sim/systems/weapons/seeker.ts`)

- **Test:** `tests/sim/v06Balance.test.ts`, "bare tier (mask 0): a missile steering onto a diagonal bearing keeps
  its launch speed and lands". On the old code it fails: the minimum speed ratio is 0.
- **Calibration ghost** (`evidence/ghost.exp.ts`, `out/ghost.jsonl`): Lv1-6, 5 masks, part 60/120/200 px ahead and
  0/40/80 px to the side.
  - E(0) is now 100% of the emitted damage (95-100% at Lv6), where it used to be 0-90%.
  - `overhaulBossHitScaleBps / T(mask)` used to be 0.09-1.00. It is now 1.00, with two exceptions:
    - Salvo III gets 0.85-0.89: its +12% cadence is divided back out, as intended.
    - Lv6 gets 0.95.
  - This is sensible: an overhauled Wasp now realises T(mask) × an honest bare tier.
- **Hashes and tests:** the full suite on this commit passes 2977/2977 (base: 2976/2976, plus the new test). No
  golden or hash pin moved, which confirms the m2 claim.
- **Boss fight ticks:** see the step-2 table, "base" and "step 1" columns.

## 2. Wasp boss shortfall (`shared.ts` constant, `combat.ts` boss-part branch)

- **Where it applies:** after the boss budget rail. Only on boss parts (adds and waves are untouched), and only
  for `shot.weaponId === 'wpn_seeker'`.
- **Harness:** perfect bot, par build, seeds 1-3. Seeds barely matter here, because the bot is near-deterministic.

Wasp fight ticks / mean of the other four planes (others unchanged: FS, Lancer, Shrike, Torch):

| boss cell (par) | others' ticks | base | step 1 | ×1.25 | ×1.30 | **×1.35** | ×1.40 |
|---|---|---|---|---|---|---|---|
| Classic S2 Lv4 | 1159/998/967/906 | 1.90 | 1.34 | 1.09 | 1.05 | **1.00** | 0.98 |
| Core S2 Lv6 | 729/792/683/638 | 2.02 | 1.43 | 1.29 | 1.14 | **1.14** | 1.06 |
| Classic S3 Lv5 | 912/820/663/657 | 2.03 | 1.44 | 1.15 | 1.11 | **1.06** | 0.97 |
| Core S1 Lv3 (bare) | 1446/1199/1202/1072 | 2.58 | 1.63 | 1.32 | 1.24 | **1.16** | 1.24 |
| *check:* Core S1 Lv4 | 1024/899/899/857 | - | 1.54 | - | 1.24 | 1.19 | 1.17 |
| *check:* Core S2 Lv4 | 1467/1542/1487/1281 | - | 1.47 | - | 1.11 | 1.13 | 1.06 |
| *check:* Core S3 Lv5 | 1263/1407/1018/1094 | - | 1.72 | - | 1.25 | 1.23 | 1.19 |
| *check:* Classic S4 Lv6 | 724/630/584/548 | - | 1.40 | - | 1.19 | 1.13 | 1.12 |

- **Result of the approved ×1.25:** two of the four target cells are left at 1.29-1.32×.
- **Why ×1.35:** it is the only value with all four target cells inside about 0.95-1.15× (1.00-1.16).
- **The response is not linear:**
  - Core S2 Lv6 is partly time-gated: part damage is constant, but ticks fall only ×0.90 for ×1.25.
  - Core S1 Lv3 gets *slower* from ×1.35 to ×1.40 (1430 → 1524 ticks), probably a phase-timing step.
- **Waves:** Wasp human-bot waves (Core S1 and S2, Lv1/3/4/6 par, 3 seeds) are bit-identical before and after,
  24/24 runs (`out/waves_wasp_*.jsonl`).
- **With step 3 also applied** (the Shrike's own boss ticks change, see §3), the final Wasp / mean(4) is:
  - Target cells: Classic S2 Lv4 1.00, Classic S3 Lv5 1.07, Core S1 Lv3 1.16, Core S2 Lv6 1.15.
  - Check cells: Core S1 Lv4 1.21, Core S2 Lv4 1.13, Core S3 Lv5 1.23, Classic S4 Lv6 1.12.

## 3. Shrike single-target delivery (`src/content/weapons.ts`)

- **How a lane hits:** a pellet lane lands on the scout dummy at 120 px only when its half-angle is ≤ 17 Ang
  (10 px target radius + 3 px pellet radius). Each lane pair therefore adds a fixed step, all or nothing.
- **The flat ≥ 0.90 min/max damage rule** (a v0.7 user-locked gate) leaves no room to raise the centre lane's
  share.
- **Variants measured:**
  - `t1`: even spacing; also moves Lv1 and the inner pairs that already hit.
  - `m1`: only the pairs that must move.
- **Applied:** `m1` for Lv4-6.

| Lv | emitted HP/s | delivered @120 px before → after | 200 px ahead, dx 80 / 100 before → after |
|---|---|---|---|
| 1 | 200 | 70 (35%) → unchanged | 0 / 0 |
| 2 | 322 | 197 (61%) → unchanged | 0 / 0 |
| 3 | 492 | 253 (51%) → unchanged | 54 / 0 |
| 4 | 671 | 278 (41%) → **410 (61%)** | 59 / 59 → 59 / 59 |
| 5 | 943 | 374 (40%) → **518 (55%)** | 130 / 64 → 130 / 64 |
| 6 | 1237 | 377 (30%) → **668 (54%)** | 131 / 129 → 131 / 129 |

- **Lv1 is not applied.** The only steps available are 35% and 100%. With `t1` (44→34 Ang), Lv1 goes to 199 HP/s
  at 120 px, and Core S1 human kill % goes from 37.5 to 38.0. Lv1 is an owner call.
- **Lv3 is not applied:** it is already 51%, and the next step is 76%.
- **Cost:** a hole appears 200 px ahead at dx 40: Lv4 62 → 0 and Lv6 135 → 0 HP/s. Lv5 drops 133 → 66.
  - Torch Lv6 still has 0 at dx ≥ 60.
  - Shrike stays the only plane with damage at 80-120 px to the side.

**Human-bot waves, HP-weighted kill %:** 9 seeds (`out/waves_spread_*_all.jsonl`). Lv2-3 are 3 seeds and identical.

| | Lv4 | Lv4 flak1 | Lv5 | Lv5 flak2 | Lv6 | Lv6 flak3+rico1 |
|---|---|---|---|---|---|---|
| Core S1 before → after | 72.1 → 74.7 | 75.1 → 76.1 | 80.3 → 80.3 | 87.0 → 89.0 | 86.5 → 85.9 | 90.9 → 90.6 |
| Core S2 before → after | 51.6 → 53.4 | 61.8 → 60.5 | 69.1 → 68.8 | 80.6 → 81.1 | 78.2 → 76.8 | 87.3 → 86.6 |

All changes are within ±2.6 points, and the per-seed spread is ±3-7 points.

**Shrike boss fight ticks** (par, same 8 cells as §2, `out/boss*_spread_after.jsonl`) change by −6% to +2%:

| cell | Classic S2 Lv4 | Core S2 Lv6 | Classic S3 Lv5 | Core S1 Lv3 | Classic S4 Lv6 | Core S1 Lv4 | Core S2 Lv4 | Core S3 Lv5 |
|---|---|---|---|---|---|---|---|---|
| ticks, before → after | 967 → 958 | 683 → 645 | 663 → 659 | 1202 → 1202 | 584 → 595 | 899 → 846 | 1487 → 1456 | 1018 → 1013 |

## Tests (`pnpm exec vitest run --maxWorkers=6`)

Before the full-suite runs: `pnpm check:boundaries` and `pnpm typecheck` both pass.

**Full-suite results:**
- Base: 2976/2976.
- Step 1: 2977/2977, including the new test.
- Step 1 + 2: 2977/2977.
- Final tree (steps 1-3): 2973/2977.

**The four failures on the final tree all come from step 3 (Shrike content), and all are pins:**

| test | kind |
|---|---|
| `v07Freeze` › CONTENT_HASH literal | hash pin |
| `determinism` › GOLDEN_SECTOR_HASHES | golden hash pin (the goldens fly `wpn_spread`) |
| `determinism` › GOLDEN_CLASSIC_STAGE_HASHES | golden hash pin |
| `render/v07Baselines` › 2P Lv6 Shrike+Shrike exact coverage pins | frozen snapshot value |

- **The render pins:**
  - Base pin: 15,171 → 13,726 px.
  - Worst Capstone build: 17,955 → 16,823 px.
  - The test's real gate still holds: the worst build is at 17.3%, against the 50% ceiling.

**One test fixture was updated:** `refitBuildcraft` › wpn_spread family-0 Capstone.
- The fixture parks the pilot at 268 px, but the playfield clamp holds it at 253 px. That puts the "beside the
  path" non-boss foe directly in front of the pilot.
- The tighter ±15 and ±17 Ang lanes were absorbed by that foe, so the boss part took 0 damage.
- The old ±23 Ang lane used to graze past the foe and deliver about 200 HP.
- The fix moves the part and the foe 15 px left, to the geometry the comment describes. All 5 planes pass.

## Not measured

- Real humans.
- Campaign (level-timed) boss runs.
- Visual read of the tighter Lv4-6 fan: the Lv6 inner pairs at ±12, ±15 and ±17 Ang will look like a dense core.
