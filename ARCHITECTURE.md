# FIRE SHARKER — Technical Architecture & Stack Specification

> **Version:** 1.1 (Committee-Verified & Implementation-Aligned)
> **Implements:** [CORE_DESIGN.md](./CORE_DESIGN.md) (v1.2)
> **Deployment Model:** **Browser-First Static Web App** (zero install required; runs natively in Chrome/Firefox/Safari/Edge), with optional **Tauri v2** native Desktop packaging wrapping the exact same build, and clean extensibility for post-v1 Online Co-op and Mobile/Touch.

---

## 1. Tech Stack Summary

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Language & Build** | **TypeScript 5 (strict) + Vite + `pnpm`** | Instant HMR for rapid gameplay tuning, strict compile-time contracts for data tables, standard static bundle for browser hosting. |
| **Simulation Core** | **Zero-Dependency Pure TypeScript** (`src/sim/`) | Fixed-point `Int32` math (`Q24.8`), trig lookup tables, 3 seeded PRNG streams, pre-allocated pools. Bit-identical replays across browsers/OS, headless testing at 1,000+ ticks/sec, and snapshot-ready for future Online Rollback Co-op. |
| **Rendering** | **PixiJS v8 (WebGL2 / WebGPU)** (`src/render/`) | High-throughput sprite batching, strict 9-layer container ordering, crisp `270×360` integer nearest-neighbor scaling, group-composited GPU alpha caps (`≤ 70%` Solo / symmetric `≤ 40%` Local 2P), and shaders (hit-flash, shield ring, color-blind LUT) at 60–144 Hz interpolated. |
| **Menus & HUD** | **React 19 + CSS Modules** (`src/ui/`) | Clean declarative UI for Squadron Hangar, Loadout Builder, Blueprints, Retrofit Picker, and Settings—with Gamepad-first focus navigation. HUD sidebars subscribe to throttled/diffed snapshots (zero React renders inside the 60 Hz sim loop). |
| **Audio** | **WebAudio API + Same-Origin `AudioWorklet` 4-op FM Synth** (`src/audio/`) | Exact YM2612-inspired 4-operator phase-modulation synthesis + 16-bit Sega PSG LFSR noise with zero main-thread node churn for punchy Mega Drive SFX & sequenced FM-rock tracks in v0.1a, behind an `AudioEngine` interface supporting `.ogg` track drop-ins later. |
| **Testing** | **Vitest** (`tests/`) | Headless unit tests, static design-budget validators, automated survival-invariant tests, and deterministic replay hash checks. |
| **Persistence** | **IndexedDB** (Web) / **JSON File** (optional Tauri) | Abstracted behind `StorageAdapter` with `schemaVersion` migrations; separates permanent `squadron_save` from auto-saved `run_checkpoint`. |
| **Desktop Packaging** *(Optional)* | **Tauri v2** (`src-tauri/`) | Wraps the exact `dist/` web build into a ~10 MB native Linux/Windows/macOS executable with zero engine changes. |

### Browser-First & Future Mobile Compatibility
* **No executable required:** `pnpm build` emits a pure static web bundle (`dist/`) playable immediately in any modern desktop browser (GitHub Pages, Cloudflare Pages, itch.io, or localhost).
* **Desktop packaging is additive:** Tauri v2 is purely a thin shell around `dist/` + a file-backed `StorageAdapter`. Nothing in `src/sim/`, `src/render/`, `src/audio/`, or `src/ui/` depends on Tauri.
* **Future Mobile path (post-v1):** Because rendering (WebGL2), audio (WebAudio), and saves (IndexedDB) are already 100% web-native, mobile support only requires adding a `TouchInputAdapter` (producing the exact same `TickInput`) and a portrait CSS layout for the sidebars—shippable as a PWA or wrapped via Tauri Mobile / Capacitor with zero simulation rewrite.

---

## 2. Repository Structure & Dependency Boundaries

```text
fire-sharker/
├── CORE_DESIGN.md                  # Game design constitution (single source of truth)
├── ARCHITECTURE.md                 # This document
├── package.json                    # pnpm scripts, Vite, Vitest, PixiJS, React
├── tsconfig.json                   # Strict TS + path aliases (@sim, @content, etc.)
├── vite.config.ts
├── index.html
├── src/
│   ├── sim/                        # PURE HEADLESS SIMULATION (ZERO DOM/Pixi/React/Audio imports!)
│   │   ├── math/
│   │   │   ├── fixed.ts            # Q24.8 Int32 fixed-point arithmetic & 1024-entry trig LUT
│   │   │   └── rng.ts              # Deterministic Mulberry32 PRNG (sim & loot streams)
│   │   ├── state/
│   │   │   ├── world.ts            # Single serializable WorldState + snapshot clone
│   │   │   ├── pools.ts            # Pre-allocated entity pools (zero combat GC)
│   │   │   └── events.ts           # Typed SimEvent union emitted for Audio/VFX/HUD
│   │   ├── systems/
│   │   │   ├── input.ts            # TickInput decoding, 3-frame deathbomb buffer
│   │   │   ├── movement.ts         # 8-way normalized speed, Focus 50%, Avionics dash
│   │   │   ├── timeline.ts         # Fixed Set-Piece + Elastic Transit (≤1.5× scroll) scheduler
│   │   │   ├── weapons.ts          # Spread / Shark Fire (42% cap) / Beam + 0.25s swap ramp
│   │   │   ├── enemies.ts          # Ground/air unit AI, Destructible Ordnance, supply craft
│   │   │   ├── boss.ts             # Multi-part hardpoints, 75% core armor, Dismantle, 75–90s timeout
│   │   │   ├── combat.ts           # Bombs first → Hitbox/Shield/Life/Rescue → Graze → Shots
│   │   │   ├── economy.ts          # Shared P/Medals/Capacitor, Overflow→Bombs, Salvage depth mult
│   │   │   └── progression.ts      # Hangar purchase/equip/budget enforcement & Retrofit filtering
│   │   ├── step.ts                 # Canonical 11-step 60 Hz tick entry point
│   │   └── replay.ts               # Replay recorder/player + FNV-1a WorldState hasher
│   ├── content/                    # DECLARATIVE DATA TABLES (decoupled neutral IDs)
│   │   ├── types.ts                # AirframeDef, WeaponDef, EvolutionDef, ModuleDef, WaveDef, BossDef
│   │   ├── airframes.ts            # chassis_balanced, chassis_interceptor, chassis_gunship, chassis_phantom
│   │   ├── weapons.ts              # wpn_spread, wpn_flame, wpn_beam + evolution branches
│   │   ├── modules.ts              # Shield Cores, Wingmen, Ordnance, Avionics (3 behavioral tiers)
│   │   ├── retrofits.ts            # Loadout-filtered in-run Field Retrofits
│   │   ├── sectors/
│   │   │   └── sector1.ts          # Emerald Foothills (set-pieces, elastic transits, Sector 1 Boss)
│   │   └── strings.en.ts           # Display titles/copy decoupled from internal data IDs
│   ├── render/                     # PIXIJS v8 WEBGL2 RENDERER (read-only consumer of WorldState)
│   │   ├── renderer.ts             # 270×360 integer scaler, 9-layer hierarchy, 60–144 Hz interpolation
│   │   ├── palette.ts              # Palette Law constants (reserved magenta/white bullets, terrain bands)
│   │   ├── sprites/
│   │   │   ├── atlas.ts            # Unified SpriteAtlas interface (procedural now, Aseprite PNG+JSON later)
│   │   │   └── proceduralBakery.ts # v0.1a crisp pixel-art sprite & parallax tile generator
│   │   └── vfx.ts                  # vfxRng particles, explosions, shield shatter ring, coverage telemetry
│   ├── audio/                      # WEBAUDIO YM2612-STYLE FM ENGINE (read-only consumer of SimEvent[])
│   │   ├── engine.ts               # AudioEngine facade (unlock-on-gesture, master/music/sfx buses)
│   │   ├── fmSynth.ts              # 4-op FM synth (YM2612-style algorithms) + PSG noise channel
│   │   ├── sequencer.ts            # Lightweight pattern sequencer for procedural FM-rock loops
│   │   ├── sfx.ts                  # Event→SFX map with voice limits & retrigger cooldowns
│   │   └── tracks/
│   │       └── sector1.ts          # Sector 1 & Boss FM-rock pattern data
│   ├── platform/                   # BROWSER / DESKTOP ADAPTERS
│   │   ├── loop.ts                 # Fixed-timestep 60 Hz accumulator + tab-blur auto-pause
│   │   ├── inputPoller.ts          # Keyboard + Web Gamepad API polling → TickInput (P1/P2)
│   │   └── storage.ts              # StorageAdapter + IndexedDBStorage (+ future TauriFileStorage)
│   ├── app/                        # APPLICATION ORCHESTRATOR & UI BRIDGE
│   │   ├── gameController.ts       # Wires loop, sim, renderer, audio, storage, checkpoints
│   │   └── hudStore.ts             # Diffed/throttled HudSnapshot store for React sidebars
│   └── ui/                         # REACT 19 MENUS & SIDEBARS (Gamepad-first navigation)
│       ├── nav/useFocusNav.ts      # Unified Gamepad + Keyboard spatial focus hook
│       ├── hud/CombatFrame.tsx     # 16:9 viewport shell: Left Sidebar | 270×360 Canvas | Right Sidebar
│       ├── hangar/                 # Hangar screen, Loadouts, Evolutions, Blueprints, Boss Practice
│       └── overlays/               # Pause, Retrofit 1-of-3 Picker (solo & simultaneous 2P), Debrief
├── tests/
│   ├── sim/
│   │   ├── determinism.test.ts     # Fixed-point math & full Sector 1 replay hash equality
│   │   ├── survivalInvariants.test.ts # 0 graze in i-frames, ≤2 hits/10s, 0 boss-stall trickle, no suicide bomb refill
│   │   ├── bossDismantle.test.ts   # 75% core armor gating, piercing safety, same-tick kill, 90s timeout
│   │   └── coopContract.test.ts    # Squadron payout, shared P, Rescue Beacon life/tier rules, double-down
│   ├── content/
│   │   └── budgets.test.ts         # Static validation: ≤+25% DPS, ≤+50% Capacitor, Retrofit filter tags
│   └── render/
│       └── readability.test.ts     # Palette collision & 2P Lv4 player-VFX ≤35% coverage check
└── src-tauri/                      # Optional Desktop wrapper (added once Web v0.1b is solid)
```

### Strict Import Boundary Law
1. **`src/sim/`** may import ONLY from `src/sim/` and `src/content/`. Zero DOM, PixiJS, React, WebAudio, or `Math.random()` / `Math.sin()` / `Date.now()` calls allowed.
2. **`src/render/`** and **`src/audio/`** are strictly read-only consumers of `WorldState` snapshots and `SimEvent[]`—never mutating simulation state.
3. **`src/ui/`** communicates with the game strictly through explicit `GameController` commands (`startSortie`, `selectRetrofit`, `equipModule`, `craftBlueprint`) and reads only immutable `HudSnapshot` / `SquadronSave` views.

---

## 3. Deterministic 60 Hz Simulation Core (`src/sim/`)

### 3.1 Fixed-Point Math & Seeded PRNG Streams
* **Fixed-Point Coordinates (`Q24.8`):** All sim positions, velocities, radii, and timers use signed 32-bit integers (`SCALE = 256`, so `270×360 px` maps to `0..69120 × 0..92160`).
  * Eliminates cross-browser/cross-CPU floating-point drift (especially in `Math.sin`/`cos`/`atan2`).
  * Hot collision checks compare integer `dx*dx + dy*dy <= rSq` (zero `Math.sqrt`).
  * Precomputed `1024`-entry integer `SIN_LUT` / `COS_LUT` and integer `fxAtan2` guarantee exact aimed bullet vectors across every machine.
* **Three Isolated PRNG Streams:**
  1. `world.simRng` — Curated wave variant picks, enemy pattern randomness.
  2. `world.lootRng` — Field Retrofit 1-of-3 offers, pickup scatter. *(Isolated so cosmetic or offer changes never perturb combat replay hashes.)*
  3. `renderer.vfxRng` — Explosion sparks, smoke trails, screen shake offsets (outside `WorldState` entirely).

### 3.2 Pre-Allocated Pools (Zero Combat GC)
Every active gameplay collection is pre-allocated at sortie initialization to eliminate mid-fight garbage collection hitches:
* **Enemy Bullets:** `2048` slots (`active`, `x, y, vx, vy`, `hitboxR`, `shape`, `isDestructibleOrdnance`, `grazedMask` [bit 0 = P1, bit 1 = P2], `beamTickCooldown`).
* **Player Shots:** `1024` slots (`owner`, `weaponId`, `x, y, vx, vy`, `damage`, `pierceLeft`, `rangeRemainingFx`, `evolutionTag`).
* **Enemies & Boss Parts:** `256` slots (`defId`, `layer: 'ground' | 'air'`, `hp`, `maxHp`, `parentBossId`, `isCore`, `rewardEligible`, `aiState`).
* **Pickups:** `512` slots (`kind: 'P' | 'medal' | 'bomb' | 'salvage' | 'fragment' | 'blueprint'`, `x, y, vx, vy`, `ttlTicks`).
* **Ground/Field Hazards:** `128` slots (Napalm scorch zones, Bomb shockwaves, Shatter defensive pulses).

### 3.3 Canonical 11-Step 60 Hz Tick Order (`src/sim/step.ts`)
Every simulation tick runs in this exact, immutable sequence:
1. **Input & Buffers:** Latch P1/P2 `TickInput`; advance 3-frame deathbomb buffer, swap-ramp timers (`15 ticks` = 0.25s), i-frame timers, and `180-tick` (3.0s) post-shatter Capacitor lockouts.
2. **Player Movement:** Apply normalized 8-way velocity (halved if `FOCUS` held), clamp to fixed `270×360` bounds, trigger Avionics Active ability if pressed off cooldown (**0 i-frames** on Dash).
3. **Sector Timeline & Scroll:** Advance current `SegmentDef` (**Fixed Set-Piece** at `1.0×` scroll vs. **Elastic Air-Transit** ramping up to `≤ 1.5×` when air wave clears); spawn enemies & supply craft; add `0.2%/s` trickle to Capacitor *only* when not in a Boss segment.
4. **Weapons & Drones:** Fire active Primary/Secondary weapons (enforcing *Shark Fire* `~151 px` / 42% screen range cap, `0.25s` swap ramp) and Wingman/Drone pods (which never intercept enemy bullets).
5. **Enemy, Boss & Projectile Motion:** Step enemy AI, boss phase state machines (enforcing `75–90s` hard boss timeout and `N`-add reward cap), Destructible Ordnance, and enemy bullets.
6. **Bombs & Deathbombs FIRST:** Resolve Bomb triggers and 3-frame Deathbombs *before* lethal hit finalization so same-tick bomb presses always save the player. Apply `1.5s` i-frames, erase standard enemy bullets, apply `Salvage EMP` (capped at `50` bullets/bomb), deal capped burst damage to bosses.
7. **Hitbox Collisions, Shield Shatter & Rescue Beacon:**
   * Check player core hitbox (`r = 2 px`) vs. enemy bullets & airborne hulls (ground/sea units skipped per Altitude Rule).
   * If shielded: `charges -= 1`, set `0.9s` i-frames (`0.5s` if chained within 5s), start `3.0s` Capacitor lockout, emit fixed `r = 36 px` zero-credit defensive bullet-clear pulse, void Sector No-Hit, halve Sortie Multiplier.
   * If unshielded: spend 1 of *that pilot's* lives → `Lv - 1` (or preserved on first Act death with Power Retention), keep Bombs unchanged, reset Chain/Multiplier. Solo: in-place respawn (`2.0s` i-frames, `0` shield charges). Co-op: drop Rescue Beacon (`4.0s` timer → `1.0s` + tier-retention if partner touches beacon; at 0 lives sit out until next Sector clear).
8. **Graze Ring (`r = 16 px`):** Skipped entirely while pilot has `iFrames > 0`. For each un-grazed bullet (`(grazedMask & pilotBit) === 0`), set bit and credit Capacitor (`2×` if `charges === 0`), Bomb-Fragment Gauge, and Sortie Multiplier (full-shield overflow → Bomb Fragments).
9. **Player Shots vs. Enemies & Multi-Part Bosses:** Resolve hits against Destructible Ordnance (for *Plasma Backdraft* / *Point-Defense*), normal enemies, boss hardpoints, and boss cores (**75% damage reduction while any hardpoint lives**, respected by piercing beams). Same-tick kill of final hardpoint + core awards **100% Full Dismantle**.
10. **Pickups & Shared Co-op Economy:** Collect `P` (advances both pilots in 2P), Medals (shared Chain `×1.0 → ×2.5`), Bombs, Salvage (Act multiplier `1.0× / 1.3× / 1.6×`), and Blueprints/Fragments. Credit Kill & Medal Capacitor evenly to both pilots in 2P.
11. **Transitions & State Hash:** Emit `SimEvent[]`; on Sector Clear trigger checkpoint save + Retrofit 1-of-3 pause; on simultaneous double-down end sortie; update `world.stateHash` (FNV-1a).

---

## 4. Rendering, Visual Budget & Procedural Art (`src/render/`)

### 4.1 Resolution, Scaling & 60–144 Hz Smoothness
* Internal playfield target: **`270×360`** (`3:4`), integer-scaled (`×2` at 720p, `×3` at 1080p, `×4` at 1440p, `×6` at 4K) with `scaleMode: 'nearest'` for razor-sharp pixel art.
* **Frame Interpolation:** Renderer stores `prevSnapshot` and `currSnapshot` and interpolates entity positions by `alpha = accumulator / (1/60)`, keeping 120/144 Hz monitors silky smooth while the simulation stays strictly deterministic at 60 Hz.

### 4.2 Enforced 9-Layer Z-Order & Palette Contract
PixiJS builds 9 explicit root `Container` layers matching `CORE_DESIGN.md §8.1`:
1. `L0_Terrain` — Parallax military tiles (clamped saturation & brightness).
2. `L1_GroundFX` — Destructible craters + dark desaturated Napalm scorch (`alpha <= 0.40`).
3. `L2_GroundUnits` — Tanks, bunkers, trains, warships, Supply Convoys.
4. `L3_AirUnits` — Air squadrons, Red Carrier Blimps, Retrofit Zeppelins, boss hulls & turrets.
5. `L4_PlayerFire` — Group-composited per pilot (flattened to a render target so overlapping plumes never stack): `≤ 70%` alpha in Solo, symmetric `≤ 40% / ≤ 40%` in Local 2P; offscreen-composed coverage test asserts **≤ 35%** playfield fill even under 2× Lv 4 *Shark Fire*.
6. `L5_ExplosionsPickups` — Multi-stage fireballs, `P` icons, Medals, Rescue Beacon, and **Destructible Ordnance** (charcoal steel + flashing ice-white/silver warhead, always above player fire).
7. `L6_EnemyBullets` — **Exclusive high-luminance magenta/violet + pure white core + crisp dark outline**, shape-coded (orb, diamond, needle), plus laser warning telegraphs.
8. `L7_PlayerHitboxes` — Glowing `4×4 px` core hitbox marker (on Focus or Always-Show) + subtle graze ring flash.
9. `L8_InWorldHUD` — On-boss turret hardpoint pip checklist, shield shatter ring, Dismantle callouts.

### 4.3 Atlas-Ready Procedural Pixel Bakery (v0.1a → Final Art)
* All renderer draw calls request sprites exclusively via `atlas.get(spriteId)` (e.g., `plane_p1`, `bullet_orb_enemy`, `flame_plume_0`, `boss_s1_turret`).
* In v0.1a, `proceduralBakery.ts` paints crisp, hand-tuned pixel grids onto offscreen canvases at startup and registers them into `SpriteAtlas`—immediately obeying the Palette Law and `270×360` scale.
* Later, dropping in Aseprite-exported `sprites.png` + `sprites.json` swaps the backing source inside `SpriteAtlas` with **zero renderer or gameplay code changes**.

---

## 5. YM2612-Inspired WebAudio FM Engine (`src/audio/`)

* **Architecture:** `AudioEngine` listens strictly to `SimEvent[]` emitted each tick and unlocks automatically on the first key/mouse/gamepad gesture.
* **4-Operator FM Synth (`fmWorklet.ts` + `fmSynth.ts`):** Same-origin WebAudio `AudioWorkletProcessor` implementing exact YM2612-style 4-operator phase modulation (with true per-sample OP1 self-feedback across `fb = 0..7` and dynamic ADSR modulation index) + 16-bit Sega PSG LFSR noise—giving genuine 16-bit Mega Drive sonic bite with zero main-thread GC churn and zero external audio assets required in v0.1a. Includes a clean click/key audio-enable fallback prompt for controller-only launches.
* **Voice Limiting & Mix Clarity:** Hard caps per SFX channel (e.g., max 1 Graze tick / 50 ms, max 3 overlapping explosions) plus a soft limiter on the master bus prevent distortion during heavy danmaku.
* **Hybrid Music Ready:** `sequencer.ts` plays compact pattern-based FM-rock loops for v0.1a; `playMusic(trackId)` also supports streaming composed `.ogg` loops seamlessly whenever custom tracks are added.

---

## 6. Input, Persistence & Browser Resilience (`src/platform/`)

### 6.1 Low-Latency Input Poller (`inputPoller.ts`)
* Polled right before each sim tick (target **≤ 2–3 frames** latency in Chrome).
* Produces a compact `TickInput` (`p1: number`, `p2: number` bitmasks for 8-way + `FIRE`, `FOCUS`, `BOMB`, `SWAP`, `ACTIVE`, `PAUSE`).
* Supports Keyboard + Gamepad or Dual Gamepads via the Web Gamepad API (`standard` mapping + configurable bindings & stick deadzone); explicitly prevents 2P-on-1-keyboard with a clear prompt.

### 6.2 Versioned Persistence (`storage.ts`)
```ts
interface StorageAdapter {
  loadSquadron(): Promise<SquadronSaveV1 | null>;
  saveSquadron(save: SquadronSaveV1): Promise<void>;
  loadCheckpoint(): Promise<RunCheckpointV1 | null>;
  /** Single atomic readwrite transaction: advances checkpoint + banks sector delta idempotently by (runId, paidThroughSector) */
  commitSectorCheckpoint(req: AtomicCheckpointCommit): Promise<void>;
  /** Single atomic readwrite transaction: settles final/abort payout + clears checkpoint idempotently by runId */
  commitSortieSettlement(req: AtomicSettlementCommit): Promise<void>;
}
```
* **Web default:** `IndexedDBStorage` (single-transaction atomic commits across `squadron_save` and `run_checkpoint`, `navigator.storage.persist()` request, multi-tab BroadcastChannel/lock guard, and visible warning banner if falling back to `MemoryStorageAdapter`).
* **Optional Desktop:** `TauriFileStorage` writing JSON to the OS app-data directory.
* **Checkpoint Policy:** Auto-saves `RunCheckpointV1` (serialized `WorldState` + seed + loadout + banked rewards) at every Sector boundary so closing or crashing a browser tab never destroys a 15-minute run. Manual mid-sector abort keeps only rewards banked at prior completed Sectors.
* **Tab-Blur Protection:** `document.visibilitychange` and `window.blur` automatically pause the simulation loop and suspend audio cleanly.

---

## 7. Phased Implementation Roadmap

### Phase 1 — **v0.1a: Core Combat Feel Slice (Solo)**
1. **Scaffold & Foundations:** Vite + TS + `pnpm` + Vitest + PixiJS v8 + React shell; `fixed.ts`, `rng.ts`, `pools.ts`, `replay.ts` + unit tests.
2. **Core Flight & Survival Loop:** 8-way + Focus movement, `270×360` 9-layer renderer + procedural pixel bakery, Combat-Charged Energy Shield + Capacitor + Shatter rules, Graze ring, Smart Bomb + 3-frame deathbomb, Lives/Respawn + automated `survivalInvariants.test.ts`.
3. **Weapons & Sector 1:** *Shark Fire* (Lv 1–4, 42% range cap) + *Spread* (or *Beam*), `P` pickups & Medals, Fixed Set-Piece + Elastic Transit timeline for **Sector 1 (*Emerald Foothills*)**, Multi-Part **Sector 1 Boss** (75% armored core + Dismantle + 90s timeout), and **1 Field Retrofit pick**.
4. **YM2612 FM Audio & Exit-Gate Verification:** FM synth SFX + Sector 1 / Boss loops; verify replay state-hash determinism, `2:30–3:15` baseline / `≤ 1:45` mastered clear times, input latency `≤ 3 frames`, and frozen-frame readability check.

### Phase 2 — **v0.1b: Squadron Hangar & Local 2P Co-op Slice**
1. **Weapon Trinity & Hangar Persistence:** Add 3rd weapon + Secondary Hardpoint toggle (`0.25s` ramp), `IndexedDBStorage`, Squadron Hangar UI (Gamepad-navigable), guaranteed Sector 1 Boss Blueprint drop, crafting & equipping **1 Horizontal Weapon Evolution** + **1 Behavioral Module**, plus `budgets.test.ts`.
2. **Local 2P Simultaneous Co-op:** Dual Gamepad / Keyboard+Gamepad input, P1 Crimson + P2 Gold/Amber, shared `P` & Kill/Medal Capacitor credit, Rescue Beacon (`4s → 1s` + tier retention), simultaneous 2P Retrofit picks, `1.8×` boss scaling, `coopContract.test.ts`, and **2× Lv 4 Shark Fire** readability verification (`≤ 35%` player VFX coverage).

### Phase 3 — **Full v1 Campaign & Optional Desktop Packaging**
* Scale Sectors 2–6 (Acts I–III), remaining 3 Airframes, full Evolution/Module/Retrofit catalog, Boss Practice, Forward Airbase Drop-In, Threat Ranks (Loop 2+), composed/expanded FM-rock OST, Aseprite art upgrades, and optional `src-tauri/` native Desktop builds.
