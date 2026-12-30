# Roster v2 — Swivel/Trailing Wing-Pods (`VX-5 Volt Wasp`) + Kinetic Chakram (`KX-6 Cobalt Glaive`)

- **Branch:** `feat/roster-v2-pods-chakram`
- **Base SHA:** `bb4056c6688d17ef175d2d1ae1485b8c88e45f72`
- **Integration Worktree:** `/home/ahirice/Documents/git/fire-sharker-roster-v2`
- **Parallel-Session Boundary (HARD):** Do **NOT** edit `src/content/sectors/**`, `src/content/classic/**`, or stage tile/landmark packs (`assets/tiles/**`, `assets/maps/**`, `assets/sprites/*-landmarks/**`). `CONTENT_HASH` / golden hashes (`tests/sim/v07Freeze.test.ts`, `tests/sim/determinism.test.ts`) will be cleanly re-frozen via `pnpm freeze:sim` on our branch and reconciled on merge.
- **Approved Owner Decisions (2026-12-24):**
  1. **Zero passive full-screen auto-homing** across the entire roster.
  2. **Option 1 — Narrow D-023 amendment for `wpn_seeker`:** Base weapons emit identical volleys, cadence, count, and stationary DPS whether focused or unfocused; `wpn_seeker`'s trailing Wing-Pods freeze their relative offset `(dx, dy)` and swivel angle while Focus is held so pilots can micro-dodge without collapsing a sculpted formation. `0 FOCUS` Overhauls add active formation geometry shifts.
  3. **6th Aircraft:** `KX-6 Cobalt Glaive` (`weaponId: 'wpn_chakram'`, `shortKey: 'chakram'`, weapon `Kinetic Chakram`, palette Electric Cobalt-Steel `#2664d8 → #5ca4ff → #eaf6ff` / `H ~215°`, chassis rule `kinetic_catch` "Kinetic Catch").
  4. **Art Pipeline:** Track S `.pm` exact silhouettes + Nano Banana metallic polish snapped strictly to `assets/palettes/units.json` (matching the existing 5 NB3-polished aircraft).
  5. **Execution & Review Roster:** `gemini-4-neon` (`thought_level: high`) for execution seats; dual-reviewer council `gpt-6.3-astra` (`reasoningEffort: high`) + `claude-opus-5-6` (`effort: high`) for Review 1 (Sim/Balance) and Review 2 (Art/Render/Audio/UI/E2E).

---

## 1. Aircraft & Base Weapon Specifications

### 1.1 Roster Delta (5 → 6 Aircraft)

| Plane | `WeaponId` | `shortKey` | Pillar | Logical / Drawn | Hitbox | Move / Focus (`Fx/t`) | Graze | Bombs | Shields | Cap Rate | Chassis Rule |
|---|---|---|---|---|---:|---:|---:|---|---:|---:|---|
| **VX-5 Volt Wasp** *(reworked)* | `wpn_seeker` *(preserved)* | `seeker` | Graze / Dodger (`graze_dodger`) | `16×16` / `29×29` | **1.50 px** (`384`) | `704 / 352` | **20 px** (`5_120`) | **0 / 0** | 1 | 0% | `no_bomb_bay` *(unchanged)* |
| **KX-6 Cobalt Glaive** *(new)* | `wpn_chakram` | `chakram` | Tempo / Catcher (`tempo_catcher`) | `22×20` / `32×30` | **1.75 px** (`448`) | **`752 / 376`** | **18 px** (`4_608`) | 1 / 2 | 1 | 0% | **`kinetic_catch`** *(new)* |

- **`kinetic_catch` ("Kinetic Catch"):** Catching a returning chakram within `18 px` (`4_608 Fx`) of your hull pays **`+1%` Capacitor** (`CHAKRAM_CATCH_CAP_RAW = 6_000`, rate-limited to once per `12t` per pilot via `CHAKRAM_CATCH_COOLDOWN_TICKS = 12`, routed through `creditCapacitor` normal i-frame / lockout / Graze-Battery gates per D-049) + **`+250` Score** (`CHAKRAM_CATCH_SCORE = 250`), and grants a **`60t` (`1.0 s`) `+20%` outbound throw-speed surge** (`CHAKRAM_CATCH_SPEED_BPS = 12_000`) so subsequent throws cycle faster without altering emitted DPS budgets.
- **Canonical Flight Deck order (`WEAPON_PLANE_ORDER`):** `['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame', 'wpn_chakram']`.
- **Silhouette contract:** `KX-6 Cobalt Glaive` uses a forked twin-prong catamaran crescent wing with an open central chakram bay (`size2x: [44, 40]`, `halfSpanPx: 11`), ensuring unique `planeMiniSilhouette` dimensions and pairwise aligned silhouette IoU `≤ 0.66`, AABB IoU `≤ 0.70` across all 15 plane pairs.

### 1.2 Base Weapon Lv 1–6 Tables (`u_w = 0.31` ballistic for both)

#### `wpn_seeker` — **Volt Wing-Pods** (0% falloff, `360 px` reach, `cd = 5t` Lv 1–4 / `cd = 4t` Lv 5–6)
- **Pod count by level:** Lv 1: 1 pod · Lv 2: 2 pods · Lv 3: 3 pods · Lv 4–6: 4 pods (Lv 5–6 pods fire twin staggered bolts; Lv 6 pod bolts pierce `1`).
- **Trail ring buffer (`PlayerState`):** 16 samples spaced at `4 px` (`1_024 Fx`) of actual movement (`podTrailX[16]`, `podTrailY[16]`, `podTrailHead`, `podTrailResidualFx`). Pods `0..3` sample lags `3, 6, 9, 12` (`12, 24, 36, 48 px` along path; initialized straight aft at `(p.x, p.y + (k+1)*3_072)` so stationary volleys fire dead-center).
- **Swivel & Focus lock:** Unfocused, pods counter-swivel by `-steerBps` up to `±16°` (`±46 Angle1024`). Holding Focus on base Wasp freezes each pod's relative offset `(podPosX[k] - p.x, podPosY[k] - p.y)` and `podAimAng[k]`, carrying the sculpted formation cleanly while micro-dodging.
- **Emitted DPS (`HP/s`):**
  - Lv 1 (`cd = 5`, 12 Hz): Hull twin `2 × 550` (`shotClass: 1`, `±6 px`, `speed: 2_560`) + 1 Pod (`1 × 600`, `shotClass: 2`, `speed: 2_304`) = **`204.0 HP/s`**
  - Lv 2 (`cd = 5`, 12 Hz): Hull twin `2 × 675` + 2 Pods (`2 × 675`) = **`324.0 HP/s`**
  - Lv 3 (`cd = 5`, 12 Hz): Hull twin `2 × 750` + 3 Pods (`3 × 800`) = **`468.0 HP/s`**
  - Lv 4 (`cd = 5`, 12 Hz): Hull twin `2 × 850` + 4 Pods (`4 × 900`) = **`636.0 HP/s`**
  - Lv 5 (`cd = 4`, 15 Hz): Hull twin `2 × 860` + 4 Twin-Bolt Pods (`8 × 510`) = **`870.0 HP/s`**
  - Lv 6 (`cd = 4`, 15 Hz): Hull twin `2 × 1_000` + 4 Twin-Lance Pods (`8 × 725`, `pierce: 1`) = **`1,170.0 HP/s`**

#### `wpn_chakram` — **Kinetic Chakram** (0% falloff, `cd = 12t` Lv 1–2 / `cd = 10t` Lv 3–6)
- **Two-phase boomerang flight (`returnPhase: 0 → 1 → 2`):**
  - **Outbound (`0`):** Launches at `11 px/t` (`2_816 Fx/t`, `+20%` during Kinetic Catch surge), pierces all non-boss enemies (`pierce: 99`). Reaches apex at `230 / 245 / 260 / 270 / 280 / 290 px` (or top border `y ≤ 12 px`, or immediately upon striking a boss part / closed shutter / shot-blocker).
  - **Apex hover (`1`):** Brief `3t` saw-bite deceleration (`21t` with `Apex Saw`), clears `hitUids` once at transition to Return so every enemy/boss part can be sliced cleanly once outbound and once on return.
  - **Return (`2`):** Accelerates smoothly back toward the **pilot's current `(p.x, p.y)`** (zero enemy-homing; bounded turn rate `36 Angle1024/t` creates steerable curved boomerang sweeps). Entering within `18 px` of the pilot (after `≥ 8t` of return or rebound) catches the disc and fires `kinetic_catch`.
- **Damage split:** `45%` of `emitter.damageSub` on outbound (`returnPhase === 0`) and `55%` on return (`returnPhase >= 1`), summing to `100%` of `emitter.damageSub` on an out-and-back hit.
- **Emitted DPS (`HP/s`):**
  - Lv 1 (`cd = 12`, 5 Hz): 1 Core (`4_200`, `r = 7 px`, `230 px`) = **`210.0 HP/s`**
  - Lv 2 (`cd = 12`, 5 Hz): 2 Twin (`2 × 3_300`, `±10 px`, `r = 7 px`, `245 px`) = **`330.0 HP/s`**
  - Lv 3 (`cd = 10`, 6 Hz): 1 Heavy Core (`3_600`, `r = 9 px`) + 2 Flanks (`2 × 2_200`, `±12°`, `r = 6 px`, `260 px`) = **`480.0 HP/s`**
  - Lv 4 (`cd = 10`, 6 Hz): 2 Heavy Twin (`2 × 3_200`, `±8 px`, `r = 9 px`) + 2 Flanks (`2 × 2_300`, `±16°`, `r = 7 px`, `270 px`) = **`660.0 HP/s`**
  - Lv 5 (`cd = 10`, 6 Hz): 1 Apex Core (`4_600`, `r = 10 px`) + 2 Inner (`2 × 3_000`, `±10°`, `r = 8 px`) + 2 Outer (`2 × 2_200`, `±22°`, `r = 7 px`, `280 px`) = **`900.0 HP/s`**
  - Lv 6 (`cd = 10`, 6 Hz): 2 Apex Twin (`2 × 4_500`, `±9 px`, `r = 10 px`) + 2 Inner (`2 × 3_200`, `±12°`, `r = 8 px`) + 2 Outer (`2 × 2_500`, `±24°`, `r = 7 px`, `290 px`) = **`1,224.0 HP/s`**

---

## 2. Overhaul Catalog (18 Cards: 9 Reworked Wasp + 9 New Chakram)

All 18 cards declare `bossFloorDeltaBps = 500` (all 24 new/reworked end builds floor at `1.25×` and peak inside `1.40×–1.59×`, inside `[1.00×, 1.60×]` per D-076/D-077), contain zero retired vocabulary, and satisfy `tests/content/refitCardText.test.ts` pixel-width limits in Solo and 2P.

- **VX-5 Volt Wasp (`wpn_seeker`, ceiling `16_000 bps`):**
  - `seeker_vector` (`0 FOCUS` `VECTOR`): `wu_seeker_vector_1` **Pincer Lock** (`+500/+1_500`, `convergeRefBps: 7_500`), `wu_seeker_vector_2` **Crossfire Lattice** (`+500/+1_000`), `wu_seeker_vector_3` **Focus Array** (`+500/+2_200`).
  - `seeker_whip` (`1 FLIGHT` `WHIP`): `wu_seeker_whip_1` **Pendulum Whip** (`+500/+500`), `wu_seeker_whip_2` **Brake Snap** (`+500/+500`), `wu_seeker_whip_3` **Volt Overdrive** (`+500/+2_000`).
  - `seeker_escort` (`2 ROLE` `ESCORT`): `wu_seeker_escort_1` **Pod Cutters** (`+500/+500`), `wu_seeker_escort_2` **Static Screen** (`+500/+500`, slow `5_500 bps`), `wu_seeker_escort_3` **Wingmate Link** (`+500/+500`, `primitive: 'orbit'`, solo cage slow `4_500 bps`).
- **KX-6 Cobalt Glaive (`wpn_chakram`, ceiling `16_000 bps`):**
  - `chakram_sawlance` (`0 FOCUS` `SAWLANCE`): `wu_chakram_sawlance_1` **Return Lance** (`+500/+1_500`, `convergeRefBps: 7_500`), `wu_chakram_sawlance_2` **Apex Saw** (`+500/+1_000`), `wu_chakram_sawlance_3` **Glaive Guillotine** (`+500/+2_100`).
  - `chakram_slingshot` (`1 FLIGHT` `SLINGSHOT`): `wu_chakram_slingshot_1` **Curve Pull** (`+500/+500`), `wu_chakram_slingshot_2` **Catch Chain** (`+500/+800`), `wu_chakram_slingshot_3` **Ricochet Slingshot** (`+500/+1_700`).
  - `chakram_aegis` (`2 ROLE` `AEGIS`): `wu_chakram_aegis_1` **Blade Parry** (`+500/+500`), `wu_chakram_aegis_2` **Slipstream Wake** (`+500/+500`, `primitive: 'anchor'`, slow `5_000 bps`), `wu_chakram_aegis_3` **Wingmate Relay** (`+500/+500`, `primitive: 'orbit'`).

---

## 3. Sim Schema v10 & Persistence

- Bump `SIM_SCHEMA_VERSION` (`src/sim/constants.ts`) and `V07_SIM_SCHEMA_VERSION` (`src/content/v07SimTypes.ts`) from **`9 → 10`**, keeping `REPLAY_FORMAT_VERSION = 4` (`ReplayFileV4`).
- `PlayerState` additions (zero-GC fixed-length arrays, schema-hashed): `podTrailX[16]`, `podTrailY[16]`, `podTrailHead`, `podTrailResidualFx`, `podPosX[4]`, `podPosY[4]`, `podAimAng[4]`.
- `PlayerShotSlot` additions: `returnPhase` (`0..2`), `apexTicks` (`0+`).
- `storageV4`: preserve all `ProfileSaveV4` fields losslessly (missing `wpn_chakram` key in `maxThreatClearedByPlane` defaults to `0`), expand Threat grid `30 → 36`, cleanly retire v9 mid-run checkpoints.

---

## 4. Wave Schedule, Ownership & Shared Files

| Wave | Seat(s) | Model | Owned Paths | Read-Only / Integrator-Merged |
|---|---|---|---|---|
| **Wave 1** | `W1-Spine` | `gemini-4-neon` (high) | `src/content/{types,v07SimTypes,weaponPlanes,weapons,weaponUpgrades,doctrineKits,planeHulls,profileAccess,saveTypes,strings.en,bosses/coreS10,overhauls/seeker,overhauls/chakram}.ts`, `src/sim/{constants,state/world,state/pools,systems/refitOffer,systems/capacitor,systems/combat,systems/enemies,systems/boss,systems/weapons/behavior,systems/weapons/shared,systems/weapons/index}.ts`, `src/platform/storageV4.ts`, `scripts/{balance-sweep,sim-probe}.mjs`, minimal compile stubs in `render/audio/ui` so `tsc` stays green | `src/content/sectors/**`, `src/content/classic/**` (FORBIDDEN) |
| **Wave 2** *(parallel)* | `W2A-Wasp` | `gemini-4-neon` (high) | `src/sim/systems/weapons/seeker.ts`, `tests/sim/overhauls/seeker.test.ts` | Integrator updates `tests/content/{v07Catalog,budgets,v07TtkEnvelope}.test.ts`, `tests/sim/v07Balance.test.ts` |
| | `W2B-Chakram` | `gemini-4-neon` (high) | `src/sim/systems/weapons/chakram.ts`, `tests/sim/overhauls/chakram.test.ts` | Shared sim files read-only |
| **Review 1** *(parallel)* | `R1-Astra` + `R1-Opus` | `gpt-6.3-astra` (high) + `claude-opus-5-6` (high) | Read-only audit of Wave 1 + Wave 2 (determinism, zero-GC, D-023/D-049/D-069/D-070/D-071/D-076/D-077, storageV4 migration, TTK & 72-build balance) | — |
| **Wave 3** *(parallel)* | `W3A-Art` | `gemini-4-neon` (high) + `image-generator` | `tools/pixelmask/v7-planes-jets/**`, `assets/sprites/v7-planes-jets/**`, `tools/artgen/planes/build_nb3_planes.mjs`, `tools/uiart/{build_plane_portraits,build_title_art,build_wing_plaques,build_overhaul_icons}.mjs`, `assets/ui/{portraits,title/planes,refit,wing-plaque-wpn_chakram.png,wing-plaques.manifest.json}` | Never touch stage tiles/landmarks |
| | `W3B-RenderAudio` | `gemini-4-neon` (high) | `src/render/{palette,v8BeamSeeker,v8OverhaulFx,overhaulVisuals,renderer,vfx,shaders/atmosphereLightFilter,sprites/bakery/v8Fx,sprites/bakery/weaponPlanes,sprites/v7PlanesJets,sprites/v8PlaneRigs,overhauls/seeker,overhauls/chakram,overhauls/index}.ts`, `src/audio/{types,patches,sfx}.ts`, owning render/audio tests | Read-only sim/content/ui |
| | `W3C-UI` | `gemini-4-neon` (high) | `src/ui/{format,overlays/WeaponSelectOverlay,overlays/V8TitleStage,overlays/refitIcons,hud/V8WingCabinet,viz/patternModel,viz/ShotPatternPreview,viz/overhauls/seeker,viz/overhauls/chakram,viz/overhauls/index,styles/tokens,styles/arcade,styles/v8cabinet}.*`, owning UI tests | Read-only sim/render/assets |
| **Review 2** *(parallel)* | `R2-Astra` + `R2-Opus` | `gpt-6.3-astra` (high) + `claude-opus-5-6` (high) | Read-only audit of Wave 3 (D-004 1280×720 6-card layout, D-044 coverage, D-048 palette/CVD, D-059 P2 livery, D-065 VRAM, retired-word ban, audio voice caps) | — |
| **Wave 4** | Integrator | Coordinator | `pnpm balance:sweep` (T0 & T2 parity), `pnpm freeze:art -- --pack v7-planes-jets --write`, `pnpm freeze:sim -- --write --reason "..."`, `docs/decisions.md` (amend D-018/D-023/D-030/D-057/D-076–D-078/D-093 + add D-097), `CORE_DESIGN.md` | — |
| **Wave 5** | Integrator | Coordinator | `PLAYWRIGHT_PORT=4215 pnpm verify:v1`, `PLAYWRIGHT_PORT=4215 pnpm exec playwright test tests/e2e/v07.spec.ts tests/e2e/v08.spec.ts --project=chromium`, `pnpm build && PLAYWRIGHT_PORT=4216 pnpm gfx:capture` visual inspection | — |

---

## 5. Integration & Verification Log

- **Branch / Base:** `feat/roster-v2-pods-chakram` branched from `main` at `bb4056c6688d17ef175d2d1ae1485b8c88e45f72` in isolated worktree `/home/ahirice/Documents/git/fire-sharker-roster-v2`. Zero forbidden paths (`src/content/sectors/**`, `src/content/classic/**`, `assets/tiles/**`, `assets/maps/**`, `assets/sprites/*-landmarks/**`) modified across the entire branch.
- **Wave 1 (`da870846`):** Schema v10 (`SIM_SCHEMA_VERSION = 10`, `REPLAY_FORMAT_VERSION = 4`), Q24.8 pod trail ring buffer (`podTrailX/Y[16]`, `podPosX/Y[4]`, `podAimAng[4]`), Chakram `returnPhase`/`apexTicks`, lossless `ProfileSaveV4` 5→6 migration (`wpn_chakram: 0` default, v9 checkpoints retired), 6-plane content tables (54 Overhauls, 18 Doctrine Kits, 15 plane-hull pairs `aabbIoU <= 0.657`, S10 mirror shots).
- **Wave 2 (`7a693b18`):** Implemented `wpn_seeker` (Volt Wing-Pods, 9 Overhauls across `VECTOR / WHIP / ESCORT`) and `wpn_chakram` (Kinetic Chakram, 9 Overhauls across `SAWLANCE / SLINGSHOT / AEGIS`), plus dedicated test suites (`tests/sim/overhauls/{seeker,chakram}.test.ts`) and 6-plane balance/TTK gates (72/72 legal end builds in `[1.00×, 1.60×]`, 114/114 live T0 boss fights with 0 timeouts, 1,248/1,248 analytic TTK cells).
- **Review 1 Council (`6a77c369`):** Dual read-only review (`gpt-6.3-astra` high + `claude-opus-5-6` high). All 4 blockers, 6 majors, and 6 minors remediated and regression-tested (unconditional per-pilot Lattice shred reset across in-place `restoreWorldState`, symmetric focal Lattice + locked-formation calibration `<= 1.60×`, `deflectOutboundChakram` across all 5 cover-deflection sites + returning-disc wall stop, final outbound segment resolved before apex hover, discrete integer near-wall bounce calibration, non-consuming `Wingmate Relay` with per-recipient 12t payout cooldown + Alive gate + 8t return gate, physical vanguard forward `Brake Snap`, `Saw Lance` kit copy).
- **Wave 3 (`fba9a066`):** Committed `KX-6 Cobalt Glaive` 1× jet pack (`assets/sprites/v7-planes-jets/`, 56 sprites, 0-px P1/P2 alpha parity), P1/P2 Flight Deck portraits, title extracts, wing plaque, and 18 new Overhaul icons (54 active icons; 9 legacy seeker icons removed); full Volt Wing-Pods & Kinetic Chakram live VFX, overlays, CVD-safe Cobalt palette (`ΔE >= 13.6`), FM/PSG SFX, 6-column `1280×720` Flight Deck + 36-badge Threat grid, and live Overhaul previews.
- **Review 2 Council (`ad25230e`):** Dual read-only review (`gpt-6.3-astra` high + `claude-opus-5-6` high; 0 blockers, 6 majors, 8 minors). All 14 findings remediated and verified (per-pod world-Y slim projection fit, olive-gunmetal pod hub shades passing OKLab `ΔE >= 12` in all 5 vision paths, paired `glaive_guillotine` + `player_shot_fired` `<= 3`-voice cap, `prevX/prevY` Chakram apex interpolation, Phantom Echo Focus Array/Lattice parity, focused-only Apex Saw ring, hoisted zero-GC style objects, measured Glaive nose X centers, cumulative Rank I Overhaul preview preservation, accurate Chakram 11 px/t outbound / 12.65 px/t Return Lance preview speeds, mixed FOCUS+FLIGHT alternating windows, 2-art-px `.has-p1.has-p2` shared card ring, readable `.fs-spp-lv.is-max` badge).
- **Wave 4 (Balance Sweep, Art/Sim Re-Freezes & Docs):**
  - Initial 12-seed `balance:sweep` flagged Wasp S2 wave leakage (`5/12` Core T0) and Glaive boss speed (`32.1 s` Core T0 vs `39.6–42.8 s`) + empty-air catch farming.
  - Tuned Wasp to native pierce 1–2, 4 px bolts, ±25° base swivel, `240/384/540/720/930/1,200 HP/s`; tuned Glaive to `180/280/414/576/780/1,056 HP/s` (multiples of 100 for exact 45/55 integer splits) and gated `kinetic_catch` Score/Capacitor on combat-contact discs (preserving +20% throw-speed surge on all catches).
  - Tuned 12-seed `average`-bot `balance:sweep` parity:
    - **Core T0:** Torch `12/12` (`39.8 s`), Fire Shark `11/12` (`39.6 s`), **Glaive `11/12` (`37.6 s`)**, Shrike `11/12` (`42.8 s`), Lancer `9/12` (`40.3 s`), **Wasp `9/12` (`35.0 s`)**.
    - **Classic T0:** Torch/Shark/Lancer/Shrike `12/12` (`31.1–35.5 s`), **Glaive `12/12` (`30.7 s`)**, **Wasp `12/12` (`26.5 s`)**.
    - **Core T2:** Torch `11/12` (`45.5 s`), **Glaive `7/12` (`43.8 s`)**, Fire Shark/Lancer/Shrike `5/12` (`44.8–48.9 s`), **Wasp `2/12` (`40.3 s`)**.
    - **Classic T2:** Torch/Shark/Lancer `12/12` (`35.3–40.0 s`), **Glaive `12/12` (`34.4 s`)**, Shrike `11/12` (`38.1 s`), **Wasp `11/12` (`30.0 s`)**.
  - Re-froze `v7-planes-jets` (`pnpm freeze:art -- --pack v7-planes-jets --write`; `manifest.json` `d24b4034...`, `sheet.png` `8c8c96c7...`) and sim pins (`pnpm freeze:sim -- --write`; reconciled with `main` Spawn Separation `1ee7193f` at `CONTENT_HASH = 429_718_376` + all 20 golden hashes).
  - Updated `docs/decisions.md` (amended D-018, D-023, D-030, D-057, D-077, D-093; added `D-097`) and `CORE_DESIGN.md`.
