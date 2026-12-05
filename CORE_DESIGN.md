# FIRE SHARKER — Core Design Document

> **Version:** 1.2 (Committee-Verified & Implementation-Aligned Core Specification)
> **Genre:** Vertical-Scrolling Military Shoot-'Em-Up / Hybrid Bullet Hell + Persistent RPG Roguelite
> **Spiritual Lineage:** *Fire Shark* (*Same! Same! Same!*, Toaplan 1989 international 2P arcade / 1990 Sega Mega Drive YM2612 port) fused with persistent hangar RPG buildcrafting (*Tyrian 2000*, *Raptor*, *Sky Force*, *Hades*)
> **Target Platforms (v1):** Web & Desktop (60 Hz deterministic sim, Keyboard + Gamepad, Local 2-Player Co-op)
> **Explicitly Deferred (Post-v1):** Online 2-Player Co-op, Mobile/Touch adaptation, Classic Arcade Mode

---

## 1. High Concept

**Fire Sharker** pairs the visceral, chunky military spectacle and razor-sharp arcade feel of Toaplan's *Fire Shark* with a disciplined, persistent RPG hangar loop.

You pilot an iconic alternate-19X9 attack aircraft across occupied valleys, naval armadas, armored rail corridors, and sky citadels. During each sortie, you weave through lethal fire, escalate screen-filling weapons, strip multi-part bosses of their turrets, and survive on a binary **Combat-Charged Energy Shield** with no traditional HP bar. Every sortie—victory or fiery crash—feeds a shared **Squadron Hangar** with Salvage, Squadron Rank, and deterministic Blueprints, unlocking custom airframes, weapon evolution branches, and behavior-altering modules without ever letting progression replace dodging skill.

---

## 2. Non-Negotiable Design Principles

Every mechanic, upgrade, enemy, and UI choice must pass these six enforceable laws:

1. **Dodging Is Sacred (No Traditional HP Bar)**
   There is no numeric health pool. An unshielded hit destroys your aircraft immediately. Progression never lets players face-tank patterns: shield capacity, recharge rate, and total forgiven hits per sortie are strictly hard-capped (§3.3).
2. **Dual-Layer Escalation (Arcade Now, RPG Forever)**
   In-run arcade escalation (`P` power-ups, bombs, medal chains, temporary Field Retrofits) thrives alongside permanent Hangar customization. Both layers amplify each other.
3. **Horizontal Power Over Stat Bloat**
   Permanent unlocks primarily grant **new mechanics, coverage profiles, airframe archetypes, and tactical trade-offs**. All vertical stat gains obey a strict global **Vertical Power Budget** (§6.2).
4. **Skill Drives the Economy (Anti-Grind, Anti-Stall)**
   Bullet grazing, boss turret dismantling, medal chaining, no-hit sectors, and fast clears drive both Shield Capacitor recharge and Salvage income. Stalling an encounter is structurally bounded and never profitable.
5. **Readability Above Spectacle (The Toaplan Palette Law)**
   Upgraded hi-bit visuals obey an enforceable color, alpha, and z-order contract (§8.1): earthy military terrain underneath, dimmed player firepower in the middle, and an **exclusive enemy-bullet hue + core hitbox** always on top.
6. **Respect the Player's Time**
   Full expeditions target **≤ 20 minutes** including bosses and menus (§5.2). Elastic transit segments reward mastery with brisk victory laps; unlocks are deterministic and milestone-driven—never RNG or currency walls.

---

## 3. Core Gameplay, Survival Budget & Scoring

### 3.1 Combat Identity: Hybrid Toaplan + Modern Danmaku
* **Stages:** Methodical Toaplan military warfare—tanks, infantry, opening bunker shutters, armored trains, naval cruisers, flanking air wings, and crisp aimed salvos.
* **Bosses & Elites:** Multi-part war machines whose phases escalate into readable, geometric bullet-hell patterns.
* **Altitude Layer Rule:** Ground and sea units **never** collide with your aircraft. Only airborne craft, airborne boss hulls, and enemy projectiles threaten you—creating crisp dual-layer combat between ground strafing and aerial dogfighting.
* **No Hidden Rank:** Unlike classic Toaplan games, there is **no hidden dynamic difficulty rank**. Difficulty changes transparently through Sector progression and player-chosen Threat Ranks (§5.4).

### 3.2 Controls & Precision
* **Playfield:** Vertical **`270×360`** base combat column (3:4 aspect ratio; integer-scales cleanly at ×2/×3/×4/×6 to 720p/1080p/1440p/4K), centered on 16:9 screens and flanked by clean tactical sidebars (Score, Sortie Multiplier, Act/Sector progress, Lives, Bombs, Shield Charges & Capacitor Gauge, Equipped Loadout/Retrofits, and P2 panel in co-op). Playfield width is fixed (no horizontal scroll/pan).
* **Movement:** Instant 8-way digital / normalized diagonal movement (analog stick quantized cleanly to crisp 8-way octants with configurable deadzone) with **zero floaty inertia**.
* **Focus Mode (Hold):** Slows movement to **50%**, illuminates the **core hitbox** (`4×4 px`, radius `2 px`) on top of all effects, and does **not** shrink the hitbox (an *"Always Show Hitbox"* accessibility toggle is also available).
* **Primary Fire:** Hold to fire, with an **Autofire / Rapid Toggle** (matches optimal fire rate; zero mash penalty).
* **Weapon Toggle:** Switches between Hangar-mounted **Primary** and **Secondary** weapons with a **0.25s swap ramp** (prevents fire-cooldown cancelling).
* **Smart Bomb ("Blockbuster"):** Classic finite arcade stock—tap for immediate blast or hold (up to 0.5s) to project further up-screen.
  * **Stock:** Starts at **2 Bombs**, hard cap **5** (Ironclad starts at 3, max 6).
  * **Replenishment:** Rare map Bomb pickups + a **Bomb-Fragment Gauge** filled by Bullet Grazing and full-shield Capacitor overflow (`100% gauge = +1 Bomb`).
  * **Behavior:** Spends stock immediately on activation; grants **1.5s i-frames** (no graze/Capacitor credit during i-frames); erases all standard enemy bullets on screen; deals capped fixed burst damage to bosses; **never breaks medal chains**. Includes a generous **3-frame deathbomb window** on same-tick lethal hits.
* **Active Ability (Avionics Slot):** Single-button trigger for Avionics modules with active effects (e.g., *Afterburner Dash*—explicitly **0 i-frames**—or *Drone Focus*) running on simple deterministic cooldowns. *(There is no separate "Overdrive" meter or 5th slot.)*

### 3.3 Survival Budget & State Table *(Enforcing Principle 1)*

To guarantee that *"Dodging Is Sacred"* cannot break under stacked upgrades, survival is governed by hard mathematical ceilings:

* **Max Shield Charges:** Base **1**; global Hangar hard cap **2**. A **3rd charge** is only reachable via a Prototype Shield Core carrying a mandatory drawback (`−40% Capacitor recharge rate`). *Phantom Experimental* hard-caps at **1 max charge** with no recharge upgrades.
* **Capacitor Recharge Ceiling:** All recharge modifiers stack **additively** into one pool capped at **≤ +50%** (minimum recharge floor **≥ 60s** of active combat per charge from the ~100s baseline). Charges refill **one at a time**.
* **Capacitor Charge Sources:** Enemy kills (`~1–2%`), Medals (`~2%`), Bullet Grazing (`~0.5%` per unique bullet; **2× yield when at 0 Shield Charges** to reward risky unshielded dodging), and minimal scrolling trickle (`~0.2%/s`, **paused during all boss encounters**). Overflow at full charges converts 1:1 into the **Bomb-Fragment Gauge**.
* **Shatter Rules (Defensive Only):** Absorbs 1 hit → **0.9s i-frames** (cut to **0.5s** if a second shatter occurs within 5s) + **3.0s Capacitor lockout** + fixed small defensive bullet-clear pulse (`r = 36 px`; modules may alter secondary behavior, never radius). Bullets erased by a shatter pulse award **0 score, 0 Salvage, 0 graze, 0 Capacitor, and 0 enemy damage**.
* **Zero-Credit i-Frames:** **No graze or Capacitor gain occurs during ANY invulnerability window** (shatter, respawn, or bomb).
* **Airborne Ramming & Lasers:** Shielded collision with an airborne enemy shatters the shield (pushing/damaging light craft; ram kills award **0 Capacitor**); unshielded airborne collision is lethal. Sustained enemy beams telegraph clearly before firing and consume at most 1 charge per i-frame window.
* **Lives & Extends:** Every sortie starts with **3 Lives** (initial plane + 2 reserves). Up to **+2 Extends** max per sortie are earned strictly from **fixed non-progression milestones** (e.g., clearing Act I Boss and Act II Boss, or fixed raw Medal counts—never RPG-multiplied Score).
* **Testable Invariant:** *No build may absorb more than 2 hits in any 10-second window. Target forgiven hits per full sortie: ~6–8 baseline, ≤ 12 at max progression.*

| State Transition | Shield Charges | Capacitor Gauge | i-Frames | Weapon Tier | Bombs | Multiplier / Bonus |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sortie Start** | Full (`1` base / `2` cap) | `0%` | None | `Lv 1` | `2` (`3` Ironclad) | Multiplier `×1.0`, Chain `×1.0` |
| **Shield Shatter** | `−1` | Preserved; **3.0s lockout** | `0.9s` (`0.5s` chained) | Unchanged | Unchanged | Voids Sector No-Hit; Sortie Multiplier **halved** |
| **Life Loss → In-Place Respawn** | **`0`** *(no free charge)* | Preserved | `2.0s` | `−1` step *(min Lv 1)* | **Unchanged** *(no suicide refill)* | Voids Sector No-Hit; Multiplier & Chain reset to `×1.0` |
| **Sector Transition** | Preserved *(no free refill)* | Preserved | None | Preserved | Preserved | Sector No-Hit bonus paid if **0 shatters & 0 deaths** |
| **Final Death (0 Lives)** | — | — | — | — | — | Sortie ends; **100%** of run Salvage/XP/Blueprints banked |
| **Manual Mid-Sector Abort** | — | — | — | — | — | Keeps only rewards banked at prior **Sector checkpoints** |

### 3.4 Skill Multipliers, Grazing & Anti-Stall Boss Rules
* **Bullet Grazing:** Fixed graze ring (`r = 16 px` around the `2 px` core hitbox). **Each bullet can be grazed at most once per pilot**; continuous enemy beams cap at `2 graze ticks/sec`. Grazing feeds Capacitor (2× yield while at 0 charges), Bomb-Fragment Gauge, and Sortie Multiplier.
* **Medal Chain vs. Sortie Multiplier:**
  * **Medal Chain:** Destroying ground depots/convoys drops Medals (collected within the full sprite radius). Consecutive pickups build Chain (`×1.0` → **`×2.5` cap**); missing a medal decays Chain by 1 step (`−0.25×`) rather than resetting to zero.
  * **Sortie Multiplier:** Additive combination of Medal Chain + Graze/No-Hit momentum, hard-capped at **`×3.0`** in Loop 1, multiplying Score and Salvage.
* **Boss Turret Dismantle (Aligned with Speed-Kill):**
  * While **any destructible turret/hardpoint** remains alive, the **boss core takes 75% reduced damage** (piercing weapons do *not* bypass this armor). Sweeping turrets is therefore both the **fastest kill** and the **highest-reward tactic** across all three weapons.
  * **Graded Payout (Not All-or-Nothing):** Each destroyed hardpoint pays immediate Salvage + Blueprint Fragment credit, with an extra **100% Full Dismantle Bonus** when all hardpoints fall before (or on the same tick as) the core. An on-boss HUD checklist tracks remaining hardpoints.
* **Anti-Stall Package:**
  * **Hard Boss Timeout (`75–90s`):** If a boss is not defeated before timeout, it retreats/self-destructs—forfeiting all remaining Dismantle bonuses and halving boss Salvage.
  * **Boss-Spawned Adds:** Only the first `N` summoned adds per phase award Salvage/Capacitor; infinite spawns after `N` pay `0`.
  * **Salvage EMP Cap:** Erased-bullet Scrap conversion is capped at **50 bullets per bomb** (and shatter-erased bullets never convert).

---

## 4. The Weapon Trinity & Loadout Rules

### 4.1 Hangar-Locked Loadout (Zero Accidental Build Overwrites)
* You equip your **Primary Weapon** in the Hangar before launching. Defeating the **Act I Boss (Sector 2)** permanently unlocks the **Secondary Hardpoint** (cannot mount the same weapon in both slots).
* **`P` Power-Up Pacing:** Dropped by **Red Carrier Blimps** (7 guaranteed stage drops + 1 Boss Phase-2 recovery blimp in Sector 1) and mid-tier elites. Uses a ramping **`[1, 2, 3]` curve** (`Lv 1→2` = **1 `P`**, `Lv 2→3` = **2 `P`**, `Lv 3→4` = **3 `P`**, 6 total to MAX; every intermediate sub-step grants an immediate **`+5%` in-run damage overdrive**). Both mounted weapons share your current in-run tier; surplus `P` icons at Lv 4 convert to **`1,000` base score + `12` Salvage + `+5%` Capacitor** (paid once per physical pickup).

### 4.2 Weapon Balance Matrix & Evolution Branches

| Weapon | Color & Shape Identity | Range & Coverage | Relative Single-Target DPS (Lv 4) | Hangar Evolution Branches *(Pick 1 Active per Run)* |
| :--- | :--- | :--- | :--- | :--- |
| **Wide / Spread Shot** | **Electric Cyan** *(Chevron bolts)* | Full screen height (`360 px`); `3 → 5 → 7 → 9` forward fan; `75%` falloff past `240 px`. | **351** long range / **732** point-blank *(airborne or hazard-checked)* | • **Ricochet Flak:** Shells burst into short shrapnel arcs on impact.<br>• **Point-Blank Buckshot:** Concentrates inner lanes for close-range burst + bonus Capacitor charge *(airborne targets only)*. |
| **Shark Fire** *(Flamethrower)* | **Blazing Red / Orange** *(Multi-plume flame torrent)* | **Capped at `250 px` (~69.4% screen height)** with `128 → 250 px` (`75%`) close-sear falloff and innate pierce (`1 → 2`, stops on boss parts). Escalates `3 → 4 → 5 → 6` plumes. | **684** close / **513** at 250 px / **0** beyond 250 px | • **Napalm Carpet:** Leaves dark-scorch burning DoT zones on ground/sea armor *(ground-clear & economy niche)*.<br>• **Plasma Backdraft:** Superheated wide sweeps that destroy **Destructible Ordnance** (missiles/rockets). |
| **Emerald Prism Beam** *(Laser)* | **Vivid Emerald** *(Continuous full-screen laser column)* | Full screen height (`360 px`); `2 → 4 → 5 → 5` seamless lanes with innate pierce (`1 → 2`, stops on boss parts) and swept collision. | **660** at all ranges (`0%` falloff) | • **Piercing Railbeam:** Punches through 2 extra lined-up targets *(stops on boss parts)*.<br>• **Arc-Chain Laser:** Jumps secondary arcs from the primary target to nearby turrets/escorts. |

* **Close-Range Boss Rule:** Ground/sea boss cores emit an explicit point-blank thermal/AA warning hazard so players cannot park on non-colliding cores for zero-risk Buckshot damage.
* **Destructible Ordnance Class:** Only large, slow, clearly silhouetted **missiles, mines, and heavy rockets** are destructible by *Plasma Backdraft* or *Point-Defense Drones*. Standard glowing enemy bullets are **only** erased by Smart Bombs or Shield Shatter.

---

## 5. Campaign Structure, Timing Budget & Progression Flow

### 5.1 Continuous Expedition Loop *(Target: ≤ 20 Minutes Max)*
1. **Hangar Prep:** Select Airframe, Primary/Secondary Weapons & Evolutions, and up to 4 Modules; spend Salvage and claim Blueprints.
2. **Continuous Sortie (Sector 1 → Sector 6):** Every run launches into Sector 1 and flows continuously across all 6 handcrafted biomes unless defeated.
3. **In-Run Escalation:** Collect `P` drops, Medals, Bombs, Salvage, and up to **5 Field Retrofits** (1-of-3 temporary run augments between sectors or from **Armored Retrofit Zeppelins**).
4. **Checkpoint Banking:** Rewards and a **resumable checkpoint** save automatically at every Sector boundary (protecting browser runs from tab closes).
5. **Debrief & Persist:** On clear or final death, return to the Hangar with **100% of run Salvage, Squadron XP, and Blueprints**.

### 5.2 Published Run-Time & Segment Architecture
To honor the **≤ 20-minute ceiling** without breaking classic *Fire Shark* ground memorization:
* **Per-Sector Time Budget (Boss Included):**
  * **Stage:** `~1:45–2:00` baseline (`~1:00–1:15` mastered)
  * **Boss:** `~1:00–1:15` typical (`90s` hard timeout)
  * **Total Across 6 Sectors + ≤ 60s Retrofit Picks:** **~17–20 min standard clear** (`~11–14 min` mastered), solo or co-op.
* **Fixed Set-Pieces + Elastic Transits:** Each sector alternates **Handcrafted Set-Piece Segments** (locked `1.0×` scroll speed so ground bunkers, depot routes, and medal windows remain 100% memorizable) with **Wave-Bound Elastic Air-Transit Segments** over loopable filler terrain (clearing the final air sub-wave truncates remaining empty transit, ramps scroll up to **≤ 1.5×**, and snaps cleanly at the next crossed tile seam into the next set-piece).
* **Curated Encounter Variation:** Wave slots draw from **2–3 curated, seeded variants** (plus occasional Elite Ace ambushes and Supply Convoys) to keep re-runs fresh without destroying spatial routing.

### 5.3 The 6 Biomes (3 Acts × 2 Sectors)

| Act | Sector & Biome | Visual Palette & Threats | Boss Type & Guaranteed First-Clear Milestone |
| :--- | :--- | :--- | :--- |
| **Act I:** *Coastal Breakout* *(1.0× Salvage)* | **1. Emerald Foothills** | Lush greens, roads, infantry, light tanks, bunkers, Red Carrier Blimps. | **Sector Boss:** *Siege-Tank Colossus* → Guaranteed **Starter Module Blueprint** |
| | **2. Azure Armada** | Deep ocean teals, gunboats, destroyers, sea bridges, naval air wings. | **Act I Boss:** *Dreadnought Battleship* → Reach: **Boss Practice + Tech Tier 2**; Defeat: **Act II Cipher (Drop-In), Secondary Hardpoint & Valkyrie Blueprint** |
| **Act II:** *Iron Heartland* *(1.3× Salvage)* | **3. Foundry Rail Corridor** | Industrial rust & steel, armored trains, rail cannons, heavy crawlers. | **Sector Boss:** *Armored Rail-Fortress* → Guaranteed **Tier 2 Weapon Evolution Blueprint** |
| | **4. Scorched Dune Bastion** | Warm sand & ochre, hidden shutter-bunkers, desert convoys, Ace wings. | **Act II Boss:** *Twin-Hull Desert Leviathan* → Reach: **Boss Practice + Tech Tier 3**; Defeat: **Act III Cipher (Drop-In) & Ironclad Blueprint** |
| **Act III:** *Red Citadel* *(1.6× Salvage)* | **5. Frostbound Perimeter** | Arctic slate-blues & snow, radar spires, heavy interceptors, turret grids. | **Sector Boss:** *Cryo-Carrier Vanguard* → Guaranteed **Tier 3 Prototype Module Blueprint** |
| | **6. Sky Citadel "Otakebi"** | High-altitude clouds parting over a colossal airborne fortress. | **Act III Boss:** *Otakebi Aerial Command Core* → Reach: **Boss Practice**; Defeat: **Phantom Blueprint, Loop 2+ / Threat Ranks & Full-Clear Bonus** |

### 5.4 Anti-Grind Gating, Forward Airbase & Endgame
* **Stuck-Player Safety Net (Zero Grind Walls):** Simply **reaching** an Act Boss unlocks its standalone **Boss Practice** mode *and* opens the next **Hangar Tech Tier** so a stuck pilot immediately gains new tactical tools and boss practice without re-farming early waves.
* **Depth-Weighted Economy:** Per-Act Salvage multipliers (`1.0× / 1.3× / 1.6×`) plus a hefty **Full-Clear Bonus** ensure pushing deeper always beats early-sector farming.
* **Forward Airbase Drop-In:** Unlocked per Act via **Act Ciphers** (from defeating the prior Act Boss). Deploys with **your equipped Hangar loadout** locked at **Lv 3**, drafts the skipped Field Retrofits upfront, pays **50% Salvage**, unlocks Boss Practice on reach, and awards **no repeatable Blueprints, True Clear, or Loop 2+ unlocks**.
* **Loop 2+ / Threat Ranks:** Launched as a customizable **Threat Rank difficulty selector** for a *new* sortie (never a forced 40-minute continuous second lap). Modifiers (denser patterns, tougher bosses, elite escorts, revenge bullets balanced for close-range weapons) raise Salvage multipliers and mastery badges.

---

## 6. Persistent RPG Systems & Vertical Power Budget

### 6.1 Clean 3-Resource Map
1. **Salvage (Sole Spendable Currency):** Earned from kills, medals, and dismantles. Spent in the Hangar to craft/unlock Modules, Evolutions, Airframes, and endgame mastery sinks (cosmetic Squadron liveries, Prototype variants, optional challenge contracts).
2. **Squadron XP / Rank (Cumulative Bar — Never Spent):** Advances via sortie clears and milestones. Unlocks Module Slot capacity (`2 slots at Rank 1 → 4 slots by Rank 6`) and **Utility-Only Squadron Perks** (strict rule: **0 passive combat/DPS/HP stats**—only utility such as 1 Retrofit reroll per run, extra loadout presets, and practice options).
3. **Blueprints & Blueprint Fragments (100% Deterministic — Zero RNG):** Every Sector/Act Boss drops a **guaranteed first-clear Blueprint**. Boss Dismantles and **Supply Convoys** drop **Blueprint Fragments** (`3 Fragments = 1 player-chosen Blueprint unlock`; duplicates auto-convert to Salvage).

### 6.2 Global Vertical Power Budget *(Enforcing Principle 3)*
* **Balance Anchor:** All 3 Acts on Loop 1 are tuned to be **100% clearable with the starter MK-I Fire Shark and zero Hangar unlocks** through pure skill.
* **Hard Permanent Ceilings (All Hangar Sources Combined):**
  * **Effective DPS:** **≤ +25%** total across all mastery/airframe effects (Lv 1 maxed mastery never beats base Lv 2).
  * **Survival:** **≤ +1 Max Shield Charge** (hard cap 2; 3rd only via drawback Prototype) and **≤ +50% additive Capacitor recharge rate** (floor ≥ 60s/charge).
  * **Everything else must be horizontal:** coverage patterns, elemental/ground utilities, active abilities, and meaningful trade-offs.

### 6.3 Four Interlocking RPG Layers
1. **Unlockable Custom Airframes (4 Chassis):**
   * **MK-I Fire Shark** *(Starter)* — Balanced classic biplane; standard speed, 4 balanced module slots, baseline Capacitor behavior.
   * **Valkyrie Interceptor** *(Act I Boss)* — High movement speed, responsive focus handling, bonus Graze-to-Shield conversion (within global cap); excels with *Shark Beam*.
   * **Ironclad Gunship** *(Act II Boss)* — Slower max movement speed, **+1 starting & max Bomb stock**, wider blast/flame footprint; excels with *Shark Fire*.
   * **Phantom Experimental** *(Act III Boss)* — High-risk specialist; enhanced Wingman/Drone behavior and faster Avionics/swap cooldowns, balanced by a **hard trade-off: 1 Max Shield Charge, no Capacitor recharge upgrades**; excels with *Spread* & drone builds.
2. **Weapon Mastery Trees (Spread / Shark Fire / Beam):** Unlock mechanical refinements (within the vertical budget) and **2 mutually exclusive Evolution Branches** per weapon (freely swappable in the Hangar at zero cost).
3. **Modular Equipment (4 Fixed Slots, 3 Behavioral Tiers):**
   * *Tier Law:* **Standard** = clean base effect; **Military-Grade** = adds a secondary tactical behavior; **Prototype** = specialized high-impact behavior paired with an explicit drawback (never pure numeric stat ladders).
   * **Slot 1 — Shield Core:** e.g., *Graze Siphon*, *Kill-Surge Capacitor*, *Reinforced Cell* (Prototype: +1 Max Charge, −40% recharge rate).
   * **Slot 2 — Wingman / Drone Pod:** Escort drones **never block enemy bullets** (no extra HP sponge). Examples: *Flank Turrets*, *Point-Defense Anti-Missile Drone* (Destructible Ordnance only), *Micro-Missile Pod*.
   * **Slot 3 — Ordnance Bay:** Customizes Smart Bombs (e.g., *Classic Blockbuster*, *Salvage EMP* [capped at 50 bullets/bomb], *Napalm Barrage*).
   * **Slot 4 — Avionics / Tactical:** Utility or 1-button Active ability (e.g., *Power Retention Harness* [preserves weapon tier on first death per Act only], *Afterburner Dash* [0 i-frames, cooldown], *Compact Medal Tractor* [small pickup comfort radius, chain-neutral]).
4. **In-Run Field Retrofits (Roguelite Synergy):**
   * **Hard Cap: 5 Retrofits max per sortie** (no duplicate stacking; offers are strictly **loadout-filtered** so dead perks like burn-explosions without *Shark Fire* or swap-shockwaves without a Secondary never appear).
   * Retrofits **never** increase Shield Charge cap, bypass the Capacitor recharge floor, grant extra lives, or erase standard bullets. Swap-triggered retrofits enforce a `6s` internal cooldown. Persist across lives; clear on sortie end.

### 6.4 Distinct Supply Craft Taxonomy
* **Red Carrier Blimp** → `P` Power-Up Icons
* **Armored Retrofit Zeppelin** → 1-of-3 In-Run Field Retrofit Pick (pauses cleanly in solo/co-op)
* **Ground/Sea Supply Convoy** → Blueprint Fragments & Medal Caches

---

## 7. Local 2-Player Simultaneous Co-op ("Squadron Model")

Bringing back the 2P simultaneous co-op of the international *Fire Shark* arcade release with a crisp, exploit-proof v1 contract:

* **Save & Hangar Ownership (One Shared Squadron):** One shared Squadron Hangar per machine in v1. All unlocked Airframes, Evolutions, and Modules are **permanent flags** (not single-copy items), so P1 and P2 freely equip independent loadouts—even the same unlocked module—with zero veteran-vs-newbie power gulf. *(Multi-profile co-op is deferred to Online Co-op post-v1.)*
* **Inputs:** 2 Gamepads, or Keyboard + Gamepad. *(Two players sharing one keyboard is explicitly unsupported due to rollover/ghosting limits.)*
* **No Friendly Fire / No Player Collision:** Both ships move freely within the fixed `270×360` column; distinct palettes (**P1 Crimson** vs. **P2 Gold/Amber**—avoiding Cyan Spread collision!).
* **Lives & Rescue Beacon (Tempo Reward, Never Free Lives):**
  * **Per-player Lives (3 each).** Losing a ship spends **1 of that pilot's own lives** and starts a **4.0s auto-redeploy timer** while dropping a drifting **Rescue Beacon**.
  * If the surviving partner flies into the Rescue Beacon before the timer finishes, redeploy snaps to **1.0s AND preserves the downed pilot's weapon tier** (no extra life granted; Bomb-Revive is excluded so bombs remain pure combat ordnance).
  * At **0 lives**, the downed pilot sits out until the current Sector is cleared, redeploying at the next Sector start with **1 emergency life and 0 Shield Charges** if their partner finishes the boss.
  * **Simultaneous double-down** with neither pilot active nor holding a funded redeploy immediately ends the sortie.
* **Resource & Economy Attribution:**
  * **Salvage / Squadron XP / Blueprints:** One unified Squadron payout per sortie (same rate as solo; zero 2× duplication exploit).
  * **`P` Power-Ups:** Every `P` pickup advances **both pilots' own `P` progress by +1** (ramping `[1, 2, 3]` curve matching Solo, `+5%` active overdrive per sub-step; eliminates clutter and starvation; surplus for a Lv 4 pilot pays once per physical icon: `1,000` score, `+12` Salvage, `+5%` Capacitor).
  * **Capacitor Credit:** Kills and Medals credit **both pilots' Capacitors equally** (no kill-stealing); **Bullet Grazing remains individual**.
  * **Medal Chain:** Shared team chain.
  * **Bombs & Field Retrofits:** Individual Bomb stocks; simultaneous **per-player** seeded 1-of-3 Retrofit picks.
* **Difficulty Scaling & Readability:** Boss & turret HP scale to **`1.8×`** and air formations add flank escorts—**never increasing base bullet-curtain density**, keeping patterns fair for two hitboxes.

---

## 8. Enforceable Visual & Audio Specification

### 8.1 Visual Direction & Palette Contract *(Testable Toaplan Law)*
* **Style:** Modern hi-bit 2D pixel art with layered altitude parallax (terrain → craters/scorch → low clouds/shadows → aerial combat), animated boss turret recoil, and crisp multi-stage explosions.
* **Reserved Enemy-Bullet Hue:** High-luminance **magenta/violet with a pure white core and crisp dark outline**—strictly forbidden to all terrain, player weapons, flames, Napalm, and explosions.
* **Color-Blind & Accessibility Rules:** Enemy bullets are **shape-coded** (orb, diamond, needle) in addition to high luminance contrast; player weapons have distinct geometric silhouettes; settings include **Always Show Hitbox**, screen-shake/flash reduction toggles, and subtle visual banners for critical audio alerts (Shield Shatter / Low Life).
* **Strict Layer Draw Order (Bottom → Top):**
  1. Earthy Military Terrain *(clamped saturation & value)*
  2. Ground Effects *(Napalm rendered as dark desaturated scorch, ≤ 40% alpha)*
  3. Ground & Sea Enemies + Destructible Craters
  4. Airborne Enemies & Boss Hulls
  5. Player Projectiles & Flames *(group-composited per pilot so overlapping plumes never stack: **≤ 70% alpha** in Solo, symmetric **≤ 40% / ≤ 40%** in Local 2P shared-screen, reserving 70% own / 40% partner for post-v1 Online Co-op; total player-VFX screen coverage capped at **≤ 35%** even with two Lv 4 Shark Fires)*
  6. Explosions, Pickups & **Destructible Ordnance** *(rendered above player fire in dark charcoal steel + flashing ice-white/silver warhead—never magenta, never amber)*
  7. **Enemy Bullets & Laser Telegraphs** *(always on top of all player fire)*
  8. **Player Core Hitbox Marker** *(always crisp above flames and planes)*
  9. Sidebar HUD & Boss Hardpoint Checklist

### 8.2 Audio Direction
* **Music:** Original **YM2612-inspired FM-synth / FM-rock OST** honoring Masahiro Yuge's driving metallic basslines, soaring heroic minor-key synth leads, and crisp synthesized percussion—distinct themes per biome plus Boss and Hangar tracks.
* **SFX:** Unmistakable combat signifiers—metallic armor pings vs. vulnerable core crunches, escalating boss chain-detonations, sharp **Shield Shatter** alarm, clean **Shield Ready** chime, and tactile **Graze** ticks.

---

## 9. Technical & Architectural Guardrails

* **Deterministic 60 Hz Fixed-Timestep Simulation:** Strictly decouple simulation logic from rendering (interpolated smoothly on 120/144 Hz displays) and audio.
  * Use **3 independent seeded PRNG streams** (`sim`, `loot/offers`, `vfx`) so cosmetic particles or drop rolls never desync replays.
  * Embed full loadout snapshots inside replays; use fixed-point / lookup-table trig if cross-engine determinism is required for post-v1 Online Rollback Co-op.
* **Web & Browser Resilience:** Auto-pause on tab blur/focus loss; unlock WebAudio on first user gesture; persist Squadron save & **resumable Sector-boundary checkpoints** to durable local storage (`IndexedDB` / desktop file) with explicit schema versioning.
* **Data-Driven Content & Decoupled IDs:** Define airframes, weapons, evolutions, modules, waves, and boss phases in clean declarative data tables. Keep internal IDs (`chassis_balanced`, `wpn_flame`, `wpn_beam`, etc.) strictly decoupled from display strings so future IP/brand naming adjustments require zero code or save-format changes.

---

## 10. Phased Vertical Slice Criteria *(When Ready to Build)*

To validate core combat feel before scaling to all 6 biomes and full Hangar volume, development starts with two crisp, measurable slices:

### v0.1a — Core Combat Feel Slice *(Solo)*
* **Scope:** Sector 1 (*Emerald Foothills*) built from fixed set-pieces + elastic transit segments, starter *MK-I Fire Shark*, **2 Weapons** (*Shark Fire* Lv 1–4 + *Spread* or *Beam*), Combat-Charged Energy Shield + Capacitor, Graze, Smart Bomb, Lives/Death recovery, 1 Field Retrofit pick, and **Multi-Part Sector 1 Boss** (75% armor-gated core + Dismantle).
* **Measurable Exit Gates:**
  1. Identical deterministic replay state-hash across repeated runs of Sector 1 + Boss.
  2. Sector 1 clear time lands within **2:30–3:15 baseline** and **≤ 1:45 mastered** (boss included).
  3. End-to-end input latency **≤ 3 frames** on Web (Chrome) with Keyboard and Gamepad.
  4. Survival invariants verified in automated tests: **0 graze/Capacitor credit during i-frames**, **≤ 2 hits absorbed in any 10s window**, **0 boss-stall Capacitor trickle**.
  5. Readability check: testers identify every enemy bullet and core hitbox within **≤ 1s** on frozen peak-chaos screenshots.

### v0.1b — Squadron Hangar & Local 2P Co-op Slice
* **Scope:** Add the 3rd weapon + Secondary Hardpoint toggle, full persistent Squadron Hangar (Sector 1 Boss guaranteed Blueprint drop, crafting **1 Horizontal Weapon Evolution** + **1 Behavioral Module**), and **Local 2P Simultaneous Co-op** (shared `P`, shared kill/medal Capacitor credit, Rescue Beacon tempo/tier-retention revive, 1.8× boss scaling).
* **Measurable Exit Gates:**
  1. Full loop verified across reload: Sortie → Debrief (exact single Squadron payout) → Hangar unlock of **horizontal Evolution** → Relaunch demonstrating changed attack behavior against Sector 1 targets.
  2. Local 2P worst-case readability test passes with **two Lv 4 Shark Fires** active during peak boss bullet density (player VFX ≤ 35% coverage; magenta/white enemy bullets & hitboxes unmistakable).
  3. Co-op state tests pass: Rescue Beacon spends only the downed pilot's life, preserves weapon tier on partner touch, and simultaneous double-down cleanly ends the sortie.
