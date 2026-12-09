# v0.8 Re-freeze R2: independent sim audit (wave 8, task v5)

Scope: `fa440da` (merged at `d744ec8`) against `wave6/h1/R2_WORKLIST.md`, `wave5/v2/SIM_R1_REVIEW.md` and `wave7/s2/R2_REPORT.md`. Review only; no source changed. Experiments are in `evidence/` (raw output in `evidence/out/`): `EXP_ROOT=<tree> pnpm exec vitest run --config agents/graphics-review/wave8/v5/evidence/vitest.exp.config.ts <name>`, where the tree is a `git archive` of v0.7 (`dd5a620^`), R1 (`d744ec8^1`) or R2 (HEAD).

**Recommendation: accept R2 with the listed fixes.** No P0, nothing to revert; every worklist item is implemented as asked. The one real regression is pacing: pre-boss dead air rose and two of its gates sit at their edge, hidden by the test's single seed. The rest are cleanups and owner notes.

## Findings

### P1-1: Pre-boss dead air is at its gate edge, and the gate seed hides how close

I measured the `pacingInvariants` metric (mastered Lv 6, Beam and Spread) on 8 seeds per sector (`evidence/out/pacing_*.txt`):

| Cell | v0.7 | R1 | **R2** | Gate |
|---|---|---|---|---|
| S2 Beam dead air | 8.1–9.2 % | 6.8–7.9 % | **10.3–10.7 % on all 8 seeds** | < 11 % |
| S1 Beam dead air | 7.6–9.1 % | 5.5–8.1 % | 7.2–**10.3** % (the gate seed is the worst one) | < 11 % |
| S3 Beam dead air | 5.9–7.4 % | 4.9–6.2 % | 8.5–9.7 % | < 11 % |
| S6 Beam longest empty streak | 73–93 t | 92–124 t | 62–**148 t** (3 of 8 seeds at 148; gate seed 71) | < 180 t |

- **Cause:** item 3 moved the lead unit of `atTick: 0` elastic variants to `at = L`. `[(big, 0), (fighter, 30)]` became `[(fighter, 30), (big, 35/36)]`, so the first 30 t of the sub-wave are empty (71 groups, listed in `evidence/out/evdiff.txt`). Spread rose 2–3 pp in S1–S3 for the same reason.
- **Why it matters:** the game is measurably emptier than v0.7, and the next content edit will trip the S2 cell.
- **Fix (content, hash-moving, do it together with any later re-freeze):** in each of those variants, pull the small escort to its own lead-in so something is visible from about t 13–17. Example:
  - In `sector2.ts`, move `enemy_carrier_ace` from `atTick: 30` to `13` at `:206`, `:236` and `:372`.
  - The same pattern applies to `foundry_interceptor` and `slag_minelayer` (S3), `dune_skimmer` (S4), `cryo_interceptor` (S5) and `aegis_ace` (S6); `evdiff.txt` lists every variant.
- **Make the gate honest:** in `tests/sim/pacingInvariants.test.ts:291`, run 4–8 seeds per cell and assert the maximum against the bounds at `:342/:346`. The bounds stay unchanged.

### P2 findings

1. **The O1 "hull on screen" gate cannot be reached; R1 review P2-7's premise was wrong.** `stepEnemyAttacks` has blocked on the hull centre since v0.4 (`onScreen`, `src/sim/systems/enemies.ts:720`, applied at `:733` with the timer parked at 1), so R1 never let bow muzzles fire early. `evidence/o1.exp.ts` proves it: on the pre-R2 tree a destroyer at y = −10 px with its bow muzzle on screen fires 0 bullets, then fires on the hull's first on-screen tick; HEAD is identical. `enemies.ts:773` is dead code, and the O1 test (`tests/sim/originReadability.test.ts:627`) passes without it. **Fix (hash-neutral):** delete `:771–773`, reword the test as a regression test of the v0.4 gate, and record O1 as moot.
2. **Glacier gunship: both beams of a volley leave from one lens.** Emitter choice is per volley (`enemies.ts:436`), so the `bulletCount: 2` pair comes from (−13, 5), then (+13, 5) on the next volley (the unit test asserts this). In v0.7 the V was symmetric about the hull. This affects readability, not difficulty. **Fix (hash-moving; defer or accept):** when `emitters.length === bulletCount`, bullet *i* uses `emitters[i]` (`enemies.ts:779–791`, `spawnEnemyAttack`); otherwise use a single (0, 5) emitter.
3. **Boss-add lead-in delays arrival; timeline lead-in does not.** `applyBossAddLeadIn` (`boss.ts:1313`) slides adds in after the authored tick (blimps up to 53 t late, corvettes 36 t), whereas timeline spawns are dispatched early and arrive on time. There is no "adds must die" gate, `maxAlive` counts sliding adds (correct), boss death frees them, and all bands hold. **Fix:** document it in the R2 report or plan §8; no code change.
4. **Drift on individual boss cells vs v0.7.** Both are inside the 75-cell band, but they are the largest per-boss changes in my campaign runs (`evidence/out/camp_*.txt`, `campsum.py`):
   - Classic Seeker, bosses C2–C4: about +24 to +28 % live fight time vs v0.7. R1 introduced this (+28 %); R2 trimmed it by 1–5 %.
   - Core S5 Beam boss: +10 to +11 % (R1 +3 to +5 %).
   - This is owner awareness only.
5. **The lowHold gate now measures a better bot.** The gate is honest (item 8 below), but about 60 % of the fight-time drop comes from the `LOW_HOLD_FOCUS_BAND_FX` bot change, not content (old bot + R2 content: mean 2,881 t; new bot: 2,761 t). Optional: log the old always-focus policy as a non-gating canary.
6. **Campaign bots ignore the seed early in Classic.** Seeds 20260301, 7 and 1 all give the identical Seeker death at C1 t 3989, so "3 seeds" is one sample until RNG first matters. Vary the start or the bot jitter by seed.
7. **Pre-existing: `verifyReplay` (`src/sim/replay.ts:746`) never compares `contentHash`.** A pre-R2 replay fails as a checkpoint mismatch, not a clean "incompatible content" error. Add `replay.contentHash !== registry.contentHash` to the guard.
8. **Outside the worklist, reported and fine:** the S6 seg 6 frigate/drone swap (frigate 35→100, drone 110→40); Classic ground rows +1–2 and the C5 bomber 16→31 px; `v07Baselines` pins; `bindOffsetXFx/YFx` (hashed via `ENEMY_BULLET_DEFAULTS`, covered by `statePools`).

## Verified correct, item by item

| # | Item | Result |
|---|---|---|
| 1 | Determinism and boundaries | `pnpm check:boundaries`: 0 violations. `pnpm typecheck`: clean. **Full vitest: 122 files, 3,110 tests passed.** `pnpm build`: passed. The diff is integer-only (`divTrunc`, bit ops), has no render/asset imports and no flag/setting reads, and iterates pools by index. `hitStopLatchedInputMask` is on the schema tail (hashed and serialized), initialized in `createPlayer`, and covered by the `statePools` clone/hash/restore tests. |
| 1b | `SIM_SCHEMA_VERSION` stays 6 | Correct. Fields with defaults on the schema tail follow the R1 precedent (5 `EnemySlot` fields). Checkpoints are rejected on `CONTENT_HASH` mismatch (`gameController.ts:2068`), so no stale snapshot can load. Pre-R2 replays fail verification, which is expected (see P2-7). |
| 1c | Latch reset on respawn/continue | It needs none. The latch fills only on freeze ticks while Playing and is cleared on the very next live tick (`input.ts:67-69`), even under takeoff lock. The phase cannot change during a freeze. |
| 2 | Input latch semantics | **Tap-and-release inside a freeze:** one rising edge on the first live tick. **Press inside, held out:** the latched bit fires once, and the live rising edge is 0 because `prevInputMask` was updated during the freeze. **Held across the freeze:** no latch, no double fire. **Release inside:** handled correctly for the hold-bomb (it detonates on the first live tick). A tapped bomb gives a 1-tick launch-and-detonate, the same as a live tap. A deathbomb tap inside a freeze now saves, which is the intended fairness fix. FIRE and FOCUS are level-triggered and unaffected. **Co-op:** per-pilot. Only BOMB, ACTIVE and AUTOFIRE consume `pressed`. No double fire or eaten press found. |
| 3 | Boss add/summon lead-in | Intangible on every collision site (all sites test `leadInTicks > 0`). It is skipped by the cull until it lands. Part-spawned catapults keep 0. Pool pressure is negligible (≤ 53 extra live ticks per add, `MAX_ENEMIES` 256). Adds cannot be killed off-screen or block progress. |
| 4 | Content shifts | 194 events changed (shifts +2 to +88 t, all exactly `at = L`, none earlier). **0 of 2,559 timeline members are lead-in-capped, Classic included** (the R1 harness gives `capByAt=0.0`). Six Classic events moved, so Classic was *not* left untouched, and it has no remaining capped lead-in. 0 fixed-segment overruns. S3 trains stay coupled (loco → flak → cannon spacing kept at 45 t). **Terrain:** 0 ground or sea units on the wrong analytic surface across 18 live Core runs, both before and after (`terrain.exp.ts`). Wave order changed by arrival time in 71 elastic variants (big units now arrive after the fighters). That is inherent to removing the pop-in and is the cause of P1-1. |
| 5 | Muzzle sockets | Cropped from the live packs at 6× (`evidence/sockets.png`). Every socket sits on an opaque gun pixel: bomber nose chin and dorsal turret, zeppelin gun gondolas, gunship dorsal turret and pod tips, glacier wing lenses, loco front buffer, landship sponsons, cruiser turret B, drone eye. Aimed shots aim from the new origin. **First shot vs v0.7:** unchanged. The hull gate is the v0.4 gate, and the timer parks at 1, so the first volley fires on the first tick the hull is on screen. A muzzle that is off-screen falls back to the hull centre. **No enemy lost its fire.** Pressure is slightly *up*: curtains from the bomber, loco and cruiser start 27–34 px closer to the player. |
| 6 | Planes, pickups, splines | Re-measured all 5 planes over every bank frame. They match the report exactly (anchor-edge convention). Pickup clamp [8, 262] px: tested. Spline clearance is back on body radius, which is v0.7's trajectory. |
| 7 | Hit table | `node tools/simsize/enemyHitGeometry.mjs --check`: "up to date", exit 0. `R1_PINNED_*` and `W4_PINNED_EXCEPTIONS` are gone. 48 non-null rows. Only the generic 1 px / 2 px tolerance remains. |
| 8 | 16-seed boss gate | Reproduced exactly: median 2,743, max 3,004, 0 over 3,600. **34 extra seeds (16–48, 20260101): median 2,704, max 2,980, 0 over 3,600.** The seed set is contiguous plus the historically worst seed, not cherry-picked. The bounds have about 20 % headroom (median) and are neither vacuous nor brittle. The 60 s intent is kept by "≤ 1 seed > 3,600 t". With the old bot, the R2 content also shows no anti-phase mode (max 3,200 over 50 seeds). v0.7 old-bot max was 3,429. |

## Balance: net R1 + R2 vs v0.7

These are full Core (S1–S6) and Classic (C1–C10) campaigns: 5 planes × 3 seeds × {baseline, mastered} = 60 campaigns per tree. "Live" excludes hit-stop ticks (`evidence/out/campsum.txt`).

| Campaign / bot | Live clear vs v0.7 | Boss live time | Hit-stop added | Deaths v0.7 / R1 / R2 |
|---|---|---|---|---|
| Core baseline | **+0.2 %** | −1.1 % | +635 t (~1.1 %) | 1 / 1 / 2 |
| Core mastered | +0.6 % | 0.0 % | +627 t | 0 / 5 / 0 |
| Classic baseline | +0.4 % | +1.6 % | +797 t (~1.3 %) | 0 / 0 / 3* |
| Classic mastered | +0.1 % | +0.6 % | +823 t | 0 / 0 / 0 |

\*The 3 Classic deaths are the single seed-independent C1 event (P2-6). Both Core R2 deaths are Seeker in S6 segment 6 near a sky frigate. Neither frigate event was moved; the deaths come from chaotic divergence.

**Plainly: the game is neither easier nor harder in any way that matters.** Bot clear times are within ±1.2 % of v0.7 on every plane (Classic Seeker +2.8 %). Boss time to kill is within ±2 % in aggregate (outliers in P2-4). Deaths stay at 0–2 per 15 campaigns. Hit-stop adds about 1.1–1.4 % wall-clock time. S1–S3 are about 2 pp emptier before the boss (P1-1). The only pressure increase is the forward curtain origin on 3 units.

**Bands at their edge:** S2 Beam dead air (P1-1); S6 Beam empty streak (148 of 180 t); the 75-cell live boss ceiling at 4,161 of 4,200 t (S2 Seeker; from the report, not reproduced). The lowHold gate is **not** at its edge. I confirmed the 16-seed values and the Beam/Flamer parity (2.9–6.8 %) in the test logs.

## Not verified

The exact 75-cell numbers and the 2P coverage pins (tests pass, not instrumented); Playwright/e2e golden replay parity (not run); in-game muzzle flashes (I checked socket pixels in the pack sheets only).
