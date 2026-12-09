# v0.9 e3 — Core HP re-curve, +1 P in S1/S2, Core boss timeouts 7,200

Spec: `agents/graphics-review/v09/m1/REPORT.md` §4.2–4.4 and §5 (Core bosses). Core campaign only; Classic, weapons, enemy cooldowns and the S6 mini-boss are untouched.

## Content changes
- Combat `hpScaleBps` per sector: S1 `10_000 (seg0 6_000)` → **`6_000` for the whole sector** (new `S1_HP` const), S2 `15_000 → 8_000`, S3 `22_000 → 11_000`, S4 `29_000 → 14_000`, S5 `35_000 → 17_000`, S6 `40_000 → 19_500`. Exempt carriers (supply caches, P carriers, Zeppelin) stay `10_000`; mini-bosses keep their authored values.
- Extra P: one dedicated **red blimp** (guaranteed `power`, `hover_then_leave`, `10_000`, same event shape as the seg0 blimp) in the mid-sector fixed set piece: S1 seg2 @330t (x 5_000), S2 seg3 @480t (x 7_000). S1 and S2 now carry 5 stage P + 1 boss P = 6 (Lv 4 needs 6).
  - First try was to put the drop on an existing single mid-sector missile corvette. That was rejected on measurement: the corvette (180 HP, left edge) died in only 19/48 `average` and 32/48 `skilled` S1 runs, while every blimp died in 39/45 to 48/48 runs. With the corvette the `average` 4-plane clear rate was 31.2%; with the blimp it is 56.2% (`data/after_corvette_rejected_tables.md`).
- Core boss `timeoutTicks` → **7,200** for all six bosses (S1 through `SECTOR1_BOSS_TIMEOUT_TICKS` in `src/sim/constants.ts`, S2–S6 as literals in `bosses.ts`). Boss HP is unchanged.

## Measured (human presets, Threat 0, continuous S1→S6, 12 seeds × 4 non-Wasp planes)
| | before | after |
|---|---:|---:|
| `average` 4-plane clear | **1/48 (2.1%)** | **27/48 (56.2%)**: Fire Shark 66.7, Prism Lancer 33.3, Cyan Shrike 50.0, Torch Bulwark 75.0 |
| `skilled` 4-plane clear | **42/48 (87.5%)** | **48/48 (100%)** |
| `average` deaths S1/S2/S3/S4/S5/S6 | 12/30/2/1/1/1 | 1/12/0/1/0/7 |
| `average` mean arrival Lv S1..S6 | 1.00 2.97 4.00 5.00 6.00 6.00 | 1.00 3.02 4.69 5.40 6.00 6.00 |
| `skilled` mean arrival Lv S1..S6 | 1.00 3.00 4.05 5.02 6.00 6.00 | 1.00 3.40 4.85 5.60 6.00 6.00 |
| boss timeouts (all runs) | 2 | 0 (11 of 521 fights ran > 90 s, max 102 s) |

The m1 prediction for this package without the cooldown change was 60.4% `average`; measured 56.2%. Full per-plane tables: `data/before_tables.md`, `data/after_tables.md`. The `before` run reproduces the m1 baseline exactly (2.1% / 87.5%).

**S2 arrival is still mostly Lv 3** (`average` 46/48 runs, `skilled` 29/48). The S1 diagnostic (`pDiag.exp.ts`, `data/pdiag_s1.txt`) shows why: the bot rarely collects the boss Phase-2 P. Its pickup rule will not divert under boss fire, so that blimp is killed but its icon is lost. A player who collects everything does arrive at S2 at Lv 4.

## Gates touched (old → new)
- `pacingInvariants` `EXPECTED_COMBAT_HP_SCALE`: `[10_000,15_000,22_000,29_000,35_000,40_000]` + seg0 `6_000` → `[6_000,8_000,11_000,14_000,17_000,19_500]`; `EXPECTED_S1_SEG0_COMBAT_HP_SCALE` deleted.
- `pacingInvariants` total P drops per sector: `<= 5` → `<= 6` (stage `<= 5` unchanged).
- `pacingInvariants` Lv 6 dead-air ratio: flat `< 11%` with S1 seg0 + 285 t seg1 exclusion → per-sector cap **S1 22%, S2 16%, S3 19%, S4–S6 11%**, no exclusion. Measured worst after: S1 Spread 20.55%, S2 Beam 14.54%, S3 Beam 17.84%, S4 Beam 10.11% (`data/deadair_*.txt`). `CORE_S1_LV6_SEG1_CARRYOVER_TICKS` and the seg0 exclusion are **removed**: even with them, S1 Spread measured 14.67%, so they no longer hold S1 under 11%. The < 180 t empty-streak gate is unchanged (worst 105 t).
- `sectors2to4` `BASELINE_MIN_TICKS`: `9_900 → 9_400` (worst measured 9,677 t, S2 Beam).
- `campaignClear` S5/S6 `BASELINE_MIN_TICKS`: `10_800 → 10_200` (worst 10,552 t, S5 Flame Lv 4).
- Boss timeout pins in `sectors2to4` (S2/S3/S4) and `campaignClear` (S5/S6): `5_400/5_100` → `7_200`.
- `determinism` mastered S1 pre-boss `pIconsInTier`: `1 → 2` (5 stage P).
- `refitBuildcraft` mastered S1→S2: 2 → 3 bay picks and 1 → 2 modules (the bot now downs the HP-exempt S1 Zeppelin; confirmed against HEAD: 2 picks / 1 module before).
- No Core TTK envelope failed.

## Reproduce
`agents/graphics-review/v09/e3/run.sh <label>` (8 parallel shards → `data/<label>.jsonl`), then `python3 -I agents/graphics-review/v09/e3/summarize.py data/<label>.jsonl`. Dead air / timing: `EXP_OUT=<file> pnpm exec vitest run -c agents/graphics-review/v09/e3/vitest.e3.config.ts agents/graphics-review/v09/e3/{deadAir,timing}.exp.ts`. Before values were measured on a detached worktree at `a55f049`.
