# FIRE SHARKER — Technical Architecture

> **Version:** 0.7 (Zero-Hangar Arcade — weapon-bound aircraft, Refit Bay, Storage V4, Replay V4)
> **Implements:** [CORE_DESIGN.md](./CORE_DESIGN.md) (v0.7). Phase history and per-card tables: [IMPLEMENTATION_PLAN_V0.7.md](./IMPLEMENTATION_PLAN_V0.7.md).
> **Deployment:** browser-first static web app; optional **Tauri v2** desktop shell around the same `dist/` build (**zero Rust changes in v0.7** — `src-tauri/src/storage.rs` is untouched).

---

## 1. Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| Language & build | TypeScript 5 (strict) + Vite + `pnpm` | `pnpm build` = boundaries + typecheck + Vite + bundle check |
| Simulation | Zero-dependency TypeScript (`src/sim/`) | Q24.8 `Int32` fixed point, 1024-entry trig LUT, seeded PRNG streams, preallocated pools, 60 Hz fixed step |
| Content | Pure integer data tables (`src/content/`) | Everything the sim imports is hashed into `CONTENT_HASH` |
| Rendering | PixiJS v8 (WebGL2) (`src/render/`) | `270×360` integer-scaled playfield, 9 fixed layers, procedural 2× hi-bit bakery |
| UI | React 19 + plain CSS (`src/ui/`) | Flight Deck, HUD sidebars, Refit Bay, Pause, Debrief, Options; gamepad-first focus nav |
| Audio | WebAudio + same-origin `AudioWorklet` 4-op FM + PSG (`src/audio/`) | 20-track YM2612-style OST, event-driven SFX |
| Persistence | IndexedDB (web) / JSON file envelope (Tauri) (`src/platform/`) | `ProfileSaveV4` + `RunCheckpointV4`, `PROFILE_DB_VERSION = 4` |
| Tests | Vitest (unit / sim / content / render / ui / app) + Playwright E2E | `tests/QUARANTINE.md` must stay empty |

---

## 2. Repository Layout & Import Boundaries

```text
src/
├── sim/                         PURE DETERMINISTIC SIMULATION (no DOM / Pixi / React / audio / Date / Math.random)
│   ├── constants.ts             SIM_SCHEMA_VERSION = 6, timing & economy constants, SYS_FLAG / module params
│   ├── math/{fixed,rng}.ts      Q24.8 helpers, trig LUT, Mulberry32 streams
│   ├── state/
│   │   ├── world.ts             WorldState, PlayerState (weaponId, combatStats, upgradeMask, modules, moduleMask, …)
│   │   ├── pools.ts             preallocated enemy / bullet / shot / pickup pools (zero combat GC)
│   │   ├── events.ts            SimEvent ring consumed by render / audio / HUD
│   │   └── pilotStats.ts        READ-ONLY stat accessors (allow-listed for render/ui value imports)
│   ├── systems/
│   │   ├── input.ts movement.ts timeline.ts enemies.ts boss.ts combat.ts economy.ts capacitor.ts
│   │   ├── progression.ts       P curve, surplus-P payout, extends
│   │   ├── pilotStatsMut.ts     sim-private derivePilotStats() + atomic inventory clamps
│   │   ├── refitOffer.ts        Refit Bay engine: offers, DraftCommand application, rerolls, SWAP
│   │   ├── threat.ts            Threat Rank lookup via the hashed registry
│   │   ├── weapons.ts           Step-4 fire loop + Point-Defense Drone
│   │   └── weapons/             {behavior,shared,spread,flame,beam,seeker,flamer,index}.ts — Overhaul plans + N1/N2/N3
│   ├── step.ts                  canonical 11-step tick
│   └── replay.ts                ReplayFileV4 record / verify / JSON + binary codecs
├── content/                     DECLARATIVE TABLES (sim-safe, integer only)
│   ├── registry.ts              BASE_CONTENT + CONTENT_HASH
│   ├── weaponPlanes.ts          5 weapon-bound aircraft (hashed)
│   ├── planeHulls.ts            hull geometry & sockets — UNHASHED, render/UI only, never imported by sim
│   ├── weapons.ts weaponUpgrades.ts systemModules.ts draftSchedule.ts doctrineKits.ts threatRanks.ts
│   ├── enemies.ts flightPaths.ts bosses.ts sectors/ classic/   Core 6 sectors, Classic 10 stages + 9 bosses
│   ├── saveTypes.ts profileAccess.ts v07SimTypes.ts            ProfileSaveV4 shape, derived access rules, Refit types
│   └── strings.en.ts display.ts                                 display copy decoupled from ids
├── render/                      PixiJS renderer (read-only consumer of WorldState snapshots)
│   ├── renderer.ts vfx.ts livingWorld.ts victoryDance.ts overhaulVisuals.ts palette.ts …
│   └── sprites/{atlas,proceduralBakery}.ts, sprites/bakery/*.ts (weaponPlanes.ts bakes the 5 planes)
├── audio/                       FM engine, patches, sequencer, SFX, tracks/ (13 Core) + tracks/classic/ (7 Classic)
├── platform/                    loop.ts, inputPoller.ts, storage.ts → storageV4.ts, tauriBridge.ts, hostWindow.ts
├── app/
│   ├── gameController.ts        orchestrates loop, sim, renderer, audio, storage, checkpoints, settlement
│   ├── hudStore.ts              diffed HudSnapshot store + GameActions contract for React
│   └── debugBridge.ts           window.__FIRE_SHARKER__ test/E2E API (extracted from the controller)
└── ui/
    ├── kit.tsx format.ts buildModel.ts            primitives, icon set, shared label/format helpers
    ├── hud/{CombatFrame,BezelBadges}.tsx          16:9 shell: left sidebar | canvas | right sidebar
    ├── overlays/                                  WeaponSelectOverlay (Flight Deck), DraftPickerOverlay + refitModel (Refit Bay),
    │                                              PauseOverlay, DebriefOverlay, OptionsOverlay/ControlsOverlay, CoopInputWarning
    ├── viz/{ShipSchematic,ShotPatternPreview,StatBar,patternModel}
    ├── nav/{useFocusNav,coopNav,inputModality}.ts single + dual-cursor gamepad/keyboard navigation
    ├── settings/SettingsPanel.tsx
    └── styles/{tokens,arcade,refitBay}.css
```

### Boundary Law (`scripts/check-boundaries.mjs`, run by `pnpm check:boundaries`)
1. **`src/sim/` and `src/content/`** import only each other — no external packages. Banned globals: `Date`, `performance`, `crypto`, `Intl`, `window`, `document`, `navigator`, storage APIs, timers, `requestAnimationFrame`, `AudioContext`, `TextEncoder/Decoder`, `globalThis`; banned float `Math.*` (`random`, trig, `sqrt`, `pow`, `log`, …). Only integer-safe `Math.{imul,clz32,abs,min,max,trunc,floor,ceil,sign}`.
2. **`render/`, `audio/`, `ui/`** may *value*-import sim modules only from the read-only allow-list (`constants.ts`, `math/fixed.ts`, `math/rng.ts`, `state/pools.ts`, `state/world.ts`, `state/events.ts`, `state/pilotStats.ts`); everything else must be `import type`. `pilotStatsMut.ts` is deliberately **not** allow-listed.
3. **`ui/`** cannot import `render/`, `audio/` or `platform/`; it talks to the game only through `GameActions` and reads immutable `HudSnapshot` / `ProfileSaveV4` views.
4. **`platform/`** cannot import `render/`, `ui/`, `app/` or `audio/`; `@tauri-apps/*` is allowed only inside `platform/`.
5. **Audio worklet purity:** `fmWorklet.ts`, `fmCore.ts`, `patches.ts`, `sfx.ts`, `types.ts` and `tracks/**` follow a strict DSP import allow-list so no DOM module can enter the worklet bundle.

---

## 3. Deterministic Simulation (`src/sim/`)

### 3.1 Numbers, RNG & Schema
* Q24.8 fixed point (`270×360 px` → `69,120 × 92,160 Fx`), integer `dx² + dy² ≤ r²` collision, LUT trig and integer `fxAtan2`.
* Isolated PRNG streams: sim (patterns, wave variants), loot/offers, and an **independent per-pilot Module sub-stream** keyed by `(runSeed, pickIndex, slotIndex, pilot, moduleRerollCount)`; VFX randomness lives outside `WorldState`.
* **`SIM_SCHEMA_VERSION = 6`**. `CONTENT_HASH` binds every table in `BASE_CONTENT` (`weaponPlanes`, `weapons`, `weaponUpgrades`, `systemModules`, `draftSchedule`, `doctrineKits`, `threatRanks`, `flightPaths`, `enemies`, `ordnance`, `bosses`, `sectors`, `sectorOrder`, `classicSectors`, `classicSectorOrder`); `tests/content/contentHashCoverage.test.ts` traces the bindings and mutation-tests each table. Golden per-sector (`GOLDEN_SECTOR_HASHES`) and per-Classic-stage (`GOLDEN_CLASSIC_STAGE_HASHES`) replay hashes are frozen by `tests/sim/v07Freeze.test.ts`.

### 3.2 Pilot State & Stats
* `PlayerState` carries typed v0.7 fields: `weaponId`, `combatStats: PilotStatBlock`, `upgradeMask` (9-bit Overhaul mask), `modules` (≤ 8) + `moduleMask` (`1 << ordinal`), `moduleRerollsRemaining`, `volleyCounter`, beam-resonance and Tesla-pylon counters, boss-DPS window, `cadenceAccumBps`, seeker round-robin index, kill-chain grace, and a 16-slot zero-GC beam-graze ring (`beamGrazeBeamIds` / `beamGrazeExpiresTicks`; when all 16 are live, extra credit is suppressed rather than evicting).
* **Split stats:** `state/pilotStats.ts` exposes read-only accessors (`pilotHitboxRadiusFx`, `effectiveMoveSpeedFx`, `effectiveFocusSpeedFx`, `effectiveGrazeRadiusFx`, `effectiveMaxShieldCharges`, `effectiveMaxBombs`, `effectiveCapacitorRateBps`, …, `hasSystemModule`, `hasSystemFlag`). `systems/pilotStatsMut.ts` owns `derivePilotStats(out, chassis, moduleMask, registry)` (zero-alloc) and the atomic clamp of held shields/bombs on SWAP. `moveSpeedFx` is quantized even so Focus is exactly half.
* Every hitbox read goes through `pilotHitboxRadiusFx(p)` (1.50–2.25 px per chassis).

### 3.3 Shots, Overhauls & Zero-GC Rules
* `PlayerShotSlot` carries flat primitive fields (`upgradeMask`, `genDepth`, `isInterceptor`, `shotBehavior`, `fuseMode` bitmask, fuse timers/radii/payload, `anchorState` + pulse timers/radius, `orbitRadiusFx` / `orbitAngleAng` / `orbitAngVelAng`); `hitUids` is capped at 8.
* `systems/weapons/` holds one behavior module per weapon plus `shared.ts` (N1 `FUSE`, N2 `ANCHOR`, N3 `ORBIT`, `OVERHAUL_BOSS_BUDGET_BPS = 14_500` rail) with acyclic imports.
* **Single movement owner:** `stepPlayerShots` moves straight/flying shots and triggers fuses before freeing slots; orbiters move only in `weapons/shared.ts`. Same-tick children (`genDepth = 1`) are stamped with `spawnedTick` and skipped that tick, so outcomes never depend on pool slot order.
* **First-lethal-hit attribution:** kill hooks (`onShotKill`, Shrike `close_air_support`) fire once on the alive → dead transition with `{ ownerPilot, source, genDepth }`.

### 3.4 Canonical 11-Step Tick (`step.ts`)
Runs only while `phase === 'Playing'`; `RefitOffer`, `SectorClear`, `Victory` and `GameOver` freeze the world.
1. Input edges & pilot timers (takeoff masking).
2. Player movement (Focus 50%, Afterburner dash).
3. Timeline & spawns (boss trickle credit from the spawn tick).
4. Weapons (Overhaul behaviors) & Point-Defense Drone.
5. Shot primitives + motion (fuse / anchors / orbiters), enemy & boss AI.
6. Boss armor snapshot, then bombs & deathbombs (bombs resolve before lethal hits).
7. Collisions, shield shatters & rescue beacons; dash counter ticks down.
8. Graze ring (skipped during i-frames).
9. Player damage & kills, then boss outcome (Full Dismantle pays the Module reroll).
10. Pickups & economy (a collected Zeppelin crate defers into the post-boss bay or opens Core S6's bay).
11. Transitions & state advancement (sector clear → `RefitOffer`, checkpoint, state hash).

### 3.5 Refit Bay Engine (`systems/refitOffer.ts`)
* `RunPhase = 'Playing' | 'RefitOffer' | 'SectorClear' | 'Victory' | 'GameOver'`.
* `WorldState.refitOffer: RefitOfferState { active, deferredCrateCount: 0|1, sectorIndex, pickIndex, pilots[2]: PilotRefitState }`, with `PilotRefitState { slotQueue, slotIndex, overhaulOptions, moduleOptions, moduleRerollCount, pendingSwapModuleId }`.
* Schedules come from `content/draftSchedule.ts`: `CORE_REFIT_SCHEDULE` (S1–S5 `['overhaul','module']` + deferred crate, S6 none → 6 modals) and `CLASSIC_REFIT_SCHEDULE` (odd stages Overhaul, even stages Module, deferred crates on C1–C9, C10 none → 9 pauses; C1 opens on `stageClearedCleanly`).
* **`DraftCommand = { atTick, pilot, action }`** with a 14-value `u8` action enum (`pick_0..2`, `reroll`, `swap_0..7`, `swap_cancel`, `swap_skip`). Commands are replay-recorded; invalid ones (e.g. `pick_2` on a 2-card offer) are rejected with no mutation. Co-op: `Alive`, `PendingDeathbomb` and `DownedBeacon` pilots participate; `SittingOut` / `Eliminated` pilots auto-confirm with an empty queue.
* Rerolls: 1 per pilot (0 in Arcade Pure), +1 per boss Full Dismantle, `MAX_MODULE_REROLLS = 3`.
* Drop-In / Boss Practice inject a Doctrine Kit (or the practice snapshot) at tick 0; Threat 4–5 clamp injected Module count to `min(parModuleCount, sectorIndex)`.

### 3.6 Boss HP Composition
`bossHpScaleBps()` and `soloCoreMaxHpSubForBoss()` (`boss.ts`) apply, in the same order: the stage multiplier `SectorDef.bossHpMultBps` (Core `1.00 / 0.94 / 0.91 / 0.88 / 0.88 / 0.85`; Classic per stage), `ARCADE_PURE_BOSS_HP_BPS = 8_500` when Arcade Pure, the Threat multiplier (`≤ 1.15×`) and co-op `×1.8`. Boss Practice resolves the multiplier from the boss's home Core sector. The per-boss bomb cap (`BossRuntimeState.bombDamageCapSub`, hashed) is scaled by stage and Arcade Pure only. The frozen analytic envelope (`tests/sim/helpers/ttkEnvelope.ts`) plus the live balance suite keep every cell in `[15, 70] s` and all 60 end builds in `[1.00×, 1.35×]`.

### 3.7 Replay V4
* **`ReplayFileV4`** (`formatVersion: 4`, `simSchemaVersion: 6`, `contentHash`): launch spec (`LaunchRunSpecV4` with `CampaignSectorId` end to end), paired `u16` inputs, `draftCommands`, monotonic `checkpointHashes`, `finalStateHash`.
* JSON and binary (`FSHK`) codecs; the binary decoder bounds-checks `ticks` before allocating and rejects format versions 1–3. `verifyReplay` checks schema/format, checkpoint order and full input consumption.

---

## 4. Rendering (`src/render/`)

### 4.1 Playfield & Layers
`270×360` logical playfield, nearest-neighbor integer scaling, render interpolation between the previous and current sim snapshot for 120/144 Hz displays. Fixed layers: `L0_Terrain`, `L1_GroundFX`, `L2_GroundUnits`, `L3_AirUnits` (planes, Zeppelins, boss hulls), `L4_PlayerFire` (group-composited per pilot, `≤ 70%` solo / `≤ 40%` each in 2P), `L5_ExplosionsPickups` (incl. destructible ordnance), `L6_EnemyBullets` (reserved magenta/white hue), `L7_PlayerHitboxes`, `L8_InWorldHUD`.

### 4.2 Weapon-Plane Bakery & Atlas
* `sprites/bakery/weaponPlanes.ts` bakes **5 planes × 2 pilots (P1 Crimson / P2 Amber) × 5 bank frames = 50 sprites** on `L3_AirUnits` with identical P1/P2 alpha masks (25 deduplicated silhouettes), and owns the propulsion / wing-pod sockets, bank transforms and auxiliary FX bakers. Geometry comes from the unhashed `content/planeHulls.ts`, shared with `ui/viz/ShipSchematic.tsx` and `ShotPatternPreview.tsx`.
* **Core atlas: exactly 5.00 MB VRAM** — albedo `576/1024`, silhouette `298/512` (53 shapes); Core + one sector pack ≈ 8.25 MB (budget `≤ 10 MB`). 0 forbidden-magenta pixels in player art.

### 4.3 Dynamic L7 Hitbox Layer
Baked hitbox/graze sprites are gone; `hitboxGraphics` draws per frame: a true-scale core disc (`combatStats.hitboxRadiusFx`), a 45-tick calibration pulse on the `→ Alive` edge / sector start, Focus brackets, shield rings sized from the hull's `halfSpanPx`, and the dashed graze ring at `combatStats.grazeRadiusFx`. Muzzle and beam-clip VFX use `muzzleNoseDyPx(weaponId)` (render-only; never moves sim shot origins).

### 4.4 Overhaul VFX & Coverage Budget
`overhaulVisuals.ts` reads shot primitives (no Pixi imports, headless-testable). The 2P Lv 6 worst case (all mirror pairings, headline Bulwark + Bulwark, plus Bulwark + Fire Shark, with Capstones) is gated at `≤ 34,020 px` of L4 coverage (35% of the playfield).

---

## 5. Audio (`src/audio/`)
* `AudioEngine` consumes `SimEvent[]` and UI cues, unlocks on the first gesture, and drives a same-origin `AudioWorklet` 4-operator FM synth with PSG-style noise.
* **20 tracks:** Core `bgm_title`, `bgm_sector1..6`, `bgm_boss1`, `bgm_boss_act`, `bgm_boss_otakebi`, `bgm_victory`, `bgm_gameover`, `bgm_debrief`; Classic `bgm_classic_s1..s5`, `bgm_classic_victory`, `bgm_classic_gameover`. Classic endings hand off to `bgm_debrief`.
* SFX voice limits and retrigger cooldowns keep heavy danmaku clean; the EMP Harvester bomb uses `bomb_score_emp`.

---

## 6. Platform, Persistence & App Layer

### 6.1 Input & Loop
`inputPoller.ts` produces per-pilot `u16` masks (8-way, `FIRE`, `FOCUS`, `BOMB`, `SWAP` bit 7 kept for compatibility, `ACTIVE` bit 8 = Afterburner, `PAUSE`) from keyboard and the Gamepad API; one keyboard for two players is refused. `loop.ts` runs the fixed 60 Hz accumulator and auto-pauses on tab blur.

### 6.2 Storage V4 (`platform/storageV4.ts`, re-exported by `storage.ts`)
* **`PROFILE_DB_VERSION = 4`**, desktop envelope `FILE_STORE_FORMAT_VERSION_V4 = 4`.
* **`ProfileSaveV4`** (key `'profile_v4'`): `schemaVersion: 4`, `writerBuild`, `lastP1Weapon` / `lastP2Weapon`, `coopModeEnabled`, `lastCampaignMode`, `arcadePureDefault`, `reachedBossIds`, `clearedBossIds`, `maxThreatClearedByPlane`, `practiceSnapshots` (per plane, incl. weapon level), top-20 `highScores`, `bestSectorTicks`, `bestCampaignTicks`, `settledRunIds` (cap 64), `settings`, `stats`. Boss Practice / Drop-In / Threat access is *derived* from it by `content/profileAccess.ts`.
* **`RunCheckpointV4`** (key `'run_checkpoint'`): owner/run ids, `simSchemaVersion: 6`, `contentHash`, `paidThroughSector`, mode, `nextSectorId: CampaignSectorId`, seed, `LaunchRunSpecV4`, world snapshot, input log, draft commands, reached/cleared bosses — full mid-campaign resume for Core and Classic, guarded by a BroadcastChannel multi-tab lease.
* **Legacy records** (`'squadron_save'`, `'squadron_save_backup_v1/v2'`) are kept untouched as read-only archives. A pure, self-contained extractor derives the first `'profile_v4'` from them (settings, plane mapping, boss progress, threat grandfathering) without importing any retired module; non-V4 checkpoints are discarded with a notice. Records from a newer build raise `NewerBuildDetectedError` and are never overwritten.
* All profile writes go through `commitProfileMutation`; sector checkpoint and sortie settlement commits are atomic and idempotent by run id.

### 6.3 App Layer
* `AppScreen = 'title' | 'combat'`. The title screen *is* the Flight Deck.
* `gameController.ts` wires loop, sim, renderer, audio and storage; builds launch specs (`StartSortieOptions.weapons: readonly [WeaponId, WeaponId | null]`, sortie selection, Doctrine Kit / practice snapshot injection); records draft commands; writes checkpoints; settles runs (high scores, best times, Threat badges, My Last Build snapshots from non-practice, non-Arcade-Pure runs) and publishes `HudSnapshot` (incl. `refitOffer`, `debrief`) to `hudStore.ts`.
* `debugBridge.ts` mounts `window.__FIRE_SHARKER__` for E2E and diagnostics (`getHud`, `getWorld`, `startSortie`, `startDirectCombat`, `dispatchDraftAction`, profile seed/export, replay verify, latency/coverage/render diagnostics).

---

## 7. UI Architecture (`src/ui/`)
* **Layout contract:** `1280×720`, zero scroll, all fonts `≥ 11 px` (`--t-micro: 11px` floor in `tokens.css`). Flight Deck frame `≤ 696 px` / rows `≤ 638 px`; 2P Refit Bay `≤ 572 px` in every step (geometry constants in `REFIT_LAYOUT_PX`).
* **Flight Deck** (`WeaponSelectOverlay.tsx`): title zones `top / mode / campaign / submode / deck / launch`; strip navigation via `useFocusNav`, plane deck via `useDualCursorNav` in 2P with clean handoff; READY-locked pilots never detach.
* **Refit Bay** (`DraftPickerOverlay.tsx` + pure `refitModel.ts`): stepper, overhaul / module / crate cards, per-pilot reroll, inline 2×4 SWAP drawer with loss-first bay deltas, asymmetric 2P navigation (`nav/coopNav.ts`), benched badges.
* **HUD** (`hud/CombatFrame.tsx`), **Pause**, **Debrief**, **Options / Controls**: read-only views of `HudSnapshot`; shared label helpers in `format.ts` (`sortieModeTag`, `stageWord`) and `buildModel.ts`.
* Retired meta vocabulary must not appear in rendered UI; `tests/ui/v07UiPolish.test.ts` scans every screen's markup and the stylesheets.

---

## 8. Verification Gates
* `pnpm check:boundaries && pnpm typecheck` — layer law + strict types (sim checked under `tsconfig.sim.json`).
* `tests/sim/v07Freeze.test.ts` — `SIM_SCHEMA_VERSION`, `CONTENT_HASH`, golden sector & Classic stage hashes.
* `tests/content/*` — catalog invariants (45 Overhauls, 18 Modules, kits, hull IoU), TTK envelope, content-hash coverage.
* `tests/sim/*` — determinism, survival invariants, boss dismantle, co-op contract, Overhaul primitives, live campaign / Classic clears, 60-build balance.
* `tests/render/*` — atlas VRAM and shape counts, palette law, readability / L4 coverage, plane sprites.
* `tests/platform/*` — Storage V4, legacy fixtures, input, loop, Tauri host.
* `tests/ui/*`, `tests/app/*` — overlays, navigation, layout geometry, controller flows; `tests/e2e/*` — Playwright at `1280×720`.
* Legacy-symbol grep over `src/` (excluding the storage extractor) must return 0 matches; `tests/QUARANTINE.md` has 0 rows.
