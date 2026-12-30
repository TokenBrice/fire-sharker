# Refit v2 — Build-Defining Modules and Overhauls

Status: archived · Landed and superseded by later Overhaul and roster changes · Owner: project owner (tokenbrice) · Integrator: the orchestrating agent
Base: `main` @ `05f189f` · Integration branch: `refit-v2`
Decisions: [D-067 – D-074](../../decisions.md) (new), D-051, D-054, D-055, D-032, D-049 (kept)

## 1. Goal

Replace the 18 System Modules and 45 Weapon Overhauls with a catalog where every card changes *how the player flies*, not a hidden number. A 720-run bot study (Core S3–S6, five planes) found the current builds cut deaths from 1.32 to 0.26 per stage without changing hits taken or behavior: they are invisible safety nets. The owner approved this redesign on 2026-12-10:

- **6 Module bays**, of which at most **one Active** (on the existing ACTIVE button). 8 Module offers per full run stay, so the last picks are real swaps.
- Modules and Overhauls **may change what Focus does**. Base weapons keep D-023.
- **No new player triggers** beyond the single Active. Overhauls react to Focus, movement, standing still, grazing, partner distance and bombs.
- Enemy bullets may be **slowed** (never erased by Modules/Overhauls). **JAM** may hold fire on non-boss units and boss turrets/hardpoints (never cores). **Rail Cannon** may hit the core through live hardpoints. Module/Active boss hits are **capped like bombs**.

Unchanged: 3 families × 3 ranks per plane, 5 Overhaul picks, ≤ 1 Capstone, deterministic Overhaul offers, the `[1.00×, 1.35×]` boss band (D-032), ≤ 2 shields, no i-frames from Modules, no standard-bullet erasure except bombs, determinism and replay input format.

## 2. Waves, roster and dependency order

| Wave | Seat | Branch | Model | Port | Depends on |
| --- | --- | --- | --- | --- | --- |
| W1 | **F1a — Modules & economy** | `refit-v2-w1-modules` | Opus 5.5 high | 47411 | plan commit |
| W1 | **F1b — Overhaul core & sim state** | `refit-v2-w1-overhaul-core` | Opus 5.5 high | 47412 | plan commit |
| W1→ | Integrator merges F1b then F1a, resolves conflicts, re-freezes, records SHA | `refit-v2` | — | — | F1a, F1b |
| W2 | **M2 — Actives, Warheads, Salvage** | `refit-v2-w2-actives` | Opus 5.5 high | 47421 | W1 merge |
| W2 | **WS — Cyan Shrike Overhauls** | `refit-v2-w2-spread` | Opus 5.5 high | 47422 | W1 merge |
| W2 | **WF — Torch Bulwark Overhauls** | `refit-v2-w2-flame` | Opus 5.5 high | 47423 | W1 merge |
| W2 | **WB — Prism Lancer Overhauls** | `refit-v2-w2-beam` | Opus 5.5 high | 47424 | W1 merge |
| W2 | **WW — Volt Wasp Overhauls** | `refit-v2-w2-seeker` | Opus 5.5 high | 47425 | W1 merge |
| W2 | **WK — Fire Shark Overhauls** | `refit-v2-w2-flamer` | Opus 5.5 high | 47426 | W1 merge |
| W3 | Integrator: merge W2, calibrate, re-freeze, docs (`CORE_DESIGN.md`, ledger), `verify:v1` | `refit-v2` | — | — | all W2 |
| W4 | Council review (read-only, 5 seats) → integrator fixes → `verify:v1` | `refit-v2` | council | — | W3 |

Merge order: W1 = F1b, F1a. W2 = M2, then WS, WF, WB, WW, WK.

## 3. Shared-file ownership

Anything not listed is owned by the seat whose feature it implements; if two seats need the same file, the earlier owner below wins and the other routes the change through its handoff.

### Wave 1

| Path | Owner | Notes |
| --- | --- | --- |
| `src/content/systemModules.ts` | F1a | New 17-Module catalog (§5) |
| `src/content/doctrineKits.ts`, `src/content/draftSchedule.ts` | F1a | 15 new kits, 6 Modules each; par Module counts capped at 6 |
| `src/sim/systems/refitOffer.ts`, `src/sim/state/pilotStats.ts`, `src/sim/systems/pilotStatsMut.ts` | F1a | 6 bays, ≤ 1 Active, category-split offers |
| `src/sim/systems/movement.ts`, `src/sim/systems/economy.ts`, `src/sim/systems/capacitor.ts` | F1a | Module mechanics. F1b may add the focus/steer bookkeeping call in movement (see §4.3) |
| `src/platform/storageV4.ts` | F1a | Snapshot module filter (≤ 6, ≤ 1 Active) |
| `src/ui/**` (refit bay, HUD module icons, debrief, Flight Deck kit lines) | F1a | Bay grid 2×3; Overhaul icon map section belongs to F1b |
| `src/ui/overlays/refitIcons.ts` | F1a (module map) / F1b (overhaul map) | Edit only your own section |
| `tools/uiart/build_module_icons.mjs` | F1a | Only if needed; prefer remapping existing PNGs in `refitIcons.ts` |
| `src/content/weaponUpgrades.ts` + new `src/content/overhauls/*.ts` | F1b | Catalog split per weapon (§4.1) |
| `src/content/v07SimTypes.ts`, `src/sim/state/world.ts`, `src/sim/state/pools.ts` | F1b | **All** new state for W1 and W2 (§4.2) |
| `src/sim/systems/enemies.ts`, `src/sim/systems/boss.ts` | F1b | JAM gating, MARK fields, slow-field bullet integration, decoy aim seam (§4.3) |
| `src/sim/systems/weapons/**`, `src/sim/systems/weapons.ts` | F1b | Gate old card logic, focus/steer plumbing, calibration API |
| `src/sim/systems/combat.ts` | shared | F1b: live-context helpers only. F1a: bomb/shatter/ram/graze/pickup functions only |
| `src/render/**` | F1b | JAM/MARK/slow-field visuals; per-weapon stub files `src/render/overhauls/<weapon>.ts` + one renderer hook |
| `src/ui/viz/patternModel.ts`, `ShotPatternPreview.tsx` | F1b | Neutralize card-specific previews to the new catalog |
| `src/content/strings.en.ts` | F1a | F1b hands any string needs to F1a via handoff |
| `tests/content/v07Catalog.test.ts` | F1a (modules, kits) / F1b (overhaul blocks) | Edit only your own `describe` blocks |

### Wave 2

| Path | Owner |
| --- | --- |
| `src/sim/systems/weapons/<weapon>.ts`, `src/content/overhauls/<weapon>.ts`, `src/render/overhauls/<weapon>.ts`, `tests/sim/overhauls/<weapon>.test.ts` | the matching weapon seat (WS spread, WF flame, WB beam, WW seeker, WK flamer) |
| New `src/sim/systems/actives.ts`, new `src/render/moduleFx.ts`, `src/sim/systems/input.ts`, `src/sim/systems/movement.ts`, `src/sim/systems/economy.ts`, `src/sim/systems/enemies.ts`, `src/sim/systems/weapons.ts`, `src/render/renderer.ts`, `src/ui/hud/**`, `src/audio/sfx.ts` | M2 |
| `src/sim/systems/combat.ts` | M2 (bombs, pickups, collisions). Weapon seats **must not edit it**; they implement inside their weapon file using `ctx.world`, or list the need in their handoff |
| `src/sim/systems/weapons/shared.ts`, `behavior.ts`, `src/sim/state/*` | **frozen in W2**. Weapon seats use the per-pilot `overhaulRegs` and the W1 primitives; any extra need goes in the handoff |
| `tests/sim/v07Balance.test.ts`, `tests/content/v07TtkEnvelope.test.ts` | read-only in W2; each weapon seat must make its weapon pass them |

## 4. Contracts

### 4.1 Catalog shape

- **Module IDs** (`SystemModuleId`, ordinal = mask bit): see §5.
- **Overhaul family order is the grammar:** family 0 = **FOCUS** (owns focused fire), 1 = **FLIGHT** (owns unfocused fire / movement), 2 = **ROLE** (side system, co-op angle). Add `kind: 'focus' | 'flight' | 'role'` to `WeaponUpgradeFamilyDef`.
- Family keys and IDs `wu_<weapon>_<family>_<rank>`:

| Weapon | 0 Focus | 1 Flight | 2 Role |
| --- | --- | --- | --- |
| `wpn_spread` | `buckshot` BUCKSHOT | `slipstream` SLIPSTREAM | `flak` FLAK |
| `wpn_flame` | `lance` LANCE | `napalm` NAPALM | `backdraft` BACKDRAFT |
| `wpn_beam` | `rail` RAILBEAM | `refr` REFRACTION | `arc` ARC |
| `wpn_seeker` | `guidance` GUIDANCE | `static` STATIC | `escort` ESCORT |
| `wpn_flamer` | `dragon` DRAGON | `hydra` HYDRA | `nova` NOVA |

- `FAMILY_SEEDS` moves to `src/content/overhauls/{spread,flame,beam,seeker,flamer}.ts` (one file per weapon); `weaponUpgrades.ts` keeps types, helpers and catalog assembly. `CONTENT_HASH` must keep covering every card.
- `OverhaulParams` gains the fields the new cards need (W1 adds a reasonable superset; W2 seats may only add fields by listing them in their handoff — prefer reusing existing fields or `everyNth`/`periodTicks`/`durationTicks`).
- Icons: map each new Overhaul and Module ID to the closest existing PNG in `assets/ui/refit/` (no new art in this plan; bespoke icons are a follow-up).

### 4.2 New sim state (F1b adds all of it in W1; defaults are inert)

All fields go through `STATE_SCHEMA` so hashing, clone, serialize and restore cover them. Bump `SIM_SCHEMA_VERSION` 6 → 7 (replay *input* format unchanged).

`PlayerState`:

| Field | Use |
| --- | --- |
| `focused: bool`, `focusHeldTicks`, `stillTicks`, `moveDirX` (−1/0/1), `steerBps` (−10_000..10_000) | Focus / movement plumbing for Overhauls (§4.3) |
| `overhaulRegs: num[8]` | Weapon-owned per-pilot scratch registers. Each weapon seat documents its register map at the top of its weapon file. Reset on sector start like other Overhaul counters |
| `echoX`, `echoY`, `echoTicks`, `echoCooldownTicks` | Phantom Echo |
| `stasisGauge`, `stasisActive: bool` | Stasis Field |
| `wingmanActive: bool`, `wingmanEnemyId: str`, `wingmanX`, `wingmanY`, `wingmanTicks`, `wingmanFireTimer`, `wingmanPhase` (0 escort, 1 ram), `hijackCooldownTicks` | Hijack Tether (the captured craft is *killed* in the enemy pool and re-created as this wingman) |

`EnemySlot`: `jamUntilTick`, `jamScaleBps` (0 = no fire, 5_000 = half rate), `jamImmuneUntilTick`, `markMask` (pilot bits), `markUntilTick0`, `markUntilTick1`.

`WorldState`: `slowFields` pool, 8 slots `{active, kind (0 circle, 1 segment), x0, y0, x1, y1, radiusFx, scaleBps, ownerPilot}` rebuilt at the start of every enemy-motion step from live state (Stasis bubbles, Firewall links).

`PickupKind`: add `'shield_cell'` (`value` = raw Capacitor units).

### 4.3 Shared primitives (F1b, W1)

W1 result and the W2 seat contract: [refit-v2-w2-contract.md](refit-v2-w2-contract.md).

- **Focus / movement bookkeeping** (once per tick, after movement): `focused` = FOCUS bit while Alive; `focusHeldTicks` counts consecutive focused ticks (0 when released); `stillTicks` counts consecutive ticks with no positional change; `moveDirX` from horizontal input; `steerBps` eases toward ±10_000 by 800 bps/tick while unfocused and moving horizontally, and back toward 0 at the same rate otherwise (focus included). Expose all of these on `V07PilotWeaponView`.
- **JAM** — `jamEnemy(world, e, ticks, scaleBps)`: refreshes `jamUntilTick`, keeps the lowest `jamScaleBps`. While jammed, the enemy's attack timers advance at `jamScaleBps` (0 = frozen; beams already firing finish). Boss turrets/hardpoints and mini-bosses get `JAM_BOSS_PART_BPS = 3_750` of the duration and become immune for `JAM_BOSS_IMMUNE_TICKS = 120` after a jam ends. **Boss cores are never jammed.** Exposed on the live context as `ctx.jamEnemy(p, e, ticks, scaleBps)`. Render a sparking-muzzle cue on jammed enemies.
- **MARK** — `markEnemy(world, e, pilot, ticks)`, `isMarkedBy(world, e, pilot)`. Exposed on the live context. Render a volt reticle on enemies marked by the local pilot(s).
- **Slow fields** — enemy bullets (standard and ordnance, not bound beams) inside any active field integrate their velocity at `scaleBps` (floor 4_000) this tick. Graze still works. Render a faint tint on slowed bullets that keeps the L6 bullet styling.
- **Decoy aim seam** — `nearestAlivePilot` gains an optional decoy candidate list (echo positions) used only for non-boss, non-boss-add `'aimed'` attacks. M2 fills it.
- **Calibration API** — `bossVolleyExpectation(..., mask, geo, focused: boolean)` and `overhaulBossHitScaleBps(..., focused)`; call sites pass `p.focused` at fire time. `tests/sim/v07Balance.test.ts` checks the band for **both** focus states. The analytic TTK envelope uses the slower of the two.
- **Live-context helpers** for W2 seats (add to `V07ShotEmitterContext` and the live/test implementations): `jamEnemy`, `markEnemy`, `isMarkedBy`, `reflectOrdnance(p, b, damageSub)` (destroys the ordnance and spawns a player shot flying back toward `b.sourceEnemyUid`, or straight up if it is gone), `damageSegment(p, x0, y0, x1, y1, halfWidthFx, damageSub, flags)` (non-boss air/ground hits and optional ordnance cut along a line; boss parts only if a flag allows, through the boss rail), `findEnemyNear(x, y, r, includeBossParts)`, `nearestOrdnanceToAnyPilot(r)`.
- **Gate old card logic**: every weapon handler keeps compiling but runs *base weapon only* for any mask until W2 (planVolley still resolves ranks). Leave the old card code in place as reference for W2; delete old card-behavior assertions from tests (primitive tests stay). Keep FUSE/ANCHOR/ORBIT primitives intact; add orbiter support for an orbit centre on either pilot (`orbitCenterPilot`) and a per-tick radius override.
- **Render hook**: `src/render/overhauls/{spread,flame,beam,seeker,flamer}.ts` each export a draw function (no-op stub) called once per frame by the renderer with the world view, so W2 weapon seats never touch `renderer.ts`.

### 4.4 Boss and readability rails

- JAM never applies to boss cores; boss-part JAM uses the reduced duration and immunity above.
- Module/Active boss damage (Hijack ram, Demolition multiplier) goes through the existing bomb boss-damage cap and cooldown (D-055).
- Rail Cannon (`wu_beam_rail_3`) is the only card whose slug ignores the hardpoint shield on the core.
- Player-fire opaque-core coverage stays ≤ 50% (`readability`, `v07Baselines`). Slowed bullets keep their reserved hue and contrast (`bulletContrast`).

## 5. Module catalog (17)

Categories: `active` (max 1 equipped) · `focus` · `hull` · `warhead` (bomb bay required) · `tactical`. Pools: Wasp 14, Bulwark 16, others 17. The four old safety literals stay; `weaponDamageBps: 0` still holds (Module boss hits are bomb-capped, not weapon damage).

| Ord | ID | Category | Name | Effect (first-pass numbers) |
| ---: | --- | --- | --- | --- |
| 0 | `sys_active_afterburner` | active | Afterburner Thrusters | Unchanged: 12-tick dash at 2.6×, 120-tick cooldown, 0 i-frames, swept collision |
| 1 | `sys_active_echo` | active | Phantom Echo | Tap: hologram at your position for 180 ticks; **your weapon fires from the echo, not from you** (orbiters stay on the plane). Non-boss `'aimed'` attacks treat the echo as a pilot candidate (it cannot be hit). Cooldown 480 ticks from tap |
| 2 | `sys_active_stasis` | active | Stasis Field | Hold: a 56 px bubble around you slows enemy bullets inside it to 40% speed. Gauge 120 ticks, drains 1/tick while held, refills 1 per 3 ticks when released; needs ≥ 30 to start. Grazes inside the bubble pay 2×. Shelters a partner |
| 3 | `sys_active_hijack` | active | Hijack Tether | Tap: capture the nearest non-boss air craft with max HP ≤ 200 within 80 px (no blimps, Zeppelins, mini-bosses or drop carriers). The capture counts as a kill (score, Capacitor, drops). The craft re-appears as your wingman for 360 ticks, flying 24 px off your wing, firing 2 shots every 20 ticks at the nearest non-boss enemy (600 SubHp each, 0 boss damage), immune to everything. Then it launches straight up as a ram: 8_000 SubHp on contact, boss parts through the bomb cap. Cooldown 420 ticks; a tap with no target does nothing and costs nothing |
| 4 | `sys_focus_strafe_rails` | focus | Strafe Rails | While focused your altitude locks (vertical input ignored) and you move sideways at **full** speed |
| 5 | `sys_focus_knife_edge` | focus | Knife-Edge | While focused, your graze ring shrinks to 8 px and focused grazes pay 3× (Capacitor, Score, bomb fragments) |
| 6 | `sys_focus_tractor` | focus | Tractor Focus | While focused, medals, P icons, bombs and shield cells within 96 px stream to you. No magnet while unfocused (raise `MAX_TRACTOR_RADIUS_FX` to 24_576) |
| 7 | `sys_hull_heavy_plating` | hull | Heavy Plating | +1 max shield charge (installs empty); −10% move speed (Focus stays half of the new speed). `requires_shield_room` |
| 8 | `sys_hull_reactive_armor` | hull | Reactive Armor | A shatter detonates a 72 px blast: cuts all ordnance inside, shoves non-boss air 24 px and deals 4_000 SubHp to non-boss enemies. Shatter lockout 180 → 120 |
| 9 | `sys_hull_ram_prow` | hull | Ramming Prow | While shielded, ramming non-boss air with max HP ≤ 200 deals 20_000 SubHp (a kill) and shoves heavier craft 48 px. Afterburner dashes ram along their swept path. 0 Capacitor on ram kills |
| 10 | `sys_hull_graze_battery` | hull | Graze Battery | Your Capacitor fills **only** from grazes, at 3×; kills, medals, surplus P and trickle pay 0. Co-op: while your partner is Alive, shieldless and within 64 px, your graze credit fills *their* gauge instead |
| 11 | `sys_warhead_carpet_run` | warhead | Carpet Run | The bomb becomes a run: 6 blasts of 28 px radius walk from your plane to the top of the screen, one every 8 ticks, each erasing bullets and hitting enemies inside; the bomb's total boss damage and cap are unchanged. I-frames unchanged |
| 12 | `sys_warhead_split_charges` | warhead | Split Charges | Bomb stock counts in **half-charges**: max ×2, pickups +2, a full fragment gauge mints 1. Each half-charge blast has half radius, half boss damage and 45 i-frame ticks. HUD shows halves |
| 13 | `sys_warhead_demolition` | warhead | Demolition Charges | Bombs deal 3× damage to boss turrets and hardpoints (cores unchanged; still capped). A bomb that destroys a hardpoint refunds half a bomb (half the fragment gauge; one full half-charge with Split Charges) |
| 14 | `sys_tac_point_defense` | tactical | Point-Defense Drone | Unchanged dart cadence (24 ticks); targets ordnance within 96 px of **you or your partner** |
| 15 | `sys_tac_salvage_rig` | tactical | Salvage Rig | Kills stop paying you Capacitor directly. Air kills and heavy ground kills (max HP ≥ 200) drop a shield cell worth 1.5× the enemy's `capacitorValue`, collected by touch or magnet by whoever reaches it |
| 16 | `sys_tac_gold_rush` | tactical | Gold Rush | Medal chain cap ×2.5 → ×4.0, but a missed medal resets the chain to ×1. Medals collected in the top third of the playfield advance the chain two steps |

Retired: Aegis Cell, Reinforced Capacitor, Aegis Ramming Prow, Cryo-Cooled Cells, Vector Thrusters, All-Weather Stabilizers, Ordnance Rack, Napalm Barrage, Bomb Shrapnel, EMP Harvester, Graze Radar, Graze Siphon, Kill Surge, Emergency Bulwark, Tractor Array, Ace Telemetry. Static Discharge was cut by the owner. (S5 Cryo chill/wind keep their base behavior; there is no longer a resist Module.)

**Economy:** `MAX_SYSTEM_MODULES = MAX_MODULE_BAYS = 6`; `MAX_ACTIVE_MODULES = 1`. Offers draw 3 cards from 3 different categories (fewer if the eligible pool can't). The first Module offer of a run guarantees one Active; once a pilot holds an Active, at most one Active appears per offer, and picking it replaces the held Active. Threat 5 keeps 2 cards. A pick with 6 bays full opens the SWAP drawer (now 2×3). Rerolls unchanged.

## 6. Overhaul catalog (45)

★ = the family's identity card. "Focused" = FOCUS held this tick. Numbers are first-pass; seats tune them to pass the band and TTK envelope. Boss-part JAM uses §4.3 rules. All bonus damage is normalized and calibrated through the existing boss rail.

### VX-5 Volt Wasp (`wpn_seeker`) — the swarm hits what you choose

| Card | Effect |
| --- | --- |
| `guidance_1` ★ Laser Guidance | While focused, a reticle sits 120 px ahead of you; newly launched missiles fly to the reticle point instead of homing and strike whatever part is there. Unfocused: normal homing |
| `guidance_2` Long Lock | Holding Focus pushes the reticle out to 220 px over 60 ticks; guided cruise missiles shred 25% armor on boss turrets and hardpoints |
| `guidance_3` Designator Beacon | Holding the reticle on one target for 60 ticks plants a 300-tick beacon on it; every missile you fire, focused or not, prioritizes the beacon target |
| `static_1` ★ Graze Lock | Grazing a bullet MARKs its source enemy for 180 ticks; homing missiles prefer targets you marked |
| `static_2` Counter-Battery | Grazing a bullet from a marked enemy JAMs it for 20 ticks (scale 0); boss turrets/hardpoints via the boss-part rule |
| `static_3` Lightning Rod | Each graze immediately launches one micro from your next salvo at that bullet's source (the next salvo loses that micro; DPS-neutral) |
| `escort_1` ★ Interceptor Micros | One micro per salvo targets enemy ordnance within 140 px of you **or your partner** before anything else (cuts it) |
| `escort_2` Picket Line | Interceptors with no ordnance loiter 40 px ahead of you for 120 ticks as an ordnance-cutting screen, then dive the nearest enemy |
| `escort_3` Escort Ring | Up to 6 drones orbit you and **cut ordnance**; while your partner is within 96 px, 3 of them orbit the partner instead |

### PL-7 Prism Lancer (`wpn_beam`)

| Card | Effect |
| --- | --- |
| `rail_1` ★ Collimator | While focused, all prism lanes fuse into one double-width rail (total damage preserved) |
| `rail_2` Harmonic Lock | A target held under the focused rail for 60 ticks is JAMmed at 50% fire rate while it stays held |
| `rail_3` Rail Cannon | After 90 ticks of unbroken focused fire the rail discharges a slug that pierces every part in its line and **hits the core at full rate through live hardpoints**; the counter then resets |
| `refr_1` ★ Strafe Prism | Unfocused, the beam bends up to ±14° toward your strafe direction (`steerBps`); it straightens as you stop |
| `refr_2` Prism Split | Beam hits split into two ±18° non-boss rays (max 16 live) |
| `refr_3` Mirror Walls | Side walls reflect your beam once. Co-op: a beam passing through your partner's plane refracts into a 3-ray fan from their position |
| `arc_1` ★ Tesla Link | A damaging arc joins you to your partner while within 140 px; solo, to Tesla nodes your core drops on non-boss kills (180 ticks each, max 3). The arc hits air it crosses and cuts ordnance |
| `arc_2` Live Nodes | Kills along the arc drop fresh nodes; the arc also hits ground units it crosses |
| `arc_3` Tesla Web | Nodes last 300 ticks (max 4) and link to each other and to both pilots |

### FS-2 Cyan Shrike (`wpn_spread`)

| Card | Effect |
| --- | --- |
| `buckshot_1` ★ Choke | While focused, the fan collapses to 15° total; pellets deal +20% within 72 px and −20% beyond 160 px |
| `buckshot_2` Overpressure | Choked hits within 64 px JAM the target: non-boss 40 ticks (scale 0), boss turrets/hardpoints via the boss-part rule |
| `buckshot_3` Breach Cannon | Choked volleys within 96 px of their target fuse into one breaching slug that ignores armor and passes through a boss part into the part behind it (the core's hardpoint reduction still applies) |
| `slipstream_1` ★ Kinetic Fan | Unfocused, the fan skews up to 20° toward your strafe direction (`steerBps`); flying forward adds 25% pellet speed and reach |
| `slipstream_2` Wall-Bank | Pellets bounce once off the side walls and deal +30% after a bounce |
| `slipstream_3` Slipstream Blades | Up to 6 orbiting blades cut ordnance and air; orbit radius grows with speed (22 px still → 48 px at full speed) |
| `flak_1` ★ Flak Screen | Pellets airburst within 18 px of enemy ordnance and cut it |
| `flak_2` Flak Puffs | Airbursts leave 40-tick puffs (16 px) that cut ordnance and damage air passing through |
| `flak_3` Flak Curtain | Pellets that reach full range burst into a flak line that holds for 60 ticks across your fire width (cuts ordnance, damages air) |

### HG-9 Torch Bulwark (`wpn_flame`)

| Card | Effect |
| --- | --- |
| `lance_1` ★ Jet Lance | While focused, the cone narrows to 50% with +40% reach and +1 pierce |
| `lance_2` Heat Build | Every 30 ticks of unbroken Focus adds a heat step (max 4): +20% damage vs non-boss per step; boss damage rises with heat inside the band. Releasing Focus dumps heat; dashes and Strafe Rails keep it (owner playtest, D-075; replaced Pressure Build) |
| `lance_3` White Heat | Heat climbs to 8 steps (+160% vs non-boss). At full heat hits ignite non-boss targets; a burning unit that dies bursts into a 32 px fireball against nearby air, which can chain. Ignite, burn and fireballs deal 0 boss damage (D-075; replaced Sunspear) |
| `napalm_1` ★ Scorched Earth | Flames leave 180 ticks of burning ground; non-boss ground units and turrets inside are JAMmed (scale 0) |
| `napalm_2` Slag Anchors | Holding still for 30 ticks plants a slag anchor at your flame's range end (max 4); anchors pulse fire and keep the ground jammed |
| `napalm_3` Firewall | Anchors link into a wall of fire: air crossing it ignites and enemy bullets crossing a link slow to 65% (slow-field segments) |
| `backdraft_1` ★ Ordnance Cutter | Kept: flames cut missiles, mines and rockets |
| `backdraft_2` Return to Sender | Cut missiles and rockets fly back at their launcher as your shots (`reflectOrdnance`); cut mines burst in place against air |
| `backdraft_3` Thermal Aegis Ring | Kept: up to 6 orbiting flame cutters; while your partner is within 96 px the ring orbits the midpoint of you both at a wider radius |

### MK-I Fire Shark (`wpn_flamer`)

| Card | Effect |
| --- | --- |
| `dragon_1` ★ Dragon Core | While focused, the flanks stop sweeping and fuse forward into the core (+1 pierce) |
| `dragon_2` Dragon Lance | The focused core gains 25% armor penetration and +20% within 120 px |
| `dragon_3` Dragon Breath | After 90 ticks of unbroken Focus, every tendril surges into a 72-tick furnace wall that cuts ordnance; repeats every 180 ticks while Focus is held |
| `hydra_1` ★ Hydra Steering | Unfocused, the flanks lean against your movement (`steerBps`): weave left and they sweep right across the centre |
| `hydra_2` Wide Wings | Sweep arc widens with your speed (+10° at full speed); flanks leave a 60-tick burning trail that hits air |
| `hydra_3` Fire-Ring Whirls | Up to 6 orbiting fireballs that **cut ordnance**; while you move they stream behind you as a burning wake |
| `nova_1` ★ White-Hot | For 360 ticks after a bomb, flames burn white-hot: full sweep width, +1 pierce, cut ordnance |
| `nova_2` Recycler | Kills during White-Hot fill bomb fragments 2×, at most one bomb back per White-Hot window |
| `nova_3` Solar Flare | Each bomb leaves a 240-tick solar anchor at its centre that pulses fire and pulls pickups; the partner's shots passing through it ignite |

## 7. Doctrine Kits (15, F1a)

One kit per family, 6 Modules each (first Module = an Active, chassis-legal). Overhaul order: primary I, primary II, secondary I, primary III, secondary II.

| Kit ID | Name | Primary / secondary | Modules (in order) |
| --- | --- | --- | --- |
| `kit_seeker_guidance` | Designator | guidance / static | echo, strafe_rails, knife_edge, heavy_plating, point_defense, tractor |
| `kit_seeker_static` | Graze Conductor | static / guidance | stasis, knife_edge, graze_battery, strafe_rails, point_defense, heavy_plating |
| `kit_seeker_escort` | Escort Carrier | escort / guidance | echo, point_defense, reactive_armor, tractor, salvage_rig, heavy_plating |
| `kit_beam_rail` | Pin & Pierce | rail / refr | echo, strafe_rails, demolition, split_charges, knife_edge, heavy_plating |
| `kit_beam_refr` | Prism Sweeper | refr / rail | afterburner, strafe_rails, reactive_armor, gold_rush, tractor, heavy_plating |
| `kit_beam_arc` | Tesla Weaver | arc / refr | hijack, point_defense, salvage_rig, gold_rush, tractor, reactive_armor |
| `kit_spread_buckshot` | Knife Fighter | buckshot / slipstream | afterburner, ram_prow, heavy_plating, gold_rush, split_charges, tractor |
| `kit_spread_slipstream` | Slipstream Ace | slipstream / buckshot | afterburner, strafe_rails, knife_edge, ram_prow, carpet_run, salvage_rig |
| `kit_spread_flak` | Flak Wing | flak / slipstream | stasis, point_defense, carpet_run, knife_edge, reactive_armor, salvage_rig |
| `kit_flame_lance` | Siege Lance | lance / napalm | echo, strafe_rails, demolition, reactive_armor, ram_prow, salvage_rig |
| `kit_flame_napalm` | Scorched Earth | napalm / lance | stasis, strafe_rails, demolition, carpet_run, reactive_armor, tractor |
| `kit_flame_backdraft` | Missile Eater | backdraft / lance | hijack, reactive_armor, ram_prow, point_defense, carpet_run, tractor |
| `kit_flamer_dragon` | Dragon Rider | dragon / hydra | stasis, knife_edge, strafe_rails, graze_battery, reactive_armor, point_defense |
| `kit_flamer_hydra` | Hydra Weaver | hydra / dragon | afterburner, ram_prow, heavy_plating, knife_edge, split_charges, tractor |
| `kit_flamer_nova` | Firebomber | nova / hydra | afterburner, carpet_run, split_charges, demolition, salvage_rig, gold_rush |

(Module names above are short for the `sys_*` IDs in §5.) `KIT_BY_WEAPON` in `tests/sim/bots/balanceHarness.ts` points at each weapon's family-0 kit.

## 8. Test and freeze policy

- Seats never run `pnpm freeze:sim -- --write` or edit freeze pins/goldens. The integrator re-freezes once per wave on the integrated SHA with a recorded reason.
- Expected red in a seat branch until the integrator re-freezes: `tests/sim/v07Freeze.test.ts` (`CONTENT_HASH`, `SIM_SCHEMA_VERSION`) and `tests/sim/determinism.test.ts -t golden`. Everything else in the seat's area must be green; report any other failure with its cause.
- W1 known limitation: with old card logic gated, every Overhaul build equals the plain weapon until W2. If `v07TtkEnvelope` or a Classic/Core pacing suite goes out of envelope **only** because of that, report it; do not retune enemies or bosses.
- Every seat adds focused tests for its own mechanics (new files under `tests/sim/`, `tests/content/`, `tests/ui/`, `tests/render/`). `tests/QUARANTINE.md` stays empty; no `.only`.

## 9. Acceptance per seat

Run in the seat worktree with the assigned port, preserving exit codes (`set -o pipefail`):

```
pnpm install --frozen-lockfile
pnpm check:boundaries && pnpm typecheck
pnpm exec vitest run <owning suites + new suites>
PLAYWRIGHT_PORT=<port> pnpm verify:fast   # W1 seats and M2 (player-visible)
```

Weapon seats additionally: `pnpm exec vitest run tests/sim/v07Balance.test.ts tests/content/v07TtkEnvelope.test.ts tests/content/budgets.test.ts tests/render/readability.test.ts` green for their weapon, plus `pnpm sim:probe -- --stage sec_4_scorched_dune --seeds 7,8 --bot average --weapon <weapon>` completing without errors.

Handoff (task report, under 400 words): status, base and head SHAs, changed paths, registry/state/param additions, commands with exit codes, expected-red tests, open needs routed to the integrator.

## 10. Integration log

| Step | SHA | Notes |
| --- | --- | --- |
| Plan commit | `49efba6`, `41175c5` | Base for W1 (seat branches renamed flat: `refit-v2/…` clashes with the `refit-v2` ref) |
| W1 merge | `33b1e42`, `4e3776c` | F1b then F1a; six test-only conflicts (ID renames) resolved by combining both sides |
| W1 integration | `0e4ecbc` | `onGraze` / `onBomb` handler hooks, dead kill-chain grace field dropped, schema 7 pins, re-freeze `CONTENT_HASH` 367_953_586 + 16 goldens. Known red until W2: `v07Balance` classic_s3 beam (4_233 t), `v07TtkEnvelope` Classic cells + extremes, 7 `v07Baselines` Capstone coverage pins; F1b lowered the `readability` Wasp floor 9_000 → 7_000 (restore in W3) |
| Pre-W2 | `fef5915` | Shot flags `coreArmorBypass` / `bossPartPierce` honoured in `combat.ts`; Phantom Echo fire-origin rule in the W2 contract; goldens re-frozen (hash-only) |
| W2 merge | `2cc58e0`, `3bb7e29`, `8db4319`, `2789f1d`, `6c01e24`, `249ce47` | M2, then WS, WF, WB, WW, WK. Conflicts in `weapons/index.ts`, `overhaulPreview`, `overhaulPrimitives` resolved by combining both sides |
| W2 integration | `5b92e89` | Interceptor Micros boss delta 400 → 500 bps (classic_s7 Wasp cell was 70.48 s). Re-pinned `v07Baselines` Capstone coverage (worst case Fire Shark 32_926 px, 0.3387), TTK extremes core min 33.45 s, `readability` sanity floor 8_000 (F1b's 7_000 raised back; Wasp+Wasp worst is 8_458 px with the new Capstones, below the old 9_000). Re-freeze `CONTENT_HASH` 2_525_250_172 + goldens |
| Main merge | `8bba425` | Co-op relay work from `main`; no conflicts |
| W3 docs | `e1b1a0e` | `CORE_DESIGN.md` §2–§9, `ARCHITECTURE.md` bay grid and SFX line, ledger guards for D-067/D-070–D-073. `verify:v1` green (146 files, 3,210 tests) |
| W4 council | — | 5 read-only seats on `e1b1a0e`: 1 block, 4 ship-after-fixes. Determinism, schema coverage, JAM/slow rails held. Confirmed: Carpet Run bomb-window bypass, second run erasing the first, Demolition refund per blast, Solar Flare anchor consumed on contact, Gold Rush clipped by the sortie cap, piercing slugs over the 1.35× band, Echo calibration and Harmonic Lock origin, Harmonic Lock rank-3 regression, plus co-op/HUD minors |
| W5 fixes | `a24e50f`, merges of `refit-v2-w5-combat` and `refit-v2-w5-weapons`, (this commit) | Integrator: Gold Rush lifts the sortie cap by the chain delta, SWAP half-charge warning, fitted-Active HUD cooldown, orbiters kept through the deathbomb window. Seats: C1–C10 and W1–W7 (see the seat reports). New state `bossCarrySub`, `fireOwnerX/Y`, `demolitionRefunded`. Re-freeze `CONTENT_HASH` 844_924_643 + 16 goldens. Open owner calls: Demolition's 3× hardpoint damage per budget unit (D-073), a live hardpoint in front of the core now soaking the Rail Cannon slug (D-072) |
| W6 LANCE | merge of `refit-v2-w6-lance`, (this commit) | Owner playtest: LANCE II/III became Heat Build / White Heat (D-075). Heat stamped on shots (`heatSteps`); ranks II/III boss share scales with heat (Torch builds 1.040–1.305× in `v07Balance`); burn and fireballs non-boss only; new `onBurnKill` hook. Capstone chip contrast fix in the cabinet CSS. Re-freeze `CONTENT_HASH` + 16 goldens |
| W7 ordnance | `6b797fb`, `b860651` | Owner playtest: enemy mines and bombs were hard to read over the S2 sea. Ordnance is now light gunmetal with a charcoal shadow side, a 1 px dark outline and a stronger warhead dot; `ordnanceContrast` checks ≥0.7 over the S2 sea and ≥0.5 over every stage colour. Render only: no sim, content or pin change |
| W9 text fit | merge of `refit-v2-w9-textfit`, `abf974a` | Owner report: cards cut text with "…". Measured slot limits for solo and 2P (title · subtitle ≤ 34, summary ≤ 95 characters, SWAP header 2 lines in 2P); `refitCardText` Vitest guard and `refitTextFit` Chromium spec; "Capstone —" prefix dropped (the badge says it); 12 summaries shortened; 3 CSS slot fixes. Re-freeze `CONTENT_HASH` 2_831_321_808 + 16 goldens (contentHash only) |
| E2E sweep | `fe4e2c1` | Full Chromium suite (not in `verify:v1`): `v07-E4` still expected 8 SWAP bays, `v01b-G1` hard-coded the Backdraft family index. Both fixed; 53/53 pass |
