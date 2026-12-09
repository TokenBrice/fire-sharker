# v0.9 f1 — fixes from the r1 review of `v09/balance`

Branch `v09/f1o-review-fixes` (base `7444503`). Every measurement uses the corrected human bot (c1 pass 2) at
Threat 0, solo, unless noted. Scripts are next to this file and raw data is in `data/` (§11).

## 0. Summary

| item | change (old → new) | result |
|---|---|---|
| 1 S1 Hydra Sweep | `periodTicks` 100 → **60** (I–III); card text rewritten; dead Lv1–2 fallback pair removed | faster than the 90 t base at every level; waves +1.4–2.3 pp, bosses ×0.96–0.98 vs bare, in line with Nova I / Dragon I |
| 2 S2 flank width | 11 px 'med' ribbon ×0.65 (~7 px) → 13 px **'max' ribbon scaled to 2 × `radiusFx`** (16 / 18 px) | drawn = hit width; contrast unchanged; coverage up (solo Lv6 peak 10.6 → 16.8%, 2P worst 36.3%) |
| 3 S3 Shrike Lv2 | centre 680 → **700**, and outer pair 620 → **630** (ratio gate) | Lv2 = Lv1 at 120 px (198.8 HP/s each); emitted 322 → 326 HP/s |
| 4 Wasp boss multiplier | `SEEKER_BOSS_PART_DAMAGE_BPS` 13_500 → **removed** | even at ×1.0, Wasp boss fights are 0.67× (Classic) / 0.70× (Core) of the other four; never the slowest |
| 5 S4/S5 | nothing left to model | TTK gate now describes the live Wasp; the "1.35× envelope" comment is accurate again |
| 6 N5 | "was X" comments cite `main`; `arcadeUi` 12 → 6 Ang; `humanBalance` header | comments only |
| 7 gates | Classic mean cap 0.98 → **0.984** (measured 59/60, TODO); Core headroom 1.25 → **1.35**; Wasp floors | **0.95 does not hold** (§7) |
| 8 Lancer C10 | diagnosis only | bastion gate + quad hidden behind the armoured core; smallest fix: move the quad ~30 px off-axis (§8) |
| 9 re-freeze | CONTENT_HASH 3,844,398,744 → **1,206,417,745**; 16 goldens; render pins | all golden moves come from Shrike Lv2 (§9) |

## 1. S1 — Hydra Sweep

**Changes**
- `src/content/weaponUpgrades.ts`, Hydra I/II/III: `periodTicks` 100 → 60. On `main` all three cards were 100 against
  a 120/150 t base (ratio 0.67–0.83); 60 against the 90 t base keeps 0.67. Only rank I's value is read, and the three
  cards stay equal as they were on `main`, so there is no I < II relationship to preserve.
- Card summary: "Adds a sweeping pair at Lv 1–2; at Lv 3–6 sweeps in 100 ticks with +10° arc and ember darts." →
  **"Flanks sweep in 60 ticks (base 90) with a +10° wider arc; ember darts every 3rd volley."** Subtitle "Faster
  sweep" is true again. The darts fire at every level since v0.9 and are non-boss.
- `src/sim/systems/weapons/flamer.ts`:
  - removed `HYDRA_FALLBACK_*`, `hydraFallbackOffsetAng`, the fallback branch in `fire`, and the fallback term in
    `bossVolleyExpectation` (all unreachable, because every tier now has sweep emitters);
  - header comment rewritten;
  - default period `?? 100` → `?? 60`.
- `tests/sim/overhaulPrimitives.test.ts`:
  - asserts Hydra's period (60) is below the tier's own base at Lv1 and at Lv4;
  - asserts the arc reaches 128 Ang;
  - asserts the widest angle recurs every 20 volleys (60 t / 3 t cooldown).

**Effect** (`run_hydra.sh`, `data/hydra_tables.md`).
- Waves: m2 `waves` harness, `human` bot, god mode, 6 stages × 3 seeds, HP-weighted kill %.
- Boss: `bossHuman.exp.ts`, `average` bot, 6 bosses (C2/C4/C8/S1/S3/S5) × 4 seeds at the stated level, timeout
  lifted.
- Lv1 boss cells did not all finish within 14,000 t; they are only valid as a relative measure.

| mask | waves Lv1 | Lv3 | Lv6 | boss s Lv1 | Lv3 | Lv6 |
|---|---:|---:|---:|---:|---:|---:|
| bare | 35.2 | 69.5 | 91.9 | 203.8 | 107.6 | 43.7 |
| **Hydra I (60 t)** | **+2.0 pp** | **+2.3** | **+1.4** | **×0.980** | **×0.962** | **×0.956** |
| Nova I | +2.2 | +2.7 | +0.7 | ×0.983 | ×0.956 | ×0.949 |
| Dragon I | +1.6 | −0.4 | +0.2 | ×0.976 | ×0.950 | ×0.944 |
| Hydra I before (100 t, pre-f1 tree) | +3.0 | +3.1 | +1.6 | ×0.982 | ×0.967 | ×0.961 |

- **Hydra is a meaningful but not oversized pick:** its wave gain is between Dragon I and Nova I, and its boss gain
  equals theirs within 1–2%.
- The 60 t sweep is about 1 pp worse on waves than the old 100 t one. A faster sweep spends less time on each lane.
- The analytic boss expectation does not depend on the period, so the boss numbers barely move.

## 2. S2 — Fire Shark flank width (render only)

**Changes**
- `src/render/vfx.ts`: flank segments use `V8_FLAMER_MAX_IDS` (13 px) at
  `flamerFlankWidthScale(radiusFx) = 2 × radiusFx / 256 / 13`, read per shot like `rangeFx`:
  - ×1.23 = 16 px at Lv1–3;
  - ×1.38 = 18 px at Lv4–6.
- Unchanged: alpha 0.88, tail fade over the last 20% of reach, no lateral fade or shimmer, and the nose clip. Stitch
  bridges use the same style function.
- `FLAMER_FLANK_WIDTH_SCALE` was replaced by `FLAMER_FLANK_SPRITE_WIDTH_PX` and `flamerFlankWidthScale`.
- `tests/render/v8Fx.test.ts`: at Lv1–6, drawn width (sprite × scale) is within ±2 px of the live content flank hit
  diameter, and the diameter is ≥ 16 px. The scale assertions use the per-shot radius.

**Readability** (e2 `flankCapture.mjs` + `flankReadability.exp.ts`, before = pre-f1 build, after = this build).
- 48 frames × 5 t on Classic S2 and Core S1 boss fights.
- Flank zone only, ring flame share ≥ 20%, as in e2.
- Data: `data/readability_flankzone_w1.jsonl`; PNGs: `png/{before,after}-L6-core-s1-f20.png`.

| run | L4 cov mean / peak % | flame px mean % | bullets on flank | ΔE min raw / deut / prot / trit | body px on / off flame |
|---|---|---|---:|---|---|
| before Lv4 | 6.4 / 7.5 | 7.8 | 27 | 25.9 / 20.9 / 24.8 / 6.4 | 36 / 28 |
| after Lv4 | 9.6 / 10.9 | 9.3 | 51 | 26.5 / 20.3 / 24.6 / 6.2 | 34 / 28 |
| before Lv6 | 9.3 / 10.6 | 9.5 | 31 | 24.7 / 20.0 / 24.5 / 6.2 | 35 / 29 |
| after Lv6 | 15.2 / 16.7 | 12.4 | 73 | 24.7 / 19.6 / 24.5 / 6.1 | 35 / 29 |

- **Contrast holds.** Raw, deuteranopia and protanopia stay at ≥ 1.6× the floor of 12. Tritanopia is below 12
  before and after: this is the pre-existing palette issue e2 documented, and the change does not move it.
- **Bullet bodies stay whole on flame.** More bullets now overlap a flank because the flanks are wider; that is the
  point of the fix.
- **Alpha was not lowered.** The contrast metrics did not move, and the coverage metric counts `alpha > 0` pixels,
  so alpha cannot change coverage anyway.

**Coverage pins moved (re-freeze):**

| pin | before → after |
|---|---|
| solo Lv6 Fire Shark peak (`v8Fx`) | 10.6% → 16.8%; gate ≤ 12% → **≤ 18%** |
| 2P Lv6 Fire Shark mirror, base / worst (`v07Baselines`) | 21,384 / 24,585 → **32,421 / 35,300** px |
| 2P Lv6 Bulwark + Fire Shark, base / worst | 18,030 / 20,008 → **23,694 / 25,235** px |
| headline worst case | Lancer mirror 27,239 px (28.0%) → **Fire Shark mirror 35,300 px (36.3%)** |

The 48,600 px (50%) ceiling holds with 13.7 pp of headroom, down from 24 pp. This is the honest footprint of what
hits; flag it if the owner wants more headroom. The alternative (S2 option b, narrower hit radius) is a balance change.

## 3. S3 — Cyan Shrike Lv2

- `wpn_spread` Lv2 centre `damageSub` 680 → **700**.
- **Extra change:** 700 alone breaks the frozen ≥ 0.90 outer/centre ratio gate (620 / 700 = 0.886). The Lv2 outer
  pair therefore goes 620 → **630**, giving a ratio of 0.900. I did not loosen the ratio gate.
- Emitted Lv2 DPS goes 322 → **326** HP/s in both `EXPECTED_V06_DPS` copies (`budgets.test.ts`,
  `helpers/ttkEnvelope.ts`). The point-blank pin in `v06Balance` follows (326,000), and the ratio pins go
  0.912 → 0.900.
- m2 bench (`data/bench_shrike_f1.jsonl`), delivered HP/s:

  | level | 120 px ahead | 60 px ahead | 200 px ahead, 40 px aside |
  |---|---:|---:|---:|
  | Lv1 | 198.8 | 200 | 0 |
  | Lv2 | 198.8 | 200 | 58.5 |

  On a single target, Lv2 now equals Lv1 instead of falling below it.
- UI level-up copy: "LV1→2 · 5-WAY · +61%" → **+63%**.

**Accepted, not fixed:**
- Volt Wasp Lv3 < Lv2 at 60 px point-blank (171 vs 201 HP/s).
- Cyan Shrike holes at 200 px / dx 40 (Lv4 < Lv3, Lv6 < Lv5).

## 4. Volt Wasp boss multiplier

Method:
- `run_wasp.sh` runs continuous `average` campaigns, 24 seeds (101…2424), both campaigns. Bosses are fought at
  whatever level the bot arrives with.
- One scratch worktree per value of `SEEKER_BOSS_PART_DAMAGE_BPS`.
- Reference: the other four planes on the same content (`camp_oth_avg24_*`).
- Ratio = Wasp mean boss seconds / mean of the other four planes, per boss; "pooled" = summed over bosses.
- Tables: `data/wasp_tables.md`.

| multiplier | Classic pooled (per boss) | Core pooled (per boss) | Classic clear | Core clear | slowest plane on any boss |
|---|---|---|---|---|---|
| ×1.35 (shipped) | 0.50 (0.36–0.62) | 0.50 (0.41–0.61) | 23/24 | 23/24 | never |
| ×1.20 | 0.56 (0.41–0.70) | 0.58 (0.47–0.69) | 20/24 | 20/24 | never |
| ×1.10 | 0.61 (0.45–0.77) | 0.62 (0.51–0.76) | 23/24 | 23/24 | never |
| **×1.00** | **0.67 (0.49–0.83)** | **0.70 (0.55–0.86)** | **23/24 (96%)** | **20/24 (83%)** | **never** |

- **Even with no bonus, Wasp is faster than parity**, so per the brief the multiplier is **removed**: the constant in
  `shared.ts`, its export in `weapons/index.ts`, and the import and branch in `combat.ts`.
- e1 added no test for it, so no test was deleted.
- ×1.00 is bit-identical to the removal (`scaleBps(d, 10_000) = d`), so the ×1.00 runs are the final-tree Wasp runs.
- **The 0.85–1.00 target is not reachable** inside the allowed range. Bringing Wasp to parity needs a boss-damage cut
  below ×1.0 (roughly ×0.75–0.8 on bosses), or a change to the homing itself. This is an owner call and is not done.
- `skilled` on the final tree: Wasp 12/12 in both campaigns; mean boss seconds in §10.

## 5. S4 / S5

- **S4:** the analytic gate already uses the bare Seeker DPS × 0.44 uptime. With the multiplier gone, its pinned
  Wasp extremes (C2–C9 69.87 s, C10 88.27 s, Core 68.17 s) describe the live Wasp again. No re-pin was needed, and
  `v07TtkEnvelope` passes unchanged. The C10 (15, 90) s band is now bound by the Wasp cell at 88.27 s.
- **S5:** nothing is applied after the boss budget rail any more. `SEEKER_BOSS_DPS_CEILING_BPS`'s "keeps every short
  window inside the 1.35× envelope" is accurate again.
- There is no multiplier to pin, so the one-line `rail(dmg) × multiplier` test is not applicable.

## 6. N5 — stale comments

- `classicStages1to5.ts` / `classicStages6to10.ts`: each "was X" now cites `main` (C3 14,500, C4 6,800, C5 14,200,
  C6 11,400, C7 11,700, C8 14,500, C9 7,500, C10 10,700), followed by the b1 interim value where one existed.
- `tests/ui/arcadeUi.test.ts:593`: "12 -> 100 Ang" → "6 -> 100 Ang (v0.9 c1)".
- `tests/sim/humanBalance.test.ts:4`: drops "weakens/alters zero existing gates" and points to the gate history.
- `flamer.ts` header: see §1.

## 7. Gates

| gate | before | after | measured (final tree) |
|---|---|---|---|
| Classic 5-plane `average` mean upper cap (opt-in) | 0.98 | **0.984** (= 59/60 rounded up for float error) + TODO naming the flag | **59/60 = 98.3%** |
| Classic Wasp `average` floor | 8 | **9** | 12/12 |
| Core Wasp `average` floor | 8 | **6** | 9/12 (20/24) |
| Core timeout headroom (`humanBalanceCore`) | ×1.25 | **×1.35** | worst mean Shrike S6 86.6 s vs 120 s = ×1.39 |

- **Did not hold: the Classic 0.95 cap.** Classic `average` clears 59/60 on 12 seeds: everything except one Torch
  run. Per the brief, the cap is the measured value with zero margin, plus a TODO (`humanBalance.test.ts`, flag
  "Classic average ~95–98%"). The first opt-in run failed at exactly `59/60`, because 0.98333…34 > 0.98333…33 after
  float summation, so the literal is 0.984 (`data/optin_gates_run1.txt`).
- **Did not hold: Classic's ×1.4 headroom rule on Core.** Cyan Shrike S6 averages 86.6 s against the 120 s timeout,
  which is ×1.39. Core is tightened to ×1.35 instead (also used by the default 1-seed smoke).
- The other floors are unchanged, because their measured values did not drop: FS 12, Lancer 12, Shrike 12, Torch 11
  on Classic; FS 10, Lancer 10, Shrike 9, Torch 9 on Core.

## 8. Prism Lancer on Classic C10 — diagnosis (no change made)

Setup (`c10diag.exp.ts`, `data/c10diag.jsonl`, `data/c10_tables.md`):
- Boss Practice C10, Lv6 with the par Overhaul build, `average` bot, 8 seeds, timeout lifted.
- Recorded: what the bot locks onto, which parts take damage, and when the core is armoured.

| variant | plane | fight s mean (range) | 4th bastion dies at | core armoured % of fight | bot locked on quad % | HP into core while armoured / open / quad |
|---|---|---|---:|---:|---:|---|
| shipped | **Lancer** | **109.5** (82–171) | **88 s** | **78** | 90 | 10,222 / 10,285 / 40 |
| shipped | Fire Shark | 71.7 (64–77) | 33 s | 47 | 97 | 4,064 / 16,436 / 21 |
| shipped | Torch | 63.2 | 32 s | 49 | 96 | 4,110 / 16,396 / 102 |
| shipped | Shrike | 77.7 | 23 s | 30 | 97 | 2,136 / 18,376 / 228 |
| shipped | Wasp | 39.3 | 12 s | 30 | 89 | 937 / 19,565 / 2,493 |
| quad moved to x = +30 px | Lancer | **52.3** (50–55) | 15 s | 29 | 13 | 388 / 20,100 / 2,498 |
| quad moved to x = +30 px | Fire Shark | 60.8 | 17 s | 28 | 11 | — |
| bot never locks the quad while the core is armoured | Lancer | 58.9 (49–86) | 24 s | 39 | 81 | 1,895 / 18,607 / 33 |
| C10 `bossHpMultBps` 19,000 (r1 stop-gap) | Lancer | 113.2 (78–138) | 103 s | 89 | 93 | — |

**Why**
- C10's reactor core takes 25% damage (`BOSS_CORE_ARMOR_MULT_BPS`) while any of the four corner bastions
  (±58 px, armorGroup 0) stands.
- The quad turret sits at (0, −36), directly behind the core at (0, +36).
- The bot's boss picker scores hardpoints by `|dx| × 3 + depth`, so once it is centred it locks the quad for about
  90% of every fight, on every plane.
- A narrow beam aimed at the quad hits the armoured core first and stops (armoured cores stop pierce). The quad takes
  40 HP in a whole fight.
- Wide weapons (Fire Shark flanks, Torch, Shrike fan, homing) kill the bastions incidentally. Lancer only does so when
  aim drift carries it 58 px sideways, so its core stays armoured for 78% of the fight.
- **It is not beam width against part size, and not phase timing.** Phases advance on core HP; Lancer enters phase 2
  late (60 s against 40 s) because its core damage is cut to a quarter.
- **The r1 stop-gap (HP 19,000) does not help Lancer** (113 s), because the bastion gate dominates. It would only
  speed the other planes up.

**Smallest fix**
- Content: move the C10 quad off the core's column (`part(C10_QUAD, 'turret', 0, -36, …)` x 0 → about ±30).
  - One number. Lancer goes from about 110 s to 52 s; Fire Shark from 72 s to 61 s.
  - It needs a re-measure of all five planes, a likely re-size of C10 HP back toward the ~65 s Fire Shark target, and
    a re-freeze.
- Test-side alternative: the bot skips a hardpoint that is hidden behind an armoured core (Lancer about 59 s). But a
  human aiming at the quad also hits the armoured core, so the content fix addresses the real trap.

## 9. Single re-freeze

| pin | before → after | why |
|---|---|---|
| CONTENT_HASH (`v07Freeze.test.ts`) | 3,844,398,744 → **1,206,417,745** | Hydra `periodTicks` and card text; Shrike Lv2 700 / 630 |
| goldens, Core S1–S6 (`campaignBots.ts`) | ceb8d2f2 8918a429 4d652994 67ee0692 ce5bf332 016a2b6f → **0d3e1823 6906a8c7 181d9e2e a5b466ae 69217e8c ea7fdf99** | CONTENT_HASH; all six also move in gameplay state through Shrike Lv2 |
| goldens, Classic C1–C10 | a9e4f820 … 81306fb3 → **f49c3b57 63777c26 672fbb15 3306c276 6bf4a36c 2d36021d bf1f4f76 ab2374d5 9215d231 d021a0d1** | CONTENT_HASH; C1/C6/C7/C9 also move in gameplay state through Shrike Lv2 |
| render coverage pins | see §2 | flank width |
| solo Lv6 flamer peak (`v8Fx`) | ≤ 12% → ≤ 18% | flank width |
| `EXPECTED_V06_DPS` Spread Lv2 + ratio + point-blank pins | 322 → 326; 0.912 → 0.900 | §3 |
| UI level-up copy | +61% → +63% | §3 |

**Golden identity** (`goldenIdentity.exp.ts`, `world.contentHash` forced to 0; `data/golden_identity.jsonl`):

| tree | golden windows identical to pre-f1 in gameplay state |
|---|---|
| f1 final | 6/16 |
| f1 final with Shrike Lv2 reverted (`F1CF=sh2old`) | **16/16** |

So every golden move comes from Shrike Lv2. Hydra and the Wasp change never enter the 1,000 t Spread-bot window.

## 10. Final 12-seed table (seeds 101…1212, Threat 0, solo, corrected bot)

Each cell gives the clear count out of 12, then the mean boss seconds (C2…C10 for Classic, S1…S6 for Core).

- The `average` runs are cut from the 24-seed runs. The four non-Wasp planes ran on content identical to the final
  tree; the Wasp change touches Wasp shots only.
- Wasp `average` is the ×1.00 run, which is bit-identical to the removal.
- `skilled` ran on the final tree.
- 0 boss timeouts in every cell.
- Data: `data/final_avg12.txt`, `data/final_sk12.txt`.

| Classic | `average` clear | `average` mean boss s | `skilled` clear | `skilled` mean boss s |
|---|---|---|---|---|
| Fire Shark | 12/12 | 41.3 41.1 40.8 49.3 43.8 39.8 45.7 45.4 63.0 | 12/12 | 24.5 23.3 20.9 27.5 29.2 28.5 29.2 30.0 43.3 |
| Prism Lancer | 12/12 | 29.1 57.5 33.9 43.7 39.6 38.4 40.8 44.7 106.8 | 12/12 | 20.1 40.2 22.6 24.2 28.6 26.8 32.7 33.7 98.9 |
| Cyan Shrike | 12/12 | 49.4 42.5 49.0 69.2 61.0 54.8 63.3 60.1 69.5 | 12/12 | 32.1 23.0 27.8 37.5 40.8 35.8 42.0 40.2 47.2 |
| Volt Wasp | 12/12 | 26.7 24.9 28.2 26.6 38.8 37.3 36.9 39.4 49.6 | 12/12 | 21.1 19.9 20.1 21.1 30.6 29.4 28.6 30.7 38.5 |
| Torch Bulwark | 11/12 | 36.1 53.5 43.0 51.4 48.7 45.1 50.9 54.7 83.2 | 12/12 | 23.9 41.0 27.0 32.4 32.6 31.4 32.2 37.2 77.5 |
| **5-plane** | **59/60 (98%)**, spread 8 pp | | **60/60** | |

| Core | `average` clear | `average` mean boss s | `skilled` clear | `skilled` mean boss s |
|---|---|---|---|---|
| Fire Shark | 10/12 | 63.2 53.5 45.0 49.2 61.5 63.0 | 12/12 | 40.6 35.8 28.9 33.4 43.5 36.9 |
| Prism Lancer | 10/12 | 47.5 39.0 40.2 46.2 66.3 48.1 | 12/12 | 27.7 25.7 23.6 37.5 52.4 29.6 |
| Cyan Shrike | 9/12 | 68.9 67.9 54.4 62.2 78.5 86.6 | 12/12 | 47.7 44.9 38.1 43.6 53.7 54.3 |
| Volt Wasp | 9/12 | 48.2 47.4 34.0 37.5 46.2 36.6 | 12/12 | 37.7 32.7 25.0 28.5 35.4 28.5 |
| Torch Bulwark | 9/12 | 57.2 58.7 48.6 60.8 82.0 65.0 | 12/12 | 35.0 39.6 31.7 39.9 52.7 38.5 |
| **5-plane** | **47/60 (78%)**, spread 8 pp | | **60/60** | |

## 11. Checks and files

| check | result | log |
|---|---|---|
| `pnpm check:boundaries && pnpm typecheck && pnpm exec vitest run --maxWorkers=6` | 0 violations; **124 files, 2,982 / 2,982 passed** | `data/suite_final.txt` |
| `pnpm build` | pass (web bundle check pass) | `data/build.txt` |
| opt-in gates (`HUMAN_BALANCE_GATES=1`) | **12 / 12 passed** (run 1: 11 / 12, failed only on the 59/60 float edge, fixed by the 0.984 literal) | `data/optin_gates.txt`, `data/optin_gates_run1.txt` |
| Playwright `--project=chromium` | 43 passed, 1 failed: the known `v01a.spec.ts:107` latency flake, run while the opt-in gates were loading the machine | `data/e2e_chromium.txt` |
| `v01a.spec.ts` re-run alone (`--workers=1`) | **2 / 2 passed** | `data/e2e_v01a_rerun.txt` |

Scripts:
- `vitest.f1.config.ts`: same aliases as c1.
- `bossHuman.exp.ts`: the c1 boss proxy plus `fam<f>r<r>` masks.
- `campaign.exp.ts`, `run_camp.sh`, `run_wasp.sh`, `run_hydra.sh`, `c10diag.exp.ts`.
- `goldenIdentity.exp.ts`, `goldenPins.exp.ts`.
- `sum_hydra.py`, `sum_wasp.py`, `sum_c10.py`.

The reviewer's `r1/exp/` and `r1/vitest.r1.config.ts` were copied from the reviewer's worktree and committed.

**Not done or not measured:**
- Real players.
- Wasp at parity (it needs a sub-×1.0 boss cut; §4).
- The C10 quad fix (diagnosis only).
- 2P co-op and Threat > 0.
- A 48-seed Fire Shark Classic re-run outside the opt-in gate.
