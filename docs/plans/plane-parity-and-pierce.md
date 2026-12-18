# Plane Parity, Weakness-Compensation Rework & Sabot Core Module Plan

> **Base SHA:** `fd985bcd12e051c985ad8728123e845bb22c1aed` (`main`, 2026-12-19)
> **Schema:** `SIM_SCHEMA_VERSION = 8` (no save, checkpoint, or replay format bump).
> **Protocol:** Follows [wave-protocol.md](../wave-protocol.md) and [verification.md](../verification.md).
> **Decisions:** Amends `D-067`, `D-075`, `D-076`, `D-077`, `D-078` in [decisions.md](../decisions.md).
> **Non-negotiable:** Zero nerfs to `PL-7 Prism Lancer` (`wpn_beam`), `ARC`/Tesla, or existing 18 System Modules.

## 1. Problem Statement & Goals

Threat 2 playtesting and a 5-agent read-only audit (270 campaigns, 84 isolated build trials, 675 geometry cases at `fd985bcd`) identified why `PL-7 Prism Lancer` clears Core Threat 2 cleanly (`8/12` matched Tesla draft, `12/12` pass S5) while `FS-2 Cyan Shrike` (`1/12`, `4/12` pass S5) and `HG-9 Torch Bulwark` (`3/12`, 5 boss deaths) fall behind:

1. **`D-076` erases Focus convergence against bosses:** `overhaulBossHitScaleBps` ([shared.ts:609](../../src/sim/systems/weapons/shared.ts)) computes `T × E₀(d) / E₁(d)` using bare unfocused `E₀(d)`, crushing concentrated volleys back down (`Choke` Lv6 at `200 px`: `744.3 → 745.65` boss DPS even when extended to `300 px`).
2. **Boss floor asymmetry:** Lancer (`1.245–1.27×`) and Wasp (`1.25×`) get `+450..+700 bps` floor per card while Shrike (`1.13–1.22×`), Torch (`1.04–1.17×`), and Fire Shark (`1.025–1.145×`) carry `0..+200 bps` cards.
3. **Threat 2 revenge asymmetry:** `trySpawnRevengeBullet` ([combat.ts:2648](../../src/sim/systems/combat.ts)) exempts `'arc'`, `'bomb'`, `'bomb_shrapnel'`, and `'ram'`, but not secondary Overhaul `'splash'`/`'burn'`/`'shockwave'` kills (Lancer `530` vs Shrike `1,688` / Fire Shark `1,730` / Torch `1,909` across S4/S5/S7/S9), and the `< 48 px` seal sits inside Shrike's `64 px` `Close Air Support` and Torch's `56 px` `Thermal Aegis`.
4. **Module × Chassis × Role asymmetry:** No module grants pierce (`weaponDamageBps: 0`). `Heavy Plating + Vector Thrusters` lets Lancer replicate Torch's 2-shield chassis (`736` speed, `448` hitbox, `+25%` Capacitor) while matching Shrike's speed with a smaller hitbox. Meanwhile `FLAK`, `BACKDRAFT`, and `ESCORT` gate Ranks I–II on enemy ordnance (only `4–37` emitters/sector), competing with `Point-Defense Drone`.
5. **Threat 0 sweep blind spot:** `humanGates.ts` defaulted to Threat 0, and `humanBots.ts` skipped Focus past `120 px` (`2.6%` Focus rate on Shrike).

## 2. Locked Owner Decisions

1. **Threat 2 revenge bullets:** Widen universal close-range seal `48 → 72 px` (`18_432 Fx`) **and** exempt secondary Overhaul kills (`'splash'`, `'burn'`, `'shockwave'`, plus orbiters & `genDepth > 0` / `isShrapnel` shots tagged `'splash'`). Primary shots (`genDepth === 0 && !isShrapnel`) still spawn revenge bullets outside `72 px`.
2. **Shrike pierce + 19th System Module:** Keep Shrike's base weapon at `pierce: 0` (grant pierce through Overhauls) and add a new **19th System Module** `sys_tac_sabot_core` (**Sabot Core**, ordinal `18`, `SYS_FLAG.SABOT_CORE = 1 << 16`, category `'tactical'`, `eligibility: 'any'`, `weaponDamageBps: 0`) granting **`+1` pierce** to primary shots across all planes (boss parts still stop pierce in `combat.ts`).
3. **Role lines (`FLAK` / `BACKDRAFT`):** Convert Ranks I–II to always-active offensive/control mechanics with ordnance-cutting (and reflection) as a bonus perk rather than the sole trigger.
4. **Full pass:** Systemic foundation + Cyan Shrike + Fire Shark + Torch Bulwark + light Volt Wasp + Threat 2 sweep harness.

## 3. Port Allocation

| Usage | `PLAYWRIGHT_PORT` | Capture `--port` |
|---|---:|---:|
| Wave 1 verification | `4871` | `4872` |
| Wave 2 verification | `4873` | `4874` |
| Final `verify:v1` & `refitTextFit` | `4875` | `4876` |

## 4. Locked Cross-Lane Contracts

### 4.1 `convergeRefBps` (`OverhaulParams` + `shared.ts`)
- Add `readonly convergeRefBps?: number;` to `OverhaulParams` in `src/content/weaponUpgrades.ts`.
- In `overhaulBossHitScaleBps`, after the fringe/D-087 clamp (so `e0, e1` are smooth), when `focused && ownedRank(mask, 0) >= 1` and the weapon's Focus Rank I card defines `convergeRefBps > 0`:
  `num = maxInt(e0, minInt(e1, scaleBps(tierTotalDmgSub(tierDef), convergeRefBps)))`
  `scale = num <= 0 || e1 <= 0 ? target : minInt(divTrunc(target * num, e1), target * maxTMult)`
- Lancer and Wasp omit `convergeRefBps` (byte-identical behavior). At point-blank where `e0 ≥ ref × full`, `e0` wins (hugging still pays strictly more).
- Target values: Shrike `Choke I` = `7_000`, Fire Shark `Dragon Core I` = `7_000`, Torch `Jet Lance I` = `8_000`.

### 4.2 Floor Parity Table (`≥ +500 bps` per card; `1_000` on Blades/Fire-Ring/Aegis)

| Plane | Family 0 (FOCUS) `floor/peak` | Family 1 (FLIGHT) `floor/peak` | Family 2 (ROLE) `floor/peak` | 5-pick range |
|---|---|---|---|---|
| **Shrike** | `500/1500`, `500/1000`, `500/2400` | `500/500`, `500/500`, `1000/1300` | `500/500`, `500/500`, `500/1000` | `1.25–1.30×` → `1.59×` (R1 peak `1.15× ≤ 1.156`) |
| **Fire Shark** | `500/900`, `500/600`, `500/3300` | `500/500`, `500/500`, `1000/1200` | `500/500`, `500/500`, `500/3400` | `1.25–1.30×` → `1.59×` |
| **Torch** | `500/500`, `500/1300`, `500/2800` | `500/500`, `500/500`, `500/3000` | `500/500`, `500/500`, `1000/1300` | `1.25–1.30×` → `1.58×` |

Lancer (`1.245–1.27× → 1.60×`) and Wasp (`1.25× → 1.57×`) are unchanged.

### 4.3 `sys_tac_sabot_core` (ordinal 18)
- `id`: `'sys_tac_sabot_core'`, `ordinal: 18` (appended to `SYSTEM_MODULE_ORDER`), `category: 'tactical'`, `name: 'Sabot Core'`, `eligibility: 'any'`, `flags: SYS_FLAG.SABOT_CORE` (`1 << 16`), `weaponDamageBps: 0`.
- Summary: `'Primary shots gain +1 pierce against stage foes (boss parts still stop shots).'`.
- Wired via `FIRE_PARAMS.extraPierce = hasSystemFlag(p, SYS_FLAG.SABOT_CORE) ? 1 : 0;` in `src/sim/systems/weapons.ts`.
- Distinct 24×24 source icon `assets/ui/refit/sources/mod_sys_tac_sabot_core.png` compiled via `tools/uiart/build_module_icons.mjs` into `mod_sys_tac_sabot_core.png` (28×28) + `mod_mini_sys_tac_sabot_core.png` (16×16) and pinned in `assets/ui/refit/modules.manifest.json`.

### 4.4 Revenge Exemption & Seal (`combat.ts` + `shared.ts`)
- `REVENGE_MIN_PLAYER_DIST_FX = 18_432` (`72 px`).
- `trySpawnRevengeBullet` exempts `'bomb' | 'bomb_shrapnel' | 'arc' | 'ram' | 'splash' | 'burn' | 'shockwave'`.
- `syncOrStepPilotOrbiters` deals damage with `'splash'`; primary `combat.ts` shot kill sets `shot.isBombShrapnel ? 'bomb_shrapnel' : (shot.isShrapnel || shot.genDepth > 0) ? 'splash' : 'shot'`.

## 5. Wave Roster & Disjoint Ownership

Implementation lanes run on `gpt-6.3-astra` (`reasoningEffort: "high"`) in isolated worktrees.

### Wave 1 — Systemic Foundation
- **W1A (Systemic combat, `convergeRefBps`, chassis):** `src/content/weaponUpgrades.ts`, `src/content/weaponPlanes.ts`, `src/sim/systems/weapons/shared.ts`, `src/sim/systems/combat.ts`, `src/sim/systems/enemies.ts`, `tests/sim/threatMechanics.test.ts`, `tests/sim/v07Balance.test.ts`, `tests/sim/survivalInvariants.test.ts`.
- **W1B (Sabot Core module #19 + icon):** `src/content/systemModules.ts`, `src/sim/systems/weapons.ts`, `src/ui/overlays/refitIcons.ts`, `assets/ui/refit/sources/mod_sys_tac_sabot_core.png`, `assets/ui/refit/mod_sys_tac_sabot_core.png`, `assets/ui/refit/mod_mini_sys_tac_sabot_core.png`, `assets/ui/refit/modules.manifest.json`, `tools/uiart/build_module_icons.mjs`, `tests/content/v07Catalog.test.ts`, `tests/ui/refitBayIcons.test.ts`, `tests/ui/refitBay.test.ts`, `tests/sim/refitModules.test.ts`, `tests/sim/refitOffer.test.ts`, `tests/platform/storageV4.test.ts`, `tests/sim/bots/humanBots.ts`.
- **W1-coord (Threat 2 sweep harness):** `scripts/balance-sweep.mjs`, `tests/sim/bots/humanGates.ts`.

### Wave 2 — Plane Reworks (after Wave 1 merges)
- **W2A (Cyan Shrike):** `src/content/overhauls/spread.ts`, `src/sim/systems/weapons/spread.ts`, `src/render/overhauls/spread.ts`, `tests/sim/overhauls/spread.test.ts`, `tests/render/overhauls/spread.test.ts`.
- **W2B (Fire Shark):** `src/content/overhauls/flamer.ts`, `src/sim/systems/weapons/flamer.ts`, `src/render/overhauls/flamer.ts`, `tests/sim/overhauls/flamer.test.ts`, `tests/render/overhauls/flamer.test.ts`.
- **W2C (Torch Bulwark):** `src/content/overhauls/flame.ts`, `src/sim/systems/weapons/flame.ts`, `src/render/overhauls/flame.ts`, `tests/sim/overhauls/flame.test.ts`, `tests/render/overhauls/flame.test.ts`.
- **W2D (Volt Wasp light touch + Refit copy + bot focus guard):** `src/content/overhauls/seeker.ts`, `src/sim/systems/weapons/seeker.ts`, `tests/sim/overhauls/seeker.test.ts`, `src/ui/overlays/refitModel.ts`, `tests/sim/bots/humanBots.ts`, `tests/sim/bots/humanBotFocus.test.ts` (if present), `tests/e2e/refitTextFit.spec.ts`.

### Wave 3 — Integration, Sweeps, 4-Agent Review & Push
- Integrator updates `v07Catalog.test.ts` `EXPECTED_BOSS_DELTAS`, `v07TtkEnvelope.test.ts` / `v07Baselines.test.ts` pins if needed, and runs a single `pnpm freeze:sim -- --write --reason "..."`.
- Run Threat 0 48-seed sweep + Threat 2 16-seed (or 12-seed + matched Tesla-draft Lancer) sweep + 6-seed `skilled` check.
- Run **4-agent comprehensive review council**: `2× claude-opus-5-5` (`effort: "xhigh"`) + `2× gpt-6.3-astra` (`reasoningEffort: "xhigh"`).
- Fix any blockers/majors, run `PLAYWRIGHT_PORT=4875 pnpm verify:v1` + `refitTextFit.spec.ts` on the exact final commit SHA, update §6 log, and push `main` to `origin`.

## 6. Integration Log

*(Updated as each wave merges.)*

| Wave | SHA | Notes |
|---|---|---|
| W0 | *pending* | Plan & `docs/decisions.md` amendments. |
