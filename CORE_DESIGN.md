# FIRE SHARKER — Core Design Document

> **Design:** Zero-Hangar Arcade with weapon-bound aircraft, build-defining refits and committed 1× art.
> **Genre:** Vertical-scrolling military shoot-'em-up / hybrid Toaplan stage warfare + modern danmaku bosses, with an in-run arcade buildcraft layer and **zero persistent meta-progression**.
> **Spiritual lineage:** *Fire Shark* (*Same! Same! Same!*, Toaplan 1989 international 2P arcade / 1990 Sega Mega Drive YM2612 port), including an authentic 10-Stage Classic Campaign.
> **Platforms:** Browser-first static web app (60 Hz deterministic sim, keyboard + gamepad, local 2-player simultaneous co-op), optional Tauri v2 desktop shell.
> See the [architecture](ARCHITECTURE.md) for technical contracts, the [decision ledger](docs/decisions.md) for owner decisions, and the [plan archive](docs/archive/plans/README.md) for phase history.

---

## 1. High Concept

**Fire Sharker** is a pure arcade shooter. You pick one of **six weapon-bound aircraft** on the **Flight Deck**, launch, and everything you become happens inside that run: `P` icons raise your weapon from Lv 1 to Lv 6, and between stages the **Refit Bay** lets you choose **Weapon Overhauls** (what your weapon *does*) and **System Modules** (how your plane survives and scores). A run ends in victory or a fiery crash, the Debrief shows the build you flew, and the next run starts from the same clean slate.

There is no persistent currency, no shop, no unlock tree that makes you stronger. What persists is **access and pride**: Boss Practice and Drop-In entry points you earned by reaching or beating bosses, Threat Ranks 0–5 after your first full clear, a 36-badge Threat grid, high scores, best times and your last Boss Practice build.

---

## 2. Non-Negotiable Design Principles

1. **Dodging Is Sacred (No HP Bar).** An unshielded hit destroys the aircraft. Shields are binary charges with hard ceilings (§3.3); no build can face-tank patterns. Modules never grant shield charges beyond the chassis ceiling, extra lives, bullet erasure outside the bomb or Capacitor-floor bypasses (compile-time literals in `systemModules.ts`). Slowing enemy bullets is allowed only down to 40% speed, never to a stop (D-070).
2. **Pure Arcade Loop (Zero Hangar, Zero Meta).** Every run starts identical for a given plane. Nothing earned in a previous run changes your numbers in the next one. Score replaces every former currency.
3. **P = Power, Overhaul = Form.** The Lv 1–6 `P` curve is the *only* source of raw weapon power. Overhauls change shot *shape and behavior* (including what Focus does, D-068) and never take anything away from the plain weapon; their boss DPS is empirically bounded so every one of the 72 legal end builds lands in `[1.00×, 1.60×]` of the plain weapon, focused and unfocused, with its condition unmet and fully met (D-077, D-097).
4. **Zero Hit/Death Power Loss.** Since v0.4, P-levels, Overhauls and Modules never drop on a shield shatter or a death.
5. **Readability Above Spectacle (Toaplan Palette Law).** Vibrant sunlit terrain underneath, opaque white-cored player fire in the middle (`1.0` solo / `0.85` in 2P, adjustable `50–100%`), the exclusive magenta/white enemy-bullet hue verified by measured colour separation across all five colour-vision modes, and the true-scale core hitbox always on top (§8.1). Opaque player-fire core coverage is capped at `≤ 50%` (`48,600 px`) even for the 2P Lv 6 worst case.
6. **Respect the Player's Time.** Core allows up to eight Refit pauses across ten sectors. Classic schedules nine short post-stage pauses. Drop-In and Boss Practice open with a full build injected at tick 0 (**0 tick-0 modal clicks**).
7. **Determinism.** Every gameplay decision (including every Refit pick and reroll) is a replay-recorded command against a fixed-point 60 Hz simulation; the same inputs always reproduce the same `finalStateHash`.

---

## 3. Core Gameplay, Survival & Scoring

### 3.1 Combat Identity
* **Stages:** Methodical Toaplan military warfare — tanks, bunkers with opening shutters, armored trains, naval cruisers, flanking air wings, crisp aimed salvos.
* **Bosses:** Multi-part war machines whose phases escalate into readable geometric bullet patterns.
* **Altitude Rule:** Ground and sea units never collide with the aircraft. Airborne craft, airborne boss hulls, enemy projectiles and telegraphed lethal hazards threaten you. Those hazards include stage lightning and slag columns and the closing trench walls of the Core S10 finale (D-083).
* **Split hit radii:** Enemy **shot-hit radii** grow with drawn sprite size (42% of the smaller opaque dimension, never below the authored body radius) so player fire connects across the visible hull, while **body-contact radii** stay compact and player core hitboxes stay `1.50–2.25 px`.
* **Off-screen entry & turret-origin fire:** Large enemies and non-catapult boss adds normally enter from off-screen and stay intangible during the lead-in. The third S8 flank bomber starts inside the left edge (see [entry coverage](tests/sim/v06Balance.test.ts)). Multi-turret ships and heavy units fire from their drawn turret and muzzle positions rather than mid-deck (falling back to hull centre only if a muzzle is still off-screen).
* **Combat hit-stop:** Brief whole-world impact freezes land on heavy kills (`2` ticks), boss part breaks (`4` ticks), Smart Bombs (`4` ticks), and boss death (`8` ticks), with tap-and-release inputs latched across frozen ticks so no press is eaten; visuals soften under reduced-motion.
* **No hidden rank:** Difficulty changes only through stage progression and the player-chosen Threat Rank (§5.4).

### 3.2 Controls & Precision
* **Playfield:** `270×360` logical px (3:4) inside a `540×720` backbuffer, presented with zero vertical chrome and centered between two HUD sidebars at 16:9 (`auto` scale defaults to the largest whole logical scale — 2× at 720p, 3× at 1080p, 4× at 1440p — falling back to sharp fractional fill if integer scaling would waste >15% of the well on desktop / fine pointers, or >5% on coarse pointers at `DPR ≥ 2` per D-104; UI fits `1280×720` with zero scroll).
* **Movement:** Instant 8-way, zero inertia; analog sticks quantize to 8-way octants with a configurable deadzone. Base speed is per plane (§4.1).
* **Focus (hold):** Exactly **50% speed** (`focusSpeedFx = moveSpeedFx >> 1`, with `moveSpeedFx` quantized even), reveals the true-scale core hitbox above every effect; it never shrinks the hitbox. An *Always Show Hitbox* accessibility toggle exists. The plain weapons fire the same volley at the same cadence focused or not (D-023). The Volt Wasp's Focus Lock also freezes its pods' offsets and angles while Focus is held, which changes the pattern only while moving (D-097); FOCUS-family Overhauls and Focus Modules give the hold its own behaviour (§4.3, §4.4).
* **Fire (hold):** Autofire at the optimal rate; zero mash penalty. **There is no weapon swap and no secondary weapon** — your plane *is* your weapon.
* **Smart Bomb:** Tap for an immediate blast or hold up to 0.5 s (`30` ticks) to project it further up-screen. Spends stock immediately, grants `1.5 s` i-frames (`90` ticks, no graze/Capacitor credit), erases standard enemy bullets, deals a capped burst to bosses, never breaks the medal chain. A **3-tick deathbomb window** saves same-tick lethal hits. Stock is per chassis (§4.1); bombs refill from pickups and from the Bomb-Fragment gauge.
* **Active button (`ACTIVE`):** Triggers the pilot's one equipped Active Module (*Afterburner Thrusters*, *Phantom Echo*, *Stasis Field* or *Hijack Tether*, §4.4); the HUD labels the button with that Module's name. No Active grants i-frames. [SYSTEM_MODULE_PARAMS](src/content/systemModules.ts) defines durations, gauges and cooldowns. Without an Active Module the button does nothing.

### 3.3 Survival Budget
* **Shield charges:** 1 on every chassis except the HG-9 Iron Bastion (2, launches full). *Heavy Plating* adds +1 (installs empty, costs 10% move speed, hidden on the Iron Bastion), so the absolute ceiling is **2**.
* **Capacitor:** Charged by kills, medals, grazing and a small scrolling trickle (paused during bosses). Modifiers stack additively up to `MAX_CAPACITOR_BONUS_BPS = +50%`. One charge mints at a time. *Graze Battery* and *Salvage Rig* reroute where the Capacitor's charge comes from; neither lowers the recharge floor. Active overflow at full charge feeds the Bomb-Fragment gauge on bomb-capable planes. [systemModules.ts](src/content/systemModules.ts) defines the recharge limits.
* **Shatter:** Absorbs one hit → `0.9 s` i-frames (`0.5 s` if chained within 5 s), **3.0 s Capacitor lockout** (shortened to the `2.0 s` shatter lockout floor by *Reactive Armor*, which also detonates a 72 px blast) and a small fixed zero-credit defensive pulse. Pulse-erased bullets pay 0 score, 0 graze, 0 Capacitor and deal 0 damage.
* **Zero-credit i-frames:** No graze or Capacitor gain during any invulnerability window (shatter, respawn, bomb).
* **Lives & extends:** 3 lives on every chassis. Up to **2 extends** per sortie, from fixed raw medal milestones (**30** and **75**) or designated boss defeats (Core S2 and S6). Both sources share the cap.
* **Death:** Spend a life; in-place respawn with `2.0 s` i-frames and 0 shield charges. Weapon level, Overhauls, Modules and bombs are kept.

### 3.4 Score, Grazing & Anti-Stall
* **Co-op kill credit.** Each eligible pilot receives one Capacitor payout per ordinary kill. Cyan Shrike earns its proximity bonus only on its own qualifying kills. Ram kills give no credit. Salvage Rig redirects the equipped pilot's kill credit into collectible cells on qualifying kills.
* **Grazing:** Each enemy bullet can be grazed once per pilot inside the plane's graze ring (16–20 px; *Knife-Edge* shrinks it to 8 px while focused and pays those grazes 3×). Continuous beams graze at most once per 30 ticks per logical beam (16-slot zero-GC ring; overflow suppresses credit instead of evicting). Grazing feeds Capacitor, Bomb Fragments and the Sortie Multiplier.
* **Medal chain:** Consecutive medal pickups step the chain by `×0.25` up to `×2.5`; a miss decays it one step (*Gold Rush* raises the cap to `×4.0` and lifts the sortie-multiplier cap by the same `+1.5`, but a miss resets the chain to `×1`).
* **Sortie Multiplier:** Medal chain + graze/no-hit momentum, capped at `×3.0` at Threat 0 (the cap rises with Threat Rank).
* **Surplus `P` at Lv 6:** pays `1,000` Score + `+5%` Capacitor to the collecting pilot (routed through the normal i-frame/lockout gates). There is no hidden sub-tier and no random overcharge.
* **Boss dismantle:** A live hardpoint protects cores in its own armor group. Those cores take **75% reduced damage** except from Rail Cannon's armor-bypassing slug. Optional parts in other groups still count toward Full Dismantle. Every hardpoint pays score; destroying all of them by the time the last core falls is a **Full Dismantle**, which also pays **+1 Module reroll** to every eligible pilot (cap 3). A hardpoint destroyed on the same tick as the last core counts; one that leaves the field alive forfeits it. Boss Practice pays no dismantle score or Trophy Boon.
* **Six Trophy Boons (D-083)** reward eligible Core Full Dismantles automatically. S1–S2 grant Iron Grit, S3–S5 Rail Feast, S6 Citadel, S7 Kiln-Heart, S8 Sky-Reef and S9–S10 Sovereign. They use no Module Bay. Split Charges doubles Rail Feast fragment credit.
* **Anti-stall:** Every boss has an authored timeout, after which it retreats and forfeits its remaining dismantle payouts. In S1–S8 a timeout still opens the post-boss Refit Bay (keeping any crate already collected).

---

## 4. The Six Weapon-Bound Aircraft

### 4.1 Roster
Picking a weapon **is** picking a plane: the six aircraft are keyed 1:1 by `WeaponId`. Each plane flies its own signature P1 livery (Volt Wasp: electric wasp yellow-gold + neon volt-lime pods; Prism Lancer: vivid emerald-jade + mint-white dorsal rail; Cyan Shrike: arctic white/silver + electric cyan leading edges; Fire Shark: iconic 1989 crimson red + cream stripes; Iron Bastion: battleship gunmetal steel + solar brass/gold; Cobalt Glaive: royal cobalt blue + ice-silver crescent blades) paired with a deterministic high-contrast P2 wingman livery on the same hull (pearl-white/pale-steel on the colored/dark hulls, deep marine-teal + ice-cyan on Cyan Shrike; fixed, not customisable, D-100). All six share 3 lives and pure 50% Precision Dodge (Option 1 Focus Lock on Volt Wasp freezes trailing pod offsets/angles without altering base volley/cadence/stationary DPS, D-097).

| Plane | Weapon | Pillar | Logical size | Hitbox | Move / Focus (`Fx`/tick) | Graze ring | Bombs start / max | Shields | Cap rate | Chassis rule |
|---|---|---|---|---:|---:|---:|---|---:|---:|---|
| **VX-5 Volt Wasp** | `wpn_seeker` Volt Wing-Pods | Graze / Dodger | `16×16` | **1.50 px** | `704 / 352` | 20 px | **0 / 0** | 1 | 0 | `no_bomb_bay` — bomb pickups pay +1,500 Score and +20% Capacitor (+3,000 Score if shield-full); every full gauge of shield-full overflow pays a +5,000 Score burst |
| **PL-7 Prism Lancer** | `wpn_beam` Emerald Prism Laser | Capacitor / Sniper | `16×28` | 1.75 px | `736 / 368` | 16 px | 1 / 2 | 1 | **+25%** | `overclocked_capacitor` |
| **FS-2 Cyan Shrike** | `wpn_spread` Cyan Storm Fan | Mobility / Skirmisher | `26×16` | 1.75 px | **`784 / 392`** | 16 px | 1 / 2 | 1 | 0 | `close_air_support` — the shooter's qualifying air and ground kills pay 1.5× kill Capacitor within 144 px and 2× within 64 px |
| **MK-I Fire Shark** | `wpn_flamer` Fire Shark Flamer | Ordnance / Classic | `20×22` | 2.00 px | `640 / 320` | 16 px | **2 / 3** | 1 | 0 | `heavy_ordnance_bay` — the only native 3-bomb chassis |
| **HG-9 Iron Bastion** | `wpn_flame` Breach Flak Cannon | Armor / Brawler | `28×26` | **2.25 px** | **`640 / 320`** | 18 px | 1 / 2 | **2** (full) | 0 | `dual_aegis_hull` — the only native 2-shield chassis; strict `150–180 px` (`≤ 50%` screen) hard flak wall with zero Focus reach gain and #1 close-range artillery DPS (`264–1,545 HP/s`, D-098) |
| **KX-6 Cobalt Glaive** | `wpn_chakram` Kinetic Chakram | Tempo / Catcher | `28×11` | 1.75 px | `752 / 376` | 18 px | 1 / 2 | 1 | 0 | `kinetic_catch` — one-pass pure ballistic committed return (`8.5 px/t`, locks straight onto pilot's apex position with zero U-turns); catching core blades within `18 px` stacks Kinetic Tempo (`0..5`: up to `+25%` dmg, `+10%` fire rate, `+20%` speed = `1.375×` DPS, `2.0 s` hold / `0.3 s` drop grace) + `+1%` Cap / `+250` Score on hit-discs; big lateral dodges drop core blades (losing Tempo while letting blades slice behind the pilot) |

The table lists the baseline hull class sizes; in v0.8+ all six aircraft are drawn at 1 art px = 1 logical px (`20–42 px` hulls: Wasp `29×29`, Lancer `23×38`, Shrike `37×26`, Fire Shark `34×32`, Iron Bastion `42×37`, Cobalt Glaive `31×20` crescent flying wing) with per-plane edge clamps so wings overhang the playfield edge by at most `2 px`. Hitboxes are drawn true-scale on the dynamic L7 layer with a 45-tick calibration pulse when a pilot (re)enters play and wingtip-arc shield rings sized to the drawn hull. Legacy schematic silhouettes remain verified distinct across all 15 plane pairs (aligned silhouette IoU `≤ 0.66`, AABB IoU `≤ 0.70`).

### 4.2 Weapon Power: Lv 1–6 `P` Curve
* `P` icons come from Red Carrier Blimps and elites. The ramp `P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 4, 5]` reaches **Lv 6 (MAX) after 15 `P`**.
* In 2P co-op, every `P` pickup advances both pilots.
* The current Lv 1–6 damage tables live in [weapons.ts](src/content/weapons.ts). [budgets.test.ts](tests/content/budgets.test.ts) pins emitted DPS and [v07Freeze.test.ts](tests/sim/v07Freeze.test.ts) pins the content hash.
* **Plane parity and stage HP (D-078):** Threat 0 stage enemies carry 0.50–1.38× HP in Core (S1→S10) and 0.50–1.55× in Classic (C1→C10); bosses keep their own tuning. The planes are balanced by a live sweep (`pnpm balance:sweep`, [verification](docs/verification.md)); the Iron Bastion rewards close-range risk inside `180 px`, the Volt Wasp may lead, and the Prism Lancer may beat the others on bosses.

### 4.3 Weapon Overhauls (54 cards — "Form")
* **6 weapons × 3 firing families × 3 ranks** (`I → II → III Capstone`) = 54 cards, stored per pilot as a 9-bit mask (`bit = family × 3 + rank − 1`).
* **Family grammar (D-069):** family 0 is **FOCUS** (what your focused fire becomes), family 1 is **FLIGHT** (how your unfocused fire answers your movement) and family 2 is **ROLE** (a side system with a co-op angle: ordnance defence, partner links). Rank I is the family's identity card; every later rank builds on it. No family adds a new button.
* **Deterministic offers, 0 RNG, 0 rerolls:** each Overhaul step shows the next available rank of every unfinished family. Once one family reaches Rank III only the other two are offered, so a legal run holds **at most one Capstone**.
* Core grants **5 Overhaul picks** after S1, S3, S5 (twice) and S7. Classic grants one after each odd stage (C1, C3, C5, C7, C9). That yields **12 distinct end builds per plane, 72 in total**, each verified inside **`[1.00×, 1.60×]`** of the plain weapon's boss DPS (Lv 6 at 60 and 140 px in `v07Balance`; off-axis parts, strafing, Lv 1–6 and live White-Hot cells in each plane's `tests/sim/overhauls/` suite), **in both focus states**, at the **floor** (the card's condition unmet) and the **peak** (condition fully met), plus the runtime safety rail `OVERHAUL_BOSS_BUDGET_BPS = 17,500` (1.75×). The analytic TTK envelope uses the floor and the slower focus state, and its ordinary ceiling is 70 s (110 s for both finales), so on slow planes (Lancer, Wasp) floors sit well above the 1.00× band edge (D-076, D-077). Non-boss stage procs are uncapped.
* **Bonus without lock-in (Overhauls v4, D-077):** bonuses are big enough to change how the plane is flown (widened focused flak, ×3 point-blank slugs, pincer crossfire, apex saws, flame walls), and no card costs anything: the other fire mode, the main weapon, reach and boss damage stay at least the plain weapon's. Conditions raise the ceiling, never lower the floor. Focus-charged effects cool or pause when Focus is released instead of resetting, and targeting effects prefer rather than exclude. A few Focus verbs reshape only the focused shot (Choke, Collimator, Dragon Core, Pincer Lock, Return Lance); releasing Focus gives the plain weapon back. A shot carries its condition level (`conditionBps`, 0–10,000) from fire time, and the boss calibration interpolates the declared floor → peak.
* Every card works at every weapon level (Lv 1–6), including Classic's early levels and Boss Practice.
* Three shared zero-GC shot primitives power the behaviors:
  * **N1 `FUSE`** — proximity / timer / range-end / on-hit splitting (child depth ≤ 1; a full sub-shot cap lets the parent fly on unsplit).
  * **N2 `ANCHOR`** — planted pulsing zones (≤ 4 per pilot, 16 px merge-refresh, clamped on-screen).
  * **N3 `ORBIT`** — escort orbiters around the owner or a partner (≤ 6 per pilot in legal runs) that cut destructible ordnance and hit non-boss enemies but erase **0** standard bullets.
* Three shared control primitives let cards answer enemy fire without erasing it:
  * **JAM** — slows or freezes an enemy's attack timers (beams already firing finish). Boss turrets, hardpoints and mini-bosses take a reduced duration and a short immunity afterwards; **boss cores are never jammed** (D-071).
  * **MARK** — tags an enemy for one pilot. No live card applies it since the homing weapon was retired (D-097); the primitive and its serialized fields remain.
  * **Slow fields** — circles or segments where enemy bullets move at no less than 40% speed (D-070). Grazing still works and slowed bullets keep their reserved hue.
* Only *Rail Cannon* hits a boss core at full rate through live hardpoints (D-072).

| Plane | 0 FOCUS | 1 FLIGHT | 2 ROLE |
|---|---|---|---|
| Cyan Shrike (`wpn_spread`) | **BUCKSHOT** — Choke → Overpressure → Breach Cannon | **SLIPSTREAM** — Kinetic Fan → Wall-Bank → Slipstream Blades | **FLAK** — Flak Screen → Flak Puffs → Flak Storm |
| Iron Bastion (`wpn_flame`) | **FLAK WALL** — Airburst Wall → Concussion Shells → Bunker Buster | **BARRAGE** — Recoil Strafe → Drop Mines → Rolling Barrage | **BASTION** — Flak Screen → Counter-Battery → Aegis Flak Ring |
| Prism Lancer (`wpn_beam`) | **RAILBEAM** — Collimator → Harmonic Lock → Rail Cannon | **REFRACTION** — Strafe Prism → Prism Split → Mirror Walls | **ARC** — Tesla Link → Live Nodes → Tesla Web |
| Volt Wasp (`wpn_seeker`) | **VECTOR** — Pincer Lock → Crossfire Lattice → Focus Array | **WHIP** — Pendulum Whip → Brake Snap → Volt Overdrive | **ESCORT** — Pod Cutters → Static Screen → Wingmate Link |
| Fire Shark (`wpn_flamer`) | **DRAGON** — Dragon Core → Dragon Lance → Dragon Breath | **HYDRA** — Hydra Steering → Wide Wings → Fire-Ring Whirls | **NOVA** — White-Hot → Recycler → Solar Flare |
| Cobalt Glaive (`wpn_chakram`) | **SAWLANCE** — Return Lance → Apex Saw → Glaive Guillotine | **SLINGSHOT** — Curve Pull → Catch Chain → Ricochet Slingshot | **AEGIS** — Blade Parry → Slipstream Wake → Wingmate Relay |

Per-card tuning lives in [src/content/overhauls/](src/content/overhauls); [weaponUpgrades.ts](src/content/weaponUpgrades.ts) assembles the catalog. Card text must fit the Refit Bay in solo and 2P: [refitCardTextFit.ts](tests/content/refitCardTextFit.ts) defines the text slots and `tests/content/refitCardText.test.ts` enforces them.

### 4.4 System Modules (23 single-rank — "Build Rules")
* **23 Modules** in 5 categories (Active, Focus, Hull, Warhead, Tactical). Each one changes a rule of play rather than a percentage; the one exception is *Vector Thrusters* (+10% move speed, Focus still exactly half, back by balance-v5). Every Module has **0 weapon damage**, a single rank, no rarity and no rank ladder (D-067, amended 2026-12-11 and 2026-12-19).
* **6 Module Bays, at most 1 Active.** A 7th pick opens the **inline SWAP drawer** (2×3 bay grid): replace a bay, or skip and keep the current 6. Picking an Active while holding one replaces the held Active. SWAP clamps held shields/bombs to the new ceilings and preserves running cooldowns. Each bay tile shows what replacing it costs.
* **Chassis eligibility:** the 4 Warhead Modules are hidden on the Volt Wasp (no bomb bay); *Heavy Plating* is hidden on the Iron Bastion (already at the 2-shield ceiling). Pools: Wasp 19, Iron Bastion 22, every other plane 23.
* **Module boss damage** (the Hijack ram, Demolition Charges) goes through the bomb's boss-damage cap and cooldown (D-073).
* **Per-pilot rerolls:** each pilot starts with **1** reroll (**0** in Arcade Pure), earns **+1 per boss Full Dismantle**, capped at **3**. Rerolls draw from an independent per-pilot RNG sub-stream, so one pilot's rerolls never change the other pilot's offers.

| Category | Modules |
|---|---|
| **Active** *(max 1)* | Afterburner Thrusters · Phantom Echo · Stasis Field · Hijack Tether |
| **Focus** | Strafe Rails · Knife-Edge · Tractor Focus · Dive Planes · Flywheel |
| **Hull** | Heavy Plating · Reactive Armor · Ramming Prow · Graze Battery · Vector Thrusters · Breakaway Mounts |
| **Warhead** *(hidden on Wasp)* | Carpet Run · Split Charges · Demolition Charges · Reserve Pump |
| **Tactical** | Point-Defense Drone · Salvage Rig · Gold Rush · Sabot Core |

The [Module catalog](src/content/systemModules.ts) defines each effect, its caps and the in-game summary.

### 4.5 The Refit Bay
Each eligible stage opens a single modal with one or two steps and up to 3 cards per step. In 2P both pilots pick simultaneously with independent cursors; a finished pilot shows *READY — WAITING*, and pilots sitting out or eliminated show a benched badge and forfeit their picks. Overhaul cards have no reroll; Module cards show clamped stat-bar deltas and a per-pilot reroll button. A Module offer draws its cards from different categories (fewer if the pilot's eligible pool can't fill them), and the first Module offer of a run always includes an Active.

**Core Schedule B (D-085) — 8 pauses across 10 sectors**
* S1, S3 and S7 each offer one Overhaul. S5 offers **`[1 OVERHAUL] → [2 OVERHAUL]`** in the same bay. Each pilot’s second offer reflects their first pick. Taking Rank I makes Rank II available immediately.
* S2, S4, S6 and S8 each guarantee one Module. Collecting a Zeppelin crate in S1, S4, S6 or S8 adds a Module to that sector’s post-boss bay. All other Core Zeppelins drop medal caches.
* Escaped Zeppelins and off-screen crates are lost. A boss defeat collects any crate still on the field. A timeout preserves a crate already collected.
* S9 advances straight to S10. Defeating the S10 boss ends the run in Victory.
* Zeppelin crates remain enabled across all Threat Ranks (0–5, D-096), leaving up to eight Module offers across eight pauses. Threat 5 offers 2 Module cards instead of 3. Arcade Pure replaces crates with medal caches and skips all bays.

**Classic 10-stage cadence — 9 short pauses:**
* After Stages 1–9 (including the no-boss Stage 1 clear): odd stages (1, 3, 5, 7, 9) → 1 Overhaul; even stages (2, 4, 6, 8) → 1 Module.
* Zeppelins on Stages 1, 5, 6 and 8 defer an extra Crate Module into that stage's pause. The Stage 2 Zeppelin drops a medal cache. Both campaigns offer up to eight Modules, including crates; picks past the sixth go through SWAP. [draftSchedule.ts](src/content/draftSchedule.ts) defines the schedules.

---

## 5. Campaigns, Sortie Types & Persistence

### 5.1 Core Campaign (10 Sectors, 5 Acts)

| Act | Sector | Boss | Stage boss-HP multiplier |
|---|---|---|---:|
| I — Coastal Breakout | 1. Emerald Foothills | S-1 Colossus | `0.92×` |
| | 2. Azure Armada | S-2 Dreadnought | `0.94×` |
| II — Iron Heartland | 3. Foundry Rail Corridor | S-3 Rail-Fortress | `0.91×` |
| | 4. Scorched Dune Bastion | S-4 Twin-Hull Leviathan | `0.88×` |
| III — Red Citadel | 5. Frostbound Perimeter | S-5 Cryo-Carrier | `0.83×` |
| | 6. Sky Citadel | S-6 Airborne Otakebi | `0.75×` |
| IV | 7. Volcanic Caldera | S-7 Obsidian Ouroboros | `0.74×` |
| | 8. Tempest Trench | S-8 Tempest Maw | `0.72×` |
| V | 9. Iron Bastion | S-9 The Gatekeeper | `0.70×` |
| | 10. Apex Overlord | S-10 Crimson Sovereign | `0.68×` |

The stage multipliers offset the growing build. [v07TtkEnvelope.test.ts](tests/content/v07TtkEnvelope.test.ts) checks the **(12, 70) s** (up to 110 s for S10 and C10) boss time-to-kill envelope across legal builds in solo and 2P. Each sector alternates fixed set-pieces (locked scroll) with elastic air-transit segments that speed up once their wave is cleared.

### 5.2 Classic 10-Stage Campaign
C1 features mini-boss combat with **no end boss**. Stages 2–10 each end with one of **9 unique Classic bosses** (Harbor Gantry Crawler, Emerald Dreadnought, Rail Siege Dome, Vanguard Hover-Tank, Dune Camo Super-Bomber, Silver Heavy Bomber Wing, Reef Supercarrier, Glacier Hovercraft Trio, Citadel Mega Fortress). Classic uses its own par P-levels (`2, 3, 4, 5, 5, 6, 6, 6, 6, 6`), its own per-stage boss-HP multipliers and the 9-pause Refit cadence (§4.5). The UI labels Classic progress as **STAGE n/10** (HUD *CLASSIC* badge, Pause and Debrief), never *SECTOR*.

### 5.3 Sortie Types (Flight Deck)
* **Campaign** (Core or Classic): full run from the first stage at the selected Threat Rank.
* **Drop-In** (Core, derived): beating S2, S4, S6 and S8 unlocks Acts II, III, IV and V respectively. You launch with that act's par build (Lv / Overhauls / Modules from `PAR_BUILD_BY_SECTOR` in [draftSchedule.ts](src/content/draftSchedule.ts)) shaped by a **Doctrine Kit**.
* **Boss Practice** (derived): every boss you have *reached* is practicable, at a chosen phase and weapon level, with either a Doctrine Kit or **My Last Build** — the weapon level, Overhauls and Modules your most recent real (Campaign or Drop-In, non-Arcade-Pure) run ended with on that plane, saved per plane at settlement. Its HP uses the boss's home-sector multiplier.
* **Doctrine Kits:** 18 curated presets (6 planes × 3 families, e.g. *Vector Wing*, *Pin & Pierce*, *Flak Wing*, *Bunker Buster*, *Rolling Barrage*, *Flak Bastion*, *Dragon Rider*, *Saw Lance*, *Boomerang Ace*, *Relay Guard*), each with an ordered Overhaul path and 6 chassis-legal Modules led by one Active. Kits and My Last Build are injected at tick 0 — no modal.
* **Arcade Pure** (toggle, any sortie type): no Refit Bay, P-levels only, 0 rerolls, Zeppelins drop medal caches; bosses take `ARCADE_PURE_BOSS_HP_BPS = 0.85×` HP to compensate.

### 5.4 Threat Ranks 0–5
* Unlocked by the **first Core S10 clear** or a grandfathered **legacy unlock**; afterwards any rank 0–5 can be selected for any plane.
* Threat is mostly **pattern pressure and tighter drafts**, not a sponge: boss HP `1.00 / 1.03 / 1.06 / 1.09 / 1.12 / 1.15×` (≤ 1.15×), attack cooldowns down to `0.78×`, standard bullet speed up to `1.15×` (destructible ordnance and revenge bullets exempt), revenge bullets from Threat 2, and 2 Module cards at Threat 5 (Zeppelin crates remain enabled across all Threat Ranks, D-096). The Sortie Multiplier cap rises with rank.
* From Threat 2, revenge shots have a 72 px safety radius and exclude secondary splash, burn and shockwave kills. T3 adds part-break retaliation, T4 adds phase-specific attacks and T5 tightens telegraphs. The [D-078 balance sweep](docs/verification.md) tracks boss fights at both T0 and T2.
* **36-badge Threat grid:** `clearedCampaignPlanes` records which planes earned Threat 0. Clearing rank *k* with a plane lights badges 0..*k* for that plane (6 planes × 6 ranks). The Flight Deck shows the total and a 6-cell row per plane.

### 5.5 What Persists (and What Does Not)
The profile (`ProfileSaveV4`) stores only: last plane per pilot, co-op / campaign-mode / Arcade Pure defaults, reached and cleared bosses (which derive Boss Practice and Drop-In access), campaign clears and highest Threat per plane, per-plane practice snapshots (My Last Build), the top-20 high scores, best sector and campaign times, settled run ids, settings and lifetime stats. A **mid-campaign checkpoint** (`RunCheckpointV4`) is written at eligible stage boundaries so a closed tab can resume the run (Core and Classic), guarded by a multi-tab lease.

**Retired in v0.7 (must not return):** the Squadron Hangar and every persistent currency or meta layer from v0.1–v0.6 — the former in-run currency (now Score), the permanent-upgrade shop, challenge contracts, cosmetic livery shop, weapon mastery / evolutions, separate airframes and secondary weapons, the 21 field perks, 12 hangar modules, 30 schematics, named presets, squadron XP/rank, invisible P sub-steps and random overcharges. Arcade Pure is the only surviving challenge toggle. The live combat enemy `enemy_destructible_hangar` is unrelated and stays.

---

## 6. Two-player co-op

Online pilots use separate devices, choose their own refits and share pauses. See [online setup and reconnection](README.md#online-co-op). Local play uses the following controls and shared rules.
* **Inputs:** 2 gamepads, or keyboard + gamepad (two players on one keyboard is unsupported and warned). `SWAP P1/P2 INPUTS` is available on the Flight Deck launch strip, in Controls and in Pause.
* **Flight Deck:** dual cursors on the plane grid (P1 / P2 tags in each card's visual well, *✓* when READY-locked); both pilots may pick the same plane (P1 signature livery vs P2 high-contrast wingman livery, D-100).
* **No friendly fire, no player collision.**
* **Lives & Rescue Beacon:** each pilot has their own 3 lives. A downed pilot drops a Rescue Beacon and redeploys after `4.0 s`; if the partner touches the beacon it snaps to `1.0 s`. At 0 lives a pilot sits out until the next stage. A simultaneous double-down with nothing funded ends the sortie.
* **Economy:** every `P` advances both pilots; kill and medal Capacitor credit both pilots equally; grazing is individual; the medal chain is shared; bombs, Overhauls, Modules and rerolls are per pilot; Full Dismantle rerolls credit the team.
* **Scaling:** boss and turret HP `×1.8`; air formations add flank escorts. Base bullet density never increases.
* **Refit Bay:** simultaneous independent picks (§4.5). The 2P bay fits `≤ 572 px` at `1280×720` in every step, including the 2×3 SWAP drawer.

---

## 7. Flight Deck, HUD & Debrief (UI Contract)
* **`1280×720`, zero scroll, every font `≥ 11 px`.** Flight Deck frame `≤ 696 px`, row content `≤ 638 px`. The cabinet bezel, HUD, and overlays render on one unified integer pixel scale (`--px`: `2px` @ 720p/800p/900p, `3px` @ 1080p, `4px` @ 1440p) with bundled original pixel fonts (`Sharker Pixel`).
* **Attract Screen & Flight Deck:** on launch in a browser, a full-viewport arcade **Attract / `PRESS START` curtain** showcases the 4-layer pixel key art (woven sea, burning coastal harbour with warships, smoke billows, banking hero Fire Shark with animated flame) and swept-fin logotype; any confirm input dismisses it once per session to reveal the **Flight Deck**. The Flight Deck retains the hero art backdrop (≥ 45% banner) and shows Solo / 2P, Core / Classic, Campaign / Drop-In / Boss Practice, Arcade Pure, Threat selector, 6 plane cards (code · pillar line, real integer-scale plane sprite, live shot-pattern preview, chassis rule, Doctrine Kit or *LAST BUILD* line, *★ SAVED* tag on planes with a practice snapshot), the 36-badge Threat grid, and the launch strip (2P READY / SWAP / LAUNCH plus Resume / Discard checkpoint).
* **Combat HUD & In-Field Boss Bar:** zero vertical chrome outside the playfield. A slim arcade **in-field boss bar** overlays the top of the playfield during boss fights (with hardpoint checklist and timeout) and disappears outside boss encounters; stage/sector readouts (*SECTOR* or *STAGE*, Classic `CLASSIC · n/10` badge) and audio alerts live in the side wings alongside score, multiplier, medal chain, sortie badges, per-pilot lives, bombs, shields, Capacitor, weapon level, Overhaul pills, Module icons, and cabinet hardware filler bays.
* **Pause:** sortie tag (`CORE · THREAT 2`, `DROP-IN ACT II`, `BOSS PRACTICE · PH2 · LV 6`, `· ARCADE PURE`), active build per pilot (Overhaul family pills with the Capstone marked, Module list; Arcade Pure shows *P-LEVELS ONLY*), controls, input swap, CRT filter / player-fire opacity / scaling settings, restart and abort.
* **Debrief:** outcome, score and records, telemetry, Threat badge progress, and a balanced two-column build summary per pilot with plane sprites (weapon level, every Overhaul with its rank and Capstone, Module bays `n/6`), replay export.

---

## 8. Visual & Audio Specification

### 8.1 Visual Identity, Palette Law & Layers
* **Visual identity & art direction:** *Fire Sharker* aims for sunlit, saturated Toaplan-era military dioramas on a single `1 art px = 1 logical px` pixel grid (`270×360` playfield in a `540×720` backbuffer). Every stage pairs large, high-contrast flat colour masses and coded woven animated seas with chunky, top-left-lit machines carrying selective `#0b0d1a` shadow-side outlines and long 45° lower-right cast shadows. Weapons fire compact, opaque white-cored streams and bolts backed by additive emissive bloom, multi-stage native explosions (`24/44/72 px` + boss blooms), and opaque ground craters, framed by an industrial gunmetal arcade-cabinet bezel on one integer pixel grid (`--px`) with an optional scanline/CRT filter at `≥ 3×` scale (TATE mode is out of scope).
* **Weapon colour identities:**
  * *Cyan Storm Fan (`wpn_spread`):* vivid electric aqua-cyan bolts with a tight white-hot nose core and dark selective rim (hot-gold variant on Overpressure).
  * *Breach Flak Cannon (`wpn_flame`, D-098):* Gunmetal Steel sabot casings (`#222933 → #566272 → #c8d2dc`) detonating into Solar Brass & Tungsten White-Gold flak airbursts (`#f2ca38 → #fff099 → #ffffff`) strictly inside the `150–180 px` half-screen wall, completely distinct from Fire Shark's scarlet-orange flames.
  * *Emerald Prism Laser (`wpn_beam`):* dark forest-emerald rimmed neon-green prism columns, rails, and lances with an incandescent mint-white core.
  * *Volt Wing-Pods (`wpn_seeker`):* volt-lime dark-outlined twin hull & trailing wing-pod bolts with incandescent cores and translucent pod link tethers (zero homing).
  * *Fire Shark Flamer (`wpn_flamer`):* Toaplan scarlet-crimson → orange → yellow → white-hot sweeping flame ribbons with dark-crimson rims and boiling tip crowns (slimmer, semi-translucent side streams so the playfield stays readable).
  * *Kinetic Chakram (`wpn_chakram`):* Electric Cobalt-Steel spinning crescent blades (`deep cobalt → steel blue → ice-cyan → white-hot rim`, split around the CVD lavender-blue collapse zone so OKLab `ΔE ≥ 12` holds across all 5 vision paths with zero forbidden magenta) with crisp return contrails and catch glints.
* **Pickup presentation:** 16×16 1× pixel sprites (6-frame spinning gold medals, `P`, bomb, retrofit crate) render with a dark backing contrast disc/halo and pulsing ring so pickups remain legible over bright terrain and active player fire; pickup spawn X clamps to `[8, 262] px` so edge drops stay collectable.
* **Reserved enemy-bullet hue & separation:** high-luminance magenta/violet (`285°–335°`, forbidden buffer `280°–340°` for `S, V > 0.55`) with a pure white core, crisp 1 px dark rim, and 4-frame strobe — forbidden to terrain, player weapons, flames, pickups, and explosions. Readability over bright terrain (`S, V ≤ 0.90`) is verified by measured OKLab separation (`ΔE ≥ 12` across all five colour-vision modes) rather than clamping the ground dark. Enemy bullets are also shape-coded (orb, diamond, needle).
* **Layer order (bottom → top):** L0 terrain (tile-blitted stages + animated sea & landmarks) → L1 ground FX (contact shadows, opaque craters, scorches `≤ 70%` alpha, wrecks) → L2 ground/sea units & unfiltered airborne shadows (`0.62` alpha) → L3 air units & boss hulls (player planes + airborne bosses below players) → L4 player fire (group-composited at `1.0` solo / `0.85` 2P × user opacity `50–100%`, plus un-dimmed muzzles and additive emissive cores; 2P Lv 6 worst-case opaque-core coverage `≤ 48,600 px` = 50%) → L5 explosions, pickups & destructible ordnance (+ additive flash emissives) → L6 enemy bullets & telegraphs (unfiltered) → L7 dynamic hitbox, Focus brackets, wingtip-arc shield rings, P1 crimson / P2 cyan-steel accents, and graze ring (unfiltered) → L8 floating stencil banners & in-world callouts.
* Destructible ordnance renders as 1× light gunmetal with a charcoal shadow side, a 1 px dark outline and an ice-white warhead — never magenta, never amber. It must contrast with every stage palette, the S2 sea included (`tests/render/ordnanceContrast.test.ts`).

### 8.2 Audio
* **YM2612 + PSG-style FM OST.** The [track catalog](src/audio/tracks/catalog.ts) lists 18 Core and 8 Classic tracks, including the Classic stage-clear cue, and the [loader](src/audio/tracks/loader.ts) fetches each one on demand. The former menu theme plays on the Debrief.
* SFX: metallic armor pings vs core crunches, boss chain detonations, shield shatter alarm, shield-ready chime, graze ticks, Refit Bay cues.

---

## 9. Release Invariants
* Deterministic replays: `SIM_SCHEMA_VERSION = 10`, `REPLAY_FORMAT_VERSION = 4` (`ReplayFileV4`). `CONTENT_HASH = 2_607_620_420` covers every sim-imported table (including `ENEMY_ART_GEOMETRY`); golden sector and Classic stage hashes are frozen.
* 72 legal end builds in `[1.00×, 1.60×]` at floor and peak, every card's floor delta ≥ 0 (`tests/sim/v07Balance.test.ts`, `tests/content/v07Catalog.test.ts`); all analytic boss TTK cells inside `(12, 70) s`, except the Core S10 and Classic C10 finales at `(12, 110) s` (`tests/content/v07TtkEnvelope.test.ts`); 0 live timeouts in the balance suite.
* Survival: `≤ 2` shield charges, the [shield recharge floor](src/content/systemModules.ts), 0 Capacitor/graze credit in i-frames, Modules with 0 weapon damage, `≤ 6` Modules with `≤ 1` Active, bullet slowing floored at 40% speed, no JAM on boss cores.
* Render: Sprite Atlas `≤ 64 MB` VRAM (`≤ 24 MB` per sector pack), total `≤ 128 MB` VRAM, decoded stage tileset `≤ 2 MB` RAM, 0 forbidden magenta, OKLab `ΔE ≥ 12` bullet separation across all 5 colour-vision modes, 2P Lv 6 opaque-core L4 coverage `≤ 48,600 px` (50%).
* UI: `1280×720` zero scroll, fonts `≥ 11 px`, unified `--px` cabinet pixel scale, 0 retired meta vocabulary in rendered UI.
