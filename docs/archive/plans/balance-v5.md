# Balance v5 — Enemy HP, Plane Parity, Measured Live

Status: **owner-approved 2026-12-11** (Lancer may outperform on bosses; Wasp may stay strongest). Branch: `balance-v5`. Base: `main` @ `4e8593e`.

Owner feedback: Classic was cleared only with the HG-9 Torch Bulwark after many tries, and Core (the Fire Sharker campaign) not at all, even at Threat 0. Enemies feel too beefy, though bosses are fine. The other planes feel weaker. Bring back the speed Module. Make the Cyan Shrike and Fire Shark close-range bonuses reach further and ramp with closeness. Buff the other planes rather than nerf the Torch. Aim for this to be the **last** rebalance.

## 1. Why the last rebalances kept churning

- The gates that tuned v3/v4 are **analytic or idealized**: the boss band in `v07Balance` puts a stationary, dead-centre plane 60/140 px under a 20 px part. `v07TtkEnvelope` uses a flat uptime factor of 0.31 for every ballistic plane. Both pass for all five planes today.
- Real play happens at a **~170–190 px boss standoff** with aim lag and drift. At that distance, 46% of the Shrike's Lv 6 volley (the crescents) cannot touch a single boss part, and every point-blank card (Choke ≤ 64 px, Breach ≤ 96 px, Dragon Lance ≤ 120 px) is out of range. The analytic gates cannot see this gap.
- The human-bot gates that do see it (`humanBalance*.test.ts`, opt-in `HUMAN_BALANCE_GATES=1`) were **not re-run after Overhauls v3/v4**. On `main` the Shrike clears Classic 6/24 against an `average` floor of 8/12, so the gate is stale and was never noticed.

**Fix (§5):** every balance change is judged by a live parity sweep with the `average` human bot (continuous Threat 0 solo campaigns, 48 seeds per plane per campaign). Analytic gates stay as guard rails.

## 2. Evidence (`average` bot, continuous T0 solo campaigns)

| | Torch | Fire Shark | Lancer | Shrike | Wasp |
| --- | --- | --- | --- | --- | --- |
| `main`, Core clears (24 seeds) | 13 | 11 | 9 | **0** | 11 |
| `main`, Classic clears (24 seeds) | 22 | 18 | 17 | **6** | 13 |
| **v5 package, Core (48 seeds)** | 38 | 41 | 38 | 41 | 47 |
| **v5 package, Classic (48 seeds)** | 47 | 46 | 46 | 46 | 47 |
| v5 mean boss fight, Core / Classic (s) | 55 / 40 | 57 / 40 | 50 / 36 | 62 / 52 | 37 / 31 |
| **Shipped, Core (48 seeds, §9)** | 43 | 39 | 43 | 40 | 47 |
| **Shipped, Classic (48 seeds, §9)** | 48 | 48 | 46 | 45 | 48 |
| Shipped mean boss fight, Core / Classic (s) | 55 / 40 | 57 / 40 | 46 / 33 | 67 / 56 | 37 / 31 |

The "v5 package" rows are the research package (Shrike ×1.3, Lancer speed only). The shipped rows are the integrated tree: Shrike ×1.15 plus Lv 4–6 pellet hitboxes ×1.5, Lancer ×1.10 damage plus speed (§3.2, §9).

`main` reproduces the owner's experience. Torch leads, the Shrike is the weakest, and Core is much harder than Classic. Deaths cluster in Core S5–S6 and Classic C8/C10 **stages**, not bosses.

Core per-stage multipliers go up to 1.95× by Sector 6, and Core spawns more than Classic: Core S6 spawns 236 enemies against 169 in Classic C10. Total Core S6 enemy HP is about 1.3× Classic's final stage.

`skilled` clears 100% everywhere before and after the change. `novice` dies at the Core S1 boss and in Classic C1–C4 before and after; that is a dodging limit, not a balance limit (§7).

Root causes per plane: controlled experiments, plus three independent GLM-5.4 code reads.
- **Torch:** its lead is its second shield. With 1 shield it drops from 20/24 to 14/24 in Core, the same as the Fire Shark and Lancer. Its damage is at par.
- **Shrike:** its fan geometry wastes most of the volley at the real boss standoff, and its pellets are small against aim error. Its boss fights ran 78 s (Core S6: 107 s, with timeouts).
- **Fire Shark:** fusing the flames loses the flank spill, and the Dragon cards rarely meet their conditions at standoff, so late boss fights run 80–89 s.
- **Lancer:** limited coverage against side entries in S6 (55% of S6 air spawns enter from the side or below), plus one shield. Its boss times are already at par.

Rejected after measurement:
- Lancer flat damage: makes bosses faster than the Torch's.
- A tighter Shrike chevron fan: bosses faster, but Core clears 32/48 against 41/48.
- Higher Dragon-kit boss floors: 35/48.
- Longer Dragon Lance tail to 220 px: no effect.
- Longer Choke fizzle (120 → 160 px): the plane focuses at range and loses its spill. **0/48** in Core.

## 3. Changes

### 3.1 Enemy HP at Threat 0 (bosses unchanged)

Per-stage `hpScaleBps` constants. Supply caches, P-carriers, the Armored Zeppelin and mini-bosses keep their own values.

| | S1 | S2 | S3 | S4 | S5 | S6 |
| --- | --- | --- | --- | --- | --- | --- |
| Core `S*_HP` (`src/content/sectors/sector*.ts`) | 0.60 → **0.50** | 0.80 → **0.65** | 1.10 → **0.80** | 1.40 → **0.95** | 1.70 → **1.10** | 1.95 → **1.25** |

| | C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Classic `H_S*` / `S*_HP` | 0.60 → **0.50** | 0.85 → **0.70** | 1.10 → **0.90** | 1.40 → **1.15** | 1.75 → **1.40** | 1.35 → **1.15** | 1.50 → **1.25** | 1.65 → **1.35** | 1.80 → **1.45** | 1.95 → **1.55** |

Threat ranks keep their current scaling. Adding enemy density or speed at higher Threat is deferred until the owner reaches those ranks (§7).

### 3.2 Plane buffs (Torch and Wasp unchanged)

| Plane | Change | Why |
| --- | --- | --- |
| FS-2 Cyan Shrike `wpn_spread` | Every emitter's `damageSub` **×1.15**, Lv 1–6; Lv 4–6 chevron and crescent `hitboxRadiusFx` **×1.5** | It was the weakest on stages and bosses. ×1.2 and ×1.3 both measured at parity, but with the Lancer change and the HP cut the 12 s analytic floor (D-076) binds first: ×1.25 computes 11.10 s at the Classic C2 co-op peak, ×1.15 computes 12.07 s. See §5.3 for the measured-uptime finding that would allow more. At ×1.15 the integrated sweep measured Core 35/48, Classic 42/48, so the hitboxes carry the rest: its gap is landing hits at the boss standoff, and hitboxes are outside the analytic model. ×1.5 measured Core 40/48, Classic 45/48; ×2.0 bought nothing more (40 / 44) |
| Fire Shark `wpn_flamer` | Every emitter's `damageSub` **×1.15** | Closes the boss-time gap (Core 65 → 57 s). Stage play was already fine |
| PL-7 Prism Lancer `wpn_beam` | `moveSpeedFx` **672 → 736** (Focus 336 → 368), tying the Shrike as fastest; every emitter's `damageSub` **×1.10** | Its gap is coverage by travel and survival, so speed carries the fix. The owner accepts the Lancer outperforming on bosses (the most focused weapon); ×1.10 with +10% speed measured 22/24 Core, 23/24 Classic, 46 s bosses (24 seeds) |

### 3.3 Ramped close-range bonuses (owner request; no value lost anywhere, D-077)

The bonus is larger the closer you are. At every distance it is at least the v4 value. The fizzle stays at 120 px.

| Card | v4 | v5 |
| --- | --- | --- |
| Shrike BUCKSHOT I · Choke (stage) | +60% within 64 px of the hull, then nothing | **+80% ≤ 32 px → +60% at 64 px → 0 at 120 px**, linear |
| Choke boss condition | 1 within 64 px, else 0 | 1 within 64 px, **tapering to 0 at 120 px** |
| Shrike BUCKSHOT II · Overpressure | JAM + shove within 64 px | **within 96 px** |
| Shrike BUCKSHOT III · Breach Cannon | 96 px trigger | unchanged. A wider slug trigger risks misses at range |
| Fire Shark DRAGON II · Dragon Lance (stage) | +40% within 120 px of flight | **+60% ≤ 48 px → +40% at 120 px → 0 at 176 px** |
| Dragon Lance boss condition | 1 within 120 px | 1 within 120 px, **tapering to 0 at 176 px** |

Measured effect: neutral to slightly positive (Shrike alone at ×1.0: 20/48, the same as before). It is a feel change, not a balance lever.

### 3.4 Vector Thrusters returns (D-067 amended: 18 Modules)

`sys_hull_vector_thrusters`: Hull, any chassis, **+10% move speed** (`moveSpeedBonusBps: 1_000`). Focus stays exactly 50%, and the speed stays under `MAX_MOVE_SPEED_FX` (864); the fastest stack is 736 × 1.1 = 810. **Ordinal 17, appended** so existing module masks in saves and checkpoints keep their meaning. It needs a bot module score (`HUMAN_MODULE_SCORE`, about 60), strings and art. It is not part of the measured package because it is an optional pick.

## 4. Contracts and pins this touches

- Re-pin: `EXPECTED_V06_DPS` for Shrike and Fire Shark, the Shrike outer/centre ratio pin (the integer `damageSub` rounding moves 0.907 to 0.906), the Lancer chassis pins (`v07Catalog`, `budgets`), `CONTENT_HASH`, the `v07TtkEnvelope` extremes, the Choke / Overpressure / Dragon Lance / Dragon Breath card tests, and the goldens (`pnpm freeze:sim -- --write --reason "balance-v5"`).
- Investigate: the `v07Balance` live bot gate cell Classic C3 × Lancer runs 4,380 t against its 4,200 t cap with the speed change (two cells missing from the 75-cell aggregate).
- Sim code: the Choke and Dragon Lance ramps (`spread.ts` `hitDamageSub` / `buckshotConditionBps`, `flamer.ts` stage bonus and boss condition) plus Overpressure's range. Ramp bounds become card params, not literals.
- Replay compatibility: content-hash change, the usual consequence of re-freezing. Checkpoints written before the update restart from their stage under the new tables.
- Decisions: amend D-067 (18 Modules). Add D-078, covering T0 enemy HP, the plane buffs, the ramped bonuses and live parity as the balance authority. D-062 (pinned weapon tables) is superseded for Shrike and Fire Shark.

## 5. Making it the last rebalance: live parity gate

1. Re-baseline `humanBalance.test.ts` / `humanBalanceCore.test.ts` (`HUMAN_BALANCE_GATES=1`) on the v5 tree. They stay at 12 seeds (the 48-seed version would take about an hour serially), with floors = measured − 3 seeds and a tighter Core spread cap (50 → 42 pp). The 48-seed parity targets belong to the sweep:
   - the four non-Wasp planes within a **12 pp** band;
   - per-plane mean boss fight within **±25% of the Torch's** (the Lancer may be faster; the Shrike misses this, §9).
2. Add the parity sweep to [docs/verification.md](../../verification.md) as **mandatory for any change** to weapons, chassis, Overhaul values, enemy HP or waves, with the exact command. A 15-way parallel run takes about 15 minutes. The research harness is kept in `agents/balance-v5/`; the plan is to promote it to `scripts/balance-sweep.mjs`.
3. **Measured uptime (owner decision pending).** `WEAPON_UPTIME_FACTOR` in `tests/sim/helpers/ttkEnvelope.ts` assumes 0.31 for every ballistic plane and 0.44 for the Wasp. The realized boss uptimes of bare Lv 6 builds with the `average` bot (about 175 fights each) are: beam 0.353, flame 0.248, flamer 0.274, **spread 0.197** (median 0.207), seeker 0.611.
   - Recalibrating every plane to these values breaks the hard 70 s ceiling at T5: Torch S2 70.7 s, Shrike C2 73.1 s.
   - Recalibrating only the Shrike (to 0.21) breaks its own S6 (71.1 s) and C6 (73.5 s) cells. The Shrike's legal uptime window under the current envelope is u ∈ [0.221, 0.287].
   - So the analytic model and the live game disagree on the Shrike. It keeps ×1.15 here. Lifting it further needs either a per-plane measured uptime plus an amended D-076 envelope, or a narrower envelope at T5. That is the owner's call.

## 6. Wave plan

| Seat | Owns | Verify |
| --- | --- | --- |
| A — content | §3.1, §3.2 tables, §3.4 Module (content, strings, bot score) | `contentHashCoverage`, `v07Catalog`, `budgets`, Classic stage suites |
| B — sim | §3.3 ramps as card params | `tests/sim/overhauls/{spread,flamer}.test.ts`, `v07Balance` |
| C — gates | §5 re-baseline, sweep script, `verification.md`; the Classic C3 × Lancer cell | `HUMAN_BALANCE_GATES=1` suites, the full parity sweep |

The integrator re-freezes, re-runs the 48-seed parity sweep on the exact commit, then `pnpm verify:v1`.

## 7. Owner answers (2026-12-11)

- The owner dies in Core S5–S6 **stages**, not bosses. That matches the bot's death cluster, which this plan targets.
- The Volt Wasp may stay strongest. The Lancer may outperform on bosses.
- **Threat scaling** (enemy density or speed per rank) is deferred until the owner has unlocked the higher ranks.

## 8. Roster

| Seat | Who | Branch | Owns |
| --- | --- | --- | --- |
| A+B — content and sim | Opus (integrator) | `balance-v5` | §3.1–§3.3: sector/Classic HP constants, `weapons.ts`, `weaponPlanes.ts`, `overhauls/{spread,flamer}.ts`, `src/sim/systems/weapons/{spread,flamer}.ts`, their tests and pins |
| VT — Module | GLM-5.4 | `balance-v5-vt` | §3.4: `systemModules.ts`, `refitIcons.ts`, Module strings, `HUMAN_MODULE_SCORE` in `tests/sim/bots/humanBots.ts`, Module-count tests |
| C — gates | Opus (integrator) | `balance-v5` | §5, after both merge |

Integration (Opus) merges VT, re-freezes once on the integrated SHA, runs the 48-seed sweep, re-baselines gates and runs `pnpm verify:v1`.

## 9. Integration record (2026-12-11)

- Branch `balance-v5`: `209092f` content and sim, `bc706a0` merged the Vector Thrusters seat (`2a7ced9`, GLM-5.4), `f943830` re-freeze, `25840dd` Refit draw re-pins plus `balance:sweep`, D-078 and the verification mandate, `60e719d` the Shrike hitboxes plus a second re-freeze.
- Phantom Echo's icon moved to the unused `sys_ord_score_emp` art, so Vector Thrusters gets its v0.7 thruster icon back.
- Re-pinned because of the HP cut:
  - pre-boss dead-air caps in `pacingInvariants`. Measured worst: S1 22.67%, S2 20.01%, S3 26.94%, S4 21.73%, S5 11.15%, S6 11.16%. No empty stretch reaches 180 t (worst 141 t);
  - the S5/S6 baseline minimum in `campaignClear`, now 9,600 t (worst 9,883 t);
  - the Classic mini-boss par-TTK floor, 1.2 → 1.1 s (the Shrike's full point-blank fan takes the C6 tank in 1.12 s).
- Parity sweep (`pnpm balance:sweep -- --seeds 48`, `average`): see the shipped rows in §2. The non-Wasp clear spread is 8 pp in Core (39–43) and 6 pp in Classic (45–48), inside the 12 pp target.
- Boss fights: the Lancer is fastest after the Wasp, as the owner allowed. The **Shrike stays slow on bosses** (Core 67 s against the Torch's 55 s, Classic 56 against 40) and so misses the ±25% target. The 12 s analytic floor caps its damage (§5.3), and that is the owner's call.
- The human gates (`HUMAN_BALANCE_GATES=1`) were re-baselined on this tree, using the first 12 seeds of the sweep (§5.1). The Fire Shark Classic boss bands moved with its ×1.15 (C10 mean 65 → 55.6 s).

