# v0.8 Re-freeze R1 — independent sim review (wave 5, task v2)

Scope: R1 as merged (`dd5a620` → `f531385`, then `8bc4c70`), at `7c17ffa`. Review only; no source changed. Evidence is in `evidence/`. The `*.exp.ts` experiments run with `pnpm exec vitest run --config agents/graphics-review/wave5/v2/evidence/vitest.exp.config.ts <name> --reporter=verbose` and swap table rows through `vi.mock`.

**Recommendation: keep R1, with the listed fixes.** No P0. Both P1s are gate/test hygiene that will fail the *next* re-freeze, not live gameplay bugs. Batch the P2s into the planned Phase 5 re-freeze (R2); most move golden hashes.

## Verified correct

| Area | Result |
|---|---|
| Suite | `pnpm check:boundaries`: 0 violations. `pnpm typecheck`: clean. Full `vitest run`: **109 files / 2,859 tests passed** (238 s), determinism goldens included. |
| Fixed point | The new sim/content code has no `Math.*`, no float `/`, no Date or random calls. The table is integer Q24.8 (`Math.trunc` happens in the generator only), it is committed, and `Object.keys` over a record only builds a record, so iteration order has no effect. |
| Boundaries / settings | `src/sim` and `src/content` import nothing from render or assets. Hit-stop is written only by the sim (`combat.ts`, `boss.ts`, `economy.ts`). `src/app` never reads it, and render only reads it to freeze decoration. No setting or flag reaches sim state. |
| Lead-in cache | `LEAD_IN_PLANS` and the scratch slot depend only on content (event, registry, `sectorId`, segment-constant scroll speed); no RNG or player state. Scroll speed is set before every dispatch, so a spawn cannot be skipped or doubled. |
| State | All five new `EnemySlot` fields are in `ENEMY_DEFAULTS`, so they are hashed, cloned and covered by the schema-tail tests. |
| Aim from muzzle | `spawnEnemyAttack` (`enemies.ts` ~893–920) computes target, range, `fxAtan2` and `fxAimVelocity` from the **new origin**; nothing inherits a hull-centre aim. Emitter units are not in `ROTATING_ENEMIES`, so screen-frame sockets match the drawn hull. Alternation is one bit per attack. |
| Linked pods | Pods inherit `leadInTicks`. Parent and pod each decrement it once per tick, and both are intangible during the slide. |
| Pool | `MAX_ENEMIES = 256`. Early dispatch and later culls cannot plausibly exhaust it. |
| 2P / respawn | Respawn y (326 px) is inside every clamp; the 20 px beacon touch radius covers the largest clamp difference (9 px); pilots never collide, so overlap is unchanged. |

### Collision-site audit (Q2): every site uses the right radius

| Radius | Sites (all ✓) |
|---|---|
| **shot** | player shots, beam/rail shots, bomb shrapnel (`combat.ts:1796`); chain/explosion `nonBossSplash` (`combat.ts:371`, `shared.ts:552`); FUSE/seek `findNonBossEnemy` (`combat.ts:425`, `shared.ts:597`); ANCHOR (`shared.ts:1158`); ORBIT (`shared.ts:1266`); flame ignite (`flame.ts:117`); napalm (`combat.ts:1892`); boss summons/adds (`boss.ts:1360`, `1407`, split as for timeline units) |
| **body** | pilot ram vs air enemy (`combat.ts:1517`); air-boss part overlap and push-out (`combat.ts:1226–1363`, `1606`); elite ×1.25 body (shot = max) |
| none (lead-in guard only) | arc chain (`combat.ts:459`), bomb pass 3, seeker lock (`enemies.ts:277`), burn, radar buff |
| unchanged | boss parts (`boss.ts:293`, shot = body by design), seeker/flamer boss analytics (`geo.tr`); graze and shields test bullets only |

No site uses the wrong radius or was missed. One slip: spline edge clearance (`timeline.ts:520-521`) uses the shot radius although `pools.ts:217` documents body (P2-3).

## Findings

### P1-1 — The pinned-table decision is right, but its stated cause is wrong and the exceptions mask drift

**Measured.** I swapped rows through `vi.mock` on seed 777, lowHold, Spread:

| Variant | Boss fight (t) |
|---|---:|
| pinned R1 table | 2,940 |
| full regen | **3,642** |
| regen without `boss_drone` | 3,649 |
| pinned + `boss_drone` only | 2,945 |
| pinned + `missile_corvette` only | 3,054 |
| every other single row | 2,930–2,940 |

- **The boss drone is irrelevant.** The jump comes from pre-boss rows changing the state the bot enters the boss with: bossStart 7,121 → 6,942.
- **The trace shows a bot-tracking mode, not harder balance.** In Colossus phase 2 the core sits at 172,987 HP for about 600 t while the lowHold bot oscillates anti-phase to the boss sweep (player x ≈ 238 while boss x ≈ 81). Under the pinned table the same span takes 178 t.
- **The gate is a coin flip on a discrete mode.** Over 42 seeds (1–40, 777, 20260101):

| Table | mean | median | p90 | max | >3,600 |
|---|---:|---:|---:|---:|---:|
| body-only radii (no D5) | 2,918 | 2,925 | 3,074 | 3,166 | 0 |
| pinned R1 | 2,951 | 2,943 | 3,102 | 3,171 | 0 |
| regen | 2,994 | 2,964 | 3,122 | **3,650** | **3** (seeds 16, 25, 777; all 3,642–3,650) |

The regen table moves the bulk by +1.5%, and a separate 3,645 t mode appears in 7% of seeds. The 3,600 ceiling is a single-seed assertion on a bimodal bot outcome, so it is **brittle**. (A side result: D5 itself makes the Spread boss fight 1.1% *longer*, because the larger radii make adds better pellet sponges.)

**The exceptions are open-ended.** The table is stale on **12 of 48 rows**, not 7. `aa_turret`, `coastal_battery`, `glacier_gunship`, `shutter_bunker` and `turret_grid_node` drift by 0.4–0.8 px, inside the default tolerance, so nobody sees them. `node tools/simsize/enemyHitGeometry.mjs --check` fails today. `W4_PINNED_EXCEPTIONS` (`tests/content/enemyHitGeometry.test.ts:33`) widens tolerances to 3–5 px with no expiry, so further art drift inside those widths now passes silently. The concrete gaps on the pinned table:

| Enemy | Gap |
|---|---|
| corvette | shot r 2.5 px small vs its 41 px art |
| crawler | shot r 2.7 px *larger* than its shrunken art |
| slag minelayer | extent 5 px short (small pop-in/out) |
| radar spire | extent 4 px short (small pop-in/out) |

**Fix:**
1. Now: replace the tolerance exceptions with an exact art snapshot per excepted row (e.g. `{ shotHitRadiusFx: 4_408, halfWPx: 43, halfHPx: 51 }` for the corvette, taken from `measureEnemyArt()` today). Any *further* art change then fails, and each row states what it waives. Add the five silent rows the same way. Note in `--check`'s output that the table is intentionally pinned until R2.
2. At R2: regenerate the whole table, re-freeze, and delete the exceptions.
3. At R2: replace the single-seed `toBeLessThanOrEqual(3_600)` (`determinism.test.ts:420`) with a seed-set gate. For example, over 16 fixed seeds: median ≤ 3,300 and max ≤ 3,900, or ≤ 1 seed over 3,600. Alternatively, fix the lowHold bot's x-tracking of a sweeping boss. Both keep the 60 s design intent without coupling art churn to one chaotic seed.

### P1-2 — The live boss band has 11 t of headroom, and hit-stop is counted as difficulty

`v07Balance` asserts `bossTicks ≤ 4,200` (`tests/sim/v07Balance.test.ts:191`). `bossTicks` includes the D6 freezes: at least 8 t per cell, plus 4 t per part break and bomb. The S2 Seeker cell sits at 4,189. v0.7's band was defined on fight time, before hit-stop existed, so R1 silently spent part of the budget on wall-clock freezes. R2 (boss geometry) will almost certainly trip it.

**Fix:** gate `cell.bossTicks - cell.hitStopTicks` against `[900, 4_200]`. The telemetry already exists, and the overhead identity at line 195 already separates the two terms. Keep a separate wall-clock sanity cap if you want one, such as ≤ 4,320.

### P2 (batch into R2 unless noted)

1. **Boss phase adds and summons get no lead-in.**
   - **Problem:** `spawnPhaseAdds` (`boss.ts:1394-1403`) and `stepBossSummons` place units at `y = −entryOffset` (10–24 px). Corvettes (visible half-H 51 px), Red Blimps (55 px) and Heavy Gunships (50 px) therefore pop in half-drawn at every boss phase change. This contradicts R1's own goal, and the report does not list it. Their cull margins *do* use `visHalf`, so they also linger off-screen longer than before.
   - **Fix:** run the same `spawnLeadInTicks` slide in both paths, intangible as on the timeline. It is hash-moving.
2. **Lead-in is capped by `at`.**
   - **Problem:** `timeline.ts:639` and `:727` cap the lead-in at the authored tick. 104 of 2,559 non-coop members (4%) still pop in partially. They are mostly elastic sub-wave events at `atTick: 0`, including Red Blimps (needs L 53) and corvettes (L 36); the full list is in `evidence/content_stats.txt`.
   - **Fix:** at R2, move those events' `atTick` to ≥ L in content (≤ 53 t later). Elastic sub-waves cannot borrow ticks from the previous sub-wave.
3. **Spline edge clearance uses the shot radius** (`timeline.ts:520-521`).
   - **Problem:** off-edge spline starts are pushed out by shot r rather than body r. 491 events shift their trajectory by up to 1.1–1.7 px (fighters, torpedo bombers) and up to 6.2 px (super bomber, 2 events). The lead-in already makes the clearance redundant for v0.8 art.
   - **Fix:** use `e.bodyRadiusFx` at R2, or now correct the comment at `pools.ts:217` and `timeline.ts:518` to say "shot radius".
4. **Plane envelopes don't match the final art.** Both live in `src/content/weaponPlanes.ts`.

   | Plane | Clamp line | Was (half-W / nose / tail) | Final art | Change to | New clamp |
   |---|---|---|---|---|---|
   | `wpn_flame` | :235 | provisional 20 / 18 / 20 | `v7-planes-props` `v8s_plane_flame_p1_b*`: 42×37, max over bank frames 21 / 19 / 18; twin props at (±13, −14), 14 px wide, reach ±20 and stay inside | `hullHalfWFx: 5_376`, `hullNoseFx: 4_864`, `hullTailFx: 4_608` | x 19–251, y 17–344 (was 18–252, 16–342) |
   | `wpn_flamer` | :205 | `v8p_player_fighter` 36×32, half-W 18 (that pack is not in `packs.json`) | `v7-planes-props`: 34×32 (17 / 16 / 16) | `hullHalfWFx: 4_352` | x 15–255 |

   The jets match within 1 px of nose.
5. **Edge pickups.**
   - **Problem:** `spawnPickup` (`economy.ts:83`) keeps the enemy x unclamped. With the base collect radius (12 px), a drop at x < 5 px (spread) or x < 6 px (flame) is now unreachable without a tractor, and a missed medal breaks the chain. This is latent: 0 of 2,725 drops in 80 S1 runs.
   - **Fix:** clamp the spawn x to [8 px, 262 px].
6. **Hit-stop eats taps.**
   - **Problem:** during a freeze `stepWorld` (`step.ts:210`) skips `stepInputAndTimers`, so a press *and* release entirely inside the freeze is lost. This is pre-existing with level-up, but D6 makes freezes common (2–8 t). A held button still registers on the next live tick.
   - **Fix:** OR the inputs into a per-pilot latched mask during freeze and consume it as a press on the first live tick (new appended state field).
   - **Not exploitable:** i-frames, deathbomb windows and attacks pause with the world; freezes are `maxInt` and only start on live ticks, so they cannot chain into a stall; co-op shares one freeze; replays record frozen ticks deterministically; the tick-based boss bomb cool-down loses ≤ 8 t of live time.
7. **Muzzle on screen, hull off screen.**
   - Volleys v0.7 dropped (hull centre off-field) now fire from an on-field bow muzzle (destroyer +29 px, frigate +31, corvette +11), so top-entering ships can open fire slightly earlier. Readable, but an unisolated pressure change. Owner decision: keep it, or require `e.y ≥ 0`.
8. **Hull-centre fire** is unchanged since R1: V8_UNIT_RIGS still lacks muzzle sockets for super bomber, retrofit zeppelin, heavy gunship, glacier gunship, rail locomotive and the landship/cruiser hull guns (the boss drone now has art, no socket). Add sockets, then emitters, at R2; the rig-socket test enforces them.

## Balance (Q7)

- **Hit area:** across 2,604 non-coop spawns (all Core and Classic segments, elastic variants weighted 1/n, plus boss adds), D5 raises the spawn-weighted shot radius by **×1.073** (linear) and the hit **area by ×1.157**.
  - 18 of 48 enemies are unchanged (×1.00).
  - The big movers are rare: classic heavy tank ×3.23 area (3 spawns), sky frigate ×2.48 (19), super bomber ×1.59 (13), coastal battery ×1.45, bridge ×1.42.
  - The common fighters move ×1.19–1.29.
  - So D5 is a mild "easier to hit" change, concentrated on large ships, as intended.
- **Survival** cannot move through D5 (body radius and player hitbox unchanged; campaign deaths 1 → 0).
- **Bands at their edge:**
  - The live boss S2 Seeker cell (P1-2).
  - The lowHold Spread gate (P1-1). It is not at its edge on the pinned table (max 3,171 of 3,600), but it is brittle to any perturbation.
  - The analytic TTK envelope is untouched because boss parts are unchanged. Pacing dead air improved in 10 of 12 cells.

## The 7 (really 12) exceptions (Q8)

**Safe for gameplay** (worst: ±2.7 px shot radius on two units; goldens agree with the pinned table), **unsafe as a test** (they hide new drift). Retire them:

1. Now, convert them to exact snapshots (P1-1).
2. At R2, regenerate, re-freeze `CONTENT_HASH` and the goldens in one commit, and delete `W4_PINNED_EXCEPTIONS`.
3. Before R2, de-brittle the seed-777 gate, so the regenerated table is judged on a seed distribution rather than one chaotic run.

Until then, treat enemy art as sim-coupled: report any enemy-sprite change against the snapshot instead of absorbing it in a tolerance.
