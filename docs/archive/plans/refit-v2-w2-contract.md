# Refit v2 — Wave 2 weapon-seat contract

> Archived after Wave 2 landed at `5b92e899`. See the [current weapon interfaces](../../../src/sim/systems/weapons/behavior.ts) for live contracts.

What W1 (Seat F1b) froze for the five W2 weapon seats. Plan: [refit-v2.md](refit-v2.md) §4 and §6. In W2,
`src/sim/systems/weapons/shared.ts`, `behavior.ts`, `src/sim/state/*` and `combat.ts` are **frozen for weapon seats**.
List any extra need in your handoff.

## Your files

| Path | Holds |
| --- | --- |
| `src/content/overhauls/<weapon>.ts` | The `FAMILY_SEEDS` rows for your 3 families × 3 ranks. Each family carries `kind: 'focus'\|'flight'\|'role'` in the order 0 FOCUS, 1 FLIGHT, 2 ROLE |
| `src/sim/systems/weapons/<weapon>.ts` | The live `<X>_BEHAVIOR` handler. The old card code stays below it as `LEGACY_<X>_BEHAVIOR` (reference only; delete it once you replace it) |
| `src/render/overhauls/<weapon>.ts` | `draw<X>Overhauls(frame)` |
| `src/ui/viz/overhauls/<weapon>.ts` | `modeledMask(mask)` for the Refit Bay preview |
| `tests/sim/overhauls/<weapon>.test.ts` | Your card tests |

The live handler is currently `createBaseWeaponBehavior(bareExpectation)`, which fires the bare tier for every mask.
Replace it with your own handler. You may spread the base handler and override only the hooks you need.

## Per-pilot registers — `p.overhaulRegs`

- Eight integer slots (`OVERHAUL_REG_COUNT`), weapon-owned and zeroed by `resetPilotOverhaulSectorState` on each
  sector start. They survive across volleys and ticks.
- Document your map at the top of your weapon file, e.g. `// regs: 0 = charge ticks, 1 = node count, 2..3 = node A x/y`.
- Store integers only (Fx, bps, ticks, uids). Never store booleans as anything except 0/1. Do not read another
  weapon's registers. A pilot flies one weapon, so slots never collide.
- Use them for state that needs no pool slot. Use shots (`spawnShotAt`, anchors, orbiters) for anything that hits.

## Pilot view (read-only plumbing, set once per tick after movement)

- `p.focused`: FOCUS held this tick while Alive.
- `p.focusHeldTicks`: consecutive focused ticks (0 when released).
- `p.stillTicks`: consecutive Alive ticks with no movement.
- `p.moveDirX`: −1, 0 or 1.
- `p.steerBps`: −10_000..10_000. It eases by 800 per tick toward ±10_000 while strafing unfocused, and toward 0 otherwise.
- `shot.firedFocused`: the owner's `focused` state at spawn. Use it for focus-dependent hit logic, not `p.focused`.

## Handler hooks (`WeaponBehaviorHandler`, behavior.ts)

| Hook | When / rule |
| --- | --- |
| `planVolley(tables, p, tierDef, volley)` | Pure. Start with `resetOverhaulVolley` + `resolveVolleyRanks(volley, mask)` (`rank0..2` = FOCUS/FLIGHT/ROLE rank) |
| `fire(ctx, p, tierDef, params, volley)` | Spawns the volley and increments `p.volleyCounter`. Read `p.focused` here to branch focused vs unfocused fire |
| `onShotHit` / `onShotKill` | Primary hit, and first lethal hit on a non-boss |
| `onFuseTrigger` → `boolean` | Fuse payload. Return true to keep the primary flying |
| `onAnchorPulse`, `stepOrbiters` | Anchor pulse; single orbiter owner (call `syncOrStepPilotOrbiters` exactly once) |
| `stepPilot(ctx, p)` | **New.** Once per tick per active pilot, after shots move and before orbiters, enemy motion and enemy bullets. Charge counters, slow-field producers and planted nodes go here |
| `onGraze(ctx, p, b)` | **New (integrator).** Pilot `p` just grazed enemy bullet `b` (after the graze was paid; once per bullet per pilot). `b.sourceEnemyUid` is the shooter (−1 = none) |
| `onBomb(ctx, p, xFx, yFx)` | **New (integrator).** Pilot `p` just detonated a bomb centred at (`xFx`, `yFx`) |
| `hitDamageSub(ctx, p, shot, e, dmg)` → `number` | **New.** Runs after range falloff and before armor, calibration and the boss rail. Return `dmg` unchanged when no card applies |
| `bossVolleyExpectation(tables, tierDef, level, mask, geo, focused)` | See Calibration below |

## Context helpers (`V07ShotEmitterContext`, live and standalone)

Both `getLiveOverhaulContext` (combat.ts) and `getOverhaulContext` (shared.ts) implement them identically.

| Helper | Semantics |
| --- | --- |
| `ctx.jamEnemy(p, e, ticks, scaleBps)` → `bool` | Attack timers run at `scaleBps` (0 frozen, 5_000 half). Refresh keeps the later expiry and the lowest scale. Boss parts and mini-bosses get 37.5% of the duration, are not extended and are immune 120 ticks after. Cores: always false |
| `ctx.markEnemy(p, e, ticks)` / `ctx.isMarkedBy(p, e)` | Per-pilot MARK; the later expiry wins. Render draws the reticle for local pilots |
| `ctx.reflectOrdnance(p, b, dmg)` → `shot\|null` | Cuts ordnance `b` and returns a non-boss child (`genDepth` max, `isShrapnel`) that flies back at its launcher, or straight up if the launcher is gone. Null for standard bullets |
| `ctx.damageSegment(p, x0,y0,x1,y1, halfW, dmg, flags)` → hits | One hit per enemy along the line. `SEGMENT_FLAG` values: AIR 1, GROUND 2, ORDNANCE 4 (cuts ordnance, not counted), BOSS_PARTS 8 (through the boss rail) |
| `ctx.findEnemyNear(x, y, r, includeBossParts)` | Nearest live on-screen target. `r = 0` means anywhere |
| `ctx.nearestOrdnanceToAnyPilot(r)` | Nearest destructible ordnance within `r` of either Alive pilot |
| `pushSlowField(world, kind, x0,y0,x1,y1, r, scaleBps, pilot)` (overhaulCore) | Call it from `stepPilot` every tick, because fields are cleared each tick. Kind is `SLOW_FIELD_KIND.CIRCLE`/`SEGMENT`. The scale floor is 4_000. There are 8 slots; a 9th push returns false. Beams are never slowed |
| `spawnOrbiter` + `shot.orbitCenterPilot` | `ORBIT_CENTER.OWNER` (−1), pilot 0 or 1, or `ORBIT_CENTER.MIDPOINT` (2). It falls back to the owner when the centre pilot is not Alive. `syncOrStepPilotOrbiters(ctx, p, onHit, radiusOverrideFx)` overrides the radius for this tick when > 0 |
| `emitTierVolley`, `spawnShotAt`, `resolveOrbitCentre`, `noPrimaryTag` | Shared emitters (the last two are newly exported in W1) |

Decoy seam: `p.echoTicks > 0` with `echoX/Y` redirects non-boss `'aimed'` volleys to the nearer echo. M2 owns
Phantom Echo, so weapon seats only read it.

## Shot flags and Phantom Echo (integrator, before W2)

- `shot.bossPartPierce`: boss parts the shot passes through before a boss part stops its pierce (default 0 = stop
  at the first part). Set `pierceRemaining` high enough too. Breach Cannon uses 1; Rail Cannon uses as many as it needs.
- `shot.coreArmorBypass`: an armored boss core (hardpoints standing) takes the full hit and the shot keeps piercing.
  Only the Rail Cannon slug (`wu_beam_rail_3`, D-072) may set it. Calibration and the boss rail still apply.
- Phantom Echo (M2): while a pilot's echo lives, `weapons.ts` calls your `fire()` with `p.x`/`p.y` temporarily set
  to the echo position and restores them afterwards. Spawn shots from `p.x`/`p.y` inside `fire()`; keep
  plane-relative state (orbit centres, rings, partner links, reticles that follow the plane) in `stepPilot`, where
  `p.x`/`p.y` is always the plane. Never cache `p.x`/`p.y` from `fire()` as the plane position.

## Calibration (boss rail)

- Overhaul boss hits are scaled by `T(mask) × E(0) / E(mask)` in `overhaulBossHitScaleBps`.
  - `E` is your `bossVolleyExpectation`.
  - `T` comes from the catalog's `bossDpsDeltaBps`.
  - `focused` is `shot.firedFocused`.
- `E(mask, focused)` must model **exactly the volley that FOCUS state fires**. Count every boss-capable projectile
  of the plan, with its cadence, damage, `hitDamageSub` bands at the `geo` distance, nozzle trades and sweeps.
  - **FOCUS-family cards**: model the focused branch only when `focused` is true. When `focused` is false, return
    what the pilot fires unfocused.
  - **FLIGHT cards** usually change unfocused fire. **ROLE cards** add side damage. Model it only if it can hit boss parts.
  - `mask = 0` must not depend on `focused`, and must stay the bare-tier formula (`LEGACY_*.bossVolleyExpectation(..., 0, geo, false)`).
  - Charge or ramp mechanics: model the steady-state average per base volley interval.
- Non-boss children (`isShrapnel`, `genDepth` max) never hit bosses. Leave them out of `E`.
- `v07Balance` checks every legal mask × both focus states × near/far against `EXPECTED_BOSS_DPS` (v07Catalog).
  A mismatch between `E` and the real volley shows up there as an over- or under-delivering cell.

## Render and preview hooks

- `draw<X>Overhauls(frame: OverhaulRenderFrame)` runs once per frame into `frame.g` (L4d, already cleared).
  - Draw only pilots where `pilotFlies(p, '<weaponId>')`.
  - Make no per-frame allocations. Hoist style objects to module scope.
  - Colours come only from `frame.colors` (`RUNTIME_COLORS`), never `L6_EnemyBullets`.
  - Honour `reducedFlash` and `reducedMotion`. Gate local-only cues on `frame.localPilotMask`.
- Shared cues already exist (`src/render/overhauls/shared.ts`): JAM sparks, MARK reticle and the slowed-bullet
  underlay. Do not redraw them.
- `modeledMask(mask)` returns the bits whose cards `patternModel.ts` can already draw (cones, lanes, fuses,
  anchors, orbits, surges). Return 0 to preview the bare tier.

## Tests each seat keeps green

- Your own suite: `tests/sim/overhauls/<weapon>.test.ts`.
- Sim: `tests/sim/overhaulPrimitives.test.ts` (including the hook-surface check), `tests/sim/refitCore.test.ts`,
  and `tests/sim/v07Balance.test.ts` for your weapon in both FOCUS states.
- Content:
  - `tests/content/v07TtkEnvelope.test.ts` uses the slower FOCUS state.
  - `tests/content/v07Catalog.test.ts`: update only your `EXPECTED_BOSS_DPS` rows and list them.
  - `tests/content/budgets.test.ts`, plus `tests/content/contentHashCoverage.test.ts` and `tests/sim/statePools.test.ts`.
- Render: `tests/render/readability.test.ts`, `tests/render/bulletContrast.test.ts`, and
  `tests/render/overhaulPreview.test.ts` (update its gate assertions for the bits you model).
- Probe: `pnpm sim:probe -- --stage sec_4_scorched_dune --seeds 7,8 --bot average --weapon <weapon>` completes without errors.
- Expected red until the integrator re-freezes: `v07Freeze` (CONTENT_HASH, SIM_SCHEMA_VERSION), the determinism
  goldens, and `v07Baselines` coverage pins.
