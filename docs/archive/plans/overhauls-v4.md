# Overhauls v4 — Big Bonuses, No Lock-In

Status: owner-approved 2026-12-11 (rules and card changes approved; Focus forms kept; peak stays 1.60×). Branch: `refit-v2`. Supersedes the costs and boss floors of [overhauls-v3.md](overhauls-v3.md) §1, §2 and §4. The bonuses, the families and the two-state calibration from v3 stay.

Owner feedback on v3: "we went too hard on the downsides. Let's try the other way around, with softer, lower or no downsides, so that the weapon choices enable a new playstyle but don't lock the player into one."

## 1. Rules (D-077 amends D-076)

| Rule | v3 (D-076) | v4 |
| --- | --- | --- |
| Boss band per legal end build | `[0.85×, 1.60×]`, floor and peak | `[1.00×, 1.60×]`, floor and peak. **No card makes the plane weaker than the plain weapon**, whether its condition is met or not |
| Per-card boss floor delta | may be negative (the cost) | **≥ 0**. A card whose condition is unmet adds nothing or its unconditional share |
| Per-card boss peak delta | as tuned | unchanged, except that peaks held down by a removed cost rise by that cost |
| Runtime rail `OVERHAUL_BOSS_BUDGET_BPS` | 17_500 | unchanged |
| TTK envelope | `(12, 70)` s, Classic S10 `(12, 110)` s | unchanged. Floors ≥ 1.00× can only shorten the slowest cells |
| Stage damage | uncapped | uncapped |

Unchanged:
- no standard-bullet erasure outside bombs, slow ≥ 40% (D-070)
- no JAM on boss cores (D-071)
- Rail Cannon is the only core-armor bypass (D-072)
- no shield, life or i-frame effects from Overhauls
- Focus speed exactly 50%
- player-fire opaque coverage ≤ 50%
- determinism and `STATE_SCHEMA` coverage for all new state

## 2. Design rules

1. **Each rank adds a verb.** Rank I alone still changes how the plane plays (unchanged from v3).
2. **Nothing is taken away.** No card lowers the other fire mode, the main weapon, its reach, or damage while standing still, unfocused or outside a window. Orbiters, nodes, anchors and drones come on top of the full main weapon.
3. **Focus forms are toggles, not costs.** A few Focus verbs reshape the *focused* shot (Choke, Collimator, Dragon Core, Laser Guidance). Focus is a free hold, so releasing it gives the plain weapon back on the next volley.
4. **Conditions ramp, never reset.** Effects charged by Focus (Heat, the Rail slug, Dragon Breath) cool or pause when you let go; they never drop to zero on one release. Targeting effects (Beacon, marks) are preferences, never exclusive.
5. **Conditions raise the ceiling, never lower the floor.** A player who ignores a card's condition plays the plain weapon plus that card's unconditional bonus (boss ≥ 1.00×). A player who plays to it reaches the v3 peaks (up to 1.60×).
6. Stage bonuses stay big (+50% to +200%, multi-second JAMs, screen-wide effects). Family grammar kept (D-069): 0 FOCUS · 1 FLIGHT · 2 ROLE. No new buttons.

The choice between cards is now about which new playstyle you want, with no penalty attached. Stage-control capstones (orbiters, webs, walls) add little boss damage; damage capstones add the big conditional peaks.

## 3. What changes, card by card

"Bonus" is unchanged from v3 unless noted. Boss figures are the Capstone build's floor → peak target, measured over the legal end builds; seats tune inside them.

### FS-2 Cyan Shrike (`wpn_spread`)

| Card | v3 cost or lock-in | v4 |
| --- | --- | --- |
| BUCKSHOT I · Choke | Focused pellets fizzle past 120 px | Focus form, kept |
| BUCKSHOT III · Breach Cannon | Unfocused fan −30% | **Removed.** Boss 0.95 → 1.60 becomes **1.00 → 1.60** |
| SLIPSTREAM I · Kinetic Fan | Standing still: pellets −25% | **Removed** |
| SLIPSTREAM III · Slipstream Blades | Main fan −35%; blades never hit bosses | **Fan cost removed**; blades stay stage-only. Boss 0.85 → 1.05 becomes **1.00 → ~1.10** |
| FLAK I · Flak Screen | A pellet that airbursts on ordnance is spent | **A pellet airbursts once and flies on**, so ordnance no longer eats boss damage |
| FLAK II · Flak Puffs | Pellet reach −20% | **Removed** |
| FLAK III · Flak Curtain | Pellets stop at 192 px to form the line; boss 0.85 → 1.10 | **Pellets keep full reach**; the line plants where they cross 192 px. Boss **1.00 → ~1.15** |

### HG-9 Torch Bulwark (`wpn_flame`)

| Card | v3 cost or lock-in | v4 |
| --- | --- | --- |
| LANCE II · Heat Build | Releasing Focus dumps all heat; unfocused cone −20% | **Heat cools 1 step per 0.5 s unfocused** (the same rate it builds). **Cone cost removed.** Dashes and Strafe Rails still keep heat |
| LANCE III · White Heat | Same as II | Same as II: a 1 s dodge costs 2 of 8 steps. Boss 0.95 → 1.55 becomes **1.00 → 1.55** |
| NAPALM I · Scorched Earth | Flame reach −15% | **Removed** |
| NAPALM II · Slag Anchors | Hold still 20 t to plant | **Hold still or hold Focus 20 t to plant**, so you can plant while strafing slowly |
| NAPALM III · Firewall | Only plants while still (turret play) | Plants as II. Boss 0.90 → 1.45 becomes **1.00 → 1.45** |
| BACKDRAFT III · Thermal Aegis Ring | Forward cone −25% | **Removed.** Boss 0.85 → 1.00 becomes **1.00 → ~1.05** |

### PL-7 Prism Lancer (`wpn_beam`)

| Card | v3 cost or lock-in | v4 |
| --- | --- | --- |
| RAILBEAM I · Collimator | One lane while focused | Focus form, kept |
| RAILBEAM III · Rail Cannon | Rail −30% while charging; charge resets when Focus breaks | **Charging cost removed. Releasing Focus pauses the charge** (the slug still needs 60 t of Focus). Boss **floor ≥ 1.00 → 1.60** |
| REFRACTION I · Strafe Prism | Still and unfocused: beam −20% | **Removed** |
| ARC I · Tesla Link | Main beam −20% | **Removed** |
| ARC III · Tesla Web | Main beam −35% | **Removed** |

The Lancer's boss floors are already 1.245–1.265× (the TTK ceiling forced them up in v3), so its v3 costs only touched stage enemies. Its boss numbers barely move.

### VX-5 Volt Wasp (`wpn_seeker`)

| Card | v3 cost or lock-in | v4 |
| --- | --- | --- |
| GUIDANCE I · Laser Guidance | Focused missiles don't home | Focus form, kept, **but a missile that reaches an empty reticle homes normally** |
| GUIDANCE III · Designator Beacon | While a beacon lives, missiles ignore everything else | **Missiles prefer the beacon**: it wins homing whenever it is in reach, and they home normally otherwise |
| STATIC III · Lightning Rod | Missiles home only onto marked targets | **Removed.** Marks still draw homing (STATIC I) |
| ESCORT I · Interceptor Micros | Missiles −15% | **Removed** |
| ESCORT III · Escort Ring | Main salvo −30% | **Removed.** Boss **floor ≥ 1.00 → ~1.05** |

The Wasp's floors are already ≥ 1.05× (every card +500 in v3), so its v3 costs only touched stage enemies.

### MK-I Fire Shark (`wpn_flamer`)

| Card | v3 cost or lock-in | v4 |
| --- | --- | --- |
| DRAGON I · Dragon Core | No flank coverage while focused | Focus form, kept |
| DRAGON III · Dragon Breath | Core −20% between breaths; the 1 s charge resets on release | **Cost removed. Releasing Focus pauses the breath charge.** Boss 0.90 → 1.55 becomes **1.00 → 1.55** |
| HYDRA I · Hydra Steering | Still: flanks −20% | **Removed** |
| HYDRA III · Fire-Ring Whirls | Forward core −30% | **Removed.** Boss 0.85 → 1.05 becomes **1.00 → ~1.10** |
| NOVA I · White-Hot | Flames −10% outside White-Hot | **Removed** |
| NOVA III · Solar Flare | Same −10% | **Removed.** Boss 0.90 → 1.45 becomes **1.00 → 1.45** |

Cards not listed keep their v3 text and numbers.

## 4. Contract for the weapon seats

The v3 seat contract ([overhauls-v3.md §3](overhauls-v3.md#w8b-seat-contract)) still holds. In addition:

1. **Remove each cost everywhere it lives.** That means the real volley in `fire`, the `bossVolleyExpectation` model of that volley, and the condition stamp that carried it to the floor. A cost left in the volley but dropped from `E` doubles back on bosses through calibration.
2. **Declare `bossFloorDeltaBps ≥ 0` on every card.** Keep `bossPeakDeltaBps`, except that a peak held down by a removed cost rises by that cost. Keep `10_000 + Σ peak ≤` the weapon ceiling. Update your rows of `EXPECTED_BOSS_DELTAS` in `tests/content/v07Catalog.test.ts`.
3. **Measured floors must reach 1.00×.** Run `pnpm exec vitest run tests/sim/v07Balance.test.ts -t "wpn_<w>: every legal"` and read the minimum ratio for your weapon. The gate still allows 0.85× until the integrator raises it, so check the number yourself. Where geometry leaves a cell under 1.00× (fringe parts, two-target cells), raise that family's floor by the shortfall instead of letting it sit under the plain weapon.
4. **Soft conditions** (heat cooling, paused charges, beacon preference, still-or-Focus planting) are new state only where a register is not already there. Cover any new field in `STATE_SCHEMA`, reset it on pool init and on a downed pilot, and keep determinism.
5. **Rewrite the card text** to drop the cost and describe the soft rule. Stay inside the [card text limits](overhauls-v3.md#card-text-limits) (`title · subtitle` ≤ 34 characters, summary ≤ 95) and run `tests/content/refitCardText.test.ts`.
6. Do not touch `OVERHAUL_BOSS_BAND_MIN_BPS`, the TTK helpers or another weapon's files. The integrator raises the band after every seat lands.

## 5. Waves

| Wave | Seat | Branch | Owns |
| --- | --- | --- | --- |
| W10a | WS / WF / WB / WW / WK | `refit-v2-w10-<weapon>` | the weapon's `src/content/overhauls/<w>.ts`, `src/sim/systems/weapons/<w>.ts`, `src/render/overhauls/<w>.ts` (only where a removed cost or soft rule was drawn), `tests/sim/overhauls/<w>.test.ts`, its `v07Catalog` rows |
| W10b | Integrator | `refit-v2` | merge; raise `OVERHAUL_BOSS_BAND_MIN_BPS` to 10_000 and the matching `v07Catalog` / `v07TtkEnvelope` / `ttkEnvelope` pins; TTK extremes; re-freeze; D-077 in `docs/decisions.md`; `CORE_DESIGN.md` §4.3 and principle 3; `ARCHITECTURE.md`; `verify:v1`; full Chromium E2E; the opt-in bot gates; council review; fixes; fast-forward local `main` |
| W10d | **FS** Shrike | `refit-v2-w10d-spread` | Kinetic Fan lean keeps a strafing pilot ≥ 1.00× of the plain Shrike in the same motion; Flak Curtain +30% applied at hit time, stage-only, Shrike `Alive` only, "vs stage foes" back on the card |
| W10d | **FW** Torch | `refit-v2-w10d-flame` | heat as one net counter (a Focus tap no longer stops cooling); the Slag plant deadline resets when the hold breaks; Jet Lance off-axis cell |
| W10d | **FB** Lancer | `refit-v2-w10d-beam` | Strafe Prism lean keeps a strafing pilot ≥ 1.00×; the Rail charge fills per focused volley fired, so intermittent fire cannot bank slugs past the band |
| W10d | **FWW** Wasp | `refit-v2-w10d-seeker` | missiles released from the reticle actually reach an offset part (council blocker, 0.13×) and `E` matches; beacon locks drop when the beacon leaves reach; Interceptor micros truly on top of the salvo; parked micros out of `E` |
| W10d | **FK** Fire Shark | `refit-v2-w10d-flamer` | Hydra sweep `E` sampled on the live angle lattice (off-axis floors); White-Hot / Solar / Wide Wings arcs in `E` with stamped volleys and bomb-open cells; Dragon Breath surge damage stamped at launch |

## 6. Integration log

| Step | SHA | Notes |
| --- | --- | --- |
| Plan | `7d2150c` | Approved: floor 1.00×, no costs, soft conditions, Focus forms kept, peak 1.60× |
| W10a weapons + W10b rules | merges of `refit-v2-w10-{spread,flame,beam,seeker,flamer}`, `7725f74`, `ac230da` | Every v3 cost removed (volley, `E` model and floor stamp). Soft rules: Torch heat cools 1 step per 30 t unfocused (a release under 30 t costs nothing); Rail Cannon and Dragon Breath charges pause on release; Slag plants after 20 t still **or** focused; Flak Screen pellets burst once and fly on (`fuseTicksRemaining = −1` mark); Flak Curtain pellets keep full reach and plant the line as they cross 192 px; Laser Guidance missiles home on from an empty reticle; Designator Beacon wins homing for any missile that can reach it; Lightning Rod homing no longer marked-only. Floors raised above 0 to cover calibration shortfalls: Shrike Choke / Kinetic Fan +100, Fire Shark Hydra Steering +200, Dragon Core +150, White-Hot +50. Measured bands (all legal masks, floor..peak): Shrike 1.007–1.593×, Torch 1.000–1.580×, Lancer 1.049–1.600×, Wasp 1.048–1.593×, Fire Shark 1.003–1.574×. Capstone builds: Breach 1.05 → 1.59×, Slipstream Blades 1.04 → 1.10×, Flak Curtain 1.05 → 1.15×, White Heat 1.05 → 1.55×, Firewall 1.04 → 1.58×, Aegis 1.04 → 1.27× (Heat Build share), Dragon Breath 1.015 → 1.48×, Fire-Ring 1.02 → 1.08×, Solar 1.005 → 1.42×; Lancer and Wasp deltas unchanged. `OVERHAUL_BOSS_BAND_MIN_BPS` and the runtime clamp 8_500 → 10_000, a per-card floor ≥ 0 gate, TTK extremes Core 27.01–68.17 s / Classic 13.87–69.87 s / C10 ≤ 105.68 s. Coverage: Bulwark 14,605 → 16,045 px, Bulwark+Fire Shark 23,694 → 23,703, Lancer 22,671 → 22,638, Wasp 8,971 → 8,826. Re-freeze `CONTENT_HASH` 1_489_497_796 + 16 goldens (contentHash only). D-077 recorded; D-075 / D-076 amended |
| W10c council + W10d fixes | `af1cdfa`, merges of `refit-v2-w10d-{flame,beam,seeker,spread,flamer}`, `0e41433` | Council (5 seats: 1 block, 4 ship after fixes). Fixed with regression tests that fail on the pre-fix base: a death clears the pilot's Overhaul registers (solo respawn kept Torch heat and the Rail / Breath charges); Torch heat is one net counter (a 1-tick Focus tap every 29 t held White Heat forever, 1.53× → 1.05×); the Slag plant deadline resets when the hold breaks; Jet Lance `E` flies lanes with range falloff (off-axis 0.96 → 1.05×); Kinetic Fan and Strafe Prism keep their centre lanes straight and their lean is in `E` (strafing 0.11–0.67× → 1.01–1.23×); Rail charge fills per focused volley (30/30 fire rhythm 1.81× → 1.55×); Wasp missiles released from an empty reticle turn onto their target and `E` models it (council blocker 0.06–0.13× → 1.34×; 1,856 off-axis cells within 0.3% of target); beacon locks drop when out of reach; Interceptor micros are extra shots, never boss hits (pickets no longer in `E`); Hydra sweep `E` on the live angle lattice (off-axis 0.87–0.91× → ≥ 1.00×); White-Hot / Solar / Wide Wings shapes stamped at launch and modelled (bomb-open 0.66–0.76× → ≥ 1.00×; Fire Shark per-hit cap 8×); Dragon Breath surge damage stamped at launch; Flak Curtain +30% paid at hit time, stage-only, Shrike `Alive` only. Both shape keys unified on the `bossVolleyVariant` hook. White-Hot floor +50 → +100. Card text: Flak Curtain ("vs stage foes" restored), Strafe Prism, Rail Cannon. Known residuals (geometry, owner calls): Strafe Prism strafing away from a part 30–40 px aside deals 0× where the bare Lancer clips it with one lane; Jet Lance Lv 3 at 140 px / 60 px aside misses with the halved cone; focused Dragon Core off-axis is 0× (kept Focus form); Lv 1 Hydra 70 px / ±90 px reads 0.96–0.98× from integer rounding. Re-freeze `CONTENT_HASH` 2_538_005_392 + 16 goldens (contentHash only) |
