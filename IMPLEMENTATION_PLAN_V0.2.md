# Fire Sharker — v0.2 Implementation Plan ("Flight Deck & Firepower")

> **Status:** Draft for Council Review (post-v0.1 live playtest synthesis)
> **Baseline:** `main` @ `27ac206` (19/19 Vitest suites · 457/457 tests · 5/5 Playwright E2E · 0 boundary violations)
> **Source Playtest Findings & Audits:**
> - Menu UX/UI & Visual Design Audit (`opus.5.5.high`)
> - Weapon Trinity Balance, Range & Survivability Audit (`neon.high`)
> - Powerup (`P`) Impact & Escalation Cadence Audit (`neon.high`)
> - Combat VFX, Weapon Readability & Audio Juice Audit (`opus.5.5.high`)

---

## 0. Executive Summary & v0.2 Goals

Live playtesting validated Fire Sharker's core arcade loop — catchy FM music, unmistakable enemy projectile readability, strong dodging tension, distinct weapon archetypes, and working controller support — while exposing **three critical player-facing failures** that v0.2 completely resolves:

| # | Playtest Pain Point | Verified Root Causes | v0.2 Solution |
|---|---|---|---|
| **1** | **Menus are ugly, confusing & frustrating to navigate** | 5-row solo CSS grid bug creating a 450px empty slab; `auto-fill` leaving 9 empty tracks on 1920px; stranded Power Budget; unbundled system fonts at 8–10px; red focus = red error; mouse stealing gamepad cursor; unscoped global-wrap nav teleports; split 4-tab craft/equip; 3 permanently locked airframes; dev strings (`v0.1b`, `STATE HASH`). | **"FLIGHT DECK" Total Menu & UX Revamp:** Bundled `Chakra Petch` + `JetBrains Mono` typography (11px floor), centered responsive Command Frame (`1560×980` over atmospheric flight-deck backdrop), live Canvas2D `ShotPatternPreview` & interactive SVG `ShipSchematic`, 2-column Hangar Command Deck with live focus Inspector & `CRAFT & EQUIP`, true zoned spatial nav + input modality (`pointer`/`keyboard`/`gamepad`), real Airframe unlock paths, revamped Title/Pause/Retrofit/Debrief + Options overlay. |
| **2** | **Spread survives minutes; Shark Fire & Beam feel super short-range and die immediately** | `wpn_flame` hard-capped at `151 px` (41.9% height — can't reach hovering Red Blimps at `y=80` or Boss at `y=90`!), single 12px toothpick across Lv 1–4, 0 pierce, strictly lowest DPS (even bots timed out Colossus!). `wpn_beam` had 50px pitch vs 24px sprite (26px black gap = short dots), 0 pierce (low infantry snuffed bolts mid-screen), 14px razor-thin lane identical from Lv 1–4, and point-circle tunneling. | **Balanced, Distinct Weapon Trinity:** `wpn_flame` upgraded to `250 px` (~70% screen) close-to-mid roaring multi-plume torrent (`3→4→5→6` plumes, `128→250px` sear falloff, innate `pierce 1→2`, `276→648` close DPS); `wpn_beam` upgraded to continuous unbroken `360 px` full-screen emerald prism laser (`12 px/t`, `3t` cadence, `38 px` seamless overlapping beam segments, innate `pierce 1→2`, `2→4→5→5` lanes `16→38 px` wide, `260→620` DPS, swept collision `fxSegmentHitsCircle`); `wpn_spread` keeps full-screen crowd-control anchor with smooth `3→5→7→9` stream escalation. All 3 weapons pass Baseline + Mastered Sector 1 clear gates! |
| **3** | **Picking up `P` powerups feels invisible** | Sector 1 only dropped **3 `P` icons total** (`P_ICONS_PER_TIER = 3`), so pickups #1 and #2 changed **zero** combat stats/visuals/audio, **Lv 3 & Lv 4 were literally unreachable in Sector 1**, VFX ignored `power` pickups completely, Beam & Flame sprites barely escalated, and gunshots sounded identical across Lv 1–4. | **Visceral Every-Pickup Powerup Escalation:** Ramping `[1, 2, 3]` curve (`P_ICONS_FOR_NEXT_TIER`) + immediate `+8%` active sub-step overdrive per intermediate pip + **7 stage + 1 boss recovery `P` drops** in Sector 1. Pickup #1 (~8s) triggers an immediate full `Lv 1 → Lv 2` geometric transformation! Synchronized sim events (`weapon_level_up`, `power_pickup`, `weapon_level_down`) drive L5 shockwave rings, pixel callouts (`LEVEL UP! LV 2`, `MAX POWER!`, `POWER +1!`), ship white flash + wingtip power lights, escalating Lv 1–4 weapon sprites + muzzle flares + impact splashes, triumphant FM power-chord arpeggio + meatier Lv 3–4 shot SFX, and HUD bezel delta cards (`LV1→LV2 · 5-WAY · +62% DMG`)! |

**Non-Negotiable Invariants Preserved in v0.2:**
1. Zero floats, zero `Math.*`, zero DOM/browser imports under `src/sim/**` (enforced by `scripts/check-boundaries.mjs`).
2. `src/ui/**` never imports `@render`, `@audio`, or `@platform`.
3. `L6` enemy bullets ALWAYS render above `L4` player fire and `L5` VFX; zero additive bloom (`blendMode: 'normal'` only); palette law keeps all player/UI VFX strictly outside the reserved magenta `275°–345°` enemy bullet band.
4. `L4` group-composited player fire remains `70%` Solo / `<= 40%` single-pass Local 2P and strictly `<= 35%` (`34,020 px`) playfield coverage across ALL 3 weapons at 2P Lv 4.
5. Deterministic cross-engine replay verification (Node V8 === Chromium V8 === Firefox SpiderMonkey).
6. Hangar permanent power budget invariants intact (`weaponMastery <= +15%`, combined permanent `<= +25%`, `maxed Lv 1 <= base Lv 2`).

---

## 1. Pillar A — State-of-the-Art "FLIGHT DECK" Menu & UX/UI Overhaul

### 1.1 Shell, Typography & Color System (`src/ui/styles/fonts.css`, `tokens.css`, `arcade.css`)
- **Self-Hosted Bundled Fonts (no CDN):** Install `@fontsource/chakra-petch` (weights 600, 700) for display titles/card headers/hero metrics and `@fontsource/jetbrains-mono` (weights 500, 700) for labels, telemetry, and prompts.
- **Type Scale & Readability Floor:** Minimum text size **`11px`** everywhere (`--t-micro: 11px` floor; `--t-label: 12px`; `--t-body: 14px`; `--t-ui: 15px`; `--t-h3: 20px`; `--t-h2: 28px`; `--t-h1: 42px`; `--t-hero: clamp(56px, 7.5vw, 112px)`). Scale proportionally with `--u: clamp(1px, calc(100svh / 960), 1.3px)` on high-res displays while keeping `1280×720` crisp and unclipped. Remove global `-webkit-font-smoothing: none` (apply pixelated rendering only on `.fs-pixel` LED score digits and pixel canvases).
- **Centered Command Frame (`.fs-shell` + `.fs-frame`):**
  - Full-viewport atmospheric flight-deck canvas behind the frame: deep military-slate radial gradient, subtle `32px` cyan blueprint grid (`4%` opacity), 4-corner vignette, and faint hangar gantry silhouette SVG.
  - Centered `.fs-frame`: `width: min(100% - 32px, 1520px); height: min(100svh - 24px, 940px); margin: auto` with crisp 2px steel bevels, corner reticle brackets, and stencilled deck header (`BAY-07 · SQUADRON COMMAND`). Zero barren black void at `1920×1080`, zero scrollbar clipping at `1280×720`.
- **Clean Color Role Separation:**
  - `--focus`: `#eaf6ff` corner target-lock brackets + `#3fd6f0` crisp hard border (NO longer red!).
  - `--cta`: Amber `#f5b324` reserved exclusively for the **single primary action** per screen (`LAUNCH`, `CRAFT & EQUIP`, `RESUME`).
  - `--currency-salvage`: `#f5b324` (gear icon) · `--currency-frag`: `#b98cff` violet (shard icon — no longer collides with emerald `EQUIPPED`).
  - `--ok`: Emerald `#2ee58d` (`EQUIPPED` / stat gain) · `--danger`: Crimson `#e03c3c` (destructive actions & Prototype drawbacks ONLY).
  - `--p1` (`#e03c3c`) / `--p2` (`#f0a020`): strictly pilot identity tags and 2P dual cursors.
  - `--tab-active`: Crisp steel-white bottom bar + elevated deck plate (no longer competing amber).

### 1.2 Living Visual Components (`src/ui/viz/`)
All components live strictly under `src/ui/viz/` and import ONLY `@content/*` and `@app/hudStore` types:
1. **`patternModel.ts` + `ShotPatternPreview.tsx`:**
   - Pure deterministic mini-emitter reading real `WEAPONS[id].tiers[level - 1]`, `hardRangeCapFx`, `falloff`, and `EVOLUTIONS[id].behaviors` (simulates looping ~60-tick firing pattern on an integer-scaled Canvas2D viewport with `image-rendering: pixelated`).
   - Draws the player ship silhouette at bottom-center, live moving weapon projectiles (Cyan Chevrons, Multi-Plume Shark Fire with `250px` sear line, Continuous Emerald Prism Laser Column), an explicit right-edge **REACH ruler** (`100%` Spread/Beam, `69%` Shark Fire), dummy target row with hit sparks, and optional **compare ghost** overlay when inspecting a different weapon or evolution in the Hangar!
   - Supports `reducedMotion` (renders a crisp frozen multi-tick long-exposure frame) and auto-pauses when hidden (`document.hidden`).
2. **`ShipSchematic.tsx`:**
   - Crisp inline SVG top-down tactical blueprint per Airframe (`MK-I Fire Shark`, `Valkyrie`, `Ironclad`, `Phantom Experimental`) with **6 interactive hardpoint sockets** (`PRIMARY`, `SECONDARY`, `SHIELD CORE`, `WINGMAN`, `ORDNANCE`, `AVIONICS`) connected via clean leader lines to status nodes.
3. **`StatBar.tsx` & `CostTag.tsx`:**
   - Segmented horizontal bars with emerald/crimson **delta ghosts** previewing stat changes on focus, plus custom inline SVG currency glyphs (`Salvage` gear, `Fragment` shard) and clear `NEED X MORE` affordance.

### 1.3 Screen-by-Screen Redesign
1. **Title / Quick-Launch (`WeaponSelectOverlay.tsx`):**
   - **Header bar:** Iconic `FIRE SHARKER` Chakra Petch stencil marquee (`TACTICAL AIR SQUADRON · 19X9`) + top-right `[⚙ OPTIONS]` (`OptionsOverlay` reusing extracted `SettingsPanel`) and `[? CONTROLS]` sheet modal.
   - **Mode row FIRST (before Launch!):** Prominent `[ 1P SOLO | 2P CO-OP ]` segmented selector + inline `CoopInputWarning` when 2P lacks a second device.
   - **Hero 4-Column Deck:**
     - **3 Live Weapon Launch Cards** (`SPREAD`, `SHARK FIRE`, `EMERALD BEAM`): each features a live `ShotPatternPreview` (animates Lv 1, morphs to Lv 4 on focus/hover after 500ms to preview weapon growth!), 3 content-derived 5-segment bars (`REACH`, `POWER`, `CONTROL`), plain-English archetype tagline, and `▶ LAUNCH` CTA (disabled cleanly with `NEED 2P INPUT` when co-op input is invalid).
     - **Squadron Hangar Card:** Ship schematic thumbnail, current Salvage & Fragment balances, and live emerald/amber **`N UPGRADES READY`** pill powered by `craftableNow(save)`.
   - **Checkpoint Strip (conditional):** Clean horizontal bar `[▶ RESUME CHECKPOINT · SECTOR N] [✕ DISCARD]`.
   - **Modality-Aware `PromptBar` Footer:** Replaces the 4-line static text wall with crisp live button glyphs matching the active input device (`Pointer` / `Keyboard` / `Xbox` / `PlayStation`).
2. **Squadron Hangar "Command Deck" (`HangarScreen.tsx` + Panels):**
   - **Grid Bug Fixed Permanently:** Explicit 4-row Command Frame grid (`topbar` / optional `coop-banner` / `minmax(0, 1fr)` split body / `prompt-bar`) — zero floating footer, zero 450px black slab in Solo or Co-op!
   - **Topbar:** `◀ TITLE` · `SQUADRON HANGAR` · `RANK 01` with live XP bar (`xp / nextRankXp`) · `⛭ SALVAGE` & `◆ FRAGMENTS` (with focus/click explainer popovers) · `[1P SOLO | 2P CO-OP]` · `[EDIT 1P | 2P]` (in 2P) · `[▶ LAUNCH SORTIE]` (sole amber CTA).
   - **Left Column (`40%` — Hangar Bay, persistent across tabs):**
     - Compact Airframe Carousel (`◀ MK-I FIRE SHARK ▶` + unlock badge or inline unlock CTA for `Valkyrie`, `Ironclad`, `Phantom`).
     - Interactive `ShipSchematic` with 6 hardpoint socket nodes (clicking/focusing a socket highlights the matching slot & filters/focuses the Arsenal!).
     - Compact live `ShotPatternPreview` of the equipped Primary (or hovered Arsenal item with compare ghost!) + human-readable `StatBar`s (`SPEED`, `FOCUS SPEED`, `SHIELDS`, `BOMBS`, `SWAP TIME`) + compact horizontal **Power Budget** bars (`DPS`, `GAUGE`, `SHIELDS`) with explainer popover — retiring the lonely 168px right-edge tower!
   - **Right Column (`60%` — Arsenal + Live Inspector):**
     - **4 Clean Tabs** (`Q/LB` · `E/RB`): `LOADOUT`, `EVOLUTIONS`, `MODULES`, `BLUEPRINTS` (preserving all `hangar-tab-*` testids!).
     - **Arsenal Grid (`auto-fit`, 2–3 spacious columns):** Clean card hierarchy with state ribbon (`EQUIPPED`, `OWNED`, `CRAFTABLE`, `NEED X ⛭`, `NEEDS BLUEPRINT`). Preview/post-v0.2 items collapse into a single expandable `"CLASSIFIED · HIGHER TECH LEVELS"` teaser bar — zero dithered half-screen clutter and zero `"v0.1b"` / `"POST-v0.1"` dev text!
     - **Persistent Bottom Inspector Panel:** Updates live as focus moves across ANY card (serving gamepad & keyboard users seamlessly without browser `title=` tooltips!). Displays name, clear description, stat delta preview, currency cost, and **one contextual primary CTA** (`CRAFT & EQUIP` with `craft-equip-*` testid, plus `CRAFT` with `craft-*` testid and `EQUIP` with `equip-*` testid preserved cleanly so crafting and equipping both work in one click AND existing E2E hooks remain 100% deterministic!).
   - **Plain-English Jargon Cleanup (`strings.en.ts`):** Replace `SPD`/`FOC`/`CAP`/`SHLD`/`TECH TIER`/`HORIZONTAL EVOLUTIONS`/`v0.1b FIELD-READY` with clear, crisp arcade-military language (`SPEED`, `FOCUS SPEED`, `GAUGE CHARGE`, `SHIELDS`, `TECH LEVEL`, `WEAPON EVOLUTIONS`).
3. **Real Airframe Unlock Progression (`progression.ts`, `storage.ts`, `HangarScreen.tsx`):**
   - Starting fresh save still seeds `unlockedAirframes: ['chassis_balanced']` (preserving test compatibility).
   - **Valkyrie (`chassis_interceptor`):** Auto-unlocks in `applyDebriefPayout` on first Sector 1 clear (`clearedBossIds.includes('boss_s1_colossus')`) OR craftable in Hangar for `300 ⛭`.
   - **Ironclad (`chassis_gunship`):** Craftable in Hangar for `350 ⛭` (pure `unlockAirframe(save, id, registry)` helper in `progression.ts` + `actions.unlockAirframe(id)` on `GameController`).
   - **Phantom Experimental (`chassis_phantom`):** Auto-unlocks on first **Full Boss Dismantle** (`totalFullDismantles >= 1`) OR unlockable with `3 ◆` Blueprint Fragments!
   - Zero dead/un-unlockable airframe cards!
4. **Pause Overlay (`PauseOverlay.tsx`) & Shared `SettingsPanel.tsx`:**
   - **2-Column Command Modal:** Left column holds `RESUME`, `RESTART SORTIE`, `ABORT TO HANGAR` + single-row `←/→` adjustable Settings (`SOUND`, `MASTER`, `MUSIC`, `SFX`, `HITBOX`, `SCREEN SHAKE`, `REDUCED FLASH`, `COLOR-BLIND` — cutting nav stops from 14 to 10!). Right column shows live **Run Summary** (Sector, Score, Multiplier, Active Weapons + Lv, Retrofits collected, mid-sector Salvage abort warning, and modality-aware Controls reference).
   - Gamepad `B` / Keyboard `X` cleanly resumes from Pause (while `Escape` remains owned by platform `InputPoller` so it never double-toggles).
   - `SettingsPanel` is shared identically by Title's new `OptionsOverlay`!
5. **Retrofit Picker Overlay ("Arcade Card Draft" — `RetrofitPickerOverlay.tsx`):**
   - Staggered deal-in animation (`steps(6)`, skipped under `reducedMotion`), arming confirm inputs only after deal-in + existing held-button mask guard.
   - Spacious draft cards with category color stripe (`OFFENSE` amber / `DEFENSE` cyan / `UTILITY` violet), crisp inline SVG effect icons, clear numeric effect line, and **human-readable Synergy chips** derived from `STRINGS_EN.weapons` / `STRINGS_EN.evolutions` (replacing the raw regex!).
   - Current Build strip showing equipped weapons & already-taken retrofits so players can evaluate synergy at a glance.
   - **Local 2P:** Distinct left (`1P`) and right (`2P`) side-by-side 3-card hands instead of confusing shared rows, preserving all `useDualCursorNav` bindings and `retrofit-p{1,2}-*` testids.
6. **Debrief Overlay ("Sortie Report" — `DebriefOverlay.tsx`):**
   - Celebratory outcome banner (`SECTOR CLEARED` / `SORTIE FAILED`), skippable stat count-up (`SCORE`, `TIME`, `BOSS`, `NO-HIT`, `KILLS`, `GRAZES`, `MAX CHAIN`, `MAX WEAPON LV`), Rank XP progress bar, Payout ledger (`+⛭ Salvage`, `+XP`, `+◆ Fragments`, `New Blueprints`).
   - **Next-Upgrade Funnel Card:** Uses `craftableNow(save)` — if an upgrade is affordable, renders a highlighted **`⚒ CRAFT {NAME} IN HANGAR`** CTA that opens the Hangar directly to that tab/item; otherwise shows progress toward the next closest unlock.
   - Moves `DOWNLOAD REPLAY` and `STATE HASH` cleanly into a collapsible `Replay & Verification` disclosure so dev telemetry never clutters the victory celebration (while keeping `debrief-hash` and `debrief-replay` testids accessible).
7. **In-Combat HUD Level-Up Feedback (`CombatFrame.tsx`):**
   - On `weaponLevel` increase, the wing weapon panel plays a crisp 900ms highlight pulse and briefly displays a 2-line upgrade delta badge (`LV 1 → LV 2 · 5-WAY · +62% DMG`) computed from `WEAPONS` via pure `weaponLevelDelta(id, from, to)` — zero pixels drawn over the playfield.

### 1.4 Zoned Spatial Navigation & Input Modality (`useFocusNav.ts`, `inputModality.ts`)
- **`inputModality.ts`:** Lightweight external store tracking `'pointer' | 'keyboard' | 'gamepad'` + detected controller family (`'xbox' | 'ps' | 'generic'`). Pointer modality activates ONLY after real pointer movement `> 4px` since the last keyboard/gamepad intent — eliminating resting-cursor hijacking!
- **Zoned Spatial Routing in `useFocusNav.ts`:**
  - Extend `getItemProps(index, { zone?, disabled?, actions? })` + optional `zoneLinks: Record<zone, Partial<Record<Dir, zone>>>` + per-zone remembered index (`Map<zone, index>`).
  - Default `wrap` to `false` on screen-level hooks (while preserving `resolveSpatialNext`'s `wrap` parameter for existing unit tests).
  - Movement searches strictly inside the current zone first, then follows `zoneLinks[zone][dir]` to the target zone's last-focused item (or nearest), and stays put with a soft `ui_error` bump if no link exists — **eliminating PHANTOM→LAUNCH and bottom-to-top header teleports!**
  - Replace fragile positional `createAllocator` indices in Hangar panels with stable-key registration so morphing `CRAFT → EQUIP` buttons preserve focus seamlessly.
  - Use `el.scrollIntoView({ block: 'nearest', inline: 'nearest' })` instead of center-jumping focus scrolls.
  - Add menu-only shortcuts (`Start`/`F` to launch from Hangar, `X`/`C` for secondary craft/unequip action, `Y`/`V` on Title/Hangar only for Hangar/1P-2P pilot switch, `LT/RT` to cycle airframes).

---

## 2. Pillar B — Weapon Trinity Rebalance, Range & Swept-Collision Fix

### 2.1 Swept Collision for Player Projectiles (`src/sim/systems/combat.ts`)
- Upgrade `stepShotsVsEnemies` and `stepOrdnanceIntercepts` from point-in-circle (`fxWithinRadius`) to swept segment-vs-circle (`fxSegmentHitsCircle(s.x - s.vx, s.y - s.vy, s.x, s.y, e.x, e.y, s.radiusFx + e.radiusFx)` — already implemented in `src/sim/math/fixed.ts`).
- Guarantees zero tunneling for `12 px/t` Emerald Beams against small `9 px` flank interceptors and edge hitboxes!

### 2.2 Canonical v0.2 Weapon Emitter Tables (`src/content/weapons.ts`, `src/sim/constants.ts`)

Update `SHARK_FIRE_MAX_EDGE_FX = 64_000` (`250 px`, 69.4% of 360 px playfield).

#### 1. `wpn_spread` — Cyan Chevron Fan (Full-Screen Crowd Control · `3 → 5 → 7 → 9` Streams)
- **Range:** `360 px` (100% full screen) · **Falloff:** `144 px → 240 px` (`75%`) · **`hardRangeCapFx`: `0`**
- **Lv 1 (`cooldownTicks: 6`, 10/s, 3-way):** `1×1600 (r=640, ang=0)` + `2×500 (r=640, ang=48)` → **PB 260 / Long 120 DPS**
- **Lv 2 (`cooldownTicks: 6`, 10/s, 5-way):** `1×1700 (r=768, ang=0)` + `2×800 (r=640, ang=24)` + `2×450 (r=640, ang=72)` → **PB 420 / Long 248 DPS**
- **Lv 3 (`cooldownTicks: 6`, 10/s, 7-way):** `1×1900 (r=896, ang=0)` + `2×900 (r=640, ang=24)` + `2×600 (r=640, ang=64)` + `2×400 (r=640, ang=112)` → **PB 570 / Long 323 DPS**
- **Lv 4 (`cooldownTicks: 5`, 12/s, 9-way):** `1×1700 (r=1024, ang=0)` + `2×850 (r=640, ang=22)` + `2×550 (r=640, ang=56)` + `2×400 (r=640, ang=96)` + `2×250 (r=640, ang=140)` → **PB 696 / Long 396 DPS**
- **Budget check:** Maxed Lv 1 (`260 × 1.15 = 299`) ≤ Base Lv 2 (`420`) ✅

#### 2. `wpn_flame` — Shark Fire (Close-to-Mid Multi-Plume Torrent · `3 → 4 → 5 → 6` Plumes, Innate Pierce!)
- **Range:** **`250 px` (`64_000 Fx`, 69.4% of screen)** — reaches hovering Red Blimps (`y=80`) & Boss (`y=90`) from default lower-screen position!
- **Falloff (Close-Sear Risk/Reward):** `128 px → 250 px` (`75%`), `hardRangeCapFx: 64_000` (100% roaring damage within 128 px, 75% at 250 px).
- **Speed & Cadence:** `speedFx: 2048` (`8 px/t`), `cooldownTicks: 5` (`12/s`), innate `pierce: 1` (Lv 1–2) → `pierce: 2` (Lv 3–4).
- **Lv 1 (3-plume Torch, 32 px swath):** `1×1300 (r=2048, off=0, ang=0, p=1)` + `2×500 (r=1536, off=0, ang=32, p=1)` → **Close 276 / Far 207 DPS**
- **Lv 2 (4-plume Twin Inferno, 46 px swath):** `2×1150 (r=2048, off=±1536, ang=0, p=1)` + `2×550 (r=1792, off=0, ang=52, p=1)` → **Close 408 / Far 306 DPS**
- **Lv 3 (5-plume Dragon Wall, 56 px swath):** `1×1500 (r=2560, off=0, ang=0, p=2)` + `2×900 (r=2048, off=0, ang=28, p=2)` + `2×550 (r=1792, off=0, ang=68, p=2)` → **Close 528 / Far 396 DPS**
- **Lv 4 (6-plume Firestorm, 64 px swath):** `2×1250 (r=2560, off=±1792, ang=0, p=2)` + `2×850 (r=2048, off=0, ang=34, p=2)` + `2×600 (r=1792, off=0, ang=80, p=2)` → **Close 648 / Far 486 DPS**
- **Budget & Coverage check:** Maxed Lv 1 (`276 × 1.15 = 317.4`) ≤ Base Lv 2 (`408`) ✅ · Sim-verified 2P Lv 4 coverage **`18.33%` ≤ `35%`** ✅

#### 3. `wpn_beam` — Emerald Prism Beam (Continuous Full-Screen Laser Column · `2 → 4 → 5 → 5` Lanes, Innate Pierce!)
- **Range:** **`360 px` (`92_160 Fx`, 100% full screen)** · **Falloff:** `100%` everywhere (`0%` falloff) · **`hardRangeCapFx`: `0`**
- **Speed & Cadence:** `speedFx: 3072` (`12 px/t`), `cooldownTicks: 3` (`20/s`) → **`36 px` vertical pitch** paired with **`38 px`-tall tileable beam sprites** = **solid, continuous full-screen emerald laser column!**
- **Innate Overkill Pierce:** `pierce: 1` on all lanes (`pierce: 2` on Lv 4 central core), so front-line infantry never extinguish the beam mid-screen! (`evol_beam_pierce` stacks `+2` pierce on top.)
- **Lv 1 (Twin Core, 16 px lane):** `2×650 (off=±1024, r=1024, p=1)` → **260 DPS (all range)**
- **Lv 2 (Quad Prism, 30 px lane):** `2×700 (off=±1024, r=1024, p=1)` + `2×250 (off=±3072, r=768, p=1)` → **380 DPS (all range)**
- **Lv 3 (5-Lane Lance Array, 34 px lane):** `1×1100 (off=0, r=1536, p=1)` + `2×450 (off=±1792, r=1024, p=1)` + `2×250 (off=±3584, r=768, p=1)` → **500 DPS (all range)**
- **Lv 4 (Overcharged 5-Lane Rail Prism, 38 px lane):** `1×1300 (off=0, r=1792, p=2)` + `2×550 (off=±2048, r=1280, p=1)` + `2×350 (off=±3840, r=1024, p=1)` → **620 DPS (all range)**
- **Budget & Coverage check:** Maxed Lv 1 (`260 × 1.15 = 299`) ≤ Base Lv 2 (`380`) ✅ · Sim-verified 2P Lv 4 coverage **`24.47%` ≤ `35%`** ✅

---

## 3. Pillar C — Visceral Powerup (`P`) Impact, Escalation Cadence & Combat Juice

### 3.1 Ramping Curve, Sub-Step Overdrive & Sector 1 `P` Cadence
- **Ramping Tier Curve (`src/sim/constants.ts`, `src/sim/systems/economy.ts`):**
  - Replace flat `P_ICONS_PER_TIER = 3` with `export const P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 0] as const;` (`Lv 1→2` = **1 `P`**, `Lv 2→3` = **2 `P`**, `Lv 3→4` = **3 `P`**, total 6 `P` to MAX) + helper `pIconsRequiredForNextTier(level)`.
  - **Active Sub-Step Overdrive (`P_SUBSTEP_DMG_BONUS_BPS = 800`):** Every intermediate `pProgress` pip (`Lv 2+`, `Lv 3+`, `Lv 3++`) immediately grants **`+8%` in-run damage** (`+16%` at `Lv 3++`) applied post-Hangar-clamp in `fireWeapon`. Zero dead pickups! Because Lv 1 threshold is 1, Lv 1 always has `pProgress === 0`, keeping `maxed Lv 1 <= base Lv 2` airtight.
  - **Generous MAX Surplus (`awardPowerSurplus`):** Buff from `500 score / 4 salvage` to **`1,000` base score + `12` Salvage + `30,000` (`+5%`) Capacitor** routed through `creditCapacitor(world, pl, 30_000, 'medal')`.
- **Expanded Sector 1 `P` Drops (`src/content/sectors/sector1.ts`, `src/content/bosses.ts`):**
  - Expand from 3 Red Blimps to **7 guaranteed stage Red Blimps** (one per segment `seg1`–`seg7`, ~every 10–14s) + **1 Boss Colossus Phase-2 recovery Red Blimp** (`hpThresholdBps: 6_500`, `atTick: 180`).
  - **Clean-Run Experience:** `P` #1 (~8s) → instant **`Lv 1 → Lv 2`** jump! `P` #2 (~20s) → `Lv 2+ (+8%)`! `P` #3 (~32s) → **`Lv 3`**! `P` #4 & #5 → `Lv 3+` / `Lv 3++`! `P` #6 (~65–85s) → **`MAX POWER! LV 4`** entering Fortress Approach! `P` #7 & #8 → safety net or `MAX OVERCHARGE`!
- **Boss Colossus HP Rebalance (`src/content/bosses.ts`):**
  - Scale `boss_s1_colossus` solo HP from `7,600` (`4×900 + 4,000`) to **`9,200`** (`4×1,100 + 4,800`) so arriving at Lv 3–4 gives a thrilling, multi-phase boss showdown (~22–35s mastered) while remaining cleanly defeat-able under the 90s cap at Lv 2 AND keeping `baselineBot` inside the `9,000..11,700` tick clear window!

### 3.2 Cosmetic Sim Events (`src/sim/state/events.ts`, `src/audio/types.ts`)
Zero-alloc, excluded from deterministic state hash:
- `'weapon_level_up'`: `{ pilot, xFx, yFx, weapon, chain: oldLevel, value: newLevel, kind: 'level' | 'max' }`
- `'power_pickup'`: `{ pilot, xFx, yFx, weapon, chain: pProgress, value: scoreOrLevel, kind: 'substep' | 'surplus' }`
- `'weapon_level_down'`: `{ pilot, xFx, yFx, value: newLevel }`
- Enrich `'player_shot_fired'` with `ev.value = p.weaponLevel`, and `'enemy_hit'` with exact shot impact `xFx/yFx` and `ev.chain = s.weaponLevel`.

### 3.3 Per-Level Weapon Sprites, VFX & Audio Escalation (`src/render/**`, `src/audio/**`)
- **Level-Distinct Weapon Sprites (`proceduralBakery.ts`, `vfx.ts`, `renderer.ts`):**
  - **Spread:** Distinct heavy center chevrons (`shot_spread_lv1..4`) vs sleeker side pellets (`shot_spread_lv1..4_side`), growing from `7×8` → `11×12` super-lance + `fx_muzzle_spread` crescent (inside L4 RT).
  - **Shark Fire:** Distinct temperature & size escalation across Lv 1–4 (amber tongue → hot cream core → 2-frame flickering wide ribbon → white-hot gold core + cobalt far-tip lick), Backdraft golden rim per level, PLUS `shot_flame_tip` burst-out + ember sparks at the `250 px` cap so the range limit looks fiery and intentional!
  - **Emerald Beam:** Tileable `38 px`-tall seamless laser segments (`shot_beam_lv1..4` + slim `4×38` `shot_beam_wing`, crisp dark emerald rim `0x0a5a2a` + bright mid + `0xe8fff0` core, shimmer rings at Lv 4) + `fx_muzzle_beam` flare (L4) + `5×5` emerald-white impact splash at exact shot hit coordinate (L5)!
- **Unmistakable `P` Pickup & Level-Up Payoff (L5, strictly under L6 enemy bullets):**
  - `P` pickup badge gets a 2-frame gold glint + subtle ±1 px bob.
  - **`power_pickup` (`substep`):** Gold `power_step` ring (`r=22 px`), 8 sparks, rising `+PWR` / `POWER +1!` amber callout.
  - **`weapon_level_up` (`level`):** Emerald+gold double shockwave ring (`r=34 px`), 16 sparks, 6-tick ship white silhouette flash (honoring `reducedFlash`), `0.12` camera trauma, crisp **`LEVEL UP! LV 2`** / **`LV 3`** callout!
  - **`weapon_level_up` (`max`):** Staggered double rings (`r=42 px`), 24 sparks, 90-tick pulsing gold aura ring (`r=18 px`, clear of the `r=13/15` shield halo), **`MAX POWER!`** callout!
  - **`power_pickup` (`surplus`):** Gold ring + **`MAX +1000`** callout.
  - **`weapon_level_down`:** Subtle grey **`LV 1`** callout + 3-spark drop.
  - **Ship Wingtip Power Lights (L3):** Wingtip energy pips light up progressively across Lv 1 → Lv 4 (zero L4 coverage cost).
  - **Hit/Kill Escalation:** Weapon-tinted hit sparks scaling `1 → 1 → 2 → 3` by level (capped 1 burst/enemy/tick), plus Lv 4 kill burst accents.
- **Audio Escalation (`src/audio/sfx.ts`):**
  - New `weapon_level_up` (priority 9, brief `-3 dB / 0.45s` duck): rising FM sweep + bright brass/bell arpeggio (`D5→F#5→A5→D6`), transposed higher for Lv 3, +1 octave + `psg_crash` shimmer for **`MAX POWER!`**.
  - `pickup_power` climbs in pitch across sub-steps (`+0 / +4 / +7` semitones).
  - Tier-scaled firing SFX (`shot_*_hi` at Lv 3–4 with sub-octave/low-layer harmonic richness, gain capped at `+2 dB`), tightened beam/flame SFX cooldowns matching higher fire rates, and Lv 4 kill crunch accent.

---

## 4. Parallel Execution Architecture (Disjoint Worktrees)

To maximize speed and craft with zero merge conflicts, v0.2 implementation splits cleanly across **4 disjoint git worktrees** (`2 × neon.high` + `2 × opus.5.5.high`):

1. **Worktree 1 (`neon.high`) — Sim Weapon Trinity, Powerup Escalation, Airframe Unlocks & Balance Tests:**
   - Owns: `src/sim/**`, `src/content/{weapons,bosses,sectors/sector1,strings.en,types,saveTypes}.ts`, `src/platform/storage.ts`, `src/app/{hudStore,gameController}.ts`, `CORE_DESIGN.md`, `tests/sim/**`, `tests/content/budgets.test.ts`, `tests/platform/storage.test.ts`, `tests/app/gameController.test.ts`.
   - Delivers: v0.2 emitter tables, swept shot collisions, `P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 0]` + `+8%` sub-step overdrive, 7+1 Sector 1 `P` drops, Boss Colossus `9,200 HP` rebalance, new cosmetic sim events (`weapon_level_up`, `power_pickup`, `weapon_level_down`), real Airframe unlock progression (`unlockAirframe` + clear/dismantle auto-unlocks), enriched `DebriefSummarySnapshot` (`kills`, `grazes`, `maxMedalChainBps`, `peakWeaponLevel`, `retrofitsTaken`), and **all-3-weapons** (`wpn_spread`, `wpn_flame`, `wpn_beam`) Sector 1 Baseline + Mastered timing/survival gates!
2. **Worktree 2 (`opus.5.5.high`) — Combat VFX, Level-Distinct Weapon Sprites & Escalating Audio Juice:**
   - Owns: `src/render/**`, `src/audio/**`, `tests/render/**`, `tests/audio/**`.
   - Delivers: Continuous `38 px` Emerald Beam segments + wing beams, Lv 1–4 Shark Fire temperature/size ramp + `250 px` `shot_flame_tip` burst-out, heavy/side Spread chevrons, muzzle flares, impact splashes, `P` pickup glint/bob, `power_step` / `power_level` / `max` shockwaves & callouts, ship wingtip power lights, tier-scaled hit/kill sparks, `weapon_level_up` & `max_power` FM fanfares + Lv 3–4 meatier shot SFX, and expanded readability/continuity/palette tests verifying ALL 3 weapons at 2P Lv 4 (`<= 35%`, beam row continuity `>= 90%`).
3. **Worktree 3 (`opus.5.5.high`) — "FLIGHT DECK" Design System, Zoned Nav, Living Viz, Title, Pause, Retrofit & Debrief UI:**
   - Owns: `package.json` (`@fontsource/chakra-petch`, `@fontsource/jetbrains-mono`), `src/ui/styles/**`, `src/ui/kit.tsx`, `src/ui/format.ts`, `src/ui/nav/**`, `src/ui/viz/**`, `src/ui/settings/**`, `src/ui/overlays/**`, `src/ui/hud/CombatFrame.tsx`, `tests/ui/{focusNav,arcadeUi,overlays,phase1UiFixes}.test.ts`.
   - Delivers: Bundled fonts, tokens, Command Frame shell, `inputModality.ts`, zoned `useFocusNav`, `PromptBar`, `ShotPatternPreview`, `ShipSchematic`, `StatBar`, `CostTag`, redesigned Title (+ `OptionsOverlay` + Controls modal), 2-column Pause, Arcade Card-Draft Retrofit Picker (solo + split 2P hands), Sortie Report Debrief (+ craftable deep-link CTA), and HUD weapon level-up delta flash.
4. **Worktree 4 (`opus.5.5.high`) — Squadron Hangar "Command Deck" UI:**
   - Owns: `src/ui/hangar/**`, `tests/ui/hangar.test.ts`.
   - Delivers: 2-column Hangar Command Deck (`40% Bay`: Airframe carousel + unlocks + interactive 6-socket `ShipSchematic` + live `ShotPatternPreview` + human-readable `StatBar`s + compact horizontal Power Budget | `60% Arsenal + Live Inspector`: `auto-fit` card grids, single contextual `CRAFT & EQUIP` + preserved `craft-*`/`equip-*` hooks, `craftableNow(save)`, collapsed Classified teaser, zero dev strings, zero 450px empty slab!).
   - *(Note: Worktree 3 establishes `viz/`, `nav/`, `tokens`, and `kit.tsx`; Worktree 4 can run immediately after Worktree 3 lands — or in Wave 2 cleanly with zero stub friction! Running Wave 1 = `[Worktree 1 (Neon) + Worktree 2 (Opus) + Worktree 3 (Opus)]`, then merging and running Wave 2 = `[Worktree 4 (Opus Hangar Command Deck) + Worktree 5 (Neon E2E Visual & Balance Verification Suite)]` guarantees zero cross-file type drift!)*

---

## 5. Verification Gates (`v0.2`)

1. **Automated Unit, Sim, Budget, Co-op & Readability (`pnpm verify:v01a && pnpm verify:v01b`):**
   - `0` boundary/AST violations, `0` TypeScript errors, clean `vite build`.
   - **All-3-Weapons Sector 1 Gate:** `wpn_spread`, `wpn_flame`, AND `wpn_beam` all pass Mastered (`<= 6,300t`, Full Dismantle, Lv 4 before Boss) AND Baseline (Boss Colossus defeated, zero timeouts!).
   - **All-3-Weapons Readability Gate:** 2P Lv 4 coverage strictly `<= 35%` (`34,020 px`) for Spread, Shark Fire, AND Emerald Beam; Emerald Beam continuity `>= 90%` rows lit; monotonic sprite opaque pixel growth across Lv 1 → Lv 4.
   - **Zoned Nav & Modality Unit Tests:** PHANTOM→LAUNCH non-teleport regression, pointer-modality resting-mouse guard, stable-key focus retention, `patternModel` reach parity (`100%` Spread/Beam, `69%` Shark Fire), `craftableNow`.
2. **Playwright E2E & Multi-Resolution Visual Verification (`pnpm test:e2e`):**
   - Full `v0.1a` + `v0.1b` regression passes (Chromium + Firefox bit-identical replay hash, Hangar craft/equip/reload, `KeyC` swap, Backdraft ordnance shred).
   - **New v0.2 Visual & UX E2E Captures (visually inspected via `read_file`!):**
     - `v02-title-1920x1080.png` & `v02-title-1280x720.png` (Title + live weapon previews + no overflow/void).
     - `v02-hangar-1920x1080.png` & `v02-hangar-1280x720.png` (Command Deck Hangar: assert Command Frame bounds, zero 450px empty gap, `launch-sortie` + `PromptBar` cleanly inside viewport).
     - `v02-pause-1280x720.png`, `v02-retrofit-1280x720.png`, `v02-debrief-1280x720.png` (all redesigned overlays).
     - `v02-combat-flame-lv4.png` & `v02-combat-beam-lv4.png` (confirming `250 px` roaring multi-plume Shark Fire + continuous full-screen 5-lane Emerald Beam + live `LEVEL UP!` / `MAX POWER!` visual pop!).


---

## 6. Council Review Resolution Addendum (Incorporated into Wave 0 + Waves 1–2)

The 4-model Plan Review Council (`gpt-6.2-astra.high`, `claude-opus-5-5.xhigh`, `gemini-4-neon.high`, `glm-5.4.high`) identified critical seam, performance, balance, and layout hazards that are now baked directly into execution:

1. **Wave 0 Contract Commit on `main` (before Wave 1 forks):**
   - Lands `SIM_SCHEMA_VERSION = 2`, `SHARK_FIRE_MAX_EDGE_FX = 64_000`, `P_ICONS_FOR_NEXT_TIER = [1, 2, 3]`, `pIconsRequiredForNextTier(level)`, `P_SUBSTEP_DMG_BONUS_BPS = 500`, `fanOffset` in `@sim/math/fixed`, shared `SimEventType`/`AudioSimEventType`/`AudioSimEvent` updates, `AIRFRAME_UNLOCK_RULES` + `applyAirframeAutoUnlocks` in `@content/airframes`, finalized v0.2 `WEAPONS` tables, `HudSnapshot`/`GameActions`/`DebriefSummarySnapshot` contract + stubs, `src/ui/progressModel.ts` (`craftableNow` & `nextUpgradeGoal`), `@fontsource/chakra-petch` + `@fontsource/jetbrains-mono`, and UI test mock updates.
2. **Swept Collision Performance & Boss Pierce Guard:**
   - Store `prevX`/`prevY` on `PlayerShotSlot` (exact even when Shark Fire pins at 250 px cap), reject non-overlapping pairs with plain-integer AABB BEFORE calling BigInt `fxSegmentHitsCircle` (`< 0.12 ms/tick`), and terminate pierce on ANY boss part (`if (e.bossPartId !== null) s.pierceRemaining = 0`) so pierce shreds waves without double-hitting stacked turrets.
3. **Weapon & Powerup Math Hardening:**
   - Spread center chevron climbs strictly every tier (`1600→1800→2000→2200`) with tightened inner `spreadAng: 20` and Lv 4 total emitted `732 DPS`; Shark Fire outer cone tightened to `spreadAng <= 52` (~90 px roaring torrent, safe 2P coverage) with `684 DPS` at Lv 4; Beam Lv 4 `660 DPS`. Sub-step overdrive set to `+5%` per pip (`+10%` at Lv 3++) so Lv 3++ → Lv 4 is ALWAYS a `>= +16%` damage jump + 2-tick/4-tick deterministic hit-stop!
   - `boss.ts` Phase-2 recovery Red Blimp inherits `def.guaranteedDrop` AND spawns on phase entry (`atTick: 30`) so fast phase transitions never skip it.
   - `applyPowerIconToPilot(world, p)` coalesces beacon redeploy into a single event, guarantees single squadron surplus payout per physical `P`, emits `weapon_level_down` strictly when `newLevel < oldLevel`, and `sfxForEvent` suppresses duplicate `pickup_collected(power)` audio.
   - `applyAirframeAutoUnlocks(save)` runs in `applyDebriefPayout`, `commitSortieSettlement`, `commitSectorCheckpoint`, and `migrateSquadronSave` so IndexedDB persistence AND returning v0.1 saves reliably unlock Valkyrie/Phantom.
4. **Fair Bot Calibration & Low-Hold Human Parity:**
   - `baselineBot` fire duty cycle fixed from `6/19` to `30/95` (LCM of 3/5/6 cooldowns = fair `31.6%` across all 3 weapons); `masteredBot` uses per-weapon `speedFx` and `bombsUsed === 0` guard; new low-hold (`y >= 280 px`) human parity test gates all 3 weapons cleanly.
5. **720p Fit, Pause Bomb Safety & Test-Hook Preservation:**
   - Hangar Left Bay places `ShipSchematic` + `ShotPatternPreview` side-by-side (`~196 px`) + compact 2×3 `StatBar` grid + compact horizontal Power Budget (plus `@media (max-height: 780px)` polish), fitting `1280×720` cleanly even with the 2P warning banner.
   - Playable cards keep inline `craft-*` (craft-only!) and `equip-*` buttons; Bottom Inspector holds the 1-click amber `CRAFT & EQUIP` (`craft-equip-*`).
   - Pause `B`/`X` resume ignores `Escape`/`KeyP`, refuses resume when `coopBlocked`, and clears held keys/buttons safely so resuming never fires a bomb. Retrofit deal-in CSS is non-blocking so synchronous tests stay green. E2E combat waits scope to `[data-testid="playfield-mount"] canvas`.

### Final Implemented Calibration
- **Boss Colossus HP (`boss_s1_colossus`):** `10,800` solo (`5,600` core + `4 × 1,300` turrets; `19,440` co-op at `1.8×`), with Phase-2 recovery Red Blimp at `atTick: 0` on the left flank (`xFracBps: 2_200`) and skip-guard on burst phase jumps.
- **Powerup Sub-Step Overdrive:** `+5%` per intermediate `P` pip (`P_SUBSTEP_DMG_BONUS_BPS = 500`, `+10%` at Lv 3++), preserving a `>= +16%` Lv 3++ → Lv 4 step across all three weapons.
- **Final Lv 4 Weapon DPS:** `wpn_beam` `550` DPS (`0%` falloff), `wpn_flame` `684` close / `513` far DPS (`75%` `farBps` at `250 px`, tightened `spreadAng: 18` inner plumes), `wpn_spread` `732` point-blank / `421.2` long-range DPS (`90%` `farBps` at `240+ px`).
- **HUD Level-Up Badge Duration:** `2.5 s` (`2500 ms`) on `CombatFrame` wing weapon panel.
