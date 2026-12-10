# FIRE SHARKER — v0.4 Playtest Overhaul Implementation Plan (v1.1 Council-Hardened)
*(Hades-Style In-Run Buildcraft, 5 Weapons, 6 Unique Bosses, Origin-Readability Law, Arcade `WARNING!` Banners & Victory Dance, S2–S6 Visual & Water Overhaul, Relentless +40% Pacing & 3-Tab Mirror Hangar)*

> **Baseline:** `HEAD 5665aee` (Fire Sharker v1.0 — `33/33` Vitest / `984/984` tests, `0` boundary/typecheck violations, `8/8` Rust tests, `19/19` Chromium+Firefox Playwright E2E, `v01a` `p95Frames <= 2.0`).
> **Status:** **Council-Hardened Final Plan** — Built from 5 parallel `neon.xhigh` forensic codebase audits, aligned with the player across all design decisions (including clean V3 save reset, no mandatory Dash, and Arcade `WARNING!` banners + Plane Victory Dance), and stress-tested by a **4-Seat Pre-Execution Plan Hardening Council** (`Astra 6.2 High`, `Opus 5.5 High`, `2 × Neon xHigh` — zero GLM lanes). Every P0 blocker and P1 risk discovered against `5665aee` is resolved below.
> **Explicitly Protected / Deferred:**
> - **DO NOT BREAK:** All 13 YM2612 FM-Rock OST tracks and boss phase tempo escalation (`src/audio/tracks/**`) stay 100% intact.
> - **DEFERRED TO POST-v0.4:** Overall game difficulty & Smart Bomb balance pass (explicitly deferred by player).

---

## 1. Locked Player-Aligned Design Decisions (v0.4)

| # | Topic | Locked v0.4 Rule |
| :---: | :--- | :--- |
| **D1** | **2 New Weapons (`3 → 5`)** | Add **`wpn_seeker`** (*Volt-Seeker Swarm*, Volt-Lime `H 72–77°`, `69.0°` CVD margin) and **`wpn_rail`** (*Cobalt Hyper-Rail*, Electric Cobalt `H 209–221°`, `35.0°` min CVD margin). **All 5 weapons unlocked from Sortie 1** (`STARTER_WEAPON_IDS`). |
| **D2** | **Pure Hades In-Run Power, Zero Hit-Loss & No Mandatory Dash** | Weapons scale **`Lv 1 → Lv 6`** across S1–S6 (`20` `P` icons, capped substep overdrive, Lv-6 surplus `P` ×3 → Pom Boon rank-up). **11–12 guaranteed drafts/run** (no 5-card cap!): **2 Weapon Hammers** (Post-S1 & Post-S4 Boss) + **9–10 Sponsor Boons / Duos**. **ZERO weapon-level, `pProgress`, Hammer, or Boon loss** on Shield Shatter or Hull Death. **NO mandatory innate Dash** and **NO Mirror Dash node** — base controls remain pure arcade shmup (Move + Fire + Focus + Bomb + Swap); *Afterburner Thrusters* stays strictly an **optional opt-in Aegis Sponsor Boon**. |
| **D3** | **3-Tab Mirror Hangar & Clean V3 Save Reset** | Collapse to **1 currency (`Salvage`)** and **3 tabs** (`LOADOUT`, `TECH TREE` 10-node Mirror of Night, `SQUADRON`). Retire Blueprints, Fragments, Tech Tiers, Mastery XP, Squadron Rank XP, Presets, and 4 Module Slots. On V1/V2 → V3 upgrade (both IDB & Tauri), atomically back up raw V1/V2, **preserve user `settings`** (audio, keybindings, CVD, display, flash), retire legacy checkpoints, and initialize a **clean fresh `SquadronSaveV3`** at `0` Salvage with all 5 weapons unlocked (zero dead V2 refund tables!). **Challenge Contracts become free opt-in bounties** paying bonus Salvage + Cosmetics. Rebalance Salvage supply to `~280–400` S1 clear / `~2,000–2,600` Threat-0 full clear. |
| **D4** | **6 Unique Bosses, S5 Debuff & Elite Mini-Bosses** | Give every boss distinct mechanics (S1 Charger, S2 Carrier Summoner, S3 Track-Switch Rail-Fortress, S4 Ornstein-&-Smough Twin-Hull Enrage, S5 Cryo-Debuffer at crisp `70%` speed / `+20%` fractional cooldown + capped crosswinds, S6 3-Phase Wing-Break Jet-Mode Otakebi), sized from a **measured delivery-rate HP formula (`~5.6k → ~24.8k`)** with shared **`PAR_BUILD_BY_SECTOR`** for Drop-In & Boss Practice. Add **1 upscaled armored elite mini-boss** per sector (`seg 4`; `seg 3` in S2). |
| **D5** | **Origin-Readability Law** | Every bullet, ordnance round, and beam must spawn from a live, on-screen emitter; beams track their emitter muzzle every tick (`<= 2 px`, smooth 120/144 Hz interpolation) with a visible charge/muzzle orb and **cancel immediately** on emitter death, turret shutter close, phase deactivation, or screen exit. |
| **D6** | **Arcade Banners (`WARNING!`) & Plane Victory Dance** | Add non-blocking arcade banners (`SECTOR START`, `CAUTION // ELITE UNIT`, **`WARNING! WARNING! WARNING!`** boss entry w/ scrolling hazard chevrons, Boss Phase/Enrage micro-cue, `SECTOR CLEAR` + `FULL DISMANTLE!`) respecting `reducedFlash` & Palette Law, plus a **180-tick (`3.0 s`) Hybrid Plane Victory Dance** (formation align → symmetric wing-waggle salute / S6 360° barrel-roll → Mach afterburner fly-off upward) with `0 B` extra atlas VRAM. |

---

## 2. Non-Negotiable v0.4 Architectural Invariants

1. **Pure Deterministic 60 Hz Simulation (`src/sim/**`):** Zero DOM, PixiJS, React, WebAudio, Tauri, `Math.random()`, `Math.sin/cos/atan2()`, or `Date.now()`. `Q24.8` Int32 + BigInt-safe `scaleBps`. Bit-identical Node / Chromium / Firefox replay hashes across all 6 sectors.
2. **Origin-Readability Law (`tests/sim/originReadability.test.ts`):**
   - **Zero off-screen spawns:** Every newly spawned enemy bullet/ordnance/beam satisfies `0 <= b.x <= PLAYFIELD_W_FX && 0 <= b.y <= PLAYFIELD_H_FX`; beams additionally require `y ∈ [8 px, PLAYFIELD_H_PX - 16 px]` and emitter NOT in an exit/leave phase.
   - **Zero orphaned beams:** Every active/telegraphing beam (`b.isBeam`) has a live, active, `hpSub > 0`, on-screen emitter (`enemies[i].uid === b.sourceEnemyUid`, or active `world.boss` for `BOSS_HULL_SOURCE_UID = -2`, and if `secondarySourceEnemyUid >= 0` BOTH endpoints alive!). Non-core turret/bunker shutters cancel beams on `!shutterOpen` (**never** boss cores — cores use separate `coreArmoredAtTickStart`!). Same-tick kill, mid-telegraph kill, active-beam kill, phase shift, shutter close, and off-screen cull all terminate beams on the **exact same tick**.
   - **Zero detached beams & smooth 120/144 Hz interpolation:** Bound beams synchronize **after** `stepBossMotion` + `syncBossParts` (before collisions) and record per-tick source delta `(b.vx, b.vy)` without integrating `b.x += b.vx`, keeping end-of-tick `hypot(src.x - b.x, src.y - b.y) <= 2 * FX_SCALE`.
   - **Fair lateral beam hold:** Moving bosses pause lateral translation/track-switch while any fixed-angle (`beamAngVelAng === 0`) boss/part beam is telegraphing or active.
   - **Renderer visibility:** Pulsing muzzle core + charge halo at `(x0, y0)` during telegraph & active fire; beam telegraph lines render **above** the `!shipDrawn` short-circuit in `renderer.ts:3954`.
3. **Relentless Pacing & Monotonic Density Law (`tests/sim/pacingInvariants.test.ts`):**
   - Static script check (filtered strictly to Solo T0 events `!ev.coopOnly && (ev.minThreatRank ?? 0) === 0`): inside every `fixed_set_piece`, max inter-spawn gap `<= 120t` (`2.0 s`), tail gap `<= 120t` (or `<= 135t` when `seg.isBreatherTail === true` so breather + boss entry stays `< 180t`), first `atTick` after elastic transits `<= 45t`.
   - Live sim check (`world.phase === 'Playing' && !world.timeline.isBossSegment`, mastered Lv 6 Beam/Spread): **`0` stretches `>= 180t` (`3.0 s`) with 0 visible enemies (`y + radiusFx >= 0`)**, and pre-boss dead air **`< 10%`**.
   - Monotonic density: S1 (`~185`) → S6 (`~225`) stage enemies; active campaign duration `+35–45%` (~`18:30–20:30` human full clear).
4. **Mathematically Derived Clearability & Hades Power Ceilings (`tests/content/budgets.test.ts`, `tests/sim/bossBudgets.test.ts`, `tests/sim/campaignClear.test.ts`):**
   - **W1 Budget Gate:** For all 5 weapons across `Lv 1 → Lv 6`: `600 % cooldownTicks === 0`, every tier jump `>= +15%` (with substep pip bonus capped at `min(pips * 400, 1_000)`!), and projected TTK at sector par (`measureDps × 0.31`) **`<= 70 s`** for every boss.
   - **Hades Power Ceilings:** Hammer #1 `<= 1.35×` base; full Hades build `<= 2.0×` base on boss clusters; Swarm Boons `<= 10%` of boss-part damage; Boons apply after base weapon clamp (zero Mirror DPS nodes!).
   - **TTK Envelope:** Zero-Mirror starter bots clear all 6 bosses across all 5 weapons in **`35–65 s` median, `<= 75 s` worst case, `0` timeouts**; maxed Hades build keeps boss TTK **`>= 15 s`**; Par+ build clears S6 at **Threat 3 & Threat 5** with `0` timeouts; Co-op `SittingOut` rescales remaining boss HP `× 10_000 / 18_000`.
   - **Survival Ceilings Preserved:** Max shield charges hard-clamped `<= 2` (Phantom hard-locked `1`); `<= 2` shatters in `600t` (`10 s`); `0` graze/Capacitor credit during ANY i-frames or lockout (`Tempest Capacitor` credits when 180t lockout ends!); `Reinforced Cell` lockout floor `>= 120t`; `0` Capacitor on ram kills.
5. **Enforceable Toaplan Palette Law & Banner Non-Obscuration:**
   - Terrain `S <= 0.45, V <= 0.48` (S3 post-shader slag `S <= 0.44`; S5 Seg 0 snow shelves upper `V <= 0.42`, lower relaxed `0.25 → 0.14` for crisp cast shadows); `0` forbidden-band (`H 275°–345°, S > 0.25, V > 0.30`) pixels raw and post all 4 CVD/HC matrices across all 6 biomes, 5 weapons (`wpn_seeker`, `wpn_rail`), biome props, 8 liveries, new boss hazards, and arcade banners. In-world Aegis VFX strictly Electric Cobalt (`H <= 225°`; violet UI-chrome only!).
   - Live-combat banners draw strictly on **`L5_ExplosionsPickups`** (under `L6` bullets & `L7` hitboxes); zero-bullet `WARNING!` / `SECTOR CLEAR` banners draw on **`L8_InWorldHUD`** in upper-mid band leaving `y ∈ [180..360]` open; `reducedFlash` disables all canvas/CSS strobe animations.
6. **Sacred 9-Layer Hierarchy & Honest VRAM / Perf Budgets:**
   - Exact 9 `RENDER_LAYERS`; `L2b`, `L6`, `L7`, `L8` unlit/unfiltered; S6 Otakebi on `L3_AirBoss` inside `L3_AirUnits`.
   - **`L4_PlayerFire <= 35%` (`<= 34,020` logical px)** at static 2P **Lv 6** + Boons + Wingmen + Arcs (7-lane Beam hard-capped `<= 38 px`/pilot → `30.37%` verified; `shot_flame_lv1..6` monotonically re-graded inside `<= 32×52` 2×; `MAX_ARC_BOLTS_PER_PILOT = 6`).
   - **Zero net VRAM increase:** Core Albedo (`1024×1024`, `654 px` free) absorbs new weapons/muzzles/L2c; Sector Packs (`1024×512`, `260–296 px` free each) absorb all biome `L0d` props + S2 shimmer glint strips (`0 B` extra VRAM, `0` CPU pixel re-uploads on SwiftShader!). Active **Sprite/Atlas VRAM `<= 10.0 MB`**, **Total Renderer VRAM `<= 22.0 MB`**, `bakeCoreSprites <= 100 ms`, Chromium SwiftShader `v01a` **`p95Frames <= 2.0`**, `0 ms` hitch via `prepareSector`.
   - **PixiJS v8 Teardown Safety:** `TerrainRibbon.detachExternalStampSprites()` runs inside `clearSectorSpritePools()` (Step **a**, strictly BEFORE Step **d** `unmountSectorPack()`); `TerrainRibbon` never destroys atlas-owned textures.
7. **Strict Layer Boundaries, `1280×720` Zero-Scroll UI & Atomic Persistence:**
   - Zero `@tauri-apps/*` in Web `dist/`, zero DOM in `src/sim/**` or audio worklets, zero `@render/*`/`@audio/*`/`@platform/*` in `src/ui/**`.
   - All overlays (5-weapon Flight Deck, 3-tab Hangar, solo & 2P dual-pane Boon Picker, Debrief, Settings, Pause) fit `1280×720` & `1920×1080` (`scrollHeight <= clientHeight`, `fontSize >= 11px`, full keyboard + gamepad nav).
   - `STORAGE_DB_VERSION = 3`, `FILE_STORE_FORMAT_VERSION = 3`, `SIM_SCHEMA_VERSION = 4`, `ReplayFileV3` (`formatVersion: 3`), preserving `ownerRunId`, `settledRunIds` (64-entry dedupe), transactional `commitHangarMutation`, and Boss Practice zero-save-diff + preserved campaign checkpoint.

---

## 3. Frozen Contracts, Clean V3 Save Reset & W0 Compilability Strategy (Wave 0 — Serial)

> **Council P0 Lesson Applied:** Wave 0 MUST pass `pnpm check:boundaries && pnpm typecheck && pnpm test` cleanly on `main` BEFORE Wave 1 branches! Therefore W0 uses an explicit **Two-Phase Contract Transition**:
> 1. W0 widens `WeaponId` (`3 → 5`) and `WeaponLevel` (`1..6`) **and** updates all ~12 exhaustive compile-time callers with thin compile-safe stubs (`weapons.ts`, `strings.en.ts`, `vfx.ts`, `atmosphereLightFilter.ts`, `format.ts`, `patternModel.ts`, `ShotPatternPreview.tsx`, `LoadoutPanel.tsx`, `mastery.ts` legacy shim, `gameController.ts`, `tests/e2e/v10.spec.ts:275`) so W1/W2 lanes build directly on live 5-weapon / 6-tier types with zero double-work.
> 2. W0 defines **and tests** `SquadronSaveV3`, `RunCheckpointV3`, `ReplayFileV3`, `V04HudSnapshot`/`V04GameActions` (additive on `hudStore.ts`), `MirrorNodeId`, `BoonId`/`HammerId`/`SponsorId`, and `createStorageAdapterV3` (exercising real IDB v3 & Tauri format-3 openers against genuine seeded DB-v1/DB-v2 & format-2 files in `tests/platform/storageV3.test.ts`), while keeping legacy V2 runtime wiring alive until **WT3A/WT3B** switch production storage, controller, and UI atomically in Wave 3 (deleting retired V2 panels/shims at W3 merge).

### 3.1 Frozen Simulation & Content Contracts (`SIM_SCHEMA_VERSION = 4`)
- **`src/sim/constants.ts`:**
  - `SIM_SCHEMA_VERSION = 4`.
  - `MAX_WEAPON_LEVEL = 6`; `P_ICONS_FOR_NEXT_TIER = [2, 3, 4, 5, 6] as const` (20 `P` icons total); `P_SUBSTEP_DMG_BONUS_BPS = 400`; `P_SUBSTEP_CAP_BPS = 1_000` (guarantees every level jump `>= +15%`!); `OVERCHARGE_SURPLUS_P_INTERVAL = 3`.
  - `MAX_BOONS_PER_PILOT = 24` (replaces `MAX_RETROFITS_PER_SORTIE = 5` in v0.4 Boon mode).
  - `SECTOR_CLEAR_GRACE_TICKS = 180` (`3.00 s`), `VICTORY_AUTOPILOT_LOCK_TICKS = 112` (locks at `age 68`).
  - `BOSS_HULL_SOURCE_UID = -2`.
  - `CHILL_MAX_TICKS = 90`, `CHILL_SPEED_BPS = 7_000`, `CHILL_COOLDOWN_BPS = 12_000`, `MAX_WIND_FORCE_FX = 90` (`0.35 px/t`).
  - `MIN_CHARGE_RECHARGE_TICKS_V4 = 2_400` (`40 s` base; `1_920t` / `32 s` with `mirror_shield_cap` R1).
  - `SALVAGE_MULT_BONUS_DIVISOR = 4` (caps Salvage sortie mult to `1.0×–1.5×` at T0, `1.875×` at T5).
  - `MAX_ARC_BOLTS_PER_PILOT = 6`.
- **`src/content/types.ts`:**
  - `WeaponId = 'wpn_spread' | 'wpn_flame' | 'wpn_beam' | 'wpn_seeker' | 'wpn_rail'`; `WeaponLevel = 1 | 2 | 3 | 4 | 5 | 6`.
  - `SponsorId = 'inferno' | 'volt' | 'ballistics' | 'swarm' | 'aegis'`; `BoonRarity = 'common' | 'rare' | 'heroic' | 'duo'`; `DraftKind = 'boon' | 'hammer_1' | 'hammer_2'`.
  - `MirrorNodeId` (10 exact IDs, §4.3), `BoonId` (25 core + 6 Duo IDs), `HammerId` (15 Hammer #1 + 15 Hammer #2 IDs).
  - `PAR_BUILD_BY_SECTOR` (shared by Drop-In, Boss Practice & tests):
    | Sector | Par Level | Par Pips | Ordered `initialDraftQueue` (`DraftKind[]`) |
    | :---: | :---: | :---: | :--- |
    | **S1** | `2` | `0` | `['boon']` |
    | **S2** | `3` | `1` | `['hammer_1', 'boon', 'boon']` |
    | **S3** *(Act II Drop-In)* | `4` | `1` | `['hammer_1', 'boon', 'boon', 'boon', 'boon']` |
    | **S4** | `5` | `0` | `['hammer_1', 'boon', 'boon', 'boon', 'boon', 'boon']` |
    | **S5** *(Act III Drop-In)* | `5` | `4` | `['hammer_1', 'hammer_2', 'boon' × 7]` |
    | **S6** | `6` | `0` | `['hammer_1', 'hammer_2', 'boon' × 8]` |
  - Additive optional fields on `EnemyAttackDef` (`bindToSource`, `beamAngVelAng`, `brakeAfterTicks`, `spiralAngPerTick`, `spiralDir`, `burstCount`, `burstGapTicks`, `zoneKind`, `zoneShape`, `zoneRadiusFx`, `zoneHalfWFx`, `zoneHalfHFx`, `zoneDurationTicks`, `zoneTelegraphTicks`), `BossMotionDef` (`charge_lunge`, `swoop_figure8`, `apex_weave`), `BossPhaseDef` (`motion`, `windEvent`, `tetherAttack`, `partShutterCycle`, `summons` with `path`, `requiresPartId`, `spawnFromPart`, `intervalTicks`, `initialDelayTicks`, `maxAlive`, `phaseAddSalvageCap`, `enemyId`, `count`, `hpScaleBps`), `BossDef` (`enragePhases`), `FixedSetPieceSegmentDef.isBreatherTail?: boolean`, `SpawnEventDef.isMiniBoss?: boolean`.
  - `RunRules`: `maxWeaponLevel: WeaponLevel`, `mirrorDisabled: boolean`, `initialDraftQueue: readonly DraftKind[]`.
- **`src/sim/state/pools.ts` & `src/sim/state/world.ts` (`STATE_SCHEMA`):**
  - `EnemySlot`: add **`coreArmoredAtTickStart: boolean`** (cleanly separating boss-core armor snapshot from non-core turret/bunker `shutterOpen`!).
  - `EnemyBulletSlot`: add `bindToSource: boolean`, `beamAngVelAng: number`, `brakeAfterTicks: number`, **`secondarySourceEnemyUid: number`** (default `-1`, for S4 dual-core tether!).
  - `HazardSlot`: widen `HazardKind` with `'cryo_zone' | 'slag_pool' | 'mortar_zone'`; add `telegraphTicks: number`, `shape: 'circle' | 'rect'`, `halfWFx: number`, `halfHFx: number`.
  - `PlayerShotSlot`: `weaponLevel: WeaponLevel`, `turnRateAng: number`, `angleAng: number`, `armorPenBps: number`, `ricochetRemaining: number`, `isHyperSabot: boolean`, `hammerFlags: number`.
  - `PlayerState`: `weaponLevel: WeaponLevel`, `chillTicks: number`, `chillCdAccumBps: number`, `railShotCounter: number`, `surplusPCount: number`, `boons: ActiveBoonEntry[]`, `hammers: ActiveHammerEntry[]` (`{ weaponId: WeaponId; hammerId: HammerId }`), `pendingTempestRefill: boolean` (credits 25% Capacitor when 180t shatter lockout expires!).
  - `BossRuntimeState`: `enrageVariant: number`, `windForceFx: number`, `windTelegraphTicks: number`, `windActiveTicks: number`, `summonTimers: number[]`, `summonSalvagePaid: number`, `shutterCycleTick: number`.
  - `DraftOfferState`: `active`, `draftKind: DraftKind`, `pickIndex`, `pendingQueue: DraftKind[]`, `draftTotal`, `sharedRerollsRemaining`, `options: [DraftOption[], DraftOption[]]`, `confirmed`, `rerollCounts`, `chosen` (pressing Reroll in 2P decrements `sharedRerollsRemaining` by 1 and rerolls **only the pressing unconfirmed pilot's 3 cards**).
  - `src/sim/state/events.ts` & `src/audio/types.ts`: widen `SimEvent` & `AudioSimEventType` with `'boon_picked' | 'hammer_picked' | 'pom_overcharge' | 'boss_enrage' | 'boss_wind_cue' | 'player_chilled' | 'beam_cancelled' | 'miniboss_warning' | 'victory_flyoff'` (default-routed safely in W0; new `SfxId` entries land in WT1C alongside exhaustive `SPECS`!).
- **`src/sim/replay.ts`:** Add **`ReplayFileV3`** (`formatVersion: 3`) in JSON + FSHK binary codec, explicitly rejecting V1 & V2, serializing `WeaponLevel = 1..6`, `mirrorRanks`, `mirrorDisabled`, and ordered `initialDraftQueue`, consuming chained tick-0 commands in recorded order, hashing after the complete same-tick chain, and rejecting invalid pilot/action/tick or trailing unapplied commands!
- **`src/app/hudStore.ts` (Frozen App↔UI Contract):**
  - Freeze complete TypeScript signatures for `HudBannerSnapshot`, `DraftOfferHudSnapshot`, `MirrorHudNode`, `PilotBuildHudSummary` (max 2 Hammer badges + Sponsor counts + `Lv 6` Pom bar + `chilled`/`windDir`), `V3SaveHudSnapshot`, and complete `GameActions` (explicitly preserving all existing pause/resume/export/audio/settings/co-op/navigation methods + `submitDraftPick(pilot, action)`, `upgradeMirrorNode(nodeId)`, `unlockAirframe(airframeId)`, `setLoadout(pilot, patch)`, `armContract(contractId)`, `clearContract()`, `purchaseLivery(liveryId)`, `equipLivery(pilot, liveryId)`, `startSortie(spec)`).
- **W0 Test Hygiene:**
  - Split boss-cluster sweep & boss timeout band out of `tests/content/budgets.test.ts` into **`tests/sim/bossBudgets.test.ts`** (owned by WT2A in Wave 2 — zero W1/W2 collision!).
  - Raise `tests/render/terrainField.test.ts:1213` cap `12_500 → 20_000`; update `tests/render/livingWorld.test.ts:1262` to `SECTOR_CLEAR_GRACE_TICKS - 110`.

### 3.2 Clean Atomic `SquadronSaveV3` Schema & Settings-Preserving Reset (`src/platform/storage.ts`)
- Bump `STORAGE_DB_VERSION = 3`, `FILE_STORE_FORMAT_VERSION = 3`, `SquadronSaveV3.schemaVersion = 3`, `RunCheckpointV3.schemaVersion = 3`.
- **`SquadronSaveV3` (Single Currency, Zero Legacy Clutter):**
  - `schemaVersion: 3`, `updatedAtIso`, `writerBuild`, `salvage`, `mirrorRanks: Readonly<Record<MirrorNodeId, number>>`, `unlockedAirframes`, `unlockedWeapons` (all 5 starter weapons), `unlockedLiveries`, `equippedLiveries`, `contracts: { armedId, completedIds }`, `clearedBossIds`, `reachedBossIds`, `unlockedBossPractice`, `unlockedActCiphers` (derived from `clearedBossIds` S2/S4), `threatRankUnlocked`, `maxThreatCleared`, `bestSectorTicks`, `bestCampaignTicks`, `settledRunIds` (64-entry dedupe), `p1Loadout: PilotLoadoutV3` (`{ airframeId, primaryWeaponId, secondaryWeaponId }`), `p2Loadout: PilotLoadoutV3`, `coopModeEnabled`, `settings`, `stats`.
- **Atomic Upgrade Behavior (IDB `onupgradeneeded` AND `TauriFileStorage` format-2→format-3):**
  1. One pure `upgradeRecordToV3(rawRecord)` handles fresh stores, genuine DB-v1/DB-v2, format-2 files carrying V1 or V2, raw saves, and save-export envelopes (aborting unrecognized/future schema versions without deleting checkpoints!).
  2. Snapshots raw V2 into `squadron_save_backup_v2` (preserving any existing `backupV1` across every later file write!).
  3. **Preserves `settings` verbatim** (volumes, keybindings, CVD mode, `reducedFlash`, `screenShake`, `graphicsQuality`, `displayScaleMode`, `audioAlertBanners`, `defaultAutofire`, `alwaysShowHitbox`, `stickDeadzone`) and initializes fresh V3 progression (`salvage = 0`, all `mirrorRanks = 0`, MK-I + all 5 weapons unlocked, clean `settledRunIds`).
  4. Retires any V1/V2 `run_checkpoint` atomically inside the same upgrade/import transaction.
  5. Preserves durable `ownerRunId` single-checkpoint conflict enforcement, first-completion Contract bounty diff against **stored** `completedIds` inside the transaction, and **100% empty save-diff + untouched campaign checkpoint** across Boss Practice launch/draft/abort/victory!

---

## 4. Pillar 1 & 2 — 5 Weapons (`Lv 1 → Lv 6`), Hades Buildcraft & 3-Tab Mirror Hangar

### 4.1 All 5 Weapon Classes (`Lv 1 → Lv 6`, Mathematically Verified)

All 5 weapons satisfy `600 % cooldownTicks === 0`, substep bonus capped at `min(pips * 400, 1_000)` so **every level jump `>= +15%`**, and worst-case 2P Lv 6 + Boons **`L4_PlayerFire <= 35%`**:

| Weapon | Palette (5-Path Verified) | Signature Mechanic & `L4` Caps | Emitted DPS `Lv 1 → Lv 6` |
| :--- | :--- | :--- | :--- |
| **`wpn_spread`** Cyan Chevron Fan | Cyan `H 184–194°` (`63.6°`) | Wide screen-clear & point-blank shotgunning (`3 → 5 → 7 → 9 → 11 → 13` fan, `90%` outer falloff) | `200 → 310 → 440 → 600 → 800 → 1,040` PB (`~600` long) |
| **`wpn_flame`** Shark Fire | Amber `H 10–48°` (`18.7°`) | Close/mid brawler (`250 px` cap, pierce `1 → 3`). Sprites monotonically re-graded inside `<= 32×52` (2×): `18×34 → 20×38 → 24×42 → 26×46 → 30×50 → 32×52`. | `215 → 325 → 460 → 625 → 825 → 1,050` (`0` > 250 px) |
| **`wpn_beam`** Emerald Prism Beam | Emerald `H 141–145°` (`105.0°`) | Zero-falloff piercing laser columns (`2 → 3 → 4 → 5 → 6 → 7` lanes). **Hard total width `<= 38 px`/pilot** (`core <= 12`, inner `<= 6`, outer `<= 4` → 2P Lv 6 + Boons = **`30.37% <= 35%`**!). | `195 → 295 → 410 → 550 → 720 → 920` (flat) |
| **`wpn_seeker`** *(NEW)* Volt-Seeker Swarm | Volt-Lime `H 72–77°` (`69.0°`) | Straight needles (`35%`) + curving homing seekers (`65%`, `Angle1024` steering, nose-rotated!). **Unfocused:** round-robin across foes. **`FOCUS`:** Macross lock onto single target nearest nose axis. **Smart Boss Targeting:** skips cores with `coreArmoredAtTickStart === true` while group hardpoints live; prefers lowest-HP core on S4. | `190 → 285 → 395 → 530 → 690 → 880` (high off-axis uptime) |
| **`wpn_rail`** *(NEW)* Cobalt Hyper-Rail | Electric Cobalt `H 209–221°` (`35.0°`) | Supersonic `16 px/t` tungsten sabots (**`50%` armor pen strictly on `e.armorBps` — never `coreArmorMultBps`!**) + escort rail darts (`FOCUS` tightens onto axis). **4th-shot auto Hyper-Sabot** (`p.railShotCounter`, Mach ring, `+1` non-boss pierce, YM2612 rail-crack). | `205 → 310 → 435 → 590 → 775 → 1,000` (precision) |

### 4.2 Hades-Style In-Run Build System (11–12 Guaranteed Drafts / Run)

- **Guaranteed Draft Cadence (Zero Silent Drops!):**
  - *(Optional)* Tick-0 Vanguard Drop (`mirror_vanguard_drop`) → **Sponsor Boon** (`12th` draft)
  - S1–S6 Mid-Sector `enemy_retrofit_zeppelin` (exempt from `hpScaleBps`!) → **Sponsor Boon** *(if crate is missed or zeppelin escapes by segment end, `'boon'` is automatically pushed into `pendingQueue` for post-boss clear — guaranteeing `11` drafts zero-Mirror / `12` with Vanguard!)*
  - Post-S1 Boss → **WEAPON HAMMER #1** · Post-S2/S3/S5 Boss → **Sponsor Boon (High Rare/Duo Weight)** · Post-S4 Boss → **WEAPON HAMMER #2**
  - **Lv-6 Surplus `P` Overcharge:** Every `3` surplus `P` icons on the collecting pilot (`p.surplusPCount`) upgrades one of that pilot's owned Boons `+1 Rank` (`POM OVERCHARGE!`) + `+25` Salvage (replacing `POWER_SURPLUS_SALVAGE = 12`, never stacking!) + `+8%` Capacitor.
- **Weapon Hammer Scope (Secondary-Safe):** Each Hammer applies to the **pilot's currently active weapon** (`activeWeaponSlot`), stored in `p.hammers` keyed by `weaponId` (`Hammer #1` + `Hammer #2` each unlock 3 distinct options for that weapon; switching to a secondary weapon keeps each weapon's own Hammers cleanly!).
  - **15 Weapon Hammer #1s (Post-S1 Boss — Firing Geometry Transforms, capped `<= 1.35×` single-target):**
    - *Spread:* `ham1_spread_flak` (Flak Burst), `ham1_spread_buckshot` (Point-Blank Buckshot), `ham1_spread_ricochet` (Wall-Bank Fan)
    - *Flame:* `ham1_flame_napalm` (Napalm Carpet), `ham1_flame_backdraft` (Backdraft Ordnance-Cutter), `ham1_flame_jet_lance` (Concentrated Jet Lance, `<= 250 px`, `+1` pierce)
    - *Beam:* `ham1_beam_railbeam` (Overpierce Railbeam), `ham1_beam_arc` (Arc-Chain Laser, `<= 1` boss-part hop @ `12%`), `ham1_beam_refraction` (Refraction Prism `±12°` `<= 4 px` flanking beams collapsing on `FOCUS`)
    - *Seeker:* `ham1_seeker_macross` (Overlock Swarm `+2` micro-seekers + instant Relock Chain), `ham1_seeker_breach` (Hunter-Killer Focus splash + `25%` `e.armorBps` shred), `ham1_seeker_salvo` (Double-Burst High-Agility Salvo `22 Ang/t`)
    - *Rail:* `ham1_rail_ricochet` (Pinball Sabot — 2 non-boss bounces / 1 capped `12%` boss bounce), `ham1_rail_rupture` (Mach Rupture `ordnance_breaker` + `28 px` forward shock-cone), `ham1_rail_twin_bore` (Twin-Bore — Hyper-Sabot every 3rd shot!)
  - **15 Weapon Hammer #2s (Post-S4 Boss — 3 Apex Mutators per Weapon, eligible regardless of Hammer #1!):**
    - *Spread:* `ham2_spread_overpressure` (`+20%` inner-cone impact), `ham2_spread_shrapnel_fuse` (hits burst 2 non-boss micro-splinters), `ham2_spread_wide_sweep` (`+2` flanking darts + `100%` outer falloff retention)
    - *Flame:* `ham2_flame_napalm_linger` (`+50%` burn/napalm duration & radius), `ham2_flame_cinder_burst` (close kills erupt radial ember ring), `ham2_flame_wildfire` (`+18%` damage vs burning foes)
    - *Beam:* `ham2_beam_overpierce` (`+2` non-boss pierce & `+15%` core beam width-safe damage), `ham2_beam_resonance` (sustained hits on same target ramp `+4%`/s up to `+24%`), `ham2_beam_prism_nova` (kills emit 4-way non-boss micro-sparks)
    - *Seeker:* `ham2_seeker_swarm_echo` (killed target spawns 1 free rebound seeker), `ham2_seeker_proximity_fuse` (`+25%` seeker speed & `18 px` AoE blast), `ham2_seeker_focus_overclock` (`+20%` Focus-locked seeker cadence)
    - *Rail:* `ham2_rail_executioner` (`+25%` damage vs enemies above `75%` HP), `ham2_rail_hyper_resonance` (weapon swap or graze burst primes immediate Hyper-Sabot, shares `SWAP_RETROFIT_ICD_TICKS = 360`), `ham2_rail_tungsten_core` (`+20%` Hyper-Sabot damage & `+50%` non-boss splash)
- **5 Sponsors × 5 Core Boons (25 Core Boons, `Rank 1 → 5`, Common `1.0×` / Rare `1.3×` / Heroic `1.6×`, Rank step `+20%` per Rank, ZERO Drawbacks) + 6 Duo Synergies:**
  - Every Boon has explicit integer Rank 1–5 tables in `src/content/boons.ts` (additive scaling on top of weapon DPS capped cleanly inside the `<= 2.0×` full-build boss-cluster budget!).
  - **INFERNO** *(Amber-Red)*: *Napalm Barrage* (bomb lays 4–6 ground zones, 0 boss dmg), *Cinder Shots* (burn DoT `20..44 HP/s`), *Scorched Detonation* (burning kills explode `28 px`), *Thermal Purge* (kills & bombs melt cryo chill + flare pulse), *Blazing Overdrive* (`+6%..+18%` fire cadence at high kill streak).
  - **VOLT** *(Electric Cyan)*: *Graze Siphon* (`+20%..+50%` graze Capacitor + spark), *Kill Surge* (`+20%..+50%` kill/medal Capacitor), *Static Arc* (every 6th shot forks bolt, shared `MAX_ARC_BOLTS_PER_PILOT = 6`, `<= 12%` boss cap), *Graze Radar* (`+4..+10 px` graze radius), *Supercharge* (`+10%..+22%` weapon damage while shield active).
  - **BALLISTICS** *(Gunmetal Gold)*: *Armor Breaker* (`+25%..+65%` `e.armorBps` shred — never `coreArmorMultBps`), *Dismantle Payday* (`+10%..+22%` non-core hardpoint dmg + `+30%` hardpoint Salvage), *Bomb Shrapnel* (non-boss radial shards), *Salvage EMP* (bomb converts `<= 50` bullets/ordnance to Salvage, 0 Capacitor), *Quickdraw Shockwave* (swap clearing shockwave + brief surge, shares `SWAP_RETROFIT_ICD_TICKS = 360`).
  - **SWARM** *(Emerald, total Swarm boss-part dmg capped `<= 10%`)*: *Flank Turrets* (`±15,+8` twin auto-tracking pods), *Micro-Missile Pod* (`±22,+12` homing missile salvoes), *Point-Defense Drone* (`0,+16` intercepts destructible ordnance), *Wingman Sync* (`+15%..+45%` Swarm cadence/dmg), *Focus Overclock* (holding `FOCUS` overclocks active Swarm pods `1.5×` — zero extra key!).
  - **AEGIS** *(Electric Cobalt `H <= 225°` in-world; violet UI-chrome only!)*: *Reinforced Cell* (shatter lockout `180t → 120t` floor + clears ordnance `36 px`), *Shielded Ram* (shielded contact pushes & damages light air foes, `0` Capacitor), *Medal Tractor* (`36..68 px` pickup magnet), *Emergency Bulwark* (`+25%..+60%` Capacitor recharge when at 1 life, max shields strictly `<= 2`, Phantom `1`), *Afterburner Thrusters* *(strictly optional opt-in Boon: grants `ACTIVE`-key dash with 0 i-frames & swept collision!)*.
  - **6 Cross-Sponsor Duos** *(occupy 1 of the 3 normal draft card slots when pilot holds `>= 1` Boon from both paired Sponsors, weighted by `mirror_duo_resonance`)*:
    1. *Inferno × Volt — Plasma Storm* (Volt arcs detonate burning foes)
    2. *Inferno × Swarm — Cinder Drones* (Swarm pods apply Inferno burn DoT)
    3. *Volt × Aegis — Tempest Capacitor* (Shield Shatter unleashes ordnance-clearing Volt chain + queues `+25%` Capacitor refill credited **the tick the 180t lockout expires**)
    4. *Ballistics × Swarm — Barrage Protocol* (Bombs & swaps fire triple Swarm salvo, shares `SWAP_RETROFIT_ICD_TICKS = 360`)
    5. *Ballistics × Inferno — Thermobaric Payload* (Bomb Shrapnel ignites mini-napalm puddles)
    6. *Aegis × Ballistics — Vanguard Breaker* (While shield charged, `+15%` hardpoint dmg & `+25%` `e.armorBps` shred)
- **Zero Hit/Death Power Loss:** Shield Shatter trims sortie bonus `-25%` (updating `survivalInvariants.test.ts:460,493`), `0` power loss; Hull Death loses `1` life + chain reset + `120t` i-frames + `48 px` safety blast — **`0` weapon-level, `pProgress`, Hammer, or Boon loss** (explicitly removes level drop at `combat.ts:510,654`).

### 4.3 Out-of-Run Meta: 3-Tab Hangar & 10-Node Mirror (`5,450` Salvage Total)

- **Tab 1 — `LOADOUT`:** 4 Airframes (MK-I free; Valkyrie `300`, Ironclad `500`, Phantom `800` Salvage — zero Blueprint/Tech gates!) + Primary Weapon (all 5 unlocked!) + Secondary Weapon (unlocked by `mirror_dual_hardpoint`). Left bay shows trimmed 2-socket `ShipSchematic` (`PRIMARY / SECONDARY`), compact **Mirror Active Perks Summary** (replacing `PowerBudgetStrip`), and `1..6` compact `ShotPatternPreview`.
- **Tab 2 — `TECH TREE` (10 Mirror Nodes — exact sum = `5,450` Salvage):**

| # | Mirror Node ID | Ranks | Costs (Salvage) | Exact Effect |
| :-: | :--- | :-: | :--- | :--- |
| 1 | `mirror_dual_hardpoint` | 1 | `150` | Unlock Secondary Weapon hot-swap (`SWAP`) |
| 2 | `mirror_reserve_hull` | 2 | `200 / 450` | `+1 / +2` Starting Lives (`3 → 4 → 5`) |
| 3 | `mirror_shield_cap` | 2 | `250 / 550` | R1: min shield-mint cooldown `40 s → 32 s`; R2: `+1` Max Shield Charge (`1 → 2`, Phantom locked `1`) |
| 4 | `mirror_rerolls` | 3 | `150 / 250 / 400` | `+1 / +2 / +3` shared Draft Rerolls per sortie |
| 5 | `mirror_requisition` | 3 | `150 / 250 / 400` | `+10% / +20% / +30%` Rare & Heroic Boon odds |
| 6 | `mirror_duo_resonance` | 2 | `200 / 400` | `+10% / +20%` Duo Synergy offer odds |
| 7 | `mirror_vanguard_drop` | 1 | `350` | Start Campaign with Tick-0 Starter Boon Draft |
| 8 | `mirror_thrusters` | 2 | `150 / 350` | `+6% / +12%` nimble flight speed (replaces Dash!) |
| 9 | `mirror_tractor_array` | 2 | `150 / 300` | Passive pickup magnet (`28 px → 44 px`) + `+10% / +20%` Salvage |
| 10 | `mirror_ordnance_bay` | 2 | `200 / 400` | `+1 / +2` Starting & Max Smart Bombs |

*(Exact totals: Mirror `5,450` + 3 Airframes `1,600` + 8 Liveries `4,250` = **`11,300` Salvage 100% completion** ≈ **4–5 Threat-0 full clears** at `~2,000–2,600`/clear; Run-1 S1 clear = `~280–400` Salvage!)*
- **Tab 3 — `SQUADRON` (2 Sub-Tabs: `LIVERIES | CONTRACTS`, plus Threat Rank unlock banner):**
  - **Liveries (8):** Existing CVD-safe liveries.
  - **Challenge Contracts (8 Free Opt-In Bounties):** `feeSalvage = 0`; arm/switch freely; first completion pays **bonus Salvage (`+250..+800`) + cosmetic unlock** (paid from set-difference vs **stored** `completedIds` in the commit tx!). `contract_purist_run` sets `rules.mirrorDisabled = true` & requires MK-I (`isPuristSquadron` checks `rules.mirrorDisabled`). `CONTRACT_SPEED_BLITZ_MAX_TICKS` derived from `mastered S1+S2 clear × 1.15` (`~26,000–28,000t`).
  - **Boss Practice & Drop-In:** Boss Practice unlocks on first boss reach with **all Phases `1..3` & weapon levels floored at sector par** immediately available (zero Squadron Rank gate!); Act II/III Drop-In unlocks on S2/S4 Campaign clear and deploys at exact `PAR_BUILD_BY_SECTOR[2/4]`.

---

## 5. Pillar 3 & 4 — Origin-Readability Law, 6 Unique Bosses, Arcade Presentation & +40% Pacing

### 5.1 Origin-Readability Law Implementation (`src/sim/systems/{enemies,boss,combat}.ts` + `src/sim/step.ts` + `src/render/renderer.ts`)
1. **On-Screen Fire Gate (`enemies.ts`):** Gate all non-boss attacks to `[0, PLAYFIELD_W_FX] × [0, PLAYFIELD_H_FX]`. Beams additionally require `y ∈ [8 px, PLAYFIELD_H_PX - 16 px]`, `ageTicks + telegraphTicks + durationTicks < exitTick`, and `stepEnemyPath` defers exit climb while the enemy owns any live/telegraphing beam (closes Threat 5 / Radar Spire exit race!).
2. **Beam Source Binding, Dual-Source Tether & Post-Motion Sync:**
   - Every beam stores live `sourceEnemyUid` (`BOSS_HULL_SOURCE_UID = -2` for hull-bound boss attacks; `secondarySourceEnemyUid` for S4 twin-core tether).
   - `cancelBeamsForSource(world, uid)` cancels any beam where `sourceEnemyUid === uid || secondarySourceEnemyUid === uid`, invoked in **all 3** `settleKills` branches (non-final core, hardpoint, regular enemy), off-screen cull, non-core turret shutter close (`true → false`), `boss_phase_shift` / `boss_enrage` (cancelling `BOSS_HULL_SOURCE_UID` & deactivated parts), and `settleBossOutcome`.
   - `syncBoundBossBeams(world)` runs in `step.ts` right **after** `stepBossAI` (`stepBossMotion` + `syncBossParts` + `updatePhase`) and before collisions: snaps `(b.x, b.y) = (src.x, src.y)` (and dynamically updates `angleAng`/`lengthFx` when `secondarySourceEnemyUid >= 0`), stores per-tick displacement `(b.vx = newX - oldX, b.vy = newY - oldY)` without re-integrating `b.x += b.vx` on bound beams (smooth 120/144 Hz interpolation!), and updates `angleAng += beamAngVelAng` when `telegraphTicks === 0`.
   - Boss lateral motion pauses while any fixed-angle (`beamAngVelAng === 0`) boss/part beam is telegraphing or active; non-boss beam units brake/hover cleanly while firing.
3. **Renderer Readability (`renderer.ts`):** Pulsing emitter muzzle core + charge halo at `(x0, y0)` during telegraph & active fire; move beam telegraph loop **above** `if (!this.shipDrawn[0] && !this.shipDrawn[1]) return;` (`renderer.ts:3954`); draw explicit sweep-arc indicators on `L6a_Telegraphs` whenever `beamAngVelAng !== 0`.

### 5.2 Redesigned 6 Unique Boss Archetypes (Mathematically Derived HP Curve)

*Formula: `bossHp[s] = worstWeaponParEmitted[s] × 0.31 × hammerCredit × 60 s`; `bombDamageCapSub = 4.5%` of each boss's total HP; all phase motions use continuous velocity-bounded slew (`<= 384 fx/t`), zero snap-teleports; all lethal telegraphs `>= 48t` (`0.80 s`); `settleBossOutcome` purges all `isBossAdd` enemies & boss hazards cleanly!*

| Boss | Derived Total HP (`4.5%` Bomb Cap) | Archetype & Hardened Mechanics |
| :--- | :---: | :--- |
| **S1 — Colossus** | **`~5,600`** (`3,000` core / `4×650`) | **Ironclad Siege Charger:** Ph1 Siege Mortars (`heavy_rocket` + `48t` `mortar_zone` landing ring → 8-orb burst if unshot) → Ph2 telegraphed incendiary zones → Ph3 **`charge_lunge`** (`48t` exhaust warning, suspends PBH during lunge, surges `y: 90 → 148 px`, vents angled vulcan curtains, reverses). |
| **S2 — Azure Dreadnought** | **`~8,600`** (`4,800` core / `4×650 + 2×600`) | **Naval Fleet Summoner:** Destructible aft catapults (`aa_l/r`, `requiresPartId`, `spawnFromPart`, explicit `path`, fight-wide `phaseAddSalvageCap`) launch Torpedo Bomber Wings & armored Escort Corvettes directly from the deck! Ph2–3 fires **Braking Sea-Mine Torpedoes** (`brakeAfterTicks: 55` stopping at `y ≈ 185 px`) + broadside drift. |
| **S3 — Rail-Fortress** | **`~12,200`** (`7,000` core / `4×1,300`) | **Track-Switching Lane-Denial Siege Train:** Locked to 3 tracks `{68, 135, 202}` with emitter-bound railgun clamps (track switches gated on no active fixed beams!). Ph2 activates **alternating Left/Right Turret Blast Shutters** (`partShutterCycle`, `180t`; **dead-group bypass** immediately unlocks surviving side permanently; wired across all 4 `combat.ts` damage gates!) + rectangular **`slag_pool`** (`shape: 'rect'`) molten surge lanes from side troughs. |
| **S4 — Twin-Hull Leviathan** | **`~16,200`** (`2×5,100` cores / `4×1,500`) | **Ornstein & Smough Twin-Boss:** Live dual-source **Energy Tether** (`core_l ↔ core_r`) + alternating converging X-beams emitted from `core_l`/`core_r` `part.attacks`. **Killing either core immediately cancels tether & evolves the survivor** (if both die same tick → instant victory!): Right Survivor → *Solar Lance Overclock* (snap-dash + rotating sweep beams); Left Survivor → *Sandstorm Barrage* (figure-8 + counter-spirals + heavy rockets). |
| **S5 — Cryo-Carrier Vanguard** | **`~20,400`** (`11,600` core / `4×1,400 + 2×1,600`) | **Arena Debuffer Fortress:** Straddles crevasse (`x ∈ [129..141]`, `y ∈ [78..122]`). Pylons project 2–3 telegraphed (`48t` ice-cyan ring) non-lethal **`cryo_zone`** fields (`70%` move speed + exact `+20%` fractional `chillCdAccumBps` cooldown across all 5 weapons; **NEVER breaks `sectorNoHitValid`**; clears on exit/Bomb/Shatter/Respawn/*Thermal Purge*; destroying pylons drops zones `3 → 1`). Ph2–3 adds capped alternating **Frost Crosswinds** (`±0.35 px/t = ±90 fx/t`, never below 50% upwind speed, never pushes Rescue Beacons!) + braking Cryo-Mines (`y ≈ 190`). |
| **S6 — Airborne Otakebi** | **`~24,800`** (`12,400` core / `4×1,600 + 2×3,000`) | **3-Phase Transforming Aerial TLB:** Ph1 Winged Gunship (anchored wingtip lasers) → Ph2 **Wing-Break Jet-Mode** (`swoop_figure8`, `periodTicks >= 384`, `x ∈ [64..206]` guaranteeing `>= 20 px` side clearance vs Ironclad, rotating prism beams, spawns **2 armored Aegis Ace Commanders**) → Ph3 **Core Overdrive** (`apex_weave`, counter-rotating Fibonacci spirals + converging scissor beams + diamond flowers). |

### 5.3 Arcade Banners (`WARNING!`) & 180-Tick Hybrid Plane Victory Dance
- **Banners (`src/render/arcadeBanners.ts` on `VfxSystem` + `CombatFrame.tsx`):**
  1. **Sector Start Title Card** (`L5`, `135t`, `y: 56..96`): `ACT I // SECTOR 02` + 2× `AZURE ARMADA` + subtle `sector_start` radar chirp (skipped in Boss Practice).
  2. **Mini-Boss Alert** (`L5`, `90t`, `y: 38..66`): scrolling amber-black caution ribbon `CAUTION // ELITE UNIT` + `miniboss_caution` 2-ping SFX.
  3. **Boss Approach `WARNING!`** (`L8`, `120t` during `boss.entryRemainingTicks`, `y: 98..174` + synced `.fs-boss-strip`): counter-scrolling vermilion+amber hazard chevrons (`H 6.5° / 45.6°`, zero magenta!) + `WARNING! WARNING! WARNING!` ticker + 2× `WARNING!` + boss codename & class subtitle. `SFX_BANK.boss_warning` adds `duck: { db: -6, hold: 1.5 }` so the klaxon commands the mix before FM-rock crashes in on hover lock!
  4. **Boss Phase / Enrage Micro-Cue** (`L5`, `48t`, `y: 32..54`): e.g. `PHASE 2 // JET-MODE ENGAGED`, `SOLAR LANCE OVERCLOCK`.
  5. **Sector Clear / Boss Defeated** (`L8`, `age 12..62` `TARGET DESTROYED` → `age 76..176` 2× `SECTOR 0X CLEAR` + `FULL DISMANTLE!` / `NO-HIT BONUS`): `SfxRouter` delays `sector_clear` fanfare `+1.25 s` when paired with `boss_defeated` so it rings cleanly right after the `age 75` implosion!
  - Fix `renderer.ts:4122` unconditional blink + add `data-reduced-flash` on `.fs-root` suppressing all CSS/canvas strobes; expose `settings.audioAlertBanners` in `SettingsPanel.tsx` & wire `[KLAXON]`/`[CHIME]`/`[FANFARE]` captions in `CombatFrame.tsx`; parameterize `pixelFont.ts` scale & add `"` glyph!
- **180-Tick Plane Victory Dance (`src/render/victoryDance.ts` + 25-line deterministic sim contract):**
  - Strictly gated on `inBossVictoryGrace = sectorClearInvuln && boss.defeated && !boss.timedOut` (Boss Timeout never triggers victory autopilot!).
  - **Sim (~25 lines):** Victory ceasefire, bomb/active lock, pickup auto-vacuum (`MAGNET_PULL_SPEED_FX`), steering lock at `age >= 68` (`VICTORY_AUTOPILOT_LOCK_TICKS = 112`), `'victory_flyoff'` event at `sectorClearGraceTicks === 40`, canonical bottom redeploy `(135, 300)` / `(111/159, 300)` on S1–S5 `advanceSector`.
  - **Renderer Choreography (`age 0..179`, zero-GC, pause/hit-stop safe, `0 B` atlas VRAM):** `0..67` Chain Detonation + loot vacuum → `68..71` Implosion Lock (hide hitbox/rings) → `72..101` Formation Align (`(135, 244)` 1P; Blue-Angels `(106, 244)/(164, 244)` 2P) → `102..139` Symmetric Wing-Waggle Salute (mirrored outward→inward in 2P!) OR **S6 360° Aileron Barrel-Roll + Golden Contrails** → `140..147` Afterburner Squat + Mach Shock-Ring + `victory_flyoff` SFX → `148..175` Quartic Mach Climb off top edge (`y: 250 → -44`, shrinking shadows) → `176..179` Sky Breath → Hammer/Boon draft or S6 Victory Debrief (`18t` bottom fly-in on S2–S6 start!).

### 5.4 Relentless Pacing, +35–45% Length & Mid-Sector Elite Mini-Bosses
- Keep 8-segment (`seg 0..6` + `seg 7` boss) layout; expand fixed segments (`S1: 70s`, `S2–S4: 84s`, `S5: 88s`, `S6: 90s`) and elastic sub-waves (`2 → 3`), eliminating 100% of 6–11 s empty tails (`max gap <= 120t`, `isBreatherTail <= 135t`).
- Regular enemy HP scales **`1.0 / 1.5 / 2.2 / 2.9 / 3.5 / 4.0×`** across S1→S6 (exempting `enemy_retrofit_zeppelin`, `P` carriers, and supply caches!).
- **1 Elite Mini-Boss per sector** (`seg 4`; `seg 3` in S2, tagged `isMiniBoss: true`, sized for `<= 12 s` TTK at par, reusing existing elite sprites at `1.25×` command scale + aura so `0 B` extra Silhouette VRAM, with overlapping escort waves `<= 120t` apart!).
- **Locked S2 Spawn/Terrain Contract (Frozen Before W2 Forks):** Keep `surface: 'land'` spawns strictly inside `atTick [30..230]` on Segs 1/3/5 and `surface: 'sea'` strictly inside `x ∈ [88..182]` (filling `240..1260` with naval flotillas + air wings), keeping WT2B's flanking piers/atolls strictly outside `[88..182]` and clear of `sea_causeway` destroyed centers (`[45..83]`/`[187..225]`) & `worldY = 810` seam continuity!
- Trim `P` drops to **4–5 per sector** (`~26–30` per run); update clear-time gates to `BASELINE: 11_400..16_200t`/sector, **`FULL_CAMPAIGN_MAX = 97_200t`** (`6 × 16,200`), raise `campaignClear.test.ts:633` `maxTicks` `80_000 → 105_000`, and update `determinism.test.ts:299` pre-Boss-1 level (`Lv 4 → Lv 2/3`).

---

## 6. Pillar 5 — S2–S6 Ground, Background & Water Visual Overhaul (`0 B` Extra VRAM!)

1. **`TerrainRibbon` `L0d` Biome Prop Pipeline & Safe Teardown:**
   - Dispatch on `stamp.kind` (`'canopy' | 'island_palm' | 'ice_spire' | 'foundry_gantry' | 'foundry_vat' | 'desert_ruin' | 'deck_pylon' | 'aerial_arch'`) using non-owning `atlas?: SpriteAtlas` lookup into each Sector Pack's `260–296 px` free Albedo strip (`0 B` extra VRAM!).
   - Skip baking unused `12 × 64×64` pine textures on S2–S6 (saves `192 KiB`!). Invoke `TerrainRibbon.detachExternalStampSprites()` inside `clearSectorSpritePools()` (Step **a**, strictly BEFORE Step **d** `unmountSectorPack()`).
2. **S2 Azure Armada — Ocean Water, Zero-VRAM Shimmer & Anchored Landmarks:**
   - Add optional `troughWater?: number` to `BiomePalette`; widen verified 5-path-safe ocean ramp (`#131c22 → #1d2b34 → #2a3f4c → #385764 → #456f79 → #6d7a7a`).
   - Paint Toaplan horizontal wave-crest rows + trough shadows + 4–12 px surf dashes (`foam 1.1% → 4.0%`, `light 6% → 14%`); translucent troughs (`alpha 145–175`) exposing `0.85×` `L0a` submerged coral reefs, shoals & sunken battleship silhouettes!
   - Upgrade `WaterFilter` `ocean` mode (mirroring identically in `evalWaterCausticRgb` with exact `2π/2048` Y frequencies!).
   - **Zero-VRAM / Zero-Upload Software-WebGL Shimmer Fallback:** Bake `s2_wave_glint_0/1` (`64×32` `L0_Terrain`) into S2 Sector Pack (`0 B` extra VRAM); when `!useWater`, render `12–18` pooled glint sprites on `L0b_Water` with integer sine X-drift & 12t stepped frame swap (**0 CPU pixel writes, 0 `BufferImageSource.update()`**).
   - Add flanking piers/breakwaters/atolls/barges strictly outside `[88..182]` (derived from the exact `sampleSurfaceAtWorld` geometry helper, preserving `sea_causeway` destroyed centers & `scrollPx = 438/450` seam continuity!), plus distinct Seg 1 / 3 / 5 islands.
3. **S3–S6 Multi-Act Visual Overhaul & Biome `L2c` Ambience:**
   - **S3 Foundry:** 3-act progression (Outer Yard → Glowing Furnace Grates & Slag Chutes → Forge Staging Armor Deck), darker cooled basalt crust (`#1a1716`, `S <= 0.44`), `L0d` overhead gantries/vats & `L2c` embers.
   - **S4 Dune:** Twin desert convoy supply roads (`x ≈ 68 / 202`), multi-tiered mesas with cast shadows, sandbag trenches, marked blast-scarred Seg 5–7 airstrip, real date palms, oasis ruins & `L2c` windblown dust streaks.
   - **S5 Arctic:** Fix `deepWater = 0%` crevasse bug + drifting angular ice floes & deep chasm parallax; wind-carved sastrugi drifts & permafrost relays (Seg 0 shelf `V ∈ [0.14, 0.42]`); de-icing grates on Seg 5–7 pads; shattering crystalline `ice_spire`s & `L2c` diagonal blizzard snow motes.
   - **S6 Sky Citadel:** Volumetric twilight-to-sunlit cumulus cloud canyons (`#141b24 → #7a766b`, transparent rifts exposing lower cloud deck + distant escort airships in `L0a`), fast `L2c` Mach cirrus wisps (100% preserving `L0c` `alpha === 0` on Seg 0..1 & 6..7!), plus Seg 2–5 launch catapults, recessed fighter hangars, runway lights, and `L0d` deck pylons & aerial buttress arches.

---

## 7. Parallelized Execution Roadmap, Exact File Ownership & Test Migrations

Every parallel wave uses isolated worktrees (`isolation: "worktree"`) with **100% disjoint file ownership**, followed by a **Checkpoint Review Council** (`antigravity / gemini-4-neon` + surgical `codex / gpt-6.2-astra` & `claudeAgent / claude-opus-5-5` — **zero GLM lanes**).

| Wave | Execution Mode & Worktrees | Exact Disjoint File Ownership | Measurable Exit Gate |
| :--- | :--- | :--- | :--- |
| **W0 — Frozen Contracts, V3 Save/Replay & Compile-Safe Stubs** | **Serial (1 branch on `main`)** | `src/content/{types,saveTypes,registry,unlockRules,weapons,mastery,strings.en}.ts` *(5-weapon/6-tier contracts + stubs)*, `src/content/{boons,mirror}.ts` *(contract stubs)*, `src/sim/{constants,replay}.ts` *(schema v4, `ReplayFileV3`, `SECTOR_CLEAR_GRACE_TICKS = 180`)*, `src/sim/state/{world,pools,events}.ts`, `src/audio/types.ts`, `src/platform/storage.ts` *(`createStorageAdapterV3` + clean V1/V2→V3 settings-preserving upgrade, legacy adapter intact until W3)*, `src/app/{hudStore,gameController}.ts` *(frozen App↔UI contract + 5-weapon compile stubs)*, compile-safe 5-weapon stubs in `src/render/{vfx.ts,shaders/atmosphereLightFilter.ts}`, `src/ui/{format.ts,viz/patternModel.ts,viz/ShotPatternPreview.tsx,hangar/LoadoutPanel.tsx}`, `tests/e2e/v10.spec.ts` *(type stub only)*, `tests/platform/storageV3.test.ts`, `tests/sim/bossBudgets.test.ts` *(split from `budgets.test.ts`)*, `tests/render/{terrainField,livingWorld}.test.ts` *(cap `20_000` & symbolic `SECTOR_CLEAR_GRACE_TICKS - 110`)* | `check:boundaries` (`0`), `typecheck` (`0`), `test` (100% green!), `SIM_SCHEMA_VERSION = 4`, `ReplayFileV3` JSON+FSHK round-trip & V1/V2 rejection, genuine seeded DB-v1/DB-v2 & format-2 file → V3 settings-preserving reset + backup + checkpoint retirement tests green across IDB & `TauriFileStorage`. |
| **W1 — Core Systems: 5 Weapons `Lv 1→6`, Hades Buildcraft, Render Core (Weapons, Ocean/Clouds, Banners, Victory Dance) & Audio SFX** | **3 Parallel Worktrees:**<br>• **WT1A (Sim + Content Core):** `src/content/{weapons,boons,mirror,contracts,airframes,unlockRules,strings.en,registry}.ts`, `src/sim/step.ts`, `src/sim/systems/{weapons,progression,economy,capacitor,timeline,input,movement,combat}.ts`, `tests/content/budgets.test.ts`, `tests/sim/{hadesBuildcraft,survivalInvariants,coopContract,statePools,buildcraftingWave2}.test.ts`<br>• **WT1B (Render Core):** `src/render/{palette,biomes,pixelFont,arcadeBanners,victoryDance,vfx,renderer}.ts`, `src/render/sprites/{proceduralBakery.ts,bakery/weapons.ts}`, `src/render/terrain/{types,backdropRaster,terrainRibbon}.ts`, `src/render/shaders/{waterFilter,atmosphereLightFilter}.ts`, `tests/render/{paletteBakery,bakeryWeaponsFx,biomes,shaders,readability,arcadePresentation}.test.ts`<br>• **WT1C (Audio SFX):** `src/audio/{types,sfx,patches}.ts`, `tests/audio/audioEngine.test.ts` *(13 OST tracks untouched!)* | **100% disjoint:** WT1A (`src/sim` + `src/content`) ⊥ WT1B (`src/render`) ⊥ WT1C (`src/audio`). | All 5 weapons pass `Lv 1→6` `budgets.test.ts` (`>= +15%` jumps, par TTK `<= 70 s`, Hammer `<= 1.35×`, full build `<= 2.0×`, Swarm `<= 10%` boss) + 5-path CVD + static 2P Lv 6 `L4 <= 35%`; 30 Hammers, 25 Boons, 6 Duos, Pom Overcharge, zero hit/death loss, victory ceasefire/vacuum, Salvage rebalance, free Contracts green; `stamp.kind` dispatch + safe teardown, S2 ocean + zero-VRAM glint fallback, S6 volumetric clouds, all v0.4 boss hazard/tether/wind renderers, `WARNING!` banners + `reducedFlash` fix, 180t Victory Dance, and Seeker/Rail/Banner/Flyoff SFX green. **→ Wave 1 Review Council** |
| **W2 — Origin-Readability Law, 6 Unique Bosses, +40% Pacing & S2–S6 Terrain/Props Overhaul** | **2 Parallel Worktrees:**<br>• **WT2A (Sim Bosses, Origin Law & Pacing):** `src/sim/step.ts` *(post-`syncBossParts` bound-beam sync + `resetBossState`)*, `src/sim/systems/{boss,enemies,timeline,combat}.ts`, `src/content/{bosses,enemies}.ts`, `src/content/sectors/sector{1..6}.ts`, `tests/sim/bots/campaignBots.ts`, `tests/sim/{originReadability,pacingInvariants,bossBudgets,bossDismantle,sectors2to4,campaignClear,determinism}.test.ts`<br>• **WT2B (Render S2–S6 Terrain & Biome `L0d` Props):** `src/render/terrain/{sector2Ocean,sector3Foundry,sector4Dune,sector5Arctic,sector6Sky}.ts`, `src/render/sprites/{proceduralBakery.ts,bakery/{propsS2S6,enemiesS2S4,enemiesS5S6,terrainAndFx}.ts}`, `src/render/{bossVisuals,livingWorld}.ts`, `tests/render/{terrainField,livingWorld,bakeryUnits,rendererFoundations}.test.ts` | **100% disjoint:** WT2A (`src/sim` + `src/content`) ⊥ WT2B (`src/render`). Post-merge runs integrated `terrainField.test.ts` Spawn-vs-Surface check! | **Zero off-screen spawns, zero orphaned beams, `<= 2 px` beam tracking** (`originReadability.test.ts`); **zero `>= 3.0 s` empty stretches & `< 10%` dead air** (`pacingInvariants.test.ts`); all 6 unique bosses + 6 mini-bosses pass; **zero-Mirror starter bot clears S1–S6 (`0` timeouts, `<= 75 s` worst boss) across all 5 weapons** + T3/T5 clear shard + Co-op sit-out rescale; S2–S6 terrain/props pass 5-path Palette Law, Zero-Spawn-Surface-Mismatch, and `<= 10 MB / 22 MB` VRAM (`0 B` added!). **→ Wave 2 Review Council** |
| **W3 — Production Save V3 Cutover, Controller & Redesigned `1280×720` UI** | **2 Parallel Worktrees:**<br>• **WT3A (App + Production V3 Storage Cutover):** `src/platform/storage.ts` *(switch default factory to V3)*, `src/app/{gameController,hudStore}.ts`, `tests/app/gameController.test.ts`, `tests/platform/storage.test.ts`<br>• **WT3B (UI Components & Styles):** `src/App.tsx`, `src/ui/**` *(delete retired `Evolution/Module/Blueprint/Mastery` panels; build 5-weapon Deck + bottom Hangar bar, 3-tab Mirror Hangar, solo & compact 2P Sponsor Boon/Hammer/Duo Picker, `WARNING!` bezel & `reducedFlash` + `audioAlertBanners` captions, `Lv 1→6` HUD)*, `tests/ui/**` | **100% disjoint:** WT3A (`src/platform` + `src/app`) ⊥ WT3B (`src/App.tsx` + `src/ui`), both coding to W0's frozen `HudSnapshot`/`GameActions` contracts! Serial post-merge cleanup removes dead V2 shims. | Production V3 save/checkpoint/Boss-Practice zero-diff green; 5-weapon Flight Deck (`235 px` cards, derived focus indices, `44–48 px` Hangar bar), 3-tab Hangar (`LOADOUT / TECH TREE / SQUADRON`), solo & 2P dual-pane Boon Picker (`418 px <= 572 px`), `Lv 1→6` HUD, free Contracts, and `WARNING!` banners pass `1280×720` zero-scroll & gamepad nav across all `tests/ui/**` + `tests/app/**`. **→ Wave 3 Review Council** |
| **W4 — Full E2E Suite, Visual Screenshot Audit, Golden Hashes & Final Release Council** | **Integration + Verification** | `tests/e2e/{v01a,v01b,v02,v03,v10,v04}.spec.ts` *(migrate retired V2 assertions: `2 P` Lv 1→2, 5 weapons, 3 Hangar tabs, free Contracts, Drop-In `maxWeaponLevel=6`, V3 `seedSaveForTest`, `ReplayFileV3`)*, re-frozen S1–S6 golden hashes | `pnpm verify:v1` (`check:boundaries`, `typecheck`, full Vitest, `pnpm build` w/ `0` Tauri bytes), `cargo test --manifest-path src-tauri/Cargo.toml --lib && cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`, **2 consecutive 5-worker Chromium + Firefox Playwright E2E passes** (`v01a` `p95Frames <= 2.0`), human-eyes inspection of rendered PNGs (S2 ocean, S3–S6 terrain, S6 Otakebi, `WARNING!`, 1P/2P Victory Dance, 5-weapon Deck, 3-tab Hangar, 2P Boon Picker), and **Final Release Council** sign-off. |
