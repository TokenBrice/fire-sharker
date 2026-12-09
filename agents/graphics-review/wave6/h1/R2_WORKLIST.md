# v0.8 Re-Freeze R2 — Ordered Implementation Worklist (wave 6, task h1)

Source reviews:
- `agents/graphics-review/wave5/v2/SIM_R1_REVIEW.md` (P1-1 steps 2–3, P2-1 through P2-8)
- `agents/graphics-review/wave5/v1/MERGE_REVIEW.md` (P1-1, P2-7 orphaned pack frames, §4 note)

Scope: every hash-moving sim/content item intentionally deferred out of wave 6 `h1` so `CONTENT_HASH` (`65_240_384`) and all R1 golden hashes stay untouched until Phase 5's single planned re-freeze **R2** (`IMPLEMENTATION_PLAN_V0.8.md` §8).

Execute items **1 → 10** in order on one R2 branch, then perform **Step 11 (Atomic Re-Freeze & Verification)** in one commit so golden hashes only move once.

---

## Pre-R2 Owner Decision (resolve before Step 8)

| # | Question | Options |
|---|---|---|
| O1 | **Muzzle on screen while hull centre is off screen** (`SIM_R1_REVIEW` P2-7; `src/sim/systems/enemies.ts:771-786`, `:893`) | Bow muzzles (`enemy_destroyer` +29 px, `enemy_sky_frigate` +31 px, `enemy_missile_corvette` +11 px) now pass `spawnEnemyAttack`'s `originY >= 0` check while `e.y < 0`, letting top-entering ships open fire slightly earlier. **Decide:** (a) keep current behaviour (readable, muzzle is visible on screen), or (b) require `e.y >= 0` in `enemies.ts` before firing an emitter volley. |

---

## Ordered R2 Implementation Checklist

### 1. De-brittle the single-seed `lowHold` Spread boss gate (`SIM_R1_REVIEW` P1-1 step 3)

- **File:line:** `tests/sim/determinism.test.ts:417-420` (and `tests/sim/bots/sector1Bots.ts` if taking option B)
- **Exact change:** Replace the single-seed ceiling `expect(spreadBoss).toBeLessThanOrEqual(3_600)` on seed `777` (which flips into a discrete ~3,645 t anti-phase bot-tracking mode in ~7% of seeds; `SIM_R1_REVIEW` proved `enemy_boss_drone` is *not* the cause — pre-boss timing perturbations flip seed 777) with either:
  - **Option A (preferred):** a fixed 16-seed distribution gate (e.g. median `<= 3_300` t and max `<= 3_900` t, or `<= 1` seed `> 3_600` t across 16 fixed seeds), keeping the 60 s design intent without coupling art edits to one chaotic seed; or
  - **Option B:** fix the `lowHold` bot's x-tracking against Colossus phase 2's sweep so it does not lock anti-phase for ~600 t.
- **Expected effect:** Hash-neutral on its own; unblocks regenerating `ENEMY_ART_GEOMETRY` in Step 10 without false balance failures.
- **Tests to update:** `tests/sim/determinism.test.ts`.

### 2. Add spawn lead-in to boss phase adds and summons (`SIM_R1_REVIEW` P2-1)

- **File:line:**
  - `src/sim/systems/boss.ts:1345-1377` (`stepBossSummons`)
  - `src/sim/systems/boss.ts:1381-1425` (`spawnPhaseAdds`)
  - Shared helper reference: `src/sim/systems/timeline.ts` (`spawnLeadInTicks` / `spawnEnemyFromEvent`)
- **Exact change:** For top-edge / off-screen spawns (`!summon.spawnFromPart` in `stepBossSummons` and all spawns in `spawnPhaseAdds`), compute `leadInTicks` and `(leadInDxFx, leadInDyFx)` using the same visible half-height (`def.visHalfHFx`) slide as `timeline.ts`, placing the slot fully off-screen and intangible while `leadInTicks > 0` instead of spawning directly at `y = 0` or `y = -event.entryOffsetFx` (10–24 px). Keep `spawnFromPart === true` summons spawning directly on their parent boss part.
- **Expected effect:** **Hash-moving.** Eliminates half-drawn pop-in on large boss adds (Missile Corvette visible half-H 51 px, Red Blimp 55 px, Heavy Gunship 50 px) across 45 boss-add spawns; aligns entry margins with their `visHalf` cull margins.
- **Tests to update:** `tests/sim/bossDismantle.test.ts`, `tests/sim/bossBudgets.test.ts`, `tests/sim/v07Balance.test.ts`, `tests/sim/determinism.test.ts` (goldens). Add a unit test asserting non-part boss adds/summons start off-screen with `leadInTicks > 0` and remain intangible until entry.

### 3. Shift early-tick authored spawns so lead-in is not capped by `atTick` (`SIM_R1_REVIEW` P2-2)

- **File:line:**
  - Cap sites (keep guard intact): `src/sim/systems/timeline.ts:639` (`dispatchSpawnEvents`) and `src/sim/systems/timeline.ts:727` (`stepScrollMap`)
  - Content event tables: `src/content/sectors.ts` and `src/content/classic.ts`
  - Full 104-event manifest: `agents/graphics-review/wave5/v2/evidence/content_stats.txt` (`LEADIN members=2559 needLead=2454 capByAt=104.0`, lines 53–93+)
- **Exact change:** Raise `atTick` to `>= L` (max shift `+53 t`: e.g. `enemy_red_blimp` needs `L = 53`, `enemy_missile_corvette` `L = 36`, `enemy_heavy_tank` `L = 38`, `enemy_shutter_bunker` `L = 29`, `enemy_gunboat` `L = 30`) for the 104 affected non-coop spawns (mostly elastic sub-wave events authored at `atTick: 0`, which cannot borrow ticks from the prior sub-wave).
- **Expected effect:** **Moves `CONTENT_HASH` and golden hashes.** Eliminates partial pop-in on the remaining 4% of timeline spawns.
- **Tests to update:** `tests/sim/pacingInvariants.test.ts`, `tests/sim/campaignClear.test.ts`, `tests/sim/v07Freeze.test.ts`, `tests/sim/determinism.test.ts`. Add a content test verifying zero timeline events have `at < spawnLeadIn(...)`.

### 4. Restore body radius for spline edge clearance (`SIM_R1_REVIEW` P2-3)

- **File:line:**
  - `src/sim/systems/timeline.ts:520-521`
  - Comments to sync back: `src/sim/state/pools.ts:217-219`, `src/sim/systems/timeline.ts:516-518`
- **Exact change:** Replace `e.radiusFx` with `e.bodyRadiusFx` in both `clearPlayfieldEdgeFx(...)` calls:
  ```ts
  if (spline.startXFx !== undefined) x = clearPlayfieldEdgeFx(spline.startXFx + spawnIndex * ev.xStepBps, e.bodyRadiusFx, PLAYFIELD_W_FX);
  if (spline.startYFx !== undefined) y = clearPlayfieldEdgeFx(spline.startYFx, e.bodyRadiusFx, PLAYFIELD_H_FX);
  ```
  Update the comments at `pools.ts:217` and `timeline.ts:516-518` to reflect body radius again.
- **Expected effect:** **Hash-moving.** Restores exact v0.7 spline trajectories on 491 events that currently shift up to 1.1–1.7 px (fighters, torpedo bombers) and 6.2 px (super bomber, 2 events). Spawn lead-in already handles full visual clearance for v0.8 art.
- **Tests to update:** `tests/sim/determinism.test.ts` (goldens), `tests/sim/originReadability.test.ts`.

### 5. Update player plane envelopes to final `v7-planes-props` art (`SIM_R1_REVIEW` P2-4)

- **File:line:** `src/content/weaponPlanes.ts:204-207` (`wpn_flamer`) and `src/content/weaponPlanes.ts:234-237` (`wpn_flame`)
- **Exact change:**

| Plane | File:line | Current R1 values (Fx / px) | Final art (`v7-planes-props`) | New R2 values (Fx / px) | New playfield clamp (px) |
|---|---|---|---|---|---|
| `wpn_flamer` | `src/content/weaponPlanes.ts:204-207` | `hullHalfWFx: 4_608` (18), `hullNoseFx: 4_096` (16), `hullTailFx: 4_096` (16) — measured on retired `v8p_player_fighter` 36×32 | 34×32 (`17 / 16 / 16`) | `hullHalfWFx: 4_352` (17), `hullNoseFx: 4_096` (16), `hullTailFx: 4_096` (16) | `x: 15–255`, `y: 14–346` (was `x: 16–254`) |
| `wpn_flame` | `src/content/weaponPlanes.ts:234-237` | provisional `hullHalfWFx: 5_120` (20), `hullNoseFx: 4_608` (18), `hullTailFx: 5_120` (20) | `v8s_plane_flame_p1_b*` 42×37, max over bank frames `21 / 19 / 18` (twin props at `(±13, -14)`, 14 px wide, reach `±20` inside wingspan) | `hullHalfWFx: 5_376` (21), `hullNoseFx: 4_864` (19), `hullTailFx: 4_608` (18) | `x: 19–251`, `y: 17–344` (was `x: 18–252`, `y: 16–342`) |

  *(Jets `wpn_spread`, `wpn_beam`, `wpn_seeker` already match within 1 px of nose and need no change.)*
- **Expected effect:** **Moves `CONTENT_HASH` and golden hashes.** Aligns playfield edge clamps with final ship art so wingtips/nose neither clip nor leave dead margin.
- **Tests to update:** `tests/content/v07Catalog.test.ts` (if envelope pins exist), `tests/sim/survivalInvariants.test.ts`, `tests/sim/coopContract.test.ts`, `tests/sim/v07Freeze.test.ts`, `tests/sim/determinism.test.ts`.

### 6. Clamp pickup spawn X away from playfield edges (`SIM_R1_REVIEW` P2-5)

- **File:line:** `src/sim/systems/economy.ts:83-94` (`spawnPickup`)
- **Exact change:** Clamp `pk.x` into `[8 px, 262 px]` (`[2_048, PLAYFIELD_W_FX - 2_048]`):
  ```ts
  pk.x = clampInt(x, 2_048, PLAYFIELD_W_FX - 2_048);
  ```
- **Expected effect:** **Potentially hash-moving** (0 of 2,725 drops in 80 S1 runs currently hit edges, so latent in S1, but may touch extreme-edge drops in other sectors). Guarantees every dropped medal/pickup is reachable at base 12 px collect radius even with `wpn_flame`'s `x >= 19` clamp (no broken medal chains without tractor).
- **Tests to update:** Add a unit test in `tests/sim/economy.test.ts` (or `survivalInvariants.test.ts`) asserting `spawnPickup` at `x = 0` and `x = PLAYFIELD_W_FX` clamps to `[2_048, PLAYFIELD_W_FX - 2_048]`.

### 7. Latch tap inputs across hit-stop freezes (`SIM_R1_REVIEW` P2-6)

- **File:line:**
  - `src/sim/state/world.ts:141` (`PlayerState` — append new field at schema tail, e.g. `hitStopLatchedInputMask: number`, initialized to `0`, cloned and hashed)
  - `src/sim/step.ts:210-218` (`stepWorld` hit-stop early return)
  - `src/sim/systems/input.ts:38-55` (`stepInputAndTimers`)
  - `src/sim/state/hash.ts` / `clone.ts` / `SIM_SCHEMA_VERSION` (if schema tail changes)
- **Exact change:**
  - During `world.hitStopTicks > 0` in `stepWorld`, OR each pilot's masked input (`(pilot === 0 ? p1Input : p2Input) & INPUT_MASK`) into `p.hitStopLatchedInputMask` (computing newly pressed bits against `p.prevInputMask`, or latching any button pressed during the freeze while updating `p.prevInputMask` carefully so a button pressed *and* released inside the 2–8 t freeze still triggers one rising edge on the first live tick, without double-firing a button held from before the freeze).
  - On the first live tick in `stepInputAndTimers`, OR `p.hitStopLatchedInputMask` into `rising` (for edge-triggered actions: bomb, dash/active, autofire toggle) and reset `p.hitStopLatchedInputMask = 0`.
- **Expected effect:** **Hash-moving** (new `PlayerState` field enters world hash; replay trajectories with inputs during freeze will consume them instead of dropping them). Not exploitable (i-frames, deathbomb windows, and attacks still pause with the world; replays stay deterministic).
- **Tests to update:** `tests/sim/statePools.test.ts` (schema-tail / clone / hash coverage), `tests/sim/survivalInvariants.test.ts` (new test: tap-and-release bomb/dash strictly inside `hitStopTicks > 0` fires on first live tick; held button does not double-fire), `tests/sim/determinism.test.ts`.

### 8. Apply owner decision O1 on off-screen hull / on-screen bow muzzle (`SIM_R1_REVIEW` P2-7)

- **File:line:** `src/sim/systems/enemies.ts:771-786`
- **Exact change:**
  - If Owner chooses **(a) keep**: no code change; record decision in `SIM_R1_REVIEW` / R2 notes.
  - If Owner chooses **(b) require hull on screen**: gate emitter firing on `e.y >= 0 && e.y <= PLAYFIELD_H_FX` (or fall through only when hull is on screen) before substituting `(mx, my)`.
- **Expected effect:** Option (b) is **hash-moving** and isolates top-entering frigate/destroyer/corvette volley timing to match v0.7 hull entry.
- **Tests to update:** `tests/sim/originReadability.test.ts`, `tests/sim/determinism.test.ts`.

### 9. Add muzzle sockets and per-emitter origins for remaining large units (`SIM_R1_REVIEW` P2-8)

- **File:line:**
  - Render rig sockets: `src/render/sprites/v8Packs.ts:188-265` (`V8_UNIT_RIGS`)
  - Sim emitter offsets: `src/content/enemies.ts` (lines below)
  - Verification test: `tests/content/enemyHitGeometry.test.ts:123-135`
- **Units requiring muzzle sockets (`turretRings` / dedicated muzzle sockets in `V8_UNIT_RIGS`) + matching `emitters` in `src/content/enemies.ts`:**

| # | Enemy ID | `src/content/enemies.ts` line | Current `V8_UNIT_RIGS` state (`v8Packs.ts`) | R2 work |
|---|---|---|---|---|
| 1 | `enemy_super_bomber` | `:523` | No rig entry | Measure gun/turret pixel offsets on `v8l_super_bomber_b0` (96×72, `s2-air`), add `V8_UNIT_RIGS` entry with sockets, author `emitters` in `enemies.ts`. |
| 2 | `enemy_retrofit_zeppelin` | `:160` | No rig entry | Measure gondola/gun offsets on `v8l_zeppelin_retrofit` (59×97, `s2-air`), add `V8_UNIT_RIGS` entry with sockets, author `emitters`. |
| 3 | `enemy_heavy_gunship` | `:133` | No rig entry | Measure cannon offsets on `v8l_heavy_gunship_b0` (55×48, `s2-air`), add `V8_UNIT_RIGS` entry with sockets, author `emitters`. |
| 4 | `enemy_glacier_gunship` | `:418` | `:252` (`bank` only, no sockets) | Measure cannon offsets on `v8l_glacier_gunship_b0` (55×49, `c-seaair`), add sockets to existing rig, author `emitters`. |
| 5 | `enemy_rail_locomotive` | `:257` | `:235` (`shadow: [4, 5]` only, no sockets) | Measure turret/bow cannon offsets on `v8l_rail_locomotive` (29×71, `c-rail`), add sockets to existing rig, author `emitters`. |
| 6 | `enemy_heavy_landship` & `enemy_heavy_cruiser` (hull guns) | `:499`, `:511` | `:211-220` (`linkedSockets` for welded pods only; hull attacks fire from centre) | Measure hull-gun muzzle sockets on `v8l_heavy_landship_hull` (55×64) and `v8l_heavy_cruiser_hull` (57×142), add hull muzzle sockets alongside `linkedSockets`, author `emitters` on hull attacks. |
| +1 | `enemy_boss_drone` *(optional, now has art)* | `:172` | `:259` (`pulse` only, `core-a` 24×24) | Confirm whether 24×24 drone fires from centre or add a forward muzzle socket in `V8_UNIT_RIGS` + `enemies.ts`. |

- **Expected effect:** **Moves `CONTENT_HASH` and golden hashes.** Eliminates remaining mid-hull bullet origins on large units.
- **Tests to update:** Extend `tests/content/enemyHitGeometry.test.ts:124` (`it.each`) to enforce socket parity for every newly emitter-equipped enemy; re-run `tests/sim/originReadability.test.ts`.

### 10. Regenerate `ENEMY_ART_GEOMETRY` and delete R1 snapshot pins (`SIM_R1_REVIEW` P1-1 step 2, `MERGE_REVIEW` P1-1)

- **File:line:**
  - Generator & snapshots: `tools/simsize/enemyHitGeometry.mjs` (`R1_PINNED_ART_SNAPSHOTS`, `checkTableStatus`), `tools/simsize/enemyHitGeometry.d.mts`
  - Generated table: `src/content/enemyHitGeometry.ts`
  - Test: `tests/content/enemyHitGeometry.test.ts`
- **Exact change:**
  1. Run `node tools/simsize/enemyHitGeometry.mjs` to regenerate all 48 rows (reconciling all 12 R1-pinned rows: `enemy_aa_turret`, `enemy_boss_drone`, `enemy_coastal_battery`, `enemy_desert_shutter_bunker`, `enemy_glacier_gunship`, `enemy_heavy_crawler`, `enemy_missile_corvette`, `enemy_radar_spire`, `enemy_rocket_battery`, `enemy_shutter_bunker`, `enemy_slag_minelayer`, `enemy_turret_grid_node`, plus any Phase 5 boss/enemy art updates).
  2. Delete `R1_PINNED_ART_SNAPSHOTS` and all snapshot-exemption branches from `tools/simsize/enemyHitGeometry.mjs`, `tools/simsize/enemyHitGeometry.d.mts`, and `tests/content/enemyHitGeometry.test.ts`.
  3. Confirm `node tools/simsize/enemyHitGeometry.mjs --check` reports `enemyHitGeometry.ts is up to date` with exit code `0`.
- **Expected effect:** **Moves `CONTENT_HASH` and golden hashes.** Closes the ±2.5–2.7 px shot-radius gaps (`enemy_missile_corvette`, `enemy_heavy_crawler`) and 4–5 px extent gaps (`enemy_slag_minelayer`, `enemy_radar_spire`), and activates `enemy_boss_drone`'s 24×24 geometry.
- **Tests to update:** `tests/content/enemyHitGeometry.test.ts`, plus full balance/determinism re-check in Step 11.

---

## Step 11 — Single Atomic Re-Freeze R2 & Full Verification

After Steps 1–10 (and any Phase 5 Core boss part-offset changes per `IMPLEMENTATION_PLAN_V0.8.md` §8) are complete:

1. Re-pin `CONTENT_HASH` in `tests/sim/v07Freeze.test.ts:40`.
2. Re-pin `GOLDEN_SECTOR_HASHES` (`tests/sim/bots/campaignBots.ts:1209`) and `GOLDEN_CLASSIC_STAGE_HASHES` (`tests/sim/bots/campaignBots.ts:1237`).
3. Run the full verification matrix and confirm every balance band holds without loosening:
   - `node tools/simsize/enemyHitGeometry.mjs --check`
   - `pnpm check:boundaries && pnpm typecheck`
   - Full Vitest suite (`tests/sim/determinism.test.ts`, `v07Freeze.test.ts`, `v07Balance.test.ts`, `survivalInvariants.test.ts`, `coopContract.test.ts`, `bossDismantle.test.ts`, `bossBudgets.test.ts`, `campaignClear.test.ts`, `pacingInvariants.test.ts`, `originReadability.test.ts`, `tests/content/enemyHitGeometry.test.ts`, `contentHashCoverage.test.ts`)
   - `pnpm build` and Playwright Chromium specs including `tests/e2e/v10.spec.ts` (browser-vs-Node golden replay parity).

---

## Companion Non-Sim Housekeeping (coordinate alongside Phase 5 / pack rebuilds)

- **Orphaned pack frames (`MERGE_REVIEW` P2-7):** Drop the 9 unused `v8s_player_*` frames from `assets/sprites/pilot-s` and 8 unused salvage/fragment frames (`v8s_pickup_salvage_*` / fragments) from `assets/sprites/s2-small` on the next generator rebuild of those packs (never hand-edit generated sheets/manifests).
- **Pre-existing wreck-pass read (`MERGE_REVIEW` §4):** `bossPartsScratch` in `src/render/renderer.ts` is only refilled while the boss is live; during the wreck pass, `partAlive` and `partPose` read the last live frame's parts. Worth auditing during Phase 5 boss polish.
