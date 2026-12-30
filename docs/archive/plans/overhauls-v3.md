# Overhauls v3 — Harder Bonuses, Real Costs

Status: owner-approved 2026-12-10 (card table approved as written; costs "alright"; boss floor 0.85×). **Costs and floors superseded by [Overhauls v4](overhauls-v4.md) (D-077, 2026-12-11)**; the bonuses, families and two-state calibration below still apply. Branch: `refit-v2`. Builds on [refit-v2.md](refit-v2.md) and supersedes its §6 card table. Owner feedback: Modules land, Overhauls still feel minor — go harder on bonuses and tradeoffs so upgrades are gameplay-defining.

## 1. Rules (D-076 supersedes D-032)

| Rule | Before | v3 |
| --- | --- | --- |
| Boss band per legal end build | `[1.00×, 1.35×]` | `[0.85×, 1.60×]`, checked in two states: **floor** (card condition not met) and **peak** (condition fully met), each in both focus states |
| Runtime boss rail `OVERHAUL_BOSS_BUDGET_BPS` | 14_500 | 17_500 |
| Analytic TTK envelope | `(15, 70)` s, Classic S10 `(15, 110)` s | `(12, 70)` s, Classic S10 `(12, 110)` s. `K_min` comes from floor sums, `K_peak` from peak sums. The 70 s ceiling is **hard**: where a family's 0.85× floor would push a cell past it, that family's floor rises until the cell fits |
| Non-boss damage | uncapped | uncapped |

Unchanged:
- no standard-bullet erasure outside bombs, slow ≥ 40% (D-070)
- no JAM on boss cores (D-071)
- Rail Cannon is the only core-armor bypass (D-072)
- no shield, life or i-frame effects from Overhauls
- Focus speed exactly 50%
- player-fire opaque coverage ≤ 50%
- determinism and `STATE_SCHEMA` coverage for all new state

## 2. Design rules

1. Each rank changes a verb, not a number. Rank I alone changes how the plane plays.
2. Every Capstone, and most rank IIs, has a visible cost taken from the plain weapon (the other fire mode's damage, lanes, reach, boss damage), never from survival.
3. Stage bonuses are big: +50% to +200%, multi-second JAMs, screen-wide effects.
4. Peak boss damage needs a condition. Stage-control families pay with a 0.85×–0.90× boss floor.
5. Family grammar kept (D-069): 0 FOCUS · 1 FLIGHT · 2 ROLE. No new buttons.

## 3. Contract (W8a foundation → W8b weapon seats)

- **Two-state boss declaration.** Each card declares `bossFloorDeltaBps` and `bossPeakDeltaBps` (signed; costs make deltas negative), replacing `bossDpsDeltaBps`. A build's floor target is `BPS_ONE + Σ floor`, its peak target `BPS_ONE + Σ peak`. Catalog and TTK helpers expose both sums. `CONTENT_HASH` covers both.
- **Condition level.** Each player shot carries `conditionBps` (0..10_000), stamped at fire time by the weapon handler (the LANCE `heatSteps` stamp folds into this). A handler hook `bossConditionBps(ctx, p, shot, e)` may refine it at hit time (default: the stamp), for example for point-blank distance. Calibration interpolates the boss target linearly from floor to peak by the condition, then applies the existing `T × E0/E1` geometry normalisation, so `bossVolleyExpectation` never models the condition twice.
- **Costs** that reduce boss damage are part of the floor (and the peak, if they persist when the condition is met). Costs against stage enemies need no declaration.
- **Gates.**
  - `v07Balance` checks every legal end build at condition 0 and condition 1, focused and unfocused, inside `[0.85×, 1.60×]`.
  - `v07TtkEnvelope` uses the new envelope.
  - `v07Catalog` pins per-card floor and peak deltas.
- **Primitives available:** heat/condition stamps, JAM, MARK, slow fields, FUSE, ANCHOR, ORBIT, overkill carry (`bossPartPierce`), `reflectOrdnance`, `damageSegment`, `onGraze`, `onBomb`, `onShotKill`, `onBurnKill`, `overhaulRegs[8]`, `fireOwnerX/Y`.

### W8b seat contract

W8a landed the rules with no card changes: every card is floor = peak = its Refit v2 delta, except Torch LANCE II/III (floor 0, peak = their share, heat as the condition). The [W2 contract](refit-v2-w2-contract.md) still holds, except that `T` is now two-state.

**How a boss hit is scaled.** In `stepShotsVsEnemies` (`src/sim/systems/combat.ts`), a non-Module shot with `upgradeMask !== 0` that hits a boss part is scaled twice:
1. `overhaulBossConditionDamageSub` runs right after `hitDamageSub` and before armor. It multiplies by `T(mask, c) / T_peak(mask)`.
2. `overhaulBossHitScaleBps` runs after armor. It multiplies by `T_peak(mask) × E(0) / E(mask)`.

The result: in either focus state, a shot at condition `c` realizes `T(mask, c)` × the bare plane. `T(c) = floor + (peak − floor) × c / 10_000`.

Boss damage that never passes through a shot hit is neither calibrated nor conditioned; only the 1.75× rail caps it. This covers `ctx.damageSegment(…, BOSS_PARTS)`, procs and arcs.

1. **Declare floor and peak.**
   - In `src/content/overhauls/<w>.ts`, give each card seed `bossFloorDeltaBps` (condition unmet) and `bossPeakDeltaBps` (condition fully met). Both are signed bps. An unconditional card uses floor = peak.
   - Helpers:
     - `declaredBossFloorDeltaBps` / `declaredBossPeakDeltaBps(weaponId, mask)` in `src/content/weaponUpgrades.ts` (declared sums).
     - `overhaulBossFloorTargetBps` / `overhaulBossPeakTargetBps(tables, weaponId, mask)` and `overhaulBossTargetBps(tables, weaponId, mask, conditionBps)` in `src/sim/systems/weapons/shared.ts` (live targets).
   - Targets clamp to `[8_500, min(16_000, <W>_BOSS_TARGET_CEILING_BPS)]`.
   - The ceiling is a per-weapon constant in your seed file. It is still the Refit v2 value: 13_150, or 12_750 for the Seeker. Raise it (≤ 16_000) to reach the §4 peaks.
   - Keep `10_000 + Σ peak` ≤ the ceiling for every legal mask. When the ceiling clips a peak, the floor drops by the same amount, because the floor-to-peak swing is preserved.
   - Update only your rows of `EXPECTED_BOSS_DELTAS` (`[floor, peak]` per bit) and `EXPECTED_BOSS_TARGET_CEILING` in `tests/content/v07Catalog.test.ts`.
2. **Stamp or refine the condition.**
   - **Stamp:** in `fire`, or in the `tag` callback you pass to `emitTierVolley`, set `shot.conditionBps` (0..10_000) on every boss-capable shot.
     - Unstamped shots stay at 0, the floor. Pool init and `initV07ShotFields` reset the field.
     - Split children copy their parent's stamp (`spawnSplitChildren`).
   - **Refine at hit time:** implement the optional `bossConditionBps(ctx, p, shot, e)` on your handler (`behavior.ts`) for hit-time conditions such as distance to `e`, a MARK, or a beacon.
     - Without the hook, or in the base handler, the stamp is used.
     - `overhaulBossConditionBps` clamps the result.
   - Reference implementation: `src/sim/systems/weapons/flame.ts`, in `heatConditionBps`, `tagPrimary` and `bossConditionBps`. Shots that must not drop to the floor (children, orbiters) return 10_000.
   - Never model the condition in `bossVolleyExpectation`. Never scale boss parts by it in `hitDamageSub`.
3. **Express a cost** (for example "unfocused fan −30%"):
   - **Stage damage:** apply the cost to the real volley in `fire`, for example by scaling the unfocused pellets by 7_000 bps.
   - **Model it:** make `bossVolleyExpectation(…, focused)` model that same volley, so `E` stays honest. Otherwise the calibration would multiply the cost back out on bosses.
   - **Declare it:** make the boss feel the cost through the declaration. Shots that pay the cost carry a condition whose target includes it. In this example, unfocused pellets stamp `conditionBps = 0`, and the card's floor delta is reduced by the cost. Put the cost in the peak as well if it still applies when the condition is met.
4. **Run the two-state band check** for your weapon. The gate forces condition 0 and 10_000 through `bossConditionBps` (`withForcedCondition`) and measures each mask in both states only when its floor target differs from its peak target.
   - `pnpm exec vitest run tests/sim/v07Balance.test.ts -t "wpn_<w>: every legal"`: every legal mask × focused/unfocused × 60/140 px × floor/peak must land in `[0.85×, 1.60×]` of the bare plane. A cell far from its target means `E` does not match the volley.
   - `pnpm exec vitest run tests/content/v07TtkEnvelope.test.ts`: `K_min` comes from floor sums. If a cell passes 70 s, raise that family's floor.
   - `pnpm exec vitest run tests/content/v07Catalog.test.ts tests/sim/overhauls/<w>.test.ts`: your rows, and every end build's declared floor and peak inside the band.

### Card text limits

Refit Bay cards must show their full text in solo and 2P. Nothing may be cut with "…" or clamped. The card font is the `Sharker Pixel Compact` pixel font, so the limits are in pixels. They were measured at 1280×720 (`--px` = 2, 16 px text). Most capitals are 8 px wide. M, W and Q are 12 px, G, N and R are 10 px, a space is 4 px and `.` or `,` is 4–6 px. Mixed copy averages about 7.8 px per character. Lowercase renders as capitals with the same widths. Every line keeps an 8 px (one-glyph) margin. Use only characters the font has: ASCII plus `· × — – − ° ± ≤ ≥ … → ← ↑ ↓ ‘ ’ “ ”`.

| Slot | Solo | 2P | Practical budget |
| --- | --- | --- | --- |
| Overhaul title line: `title · subtitle`, one line | 288 px | 476 px | ≤ 34 characters in total |
| Overhaul summary | 4 lines × 224 px | 2 lines × 476 px | ≤ 95 characters |
| Overhaul family name (top-row badge) | 288 px row shared with pips, rank, CAPSTONE and primitive | 540 px | ≤ 9 capitals if a card uses ANCHOR, 10 with ORBIT, 12 with TUNE or FUSE |
| Module name | 288 px | 476 px; 266 px beside the stat column | ≤ 32 characters |
| Module summary | 4 lines × 224 px | 2 lines × 476 px; 2 × 266 px beside the stat column | ≤ 95 characters; ≤ 60 if the Module changes a listed stat |
| Active Module name in the `REPLACES …` line (11 px text) | 224 px | 476 px | ≤ 24 characters |
| Module name in the SWAP header | 480 px, one line | 2 lines × (192 px − category badge) = 128–160 px | ≤ 15 characters per line; no word wider than 128 px |
| Module name on a SWAP bay tile | 2 lines × 292 px | 2 lines × 168 px | ≤ 20 characters per line |

The stat column shows when a Module changes SHIELD, BOMBS, SPEED, CAP RATE, GRAZE or MAGNET. Capstone subtitles skip the "Capstone —" prefix because the CAPSTONE badge already shows it.

The limits are enforced in two places:

- `tests/content/refitCardText.test.ts` runs in `pnpm test` and needs no browser. It sums the glyph advances and wraps lines the way Chromium does. It checks every card in `WEAPON_UPGRADES` and `SYSTEM_MODULES` in both modes and prints how each failing line wraps. The model breaks lines only at spaces, so it is stricter than the browser.
- `tests/e2e/refitTextFit.spec.ts` (Chromium) renders every card in the real overlay and asserts that nothing overflows, clamps or clips. Run it with `REFIT_TEXT_DUMP=<dir>` to get the measured slot sizes. After a Refit Bay layout change, copy them into `REFIT_TEXT_SLOTS` in `tests/content/refitCardTextFit.ts`.

## 4. Card table (approved)

"+X%" is damage against stage enemies. "Boss a → b" is the build's floor → peak target; seats tune numbers inside it.

### FS-2 Cyan Shrike (`wpn_spread`) — skirmisher

| Card | Bonus | Cost |
| --- | --- | --- |
| **BUCKSHOT I · Choke** | Focus collapses the fan into a 10° slug cluster: **+60%** within 64 px | Focused pellets fizzle past 120 px |
| **BUCKSHOT II · Overpressure** | Choked hits within 64 px **JAM** stage enemies for 90 t and shove air 12 px (boss parts by the JAM rule) | — |
| **BUCKSHOT III · Breach Cannon** ★ | Every focused volley within 96 px fuses into one **×3** armor-breaking slug; damage a part can't absorb carries into the next. Boss **0.95× → 1.60×** point-blank | Unfocused fan **−30%**: you're a brawler now |
| **SLIPSTREAM I · Kinetic Fan** | Unfocused, the fan leans up to **35°** into your strafe; flying forward adds **+60%** pellet speed and reach | Standing still: pellets **−25%** |
| **SLIPSTREAM II · Wall-Bank** | Pellets bounce off the side walls **twice**, **+50%** per bounce | — |
| **SLIPSTREAM III · Slipstream Blades** ★ | 6 blades orbit you; their radius grows with speed (22 → 64 px). They cut ordnance and air and deal **×2** at full speed | Main fan **−35%**, blades never hit bosses. Boss **0.85× → 1.05×** |
| **FLAK I · Flak Screen** | Pellets airburst within 24 px of enemy ordnance, cutting it and damaging air around it | — |
| **FLAK II · Flak Puffs** | Airbursts leave 90 t puffs (24 px) that **slow enemy bullets to 50%** and burn air passing through | Pellet reach **−20%** |
| **FLAK III · Flak Curtain** ★ | Full-range pellets burst into a flak line that holds 2 s across your fire width: it cuts ordnance, slows bullets to 40% and burns air. Partner shots through it get **+30%** | Boss **0.85× → 1.10×**: pellets burst before they reach the far parts |

### HG-9 Torch Bulwark (`wpn_flame`) — brawler

| Card | Bonus | Cost |
| --- | --- | --- |
| **LANCE I · Jet Lance** | Focus narrows the cone to 50%: **+40%** reach, +1 pierce | — |
| **LANCE II · Heat Build** | Every 0.5 s of unbroken Focus: **+25%** per step, up to 4 (**+100%**). Dashes and Strafe Rails keep heat | Releasing Focus dumps heat; unfocused cone **−20%** |
| **LANCE III · White Heat** ★ | Heat climbs to 8 steps (**+200%**). At full heat hits ignite, and burning kills burst into fireballs that chain through air. Boss **0.95× → 1.55×** at full heat | Same as II: the whole build lives on unbroken Focus |
| **NAPALM I · Scorched Earth** | Flames leave 4 s of 28 px burning ground; ground units and turrets inside are **JAMmed** | Flame reach **−15%** |
| **NAPALM II · Slag Anchors** | Hold still 20 t to plant a slag anchor (max 4) that pulses fire for **×2** and keeps ground jammed | — |
| **NAPALM III · Firewall** ★ | Anchors link into walls: air that crosses ignites, and enemy bullets crossing a link **slow to 50%**. Boss **0.90× → 1.45×** with links on a boss | Only plants while still: a turret playstyle |
| **BACKDRAFT I · Ordnance Cutter** | Flames cut ordnance; each cut round explodes for 24 px against air | — |
| **BACKDRAFT II · Return to Sender** | Cut missiles and rockets fly back at their launcher for **100%** of a volley; mines burst against air | — |
| **BACKDRAFT III · Thermal Aegis Ring** ★ | 6 flame cutters orbit at 40 px, cutting ordnance and **JAMming** stage enemies they touch for 40 t. Co-op: they orbit the midpoint of both pilots | Forward cone **−25%**. Boss **0.85× → 1.00×** |

### PL-7 Prism Lancer (`wpn_beam`) — sniper

| Card | Bonus | Cost |
| --- | --- | --- |
| **RAILBEAM I · Collimator** | Focus fuses every lane into one double-width rail: **+40%** total | One lane: no coverage while focused |
| **RAILBEAM II · Harmonic Lock** | A target held 45 t is **fully JAMmed** (not half-rate) while held and takes **+30%** from all your fire | — |
| **RAILBEAM III · Rail Cannon** ★ | Every 60 t of unbroken Focus fires a **×4** slug that pierces parts and ignores core armor. Boss **0.90× → 1.60×** | While charging the rail runs **−30%**: the slug pays it back |
| **REFRACTION I · Strafe Prism** | Unfocused, the beam bends up to **±30°** into your strafe and sweeps | Still and unfocused: beam **−20%** |
| **REFRACTION II · Prism Split** | Beam hits split into 2 rays ±25° that **split once more** (max 24 live) | — |
| **REFRACTION III · Mirror Walls** ★ | Side walls reflect your beam **twice**, reflected segments **+50%**. Co-op: your beam through your partner fans into 5 rays | Boss **0.85× → 1.15×** (bank shots rarely line up on a core) |
| **ARC I · Tesla Link** | A damaging arc to your partner (≤ 180 px) or to Tesla nodes: **×2** arc damage, cuts ordnance, JAMs air it crosses for 20 t | Main beam **−20%** |
| **ARC II · Live Nodes** | Kills drop nodes (max 4); the arc hits ground; each node **slows bullets to 60%** within 24 px | — |
| **ARC III · Tesla Web** ★ | Nodes last 6 s (max 5) and link to each other and both pilots. Web links slow bullets to 50% and shock everything that crosses them | Main beam **−35%**. Boss **0.85× → 1.10×** |

### VX-5 Volt Wasp (`wpn_seeker`) — swarm (no bombs)

| Card | Bonus | Cost |
| --- | --- | --- |
| **GUIDANCE I · Laser Guidance** | Focused, missiles fly to a reticle 120 px ahead and strike for **+30%** | Focused missiles don't home |
| **GUIDANCE II · Long Lock** | Holding Focus pushes the reticle to 240 px; guided hits shred turret and hardpoint armor (stacking to 50%) | — |
| **GUIDANCE III · Designator Beacon** ★ | Hold the reticle on one target for 45 t to plant a 6 s beacon: every missile, and your partner's shots, deal **+40%** to it. Boss **0.90× → 1.60×** | While a beacon lives, missiles ignore everything else |
| **STATIC I · Graze Lock** | Grazing **MARKs** the shooter for 4 s; marked targets take **+25%** from your missiles and draw your homing | — |
| **STATIC II · Counter-Battery** | Grazing a marked enemy **JAMs** it for 60 t (boss parts by the JAM rule) | — |
| **STATIC III · Lightning Rod** ★ | Every graze launches a **free** micro at its source (up to 6/s): grazing *is* your damage. Boss **0.85× → 1.55×** with heavy grazing | Missiles home **only** onto marked targets |
| **ESCORT I · Interceptor Micros** | **2** micros per salvo hunt ordnance within 160 px of you or your partner | Missiles **−15%** |
| **ESCORT II · Picket Line** | Idle interceptors hold a 3 s screen 40 px ahead that cuts ordnance and **slows bullets to 60%** | — |
| **ESCORT III · Escort Ring** ★ | 6 drones orbit you, cut ordnance and **JAM** stage enemies they touch; 3 move to your partner within 96 px | Main salvo **−30%**. Boss **0.85× → 0.95×** |

### MK-I Fire Shark (`wpn_flamer`) — classic, 3 bombs

| Card | Bonus | Cost |
| --- | --- | --- |
| **DRAGON I · Dragon Core** | Focus fuses the flanks into the core: +1 pierce, **+40%** | No flank coverage while focused |
| **DRAGON II · Dragon Lance** | The fused core gets **40%** armor penetration and **+40%** within 120 px | — |
| **DRAGON III · Dragon Breath** ★ | After 1 s of unbroken Focus, every tendril surges into a 1.5 s furnace wall that cuts ordnance and hits for **×3**; repeats every 2.5 s. Boss **0.90× → 1.55×** | Between breaths the core runs **−20%** |
| **HYDRA I · Hydra Steering** | Flanks counter-sweep against your movement over a **+50%** wider arc | Still: flanks **−20%** |
| **HYDRA II · Wide Wings** | Sweep widens with speed (+20°); flanks leave a 1.5 s burning trail that hits air **and** ground | — |
| **HYDRA III · Fire-Ring Whirls** ★ | 6 orbiting fireballs cut ordnance; while you move they stream behind you as a heavy burning wake | Forward core **−30%**. Boss **0.85× → 1.05×** |
| **NOVA I · White-Hot** | For 6 s after a bomb: full sweep, +1 pierce, **+50%**, cut ordnance | Outside White-Hot, flames **−10%** |
| **NOVA II · Recycler** | Kills during White-Hot fill bomb fragments **3×**, up to one bomb back per window | — |
| **NOVA III · Solar Flare** ★ | Each bomb leaves a 4 s solar anchor that pulses fire, pulls pickups and gives partner shots through it **+50%**. White-Hot lasts **8 s**. Boss **0.90× → 1.45×** during White-Hot | Same −10% outside White-Hot; the build is bomb-paced |

## 5. Waves

| Wave | Seat | Branch | Owns |
| --- | --- | --- | --- |
| W8a | **F3 — rules and calibration** | `refit-v2-w8-rules` | content types and `weaponUpgrades.ts` helpers, calibration in `weapons/shared.ts` and `behavior.ts`, shot `conditionBps` in `pools.ts`, `combat.ts` call sites, `v07Balance` / `v07TtkEnvelope` / `v07Catalog` gates, the rail constant. Migrates every existing card to floor = peak = today's delta (LANCE: floor = rank I share, peak = today), so the tree stays green |
| W8b | WS / WF / WB / WW / WK | `refit-v2-w8-<weapon>` | the weapon's `src/content/overhauls/<w>.ts`, `src/sim/systems/weapons/<w>.ts`, `src/render/overhauls/<w>.ts`, `tests/sim/overhauls/<w>.test.ts`, its `v07Catalog` row, its pattern preview |
| W8c | Integrator | `refit-v2` | merge, calibrate, re-freeze, docs, `verify:v1`, council review, fixes, fast-forward local `main` |
| W8d | **FS** Shrike + calibration | `refit-v2-w8d-shrike` | Breach slug calibrated as a slug whatever triggered it (+ two-target band cell), Flak Screen spares the slug, Overpressure on slug hits, Flak Curtain +30% once per shot, `E0 = 0` fallback divides out fire-time costs, a non-vacuous stacked-column test |
| W8d | **FW** Wasp + co-op | `refit-v2-w8d-wasp` | Designator Beacon partner +40% stage-only and Alive-gated (all partner bonuses stage-only), Lightning Rod micros inside the band, Long Lock shred inside the band on armored parts, homing eligibility before steering, unambiguous "vs stage foes" cost text |
| W8d | **FL** Lancer + Fire Shark + Torch | `refit-v2-w8d-misc` | every drawn Tesla link/node slows, Solar Flare pass-through per tick, Fire-Ring Whirls cost on fused flanks, a downed pilot's planted systems stop (orbiter rule) |
| W8d | **FB** test bot | `refit-v2-w8d-bot` | the human bot holds Focus in boss fights when its build has a FOCUS card (owner call, 2026-12-10), so the Classic fight-length gate measures intended play |

## 6. Integration log

| Step | SHA | Notes |
| --- | --- | --- |
| Plan | `c88093a` | Approved card table with 0.85× floors |
| W8a rules | merge of `refit-v2-w8-rules`, `1b5caa7` | Two-state boss calibration: per-card `bossFloorDeltaBps` / `bossPeakDeltaBps`, per-weapon `bossTargetCeilingBps`, shot `conditionBps` (replaces `heatSteps`), optional `bossConditionBps` hook. Band [0.85×, 1.60×], rail 17_500, TTK (12, 70) / (12, 110) s. Every card migrated to floor = peak = its Refit v2 delta (LANCE II/III floor 0). Live boss damage byte-identical; re-freeze `CONTENT_HASH` 1_958_042_726 + 16 goldens (contentHash only). No `SIM_SCHEMA_VERSION` bump: `CONTENT_HASH` already rejects old checkpoints |
| W8b weapons | merges of `refit-v2-w8-{spread,flame,beam,seeker,flamer}`, `053500a` | All 45 cards rewritten to §4 with bonus, cost and floor/peak. Measured bands (floor..peak, all legal masks): Shrike 0.917–1.593×, Torch 0.940–1.580×, Lancer 1.145–1.60×, Wasp 1.048–1.593×, Fire Shark 0.939–1.574×. **The hard 70 s TTK ceiling lifted floors above the table on every plane**: Shrike SLIPSTREAM/FLAK 0.92×, Torch all families ≥ 0.945× (Aegis swing ~7%), Fire Shark 0.965–0.975×, and the two slowest planes cannot go under bare at all — Lancer end-build floors 1.245–1.265×, Wasp every card +500 (5-pick floors 1.25×), so their costs hit stage enemies only. Capstone peaks: Breach 1.59×, White Heat 1.55×, Firewall 1.58×, Rail Cannon 1.60×, Designator Beacon 1.57×, Lightning Rod 1.55×, Dragon Breath 1.57×, Solar Flare 1.57×. New shared hook `partnerHitDamageSub` (Wasp beacon). Integration: Breach slug test geometry, W8a arithmetic tests pinned, raw smoke floor 0.5×, TTK extremes Core 27.01–68.96 s / Classic 13.87–69.87 s / C10 ≤ 106.91 s, Torch coverage 14,605 px. Re-freeze `CONTENT_HASH` 4_071_789_685 + 16 goldens (Shrike windows drift in gameplay) |
| W8d fixes | merges of `refit-v2-w8d-{shrike,wasp,misc,bot}`, `7f31f05`, `cd3416a` | Council (5 seats, all "ship after fixes") findings fixed with regression tests: Designator Beacon partner +40% stage-only and Alive-gated (all three partner bonuses now print "vs stage foes"); Breach slug calibrated by shot class (2.76× → 0.92× when an add triggers it); Flak Screen spares the slug; Overpressure on slug hits; Curtain +30% once; `E0 = 0` fringe fallback widens the part (Torch fringe 0.76× → 0.95×); Lightning Rod micros stage-only (Lv 1 1.77× → 1.59×); Long Lock shred stage-only; homing eligibility before steering; Tesla Web draws only the links that slow; Solar per-tick pass-through; Fire-Ring cost on fused flanks; a downed pilot's anchors, Flak and slag stop (orbiter rule). Human bot holds Focus on bosses with a FOCUS card (owner call); Classic fight-length gate seeds re-picked 404/505 → 101/202 by its own rule. Rail Cannon on an armored core (~2.7× of bare) kept as D-072. Opt-in bot gates (`HUMAN_BALANCE_GATES=1`), `main` → now: Fire Shark Classic clears 39 → 28 / 48 (floor 45), Fire Shark Core 2 → 0 / 12 (floor 7), Shrike Core 3 → passes, Fire Shark C5 mean 58.2 s (cap 56); already red on `main`, reported to the owner. Re-freeze `CONTENT_HASH` 1_260_309_262 + 16 goldens (contentHash only) |
