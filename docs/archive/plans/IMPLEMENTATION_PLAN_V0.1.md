# FIRE SHARKER — Finalized v0.1 Implementation Plan (`v0.1a` + `v0.1b`)

> **Version:** 1.1 (Build-Ready, 6-Model Committee-Hardened Specification)
> **Enforces:** [CORE_DESIGN.md](../../../CORE_DESIGN.md) (v1.2) & [ARCHITECTURE.md](../../../ARCHITECTURE.md) (v1.1)
> **Target Slices:** **v0.1a** *(Core Combat Feel Slice — Solo)* → **v0.1b** *(Squadron Hangar & Local 2P Co-op Slice)*
> **Deployment:** Pure static Browser-First Web App (`pnpm` + Vite + TypeScript strict + PixiJS v8 + React 19 + WebAudio `AudioWorklet` + IndexedDB), zero executable required. Optional Tauri v2 Desktop packaging & Mobile/Touch stay cleanly decoupled for post-v0.1.

---

## 1. Unified Integer Conventions & Global Constants (`src/sim/constants.ts`)

All simulation logic uses **signed 32-bit integers** (with safe integer intermediates `< 2^53` or `BigInt` where scaling products exceed `Int32`) and **zero runtime float trigonometry or `Math.random`**.

| Quantity | Type / Unit | Exact Scale & Anchors |
| :--- | :--- | :--- |
| **Time** | `ticks` (`int32`) | `60 Hz` (`0.25s = 15`, `0.5s = 30`, `3.0s = 180`, `6.0s = 360`, `60s = 3_600`, `90s = 5_400`) |
| **Space / Velocity** | `Fx` (`Q24.8 int32`) | `FX_SCALE = 256` (`270×360 px` → `0..69_120 × 0..92_160 fx`; `1 px = 256 fx`) |
| **Damage / HP** | `SubHp` (`×100 int32`) | **`DMG_SCALE = 100`** (`1.00 HP = 100 sub-units`) — eliminates rounding distortion & `max(1)` armor bypass on 75% armor, falloff, arcs, and DoT! |
| **Angles** | `Angle1024` (`0..1023`) | `0` = `+X`, `256` = `+Y` down, `512` = `-X`, `768` = `-Y` up (aimed shots use exact normalized `(dx, dy) / intSqrt` vectors!) |
| **Multipliers / Rates** | `Bps` (basis points) | `BPS_ONE = 10_000` (`1.00×`; `25% = 2_500`, `+50% = 5_000`, `-40% = -4_000`, `1.8× = 18_000`, `×2.5 = 25_000`, `×3.0 = 30_000`) |
| **Capacitor / Bomb-Frag** | `GaugeUnits` | `GAUGE_FULL = 600_000` (`1.0% = 6_000`, `0.5% = 3_000`, `0.2%/s = 20/tick` exact; 1:1 overflow at max shield) |

### Canonical Constants (`src/sim/constants.ts`)
```ts
export const SIM_SCHEMA_VERSION = 1 as const;
export const TICK_HZ = 60;
export const FX_SCALE = 256;
export const DMG_SCALE = 100;                      // 1.00 displayed HP/damage = 100 sub-units
export const BPS_ONE = 10_000;

// Playfield & Tile Geometry (Q24.8)
export const PLAYFIELD_W_PX = 270;
export const PLAYFIELD_H_PX = 360;
export const TERRAIN_TILE_PX = 30;                 // 9 cols × 12 rows = 270×360 exact
export const TERRAIN_TILE_FX = 7_680;              // 30 << 8
export const PLAYER_MIN_X_FX = 2_048;              // 8 px
export const PLAYER_MAX_X_FX = 67_072;             // 262 px
export const PLAYER_MIN_Y_FX = 2_560;              // 10 px
export const PLAYER_MAX_Y_FX = 89_600;             // 350 px

// Movement & Projectile Speeds (Q24.8 px/tick)
export const SPEED_MKI_FX = 640;                   // 2.50 px/t (Focus 50% = 320 fx)
export const SPEED_VALKYRIE_FX = 768;              // 3.00 px/t (Focus = 384 fx)
export const SPEED_IRONCLAD_FX = 512;              // 2.00 px/t (Focus = 256 fx)
export const SPEED_PHANTOM_FX = 704;               // 2.75 px/t (Focus = 352 fx)
export const ENEMY_BULLET_SLOW_FX = 410;           // 1.60 px/t (boss orb rings)
export const ENEMY_BULLET_MED_FX = 538;            // 2.10 px/t (diamond fans)
export const ENEMY_BULLET_FAST_FX = 768;           // 3.00 px/t (aimed needles)
export const SCROLL_BASE_FX = 256;                 // 1.00 px/t
export const SCROLL_ELASTIC_MAX_FX = 384;          // 1.50 px/t hard ceiling

// Hitboxes & Radii (Q24.8)
export const PLAYER_HITBOX_R_FX = 512;             // r = 2 px (4×4 core marker; never shrinks on Focus)
export const PLAYER_GRAZE_R_FX = 4_096;            // r = 16 px fixed graze ring
export const PLAYER_PICKUP_R_FX = 3_072;           // r = 12 px full sprite radius
export const SHATTER_PULSE_R_FX = 9_216;           // r = 36 px immutable defensive clear pulse
export const RESCUE_BEACON_TOUCH_R_FX = 5_120;     // r = 20 px partner touch radius
export const SHARK_FIRE_MAX_EDGE_FX = 38_656;      // 151 px hard LEADING-EDGE range cap (~42% of 360 px)

// Gauges, Multipliers & Budget Caps
export const GAUGE_FULL = 600_000;
export const CAPACITOR_TRICKLE_PER_TICK = 20;      // 0.2%/s (paused during all boss segments)
export const CAPACITOR_GRAZE_BASE = 3_000;         // 0.5% per unique bullet (2x = 6_000 at 0 charges)
export const CAPACITOR_MEDAL_BASE = 12_000;        // 2.0% per Medal
export const BOMB_FRAG_GRAZE_DIRECT = 1_500;       // 0.25% direct Bomb-Fragment gain per graze
export const MAX_PERM_DPS_BONUS_BPS = 2_500;       // <= +25% permanent unconditional vertical DPS ceiling
export const MAX_CAPACITOR_BONUS_BPS = 5_000;      // <= +50% additive Capacitor rate ceiling
export const PROTO_REINFORCED_PENALTY_BPS = -4_000;
export const MEDAL_CHAIN_STEP_BPS = 2_500;         // +/- 0.25x
export const MEDAL_CHAIN_MAX_BPS = 25_000;         // x2.50 cap
export const SORTIE_MULT_MAX_BPS = 30_000;         // x3.00 Loop 1 cap
export const BOSS_CORE_ARMOR_MULT_BPS = 2_500;     // 25% damage taken = 75% armor reduction
export const COOP_BOSS_HP_SCALE_BPS = 18_000;      // Exact 1.80x Boss & Hardpoint HP in 2P

// Sentinel & Timer Constants (60 Hz ticks)
export const TICK_NEVER = -60_000;                 // Sentinel for uninitialized shatter timestamps!
export const SWAP_RAMP_TICKS = 15;                 // 0.25s weapon swap ramp
export const SWAP_RETROFIT_ICD_TICKS = 360;        // 6.0s swap-triggered Retrofit cooldown
export const DEATHBOMB_WINDOW_TICKS = 3;           // Exact ticks T+0, T+1, T+2, T+3 rescue window
export const BOMB_MAX_HOLD_TICKS = 30;             // 0.5s max Smart Bomb projection hold
export const BOMB_POST_BLAST_IFRAMES_TICKS = 90;   // 1.5s full post-detonation protection
export const SHATTER_IFRAMES_BASE_TICKS = 54;      // 0.9s base shatter i-frames
export const SHATTER_IFRAMES_CHAIN_TICKS = 30;     // 0.5s chained shatter i-frames (<300t)
export const SHATTER_CHAIN_WINDOW_TICKS = 300;     // 5.0s chain window
export const SHATTER_BREAKER_WINDOW_TICKS = 600;   // 10.0s sliding breaker (<= 2 hits absorbed)
export const CAPACITOR_LOCKOUT_TICKS = 180;        // 3.0s lockout blocking ALL Capacitor gain & overflow
export const MIN_CHARGE_RECHARGE_TICKS = 3_600;    // 60.0s active-combat minimum floor per charge
export const RESPAWN_IFRAMES_TICKS = 120;          // 2.0s respawn i-frames
export const BEAM_GRAZE_COOLDOWN_TICKS = 30;       // 2 graze ticks/s per pilot per logical beam ID
export const RESCUE_BEACON_FULL_TICKS = 240;       // 4.0s auto-redeploy timer
export const RESCUE_BEACON_FAST_TICKS = 60;        // 1.0s partner touch snap timer
export const SECTOR1_BOSS_TIMEOUT_TICKS = 5_400;   // 90.0s hard boss timeout
export const SECTOR_CLEAR_GRACE_TICKS = 120;       // 2.0s invulnerable post-boss loot vacuum

// Stock, Cap & Extend Limits
export const BASE_STARTING_LIVES = 3;
export const EXTEND_RAW_MEDAL_MILESTONES = [30, 75] as const; // Reachable across 6 sectors; capped at 2
export const MAX_EXTENDS_PER_SORTIE = 2;
export const BASE_STARTING_BOMBS = 2;
export const BASE_MAX_BOMBS = 5;
export const BOMB_EMP_MAX_BULLETS = 50;            // Hard Salvage EMP cap per bomb
export const BOMB_BOSS_DAMAGE_CAP_SUB = 60_000;    // 600.00 HP combined burst cap (hardpoints-first)
export const MAX_RETROFITS_PER_SORTIE = 5;
export const P_ICONS_PER_TIER = 3;                 // Both Solo & Co-op (CORE_DESIGN v1.2 §7)
export const MAX_WEAPON_LEVEL = 4;
```

---

## 2. Project Scaffold & Self-Consistent Boundary Enforcement

### 2.1 Dependencies & Scripts (`package.json`)
- Resolve latest Node-26-compatible versions at **Step A1** (`pixi.js ^8.x`, `react ^19.x`, `react-dom ^19.x`, `vite`, `vitest`, `typescript`, `@playwright/test`, `jsdom`, `fake-indexeddb`) and commit `pnpm-lock.yaml`.
- **Scripts:**
  - `check:boundaries`: `tsc -p tsconfig.sim.json --noEmit && node scripts/check-boundaries.mjs`
  - `typecheck`: `tsc --noEmit`
  - `test:unit`: `vitest run tests/sim/mathPools.test.ts tests/platform tests/audio`
  - `test:determinism`, `test:survival`, `test:boss`, `test:coop`, `test:budgets`, `test:readability`, `test:e2e`
  - `verify:v01a`: `pnpm check:boundaries && pnpm typecheck && pnpm test:unit && pnpm test:determinism && pnpm test:survival && pnpm test:boss && pnpm test:readability -- -t "v01a" && pnpm build`
  - `verify:v01b`: `pnpm check:boundaries && pnpm typecheck && pnpm test && pnpm build`

### 2.2 `tsconfig.sim.json` & AST Checker (`scripts/check-boundaries.mjs`)
- **`tsconfig.sim.json`** explicitly sets **`"lib": ["ES2022"]` AND `"types": []`** — stripping `@types/node` globals (`performance`, `crypto`, `process`, timers) as well as all DOM globals (`window`, `document`, `TextEncoder`, `AudioContext`) from `src/sim/**` and `src/content/**` at compile time.
- **`scripts/check-boundaries.mjs`** (AST-based via installed TypeScript compiler API):
  1. Resolves relative imports to canonical filesystem paths before enforcing layer ownership: `src/sim/**` and `src/content/**` may import ONLY within `src/sim/**` and `src/content/**` (zero external packages, zero sibling layers).
  2. Bans non-deterministic APIs across BOTH `src/sim/**` and `src/content/**`: `Math.random`, `Math.sin/cos/tan/asin/acos/atan/atan2/hypot/pow/exp/log/sqrt`, `Date`, `performance`, `crypto`, `Intl`, `localeCompare`, `toLocale*`, raw `/` float division and non-integer numeric literals inside `src/sim/**` (requiring explicit integer helpers `divFloor`, `divTrunc`, `scaleBps`, `clampInt` from `@sim/math/fixed`—eliminating any contradiction with `systems/*`!).
  3. **Read-Only Consumer Law:** `src/render/**` and `src/audio/**` may import `import type` from `@sim/*` PLUS explicitly whitelisted pure read-only helpers (`@sim/constants`, `@sim/math/fixed`, `@sim/math/rng`, `captureRenderSnapshot` from `@sim/state/world`). They may NEVER import `@sim/step` or `@sim/systems/*`.
  4. `src/ui/**` may import ONLY from `@app/*`, `@content/*`, and `@platform/storage` (never `@sim/step`, `@sim/systems/*`, `@render/*`, or `@audio/*`).

---

## 3. Headless Deterministic Simulation Core (`src/sim/`)

### 3.1 Fixed-Point Math, Exact Aim & PRNG Isolation (`src/sim/math/`)
- **`fixed.ts`**:
  - **Saturated `fxMul(a, b)` & `fxDiv(a, b)`:** Both fast safe-integer path and BigInt fallback saturate identically to `[FX_MIN, FX_MAX]` with symmetric truncation toward zero (`fxMul(-a, b) === -fxMul(a, b)`). `fxDiv(a, 0)` returns `a >= 0 ? FX_MAX : FX_MIN` (never `NaN`/`Infinity`).
  - **Safe Basis-Point Scaling (`scaleBps(value, bps)`):** Uses exact safe-integer arithmetic (`Math.trunc((value * bps) / 10_000)` with BigInt fallback when `|value * bps| > 2^52`) — NEVER uses `Math.imul` on gauges like `600_000 × 15_000`.
  - **Integer Helpers:** `clampInt(v, lo, hi)`, `minInt(a, b)`, `maxInt(a, b)`, `divTrunc(a, b)`, `divFloor(a, b)` exported for all `src/sim/systems/*`.
  - **Zero-`sqrt` Circle & Swept Segment Collision:** `fxWithinRadius(x1, y1, x2, y2, rFx)` (exact safe-integer `dx*dx + dy*dy <= r*r`) plus **`fxSegmentHitsCircle(ax, ay, bx, by, cx, cy, rFx)`** (pure integer projection used for `Afterburner Dash` so `3.2×` speed can never skip through bullets!).
  - **Exact Aimed Vectors (`fxAimVelocity(dx, dy, speedFx)`):** Computes `(dx * speedFx) / intSqrt(dx*dx + dy*dy)` directly (zero angle-LUT drift against the `2 px` core hitbox!). 1024-entry compile-time `SIN_LUT` / `COS_LUT` (`±256` amplitude) powers radial curtains, boss spirals, and Flame flank sweeps.
- **`rng.ts`**:
  - Mulberry32 + SplitMix32 avalanche (`simRng`, `lootRng`, external `vfxRng` in renderer).
  - **Seed-Derived Independent Choices:** Elastic Transit variant picks derive deterministically from `hash32(runSeed, sectorIndex, segmentIndex)` and Retrofit 1-of-3 offers derive from `hash32(runSeed, pickIndex, pilotSlot, rerollCount)` — so earlier player timing never shifts unrelated wave variants or Retrofit pools!

### 3.2 Schema-Driven State, Pools & Zero-Alloc Events (`src/sim/state/`)
- **Single-Source-of-Truth `STATE_SCHEMA`:** One declarative field manifest drives **`cloneWorldState`**, **`restoreWorldState`**, **`computeStateHash`**, and **`serializeWorldState`** — eliminating hand-maintained drift between cloner, hasher, and checkpoint serializer! Cosmetic `hitFlashTicks` lives strictly inside `src/render/` (never in `WorldState`).
- **5 Pre-Allocated Pools (`pools.ts`) with Explicit Exhaustion & Reset Rules:**
  - `enemyBullets` (`2048`): adds `logicalBeamId: number` (shared across segments of one beam so overlapping segments never multiply the 2/s graze cap!) and **`grazeEligible: boolean`** (`false` for boss anti-camp thermal flak bursts!). Exhaustion policy: deterministically drop oldest non-boss standard bullet if full (never drop boss beams/ordnance).
  - `playerShots` (`1024`), `enemies` (`256` — boss parts reserve slots `0..15` so boss spawning never fails under load!), `pickups` (`512`), `hazards` (`128` — bombs & shatter clears execute immediately inline and never fail on hazard-pool saturation!).
  - Every `allocSlot` resets ALL slot fields (`grazedMask = 0`, cooldowns `= 0`, `hitEntityUids` cleared, monotonic `uid`).
- **Pre-Allocated `SimEvent` Ring (`events.ts`):** Fixed pre-allocated event buffer (`MAX_EVENTS_PER_TICK = 256`) cleared by resetting `eventCount = 0` each tick (zero per-tick object allocations!).
- **Single-Clock Replay & Input Contract (`world.ts`, `replay.ts`):**
  - **Pause lives strictly OUTSIDE `src/sim/`** (managed by `loop.ts`, clearing held inputs on blur/resume until release). Every `stepWorld()` call advances `world.tick` by exactly `1` while `phase === Playing`!
  - Combat `TickInput` (`p1: uint16`, `p2: uint16`, bits `0..8` = `UP/DOWN/LEFT/RIGHT/FIRE/FOCUS/BOMB/SWAP/ACTIVE`, bit `9` = `AUTOFIRE_TOGGLE`) maps **1:1** to `world.tick`.
  - Out-of-combat Retrofit drafts are submitted via explicit **`RetrofitCommand`** records (`{ atTick, pilot, action: 'pick_0' | 'pick_1' | 'pick_2' | 'reroll' }`) recorded in `ReplayFileV1.retrofitCommands[]` — cleanly separating combat clock from menu decisions!
  - **`ReplayFileV1`** embeds all run-affecting config: `formatVersion: 1`, `simSchemaVersion`, `contentHash`, `runSeed`, `mode`, `sectorStart`, `finalSectorIndex`, `startWeaponLevel`, `initialAutofire: [bool, bool]`, `initialRerolls: [number, number]`, `loadouts: [ResolvedPilotLoadout, ResolvedPilotLoadout | null]`, `inputs: uint16[]`, `retrofitCommands`, `checkpointHashes` (every `300t`), `finalStateHash`. Binary `FSHK` encoder/decoder uses pure hand-rolled UTF-8 byte helpers (zero DOM `TextEncoder` dependency!) and ships **both recorder AND `verifyReplay()` player in A2**.

### 3.3 Single-Choke-Point Survival & Canonical 11-Step Tick Pipeline (`src/sim/step.ts`)

#### Single Capacitor Choke Point (`creditCapacitor`)
Every Capacitor source (Step 3 trickle, Step 8 graze, Step 9 enemy kills, Step 10 medals, Buckshot airborne close-kill) calls **one function**:
```ts
function creditCapacitor(world: WorldState, p: PlayerState, rawUnits: number, source: CapSource): number
```
1. If `p.status !== Alive || p.iFrames > 0 || p.capacitorLockoutTicks > 0 || world.timeline.sectorClearGraceTicks > 0` → return **`0`**.
2. If `source === 'trickle' && world.timeline.isBossSegment` → return **`0`**.
3. Apply additive rate modifier (`scaleBps(rawUnits, BPS_ONE + p.loadout.capacitorRateBonusBps)`, clamped `<= +5_000 bps`; `0` bonus on Phantom).
4. If `p.shieldCharges >= p.loadout.maxShieldCharges`: route **1:1 into `p.bombFragmentGauge`** (minting `+1 Bomb` at `>= 600_000` up to `maxBombs`).
5. Else (`p.shieldCharges < maxShieldCharges`): add to `p.capacitorGauge`, **clamped strictly at `GAUGE_FULL` (`600_000`)** while waiting for `chargeMintCooldownTicks === 0` (cannot stockpile 300% while blocked!).

#### Canonical Same-Tick Precedence & 11-Step Order
1. **Timers & Weapon Swap (`systems/input.ts`):**
   - Latch rising edges; toggle `autofireEnabled` on bit 9.
   - Decrement `iFrames`, `capacitorLockoutTicks`, `swapRampTicksRemaining`, `swapRetrofitCooldownTicks`, `avionicsCooldownRemaining`, `fireCooldownTicks`, `droneCooldownTicks`, `bossHazardDwellTicks`.
   - Decrement `chargeMintCooldownTicks` ONLY while `Alive && shieldCharges < maxShieldCharges && iFrames === 0 && capacitorLockoutTicks === 0 && sectorClearGraceTicks === 0`. If `=== 0 && capacitorGauge >= GAUGE_FULL`, mint `+1` shield (`capacitorGauge = 0`, reset `chargeMintCooldownTicks = 3_600` if still below max, emit `'shield_ready'`).
   - Weapon Swap (`SWAP`): flips `activeWeaponSlot`, sets `swapRampTicksRemaining = loadout.swapRampTicks` (`15t`), clamps `fireCooldownTicks >= swapRampTicksRemaining`. On `1 → 0`, triggers `on_weapon_swap` Retrofits iff `swapRetrofitCooldownTicks === 0` (`360t` ICD).
   - **Note:** `PendingDeathbomb` and `DownedBeacon` do **NOT** expire in Step 1—they resolve in Steps 6–7 so Bomb saves and Partner Beacon touches on the final tick ALWAYS win!
2. **Player Movement (`systems/movement.ts`):**
   - Runs ONLY for `status === Alive` (skips `PendingDeathbomb`, `DownedBeacon`, `SittingOut`, `Eliminated`).
   - Records `(prevX, prevY)` before applying instant 8-way velocity (halved if `FOCUS`, or `3.2×` `10t` `Afterburner Dash` with **`0` i-frames**), clamped to `[8..262] × [10..350] px`.
3. **Sector Timeline, Elastic Scroll & Non-Boss Trickle (`systems/timeline.ts`):**
   - Advance Fixed Set-Piece (`1.0×`), Wave-Bound Elastic Transit (`≤ 1.5×` seam-crossing exit), or Boss segment (`0` trickle).
   - Call `creditCapacitor(world, p, 20, 'trickle')` for each pilot (enforces `Alive`, `iFrames === 0`, `lockout === 0`, `!isBossSegment`).
4. **Weapons & Wingmen (`systems/weapons.ts`):**
   - Runs ONLY for `status === Alive` with `swapRampTicksRemaining === 0`. Fires active weapon + Wingman pods (`blocksEnemyBullets: false`).
5. **Enemy, Boss & Projectile Motion (`systems/enemies.ts`, `systems/boss.ts`):**
   - Advance player shots: for `wpn_flame`, clamp final movement step so leading edge (`y - hitboxR`) never exceeds `151 px` (`38_656 fx`) before checking collisions in Step 9 (zero overshoot to `156 px` and zero discarded hits at `151 px`!).
   - Step enemy AI, Boss patrol/phases/point-blank thermal dwell, Destructible Ordnance, enemy bullets, and hazards.
6. **Pre-Damage Armor Snapshot + Bombs & 3-Frame Deathbombs FIRST (`systems/combat.ts`):**
   - **Snapshot `boss.aliveHardpointsAtTickStart` here** (BEFORE any bomb or shot damage!).
   - **Deathbomb Save (`status === PendingDeathbomb`):** If `(pressed & BOMB) && bombs > 0`: spend `bombs -= 1`, **clear `PendingDeathbomb` → `status = Alive`**, `deathbombWindowTicks = 0`, grant `iFrames = 90` (`1.5s`), and **immediately detonate Smart Bomb** (no hold projection on deathbombs!). Emit `'deathbomb_save'`.
   - **Normal Bomb (`status === Alive`):** Rising edge spends `bombs -= 1`, starts projection hold (`<= 30t`), grants protective `iFrames` during hold; on release OR `30t`, detonates immediately and sets **`iFrames = Math.max(iFrames, 90)`** (`1.5s` full post-blast safety!), erases standard bullets & ordnance (**never breaks Medal Chain**), applies `Salvage EMP` (capped `<= 50` bullets/bomb), and allocates **`BOMB_BOSS_DAMAGE_CAP_SUB` (`60_000` = `600 HP`; `36_000` on Prototype EMP)** deterministically **Hardpoints first (`fl, fr, rl, rr`), remainder to Core** (obeying `aliveHardpointsAtTickStart` 75% core armor; `rf_bomb_shrapnel` shares the parent bomb's cap!).
7. **Hitbox Collisions, Immediate Shatter Clear, Deathbomb Finalize & Rescue Beacon (`systems/combat.ts`):**
   - **Step 7a — Co-op Rescue Beacon Touch BEFORE Expiry:** For any `DownedBeacon` pilot: drift `beacon.y = clampInt(beacon.y + 64, PLAYER_MIN_Y_FX, PLAYER_MAX_Y_FX)`; if alive partner touches within `r = 20 px`, set `touchedByPartner = true`, `remainingTicks = minInt(remainingTicks, 60)`. Then decrement `remainingTicks -= 1`; if `<= 0`, redeploy pilot at `(beacon.x, beacon.y)` (`status = Alive`, `iFrames = 120`, `shieldCharges = 0`, `bombs` unchanged): if `touchedByPartner || powerRetentionTriggered`, restore `(preDeathLevel, preDeathPProgress)`; else apply **`Lv - 1` ONCE**; then apply `beacon.interveningPIcons` earned while downed!
   - **Step 7b — Finalize Expired `PendingDeathbomb`:** For any pilot still in `status === PendingDeathbomb`: decrement `deathbombWindowTicks -= 1`; if `<= 0`, call `finalizeUnshieldedDeath()`.
   - **Step 7c — Core Hitbox Collision (`status === Alive && iFrames === 0 && !sectorClearInvuln`):**
     - **One-hit-per-pilot-per-tick guard:** break after first hit on pilot `p`! Uses `fxSegmentHitsCircle` from `(prevX, prevY) → (x, y)` during Dash (`0` i-frames, zero bullet-tunneling!) and `fxWithinRadius` otherwise against live bullets, `AltitudeLayer.Air` enemies (ground/sea skipped!), and Boss thermal burst.
     - **10s 2-Shatter Breaker:** `shattersIn10s = count(tick - shatterWindowTicks[k] < 600)`. `canAbsorb = (shieldCharges > 0 && shattersIn10s < 2)`.
     - **Shield Shatter:** `shieldCharges -= 1`; if dropping from `maxShieldCharges` set `chargeMintCooldownTicks = 3_600` (if `0`); `iFrames = (tick - lastShatterTick < 300) ? 30 : 54`; update `shatterWindowTicks`, `lastShatterTick`; set `capacitorLockoutTicks = 180` (`3.0s`); **immediately execute zero-credit `r = 36 px` bullet clear right now** (before P2 checks or Step 8 graze!); ram kills award `0` Capacitor; void `sectorNoHitValid`; add `floor(currentSortieMult / 2)` to `shatterDebtBps` and zero `grazeMomentumBps` (halving Sortie Multiplier cleanly without silently undoing it on the next Medal, while `medalChainBps` stays visibly preserved!).
     - **Unshielded Hit:** If `bombs > 0`, enter frozen `status = PendingDeathbomb`, `deathbombWindowTicks = 3` (saves on `T+1, T+2, T+3`; `T+0` already saved in Step 6!). Else `finalizeUnshieldedDeath()`: spend only this pilot's life; `bombs` unchanged; `shieldCharges = 0`; `capacitorGauge` preserved; void No-Hit; reset Chain/Multiplier/Debt. Solo (`lives > 0`): apply `Lv - 1` once (or keep on unused Act Power Retention) and respawn in place (`120t` i-frames). Co-op (`lives > 0`): enter `DownedBeacon (240t)` storing `(preDeathLevel, preDeathPProgress, interveningPIcons = 0)` (tier penalty deferred to Step 7a redeploy—never doubled!). `0` lives → `Eliminated` (Solo) or `SittingOut` (Co-op).
8. **Graze Ring (`r = 16 px`, `systems/combat.ts`):**
   - Runs ONLY for `status === Alive && iFrames === 0` on bullets with `telegraphTicks === 0 && grazeEligible === true` (thermal anti-camp flak has `grazeEligible: false`!).
   - Standard bullets: `(grazedMask & pilotBit) === 0` → once per bullet per pilot. Continuous beams: per-pilot cooldown keyed by `logicalBeamId` (`30t` = `2/s`).
   - Calls `creditCapacitor(world, p, charges === 0 ? 6_000 : 3_000, 'graze')` + `+1_500` direct Bomb Fragments + `+100 bps` `grazeMomentumBps`.
9. **Player Shots, Napalm & Multi-Part Boss Settlement (`systems/combat.ts`, `systems/boss.ts`):**
   - Destructible Ordnance intercepts (`evol_flame_backdraft`, `mod_wing_point_defense` ONLY).
   - Sub-unit damage resolution (`×100` integer math, zero `max(1)` floor!): hits on `BossCore` while `aliveHardpointsAtTickStart > 0` deal exact `scaleBps(dmgSub, 2_500)` (`25%` damage, stopping `evol_beam_pierce`).
   - **Two-Pass Settlement (Boss Kill Wins Over Timeout on Tick `5,400`!):**
     - Pass 1: Settle all non-core enemies & `BossHardpoint`s (`hp <= 0`). Normal kills pay Salvage (`0` for `coopOnly` escorts & boss adds past phase `N`-cap!) and call `creditCapacitor` equally for both pilots (respecting each pilot's i-frames & lockout!). Hardpoints pay immediate Salvage (`+35`) & Fragment progress (`+25`).
     - Pass 2: Settle `BossCore`: if `hp <= 0` → **`boss.defeated = true, timedOut = false`**; cancel any active `PendingDeathbomb` (pilot survives!), clear all enemy bullets (0 credit), enable **`sectorClearInvuln = true`** for the `120t` grace period; award **`bp_mod_shield_graze_siphon` guaranteed on first core defeat regardless of Dismantle**; if `remainingHardpoints === 0` (including same-tick final turret + core kill!), award **100% Full Dismantle Bonus** (`+140` Salvage, `+100` Fragment progress).
     - Pass 3 (Timeout ONLY if `core.hp > 0`): increment `boss.elapsedTicks`; at `>= 5_400`, retreat boss, halve base core Salvage (`90`), forfeit remaining Dismantle & first-clear Blueprint, clear bullets (`0` credit), enable `sectorClearInvuln = true`, start `120t` grace.
10. **Pickups & Shared Co-op Economy (`systems/economy.ts`):**
    - `P` advances **both pilots' own `P` progress by `+1`** (`3 P = +1` tier; if a pilot is `DownedBeacon`, increments `beacon.interveningPIcons`; Lv 4 surplus pays Score & small Salvage identically in Solo & Co-op).
    - `Medal` updates shared Chain (`+2_500`, cap `25_000`; miss decays `-2_500`), calls `creditCapacitor(world, p, 12_000, 'medal')` for both pilots (gated by i-frames/lockout!), and checks raw-medal Extends (`30`, `75` → `+1` life to all active pilots, max `2` Extends/sortie).
    - `Salvage / Fragments / Blueprints` go to **one unified Squadron pool** (`1×` payout in Solo & Co-op).
11. **Transitions & State Advancement (`step.ts`):**
    - **Boss Defeat Precedence:** If `boss.defeated && !boss.timedOut`, Sector Clear proceeds even if a pilot died on the same tick. Otherwise, Solo `Eliminated` or Co-op `!isActiveOrFunded(p1) && !isActiveOrFunded(p2)` → `GameOver`.
    - Sector Clear grace completion (`120t → 0`): pay Sector No-Hit Bonus (0 shatters & 0 deaths across active pilots), bank checkpoint delta, preserve active pilots' shield/capacitor/weapon/bombs, redeploy `SittingOut` pilot at next Sector (`lives = 1, shieldCharges = 0`), queue Retrofit offer if `< 5` (auto-confirming any `SittingOut`/downed pilot so co-op never deadlocks!), advance Sector or set `Victory`.
    - Increment `world.tick`. *(Compute `stateHash` on demand for checkpoints, replay verification, and tests—zero wasted per-frame hashing in production!)*

---

## 4. Content Tables, Wave-Bound Sector 1 Timing & Lean v0.1b Scope (`src/content/`)

### 4.1 Sub-Unit Weapon Matrix & Scaled Evolutions (`src/content/weapons.ts`)
Reference anchor: **`wpn_beam` Lv 4 = `600.00 DPS` (`60_000` sub-units/sec)**. All damage values use exact `SubHp` (`×100`), so Lv 1 maxed mastery (`+15%` mastery + `+8%` drone = `+23% <= +25%`) stays strictly under Lv 2 and every armor/falloff factor is exact.

| Weapon | Cadence / Speed | Range & Falloff | Lv 1 → Lv 4 Single-Target DPS (`SubHp/s`) | % of Lv 4 Beam |
| :--- | :--- | :--- | :--- | :--- |
| **`wpn_beam`** *(Emerald, Twin Helical)* | `5t` (`12/s`), `10 px/t` | Full `360 px`, `0` falloff | `240 → 360 → 480 → 600` (`24_000..60_000`) | **`100%`** all ranges |
| **`wpn_flame`** *(Red/Orange, Tapered Plumes)* | `4t` (`15/s`), `6 px/t` | **Hard leading-edge cap `151 px`**, `0` beyond | `210 → 300 → 420 → 510` (`21_000..51_000`) | **`85%`** in range / **`0%`** beyond |
| **`wpn_spread`** *(Cyan, Chevron Fan)* | `6t` (`10/s`), `8 px/t` | Full `360 px`; `100%` `<=144 px` → `75%` `>=240 px`; 3/5/5/7-way | PB `260→400→520→660` / Long `120→240→300→360` | **`110%` PB / `60%` Long** |

- **Vertical Power Budget Accounting Rule (Enforced at ALL Tiers Lv 1–4 in `budgets.test.ts`):**
  - **Permanent Unconditional Ceiling (`<= +25%`):** Airframe + Weapon Mastery (max `+15%`) + Evolution single-hurtbox modifier + Wingman drone DPS (Standard `+5%` / Military `+8%`) evaluated **at EVERY tier Lv 1, Lv 2, Lv 3, Lv 4** via actual sim firing fixtures against fixed air & ground targets!
  - **Napalm Carpet Scaling:** Ground DoT scales cleanly by weapon level (**`24 / 36 / 48 / 60 DPS`** for Lv 1–4; at Lv 1: `210 × 0.9 + 24 = 213 DPS` = **`+1.4%`** instead of `+18.6%`!).
  - **Destructible Ordnance:** Charcoal steel + flashing **ice-white/silver warhead (`#DCE8F5`)** rendered on **`L5`** (above player fire, never magenta, never amber!): `'missile'` (`15 HP`), `'mine'` (`25 HP`), `'heavy_rocket'` (`30 HP`); `0` Salvage, `0` Capacitor.
- **Lean v0.1b Deliverable Set (Matches `CORE_DESIGN §10` Without Dead Tiers):**
  - Full schema & `budgets.test.ts` validator cover all 6 Evolutions and 6 tiered Modules (plus resolved-stat test fixtures for Tri-Core Prototype & Salvage EMP), while **v0.1b ships clean, playable Tech Tier 1 Hangar content**:
    - **2 Horizontal Evolutions (craftable after 1 Sector 1 payout!):** `evol_flame_backdraft` (`120` Salvage, no BP — shreds Destructible Ordnance) & `evol_spread_flak` (`120` Salvage, no BP — lateral shrapnel shards).
    - **2 Behavioral Standard Modules:** `mod_shield_graze_siphon` (guaranteed Sector 1 Boss Blueprint `bp_mod_shield_graze_siphon` + `100` Salvage) & `mod_wing_point_defense` (`bp_mod_wing_point_defense` via `3` Fragments + `100` Salvage; `blocksEnemyBullets: false`).
    - **Secondary Hardpoint Toggle:** Enabled via explicit `SLICE_UNLOCK_SECONDARY` flag in v0.1b so `0.25s` weapon swap is playable immediately while preserving `unlockTrigger: 'boss_act1'` for full v1.
  - **Fresh-Save Economy Guarantee:** One normal Sector 1 clear pays **≥ `260` Salvage** (`180` core + `>= 80` stage/turrets) + guaranteed `bp_mod_shield_graze_siphon` — cleanly affording **both** `evol_flame_backdraft` (`120`) AND `mod_shield_graze_siphon` (`100`) on Run 1!

### 4.2 Wave-Bound Elastic Transits & Proven Sector 1 + Boss Timing (`sector1.ts`)
- **Explicit Wave-Bound Elastic Law:** Fixed Set-Pieces (`seg1, seg3, seg5, seg7` = `2,580t` = `43.0s`) scroll at locked `1.0×` (`256 fx/t`). **Elastic Air-Transits (`seg2, seg4, seg6`) run over loopable `30 px` (`7_680 fx`) filler terrain with ZERO ground units**: clearing the final required air sub-wave **discards remaining transit distance**, ramps scroll `+16 fx/t` up to `<= 384 fx/t` (`1.5×`), detects when `totalScrollPxFx` **crosses (`>=`) the next `7_680 fx` seam** (carrying remainder—never exact equality!), and enters the next Fixed Set-Piece!
- **`P` Power-Up Pacing:** **3 Red Carrier Blimps** in Sector 1 (Segments 1, 4, 5 → hits **Lv 2** cleanly before Boss, keeping Act II Lv 3 pacing intact!). Test fixtures use explicit `startWeaponLevel: 1..4` to test Lv 3–4 weapons & 2× Lv 4 *Shark Fire* readability.
- **Sector 1 Boss (`boss_s1_colossus` — *Siege-Tank Colossus*):**
  - Tuned cleanly for Lv 2 starter weapons: **Solo HP = `7,600`** (`Core 4,000 + 4 × 900` Turrets); **Co-op `1.8×` HP = `13,680`** (`Core 7,200 + 4 × 1,620` Turrets).
  - **Guaranteed First-Clear Blueprint:** `bp_mod_shield_graze_siphon` awarded unconditionally on first core defeat (duplicate → `+150` Salvage). Full Dismantle bonus (`+140` Salvage, `+100` Fragment progress) awarded when all 4 turrets fall before or on the same tick as the Core.
  - **Anti-Camp Thermal Flak (`r = 38 px` warning / `r = 24 px` direct burn):** All 8 flak orbs set **`grazeEligible: false`** (zero risk-free graze farming!).
- **Closed Sector 1 Timing Proof (Including `120t` Grace!):**
  - Stage (Seg 1–7): Baseline **`6,480t` (`1:48.0`)** | Mastered **`4,020t` (`1:07.0`)**.
  - Boss (`7,600` HP): Baseline Lv 2 (`~125 DPS` @ 45% uptime) = **`3,660t` (`1:01.0`)** | Mastered Lv 2 (`~260–310 DPS` + 1 Bomb `600`) = **`1,620t` (`0:27.0`)** | Timeout `5,400t` (`1:30.0`).
  - **Grand Total (incl. `120t` grace):** Baseline **`10,260t` (`2:51.0`)** [in `2:30–3:15` ✓] | Mastered **`5,760t` (`1:36.0`)** [`≤ 1:45` with `9s` cushion ✓]. Both **Baseline Bot** and **Mastered Bot** are scheduled deliverables in `tests/sim/bots/sector1Bots.ts`.

---

## 5. Renderer, `AudioWorklet` FM Synth, Atomic Persistence & UI

### 5.1 PixiJS v8 Renderer & Group-Composited Palette Law (`src/render/`)
- **HiDPI & WebGL2 Pinning:** Force `preference: 'webgl'` (WebGL2), explicit **`format: 'rgba8unorm'`** on `BufferImageSource` (avoiding Pixi 8.9.2's default `bgra8unorm` channel swap!), `scaleMode: 'nearest'`, `devicePixelContentBoxSize` sizing with device-pixel origin snap, fullscreen toggle (mapping `F11`/button so `Escape` stays cleanly on Pause), and a React `StrictMode` async-init cleanup guard.
- **Group-Composited `L4_PlayerFire` Alpha (No Stacking!):** Each pilot's shots render into a pilot-specific offscreen `RenderTexture` at `1.0` alpha, then composite ONCE onto `L4_PlayerFire`:
  - **Solo:** P1 group alpha = **`0.70`**.
  - **Local 2P Shared Screen:** **Symmetric `0.40` / `0.40`** (both players equal visibility, overlapping plumes never exceed `40%` opacity!).
- **Updated Layer Order (Matches `CORE_DESIGN v1.2 §8.1`):**
  - `L0_Terrain` (`30×30` tiles, `S ≤ 0.45, V ≤ 0.48`) → `L1_GroundFX` (Napalm `≤ 0.40`) → `L2_GroundUnits` → `L3_AirUnits` (P1 Crimson `#D92B2B`, P2 Gold `#E89B1C`, Boss hulls/turrets) → `L4_PlayerFire` (group-composited `0.70` Solo / `0.40` 2P, **`<= 34,020` distinct pixels = `<= 35%`**) → `L5_ExplosionsPickups` (Explosions, Pickups, Rescue Beacon, **Destructible Ordnance in dark steel + flashing `#DCE8F5` ice-white warhead**) → `L6_EnemyBullets` (**reserved Magenta `#FF38D4` + `#FFFFFF` core + `#160520` outline**, shape-coded) → `L7_PlayerHitboxes` (`4×4` core) → `L8_InWorldHUD`.
- **Headless Bakery Separation:** `proceduralBakery.ts` generates pure `Uint8ClampedArray` RGBA buffers with **zero PixiJS imports** so headless Vitest verifies Palette Law + post-colorblind-filter non-collision cleanly; `atlas.ts` wraps them into Pixi textures in browser builds.

### 5.2 Same-Origin `AudioWorklet` 4-op FM Synth (`src/audio/`)
- **`fmWorklet.ts` (Same-Origin Vite Worklet):** Exact per-sample 4-operator YM2612 phase modulation (true `OP1` feedback `fb = 0..7` with dynamic ADSR modulation index, zero main-thread GC voice churn) + **16-bit Sega PSG LFSR** noise channel!
- **Explicit 24-Voice Pool:** `6` FM + `1` PSG music channels + `17` SFX voices (`graze`: max 1/`50ms`, explosions: max `3`, Shatter alarm priority `10` never stolen), master soft-limiter + `tanh` clip guard.
- **Tracks:** `tracks/sector1.ts` (`bgm_sector1` 144 BPM D Minor, `bgm_boss1` 160 BPM E Phrygian) and `tracks/hangar.ts` (`bgm_hangar` 118 BPM A Minor), plus `.ogg` drop-in seam.
- **Browser Lifecycle:** Clean click/key unlock + visible **"Press Key / Click to Enable Audio"** bezel badge on gamepad-only boot (since gamepad buttons are not portable Chrome user-activation events); tab-blur immediately stops lookahead scheduler, clears queued notes, and awaits `ctx.suspend()`. Includes headless unit tests in `tests/audio/` run by `verify:v01a`.

### 5.3 Input Edge-Latching, Atomic `IndexedDB` & Virtual Dual Cursors (`src/platform/`, `src/ui/`)
- **Edge-Latched `InputPoller` + 59.94 Hz Vsync Snapping (`loop.ts`, `inputPoller.ts`):**
  - Event-latched rising edges (`BOMB`, `SWAP`, `ACTIVE`, `AUTOFIRE_TOGGLE`) persist in a per-pilot queue until consumed by the next sim tick—preventing 144 Hz tick-less frames from ever dropping a 3-frame deathbomb!
  - `loop.ts` snaps frame deltas within `±0.4 ms` of `16.667 ms` (`60 Hz`) to eliminate 59.94 Hz periodic stutter; clears key maps on blur/disconnect.
  - 2P input validation explicitly checks **two distinct assigned input sources** (`validateCoopInputs()`, blocking 2P-on-1-keyboard with live amber warning + hot-plug revalidation).
- **Single-Transaction Atomic `IndexedDBStorage` (`storage.ts`):**
  - `commitSectorCheckpoint(req)` and `commitSortieSettlement(req)` each execute inside **ONE IndexedDB `readwrite` transaction** updating `'squadron_save'` + `'run_checkpoint'` atomically, keyed by `(runId, paidThroughSector)`—eliminating double-pay/lost-payout crash windows!
  - `RunCheckpointV1` includes `runId`, `simSchemaVersion`, `contentHash`, `paidThroughSector`, `serializedWorld`, `inputLog`, `retrofitCommands`, and `bankedRewards`. Enforces consume-on-load / `BroadcastChannel` multi-tab guard, calls `navigator.storage.persist()`, and displays a visible amber banner if falling back to `MemoryStorageAdapter`.
- **React 19 UI (`src/ui/`):**
  - **Simultaneous 2P Retrofit Picker:** Uses **logical virtual cursors (`p1`, `p2`)** with 1 native accessible focus target (zero `document.activeElement` fighting!), automatically auto-confirming `SittingOut`/downed pilots so co-op never deadlocks.
  - **Squadron Hangar (v0.1b):** Clean single-cursor Gamepad-navigable 4-tab layout (`Loadout` with P1/P2 toggle, `Weapon Evolutions`, `Blueprints & Craft`, `Modules` + live Vertical Power Budget bar).

---

## 6. Reordered Build Sequence & Measurable Exit Gates

Playable combat sandbox arrives by **Step A3** (not A7!), A6 is decomposed cleanly, and a **2-sector synthetic test fixture** + **`startWeaponLevel` override** verify checkpoints, aborts, sit-out redeploys, and Lv 4 weapons end-to-end.

### Phase 1 — **v0.1a: Core Combat Feel Slice (Solo)**
| Step | Deliverable | Key Files | Depends On | Verification |
| :-: | :--- | :--- | :-: | :--- |
| **A1** | Scaffold, locked deps (`jsdom`, `fake-indexeddb`), `tsconfig.sim.json` (`types: []`), AST boundary checker | `package.json`, `tsconfig*.json`, `vite/vitest.config.ts`, `scripts/check-boundaries.mjs` | — | `pnpm check:boundaries && pnpm typecheck && pnpm build` |
| **A2** | Minimal `content/types.ts` + `ResolvedPilotLoadout`, `fixed.ts` (saturated + swept + exact aim), `rng.ts`, `STATE_SCHEMA`, pools, replay recorder + `verifyReplay()`, 2-sector test fixture | `src/content/types.ts`, `src/sim/{constants,math/*,state/*,replay}.ts`, `tests/sim/mathPools.test.ts` | A1 | Unit tests: overflow saturation, `intSqrt` aim, clone/mutate/continue hash parity, JSON & binary `FSHK` round-trip |
| **A3** | **Thin Playable Browser Sandbox** (`loop.ts`, edge-latched `inputPoller.ts`, PixiJS v8 `270×360` 9-layer renderer + group-composited `L4` + `rgba8unorm` bakery + basic flight/dummy bullets) | `src/platform/{loop,inputPoller}.ts`, `src/render/*`, `src/app/gameController.ts` | A1, A2 | Playable flying ship + bullets in Chrome; HiDPI & group-alpha spike verified; `tests/render/readability.test.ts` (v0.1a palette/layers) |
| **A4** | Survival Kernel (`creditCapacitor`, `PendingDeathbomb` frozen state, 10s 2-shatter breaker, immediate `ShatterPulse`, Graze, Smart Bomb, Lives/Respawn) | `src/sim/systems/{input,movement,combat,economy}.ts`, `src/sim/step.ts` | A2, A3 | `pnpm test:survival` passes all survival invariants (using resolved-stats fixtures for EMP & Tri-Core!) |
| **A5** | Weapons (`wpn_flame` + `wpn_spread` Lv 1–4 sub-unit tables), Sector 1 enemy roster, Wave-Bound Elastic Timeline & Retrofit filter (`5` v0.1a Retrofits) | `src/content/{airframes,weapons,retrofits,strings.en,sectors/sector1}.ts`, `src/sim/systems/{weapons,enemies,timeline}.ts` | A4 | Stage timing (`6,480t` base / `4,020t` mastered), seam-crossing elastic exit, Retrofit loadout filtering pass |
| **A6** | Multi-Part Sector 1 Boss (`boss_s1_colossus`, `7,600` HP, 4 turrets, 75% sub-unit armor, Dismantle, 90s timeout, non-grazeable thermal aura) + Baseline/Mastered Bots | `src/sim/systems/boss.ts`, `tests/sim/bots/sector1Bots.ts`, `tests/sim/{bossDismantle,determinism}.test.ts` | A5 | `pnpm test:boss` & `pnpm test:determinism` (Node + Playwright Chromium/Firefox/WebKit replay hash parity + timing proof!) |
| **A7** | Solo HUD (`CombatFrame`, `HudStore`), v0.1a Weapon Select & Overlays (`Pause`, `RetrofitPicker`, `Debrief`) | `src/app/hudStore.ts`, `src/ui/{nav,hud,overlays}/*` | A3, A6 | Full playable solo loop: Weapon Select → Sector 1 → Zeppelin Retrofit → Boss → Debrief + Replay export |
| **A8** | Same-Origin `AudioWorklet` 4-op FM Synth + 16-bit PSG + `bgm_sector1` / `bgm_boss1` + SFX voice pool | `src/audio/{fmWorklet,fmSynth,sequencer,sfx,engine}.ts`, `src/audio/tracks/sector1.ts` | A6, A7 | Audio unit tests (voice cap, shatter priority, blur cancel), live FM music/SFX + gamepad audio-unlock badge |
| **A9** | **v0.1a Exit-Gate Hardening & Manual Protocols** | Software latency probe + physical 240 fps marker + frozen peak-chaos capture | A1–A8 | **`pnpm verify:v01a`** + cross-browser replay + hardware latency & 1s human recognition sign-off |

### Phase 2 — **v0.1b: Squadron Hangar & Local 2P Co-op Slice**
| Step | Deliverable | Key Files | Depends On | Verification |
| :-: | :--- | :--- | :-: | :--- |
| **B1** | `wpn_beam`, Secondary Swap (`0.25s` ramp, slice-unlocked), **2 Horizontal Evolutions** (`evol_flame_backdraft`, `evol_spread_flak`), **2 Standard Modules** (`mod_shield_graze_siphon`, `mod_wing_point_defense`) + Full Budget Validator | `src/content/{weapons,modules,saveTypes}.ts`, `src/sim/systems/progression.ts`, `tests/content/budgets.test.ts` | A9 | `pnpm test:budgets` (all tiers Lv 1–4 sim-delivered DPS `<= +25%`, Cap `<= +50%`, fresh-save Run-1 craftability verified!) |
| **B2** | Atomic `IndexedDBStorage` (`commitSectorCheckpoint` / `commitSortieSettlement` by `runId`, multi-tab guard, `MemoryStorageAdapter` banner) | `src/platform/storage.ts`, `src/app/gameController.ts`, `tests/platform/storage.test.ts` | B1 | `fake-indexeddb` tests on 2-sector fixture: crash/retry idempotency, mid-sector abort keeps banked only, reload resume |
| **B3** | Single-Cursor Squadron Hangar UI (4 tabs, P1/P2 loadout toggle, Budget Bar) & `tracks/hangar.ts` *(parallelizable with B4)* | `src/ui/hangar/*`, `src/audio/tracks/hangar.ts` | B2 | Playwright E2E: fresh Sector 1 clear → reload → craft `evol_flame_backdraft` → relaunch shreds Destructible Ordnance |
| **B4** | Local 2P Simultaneous Co-op Sim & 2-Source Input Guard *(parallelizable with B3)* | `inputPoller.ts`, `combat.ts`, `economy.ts`, `boss.ts`, `tests/sim/coopContract.test.ts` | B2 | `pnpm test:coop` on 2-sector fixture (single payout, shared `P`/Cap, single-penalty touch-first Rescue Beacon, 0-life next-Sector redeploy, 1.8× boss HP, double-down) |
| **B5** | 2P Sidebars, Dual Virtual-Cursor `RetrofitPickerOverlay` (auto-confirming downed pilots) & Composed GPU 2P Readability Gate | `CombatFrame.tsx`, `RetrofitPickerOverlay.tsx`, `tests/render/readability.test.ts` | B3, B4 | Offscreen GPU composed 2× Lv 4 *Shark Fire* `<= 35%` (`<= 34,020 px`) + post-colorblind palette pass; **`pnpm verify:v01b && pnpm test:e2e`** |

### Honest Automated + Manual Exit-Gate Matrix (`CORE_DESIGN.md §10`)
- **v0.1a-G1 (Cross-Engine Replay Determinism):** `pnpm test:determinism` + Playwright Chromium/Firefox/WebKit golden replay run asserting bit-identical FNV-1a `stateHash` + mid-run clone/mutate/continue parity + `vfxRng` isolation (and unit-level `lootRng` stream isolation).
- **v0.1a-G2 (Sector 1 Timing):** `sector1Bots.ts` Baseline Bot clears in `9_000..11_700` ticks (`2:30–3:15`) and Mastered Bot clears in `<= 6_300` ticks (`≤ 1:45`, boss + grace included), plus separate `5,400t` timeout verification.
- **v0.1a-G3 (Input Latency):** **(a) Automated CI Regression:** event → consumed sim tick → render submit `<= 2` frames (`p95`) with edge-latching verified across 144 Hz tick-less frames. **(b) Manual Hardware Sign-Off:** 240 fps slow-mo capture with `?latencyMarker=1` on real Chrome (60 Hz reference monitor) for **both Keyboard and physical USB Gamepad** verifying `<= 3` frames (`<= 50 ms`).
- **v0.1a-G4 (Survival Invariants):** `pnpm test:survival` verifies `creditCapacitor` zero-credit during all i-frames & `3.0s` lockout, `PendingDeathbomb` non-re-arming & `T+0..T+3` saves, `<= 2` hits absorbed in any `600`-tick window (including Tri-Core fixture), `60s` first-mint floor, `0` boss-stall trickle, `0` shield/bomb refill on death, swept Dash `0` i-frames, and `50`-bullet EMP cap.
- **v0.1a-G5 (1P Readability):** **(a) Automated:** Palette Law non-collision (pre- and post-colorblind filter), bullet white-core/dark-outline contrast, layer order. **(b) Human Protocol:** 1-second timed exposure on frozen peak-boss screenshots against ground-truth bullet/hitbox masks.
- **v0.1b-G1 (Fresh-Save Hangar Reload + Horizontal Evolution):** `pnpm test:budgets` (Lv 1–4 sim-delivered DPS & budget proof) + Playwright E2E completing Sector 1 from a fresh save → atomic single Squadron payout → `page.reload()` → IndexedDB restore → craft `evol_flame_backdraft` + `mod_shield_graze_siphon` → relaunch destroys Destructible Ordnance that base `wpn_flame` cannot destroy.
- **v0.1b-G2 (2P Worst-Case Composed Readability):** Offscreen GPU render-target test asserts clipped union of symmetric `0.40 / 0.40` group-composited 2× Lv 4 `wpn_flame` + `evol_flame_backdraft` `<= 34,020 px` (`<= 35%`) over 180 ticks + Playwright 2P peak-boss capture + human 1s check.
- **v0.1b-G3 (Co-op State Contract):** `pnpm test:coop` on the 2-sector fixture proves single-penalty touch-first Rescue Beacon (`4s → 1s`, preserves tier + intervening shared `P`, `0` free lives), `0`-life sit-out → Sector 2 emergency redeploy (`1` life, `0` shield), simultaneous double-down ends sortie, shared `P`/Kill/Medal Capacitor, individual graze, `1.8×` boss HP (`0` density increase), `0`-Salvage `coopOnly` escorts, and exact `1×` Squadron payout.
