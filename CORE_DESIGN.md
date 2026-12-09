# FIRE SHARKER — Core Design Document

> **Version:** 0.8 (Visual Overhaul on v0.7 "Zero-Hangar Arcade" — Weapon-Bound Aircraft & Build-Defining Refits)
> **Genre:** Vertical-scrolling military shoot-'em-up / hybrid Toaplan stage warfare + modern danmaku bosses, with an in-run arcade buildcraft layer and **zero persistent meta-progression**.
> **Spiritual lineage:** *Fire Shark* (*Same! Same! Same!*, Toaplan 1989 international 2P arcade / 1990 Sega Mega Drive YM2612 port), including an authentic 10-Stage Classic Campaign.
> **Platforms:** Browser-first static web app (60 Hz deterministic sim, keyboard + gamepad, local 2-player simultaneous co-op), optional Tauri v2 desktop shell.
> **Implementation plans:** [`IMPLEMENTATION_PLAN_V0.7.md`](./IMPLEMENTATION_PLAN_V0.7.md) holds the v0.7 phase history and per-card Overhaul / Module tables; [`IMPLEMENTATION_PLAN_V0.8.md`](./IMPLEMENTATION_PLAN_V0.8.md) records the v0.8 visual overhaul and outcome. This document is the design constitution; technical contracts live in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## 1. High Concept

**Fire Sharker** is a pure arcade shooter. You pick one of **five weapon-bound aircraft** on the **Flight Deck**, launch, and everything you become happens inside that run: `P` icons raise your weapon from Lv 1 to Lv 6, and between stages the **Refit Bay** lets you choose **Weapon Overhauls** (what your weapon *does*) and **System Modules** (how your plane survives and scores). A run ends in victory or a fiery crash, the Debrief shows the build you flew, and the next run starts from the same clean slate.

There is no persistent currency, no shop, no unlock tree that makes you stronger. What persists is **access and pride**: Boss Practice and Drop-In entry points you earned by reaching or beating bosses, Threat Ranks 0–5 after your first full clear, a 30-badge Threat grid, high scores, best times and your last Boss Practice build.

---

## 2. Non-Negotiable Design Principles

1. **Dodging Is Sacred (No HP Bar).** An unshielded hit destroys the aircraft. Shields are binary charges with hard ceilings (§3.3); no build can face-tank patterns. Modules never grant shield charges beyond the chassis ceiling, extra lives, bullet erasure or Capacitor-floor bypasses (compile-time literals in `systemModules.ts`).
2. **Pure Arcade Loop (Zero Hangar, Zero Meta).** Every run starts identical for a given plane. Nothing earned in a previous run changes your numbers in the next one. Score replaces every former currency.
3. **P = Power, Overhaul = Form.** The Lv 1–6 `P` curve is the *only* source of raw weapon power. Overhauls change shot *shape and behavior*; their boss DPS is empirically bounded so every one of the 60 legal end builds lands in `[1.00×, 1.35×]` of the plain weapon.
4. **Zero Hit/Death Power Loss.** Since v0.4, P-levels, Overhauls and Modules never drop on a shield shatter or a death.
5. **Readability Above Spectacle (Toaplan Palette Law).** Vibrant sunlit terrain underneath, opaque white-cored player fire in the middle (`1.0` solo / `0.85` in 2P, adjustable `50–100%`), the exclusive magenta/white enemy-bullet hue verified by measured colour separation across all five colour-vision modes, and the true-scale core hitbox always on top (§8.1). Opaque player-fire core coverage is capped at `≤ 50%` (`48,600 px`) even for the 2P Lv 6 worst case.
6. **Respect the Player's Time.** A Core campaign is 6 sectors with exactly **6 Refit modals** in the whole run; Classic has 9 short post-stage pauses. Drop-In and Boss Practice open with a full build injected at tick 0 (**0 tick-0 modal clicks**).
7. **Determinism.** Every gameplay decision (including every Refit pick and reroll) is a replay-recorded command against a fixed-point 60 Hz simulation; the same inputs always reproduce the same `finalStateHash`.

---

## 3. Core Gameplay, Survival & Scoring

### 3.1 Combat Identity
* **Stages:** Methodical Toaplan military warfare — tanks, bunkers with opening shutters, armored trains, naval cruisers, flanking air wings, crisp aimed salvos.
* **Bosses:** Multi-part war machines whose phases escalate into readable geometric bullet patterns.
* **Altitude Rule:** Ground and sea units never collide with the aircraft. Only airborne craft, airborne boss hulls and enemy projectiles threaten you.
* **Split hit radii:** Enemy **shot-hit radii** grow with drawn sprite size (42% of the smaller opaque dimension, never below the authored body radius) so player fire connects across the visible hull, while **body-contact radii** stay compact and player core hitboxes stay `1.50–2.25 px`.
* **Off-screen entry & turret-origin fire:** Large enemies and non-catapult boss adds slide smoothly into view from fully off-screen (intangible until reaching their authored entry point) instead of popping in at the playfield edge. Multi-turret ships and heavy units fire from their drawn turret and muzzle positions rather than mid-deck (falling back to hull centre only if a muzzle is still off-screen).
* **Combat hit-stop:** Brief whole-world impact freezes land on heavy kills (`2` ticks), boss part breaks (`4` ticks), Smart Bombs (`4` ticks), and boss death (`8` ticks), with tap-and-release inputs latched across frozen ticks so no press is eaten; visuals soften under reduced-motion.
* **No hidden rank:** Difficulty changes only through stage progression and the player-chosen Threat Rank (§5.4).

### 3.2 Controls & Precision
* **Playfield:** `270×360` logical px (3:4) inside a `540×720` backbuffer, presented with zero vertical chrome and centered between two HUD sidebars at 16:9 (`auto` scale defaults to the largest whole logical scale — 2× at 720p, 3× at 1080p, 4× at 1440p — falling back to sharp fractional fill only if integer scaling would waste >15% of the well; UI fits `1280×720` with zero scroll).
* **Movement:** Instant 8-way, zero inertia; analog sticks quantize to 8-way octants with a configurable deadzone. Base speed is per plane (§4.1).
* **Focus (hold):** Exactly **50% speed** (`focusSpeedFx = moveSpeedFx >> 1`, with `moveSpeedFx` quantized even), reveals the true-scale core hitbox above every effect; it never shrinks the hitbox. An *Always Show Hitbox* accessibility toggle exists.
* **Fire (hold):** Autofire at the optimal rate; zero mash penalty. **There is no weapon swap and no secondary weapon** — your plane *is* your weapon.
* **Smart Bomb:** Tap for an immediate blast or hold up to 0.5 s (`30` ticks) to project it further up-screen. Spends stock immediately, grants `1.5 s` i-frames (`90` ticks, no graze/Capacitor credit), erases standard enemy bullets, deals a capped burst to bosses, never breaks the medal chain. A **3-tick deathbomb window** saves same-tick lethal hits. Stock is per chassis (§4.1); bombs refill from pickups and from the Bomb-Fragment gauge.
* **Active button (`AFTERBURNER`):** Fires the *Afterburner Thrusters* module's dash (`10` ticks, `180`-tick cooldown, swept collision, **0 i-frames**). It does nothing without that module.

### 3.3 Survival Budget
* **Shield charges:** 1 on every chassis except the HG-9 Torch Bulwark (2, launches full). *Aegis Cell* adds +1 (starts empty, hidden on the Bulwark), so the absolute ceiling is **2**.
* **Capacitor:** Charged by kills, medals, grazing and a small scrolling trickle (paused during bosses). Modifiers stack additively up to `MAX_CAPACITOR_BONUS_BPS = +50%`. One charge mints at a time with a hard floor of **`1,920` ticks (32 s)** (`2,400` ticks / 40 s baseline; *Cryo-Cooled Cells* is the only reducer). Overflow at full charge feeds the Bomb-Fragment gauge.
* **Shatter:** Absorbs one hit → `0.9 s` i-frames (`0.5 s` if chained within 5 s), **3.0 s Capacitor lockout** (`2.25 s` with *Reinforced Capacitor*, floor 2.0 s) and a small fixed zero-credit defensive pulse. Pulse-erased bullets pay 0 score, 0 graze, 0 Capacitor and deal 0 damage.
* **Zero-credit i-frames:** No graze or Capacitor gain during any invulnerability window (shatter, respawn, bomb).
* **Lives & extends:** 3 lives on every chassis. Up to **2 extends** per sortie, at fixed raw medal counts **30** and **75**.
* **Death:** Spend a life; in-place respawn with `2.0 s` i-frames and 0 shield charges. Weapon level, Overhauls, Modules and bombs are kept.

### 3.4 Score, Grazing & Anti-Stall
* **Grazing:** Each enemy bullet can be grazed once per pilot inside the plane's graze ring (16–20 px; *Graze Radar* +4 px, clamped 24 px). Continuous beams graze at most once per 30 ticks per logical beam (16-slot zero-GC ring; overflow suppresses credit instead of evicting). Grazing feeds Capacitor, Bomb Fragments and the Sortie Multiplier.
* **Medal chain:** Consecutive medal pickups step the chain by `×0.25` up to `×2.5`; a miss decays it one step (*Kill Surge* adds a 180-tick grace).
* **Sortie Multiplier:** Medal chain + graze/no-hit momentum, capped at `×3.0` at Threat 0 (the cap rises with Threat Rank).
* **Surplus `P` at Lv 6:** pays `1,000` Score + `+5%` Capacitor to the collecting pilot (routed through the normal i-frame/lockout gates). There is no hidden sub-tier and no random overcharge.
* **Boss dismantle:** While any destructible hardpoint lives, the boss core takes **75% reduced damage** (piercing does not bypass it). Every hardpoint pays score; destroying all of them before the core is a **Full Dismantle**, which also pays **+1 Module reroll** to every eligible pilot (cap 3).
* **Anti-stall:** Every boss has a hard timeout (`85–90 s`) after which it retreats and forfeits its remaining dismantle payouts. In S1–S5 a timeout still opens the post-boss Refit Bay (keeping any crate already collected).

---

## 4. The Five Weapon-Bound Aircraft

### 4.1 Roster
Picking a weapon **is** picking a plane: the five aircraft are keyed 1:1 by `WeaponId`. P1 flies the **Crimson** livery and P2 flies **White / Pale Steel with Cyan trim** of the same hull (changed from Amber in v0.8 so P2 never blends into gold enemy fighters or gold medals; fixed, not customisable). All five share 3 lives and pure 50% Precision Dodge.

| Plane | Weapon | Pillar | Logical size | Hitbox | Move / Focus (`Fx`/tick) | Graze ring | Bombs start / max | Shields | Cap rate | Chassis rule |
|---|---|---|---|---:|---:|---:|---|---:|---:|---|
| **VX-5 Volt Wasp** | `wpn_seeker` Volt-Seeker Swarm | Graze / Dodger | `16×16` | **1.50 px** | `704 / 352` | 20 px | **0 / 0** | 1 | 0 | `no_bomb_bay` — bomb pickups pay +1,500 Score and +20% Capacitor (+3,000 Score if shield-full); every full gauge of shield-full overflow pays a +5,000 Score burst |
| **PL-7 Prism Lancer** | `wpn_beam` Emerald Prism Laser | Capacitor / Sniper | `16×28` | 1.75 px | `672 / 336` | 16 px | 1 / 2 | 1 | **+25%** | `overclocked_capacitor` |
| **FS-2 Cyan Shrike** | `wpn_spread` Cyan Storm Fan | Mobility / Skirmisher | `26×16` | 2.00 px | **`736 / 368`** | 16 px | 1 / 2 | 1 | 0 | `close_air_support` — the shooter's non-boss air kills within 64 px pay double kill Capacitor |
| **MK-I Fire Shark** | `wpn_flamer` Fire Shark Flamer | Ordnance / Classic | `20×22` | 2.00 px | `640 / 320` | 16 px | **2 / 3** | 1 | 0 | `heavy_ordnance_bay` — the only native 3-bomb chassis |
| **HG-9 Torch Bulwark** | `wpn_flame` Shark Plasma Torch | Armor / Brawler | `28×26` | **2.25 px** | **`608 / 304`** | 18 px | 1 / 2 | **2** (full) | **−15%** | `dual_aegis_hull` — the only native 2-shield chassis |

The table lists the baseline hull class sizes; in v0.8 all five aircraft are drawn at 1 art px = 1 logical px (`24–42 px` hulls: Wasp `29×29`, Lancer `23×38`, Shrike `37×26`, Fire Shark `34×32`, Bulwark `42×37`) with per-plane edge clamps so wings overhang the playfield edge by at most `2 px`. Hitboxes are drawn true-scale on the dynamic L7 layer with a 45-tick calibration pulse when a pilot (re)enters play and wingtip-arc shield rings sized to the drawn hull. Legacy schematic silhouettes remain verified distinct (aligned silhouette IoU `≤ 0.66`, AABB IoU `≤ 0.70`).

### 4.2 Weapon Power: Lv 1–6 `P` Curve
* `P` icons come from Red Carrier Blimps and elites. The ramp `P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 4, 5]` reaches **Lv 6 (MAX) after 15 `P`**.
* In 2P co-op, every `P` pickup advances both pilots.
* The per-weapon Lv 1–6 damage tables are locked (byte-identical to v0.6).

### 4.3 Weapon Overhauls (45 cards — "Form")
* **5 weapons × 3 firing families × 3 ranks** (`I → II → III Capstone`) = 45 cards, stored per pilot as a 9-bit mask (`bit = family × 3 + rank − 1`).
* **Deterministic offers, 0 RNG, 0 rerolls:** each Overhaul step shows the next available rank of every unfinished family. Once one family reaches Rank III only the other two are offered, so a legal run holds **at most one Capstone**.
* A Core run grants **5 Overhaul picks** (S1–S5); Classic grants 5 (after odd stages 1/3/5/7/9). That yields **12 distinct end builds per plane, 60 in total**, each verified inside **`[1.00×, 1.35×]`** of the plain weapon's boss DPS across 7 distances and Lv 1–6, plus the runtime safety rail `OVERHAUL_BOSS_BUDGET_BPS = 14,500` (1.45×). Non-boss stage procs are uncapped.
* Every card works at every weapon level (Lv 1–6), including Classic's early levels and Boss Practice.
* Three shared zero-GC shot primitives power the behaviors:
  * **N1 `FUSE`** — proximity / timer / range-end / on-hit splitting (child depth ≤ 1; a full sub-shot cap lets the parent fly on unsplit).
  * **N2 `ANCHOR`** — planted pulsing zones (≤ 4 per pilot, 16 px merge-refresh, clamped on-screen).
  * **N3 `ORBIT`** — escort orbiters around the owner (≤ 6 per pilot in legal runs) that cut destructible ordnance and hit non-boss enemies but erase **0** standard bullets.

| Plane | Family 0 | Family 1 | Family 2 |
|---|---|---|---|
| Cyan Shrike (`wpn_spread`) | **FLAK** — Flak Burst → Airburst Fuse → Cluster Barrage | **BUCKSHOT** — Point-Blank Buckshot → Overpressure Core → Breach Cannon | **RICOCHET** — Wall-Bank Fan → Wide Sweep → Blade Escort |
| Torch Bulwark (`wpn_flame`) | **NAPALM** — Napalm Carpet → Anchored Slag → Wildfire Furnace | **BACKDRAFT** — Ordnance Cutter → Cinder Burst → Thermal Aegis Ring | **LANCE** — Jet Lance → Plasma Bolt → Sunspear |
| Prism Lancer (`wpn_beam`) | **RAILBEAM** — Shock-Rail → Harmonic Lock → Rail Cannon | **ARC** — Arc-Chain Laser → Prism Nova → Tesla Pylon | **REFRACTION** — Refraction Prism → Prism Split → Kaleidoscope Array |
| Volt Wasp (`wpn_seeker`) | **MACROSS** — Overlock Swarm → Swarm Echo → MIRV Circus | **BREACH** — Hunter-Killer Breach → Detonator Payload → Breach Beacon | **SALVO** — High-Agility Salvo → Ripple Overclock → Wasp Escort Ring |
| Fire Shark (`wpn_flamer`) | **HYDRA** — Hydra Sweep → Scorch Trail → Fire-Ring Whirls | **NOVA** — Crown Nova → Supernova Crown → Solar Flare Anchor | **DRAGON** — Dragon Core → Dragon Lance → Dragon Breath |

The per-card numbers (radii, caps, ΔDPS budgets) are listed in `IMPLEMENTATION_PLAN_V0.7.md` §2.2 and live in `src/content/weaponUpgrades.ts`.

### 4.4 System Modules (18 single-rank — "Survival & Utility")
* **18 Modules** in 5 categories (Aegis, Thrusters, Ordnance, Capacitor/Graze, Utility). Every Module has **0 weapon damage**, a single rank, no rarity and no rank ladder.
* **8 Module Bays.** A 9th pick opens the **inline SWAP drawer** (2×4 bay grid): replace a bay, or skip and keep the current 8. SWAP clamps held shields/bombs to the new ceilings and preserves running cooldowns. Each bay tile shows what replacing it costs.
* **Chassis eligibility:** the 4 Ordnance Modules are hidden on the Volt Wasp (no bomb bay); *Aegis Cell* is hidden on the Torch Bulwark (already at the 2-shield ceiling).
* **Per-pilot rerolls:** each pilot starts with **1** reroll (**0** in Arcade Pure), earns **+1 per boss Full Dismantle**, capped at **3**. Rerolls draw from an independent per-pilot RNG sub-stream, so one pilot's rerolls never change the other pilot's offers.

| Category | Modules |
|---|---|
| **Aegis** | Aegis Cell (+1 shield charge, starts empty, −15% Cap rate) · Reinforced Capacitor (−45-tick shatter lockout, shatter clears ordnance) · Aegis Ramming Prow (shielded rams hit harder, 0 Cap on ram kills) · Cryo-Cooled Cells (recharge 40 s → 32 s) |
| **Thrusters** | Afterburner Thrusters (`AFTERBURNER` dash, 0 i-frames) · Vector Thrusters (+10% speed) · All-Weather Stabilizers (+5% speed, halves chill and S5 wind) |
| **Ordnance** *(hidden on Wasp)* | Ordnance Rack (+1 bomb max, +15% bomb-fragment gain) · Napalm Barrage · Bomb Shrapnel · EMP Harvester (+150 Score per erased bullet, cap 50) — all with **0 boss-part damage** |
| **Capacitor / Graze** | Graze Radar (+4 px graze ring) · Graze Siphon (+30% graze Cap) · Kill Surge (+25% kill Cap, medal-chain grace) · Emergency Bulwark (+35% Cap while on the last life) |
| **Utility** | Tractor Array (48 px pickup magnet) · Point-Defense Drone (ordnance-only interceptor) · Ace Telemetry (+4 px pickup radius, +50% hardpoint Score) |

### 4.5 The Refit Bay
One modal per stage, with an inline stepper **`[1 OVERHAUL] → [2 MODULE] → [3 CRATE]`** and at most 3 cards per step. In 2P both pilots pick simultaneously with independent cursors; a finished pilot shows *READY — WAITING*, and pilots sitting out or eliminated show a benched badge and forfeit their picks. Overhaul cards have no reroll; Module cards show clamped stat-bar deltas and a per-pilot reroll button.

**Core 6-sector cadence — 6 modals per run:**
* S1–S5: the post-boss Refit Bay offers 1 Overhaul + 1 Module, plus a 3rd Crate Module step if that stage's **Armored Zeppelin crate** was collected.
* Zeppelin crates are **missable**: an escaped Zeppelin or an off-screen crate is gone for good. A crate still on the field at boss defeat is auto-collected; a boss timeout keeps a crate already collected.
* S6: the crate opens its Module pick immediately on pickup; the S6 boss goes straight to Victory.
* Threat 4–5 and Arcade Pure Zeppelins drop a medal cache instead of a crate (so 5 modals at T4–T5); Threat 5 offers 2 Module cards instead of 3.

**Classic 10-stage cadence — 9 short pauses:**
* After Stages 1–9 (including the no-boss Stage 1 clear): odd stages (1, 3, 5, 7, 9) → 1 Overhaul; even stages (2, 4, 6, 8) → 1 Module.
* Zeppelins on Stages 1, 2, 5, 6 and 8 defer an extra Crate Module into that stage's pause (4–9 Modules per run; catching all 5 triggers one SWAP).

---

## 5. Campaigns, Sortie Types & Persistence

### 5.1 Core Campaign (6 Sectors, 3 Acts)

| Act | Sector | Boss | Stage boss-HP multiplier |
|---|---|---|---:|
| I — Coastal Breakout | 1. Emerald Foothills | S-1 Colossus | `1.00×` |
| | 2. Azure Armada | S-2 Dreadnought | `0.94×` |
| II — Iron Heartland | 3. Foundry Rail Corridor | S-3 Rail-Fortress | `0.91×` |
| | 4. Scorched Dune Bastion | S-4 Twin-Hull Leviathan | `0.88×` |
| III — Red Citadel | 5. Frostbound Perimeter | S-5 Cryo-Carrier | `0.88×` |
| | 6. Sky Citadel | S-6 Airborne Otakebi | `0.85×` |

The stage multipliers offset the growing build so that effective Refit-mode boss HP still climbs monotonically (≈ `6,800 → 21,080` HP) and every boss stays inside a **15–70 s** time-to-kill envelope for every legal build, solo and 2P. Each sector alternates fixed set-pieces (locked scroll) with elastic air-transit segments that speed up once their wave is cleared.

### 5.2 Classic 10-Stage Campaign
An authentic 1:1 recreation of the 1990 stage flow: Stage 1 is a takeoff stage with 2 mini-bosses and **no end boss**; Stages 2–10 each end with one of **9 unique Classic bosses** (Harbor Gantry Crawler, Emerald Dreadnought, Rail Siege Dome, Vanguard Hover-Tank, Dune Camo Super-Bomber, Silver Heavy Bomber Wing, Reef Supercarrier, Glacier Hovercraft Trio, Citadel Mega Fortress). Classic uses its own par P-levels (`2, 3, 4, 5, 5, 6, 6, 6, 6, 6`), its own per-stage boss-HP multipliers and the 9-pause Refit cadence (§4.5). The UI labels Classic progress as **STAGE n/10** (HUD *CLASSIC* badge, Pause and Debrief), never *SECTOR*.

### 5.3 Sortie Types (Flight Deck)
* **Campaign** (Core or Classic): full run from the first stage at the selected Threat Rank.
* **Drop-In** (Core, derived): beating the S2 boss opens **Act II**, beating the S4 boss opens **Act III**. You launch with that act's par build (Lv / Overhauls / Modules from `PAR_BUILD_BY_SECTOR`, e.g. S3 = Lv 5 / 2 Overhauls / 4 Modules) shaped by a **Doctrine Kit**.
* **Boss Practice** (derived): every boss you have *reached* is practicable, at a chosen phase and weapon level, with either a Doctrine Kit or **My Last Build** — the weapon level, Overhauls and Modules your most recent real (Campaign or Drop-In, non-Arcade-Pure) run ended with on that plane, saved per plane at settlement. Its HP uses the boss's home-sector multiplier.
* **Doctrine Kits:** 15 curated presets (5 planes × 3 families, e.g. *Missile Circus*, *Railgunner*, *Flak Curtain*, *Dragon Rider*, *Iron Aegis*), each with an ordered Overhaul path and 8 chassis-legal Modules. Kits and My Last Build are injected at tick 0 — no modal.
* **Arcade Pure** (toggle, any sortie type): no Refit Bay, P-levels only, 0 rerolls, Zeppelins drop medal caches; bosses take `ARCADE_PURE_BOSS_HP_BPS = 0.85×` HP to compensate.

### 5.4 Threat Ranks 0–5
* Unlocked by the **first Core S6 clear**; afterwards any rank 0–5 can be selected for any plane.
* Threat is mostly **pattern pressure and build scarcity**, not a sponge: boss HP `1.00 / 1.03 / 1.06 / 1.09 / 1.12 / 1.15×` (≤ 1.15×), attack cooldowns down to `0.78×`, standard bullet speed up to `1.15×` (destructible ordnance and revenge bullets exempt), revenge bullets from Threat 2, no Zeppelin crates from Threat 4, 2 Module cards at Threat 5. The Sortie Multiplier cap rises with rank.
* **30-badge Threat grid:** clearing rank *k* with a plane lights badges 0..*k* for that plane (5 planes × 6 ranks). The Flight Deck shows the total and a 6-cell row per plane.

### 5.5 What Persists (and What Does Not)
The profile (`ProfileSaveV4`) stores only: last plane per pilot, co-op / campaign-mode / Arcade Pure defaults, reached and cleared bosses (which derive Boss Practice and Drop-In access), highest Threat cleared per plane, per-plane practice snapshots (My Last Build), the top-20 high scores, best sector and campaign times, settled run ids, settings and lifetime stats. A **mid-campaign checkpoint** (`RunCheckpointV4`) is written at every stage boundary so a closed tab can resume the run (Core and Classic), guarded by a multi-tab lease.

**Retired in v0.7 (must not return):** the Squadron Hangar and every persistent currency or meta layer from v0.1–v0.6 — the former in-run currency (now Score), the permanent-upgrade shop, challenge contracts, cosmetic livery shop, weapon mastery / evolutions, separate airframes and secondary weapons, the 21 field perks, 12 hangar modules, 30 schematics, named presets, squadron XP/rank, invisible P sub-steps and random overcharges. Arcade Pure is the only surviving challenge toggle. The live combat enemy `enemy_destructible_hangar` is unrelated and stays.

---

## 6. Local 2-Player Simultaneous Co-op
* **Inputs:** 2 gamepads, or keyboard + gamepad (two players on one keyboard is unsupported and warned). `SWAP P1/P2 INPUTS` is available on the Flight Deck launch strip, in Controls and in Pause.
* **Flight Deck:** dual cursors on the plane grid (P1 / P2 tags in each card's visual well, *✓* when READY-locked); both pilots may pick the same plane (P1 Crimson vs P2 White/Steel + Cyan).
* **No friendly fire, no player collision.**
* **Lives & Rescue Beacon:** each pilot has their own 3 lives. A downed pilot drops a Rescue Beacon and redeploys after `4.0 s`; if the partner touches the beacon it snaps to `1.0 s`. At 0 lives a pilot sits out until the next stage. A simultaneous double-down with nothing funded ends the sortie.
* **Economy:** every `P` advances both pilots; kill and medal Capacitor credit both pilots equally; grazing is individual; the medal chain is shared; bombs, Overhauls, Modules and rerolls are per pilot; Full Dismantle rerolls credit the team.
* **Scaling:** boss and turret HP `×1.8`; air formations add flank escorts. Base bullet density never increases.
* **Refit Bay:** simultaneous independent picks (§4.5). The 2P bay fits `≤ 572 px` at `1280×720` in every step, including the 2×4 SWAP drawer.

---

## 7. Flight Deck, HUD & Debrief (UI Contract)
* **`1280×720`, zero scroll, every font `≥ 11 px`.** Flight Deck frame `≤ 696 px`, row content `≤ 638 px`. The cabinet bezel, HUD, and overlays render on one unified integer pixel scale (`--px`: `2px` @ 720p/800p/900p, `3px` @ 1080p, `4px` @ 1440p) with bundled original pixel fonts (`Sharker Pixel`).
* **Attract Screen & Flight Deck:** on launch in a browser, a full-viewport arcade **Attract / `PRESS START` curtain** showcases the 4-layer pixel key art (woven sea, burning coastal harbour with warships, smoke billows, banking hero Fire Shark with animated flame) and swept-fin logotype; any confirm input dismisses it once per session to reveal the **Flight Deck**. The Flight Deck retains the hero art backdrop (≥ 45% banner) and shows Solo / 2P, Core / Classic, Campaign / Drop-In / Boss Practice, Arcade Pure, Threat selector, 5 plane cards (code · pillar line, real integer-scale plane sprite, live shot-pattern preview, chassis rule, Doctrine Kit or *LAST BUILD* line, *★ SAVED* tag on planes with a practice snapshot), the 30-badge Threat grid, and the launch strip (2P READY / SWAP / LAUNCH plus Resume / Discard checkpoint).
* **Combat HUD & In-Field Boss Bar:** zero vertical chrome outside the playfield. A slim arcade **in-field boss bar** overlays the top of the playfield during boss fights (with hardpoint checklist and timeout) and disappears outside boss encounters; stage/sector readouts (*SECTOR* or *STAGE*, Classic `CLASSIC · n/10` badge) and audio alerts live in the side wings alongside score, multiplier, medal chain, sortie badges, per-pilot lives, bombs, shields, Capacitor, weapon level, Overhaul pills, Module icons, and cabinet hardware filler bays.
* **Pause:** sortie tag (`CORE · THREAT 2`, `DROP-IN ACT II`, `BOSS PRACTICE · PH2 · LV 6`, `· ARCADE PURE`), active build per pilot (Overhaul family pills with the Capstone marked, Module list; Arcade Pure shows *P-LEVELS ONLY*), controls, input swap, CRT filter / player-fire opacity / scaling settings, restart and abort.
* **Debrief:** outcome, score and records, telemetry, Threat badge progress, and a balanced two-column build summary per pilot with plane sprites (weapon level, every Overhaul with its rank and Capstone, Module bays `n/8`), replay export.

---

## 8. Visual & Audio Specification

### 8.1 Visual Identity, Palette Law & Layers
* **Visual identity & art direction:** *Fire Sharker* aims for sunlit, saturated Toaplan-era military dioramas on a single `1 art px = 1 logical px` pixel grid (`270×360` playfield in a `540×720` backbuffer). Every stage pairs large, high-contrast flat colour masses and coded woven animated seas with chunky, top-left-lit machines carrying selective `#0b0d1a` shadow-side outlines and long 45° lower-right cast shadows. Weapons fire compact, opaque white-cored streams and bolts backed by additive emissive bloom, multi-stage native explosions (`24/44/72 px` + boss blooms), and opaque ground craters, framed by an industrial gunmetal arcade-cabinet bezel on one integer pixel grid (`--px`) with an optional scanline/CRT filter at `≥ 3×` scale (TATE mode is out of scope).
* **Weapon colour identities:**
  * *Cyan Storm Fan (`wpn_spread`):* vivid electric aqua-cyan bolts with a tight white-hot nose core and dark selective rim (hot-gold variant on Overpressure).
  * *Shark Plasma Torch (`wpn_flame`):* white-hot gold/orange directional teardrop flame waves (`crimson → orange → yellow → white` core, D10), never circular orbs.
  * *Emerald Prism Laser (`wpn_beam`):* dark forest-emerald rimmed neon-green prism columns, rails, and lances with an incandescent mint-white core.
  * *Volt-Seeker Swarm (`wpn_seeker`):* volt-lime dark-outlined missiles with bright heads and compact trails.
  * *Fire Shark Flamer (`wpn_flamer`):* Toaplan scarlet-crimson → orange → yellow → white-hot sweeping flame ribbons with dark-crimson rims and boiling tip crowns (slimmer, semi-translucent side streams so the playfield stays readable).
* **Pickup presentation:** 16×16 1× pixel sprites (6-frame spinning gold medals, `P`, bomb, retrofit crate) render with a dark backing contrast disc/halo and pulsing ring so pickups remain legible over bright terrain and active player fire; pickup spawn X clamps to `[8, 262] px` so edge drops stay collectable.
* **Reserved enemy-bullet hue & separation:** high-luminance magenta/violet (`285°–335°`, forbidden buffer `280°–340°` for `S, V > 0.55`) with a pure white core, crisp 1 px dark rim, and 4-frame strobe — forbidden to terrain, player weapons, flames, pickups, and explosions. Readability over bright terrain (`S, V ≤ 0.90`) is verified by measured OKLab separation (`ΔE ≥ 12` across all five colour-vision modes) rather than clamping the ground dark. Enemy bullets are also shape-coded (orb, diamond, needle).
* **Layer order (bottom → top):** L0 terrain (tile-blitted stages + animated sea & landmarks) → L1 ground FX (contact shadows, opaque craters, scorches `≤ 70%` alpha, wrecks) → L2 ground/sea units & unfiltered airborne shadows (`0.62` alpha) → L3 air units & boss hulls (player planes + airborne bosses below players) → L4 player fire (group-composited at `1.0` solo / `0.85` 2P × user opacity `50–100%`, plus un-dimmed muzzles and additive emissive cores; 2P Lv 6 worst-case opaque-core coverage `≤ 48,600 px` = 50%) → L5 explosions, pickups & destructible ordnance (+ additive flash emissives) → L6 enemy bullets & telegraphs (unfiltered) → L7 dynamic hitbox, Focus brackets, wingtip-arc shield rings, P1 crimson / P2 cyan-steel accents, and graze ring (unfiltered) → L8 floating stencil banners & in-world callouts.
* Destructible ordnance renders as 1× charcoal steel with an ice-white warhead — never magenta, never amber.

### 8.2 Audio
* **20-track YM2612 + PSG-style FM OST:** 13 Core tracks (title, 6 sectors, 3 boss themes, victory, game over, `bgm_debrief`) and 7 Classic tracks (5 stage themes, Classic victory, Classic game over). The former menu theme lives on as `bgm_debrief`.
* SFX: metallic armor pings vs core crunches, boss chain detonations, shield shatter alarm, shield-ready chime, graze ticks, Refit Bay cues.

---

## 9. Release Invariants (v0.7 / v0.8)
* Deterministic replays: `SIM_SCHEMA_VERSION = 6`, `ReplayFileV4`; `CONTENT_HASH` covers every sim-imported table (incl. `ENEMY_ART_GEOMETRY`, re-frozen through R2); golden sector and Classic stage hashes are frozen.
* 60 legal end builds in `[1.00×, 1.35×]`; all boss TTK cells inside `[15, 70] s` live fight time; 0 live timeouts in the balance suite.
* Survival: `≤ 2` shield charges, `≥ 1,920`-tick recharge floor, 0 Capacitor/graze credit in i-frames, Modules with 0 weapon damage.
* Render: Sprite Atlas `≤ 64 MB` VRAM (`≤ 24 MB` per sector pack), total `≤ 128 MB` VRAM, decoded stage tileset `≤ 2 MB` RAM, 0 forbidden magenta, OKLab `ΔE ≥ 12` bullet separation across all 5 colour-vision modes, 2P Lv 6 opaque-core L4 coverage `≤ 48,600 px` (50%).
* UI: `1280×720` zero scroll, fonts `≥ 11 px`, unified `--px` cabinet pixel scale, 0 retired meta vocabulary in rendered UI.
