# Fire Sharker v0.6 — Post-Playtest Overhaul, Toaplan Level Engine & Classic 10-Stage Campaign Plan

> **Baseline:** `main` @ `1d78c5c` (Fire Sharker v0.5 signed off; 40/40 Vitest files = 1,162 tests PASS, 0 boundary violations, 0 TS errors, 8/8 Rust tests, 30/30 Playwright E2E PASS ×2).
> **Mandate:** Up to 6 parallel `glm-5.4.high` worktrees for sim/content/ROM/tests + `neon.xhigh` or `opus.high` for ALL visual work (terrain renderer, 2× sprites, VFX, UI/HUD visuals) + mandatory **3-Model Review Council** (`1× neon.xhigh` + `1× opus.5.5.xhigh` + `1× astra.6.2.medium`) at the end of EVERY wave. Zero weakened release gates. Zero copyrighted ROM bytes committed to git.

---

## 1. User-Locked v0.6 Design Decisions

### 1.1 Precision Dodge (Replaces Weapon-Narrowing `FOCUS`)
- **Zero Weapon Effect:** Remove ALL `focusHeld` weapon narrowing, spread choke, Flamer Dragon Lance compression, Beam lane collapse, Torch cone compression, Seeker nose-lock / turn-rate boost / arc compression, and Wingman/Swarm FOCUS cadence triggers from `src/sim/systems/weapons.ts` and `src/sim/systems/combat.ts`. Wide weapons focus organically via classic Toaplan **point-blanking**; Emerald Beam owns long-range single-target DPS.
- **Pure Precision Dodge Hold:** Keep `INPUT_BIT.FOCUS` (Shift / LT / RB) strictly as **50% precision movement speed** (`focusSpeedFx` + `MASTERY_FLAG.FOCUS_STEER_COMFORT` `+8%` comfort, 0 DPS) plus crisp `L7_PlayerHitboxes` white hitbox dot & 4-corner cyan brackets.
- **5 Redesigned FOCUS-Coupled Hammers & Boons (IDs preserved for save compatibility):**
  1. `ham1_beam_refraction`: Fixed tight `±7°` (`spreadAng: 40`) slim flanking prism beams (always active, no FOCUS toggle).
  2. `ham1_seeker_breach`: Heavy Cruise Seekers (`shotClass === 3`, and all seekers at Lv 1–2) passively splash (`18 px`, non-boss) and shred `25%` armor (`SEEKER_BREACH_ARMOR_PEN_BPS`).
  3. `ham2_seeker_focus_overclock` (**Volley Overclock**): Passive `+16%` fire cadence (no FOCUS hold; stays `<= 1.35×` Hammer cap).
  4. `ham2_flamer_dragon_focus` (**Point-Blank Dragon Core**): Static center flames (`shotClass === 1`) deal `+22%` damage at close range (`<= 120 px`, i.e., `abs(originY - target.y) <= 30_720 Fx` or `fxWithinRadius(originX, originY, target.x, target.y, 30_720)`) and render with a white-hot spine. The `+22%` (`FLAMER_POINT_BLANK_BONUS_BPS = 2_200`) is summed **additively** into the shared `impactBonusBps` pool (`<= +45%`, non-wingman & non-shrapnel only) alongside Buckshot / Wildfire / Resonance / hardpoint Boons — never multiplied onto raw damage outside the cap — and stays bounded by the Hades boss-part bucket.
  5. `boon_swarm_focus_overclock` (**Swarm Overclock**): Boosts active Swarm pod cadence **only while the pilot is firing** (pods idle-ride at base cadence when the trigger is released): rank ladder `1.20× → 1.30×` across Rank 1–5 (`valuesByRank: [12_000, 12_250, 12_500, 12_750, 13_000]`) plus additive Rare `+0.10×` / Heroic `+0.20×` (`R1 1.20× / 1.30× / 1.40×`, `R5 1.30× / 1.40× / 1.50×`), clamped `<= 1.50×` in `getBoonEffectiveValue()`, strictly under the `10%` Swarm boss-part DPS ceiling.
- **UI & Options Labels:** HUD pill reads `DODGE` (keeping `data-testid="hud-focus-p1"`/`p2` & `data-focus`), Hangar stat reads `DODGE SPEED`, Controls/Options label reads `PRECISION DODGE`, and Flight Deck / `patternModel.ts` previews show authentic unfocussed patterns with zero "Hold FOCUS" weapon copy.

### 1.2 Spread (`wpn_spread`) — Flattened Damage Across the Entire Fan
Flatten outer/mid pellet damage so `minEmitterDmg / maxEmitterDmg >= 0.90` at EVERY tier Lv 1–6 (giving outer lanes true flank-clearing power while rewarding Toaplan point-blanking on bosses). Calibrated Wave 1 table (fan angles in Ang, `1024` = full turn; every pellet lands on a 16 px target at point-blank 36 px):

| Lv | cd (Hz) | Pellets | Emitters (`count × damageSub`) | Outer/Center | Emitted HP/s | Tier Jump |
|---:|---:|---:|---|---:|---:|---:|
| 1 | 6 (10 Hz) | 3 | `1×700` (C1) + `2×650` (C2, 44) | `0.929` | `200.0` | — |
| 2 | 6 (10 Hz) | 5 | `1×680` (C1) + `2×650` (C2, 30) + `2×620` (C2, 72) | `0.912` | `322.0` | `+61.0%` |
| 3 | 5 (12 Hz) | 8 | `2×540` (C1, ±5px) + `2×520` (C2, 30) + `2×500` (C2, 68) + `2×490` (C3, 110) | `0.907` | `492.0` | `+52.8%` |
| 4 | 5 (12 Hz) | 10 | `2×590` (C1, ±5px) + `2×570` (C2, 28) + `2×555` (C2, 62) + `2×545` (C3, 98) + `2×535` (C3, 136) | `0.907` | `670.8` | `+36.3%` |
| 5 | 4 (15 Hz) | 13 | `1×515` + `2×500` (C1, ±6px) + `2×490` (C2, 26) + `2×485` (C2, 54) + `2×475` (C3, 84) + `2×470` (C3, 114) + `2×465` (C3, 144) | `0.903` | `942.75` | `+40.5%` |
| 6 | 4 (15 Hz) | 17 | `1×515` + `2×505` (C1, ±6px) + `2×495` (C2, 24) + `2×490` (C2, 46) + `2×485` (C2, 68) + `2×480` (C3, 92) + `2×475` (C3, 116) + `2×470` (C3, 140) + `2×465` (C3, 162) | `0.903` | `1,236.75` | `+31.2%` |

- Delivered 36 px DPS ladder `200 / 322 / 492 / 670.8 / 942.75 / 1,236.75`, outer/center ratio `0.929 → 0.903` (never below `0.90`), outer fan angle `44 → 162` Ang (`~15° → ~57°`); every post-pip tier jump stays `>= +15%` (frozen by `tests/sim/v06Balance.test.ts` & `tests/content/budgets.test.ts`).

- `ham2_spread_wide_sweep`: +2 flanking outer crescents capped at `10%` of tier total per bolt (`<= +20%` emitted DPS, safely inside `<= 1.35×` Hammer cap across Lv 1–6).

### 1.3 Tight Bomb Economy
- **Airframe Caps (`src/content/airframes.ts` & `src/sim/constants.ts`):**
  - `BASE_STARTING_BOMBS = 1`, `BASE_MAX_BOMBS = 2`.
  - Standard airframes (`chassis_balanced`, `chassis_interceptor`, `chassis_phantom`): **`1` starting / `2` max** bombs.
  - Ironclad (`chassis_gunship`): **`2` starting / `3` max** bombs.
- **Mirror `Expanded Ordnance Bay` (`mirror_ordnance_bay`):**
  - Rank 1 (`200` Salvage): **`+1 Max Smart Bomb`** (`1/3` standard, `2/4` Ironclad).
  - Rank 2 (`400` Salvage): **`+1 Starting Smart Bomb`** (`2/3` standard, `3/4` Ironclad).
  - Hard cap: `<= 3` max on standard airframes, `<= 4` on Ironclad (and `0/0` when `wpn_seeker` is equipped).
- **Full-Shield Capacitor → Bomb Overflow (`src/sim/systems/capacitor.ts`):**
  - Overflow conversion rate reduced from `100%` → **`25%` (`BOMB_OVERFLOW_RATE_BPS = 2_500`)**.
  - **Passive `trickle` NEVER feeds `bombFragmentGauge`** (when `p.shieldCharges >= p.loadout.maxShieldCharges && source === 'trickle'`, return `0`).
- **Stage Bomb Depots:** Keep `enemy_bomb_depot` ONLY in **Sectors 2, 4, and 6** (3 per campaign). Replace S1, S3, S5 depots with `enemy_fuel_depot`.
- **Boss Bomb Anti-Cheese (`src/sim/systems/combat.ts`, `src/content/bosses.ts`, `src/sim/state/world.ts`):**
  - Tighten `bossDef.bombDamageCapSub` from `4.5%` → **`3.5%`** (`23_800 / 36_400 / 50_400 / 56_700 / 71_400 / 86_800` SubHp).
  - Add `lastBombDamageTick: number` to `BossRuntimeState` (initialized `TICK_NEVER`, registered in `STATE_SCHEMA` with a `TICK_NEVER` restore default so pre-field v0.5 snapshots can never restore `undefined`/`NaN`, and explicitly reset by `spawnBoss()` and `resetBossState()` so back-to-back boss encounters both accept their first bomb). Within **`BOSS_BOMB_DAMAGE_COOLDOWN_TICKS = 240`** (4.0 s) of the last bomb hit on the boss, subsequent bombs still erase all enemy bullets and grant full defensive i-frames, but deal **`0` boss damage** (emitting an armored clink cue — on the armored core(s), or once on the first active boss part / the hull for staged bosses without a live core slot yet, e.g. S6 Otakebi Phases 0–1). A `duo_barrage_protocol` salvo launched by a cooldown-guarded bomb is spawned with `allowBossDamage = false` (`isShrapnel`): it still seeks and damages non-boss adds but can never deal boss-part damage, not even when the missiles arrive later.

### 1.4 Volt-Seeker (`wpn_seeker`) Rebalance
- **Hard Tradeoff (`NO BOMBS · AUTO-SWARM`):**
  - Whenever `primaryWeaponId === 'wpn_seeker'`, `resolvePilotLoadoutV3` (and legacy `resolvePilotLoadout`) hard-locks **`startingBombs = 0, maxBombs = 0`** (even on Ironclad or with Mirror Ordnance Bay).
  - Bomb pickups collected by a `maxBombs === 0` pilot convert into **`+1,500` Score + `+25` Salvage + `+120_000` Capacitor (`+20%` shield charge)** (never wasted!).
  - Full-shield overflow with `maxBombs === 0` never increments `bombFragmentGauge`.
  - Clearly surfaced on Flight Deck weapon card (`NO BOMBS · AUTO-SWARM`) and HUD (`0 / 0 · NO BAY` badge).
- **Homing DPS Tax (`-25% to -26%` below v0.5, `cd = 8`, 7.5 Hz):**
  - Lv 1: `2×840` = `126.0 HP/s`
  - Lv 2: `2×690 + 2×650` = `201.0 HP/s` (`+59.5%`)
  - Lv 3: `2×780` (C3) + `6×380` (C0) = `288.0 HP/s` (`+43.3%`)
  - Lv 4: `2×1020` (C3) + `8×390` (C0) = `387.0 HP/s` (`+34.4%`)
  - Lv 5: `2×1320` (C3) + `10×430` (C0) = `520.5 HP/s` (`+34.5%`)
  - Lv 6: `2×1500` (C3) + `14×440` (C0) = `687.0 HP/s` (`+32.0%`)
- **On-Screen Acquisition + Launch Arc:**
  - `isEligibleSeekerTarget`: requires `e.y >= SEEKER_MIN_ACQUIRE_Y_FX` (`36 px = 9_216 Fx`), `e.x in [8 px, 262 px]`, `e.y <= 352 px` — stops off-screen spawn-camping! Both bounds are canonical `@sim/constants` exports (`SEEKER_MIN_ACQUIRE_Y_FX = 9_216`, `SEEKER_ACQUIRE_MARGIN_FX = 2_048`).
  - Seekers launch along their initial wing-pod fan angle and coast freely for **`SEEKER_LAUNCH_COAST_TICKS = 8`** (`0.13 s`, ~60 px) before homing engages (classic Macross outward bloom arc!).
- **Live Homing Uptime Parity:** the 100%-homing Seeker keeps **`~0.44`** live uptime on a patrolling boss versus `~0.31` for ballistic weapons (frozen as the `uptimeFactor` in `tests/content/budgets.test.ts` par-TTK projection, and verified by `tests/sim/campaignClear.test.ts`: the zero-unlock starter MK-I clears all 6 sectors with `wpn_seeker`, ZERO timeouts, worst boss `<= 75 s`).
- **`lowHold` Straight-vs-Wide Risk/Reward (`tests/sim/determinism.test.ts`, bottom-camping at `y >= 280 px`):** straight-ahead long-range weapons (Emerald Beam & Flamer twin static cores) stay within `<= 30%` boss-fight parity of each other, while the flattened wide Spread still clears Colossus `<= 60 s` (`3_600t`) without out-sniping Emerald Beam — wide fans reward Toaplan point-blanking, straight lanes own long-range single-target DPS.

---

## 2. Hybrid Toaplan Level Engine + Classic 10-Stage *Fire Shark* Campaign

### 2.1 Upgraded Shared Toaplan Level Engine (Wave 2A)
1. **Deterministic Integer Piecewise-Spline Flight Paths (`path: 'spline'`):**
   - `SplineStepDef = { angle1024: number; durationTicks: number; fireActive?: boolean; pause?: boolean; speedBps?: number }`.
   - `SplinePathDef = { id: string; startXFx?: number; startYFx?: number; steps: readonly SplineStepDef[] }`.
   - Built-in library (`src/content/flightPaths.ts`, 24+ classic Toaplan patterns: sweeping biplane flocks, S-curves, figure-8 dive loops, cross-screen pincers, rear/flank U-turns, carrier launches) PLUS per-sector `customFlightPaths?: readonly SplinePathDef[]` so imported ROM campaigns supply all 768 paths cleanly.
   - `EnemySlot` gets pure integer fields (`splineId`, `splineStepIdx`, `splineStepTicks`, `splineFireActive`, `formationId`, `parentEnemyUid`), all registered in `ENEMY_DEFAULTS` & `STATE_SCHEMA` (incrementing `SIM_SCHEMA_VERSION = 6`).
2. **Squadron-Wipe Bonus System:**
   - Fixed-capacity formation tracker on `TimelineState` (`formationSlots` fixed ring, zero dynamic GC).
   - Destroying every member of a formation (`formationId > 0`) drops `formationBonusDrop` (`'power' | 'medal_cache' | 'salvage_cache'`), awards `+1,500` base score, and emits `'squadron_wiped'` sim event.
3. **Scroll-Y-Anchored Continuous Map Segment (`kind: 'scroll_map'`):**
   - `ScrollSpawnEventDef` fires deterministically at `segmentScrollPx >= ev.atScrollPx` (synchronized 1:1 with the 2D landmark tilemap underneath).
   - Coexists cleanly alongside existing `fixed_set_piece`, `elastic_transit`, and `boss` segments.
4. **Heavy Multi-Turret Set-Piece Vehicles & Destructible Landmarks:**
   - New enemies (`src/content/enemies.ts` + 2× sprites in `src/render/sprites/bakery/enemies.ts`):
     - `enemy_heavy_landship` (multi-turret armored landship with linked `enemy_heavy_turret` pods)
     - `enemy_heavy_cruiser` (naval battleship set piece with linked bow/stern turrets)
     - `enemy_super_bomber` (4-engine aerial fortress set piece with wing escorts & dual spreads)
     - `enemy_heavy_turret` (independent destructible turret mounted to a parent `parentEnemyUid` with relative `(offsetXFx, offsetYFx)`, destroyed cleanly if parent hull explodes!)
     - `enemy_destructible_hangar` (destructible airfield/base hangar yielding high-value drops & craters)
     - `enemy_destructible_bridge` (destructible bridge deck section)

### 2.2 2D Landmark Tilemap Terrain Renderer (Wave 2B)
- `src/render/terrain/authoredTileField.ts`: `AuthoredTileTerrainField implements BiomeTerrainField`.
- Consumes a `TilemapData` (`cols: 20`, `rows: number`, `tiles: Uint8Array` of semantic `TileKind` `0..16` + flip bit `0x80`, `rowHeightPx: 16`, `biome: BiomeSectorId`).
- Renders 2× painted Toaplan landmarks (shorelines, bridges, tarmac runways, city blocks, river canyons, armored decks, fortress walls, forests, cliffs, ice sheets) directly into `TerrainRibbon`'s existing `L0c_Terrace` RGBA toroidal strip: **0 extra VRAM**, **100% `TERRAIN_LIMITS` & 5-path CVD/HC compliant** (`0` forbidden magenta!).
- Wired into `createSectorTerrainField` whenever a sector defines `tilemap?: SectorTilemapDef`.

### 2.3 Clean-Room Local *Fire Shark* ROM Importer (Wave 2C)
- **Zero Copyrighted ROM Bytes in Git:** Parser operates 100% client-side on user-supplied `.md` / `.bin` / `.zip` files (pure TypeScript ZIP reader + native `DecompressionStream('deflate-raw')`, zero new npm packages!).
- **Verified Mega Drive ROM Offsets (`Fire Shark (Europe).md` / `Same! Same! Same!`, 512 KiB):**
  - Header validation (`0x120..0x180`: `FIRE SHARK` or `SAME SAME SAME`, size `>= 524,288` bytes).
  - Ground Tilemap: `0x0DAE0..0x206D8` (`3,839` rows × `20` bytes/row, bit `0x80` = H-flip; 10 stages × ~384 metatile rows).
  - Stage Biome/Palette Triggers: `0x04F28..0x05144` (46 × 12-byte records up to sentinel `0x8000`).
  - Master Spawn Table: `0x0206E0..0x028140` (`3,916` × 8-byte BE records `(scrollRow, col, (cls<<8)|sub, param)`, `col === 0xFFFF` sync markers skipped).
  - Flight Splines: `MOVE_IDX @ 0x0281E0` (`768` × u16 BE offsets) → `MOVE_SEQ @ 0x0287E0` (4-byte `(x0, y0)` header + `(cmd_angle64, duration)` pairs; `angle1024 = (angle64 & 63) << 4`; `cmdBits 0` = move, `1` = move+fire, `2` = pause/ctrl, `3` = end).
  - Enemy Property Table: `ENEM_TBL @ 0x05D74` (`70` × 32-byte records providing exact speed, HP tier, and air/ground layer hints to map all 65+ ROM enemy classes cleanly onto Fire Sharker's enemy roster + new heavy vehicles + 10 adapted Fire Shark bosses!).
- **Persistence & Flight Deck UX:**
  - `src/storage/romCampaignStore.ts`: Persists parsed `ClassicCampaignBundle` in IndexedDB (with graceful in-memory fallback), so a one-time import unlocks the **Classic 10-Stage Campaign** permanently on the Flight Deck (with a clear "Remove" option).
  - Balanced cleanly for Fire Sharker: P-icons pace to Lv 6 by Stage 6–7, Boons & Hammers trigger across the 10 stages, and 3 Bomb Depots appear across Stages 3, 6, and 9.
  - Core `CONTENT_REGISTRY` & `CONTENT_HASH` stay 100% untouched; Classic Campaign constructs a derived `ContentRegistry` overlay only when launched!

---

## 3. Execution Waves & Disjoint Worktree Ownership

### Wave 1 — Playtest Overhaul (3 Parallel `neon.high` Worktrees + 3-Model Council)
- **Worktree 1A (Sim & Content Balance):**
  - Files: `src/sim/constants.ts`, `src/sim/state/world.ts`, `src/content/airframes.ts`, `src/content/mirror.ts`, `src/content/weapons.ts`, `src/content/bosses.ts`, `src/content/boons.ts`, `src/content/sectors/sector1.ts` (bomb depot → fuel depot only), `src/content/sectors/sector3.ts` (bomb depot → fuel depot only), `src/content/sectors/sector5.ts` (bomb depot → fuel depot only), `src/sim/systems/weapons.ts`, `src/sim/systems/capacitor.ts`, `src/sim/systems/combat.ts`, `src/sim/systems/economy.ts`, `src/sim/systems/progression.ts`.
  - Delivers: Precision Dodge (0 weapon FOCUS), 5 redesigned Hammers/Boons, flattened `wpn_spread`, `wpn_seeker` `maxBombs = 0` + DPS tax + on-screen `y >= 36 px` + `12t` coast arc, tight bomb caps (`1/2` / `2/3` / Mirror R1 `+1 max` R2 `+1 start` / `25%` overflow / 0 trickle / 3 depots / `240t` boss bomb cooldown & `3.5%` cap).
- **Worktree 1B (UI / HUD / Renderer / Strings):**
  - Files: `src/ui/format.ts`, `src/ui/hangar/hangarModel.ts`, `src/ui/hangar/LoadoutPanel.tsx`, `src/ui/hangar/HangarScreen.tsx`, `src/ui/hud/CombatFrame.tsx`, `src/ui/overlays/WeaponSelectOverlay.tsx`, `src/ui/settings/SettingsPanel.tsx`, `src/ui/viz/patternModel.ts`, `src/app/hudStore.ts`, `src/render/renderer.ts` (remove FOCUS-gated seeker reticle; keep L7 hitbox dot & brackets).
  - Delivers: `DODGE` pill, `DODGE SPEED` stat, `PRECISION DODGE` labels, `NO BOMBS · AUTO-SWARM` badge on Volt-Seeker + `0 / 0` HUD no-bomb-bay indicator, updated Spread/Seeker/Mirror/Hammer/Boon descriptions & previews.
- **Worktree 1C (Wave 1 Test Suite & Verification):**
  - Runs after 1A+1B merge on `main` (or writes `tests/sim/v06Balance.test.ts` + updates affected existing balance/UI/snapshot tests and re-freezes `GOLDEN_SECTOR_HASHES`).
- **Wave 1 Gate:** 3-Model Review Council (`neon.xhigh` + `opus.5.5.xhigh` + `astra.6.2.medium`) + remediation until 0 P0 / 0 P1.

### Wave 2 — Toaplan Level Engine, 2D Landmark Renderer & Clean-Room ROM Importer (3 Parallel `neon.high` Worktrees + 3-Model Council)
- **Worktree 2A (Sim Toaplan Level Engine):**
  - Files: `src/content/types.ts`, `src/content/flightPaths.ts` (new), `src/content/enemies.ts`, `src/sim/constants.ts`, `src/sim/state/events.ts`, `src/sim/state/pools.ts`, `src/sim/state/world.ts`, `src/sim/systems/timeline.ts`, `src/sim/systems/enemies.ts`, `src/sim/systems/combat.ts`, `src/sim/step.ts`.
  - Delivers: Integer piecewise-spline path runner, squadron-wipe bonus tracker & event, `scroll_map` segment runner, linked multi-turret heavy vehicles (`enemy_heavy_landship`, `enemy_heavy_cruiser`, `enemy_super_bomber`, `enemy_heavy_turret`, `enemy_destructible_hangar`, `enemy_destructible_bridge`).
- **Worktree 2B (2D Landmark Tilemap Renderer & Heavy Sprites):**
  - Files: `src/render/terrain/authoredTileField.ts` (new), `src/render/terrain/sectorTerrainField.ts`, `src/render/terrain/types.ts`, `src/render/sprites/bakery/enemies.ts`, `src/render/sprites/catalog.ts`, `src/render/renderer.ts` (`squadron_wiped` callout + dynamic tilemap sector wiring).
  - Delivers: Zero-extra-VRAM 20-column 2× painted landmark terrain renderer + 2× sprites for all new heavy vehicles/structures (100% VRAM & 5-path CVD/HC safe).
- **Worktree 2C (Clean-Room Local *Fire Shark* ROM Importer + Persistence + Flight Deck UI):**
  - Files: `src/content/romImport/zipReader.ts` (new), `src/content/romImport/fireSharkRomParser.ts` (new), `src/content/romImport/classicCampaignBuilder.ts` (new), `src/storage/romCampaignStore.ts` (new), `src/app/gameController.ts`, `src/ui/overlays/WeaponSelectOverlay.tsx`, `src/ui/styles/arcade.css`.
  - Delivers: Runtime `.md`/`.bin`/`.zip` parser (zero ROM bytes in git!), IndexedDB persistence, Flight Deck `FIRE SHARKER (6 SECTORS)` / `CLASSIC 10-STAGE (ROM)` switcher, full 10-stage playable Classic Campaign!
- **Wave 2 Gate:** 3-Model Review Council (`neon.xhigh` + `opus.5.5.xhigh` + `astra.6.2.medium`) + remediation until 0 P0 / 0 P1.

### Wave 3 — Re-Author Core 6 Sectors + Full Tests, E2E & Release Sign-Off (3 Parallel `neon.high` Worktrees + Final 3-Model Council)
- **Worktree 3A (Core Sectors 1–3 Overhaul):**
  - Files: `src/content/sectors/tilemaps1to3.ts` (new), `src/content/sectors/sector1.ts`, `src/content/sectors/sector2.ts`, `src/content/sectors/sector3.ts`.
  - Delivers: Toaplan-grade choreographed spline waves, squadron-wipe bonuses, 20-column landmark tilemaps (harbors, bridges, airfields, islands, railyards), frequent mid-stage heavy multi-turret vehicles (Landships, Cruisers, Super Bombers), and crisp pacing peaks/valleys!
- **Worktree 3B (Core Sectors 4–6 Overhaul):**
  - Files: `src/content/sectors/tilemaps4to6.ts` (new), `src/content/sectors/sector4.ts`, `src/content/sectors/sector5.ts`, `src/content/sectors/sector6.ts`.
  - Delivers: Canyon highway convoys, frozen airbase runways, destructible hangars, giant battleship sky-citadel deck gauntlets, escalating multi-turret heavy set pieces, and crisp climax pacing!
- **Worktree 3C (Full Verification, Live ROM Integration Test, Golden Hashes & E2E):**
  - Runs after 3A+3B merge: adds `tests/sim/toaplanEngine.test.ts`, `tests/render/authoredTileField.test.ts`, `tests/content/fireSharkRomParser.test.ts` (with graceful local verification against `/home/ahirice/Downloads/Fire Shark (Europe).zip`), updates Playwright E2E + golden hashes, and passes full build, Rust `cargo test && clippy`, and 2× consecutive Playwright runs!
- **Final Release Gate:** 3-Model Release Sign-Off Council (`neon.xhigh` + `opus.5.5.xhigh` + `astra.6.2.medium`) → 0 P0 / 0 P1 → Sign-off!

---

## 4. Non-Negotiable Release Invariants (Zero Weakening)
- `pnpm exec tsc --noEmit` → 0 errors.
- `node scripts/check-boundaries.mjs` → 0 architectural boundary violations (`sim/` zero PixiJS/DOM/Math.*; `content/` zero runtime side effects).
- `pnpm test` → 100% PASS (including `>= +15%` weapon tier jumps, `<= 70 s` Boss Par TTK across all 5 weapons × all 6 bosses, `<= 1.25×` evolution cap, `<= 1.35×` Hammer cap, `[1.0, 2.0]×` full Hades build cap, `L4_PlayerFire <= 35%`, `<= 10 MB` Atlas / `<= 22 MB` Total VRAM, 0 forbidden magenta across raw + all 4 CVD/HC paths, `>= 90%` Beam continuity & `<= 38 px` width, 13 YM2612 OST tracks + boss tempo untouched, bit-identical deterministic replay/state hashes).
- `pnpm run build` + `node scripts/check-web-bundle.mjs` → PASS (0 Tauri SDK refs in web `dist/`).
- `cargo test --manifest-path src-tauri/Cargo.toml` + `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings` → PASS.
- 2 consecutive Playwright E2E runs (`pnpm exec playwright test --workers=2`) → 100% PASS across Chromium & Firefox, `v01a` SwiftShader `p95Frames <= 2.0`.
- Zero copyrighted ROM bytes anywhere in `git ls-files`!
