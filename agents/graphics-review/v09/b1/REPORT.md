# v0.9 b1 — Classic boss HP ("half-way"), human-bot gates, single re-freeze, final re-measure

Branch `v09/b1o-classic-bosses-freeze` on `v09/balance` (`f4e4528`, e1 + e2 + e3 merged). Three commits:
`d59e3fc` (Classic content), `1425991` (human-bot gates), `fe7d0e0` (re-freeze + low-hold re-scope), plus this report.
All runs: human-like bots (`tests/sim/bots/humanBots.ts`), Threat 0, solo, continuous campaign, seeds `101·k`
(k = 1..12 is `DEFAULT_SEEDS_12`). Boss fight seconds = engaged `world.boss.elapsedTicks / 60`, over fights that ended.

## 0. Headlines

- **Classic C4–C9 boss HP raised 1.18×–1.70×. C2, C3 and C10 are unchanged.** After e2, Fire Shark (the Classic
  plane) already fights C2 / C3 / C10 for 54 / 91 / 77 s, at or above the band. The `average` Fire Shark fights now
  ramp 41 → 54 s over C4–C9 (they were 28–46 s).
- **Classic timeouts:** C3 8,100; C6–C9 6,000; C10 7,200; others stay 5,400. There were **0 timeouts in 336 runs** on
  the final tree; the base tree had 86 in 192 Fire Shark runs.
- **Classic `average` Fire Shark full clear: 71.9 % over 192 seeds (base 72.9 %).** The canonical 12 seeds give
  7/12 = 58 % (base 8/12 = 67 %), but 12 seeds is noise-dominated (§1.4). The ≥ 70 % floor holds on the large sample.
  It was 83 % at m1; e2 is what moved it.
- **New major finding: Core `average` Fire Shark collapsed to 1/12** (e3 measured 8/12). This is an e2 × e3
  interaction: the S1 Colossus at Lv 3 now takes 84 s and kills 5 of 12 runs. See §4.2. Not fixed here (weapon scope).
- **Suite:** `check:boundaries` and `typecheck` pass; vitest **2,979 / 2,979** (123 files, `--maxWorkers=6`, 198 s);
  `pnpm build` passes; opt-in gates 12 / 12; Playwright chromium 44 / 44 (one known latency flake passed on re-run).

## 1. Task 1 — Classic boss HP and timeouts

### 1.1 Values (old → new)

| stage | boss | `bossHpMultBps` | effective Refit HP | `timeoutTicks` | m1 full proposal | midpoint |
|---|---|---|---:|---|---:|---:|
| C2 | Gantry | 7,840 (unchanged) | 7,902.7 | 5,400 (unchanged) | 9,000 | 8,420 |
| C3 | Battleship | 14,500 (unchanged) | 8,212.8 | 5,400 → **8,100** | 18,000 | 16,250 |
| C4 | Rail Dome | 6,800 → **8,000** | 9,139 → 10,752 | 5,400 (unchanged) | 12,200 | 9,500 |
| C5 | Hover Tank | 14,200 → **15,500** | 9,997 → 10,912 | 5,400 (unchanged) | 20,500 | 17,350 |
| C6 | Super Bomber | 11,400 → **19,400** | 10,579 → 18,003 | 5,400 → **6,000** | 25,000 | 18,200 |
| C7 | Bomber Trio | 11,700 → **20,500** | 11,232 → 19,680 | 5,400 → **6,000** | 27,500 | 19,600 |
| C8 | Carrier | 14,500 → **24,200** | 11,832 → 19,747 | 5,400 → **6,000** | 31,500 | 23,000 |
| C9 | Hovercraft Trio | 7,500 → **12,400** | 12,480 → 20,634 | 5,400 → **6,000** | 16,100 | 11,800 |
| C10 | Mega Fortress (3-phase) | 10,700 (unchanged) | 13,096.8 | 5,400 → **7,200** | 23,000 | 16,850 |

C1 has no end boss (two mini-bosses only); it is left alone.

Timeouts are implemented as an optional `ClassicBossOpts.timeoutTicks` (default `CLASSIC_BOSS_TIMEOUT_TICKS` = 5,400).
The sizing rule is `timeout ≥ 1.4 × the slowest plane's mean average-bot fight` and above every measured single fight.

- **C3:** Fire Shark mean 91.4 s × 1.4 = 128 s, so 135 s. The worst single fight is 123 s.
- **C10:** 77.3 × 1.4 = 108 s, so 120 s, aligned with the Core 7,200. The worst single fight is 96 s.
- **C6–C9:** 5,400 would already give 1.49–1.7× (slowest plane: Shrike, 49–59 s). They get 6,000 for ≥ 1.65×
  headroom.
- **C2 / C4 / C5:** already ≥ 1.6× at 5,400.

C5 is 15,500, not 15,400. At 15,400, `bossBudgets` "Arcade Pure composes 0.85×" fails by 1 sub-HP: the sim composes
`scaleBps(cap, scaleBps(stage, 8500))` and the test composes `scaleBps(scaleBps(cap, stage), 8500)`. 15,500 rounds the
same both ways. C4 and C6–C9 were checked the same way.

### 1.2 Why C2 / C3 / C10 were not buffed

I measured first on this tree (`data/classic_before_uncapped.jsonl`, timeouts lifted).

- **Fire Shark is now the slowest boss killer by far.** It is +25–75 % slower than in m1: C2 40.5 → 53.8 s,
  C3 71.9 → 90.1 s, C10 47.5 → 79.1 s. e2 predicted +6.6 % with its perfect bot; the human bot stands off further, so the
  centre-DPS cut costs more.
- **The midpoint values would push Fire Shark to about 93 s on C3 and over 120 s on C10.** So:
  - I tuned per boss on Fire Shark (as the brief asks), with C4 → C9 ramping toward the upper end of the band.
  - I left C2, C3 and C10 alone. Lowering them would be a nerf, which was not approved.
- **Owner call:** Fire Shark C3 at ~91 s is an outlier (other planes 17–53 s). Bringing Fire Shark to 55 s on C3 would
  need about 9,600 bps, which would make C3 trivial for Wasp (11 s).

### 1.3 Fight seconds before → after (`average`)

Fire Shark over 192 seeds (base runs had 86 timeouts capping C3/C10 at 90 s; natural base C3 = 90.1, C10 = 79.1 on
12 uncapped seeds):

| | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Fire Shark before | 54.1 | 83.2* | 35.1 | 46.0 | 28.2 | 27.2 | 31.9 | 32.5 | 75.5* |
| **Fire Shark after** | 54.1 | 91.4 | **41.3** | **50.3** | **47.0** | **47.0** | **53.6** | **53.2** | 77.3 |
| 5-plane mean before (12 seeds, uncapped) | 38.0 | 48.6 | 26.1 | 34.4 | 23.6 | 23.2 | 25.1 | 28.1 | 44.8 |
| **5-plane mean after** (12 seeds) | 38.0 | 48.6 | 31.0 | 38.5 | 39.8 | 40.2 | 45.1 | 47.2 | 42.4 |

\* capped by the 90 s timeout.

Per plane after (12 seeds, `average`, C2..C10):

| plane | C2–C10 mean fight seconds |
|---|---|
| Fire Shark | 54 / 90 / 42 / 49 / 47 / 48 / 54 / 55 / 74 |
| Lancer | 31 / 53 / 27 / 37 / 35 / 36 / 39 / 42 / 49 |
| Shrike | 49 / 35 / 38 / 49 / 53 / 49 / 59 / 59 / 33 |
| Wasp | 19 / 17 / 16 / 15 / 24 / 26 / 25 / 28 / 17 |
| Torch | 37 / 48 / 33 / 42 / 41 / 43 / 48 / 53 / 41 |

The `skilled` Fire Shark C4–C9 fights are now 25–37 s; they were 19–25 s. Full tables: `data/tables.md`.

### 1.4 Fire Shark clear rate (≥ 70 % constraint)

| sample | base (`f4e4528`) | final |
|---|---:|---:|
| 12 seeds (`DEFAULT_SEEDS_12`) | 8/12 (67 %) | 7/12 (58 %) |
| seeds k = 1..96 | 67/96 (70 %) | 63/96 (66 %) |
| seeds k = 97..192 | 73/96 (76 %) | 75/96 (78 %) |
| **192 seeds** | **140/192 (72.9 %)** | **138/192 (71.9 %)** |
| boss timeouts | 86 | 0 |

The runs are chaotic. Near-identical HP sets gave 8/12 to 12/12 on the same 12 seeds, and 21/24 vs 15/24 on the same
24 seeds. A 1-point difference over 192 seeds is inside the noise.

What did change with the buff:

- Lives at C10 arrival are 3.41 vs 3.51.
- There are slightly more C6–C9 deaths.
- Base deaths at C3 / C10 by timeout are gone.

I also measured a backed-off variant D (C6–C9 at about 40–46 s): 67/96 on seeds 1–96, against 63/96 for the final values
on the same seeds. That is also within noise, so I kept the final values. Almost all failures are C10 *stage* deaths
(lives drain before the boss), as at m1.

### 1.5 Gates moved by Task 1 (old → new, why)

| gate | old | new | why |
|---|---|---|---|
| `classicStages1to5` locked C2–C5 mult and band | 7,840 / 14,500 / 6,800 / 14,200 in [6,800, 14,500] | 7,840 / 14,500 / 8,000 / 15,500 in [7,840, 15,500] | new values |
| `classicStages6to10` locked C6–C10 mult and band | 11,400 / 11,700 / 14,500 / 7,500 / 10,700 in [7,500, 14,500] | 19,400 / 20,500 / 24,200 / 12,400 / 10,700 in [10,700, 24,200] | new values |
| effective-HP strict ladder (`classicStages1to5`, `classicStages6to10`, `v07TtkEnvelope`) | strictly increasing C2 → C10 | **strictly increasing C2 → C9**; C10 pinned at 13,096.8 and exempt | **Weakened.** C10 is a 3-phase, time-gated finale: at 13.1 k HP it is already the longest fight (Fire Shark 77 s). Keeping it above C9 (20.6 k) would need ≥ 16,900 bps, which means about 125 s fights. Fight length is now gated live instead (§2). |
| `v07TtkEnvelope` Classic band (15, 70) s and extremes 15.05–69.80 s | unchanged | unchanged, green | The analytic Classic max is still C3/C10 (untouched); the buffed C4–C9 cells stay below 69.8 s. |
| `v07Balance` Classic `LIVE_BOSS_MAX_TICKS` 4,200 | unchanged | unchanged, green | The point-blank `baseline` bot at par still beats every buffed boss inside 70 s. |

## 2. Task 2 — human-bot gates (thresholds = measured on the final tree minus a stated margin)

The default suite (always on) runs them in ~15 s, in parallel files.

- **`humanBalance.test.ts`, Classic gate.**
  - Setup: `average` Fire Shark, seeds 404 and 505. These seeds were chosen because both reach and clear C10, so all
    9 bosses are fought.
  - Asserts:
    - both runs end in Victory with 0 timeouts;
    - every fight satisfies `fight × 1.4 ≤ timeout`;
    - every C4–C9 fight lies in [35, 62] s (measured 38–66 s single fights over 48 seeds; 39–65 on these two seeds).
- **`humanBalanceCore.test.ts`, Core smoke gate.**
  - Setup: `skilled` Fire Shark, seed 101.
  - Asserts: S1 → S6 clear, 0 timeouts, every fight ×1.25 ≤ timeout.

Opt-in gates (`HUMAN_BALANCE_GATES=1`; the Classic and Core halves are in the two files above):

| gate | measured | threshold | margin rule |
|---|---|---|---|
| Classic `average` Fire Shark, 48 seeds | 30/48 (62.5 %); 192-seed estimate 71.9 % | ≥ 24/48 | about 2 SE |
| Classic `average` per plane, 12 seeds (FS / Lancer / Shrike / Wasp / Torch) | 7 / 11 / 8 / 11 / 12 | ≥ 4 / 8 / 5 / 8 / 9 | −3 of 12 |
| Classic `average` 5-plane mean | 82 % | [65 %, 95 %] | the upper cap catches re-trivialisation |
| Classic `average` parity spread (max − min) | 42 pp | ≤ 59 pp | +2 seeds |
| Classic `average` boss timeouts / headroom / Fire Shark C4–C9 means | 0 / ≥ 1.47× / 41–54 s | 0 / ≥ 1.4× / [35, 62] s | |
| Core `average` per plane, 12 seeds | 1 / 4 / 4 / 10 / 9 | ≥ 0 / 1 / 1 / 7 / 6 | −3 of 12, clipped at 0 |
| Core `average` 5-plane mean | 47 % | ≥ 30 % | |
| Core `average` parity spread | 75 pp | ≤ 92 pp | +2 seeds |
| Core `average` boss timeouts / headroom | 0 / ≥ 1.40× | 0 / ≥ 1.25× | Core timeouts were sized by e3 |
| `skilled`, both campaigns, 6 seeds per plane | 6/6 everywhere | ≥ 5/6 | −1 |

**Honest caveats:**

- **The Core Fire Shark floor (0) and the Core spread cap (92 pp) are deliberately loose.** They encode today's
  Fire Shark collapse (§4.2) as a ratchet and should be tightened when it is fixed. Target: spread ≤ 40 pp and
  Fire Shark ≥ 5/12.
- **12-seed clear counts move ±2–3 seeds on any content change** (§1.4), which is why the margins are 25 pp.
- **m1 §6's per-stage gates are not added.** These are the on-screen, kill %, leak and hits/min gates. They need
  par-entry single-stage probes, which would be a separate, slower harness.

## 3. Task 3 — single re-freeze

The base tree failed 7 tests, all explained by e1 / e2 / e3. Task 1 added 6 content-gate failures, handled in §1.5. Each
failure was confirmed before re-pinning:

- **`CONTENT_HASH` 533,349,437 → 111,645,795.**
  - Pure content hash (e1 + e2 + e3 + b1). The base tree is 453,266,601.
- **`GOLDEN_SECTOR_HASHES` (6) and `GOLDEN_CLASSIC_STAGE_HASHES` (10) re-pinned.**
  - The golden `finalStateHash` includes `world.contentHash`, so every golden moves with the content hash.
  - Gameplay identity check, same procedure as `4cb9972` (`goldenIdentity.exp.ts`, `data/golden_identity.jsonl`): I
    replayed every golden window with `contentHash` forced to 0 on pre-v0.9 `a55f049`, on base `f4e4528` and on the
    final tree.
  - All 10 Classic stages and Core S1 are byte-identical across all three trees.
  - Core S2–S6 differ only between pre-v0.9 and base. That is the e3 HP re-curve; the goldens fly Spread at
    Lv 1–3, so they are not affected by e1's Lv 4–6 fan.
  - Base → final is identical everywhere. The b1 boss changes lie beyond the 1,000-tick window.
  - The browser goldens (`tests/e2e/v10.spec.ts`) read the same constants live.
- **`render/v07Baselines` 2P Lv 6 exact coverage pins:**

  | pairing | base / worst build | cause |
  |---|---|---|
  | Shrike | 15,171 / 17,955 → 13,726 / 16,823 | e1 tighter Lv 4–6 fan, as e1 reported |
  | Fire Shark | 21,704 / 23,759 → 19,826 / 23,049 | e2 |
  | Bulwark + Fire Shark | 18,327 / 19,877 → 17,313 / 19,610 | e2 |

  All are far under the 48,600 px ceiling and the 27,239 px Lancer headline, which is unchanged.
- **`determinism` low-hold gate (a gate, not a pin; re-scoped).**
  - Old assertion: Beam vs Flamer Colossus fight parity ≤ 35 % ("twin static cores").
  - What broke it:
    - e2 moves about 45 % of Fire Shark damage into 170–190 px flanks that cannot reach Colossus from y ≥ 280 px. At
      the e2 merge, Flamer went 2,047 → 2,789 t.
    - e3 then sped Beam up to 1,427 t (more P in S1).
    - Measured parity is now 35 / 64 / 68 % across the 3 seeds.
  - New assertion:
    - the wide-flame Fire Shark clears inside **3,300 t** (measured max 2,891);
    - it is **never faster than Beam** at low hold, the same contract as Spread.
  - The stage kill-rate ±30 % parity and every other assertion are unchanged. The test title was updated to match.
  - **This weakens the old gate; flagged for the owner.**
- **No replay golden files, snapshots or other pins moved.**

After the re-freeze, the suite is green: `pnpm check:boundaries` (0 violations), `pnpm typecheck`,
`vitest run --maxWorkers=6` **2,979 passed / 0 failed** (base: 2,970 / 7), and `pnpm build` (web bundle check passed).

## 4. Task 4 — final re-measure (12 seeds, Threat 0)

### 4.1 Full-campaign clear rate and death histogram

| campaign | preset | Fire Shark | Prism Lancer | Cyan Shrike | Volt Wasp | Torch Bulwark | mean |
|---|---|---:|---:|---:|---:|---:|---:|
| Classic | `average` | 7/12 (58 %) | 11/12 (92 %) | 8/12 (67 %) | 11/12 (92 %) | 12/12 (100 %) | 82 % |
| Classic | `skilled` | 12/12 | 12/12 | 12/12 | 12/12 | 12/12 | 100 % |
| Core | `average` | **1/12 (8 %)** | 4/12 (33 %) | 4/12 (33 %) | 10/12 (83 %) | 9/12 (75 %) | 47 % |
| Core | `skilled` | 12/12 | 12/12 | 12/12 | 12/12 | 12/12 | 100 % |

Deaths are in-stage unless marked "boss".

- **Classic `average` (C1..C10):**
  - Fire Shark 5 × C10.
  - Lancer 1 × C10.
  - Shrike 1 × C9 (boss) and 3 × C10.
  - Wasp 1 × C10.
  - Torch none.
- **Core `average` (S1..S6):**
  - Fire Shark: S1 6 (5 of them in the boss), S2 3, S6 2.
  - Lancer: S2 5, S6 3.
  - Shrike: S2 2, S3 1 (boss), S5 1, S6 4.
  - Wasp: S2 1, S6 1.
  - Torch: S2 1, S6 2.
- **`skilled`:** no deaths anywhere.

The 192-seed Classic Fire Shark estimate is 71.9 % (§1.4). Classic boss fight seconds per plane are in §1.3; skilled and
Core are in `data/tables.md`.

Core `average` boss fight seconds, S1..S6:

| plane | S1–S6 mean fight seconds |
|---|---|
| Fire Shark | 84 / 85 / 56 / 58 / 85 / 80 |
| Lancer | 50 / 41 / 41 / 49 / 64 / 50 |
| Shrike | 70 / 75 / 57 / 62 / 79 / 85 |
| Wasp | 37 / 31 / 23 / 28 / 34 / 28 |
| Torch | 58 / 58 / 50 / 61 / 80 / 64 |

0 timeouts. The Core boss timeouts (7,200) keep ≥ 1.40× headroom over every plane's mean.

### 4.2 Plane outliers (> ~20 pp from the others in Core)

**Fire Shark (new, largest).**

- **Numbers:** 1/12, against e3's 8/12. Re-run on the e3-only tree (`657785a`, `data/e3only_core.jsonl`): Fire Shark
  8/12, with an S1 boss fight of 59 s. On the merged tree it is 84 s, and 5 of 12 runs die inside the S1 Colossus fight
  at Lv 3.
- **Cause:** e2's wide flames cut Lv 3 centre single-target DPS 340 → 228 HP/s. e2 never ran campaign play.
- **Also affected:** Classic C3 (91 s) and the low-hold gate (§3).
- **Recommendation:** this needs a weapon-side look (Lv 1–3 centre share, or flank reach on bosses) before v0.9 ships.
  It is out of this task's scope, so not changed.

**Prism Lancer (33 %; 42 % = 10/24 on 24 seeds).** Diagnosed on `data/diag_core.jsonl`:

| metric | Lancer | other non-Fire-Shark planes |
|---|---|---|
| S1 hits/min | 1.16 | 0.20–0.61 |
| S1 deaths per run | 0.92 | 0–0.25 |
| lives on S2 arrival | 1.75 | 2.2–3.0 |

- **Where it dies:**
  - 5 of 12 die in S2, 3 of them in the first quarter of the stage (death fractions 0.06 / 0.06 / 0.23).
  - The other 3 die in S6.
- **S1 offence is normal:** kill % 77.9 vs 75–88 for the others.
- **Why it gets hit more is not measured.** My hypothesis is that a single-lane beam forces the pilot to sit under its
  target, inside aimed fire.
- **Smallest single change measured** (counterfactual `weaponPlanes` override, 24 seeds, not applied):

  | change | Lancer Core `average` clear |
  |---|---:|
  | none (baseline) | 10/24 (42 %) |
  | `startBombs` 1 → 2 (`maxBombs` is already 2) | **18/24 (75 %)**, inside the 75–83 % of Torch / Wasp |
  | 2 shield charges | 21/24 (88 %); overshoots and copies Torch's chassis identity |

  **Recommendation:** Lancer `startBombs` 2.

**Cyan Shrike** is also at 33 % (e3 measured 50 % before e1 landed). It is within ±2 seeds, so not separately
investigated.

## 5. Other checks

- **Opt-in gates** (`HUMAN_BALANCE_GATES=1`, both files, 2 workers): **12 / 12 passed**, 910 s wall
  (`data/optin_gates.txt`).
- **Playwright** (`--project=chromium`):
  - Full run: 43 passed, 1 failed (`data/playwright.txt`, 2.2 min). The failure was the known
    `v01a.spec.ts:107` latency p95 flake; the run shared the CPU with the opt-in gates.
  - Re-run of `v01a.spec.ts` alone: 2 / 2 passed (`data/playwright_v01a_rerun.txt`).

## 6. Not measured

- Real humans.
- `novice` preset.
- Threat 1–5.
- 2P co-op.
- Arcade Pure live fights: analytic cells only, via `v07TtkEnvelope`.
- m1 §6 per-stage feel gates (on-screen, kill %, leak, hits/min).
- Why Lancer takes more S1 hits (hypothesis only).
- A Fire Shark weapon fix for Core.
- Shrike's Core drop vs e3 (noise vs e1) is not isolated.

## Reproduce

- **Campaign runs:**
  - `agents/graphics-review/v09/b1/run.sh <label> classic|core "<presets>" "<weapons>" [shards]` (env `SEEDS`,
    `BOSS_MULT` = C2..C10 list, `TIMEOUT`, `PLANE_OVERRIDE`) → `data/<label>.jsonl`.
  - Summarise with `python3 -I summarize.py data/<label>.jsonl`.
- **Golden identity:** `TREE=x EXP_OUT=<file> pnpm exec vitest run -c agents/graphics-review/v09/b1/vitest.b1.config.ts
  agents/graphics-review/v09/b1/goldenIdentity.exp.ts`.
- **Data labels:**
  - `classic_before*`: base tree.
  - `sweepA` / `B` / `C` / `D`: candidate HP sets.
  - `final_*`: committed tree.
  - `before_fs96*`: base values via counterfactual registry.
  - `lancer_*`: Lancer candidates.
  - `suite_base.txt` / `suite_final.txt`: full-suite logs.
