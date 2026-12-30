# Core Campaign V2 — Ambitious Overhaul Plan (Sectors 7–10 & All 10 Core Bosses)

**Status:** OWNER-LOCKED (`2026-12-13`)  
**Base SHA:** `c48e19b419c3f2f0319761d6c889b8b28a3eabcd` (`main`)  
**Locked Decisions:** `D-079`, `D-080`, `D-081`, `D-082`, `D-083`, `D-084` (amending `D-012`, `D-016`, `D-025`, `D-038`, `D-039`, `D-050`, `D-072`, `D-076`) in [docs/decisions.md](../../decisions.md).

**Origin:** Synthesized from the 9-seat Heavy Council (`2× gpt-6.3-astra high`, `2× claude-opus-5-5 xhigh`, `2× gemini-4-neon xhigh`, `3× glm-5.4 high`) following full-clear playtest feedback (`24:30.1`, PL-7 Prism Lancer, Threat 0, 10 bosses).

---

## 1. Non-Negotiable Goals & Scope (All-at-Once Locked Delivery)

1. **Eliminate "Core + 4 Turrets" Boss Slop Across ALL 10 Core Bosses (`S1–S10`):** Every boss gets a unique kinematic topology, silhouette shift, multi-axis attacks, and consequential part breaks, guarded automatically by 5 Anti-Slop Laws (`D-079`).
2. **Make Sectors 7–10 Unforgettable, Mechanically Distinct Stages:** Add **16 brand-new bespoke enemies** (4 per sector, `65–75%` exclusive combat spawns), **4 signature interactive stage-hazard mechanics**, and **4 bespoke mid-bosses** — zero recycled S1–S6 clocks or Aegis Ace filler.
3. **Full Nano Banana 3 (`nb3`) Pixel-Art Production (`D-081`):** Replace sterile procedural S7–S10 meshes and add bespoke NB3 unit packs (`core-s{7..10}-units`), articulated/transforming boss plates + diff-scars (`dmg_1..3`), S1–S6 hero rig extensions, seamless biome plates, and interactive stage set-pieces — all deterministically checked into `sources/`/`nb3_sources/` inside `<= 40 MB` Atlas / `<= 56 MB` Total VRAM.
4. **Fix the S7–S10 Build Plateau & `24:30` Pacing Drag (`D-082`, `D-083`, `D-084`):**
   - Auto-grant non-DPS **Boss Trophy Boons** on Full Dismantle (bits `9–14` of `upgradeMask`, zero `storageV4` bump, zero extra Refit modals) + derived Synergy Overclock with Rank-III Capstones.
   - Compress full 10-sector Core campaign to **`18–20 min` wall-clock** (`16:30–18:00` sim time) and give Core S10's 3-Form Finale Classic S10's **`(12, 110) s` TTK ceiling**.
   - Escalate **Threat 3–5** with mechanical verbs (T3 part-break revenge, T4 `minThreatRank` phase attacks, T5 tighter telegraphs `≥ 24t` + chaining twists).

---

## 2. Five Ironclad Anti-Slop Laws (`D-079`, Automated in `tests/content/bossUniqueness.test.ts`)

1. **Topology Law:** No two bosses (all 19 Core + Classic) share a causal part-graph hash `{motion/rig kinds, mechanic set, part-role graph, break-consequence set}`.
2. **Consequence Law:** Every destructible part owns an arena or state effect (shot-blocking shield, tether, wind, spotlight, summon, mine-grab, armor shell, limb sweep, prism link, rail carriage) removed or inverted on break.
3. **Axis Law:** Every boss attacks from `≥ 2` origins other than "hull center downward" (independently moving limbs/craft, arena hazards, below the player, or locked past positions).
4. **Silhouette Shift Law:** Every boss physically transforms its silhouette at least once (detaches, turns 90°, burrows/breaches, sheds armor, splits, or collapses).
5. **Three-Second Identity Law:** Each boss declares a unique `signature` verb tag demonstrated within 3 s of Phase 1.

---

## 3. Sim & Render Architecture (`SIM_SCHEMA_VERSION 7 → 8`, `D-080`, `D-081`, `D-083`)

### 3.1 Boss Rig v2 (`src/content/types.ts`, `src/sim/systems/boss.ts`, `src/sim/state/{world,pools}.ts`)
Pure 60 Hz Q24.8 integer math (`fxSin`/`fxCos`/`fxMul`/`fxHypot`/`divTrunc`), zero `Math.random`, inside existing `BOSS_RESERVED_SLOTS = 32`:
- **`bodies[]` & `pose`:** Up to 4 independent boss bodies (`bodyAngle`, slew-limited turn, `attached` ↔ independent motion detach) + declarative part poses:
  - `mount` (rotates with body angle), `joint` / `arc_limb` (parent-first articulated limbs/pincers/tentacles), `orbit` (rotating rings with breathing radius & angular velocity), `chain_follow` (256-sample 2 px distance ring buffer = 510 px articulated body; stationary heads never collapse tails; dead segments recompact), `track_path` (rail polyline + junction coupler detachment + runaway escape), `path` (phase-relative keyframes up to `3–6 px/tick`), and `duel_ai` (deterministic player-reactive rival fighter state machine + `mirror_shot`).
- **`forms[]`:** Multi-form HP pools + hull swap + per-form slim bar segment (preserves `D-045`).
- **`bossPresence` (`live | armored | submerged | warning`) + `layerOverride`:** Submerged parts are intangible/untargetable and waste 0 bomb cap; `layerOverride` shifts ground parts into solid air-layer strikes during breaches/sweeps.
- **`blocksShots` / `solid_wall` / `guard`:** Directional shields, shot-blocking plows/mirrors, and sliding solid arena walls (non-lethal push, guaranteed `≥ 48 px` safe lane in S9; Prism Lancer Rail Cannon pierces per `D-072`/`D-083`).
- **Multi-Edge `tethers[]` + Friendly-Fire + `grab_ordnance`:** Array of part-to-part or enemy-to-enemy beams; enemy beams & detonated held mines damage boss parts (credited as player damage outside bomb cap).
- **Compatibility (`D-080`):** Bump `SIM_SCHEMA_VERSION` `7 → 8` and `STATE_SCHEMA`; keep `storageV4` profile/replay envelope version `4` so profiles, records, Threat badges, and settings migrate seamlessly while legacy v7 mid-run checkpoints retire with notice.

### 3.2 Stage & Enemy Mechanics (`src/sim/systems/stageMechanics.ts`)
7 reusable deterministic primitives using existing 128-slot hazard pool + `EnemySlot` extensions:
1. **Breach / Submerged** (`submerged → surface → dive` with 45–60t ripple/sonar telegraph).
2. **Linked Fence** (two independent enemies spanning a `secondarySourceEnemyUid` beam; kill either endpoint to snap).
3. **Shield Relay** (projector grants `65–80%` DR to `≤ 2` nearest allies with UID tie-break; killing projector staggers recipients `45t`).
4. **Directional Armor / Reflector Stance** (frontal `±60°` `80%` DR unfolding during telegraphed charge/vent; reflector suppresses counter-needles `< 48 px`).
5. **Returning / Split-on-Death Ordnance** (destructible boomerang blades & braking cluster bomblets with `r=44 px` chain-detonation splash).
6. **Stage Vector / Vortex Fields** (stage-level `windForceFx ≤ 80 fx/t` + radial pull `≤ 70 fx/t` that pulls & overcharges loose medals `2×`).
7. **Acquisition Cones, Destructible Triggers & Trench Walls** (sweeping searchlight cones → rail-locks; `onDeathTrigger` valves/buoys/relays unleashing Slag Surges, Chain Lightning, or shattering Blast Doors for hidden Medal Caches; S10 narrowing Reactor Trench walls = lethal terrain contact per `D-083`).

### 3.3 Boss Trophy Boons & Threat 3–5 (`D-083`, `D-084`)
- **Boss Trophy Boons (`upgradeMask` bits `9–14`):** Auto-granted on Full Dismantle (zero new Refit modals, zero added pause time, zero raw weapon DPS bloat):
  - *S1–S6/S7–S10 Trophies* (6 canonical trophy bits mapped across Act I–V milestones + S7/S8/S9/S10 specific boons: S7 *Kiln-Heart* slows enemy bullets inside player thermal/slag zones to 40% floor; S8 *Sky-Reef* grants wind-riding speed boost; S9 *Gatekeeper* boosts Capacitor on beam-graze; S10 *Sovereign* once-per-boss fatal-hit guard; plus derived **Synergy Overclock** when paired with a Rank-III Capstone!).
- **Threat 3–5 Verbs:** `minThreatRank` on boss attacks (T4), part-break revenge mechanics (T3), tighter telegraphs (`≥ 24t` floor) + chaining twists (T5).

### 3.4 Renderer Articulated Rig Upgrade (`D-081`)
- Extend `BossOverlaySprite` (`src/render/bossVisuals.ts`) & `drawBossOverlay` (`src/render/renderer.ts`) with optional `rotation`, `scaleX`, `scaleY`, `dir16Base` (pre-lit 8/16-dir NB3 frames preserving NW key light), and `flashPartId` (per-segment hit-flash via `SilhouetteAtlas`).
- Render searchlight cones, submerged sonar/ripples, solid sliding walls, and S10 narrowing trench walls strictly under L5 enemy bullets (`D-002`, `D-048`).

---

## 4. Complete 10-for-10 Anti-Slop Boss Roster

| Sector | Boss & Archetype | Topology & Signature Spatial Puzzle |
| --- | --- | --- |
| **S1** | **Iron Colossus** *(Siege Crawler + Ammo Tender)* | 2 bodies: crawler w/ 2 asymmetric **shot-blocking plows** (dozer + spiked ram) + trailing **ammo tender** on 3-frame belt that swings out on 70t reload peeks; break plows to open lanes, snipe tender during mortar peek, survive P3 tread-charge. |
| **S2** | **Azure Dreadnought** *(Turning Broadside Carrier)* | Long 60×180 hull rotating **0° bow-on ↔ 90° broadside** ("Cross the T"): safe bow hides magazine; broadside fires 3 distinct centerline guns + torpedo wake lines while exposing magazine; P3 lists 45° burning. |
| **S3** | **Rail Fortress** *(Articulated 4-Car Siege Train)* | Locomotive + slag tanker + railgun flatcar + drone crane on 3 rail junctions. Couplers open *only while curving through junctions* — snap couplers to detach runaway cars and destroy them before escape; P2 locomotive reverses. |
| **S4** | **Twin Leviathan** *(Asymmetric Sand-Shark Hunters)* | Two non-mirrored submerging skiffs (**Hammer** mortar-ram + **Harpoon** fast flanker) showing dorsal wakes underwater, resurfacing on opposite flanks to cast an arena-splitting plasma harpoon cable; survivor inherits dead skiff's role. |
| **S5** | **Cryo Spire** *(Orbiting Frost-Mirror Prism)* | Grounded ice spire orbited by **3 shot-blocking mirrors** (+ counter-rotating inner ring in P2) + inner cryo-pump. **"The window shoots back"**: prism lances fire strictly through mirror gaps; snipe the pump first so mirrors stop regrowing. |
| **S6** | **Airborne Otakebi** *(Detaching Flying Wing → Interceptor)* | 200 px bomber detaches wings into independent escort drones (break clamps during detach!), then folds into a banking interceptor that **overtakes you FROM BELOW** up telegraphed lanes (engines exposed from behind). |
| **S7** | **Obsidian Ouroboros** *(Caldera Drill-Wyrm)* | Drill head + **8 `chain_follow` basalt segments** (180 px) + tail stinger. P1 travelling peristalsis vent wave; P2 dives & **BREACHES into air layer** spitting geyser fans & lava lanes (dead segments shorten chain); P3 perimeter Ouroboros ring (open horseshoe if `≥ 5` segments severed). |
| **S8** | **Tempest Maw** *(Abyssal Mechanical Kraken)* | Armored eye-mantle + **6 `arc_limb` tentacle-arms** (2 air lashers, 2 mine-grapplers, 2 maelstrom siphons). **Mine-Feed (3× dmg)**: shoot mines gripped in claws! P2 **Sonar Dive** (3 pings → flank/below burst); P3 center Maelstrom whirlpool spokes (severed arms delete spokes). |
| **S9** | **The Gatekeeper** *(Modular Rail Bastion)* | Spans `x 40–230 px`: **3 sliding solid blast-walls** (non-lethal push, real bullet cover!) + 2 side-trench rail carriages + 3-leaf portcullis + piston vault. **Friendly-Fire Rail Bait**: walls block spotlights & enemy rails; bait locked rails across the boss's own carriages/portcullis to wreck them! |
| **S10** | **Crimson Sovereign** *(3-Form Transforming Finale, 110 s ceiling)* | **Form 1 (40%):** 600 px scrolling Stratosphere Dreadnought below you (ground layer) stripped bow-to-stern. **Form 2 (35%):** Shell shatters into debris revealing Aegis Core + **6 orbiting Royal Prism satellites** (rotating hex laser fence + 2-hop refraction). **Form 3 (25%):** Compact **Sovereign Ace Mech** on `duel_ai` (lagged strafe, dashed-feints, 120° crescent sword-beam, **`MIRROR-SHOT`** firing your own plane's pattern back, 20t 2× punish windows!). |

---

## 5. Sectors 7–10: 16 Brand-New NB3 Enemies, Interactive Mechanics & Mid-Bosses

| Sector (~95–105 s) | Interactive Stage Mechanics | 4 Brand-New NB3 Enemies (`core-s{7..10}-units`) | Bespoke Mid-Boss |
| --- | --- | --- | --- |
| **S7 Volcanic Caldera** *"Tectonic Breach"* | Telegraphed **Magma Fissures** + destructible **Basalt Cooling Valves** triggering **Slag Surges** (`×2–×8` chain wiping ground units) + shootable slag gantries. | `enemy_caldera_phalanx`, `enemy_slag_burrower`, `enemy_cinder_kamikaze`, `enemy_pyro_cluster_pod` | **Obsidian Drill-Crawler ("Ignis Drill")** (4-segment worm; pop 2 dorsal valves to drop carapace immunity) |
| **S8 Tempest Trench** *"Eye of the Hurricane"* | **Hurricane Squall Bands** (wind pushes planes & curves slow torpedoes) ↔ **Dead-Calm Eye** + **Storm Buoys** (chain-lightning arcs to disarm or weaponize!) + wreck subs. | `enemy_abyssal_sub`, `enemy_arc_link_pair`, `enemy_squall_vortex_pod`, `enemy_aegis_rig_projector` | **Tempest Hydro-Carrier + Twin Storm-Skiffs** (crash-dives; lure between charged buoys to strip armor) |
| **S9 Iron Bastion** *"Fortress Infiltration"* | **Sweeping Searchlights** → rail-sniper locks + **Sliding Blast-Doors & Laser Gates** (thread OR blow Conduit Relays for hidden Medal Cache!) + **Shield Relay Chains**. | `enemy_rail_mortar_wagon`, `enemy_bastion_mirror_escort`, `enemy_bastion_bastille_drone`, `enemy_rail_interceptor_hound` | **5-Car Armored Convoy "Ironwake"** (curves across diagonal crossovers; snap couplers OR blow bridge to derail for 50% HP!) |
| **S10 Apex Overlord** *"Ascent, Boarding & Reactor Trench"* | **Act 1** Stratosphere Climb → **Act 2** Mile-Long Exterior Deck Run (wave flak, super-cannons, shield drones) → **Act 3b** **Lethal Narrowing Reactor Trench** (`240→120 px` + alternating plasma vents!). | `enemy_sovereign_royal_guard`, `enemy_sovereign_prism_relay`, `enemy_sovereign_catapult_silo`, `enemy_sovereign_aegis_warden` | **"The Crimson Triarchy" (3-Ace Royal Guard Trio)** (rotating Lancer/Vesper/Binder roles; snipe Binder to collapse triangle & open bay doors!) |

---

## 6. Optimal Wave Execution Order, File Ownership & Shared-File Protocol

Following [docs/wave-protocol.md](../../wave-protocol.md), every parallel wave uses isolated worktrees (`isolation: "worktree"`) with **100% disjoint owned paths**. The coordinator exclusively integrates shared registries (`src/content/registry.ts`, `assets/sprites/packs.json`, `src/content/enemyHitGeometry.ts`, `src/render/renderer.ts` final wiring) and runs approved freezes once per wave.

### Wave 0 — Core Engine, Rig Compositor & Trophy/Anti-Slop Foundation (`SIM_SCHEMA_VERSION 7 → 8`)
*Dependency:* Base SHA `c48e19b` (plus this locked plan commit). Must land & pass tests before Waves 2–3.
- **Lane 0A (Sim Engine & Schema v8):**
  - *Owned:* `src/content/types.ts`, `src/sim/state/{world,pools,pilotStats}.ts`, `src/sim/systems/{boss,enemies,combat,movement,timeline,progression,stageMechanics}.ts`, `src/content/trophyBoons.ts`, `src/platform/storageV4.ts`, `tests/sim/{bossRigV2,stageMechanics,trophyBoons,threatMechanics}.test.ts`, `tests/content/bossUniqueness.test.ts`.
  - *Outcome:* All 6 Boss Rig v2 primitives, 7 StageMechanics primitives, Boss Trophy Boons (`upgradeMask` bits 9–14), Threat 3–5 attack/revenge hooks, Rail Cannon wall/plow/mirror pierce (`D-083`), `SIM_SCHEMA_VERSION = 8`, v7 checkpoint retirement, and 5 Anti-Slop Laws test harness (initially parameterized for migrated bosses, enforced on all 10 by Wave 3).
- **Lane 0B (Render Rig Compositor, Stage Hazard VFX & Trophy Strip):**
  - *Owned:* `src/render/bossVisuals.ts`, `src/render/hazardCues.ts`, `src/render/renderer.ts` (overlay `rotation`/`scaleX`/`scaleY`/`dir16Base`/`flashPartId`, submerged sonar/ripples, solid sliding walls, searchlight cones under bullets, lethal trench walls, multi-form boss bar segments inside D-045), `src/ui/overlays/RefitOverlay.tsx` (read-only Trophy strip), `tests/render/bossRigCompositor.test.ts`.
- **Gate 0:** `pnpm check:boundaries && pnpm typecheck` + all new Wave 0 unit tests + existing render/sim/storage suites green.

### Wave 1 — Nano Banana 3 Art Production Wave (4 Parallel Sector Art Lanes, Can Overlap With Wave 0!)
*Dependency:* Uses existing `tools/artgen/nb3.mjs` + `gemini-nano-banana-3` / `image-generator` (zero code dependency on Wave 0!).
- **Lane 1A (S7 NB3 Art):** `core-s7-units` (4 new S7 units + Ignis Drill), `core-s7-boss` (Obsidian Ouroboros head/maw/vertebrae/stinger + diff-scars + dossier), S7 NB3 biome & erupting fissure/valve plates (`tools/artgen/enemies/build_nb3_core_s7_units.mjs`, `tools/spritegen/buildCoreS7Boss.ts`, `core_s7.mjs`, `buildCoreS7Landmarks.ts`).
- **Lane 1B (S8 NB3 Art):** `core-s8-units` (4 new S8 units + Hydro-Carrier + Storm-Skiff), `core-s8-boss` (Tempest Maw mantle + 16-dir tentacle links/claws/crown + diff-scars + dossier), S8 NB3 storm lightning/sinking hulk plates.
- **Lane 1C (S9 NB3 Art):** `core-s9-units` (4 new S9 units + 5-car Ironwake train + searchlight/blast-door/relay props), `core-s9-boss` (The Gatekeeper 3 blast-wall slabs + carriages + portcullis + vault + diff-scars + dossier), S9 NB3 biome & set-piece plates.
- **Lane 1D (S10 NB3 Art):** `core-s10-units` (4 new S10 units + Crimson Triarchy aces), `core-s10-boss` (Crimson Sovereign 600 px 3-section flagship + 6 orbiting prism funnels + 8-dir Rival Ace Mech + diff-scars + dossier), S10 NB3 hull-breach & inner reactor trench tiles.
- **Wave 1 Coordinator Integration:** Register all 4 unit packs in `ENEMY_SPRITES` / `V8_UNIT_RIGS`, run `node tools/simsize/enemyHitGeometry.mjs`, `node tools/spritegen/genStagePacks.mjs`, `pnpm freeze:art`, `build_r2_presentation.mjs`, verify `coreS7toS10UnitsArtBible.test.ts` + `coreS7toS10BossArtBible.test.ts` + `bulletContrast.test.ts` + VRAM (`<= 40/56 MB`), and visually inspect 4× contact sheets!

### Wave 2 — Sectors 7–10 Complete Gameplay, Bosses & Living Rigs (4 Parallel Sector Lanes)
*Dependency:* Wave 0 + Wave 1 integrated on `main`.
- **Lane 2A (S7 Gameplay & Rig):** `src/content/sectors/sector7.ts`, S7 enemy defs & `boss_s7_magma_behemoth` (Obsidian Ouroboros) in `src/content/enemies.ts` / `bosses.ts` (split into per-sector modules `src/content/bosses/coreS7.ts`..`coreS10.ts` & `src/content/enemies/coreS7toS10.ts` during Wave 0 so all 4 lanes have **100% disjoint files**!), `src/render/bossVisualsCore/s7MagmaBehemoth.ts`, `src/render/terrain/sector7Volcano.ts`.
- **Lane 2B (S8 Gameplay & Rig):** `src/content/sectors/sector8.ts`, `src/content/bosses/coreS8.ts` (Tempest Maw), `src/content/enemies/coreS8.ts`, `src/render/bossVisualsCore/s8StormKraken.ts`, `src/render/terrain/sector8Tempest.ts`.
- **Lane 2C (S9 Gameplay & Rig):** `src/content/sectors/sector9.ts`, `src/content/bosses/coreS9.ts` (The Gatekeeper), `src/content/enemies/coreS9.ts`, `src/render/bossVisualsCore/s9AegisMonolith.ts`, `src/render/terrain/sector9Bastion.ts`.
- **Lane 2D (S10 Gameplay & Rig):** `src/content/sectors/sector10.ts`, `src/content/bosses/coreS10.ts` (3-Form Crimson Sovereign), `src/content/enemies/coreS10.ts`, `src/render/bossVisualsCore/s10CrimsonSovereign.ts`, `src/render/terrain/sector10Apex.ts`.
- **Gate 2:** All 4 S7–S10 sectors pass 5-plane `sim:probe`, `bossUniqueness`, `bossDismantle`, `v07TtkEnvelope` (110 s S10 ceiling), and rendered `gfx:capture` visual audit!

### Wave 3 — S1–S6 Anti-Slop Boss Reinvention, NB3 Hero Kits & 18–20 Min Pacing Compression
*Dependency:* Wave 2 integrated & verified (proving every Boss Rig v2 primitive before migrating S1–S6).
- **Lane 3A (S1, S2, S3 Bosses + NB3 Hero Kits):** Rebuild `boss_s1_colossus` (plows + ammo tender), `boss_s2_dreadnought` (90° broadside turn + torpedo wakes), `boss_s3_rail_fortress` (4-car articulated curving train + junction couplers) + their NB3 hero components & living rigs (`s1Colossus.ts`, `s2Dreadnought.ts`, `s3RailFortress.ts`).
- **Lane 3B (S4, S5, S6 Bosses + NB3 Hero Kits):** Rebuild `boss_s4_twin_leviathan` (asymmetric submerging Hammer + Harpoon sand-sharks), `boss_s5_cryo_carrier` (orbiting 3-mirror frost spire + cryo-pump), `boss_s6_otakebi` (detaching wing drones + bottom-up interceptor) + their NB3 hero components & living rigs (`s4Leviathan.ts`, `s5CryoCarrier.ts`, `s6Otakebi.ts`).
- **Lane 3C (Campaign Pacing Compression & Threat 3–5 Pass):** Trim redundant S1–S6 filler transit waves and re-author fixed act durations to hit **`~16:30–18:00` sim / `18–20 min` wall-clock** (`D-082`), wire S1–S6 Trophy Boons & Threat 3–5 mechanical wrinkles across all 10 bosses (`D-084`), and update `pacingInvariants.test.ts` to assert encounter density, reachable corridors, and campaign runtime.
- **Gate 3:** Full 10/10 `bossUniqueness.test.ts` (all 5 Anti-Slop Laws green across all 19 bosses!), `bossDismantle`, `campaignClear`, `v07TtkEnvelope`, `pacingInvariants`.

### Wave 4 — Balance Sweep, Authoritative Freezes, Visual Audit & Ship
- Run 48-seed 5-plane `pnpm balance:sweep` + continuous S1→S10 average-bot & mastered-bot verification (`≥ 75%` average clear rate on Threat 0, clean Threat 5 clearability, 0 timeouts across all 10 bosses).
- Run single authoritative `pnpm freeze:sim -- --write --reason "Core V2 ambitious overhaul: SIM_SCHEMA_VERSION 8, Boss Rig v2 across S1-S10, 16 NB3 enemies and stage mechanics in S7-S10, Trophy Boons, 18-20 min pacing"` and `pnpm freeze:art`.
- Run `pnpm build && pnpm gfx:capture` across **all 10 Core sectors (`core-s1..core-s10`, start/mid/boss + key boss phases)** and visually audit every screenshot via `read_file`.
- Run full `PLAYWRIGHT_PORT=<free> pnpm verify:v1` + all Chromium E2E suites (`v07`, `v08`, `avCabinet`, `v10`) on the exact final commit before pushing `main` and verifying GitHub Actions `Publish Fire Sharker` green.

---

## 7. Shared-File Ownership Matrix (Coordinator-Only Integration)

To guarantee zero merge conflicts across parallel worktrees:
- `src/content/registry.ts`, `src/content/bosses.ts` (barrel re-exporting `src/content/bosses/coreS*.ts`), `src/content/enemies.ts` (barrel re-exporting `src/content/enemies/coreS*.ts`) — split cleanly in Wave 0, barrel updates owned by Coordinator.
- `assets/sprites/packs.json`, `src/content/enemyHitGeometry.ts`, `assets/ui/bosses/dossiers.manifest.json` — regenerated by Coordinator via checked-in tools (`genStagePacks.mjs`, `enemyHitGeometry.mjs`, `build_r2_presentation.mjs`).
- `tests/sim/v07Freeze.test.ts`, `tests/sim/bots/campaignBots.ts` — re-frozen exclusively by Coordinator at Wave 0, Wave 2, and Wave 4 checkpoints.
- `src/render/renderer.ts` — owned by Lane 0B in Wave 0, then exclusively by Coordinator for enemy/pack registration hooks in Waves 1–3.
