# v0.9 g1: 8 System Modules per run, each one stronger (+ C10 quad turret)

Branch `v09/g1o-modules-eight`, based on `cf8bf95` (main / `v09/balance`). Commits:

| commit | what |
|---|---|
| `b3cac66` | balance(modules): 8 System Modules per run, each one stronger |
| `97ae3aa` | balance(classic): move the C10 quad turret off the core's column; re-size C10 |
| `10608d2` | test: v0.9 g1 single re-freeze (`CONTENT_HASH 1_206_417_745 -> 4_176_859_040`, goldens) |
| (this) | docs(g1): report, scripts, raw data |

Weapon Overhauls are untouched: same slots, same values, same par Overhaul counts.

## 1. Cadence: exactly 8 Module acquisitions per full run (Threat 0–3)

Old cadence. Core offered **11** Module acquisitions: 5 post-boss Modules plus 6 Zeppelin crates (S1–S6). Classic offered **9**: 4 post-stage Modules plus 5 crates (C1/C2/C5/C6/C8). With `MAX_MODULE_BAYS = 8`, the bots filled all 8 bays by Core S5 / Classic C9. The later offers were SWAP-or-skip, so a typical full run showed 9–11 Module cards and the last ones changed nothing.

New cadence. A full Threat 0–3 run has exactly 8 acquisitions, so a pick never lands in a full build. The SWAP path is still in the engine but a normal run no longer reaches it.

**Core (6 sectors)**

| sector | post-boss Module | Zeppelin drop | Modules on arrival, old → new (`skilled` bots, means) |
|---|---|---|---|
| S1 | 1 | **medal cache** (was Module crate) | 0 → 0 |
| S2 | 1 | Module crate | 2.0 → 1.0 |
| S3 | 1 | **medal cache** (was Module crate) | 4.0 → 3.0 |
| S4 | 1 | Module crate | 6.0 → 4.0 |
| S5 | 1 | **medal cache** (was Module crate) | 8.0 → 6.0 |
| S6 | — (no post-boss Refit) | Module crate (opens on pickup) | 8.0 → 7.0, then 8 at the S6 crate |
| **total** | **5** | **3** | **8** (was 11 offered, capped at 8) |

**Classic (10 stages).** The smallest, most even change: the C2 Zeppelin's `retrofit_crate` became `medal_cache`.

| stage | C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 |
|---|---|---|---|---|---|---|---|---|---|---|
| post-stage Module | | 1 | | 1 | | 1 | | 1 | | |
| crate Module | 1 | ~~1~~ → medal cache | | | 1 | 1 | | 1 | | |
| Modules on arrival, old (`skilled`) | 0 | 1 | 3 | 3 | 4 | 5 | 7 | 7 | 8 | 8 |
| Modules on arrival, new (`skilled`) | 0 | 1 | 2 | 2 | 3 | 4 | 6 | 6 | 8 | 8 |

Classic Modules now land after stages 1, 2, 4, 5, 6, 6, 8, 8. Before the change they landed after 1, 2, **2**, 4, 5, 6, 6, 8, 8 (9 offers).

**Threat 4–5.** Crates are disabled there (they downgrade to a medal cache), so only the post-boss / post-stage Modules remain: Core 5, Classic 4. The rule is unchanged; it just falls out of the new counts.

**Crates are missable.** The `average` bot ends cleared runs with 7.83 Modules on Core and 7.88 on Classic, because a Zeppelin is sometimes not killed. `skilled` ends with 7.98 and 8.00. Before the change, the surplus offers hid misses and the mean was always 8.00.

**Par builds (`PAR_BUILD_BY_SECTOR`, Drop-In and Boss Practice kits).** Module counts for S1–S6 changed from 0/2/4/5/7/8 to **0/1/3/4/6/7**, which matches the new arrival counts. Weapon levels (3,4,5,5,6,6) and Overhaul counts (0–5) are unchanged.

`CLASSIC_PAR_BUILD_BY_STAGE` is unchanged because it already counted guaranteed post-stage Modules only.

Content files:
- `src/content/draftSchedule.ts`: new `zeppelinCrateModule` flag per schedule row, plus `PAR_BUILD_BY_SECTOR`.
- `src/content/sectors/sector1.ts`, `sector3.ts`, `sector5.ts` and `src/content/classic/classicStages1to5.ts` (C2): Zeppelin spawn `guaranteedDrop: 'medal_cache'`.

The UI copy is unchanged. `strings.en.ts` states no per-run Module count. The Refit Bay steps read the live queue, and the SWAP copy ("All 8 Module Bays are equipped") and the Threat card ("Zeppelin module crates disabled") are still accurate. The card texts are covered below.

## 2. All 18 Modules: old → new

The guide was +30–60%. Values live in `src/content/systemModules.ts` and the twin in `src/sim/constants.ts`. Every card summary was rewritten to the new numbers; `v07Catalog` pins these texts.

| # | Module | old | new | cap / note |
|---|---|---|---|---|
| 1 | Aegis Cell | +1 max shield (empty), −15% Capacitor | **unchanged** | shields ≤ 2; already the bots' top pick (Owner call) |
| 2 | Reinforced Capacitor | shatter lockout −45 (180 → 135 t) | **−60 (180 → 120 t)** | 120 t lockout floor |
| 3 | Aegis Ramming Prow | 90 dmg, 40 px shove | **120 dmg (one-hit on ≤ 120 HP light air), 48 px** | 0 Capacitor on ram kills |
| 4 | Cryo-Cooled Cells | recharge −480 t (40 → 32 s) | **−720 t (40 → 28 s)** | floor `MIN_CHARGE_RECHARGE_FLOOR_V4` 1_920 → **1_680** |
| 5 | Afterburner | 10-tick dash, 180 t cooldown | **12-tick dash, 120 t cooldown** | no i-frames |
| 6 | Vector Thrusters | +10% move | **+15%** | move ≤ 864 Fx; Focus stays 50% |
| 7 | All-Weather Stabilizers | +5% move, chill / wind ×0.50 | **+8% move, chill / wind ×0.35** | move cap |
| 8 | Ordnance Rack | +1 bomb, +15% frag | **+1 bomb, +30% frag** | bombs ≤ min(chassis+1, 4) |
| 9 | Napalm Barrage | 4 pools, 40/s for 3 s | **4 pools, 60/s for 4 s** | 0 boss damage |
| 10 | Bomb Shrapnel | 12 shards at 25% | **16 shards at 40%** | non-boss only |
| 11 | EMP Harvester | +150 Score per erased bullet | **+250** | max 50 bullets |
| 12 | Graze Radar | +4 px graze | **+6 px** | graze ≤ 24 px (6_144) |
| 13 | Graze Siphon | +30% graze Capacitor | **+45%** | total gain bonus ≤ +50% |
| 14 | Kill Surge | +25% kill Capacitor, 3 s chain grace | **+40%, 4 s grace** | total gain bonus ≤ +50% |
| 15 | Emergency Bulwark | +35% Capacitor on last life | **+50%** | total gain bonus ≤ +50% |
| 16 | Tractor Array | 48 px magnet | **64 px** | = tractor cap 16_384 |
| 17 | Point-Defense Drone | 80 px, one dart / 36 t | **96 px, one / 24 t** | ordnance only |
| 18 | Ace Telemetry | +4 px pickup, +50% dismantle Score | **+8 px, +75%** | |

Degenerate stacks are capped by the existing `derivePilotStats` clamps:
- move ≤ 864 Fx (Thrusters + Stabilizers on Shrike clamp at 864 / 432 Focus);
- graze ring ≤ 24 px;
- tractor ≤ 64 px;
- Capacitor gain bonus ≤ +50% per source (Siphon + Surge + Bulwark do not compound past it);
- lockout ≥ 120 t;
- recharge ≥ 1_680 t.

The one cap that moved is the recharge floor (1_920 → 1_680). It had to move, or Cryo-Cooled Cells could not buy anything new on chassis that were already near the old floor.

## 3. Power neutrality (bots, 24 seeds per plane, before = `cf8bf95`, after = final tree)

**Do the bots see Modules?** Mostly yes. `tests/sim/bots/humanBots.ts` picks Modules by a fixed priority: Aegis Cell, then Cryo-Cooled Cells, Reinforced Capacitor, Emergency Bulwark, Ordnance Rack, Tractor Array, Point-Defense Drone, …, with Afterburner, EMP Harvester and Ace Telemetry last. The value changes therefore reach the bots through shields, lockout, recharge, move speed, graze, tractor, Capacitor gain, bombs, napalm, shrapnel and point defense. What they cannot see:
- they never press ACTIVE, so Afterburner is dead weight to them;
- they never Focus;
- EMP Harvester and Ace Telemetry are Score-only;
- Ramming Prow only fires on collisions, which the bots try to avoid.

5-plane clear rate (`average`; `skilled` is 120/120 everywhere, before and after):

| campaign | Threat 0 | Threat 1 |
|---|---|---|
| Core | 95/120 → 96/120 (**+0.8**) | 87/120 → 92/120 (**+4.2**) |
| Classic | 117/120 → 115/120 (**−1.7**) | 105/120 → 107/120 (**+1.7**) |

All four cells are inside the ±8-point target.

Largest per-plane moves at n = 24:
- Volt Wasp Core T1 +17 (17 → 21);
- Volt Wasp Core T0 −12 (20 → 17);
- Volt Wasp Classic T1 +12.5;
- every other plane is within ±8.

The two Core Wasp cells were re-run with 48 fresh seeds on both trees (`data/wasp48_*`):
- T0: 41/48 → 40/48 (−2);
- T1: 39/48 → 37/48 (−4).

Pooled over 72 seeds, Wasp Core is T0 −5.6 and T1 +2.8, so the n = 24 swings were noise. Wasp Classic T1 +12.5 is mostly the C10 change (§4): C10 deaths fell from 7 to 4.

Boss seconds barely move: per plane, the mean over all bosses changes by ≤ 1.5 s, except Classic C10 (§4). Lives left at clears are the same or higher in most `average` cells (typically +0.1 to +0.7). A few cells are lower, the largest being Lancer Core T0 at 3.74 → 3.21. Death stages stay where they were: Core S1/S2/S6, Classic C10.

Full tables (clear, death-stage histogram, per-boss seconds, lives, Modules on arrival):
- `data/tables_core.md` (before vs `b3cac66`; the C10 commit does not touch Core, and the goldens prove it);
- `data/tables_classic.md` (before vs final tree).

## 4. C10 quad turret

The quad turret sat at x = 0, directly over the core's column. It soaked straight-firing weapons aimed at the core, so Prism Lancer and Torch Bulwark fights ran long: `average` Lancer 109 s, `skilled` Lancer 99 s.

Changes:
- **Position.** `C10_QUAD` moved from x 0 to **x +30, y −36**. The hitbox (`c10MegaFortress.ts` part), the muzzle and the render part all moved together. That covers `offsetX`, the arc-socket offset, the dead-quad fire overlay, and the spritegen `SOCKETS.quad` socket.
- **Art.** The baked hull art still paints the empty crown barbette disc at (0, −36). I did not regenerate the art (Owner call).
- **HP.** With the quad moved, `average` Fire Shark dropped to 54.3 s (96 seeds) at the old HP. C10 `bossHpMultBps` went from **22_300 to 26_700** (effective 27_295.2 → 32_680.8 HP), which brings Fire Shark back to ~65 s.
- **Timeout.** `timeoutTicks` went from 10_800 to **7_200** (120 s), because the old 180 s was clearly oversized once Lancer/Torch stopped stalling. 120 s is 1.46× the slowest plane mean (Shrike T1, 82.4 s). The slowest single fight was 90.3 s, and there were 0 C10 timeouts in 480 runs.

C10 seconds, mean (× Fire Shark), 24 seeds, final tree:

| plane | `average` T0 before → after | `average` T1 after | `skilled` T0 before → after | `skilled` T1 after |
|---|---|---|---|---|
| Fire Shark | 64.6 → **65.3** (96 seeds: 65.1, 58.7–74.1) | 68.1 | 43.3 → 42.8 | 44.3 |
| Prism Lancer | 109.2 (1.69×) → **58.1 (0.89×)** | 60.4 (0.89×) | 99.0 → 39.7 (0.93×) | 40.8 |
| Cyan Shrike | 69.6 → 79.9 (1.22×) | 82.4 (1.21×) | 48.1 → 53.3 (1.24×) | 55.4 |
| Volt Wasp | 49.0 → 58.3 (0.89×) | 60.6 | 38.4 → 45.7 (1.07×) | 46.8 |
| Torch Bulwark | 81.5 (1.26×) → 63.5 (0.97×) | 65.6 | 85.3 → 41.0 (0.96×) | 42.8 |

- Lancer is now 0.89× Fire Shark, inside the 1.3× target.
- Shrike is the slowest at 1.22×. It does not stall on the quad, so it simply pays the +20% HP. Its fights are still inside 120 s by a wide margin.
- Variance collapsed. The old Lancer range was 74–148 s; the new one is 50–64 s.

C10 data:
- `data/c10q_*.jsonl`: quad moved, old HP;
- `data/c10h267_*.jsonl`: quad moved, HP 26_700, including 96 Fire Shark seeds;
- `data/c10_before.txt` and `data/c10_final.txt`.

## 5. Gates and pins moved (old → new, why)

| pin | old → new | why |
|---|---|---|
| `v07Freeze` `CONTENT_HASH_V07_REFREEZE_2` | `1_206_417_745` → `4_176_859_040` | single g1 re-freeze (content changed) |
| `GOLDEN_SECTOR_HASHES` (6) / `GOLDEN_CLASSIC_STAGE_HASHES` (10) | all 16 re-pinned | **contentHash only**: `goldenIdentity.exp.ts` shows all 16 windows byte-identical in gameplay state on `cf8bf95`, `b3cac66` and `97ae3aa` (`data/golden_identity.jsonl`) |
| `classicStages6to10` C10 `bossHpMultBps` / band ceiling | 22_300 → 26_700 / 26_000 → 26_700 | C10 re-size |
| `classicStages1to5` C10 ladder end | 27_295.2 → 32_680.8 HP | C10 re-size (C10 is still exempt from the strict ladder) |
| `v07TtkEnvelope` `C10_FINALE_ANALYTIC_MAX_SEC` / finale extreme | 90 → 110 s / 88.27 → 105.68 s | The analytic model has no geometry, so it sees only +20% HP, not the quad move; the live gates below are the real check |
| `v07Balance` C10 live cap 6_600 t / wall 6_720 t | unchanged (comments only) | still pass |
| `humanBalance` C10 bands (single [46, 79] s, mean [60, 72] s) | unchanged (comment only) | still pass |
| `v07Catalog`, `refitOffer`, `refitBuildcraft` par rows | Modules 0/2/4/5/7/8 → 0/1/3/4/6/7 | new cadence |
| `campaignClear` S6 | 8 kit Modules + crate SWAP → 7 kit + 1 crate = 8, no `swap_` | new cadence |
| `classicStages1to5` | C2 Zeppelin drops `medal_cache`; `zeppelinCrateModule` per stage | new cadence |
| Module value pins in `v07Catalog`, `survivalInvariants`, `coopContract`, `hitboxContract`, `v06Balance`, `v07CoopEdge`, `bossDismantle`, `statePools` | each old value → the new value in §2 (e.g. floor 1_920 → 1_680, Shrike boosted move 864/432, Siphon 1_087 overflow, dismantle 17_728) | Module buffs |

## 6. Verification (final tree `10608d2` + docs)

| check | result | log |
|---|---|---|
| `pnpm check:boundaries && pnpm typecheck && pnpm exec vitest run --maxWorkers=6` | **124 files / 2_982 tests passed** | `data/suite_final.txt` |
| `pnpm build` | passed (web bundle check: 58 files, 0 Tauri references) | `data/build.txt` |
| opt-in gates `HUMAN_BALANCE_GATES=1` (`humanBalance` + `humanBalanceCore`) | **2 files / 12 tests passed** (903 s); no gate needed a re-set | `data/optin_gates.txt` |
| `pnpm exec playwright test --project=chromium` | **43 passed, 1 failed**: the known `v01a.spec.ts:107` latency-p95 flake. Re-run alone with `--workers=1`: **2 / 2 passed** | `data/e2e_chromium.txt`, `data/e2e_v01a_rerun.txt` |

The terrainField "Real-Sim S2–S6" test timed out once at 20 s during an earlier run while the machine was at load ~28 from the bot grids. It passes in the idle full run above. `data/suite_full.log` is the run before the last C10 ladder pin was moved: 1 failure, `classicStages1to5` 27_295.2 → 32_680.8, folded into `97ae3aa`.

## 7. Owner calls (option picked closest to the owner's words; alternatives listed)

1. **Core crates in S2 / S4 / S6.** This spreads the 8 Modules 1 per sector plus a bonus every other sector, and lets S6 keep its on-pickup crate. Alternative: S1 / S3 / S5 crates (Modules arrive earlier).
2. **Classic drops the C2 crate.** It was the only back-to-back double (C2 post-stage + C2 crate). Alternatives: drop C6 or C8 instead.
3. **Non-crate Zeppelins still fly** and drop a `medal_cache` (existing pickup, 5 medals). Alternative: a bomb pickup.
4. **Aegis Cell is unchanged.** It is already the strongest Module and the bots' first pick; buffing it to +2 shields would break the shields ≤ 2 cap.
5. **The recharge floor moved from 1_920 to 1_680** so Cryo-Cooled Cells' buff is real. Without that, its new value would clamp to the old floor on most chassis.
6. **`CLASSIC_PAR_BUILD_BY_STAGE` is unchanged** because it counts guaranteed Modules only. Alternative: count crates (0,1,2,2,3,4,6,6,8,8).
7. **Core par S6 = 7 Modules.** The S6 crate arrives mid-stage, so S6 Boss Practice gets 7, not 8.
8. **Pre-existing, not changed:** Classic Boss Practice reuses the Core par rows (sector index clamped to 5).
9. **C10 quad at x +30.** The hull art still paints the empty barbette at (0, −36), and the art was not regenerated. Mirror to −30 if the owner prefers the left side.
10. **C10 analytic ceiling 90 → 110 s.** The live `humanBalance` bands are the binding check and are unchanged.
11. **C10 timeout 180 → 120 s.** Clearly oversized once Lancer/Torch stopped stalling; 1.46× the slowest mean.
12. **Commit trailer.** It says `Co-Authored-By: Claude Opus 5.5` (the model that did the work), not the requested Fable 5.2.

## 8. Not measured

- **Afterburner.** The bots never press ACTIVE.
- **Focus-dependent feel.** The bots never Focus.
- **Score-only Modules.** EMP Harvester and Ace Telemetry change Score only; no Score-balance gate was run.
- **Ramming Prow.** The bots avoid collisions, so it is barely exercised.
- **Real players and how the Modules feel.** Whether 8 stronger Modules *feel* consequential is a playtest question.
- **Co-op, Threat 2–5, Arcade Pure.** Threat 4–5 cadence is covered by the unit tests, not by bot grids.
- **The C10 hull art** at the new quad position (no screenshot taken).

## 9. Files

- Scripts:
  - `campaign.exp.ts` + `run_camp.sh`: bot grids (`CAMPAIGN`, `PRESET`, `WEAPON`, `THREAT`, `SEEDS`);
  - `summarize.py`: before/after tables;
  - `sum_c10.py`: C10 seconds;
  - `goldenIdentity.exp.ts` / `goldenPins.exp.ts`: re-freeze proof and pins;
  - `vitest.g1.config.ts`.
- Data:
  - `data/camp_before_{core,classic}.jsonl`: `cf8bf95`;
  - `data/camp_modules_{core,classic}.jsonl`: `b3cac66`, before the C10 change;
  - `data/camp_final_classic.jsonl`: final tree;
  - `data/wasp48_*`;
  - `data/c10*`;
  - `data/golden_*`;
  - logs.
