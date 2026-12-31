# Simulation and replay

[Architecture index](../../ARCHITECTURE.md#topic-index)

## 3. Deterministic Simulation (`src/sim/`)

### 3.1 Numbers, RNG & Schema
* Q24.8 fixed point (`270×360 px` → `69,120 × 92,160 Fx`), integer `dx² + dy² ≤ r²` collision, LUT trig and integer `fxAtan2`.
* Isolated PRNG streams: sim (patterns, wave variants), loot/offers, and an **independent per-pilot Module sub-stream** keyed by `(runSeed, pickIndex, slotIndex, pilot, moduleRerollCount)`; VFX randomness lives outside `WorldState`.
* See the [canonical contract pins](../../ARCHITECTURE.md#canonical-contract-pins) for current versions and hash. Register every sim table in [`BASE_CONTENT`](../../src/content/registry.ts), including geometry merged into `ENEMIES`, chassis and Module parameters, schedules, sector orders and par builds. [Content hash coverage](../../tests/content/contentHashCoverage.test.ts) traces the bindings and mutation-tests each table. [Determinism tests](../../tests/sim/determinism.test.ts) check Core and Classic golden hashes.
* **Enemy-bullet scans:** the enemy bullet pool keeps one live bit per slot (`liveBits`), maintained by the `active` accessor. Never scan the entire pool. Walk `world.pools.enemyBullets` with `nextLiveBullet(pool, from)` from `state/poolQueries.ts`. It visits live slots in index order and reads current state on every call. `state/pools.ts` re-exports it for sim callers. Toggle liveness only through `b.active` or `freeSlot`. `lowestSetBit` (`math/fixed.ts`) wraps the bit scan. Use it instead of calling `Math.clz32` directly.

### 3.1a Determinism Boundary & v0.8 Sim Re-Freezes (R1 / R2)
The boundary checker prevents simulation imports from `src/render/`, `assets/` and generators under `tools/`. Presentation settings stay outside the simulation. Visual-scale coupling enters the sim through checked-in integer content. R1 and R2 integrated the v0.8 geometry and impact changes.
* **Generated hit-geometry table (`src/content/enemyHitGeometry.ts`):** produced offline by `node tools/simsize/enemyHitGeometry.mjs` from `assets/sprites/packs.json`, manifest cells, and sheet alpha, then merged into `ENEMIES` (`src/content/enemies.ts`). `tests/content/enemyHitGeometry.test.ts` re-measures all 83 enemies and fails if committed art drifts past 1 px radius / 2 px extent or if `--check` reports staleness.
* **Split hit radii (D5):** `shotHitRadiusFx = max(hitboxRadiusFx, minDimFx × SHOT_HIT_FACTOR_BPS / 10_000)` (`SHOT_HIT_FACTOR_BPS = 4_200`, 42%) is used for player shots, beams, shrapnel, splashes, FUSE/ANCHOR/ORBIT, and flame ignition; the smaller authored `hitboxRadiusFx` remains the body-contact ram radius and spline edge clearance.
* **Off-screen spawn lead-in (`src/sim/systems/spawnLeadIn.ts`):** timeline spawns and non-catapult boss adds dispatch early by `spawnLeadInTicks` (capped at `SPAWN_LEAD_IN_MAX_TICKS = 240`) using `visHalfWFx / visHalfHFx` (max sprite reach across frames plus cast shadow), sliding in intangible until reaching their authored entry point; cull margins mirror `visHalf*` so large units never pop in or out.
* **Per-emitter turret origins & bound beams:** 11 multi-turret and heavy units carry integer `emitters` in `src/content/enemies.ts` matching `V8_UNIT_RIGS` (`turretRings` / `muzzleSockets`, checked by `enemyHitGeometry.test.ts`), firing from drawn muzzles (falling back to hull centre if a muzzle is off-screen); `EnemyBulletSlot.bindOffsetXFx/YFx` keeps bound beams attached to wing projectors.
* **Plane edge clamps, pickup clamp & combat hit-stop (D6):** `weaponPlanes.ts` carries `hullHalfWFx / hullNoseFx / hullTailFx` measured from the 6 v0.8 aircraft across the two plane packs (clamping hulls to ≤ 2 px edge overhang). `economy.ts` clamps pickup spawn X to `[8, 262] px`. `combat.ts` re-exports the steps from `combatContext.ts` (shot hooks), `combatBombs.ts` (bombs), `combatCollisions.ts` (collisions and pickups) and `combatDamage.ts` (damage and kills). Hit-stop freezes the whole world for heavy kills (2 ticks), boss part breaks (4), bombs (4) and boss death (8, in `bossLifecycle.ts`). Overlapping freezes use `maxInt`. `PlayerState.hitStopLatchedInputMask` (`systems/input.ts`) latches tap-and-release inputs across frozen ticks so no press is dropped.

### 3.2 Pilot State & Stats
* `PlayerState` carries typed v0.7 fields: `weaponId`, `combatStats: PilotStatBlock`, `upgradeMask` (9 Overhaul bits and 6 Trophy Boon bits), `modules` (≤ 6) + `moduleMask` (`1 << ordinal`), `moduleRerollsRemaining`, `volleyCounter`, beam-resonance and Tesla-pylon counters, boss-DPS window, `cadenceAccumBps`, seeker round-robin index, kill-chain grace, and a 16-slot zero-GC beam-graze ring (`beamGrazeBeamIds` / `beamGrazeExpiresTicks`; when all 16 are live, extra credit is suppressed rather than evicting).
* **Split stats:** `state/pilotStats.ts` exposes read-only accessors (`pilotHitboxRadiusFx`, `effectiveMoveSpeedFx`, `effectiveFocusSpeedFx`, `effectiveGrazeRadiusFx`, `effectiveMaxShieldCharges`, `effectiveMaxBombs`, `effectiveCapacitorRateBps`, …, `hasSystemModule`, `hasSystemFlag`). `systems/pilotStatsMut.ts` owns `derivePilotStats(out, chassis, moduleMask, registry)` (zero-alloc) and the atomic clamp of held shields/bombs on SWAP. `moveSpeedFx` is quantized even so Focus is exactly half.
* Every hitbox read goes through `pilotHitboxRadiusFx(p)` (1.50–2.25 px per chassis).

### 3.3 Shots, Overhauls & Zero-GC Rules
* `PlayerShotSlot` carries flat primitive fields (`upgradeMask`, `genDepth`, `isInterceptor`, `shotBehavior`, `fuseMode` bitmask, fuse timers/radii/payload, `anchorState` + pulse timers/radius, `orbitRadiusFx` / `orbitAngleAng` / `orbitAngVelAng`); `hitUids` is capped at 8.
* `systems/weapons/` holds one behavior module per weapon. `weapons/shared.ts` re-exports the damage budget (`OVERHAUL_BOSS_BUDGET_BPS = 17_500`) from `weapons/bossCalibration.ts` and the N2 `ANCHOR` and N3 `ORBIT` helpers from `weapons/primitives.ts`. The N1 `FUSE` trigger is retired. Its serialized shot fields remain.
* **Single movement owner:** `stepPlayerShots` in `enemies.ts` moves and culls flying shots. Only `syncOrStepPilotOrbiters` in `weapons/primitives.ts` moves orbiters. The collision pass checks `spawnedTick` to skip same-tick children (`genDepth = 1`), keeping hit resolution independent of pool slot order.
* **First-lethal-hit attribution:** kill hooks (`onShotKill`, Shrike `close_air_support`) fire once on the alive → dead transition with `{ ownerPilot, source, genDepth }`.

### 3.4 Canonical 11-Step Tick (`step.ts`)
Runs only while `phase === 'Playing'`; `RefitOffer`, `SectorClear`, `Victory` and `GameOver` freeze the world.
1. Input edges & pilot timers (takeoff masking).
2. Player movement (Focus 50%, Afterburner dash).
3. Timeline & spawns, then stage mechanics (hazards, walls, relays, searchlights), then the passive Capacitor trickle. The trickle pays nothing during a boss segment, starting on the spawn tick (`capacitor.ts`).
4. Weapons (Overhaul behaviors) & Point-Defense Drone.
5. Shot primitives and motion (anchors and orbiters), enemy & boss AI. The boss armor snapshot follows, before friendly-fire beams and Hijack wingmen can destroy a hardpoint.
6. Bombs & deathbombs (bombs resolve before lethal hits).
7. Collisions, shield shatters & rescue beacons; dash counter ticks down.
8. Graze ring (skipped during i-frames).
9. Player damage & kills, then boss outcome (Full Dismantle pays the Module reroll).
10. Stage pickup fields, then pickups & economy (a collected Zeppelin crate defers into the post-boss bay).
11. Transitions & state advancement. Resolve defeat and crate pickup, advance the stage into its next phase, then increment the tick. The app controller records replay hashes and writes checkpoints ([§6.3](platform-ui-audio.md#63-app-layer)).

### 3.5 Refit Bay Engine (`systems/refitOffer.ts`)
* `RunPhase = 'Playing' | 'RefitOffer' | 'SectorClear' | 'Victory' | 'GameOver'`.
* `WorldState.refitOffer: RefitOfferState { active, deferredCrateCount: 0|1, sectorIndex, pickIndex, pilots[2]: PilotRefitState }`, with `PilotRefitState { slotQueue, slotIndex, overhaulOptions, moduleOptions, moduleRerollCount, pendingSwapModuleId }`.
* [draftSchedule.ts](../../src/content/draftSchedule.ts) owns post-stage slots and authored crate drops. Core Schedule B opens the Refit Bay eight times, after S1–S8. These visits are separate from the six Module bays each pilot can fill. S1, S3, S5 (twice) and S7 offer Overhauls. S2, S4, S6 and S8 offer Modules. S5 applies each pilot’s first pick to `upgradeMask` before building the second offer. S9 and S10 skip the bay. Classic keeps nine alternating Overhaul and Module bays after C1–C9, starting with C1 on `stageClearedCleanly`. Collected crates append a Module to the same bay in Core S1/S4/S6/S8 and Classic C1/C5/C6/C8.
* **`DraftCommand = { atTick, pilot, action }`** with a 14-value serialized `u8` action enum (`pick_0..2`, `reroll`, `swap_0..7`, `swap_cancel`, `swap_skip`). Only `swap_0..5` address live bays. Commands are replay-recorded; invalid ones (e.g. `pick_2` on a 2-card offer) are rejected with no mutation. Co-op: `Alive`, `PendingDeathbomb` and `DownedBeacon` pilots participate; `SittingOut` / `Eliminated` pilots auto-confirm with an empty queue.
* Rerolls: 1 per pilot (0 in Arcade Pure), +1 per boss Full Dismantle, `MAX_MODULE_REROLLS = 3`.
* Drop-In / Boss Practice inject a Doctrine Kit (or the practice snapshot) at tick 0 using the sector's par build (capped at 6 Module bays; Zeppelin crates remain enabled across Threat 0–5, D-096).

### 3.6 Boss HP Composition
Boss core HP uses Threat scaling, the combined stage and Arcade Pure multiplier, and co-op scaling (1.8×). Core stage factors are `0.92 / 0.94 / 0.91 / 0.88 / 0.83 / 0.75 / 0.74 / 0.72 / 0.70 / 0.68`. Classic uses its own table. Boss Practice resolves the home stage in either campaign. The per-boss bomb cap (`BossRuntimeState.bombDamageCapSub`, hashed) is scaled by stage and Arcade Pure only. The frozen analytic envelope (`tests/sim/helpers/ttkEnvelope.ts`) plus the live balance suite keep every cell in `(12, 70) s` (Core S10 and Classic C10 finales `(12, 110) s`) and all 72 end builds in `[1.00×, 1.60×]` at floor and peak (D-077, D-097).

### 3.7 Replay V4
* **`ReplayFileV4`** (`formatVersion: 4`, `simSchemaVersion: 10`, `contentHash`): launch spec (`LaunchRunSpecV4` with `CampaignSectorId` end to end), paired `u16` inputs, `draftCommands`, monotonic `checkpointHashes`, `finalStateHash`.
* JSON and binary (`FSHK`) codecs. Only tests call the binary codec today. Its decoder bounds-checks `ticks` before allocating and rejects format versions 1–3. `verifyReplay` checks schema/format, checkpoint order and full input consumption.
