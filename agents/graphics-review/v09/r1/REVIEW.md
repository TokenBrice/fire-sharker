# v0.9 r1 — independent pre-merge review of `v09/balance`

Reviewed tree: `d6d0033` (`git diff main...HEAD -- src tests`, 48 files). Reviewer did not change `src/` or `tests/`.
Experiment scripts and raw output are next to this file in `exp/` (not committed; see §5).

**Verdict: merge after fixes.** Correctness and determinism of the sim changes are sound: integer-only, no floats or
`Math.random` in `src/sim`, boundary check clean, Wasp multiplier applied once and only on boss parts. No blockers. Five
should-fix findings: one unlisted Overhaul change with wrong player-facing text, one render/sim width mismatch, three
small delivered-DPS inversions, and one gate that does not model the new Wasp multiplier. The balance flags in §3 are
owner calls, not merge blockers.

Suite (run once, this tree): `pnpm check:boundaries` pass (0 violations), `pnpm typecheck` pass,
`pnpm exec vitest run --maxWorkers=6` **124 files, 2,982 / 2,982 passed**, 213 s. This matches the c1 §11.7 claim.

Tags: **CONFIRMED** = reproduced by running code or an existing passing test pins the behaviour. **SUSPECTED** = from
reading only.

---

## 1. Findings

### Blockers

None.

### Should-fix

**S1. Hydra Sweep Overhaul silently changed at every level; its card text is now false. CONFIRMED.**
`src/content/weaponUpgrades.ts:754-759`, `src/sim/systems/weapons/flamer.ts:197-201, 216-228`,
`tests/sim/overhaulPrimitives.test.ts:1065-1105`.
- Every Fire Shark tier now has sweep emitters, so `tierHasSweepEmitters` is always true. This has two effects:
  - The Lv1–2 "fallback sweeping pair" is now dead code. Hydra I at Lv1–2 loses that pair, which added
    2 × 250 sub per volley on waves (about +53% of the Lv1 volley). In its place it gets ember darts on every 3rd
    volley, about +14%, non-boss only.
  - Hydra sets `volley.sweepPeriodTicks = 100`, which is now **longer** than the new 90 t base period. The card's
    "Faster sweep" now gives a slower cycle. Angular rate is only +17% (122 Ang / 50 t against 94 Ang / 45 t). Before
    the change it was +78% (Lv4: 177 / 50 against 149 / 75).
- The card still says "Faster sweep — adds a sweeping pair at Lv 1–2; at Lv 3–6 sweeps in 100 ticks…". This is false
  at every level.
- The test was re-scoped to assert `sweepPeriodTicks === 100` at Lv1 and "no fallback pair". Its comment calls this
  "accelerates", so the test now pins the regression.
- This change is not in the approved list.
- Minimal fix: set Hydra I/II `periodTicks` below 90 (for example 60) and rewrite the card text. Then either delete
  the dead `HYDRA_FALLBACK_*` path or state that Lv1–2 Hydra now accelerates the tier sweep. This needs an owner call
  on the Lv1–2 wave-damage loss.

**S2. Fire Shark flanks are drawn about 7 px wide but hit a 16–18 px band. CONFIRMED (constants plus the existing
`v8Fx` test).**
`src/render/vfx.ts:408, 550-551`; `src/content/weapons.ts` flank `hitboxRadiusFx` 2_048 / 2_304.
- Flanks render the 11 px 'med' ribbon at `FLAMER_FLANK_WIDTH_SCALE` 0.65, which is about 7.2 px. The
  `tests/render/v8Fx.test.ts` assertion `width × scale ≤ 10` encodes this.
- The sim hit circle is radius 8–9 px, a 16–18 px diameter, before the enemy radius is added.
- Before v0.9 the flanks matched: 9 px drawn against a 9–11 px hit diameter. The core still matches.
- So the brief's claim "drawn to match what hits" holds for angle, reach and phase, but not for width. A target
  visibly beside the flame takes damage.
- Minimal fix, owner choice:
  - (a) Draw flanks with the 'wide' or 'max' ribbon at a scale of about 1.0–1.3. This is a coverage check only.
  - (b) Shrink the flank `hitboxRadiusFx` to about 1_152–1_280. This changes balance and needs a re-measure.

**S3. Newly introduced delivered-DPS inversions (Lv N+1 < Lv N). CONFIRMED.** The m2 `bench` harness (bare tier,
600 t window) was run on both HEAD and `main`; `exp/mono.py` diffs the two runs.

| weapon | target | HEAD Lv1…6 HP/s | main Lv1…6 HP/s | new inversion |
|---|---|---|---|---|
| Cyan Shrike | 120 px ahead | 199 197 253 410 518 668 | 70 197 253 278 374 377 | **Lv2 < Lv1** |
| Volt Wasp | 60 px ahead | 126 201 171 234 322 462 | 0 0 172 212 327 357 | **Lv3 < Lv2** |
| Cyan Shrike | 200 px ahead, 40 px aside | 0 58 56 0 66 0 | 0 58 56 62 133 135 | **Lv4 < Lv3, Lv6 < Lv5** (holes) |

- Fire Shark is monotonic everywhere on HEAD. Its per-volley damage is also monotonic:
  950 / 1,500 / 2,420 / 3,300 / 4,420 / 5,940. Emitted DPS matches the `EXPECTED_V06_DPS` re-pin.
- **Shrike Lv2 < Lv1.** After the Lv1 change all 3 Lv1 pellets land: 700 + 2 × 650. Lv2 lands its spear and inner
  pair (680 + 2 × 650), and its outer pair at 72 Ang misses. The gap is exactly the spear difference, 700 against 680.
  - Fix: Lv2 spear 680 → 700. This moves the frozen Spread Lv2 emitted DPS 322 → 324, which needs owner sign-off on
    the table.
  - Alternative: accept it. At 60 px and 200 px, Lv2 < Lv1 already existed on `main`.
- **Wasp Lv3 < Lv2 at 60 px.** The stall fix made Lv1–2 land everything point-blank (they delivered 0 before). Lv3's
  wider pod fan still loses about 40% at 60 px. Fix: look at the Lv3 launch fan and coast at close range; this is not
  urgent.
- **Shrike 200 px / dx 40 holes.** These come from the approved Lv4–6 tightening, and the e1 report discloses them.
  They are listed here because the brief asks for monotonic delivery. They are an owner call.

**S4. The analytic TTK gate does not model the Wasp ×1.35 boss multiplier. CONFIRMED.**
`tests/sim/helpers/ttkEnvelope.ts:45-47, 257` and `tests/content/v07TtkEnvelope.test.ts:331`.
- `ttkSeconds` uses the v0.6 emitted DPS × uptime 0.44 for `wpn_seeker` and has no 1.35 factor. In
  `exp/ttkWasp.exp.ts` (a copy of the gate with Wasp cells divided by 1.35):
  - The as-shipped binding extremes are **Wasp** cells: Classic C2–C9 max `classic_s7 wpn_seeker … 69.87 s`, C10 max
    `classic_s10 wpn_seeker … 88.27 s`, Core max `sec_6 wpn_seeker … 68.17 s`.
  - These are fictitious. The live Wasp is about 26% faster in those cells.
  - With the multiplier modelled, every extreme becomes a Beam cell: C2–C9 69.80, C10 87.82, Core 67.83 s.
- The C10 (15, 90) s loosening is still needed with the multiplier modelled (Beam 87.82 s), so it does not hide a
  defect.
- The problem is that the gate cannot detect a Wasp that is too fast, and its pinned extremes describe the wrong
  plane.
- Minimal fix: add `SEEKER_BOSS_PART_DAMAGE_BPS` to `ttkSeconds` for `wpn_seeker`, then re-pin the extremes
  (69.80 / 87.82 / 67.83 s).

**S5. The Wasp multiplier sits after the boss budget rail, so the documented envelopes are now stale. CONFIRMED by
reading; the e1 report says the order is intended.** `src/sim/systems/combat.ts:1837`,
`src/sim/systems/weapons/shared.ts:222-232`.
- The rail (`OVERHAUL_BOSS_BUDGET_BPS` 1.45 × base per 60 t) is charged on pre-multiplier damage. A Wasp therefore
  lands up to 1.45 × 1.35 ≈ 1.96 × base per window, and short windows up to 1.275 × 1.35 ≈ 1.72× the bare tier.
- `SEEKER_BOSS_DPS_CEILING_BPS` still says "keeps every short window inside the 1.35× envelope".
- Other checks on this path all pass:
  - The multiplier applies exactly once.
  - It applies only on the `e.bossPartId !== null` path, keyed on `shot.weaponId`, so a 2P mixed pair applies it to
    the Wasp pilot only.
  - Shrapnel never reaches boss parts. Seeker splash and `onShotKill` are non-boss only, so the multiplied `dmg`
    passed to `onShotHit` leaks nowhere.
  - Mini-bosses and adds are unaffected.
- Minimal fix: if the order is intended, update the two doc comments and add a one-line test that pins a Wasp hit's
  boss-part damage to `rail(dmg) × 1.35`. Otherwise move the multiplier before `applyBossBudget`.

### Notes

- **N1. Seeker steer fix.** `seeker.ts:110`: `intSqrt(vx² + vy²)`. Inputs are bounded (speeds are a few thousand Fx),
  so there is no overflow risk.
  - Zero velocity returns 0 and the missile stays stalled. That is unchanged from `main`, and launch speeds are always
    positive.
  - Truncation in `fxMul` / `intSqrt` still bleeds 1–2 Fx per steering tick. The new v06Balance test bounds this at
    ≥ 0.98 over 60 t.
  - The ghost calibration (`seekerGhostHits`) and live steering use the same function, so calibration and play agree.
  - Only Seeker shots and Swarm Echo rebounds home; no other weapon is affected.
- **N2. Replay and save compatibility.** The only new content field is `ClassicBossOpts.timeoutTicks`, which is
  build-time only. Lv1–2 tiers gain the existing optional `sweepPeriodTicks`.
  - CONTENT_HASH changes, so replays and checkpoints from `main` are rejected (`gameController.ts:2111, 2440`).
  - `SIM_SCHEMA_VERSION` was not bumped for the seeker and multiplier sim changes. The hash change covers it this time.
- **N3. Fire Shark render/sim agreement (question C).**
  - Angle, reach and phase come from the live shot slots: rotation from `vx`/`vy`, tail fade from the per-shot
    `rangeFx`. They cannot drift. Width is the exception (S2).
  - The UI pattern preview (`src/ui/viz/patternModel.ts:487-501`) re-implements the sweep with different semantics:
    raw `sweepPhaseTicks` where the sim uses "half period if > 0", and defaults 0/0/0 where the sim uses 22/171/150.
    The output is identical today, because phase 45 is half of 90 and every emitter sets all fields. It will drift if
    a phase other than half the period is ever authored.
  - Pre-existing: the render pushes young flank segments 5.5 × (4 − age) px forward of the sim position.
- **N4. Sector content.** CONFIRMED with `exp/sectorSpawns.exp.ts`, an event-by-event diff against `main`.
  - S1: all combat events are now 6_000. The P-carrier, cache and Zeppelin exemptions stay at 10_000. The one new
    `enemy_red_blimp` is at seg2 330 t, x = 50%, `hover_then_leave`, 10_000.
  - S2: combat 15_000 → 8_000. The new blimp is at seg3 480 t, x = 70%.
  - Both blimps are on screen and inside their segments. No other event changed.
  - S3–S6 change only the `S*_HP` constants, to the approved values.
  - All six Core timeouts are 7_200: S1 via `SECTOR1_BOSS_TIMEOUT_TICKS`, S2–S6 as literals.
  - The Classic timeout overrides are wired to the right bosses: C3 8_100, C5–C9 6_000, C10 10_800. C2 and C4 keep
    5_400. The C3 override is now vestigial: its slowest plane mean is 57.5 s, and 57.5 × 1.4 < 90 s.
- **N5. Stale or inaccurate docs.**
  - The Classic `bossHpMultBps` comments say "was X" with b1 interim values, not `main`. Examples:
    `classicStages1to5.ts:638` says C4 "was 8_000" where `main` has 6_800; `classicStages6to10.ts:818` says C6
    "was 19_400" where `main` has 11_400. The same applies to C5 and C7–C9.
  - `tests/ui/arcadeUi.test.ts:593` says "12 → 100 Ang"; the data has 6 → 100.
  - `tests/sim/humanBalance.test.ts:4` still says "weakens/alters zero existing gates".
  - The `flamer.ts:4` header still describes the Lv1–2 pair.
- **N6. Golden coverage.** The 16 goldens fly the mastered Spread bot for 1,000 t, so none of the Wasp or Fire Shark
  sim changes is pinned by a golden.
  - c1's identity run (goldens identical to b1 with Shrike Lv1 reverted) is plausible: the S1 blimp, the S1 seg1+ HP
    change and the Classic boss HP all fall outside the 1,000 t window. I did not re-run it.
  - Consider adding a Wasp golden and a Fire Shark golden.

---

## 2. Test integrity (question D): every moved, loosened, re-scoped or deleted gate

| # | file | old → new | justification holds? |
|---|---|---|---|
| 1 | `tests/content/budgets.test.ts`, `tests/sim/helpers/ttkEnvelope.ts` `EXPECTED_V06_DPS` flamer | 440/600/804/1,080 → 484/660/884/1,188 | Yes. Owner-approved +10% Lv3–6; matches the content sums. |
| 2 | `budgets.test.ts`, `v06Balance.test.ts` Shrike Lv1 outer chevron | 44 → 34 | Yes (owner). Side effect: Lv1 Wide Sweep darts 56 → 46 Ang, not separately gated. |
| 3 | `classicStages1to5.test.ts` bossHpMult lock and band | band [6_800, 14_500] → [7_840, 20_000] | Tautological: re-pinned to the new values. |
| 4 | `classicStages6to10.test.ts` bossHpMult lock and band | [7_500, 14_500] → [12_800, 26_000] | Same. |
| 5 | `classicStages1to5.test.ts`, `classicStages6to10.test.ts`, `v07TtkEnvelope.test.ts` effective-HP ladder | strict C2–C10 → strict C2–C9, **C10 exempt** | Owner call. C10 (27,295) happens to sit above C9, so the exemption is unused today. |
| 6 | `v07TtkEnvelope.test.ts` analytic band | all 840 cells in (15, 70) s → the 60 C10 cells in **(15, 90) s** | Holds even after S4: the Beam C10 cell is 87.82 s. The margin is only 2.2 s under the new ceiling. |
| 7 | `v07TtkEnvelope.test.ts` extremes pin | Classic max 69.80 → 69.87 s; new C10 max 88.27 s | Both pinned maxima are Wasp cells that are wrong by ×1.35 (S4). |
| 8 | `v07Balance.test.ts` live par-bot C10 cap | 4,200 / 4,320 t → **6,600 / 6,720 t** (C10 only) | Holds: measured 5,056 t, inside the 10,800 t timeout. 30% headroom. |
| 9 | `determinism.test.ts` low-hold Beam vs Flamer boss parity | ≤ 35% → **≤ 50%**, plus new Flamer ≤ 2,600 t (was implicit 3,300) and Flamer ≥ Beam | Mostly holds. The extra absolute cap and ordering offset the looser ratio. 35% is unreachable because e3 sped Beam up. |
| 10 | `determinism.test.ts` S1 pre-boss `pIconsInTier` | 1 → 2 | Yes: the extra S1 blimp. |
| 11 | `pacingInvariants.test.ts` combat HP table | 10k/15k/22k/29k/35k/40k + seg0 6k → 6k/8k/11k/14k/17k/19.5k; seg0 constant deleted | Yes (approved). |
| 12 | `pacingInvariants.test.ts` total P drops per sector | ≤ 5 → ≤ 6 (stage ≤ 5 unchanged) | Yes. |
| 13 | `pacingInvariants.test.ts` Lv6 mastered dead air | flat < 11% with S1 seg0 + 285 t exclusion → **S1 22%, S2 16%, S3 19%**, S4–S6 11%; exclusion removed | Plausible: Lv6 mastered in S1–S3 is off-curve. But S1 doubles to 22%, about 1.5 pp over the measured worst. The < 180 t empty-streak gate is unchanged and still protects pacing. |
| 14 | `sectors2to4.test.ts` `BASELINE_MIN_TICKS` | 9,900 → 9,400 | Yes: measured worst 9,677 minus 3%. |
| 15 | `campaignClear.test.ts` `BASELINE_MIN_TICKS` | 10,800 → 10,200 | Yes: measured worst 10,552 minus 3%. |
| 16 | `sectors2to4.test.ts`, `campaignClear.test.ts` boss timeout pins | 5,400 / 5,100 → 7,200 | Yes (approved). |
| 17 | `refitBuildcraft.test.ts` S1→S2 bay | 2 → 3 picks, modules 1 → 2 | Yes: the bot now downs the S1 Zeppelin at 0.6× HP. |
| 18 | `refitBuildcraft.test.ts` Spread Capstone fixture | part and foe moved 15 px left | Yes: the old fixture parked the foe in front of the pilot because of the playfield clamp. |
| 19 | `overhaulPrimitives.test.ts` Hydra Lv1–2 | "adds pair, period 0" → "no pair, period 100", max offset 165 → 128 | **No.** It re-pins the S1 regression as correct. |
| 20 | `tests/ui/arcadeUi.test.ts` flamer phase tests | period 150 → 90, peaks 137 / 171 → 100, remap 75 → 315 | Yes (data change); one comment is stale (N5). |
| 21 | `tests/render/v8Fx.test.ts` flank style | side width ≤ 10 px sprite; alpha 0.70 with fade past ±80 px → 'med' sprite × 0.65 ≤ 10 px; full alpha 0.88 at 40/95/105 px; tail < 0.5 | Matches the new design, but it encodes the S2 width mismatch. |
| 22 | `tests/render/v07Baselines.test.ts` coverage exact pins | Shrike 15,171 / 17,955 → 13,726 / 16,823; FS 21,704 / 23,759 → 21,384 / 24,585; Bulwark+FS 18,327 / 19,877 → 18,030 / 20,008 | Yes: still ≥ 24 pp under the 48,600 px ceiling. |
| 23 | `v07Freeze.test.ts` CONTENT_HASH | 533,349,437 → 3,844,398,744 | Expected. |
| 24 | `tests/sim/bots/campaignBots.ts` goldens | 6 Core + 10 Classic re-pinned | Plausible (N6). Not independently re-run. |
| 25 | new `humanBalance.test.ts` (default) | 2-seed `average` FS Classic: Victory; C4–C9 in [26, 63] s; C10 in [46, 79] s; timeout × 1.4 | OK. Deterministic, 9.7 s. Brittle: any content change re-rolls seeds 404/505. |
| 26 | new `humanBalanceCore.test.ts` (default) | 1 `skilled` FS seed clears Core, headroom × **1.25** | Weak smoke test. Core headroom is 1.25 against Classic's 1.4, with no stated reason. |
| 27 | opt-in Classic gates (`HUMAN_BALANCE_GATES=1`) | FS 48-seed floor 24 → 42 → **45**; per-plane floors 8–9 / 12; mean band [65, 95]% → **[75, 98]%**; spread ≤ 59 → 42 → **25** pp | Floors and spread are tight and real. **The mean upper cap of 0.98 is nearly vacuous:** with 60 runs it fails only at 59/60 or 60/60. It was raised precisely so the measured 95% would pass. |
| 28 | opt-in Core gates | floors FS 7, Lancer 7, Shrike **4**, Wasp 8, Torch 6; mean ≥ 60%; spread ≤ 50 pp | The Shrike floor of 4/12 (33%) is weak. Opt-in gates do not run in CI. |
| 29 | `humanBots.ts` stage-target fix (`STAGE_TARGET_MIN_AHEAD_FX`) | new | See §4. |

There are no deleted tests. Nothing sets a floor at 0. Item 27's 0.98 cap is the only near-vacuous threshold.
Thresholds 6, 9 and 13 are the material loosenings.

**Flaky risk.** The new default-suite human-bot tests are deterministic. Run alone they took 13.8 s for 8 tests,
about 10 s per campaign test, against a 120 s timeout. They carry no run-to-run flake risk. Their risk is
seed-brittleness on future content changes.

---

## 3. Balance red flags (question E), from c1 §11.5

1. **Volt Wasp boss fights are about half as long as the other planes'. Likely real.**
   - Data: Classic `average` Wasp C2–C10 is 18.5–37.1 s against Fire Shark's 39.8–64.8 s, a ratio of 0.46–0.66.
     Core is 24.8–36.2 s against 45.0–63.2 s, 0.44–0.61. The `skilled` bot shows the same direction with a smaller
     gap: Classic 0.54–0.76.
   - Cause: e1 calibrated ×1.35 with the *perfect* par bot. Homing removes the aim and stand-off loss that every
     other plane pays at human precision. Real players are less precise than the bot (d1: the bot reads lanes to
     ±8 px), so the gap is probably larger for humans, not smaller.
   - Smallest change: `SEEKER_BOSS_PART_DAMAGE_BPS` 13_500 → 10_000–11_000. Keep the steer fix: on its own it took
     Wasp from 1.9–2.6× to 1.34–1.63× par-bot ticks. Re-check against the `average` bot. Wasp clear rates (11/12
     both campaigns) leave room.
2. **Prism Lancer takes about 107 s on Classic C10 against a ~65 s target. Real, not a bot artefact.**
   - `skilled` Lancer is also 98.9 s there, against Fire Shark's 43.8 s. The analytic model independently makes Beam
     the slowest C10 cell (87.8 s). The d1 targeting fix does not touch boss fights.
   - Risk: the worst measured seed is 161.8 s against the 180 s timeout, about 10% single-fight headroom. The opt-in
     gate checks only the mean.
   - Smallest change: diagnose the C10 part layout against beam width (the d1 harness) before touching HP. If a
     content stop-gap is needed, lower C10 `bossHpMultBps` 22_300 → about 19_000. That gives Lancer about 91 s and
     Fire Shark about 56 s.
3. **Classic `average` 5-plane clear is 95% (57/60). Mostly a bot artefact, but the gate was bent to fit.**
   - The corrected bot dodges more precisely than a human, and Classic `skilled` is 60/60.
   - Smallest change: none in content until there are real-player data. Put the 0.95 cap back (or drop it) instead
     of 0.98, and record the flag rather than widening the gate.
4. (Also visible.) **Core Cyan Shrike `average` is 7/12 with the longest boss fights (55–86 s).** It drives the 33 pp
   Core spread. This is a Shrike-specific follow-up and is not caused by this branch.

---

## 4. Can the human-bot fix mask a real difficulty problem?

- The fix is narrow: it skips non-boss targets less than 16 px above the ship and drops such locks. It is sensible,
  because no forward weapon reaches those units.
- But it removes the main cost d1 measured for narrow weapons. A human who chases ground units past the ship pays
  that cost too, and d1 notes that the player's "enemies hard to kill → accumulation" report on Lancer is not
  reproduced by any bot.
- So the corrected-bot numbers (Lancer 10/12 Core) are an upper bound for Lancer feel, not proof it is fine.
- Recommendation: keep the fix, but log Lancer as unverified with real players, together with the d1 `coreR13`
  candidate (wider core at Lv1–3).

## 5. Reproduce (files under `agents/graphics-review/v09/r1/`, uncommitted)

- `vitest.r1.config.ts` plus `exp/sectorSpawns.exp.ts`: per-event S1/S2 spawn diff against `main`.
  `exp/sector{1,2}_main.ts` are copies of `main`'s sector files.
- `exp/ttkWasp.exp.ts`: the analytic gate with and without the Wasp ×1.35. Run with
  `../../../../node_modules/.bin/vitest run -c vitest.r1.config.ts ttkWasp -t "r1 wasp"` from this directory.
- `exp/bench_r1.jsonl` and `exp/bench_main.jsonl`: m2 `bench` (`SETS=profile`, all 5 planes, bare tier) on HEAD and
  on a `git archive main` tree. `exp/mono.py` prints the new and pre-existing inversions.
