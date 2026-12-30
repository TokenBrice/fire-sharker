# System Modules #20–#23 (`Dive Planes`, `Flywheel`, `Breakaway Mounts`, `Reserve Pump`)

## 1. Goal & Source

Add the four owner-approved System Modules selected from the 2026-12-19 8-agent module ideation and blinded peer-ranking swarm (`agents/module-swarm-ranked-2026-12-19.md`):

| # | Slug | Ordinal | `SYS_FLAG` | Category | Eligibility | Icon Bezel | Schema |
|---:|---|---:|---|---|---|---|---|
| 20 | `sys_focus_dive_planes` | `19` | `1 << 17` (`DIVE_PLANES`) | `focus` | `any` | `thrusters` | 8 |
| 21 | `sys_focus_flywheel` | `20` | `1 << 18` (`FLYWHEEL`) | `focus` | `any` | `utility` | **9** |
| 22 | `sys_hull_breakaway` | `21` | `1 << 19` (`BREAKAWAY_MOUNTS`) | `hull` | `any` | `aegis` | 8 |
| 23 | `sys_warhead_reserve_pump` | `22` | `1 << 20` (`RESERVE_PUMP`) | `warhead` | `requires_bomb_bay` | `ordnance` | 8 |

Existing ordinals `0..18` remain untouched and unrenumbered (`D-067`). All four obey the compile-time safety literals (`weaponDamageBps: 0`, `grantsShieldCharge: false`, `bypassesCapacitorFloor: false`, `grantsExtraLife: false`, `erasesStandardBullets: false`). Total module count rises from `19` to `23` (`(1 << 23) - 1`).

## 2. Exact Mechanics

1. **Dive Planes (`sys_focus_dive_planes`):**
   - While physically holding `INPUT_BIT.FOCUS`, pure net vertical input (`netVert && !netHoriz`, SOCD-clean matching `overhaulCore.ts`) uses `minInt(MAX_MOVE_SPEED_FX, scaleBps(baseMove, 8_750))` (87.5% of resolved move speed including Breakaway Mounts, before Sky-Reef crosswind and Cryo chill).
   - Diagonals and pure lateral input keep normal Focus speed (`baseMove >> 1`).
   - Precedence with `Strafe Rails`: `Dive Planes` wins on pure vertical input; `Strafe Rails` wins on horizontal/mixed input (and still locks altitude on pure vertical when `Dive Planes` is not equipped).

2. **Flywheel (`sys_focus_flywheel`):**
   - Adds two serialized per-pilot integer counters on `PlayerState`: `focusPhysicalStreakTicks` and `focusCoastTicks` (default `0`, reset in `resetPilotOverhaulSectorState`, `finalizeUnshieldedDeath`, beacon redeploy, and whenever `!alive` or `!hasFlywheel`). Bumps `SIM_SCHEMA_VERSION` / `V07_SIM_SCHEMA_VERSION` from `8` to `9` (`D-092`; `REPLAY_FORMAT_VERSION` remains `4`; `storageV4` already retires `simSchemaVersion === 8` checkpoints cleanly while preserving profile, settings, high scores, and Threat badges).
   - In `stepFocusBookkeeping` (step 2b):
     - Both counters remain `0` when the pilot does not own `FLYWHEEL` or is not `Alive`.
     - While physically holding Focus (`(held[pilot] & INPUT_BIT.FOCUS) !== 0`, already masked during takeoff by `stepInputAndTimers`): `focusPhysicalStreakTicks += 1`, `focusCoastTicks = 0`, `coasting = false`.
     - When physical Focus is released with `FLYWHEEL`: if `focusPhysicalStreakTicks >= 48`, set `focusCoastTicks = 10`; set `focusPhysicalStreakTicks = 0`; if `focusCoastTicks > 0`, `coasting = true` and `focusCoastTicks -= 1`.
     - `p.focused = physicalFocus || coasting`; `p.focusHeldTicks = p.focused ? p.focusHeldTicks + 1 : 0`.
   - Repressing Focus during a coast preserves `p.focused` / `p.focusHeldTicks` continuity for weapons, clears `focusCoastTicks = 0`, and starts a fresh 48-tick physical qualification (`focusPhysicalStreakTicks = 1`).
   - **Strict weapon-only coast:** `stepPlayerMovement` (step 2, reads `held` directly) and `isPilotFocused` (`Knife-Edge`, `Tractor Focus`, reads `prevInputMask`) are untouched, so movement speed, `Strafe Rails`, `Dive Planes`, `Knife-Edge`, `Tractor Focus`, and the physical Focus hitbox pip never coast. All 5 weapon overhaul sim handlers and `src/render/overhauls/*` read `p.focused` / `p.focusHeldTicks`, so Lance heat, Dragon Breath charge, Guidance reticle, Rail tracking, and Choke seamlessly coast for 10 ticks at free move speed (still bounded by `overhaulBossHitScaleBps` / `D-076`).

3. **Breakaway Mounts (`sys_hull_breakaway`):**
   - In `stepPlayerMovement`, when `p.lastShatterTick !== TICK_NEVER`, `world.tick >= p.lastShatterTick`, and `world.tick - p.lastShatterTick < 90`: add `empty * 96 Fx` where `empty = maxInt(0, p.combatStats.maxShieldCharges - p.shieldCharges)` to `baseMove`, capped at `MAX_MOVE_SPEED_FX` (`864 Fx`) and even-quantized (`& ~1`) before Focus halving (`baseMove >> 1`).
   - Refreshes on each subsequent real shatter (does not stack); recovering a shield immediately drops its step; shatter lockout and i-frames are unchanged.
   - `lastShatterTick` is cleared to `TICK_NEVER` on `finalizeUnshieldedDeath`, co-op rescue beacon redeploy, and sector-start `SittingOut`/`Eliminated` redeploy so a redeployed pilot never inherits a stale shatter burst.
   - Note: Torch Bulwark's base speed is `640 Fx` (after Track 1 W1A), giving `640 → 736 → 832 Fx` (`320 → 368 → 416` focused).

4. **Reserve Pump (`sys_warhead_reserve_pump`):**
   - In `creditCapacitor`, when a shield is full and a non-trickle credit passes into bomb-fragment overflow for a bomb-bay chassis (`maxBombs > 0`), replace `BOMB_OVERFLOW_RATE_BPS` (`2_500`) with `p.bombs <= 0 ? 5_000 : 1_250`.
   - Sample `p.bombs` once per credit (so a single credit that crosses `0 → 1` uses `5_000 bps` for that whole credit). Preserves `Split Charges` half-charge stock semantics (`p.bombs` counts half-charges) and bay caps; `Volt Wasp` is excluded via `requires_bomb_bay`.

## 3. Art & UI Plan

- Commit 4 bespoke `24×24` binary-alpha source PNGs under `assets/ui/refit/sources/mod_<id>.png` strictly locked to `assets/palettes/units.json` + `EXTRA_PALETTE_COLORS` (zero magenta, zero semi-alpha, crisp `#0b0d1a` outlines, unmistakable silhouettes at both `28×28` and `16×16`).
- Append 4 standalone entries (ordinals `19..22`) to `MODULE_SPECS` in `tools/uiart/build_module_icons.mjs` and regenerate only the 8 new output PNGs (`mod_<id>.png`, `mod_mini_<id>.png`) and `assets/ui/refit/modules.manifest.json`. Existing 19 icons and 4 stamps remain byte-identical.
- Wire static Vite `new URL(...)` literals in `src/ui/overlays/refitIcons.ts` (23 distinct icons) and add preview assertions in `tests/ui/refitBay.test.ts` and `tests/ui/refitBayIcons.test.ts`.
- Verify `tests/content/refitCardText.test.ts` and `tests/e2e/refitTextFit.spec.ts` (solo, co-op, phones/foldables) pass with zero clipping.

## 4. Wave & Lane Ownership

- **W0 (Coordinator, direct on `main`):** Plan, `docs/decisions.md` (`D-067`, `D-080`, `D-092`), `src/content/systemModules.ts` (ordinals 19–22 + params), `src/sim/constants.ts` (`SYS_FLAG` + params twin), temporary `src/ui/overlays/refitIcons.ts` stubs (for clean `tsc` in parallel worktrees), `tests/sim/bots/humanBots.ts` priority scores.
- **W1A (`M-Art`, `gpt-6.3-astra` `high`, worktree):** 4 bespoke `24×24` sources, `tools/uiart/build_module_icons.mjs`, 8 compiled PNGs + `modules.manifest.json`, `src/ui/overlays/refitIcons.ts`, `src/ui/overlays/refitModel.ts` (only if `refitCardText` needs an override), `tests/ui/refitBayIcons.test.ts`, `tests/ui/refitBay.test.ts`, `tests/content/v07Catalog.test.ts`, `tests/platform/storageV4.test.ts`.
- **W1B (`M-Sim`, `gpt-6.3-astra` `high`, worktree):** `SIM_SCHEMA_VERSION` / `V07_SIM_SCHEMA_VERSION` `8 → 9` (`src/sim/constants.ts`, `src/content/v07SimTypes.ts`), `src/sim/state/world.ts`, `src/sim/systems/{overhaulCore,movement,capacitor,combat}.ts`, `src/sim/step.ts`, `tests/sim/refitModules.test.ts`, `tests/sim/refitOffer.test.ts` (23 modules + recursive `k ≤ 6, actives ≤ 1` exhaustive subset sweep), `tests/sim/refitBuildcraft.test.ts`, and all schema-8 test pins (`refitCore`, `campaignClear`, `classicCampaignLive`, `determinism`, `statePools`, `v07Freeze`, `replay`, `toaplanEngine`, `v07LegacyFixtures`).
- **W2 (Integrator + Review + Push):** Merge W1A + W1B, visually inspect all 8 new PNGs, verify `git diff --stat -- assets/` touches only the 12 new PNGs + `modules.manifest.json`, run `build_module_icons.mjs --check`, run single `pnpm freeze:sim -- --write`, run `1× claude-opus-5-5` `xhigh` + `1× gpt-6.3-astra` `xhigh` read-only review, fix any blockers/majors, run `PLAYWRIGHT_PORT=4877 pnpm verify:v1` + `refitTextFit.spec.ts` on the exact commit, push `origin/main`, and check CI.

## 5. Integration Log

| Wave | Commit | Notes |
|---|---|---|
| W0 | `75c739c2` | Plan, decisions (`D-067`, `D-080`, `D-092`), module catalog contract (ordinals 19–22), `SYS_FLAG`/`SYSTEM_MODULE_PARAMS` twins, compiling `refitIcons` stubs, and `humanBots` weights. |
| W1A (`M-Art`) | `44006c1f` | 4 bespoke `24×24` sources, `28×28` + `16×16` outputs (4 distinct bezels), `modules.manifest.json`, `build_module_icons.mjs`, `refitIcons.ts`, and `refitBayIcons`/`refitBay`/`v07Catalog`/`storageV4` tests. Zero byte drift on existing 19 icons & 4 stamps; all 8 outputs visually verified. |
| W1B (`M-Sim`) | `48022df9` | `SIM_SCHEMA_VERSION` `8 → 9`, `focusPhysicalStreakTicks`/`focusCoastTicks`, all 4 mechanics (`Dive Planes`, `Flywheel`, `Breakaway Mounts`, `Reserve Pump`), death/redeploy `lastShatterTick` + Flywheel resets, recursive exhaustive sweep of all 442,725 legal module subsets (`refitOffer` 533 ms), and all schema-9 test pins. |
| W2-int | `7f2c9baf` | Single `pnpm freeze:sim --write` (`CONTENT_HASH = 723_778_459`, 20 goldens re-pinned for schema 9 + 2 zero-valued Flywheel fields), `v07Freeze` comment, and `storageV4.ts:1140` schema comment update. `verify:v1` + `refitTextFit.spec.ts` passed (`193/193`, `4,248/4,248`). |
| W2-fix | *this commit* | Addressed all 7 minors from the 2-agent X-High review council (`Opus` `approve`, `Astra` `warning`, 0 blockers/majors): `PilotRenderHint.focused` so Dragon Core keeps its max-width ribbon during Flywheel coast at Lv 1–5 (+ regression test), unconditional `focused`/`focusHeldTicks` reset in `finalizeUnshieldedDeath` (+ non-Flywheel death reset test), `humanBots.ts` dodge predictor mirroring Breakaway Mounts + Dive Planes + Strafe Rails precedence, `D-080` kept active/amended, `D-092` explicit death/redeploy reset note, stale comments (`storageV4.ts`, `behavior.ts`, `refitOffer.ts`), and `CORE_DESIGN.md` §4.4 updated to 23 modules (pools 19/22/23). |
