# Fire Sharker v0.5 — Weapon Identity & Epic Power-Up Scaling Plan

**Status:** Design Locked · Awaiting User Review Before Code Edits  
**Baseline Commit:** `b4b276c` (`main`, clean working tree)  
**Target Version:** `v0.5.0` (`SIM_SCHEMA_VERSION = 5`, `SquadronSaveV3` kept at `schemaVersion: 3` with `WRITER_BUILD_V3 = '0.5.0'` and lossless `'wpn_rail' → 'wpn_flamer'` migration)

---

## 1. Locked Design Decisions

| Decision | Locked Choice | Why |
|---|---|---|
| **5th Weapon Replacement** | **Remove `wpn_rail`** → **Add `wpn_flamer` (1989 *Fire Shark* Flamer)** | Eliminates functional overlap with `wpn_beam` and delivers the iconic 1989 Toaplan undulating billowing flame curtain. |
| **Fire Shark Flamer Kinematics** | **Static center beam(s) + continuous back-and-forth side sweep (~120°)** | **Lv 1** fires 1 static `0°` center flame; **Lv 2–6** fire **2 completely static `0°` center flames** (never oscillating off-target; curving naturally only when banking laterally). Starting at **Lv 3**, side beams sweep **continuously back and forth** (center → side → center, zero reset/detachment) via a deterministic constant-speed integer triangle wave (`±48°` at Lv 3 → **`±60°–62°` / `120°–124°` total span** at Lv 4–6), with Pair A & Pair B staggered 50% in opposite phase at Lv 5–6 so one pair sweeps outward while the other sweeps inward continuously. |
| **Thermal Palette Split** | **Cobalt Blue-Hot Plasma Torch (`wpn_flame`) + 1989 Scarlet-Orange-Gold (`wpn_flamer`)** | Reclaims the freed `H 208°–220°` Cobalt slot for limited-reach *Shark Fire* (with `#ffc933` solar-gold sear crest) and grants exclusive Toaplan scarlet-crimson-orange-gold (`H 5°–46°`) to *Fire Shark Flamer*. Gives ~`190°` separation across Raw, Protanopia, Deuteranopia, Tritanopia, and High Contrast with **0 magenta violations** (`min margin 18.9° >= 17°`). |
| **Power-Up (`P`) Pacing Curve** | **`P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 4, 5]` (`15 P` total) + proportional substep DPS** | Zero dead pips (`divTrunc(pProgress * 1000, req)`). At realistic 80% human pickup (`4 P/sector`), players hit **Lv 2 at 6.5 s of S1**, **Lv 3 pre-S1 Boss**, **Lv 4 in S2**, **Lv 5 in S3**, and **Lv 6 MAX in S4** (2+ full sectors of MAX POWER + Pom Overcharge). Includes S1–S3 Boss HP calibration (`6,800 / 10,400 / 14,400`) to protect the `>= 15 s` maxed-build TTK gate. |
| **Shark Fire Range Progression** | **Tier-growing hard reach wall: `170 → 190 → 210 → 228 → 244 → 260 px`** | Every upgrade physically extends the roaring cobalt furnace wall forward while remaining strictly limited-reach (`0 DPS` past cap; Lv 6 caps at 72% height so bottom-camping never reaches top spawns). |

---

## 2. Forensic Root Causes Addressed from v0.4 (`b4b276c`)

1. **Flat 10 Hz metronome & dead `FOCUS` button:** 4 of 5 weapons fired on fixed `cooldownTicks: 6` from Lv 1–6; holding `FOCUS` did literally nothing on base `wpn_spread`, `wpn_flame`, or `wpn_beam`.
2. **Legacy v0.2 Lv-4 ceilings:** `MuzzleFx` dropped `weaponLevel` (identical `9×5` flash Lv 1–6), ship `wing_pod_lv4` and `wingtipPips` clamped at Lv 4, dynamic weapon lights ignored tier, `shotTierGain`/`hitTierGain` clamped at Lv 4 (`Lv 4 === Lv 5 === Lv 6`), and `weapon_level_up` played identical pitch for Lv 3/4/5.
3. **Zero-growth tiers & under-scaled silhouettes:** `wpn_seeker` added **0 missiles** on Lv 1→2, Lv 3→4, and Lv 5→6 MAX, hardcoded `baseSpeed = 1792`, and spawned all seekers from nose center (`offsetXFx: 0`); `wpn_spread` side shots never rotated along velocity and only hit `±25°`; `wpn_flame` Lv 4–6 sprites were frozen static (`vfx.ts:385` only flickered at `tier === 3`) with identical `FLAME_RAMPS[3..6]`; `wpn_beam` fractured its `38 px` width cap into 7 skinny green strands (`11 px` max core).
4. **Dead `P` pips & silent procs:** `+4%/pip` capped at `+10%` gave `+0%` DPS on pips #4 and #5; only 2/30 Hammers changed shot sprites; `applyNonBossAoePulse` emitted zero blast-ring VFX.

---

## 3. Five-Weapon Zero-Overlap Roster Matrix (`v0.5`)

Every weapon has a unique 5-path CVD-safe hue, unique cadence, unique silhouette ladder, and an unmistakable base `FOCUS` transformation:

| # | ID & Name | Hue Band (Min Margin) | Cadence (`600 % cd === 0`) | Reach & Falloff | Base `FOCUS` Stance | Core Identity |
|---|---|---|---|---|---|---|
| **1** | `wpn_spread`<br>**Cyan Storm Fan** | Electric Cyan `H 198°` (`60.8°`) | `6→6→5→5→4→4`<br>(`10→15 Hz`) | `360 px`; `100% <=110 px → 80% >=220 px` | **35% Ballistic Choke** (`±41° → ±14°`) | 3-class curved ballistic storm (**Heavy Spears** `9 px/t` + rotated **Razor Chevrons** `8 px/t` + **Horizon Crescents** `7 px/t`), `3 → 17` shots across `18° → 82°`. |
| **2** | `wpn_flame`<br>**Shark Plasma Torch** | Oxy-Cobalt `H 215°` + Gold Sear (`43.1°`) | `6→6→5→5→5→4`<br>(`10→15 Hz`) | **Tier Hard Cap** `170→260 px`; `100% <=96 px → 65%`, **`0%` past cap** | **45% Afterburner Lance** + `50% offsetX` | Highest close DPS (`1,200 HP/s`), `1 → 9` lacy nozzles, `1 → 5` innate pierce, **25% Close Armor-Melt (`<= 96 px`)** on `e.armorBps`. |
| **3** | `wpn_beam`<br>**Emerald Prism Laser** | Emerald `H 158°` (`85.3°`) | `3` flat (`20 Hz`) | `360 px`; **0% falloff** (`100%` everywhere) | **35% Prism Fusion** (all 5 lanes fuse into `26 px` pillar) | Fastest velocity (`14 px/t`), infinite non-boss core pierce (`99`, stops on boss parts), **monumental hollow-rail super-cannon (`6 → 20 px` core, `<= 38 px` total)**. |
| **4** | `wpn_seeker`<br>**Volt-Seeker Swarm** | Volt-Lime `H 77°` (`71.7°`) | `8` flat (`7.5 Hz`) | `360 px` + 360° pursuit (`80t`); **0% falloff** | **Macross Boss Lock** (`70%` arc + `+45%` turn `32 Ang/t` + nose lock) | **100% homing (zero filler needles)**, **`2 → 16` missiles/salvo** (`120/s` at Lv 6!), lateral wing-pod launches (`±36° → ±75°`), Twin Heavy Cruise Seekers (`Lv 3–6`), curved `L5` vapor contrails, terminal snap (`+12 Ang/t @ age >= 16`), `64 px` homing cull margin. |
| **5** | `wpn_flamer`<br>**Fire Shark Flamer** *(replaces `wpn_rail`)* | 1989 Scarlet-Orange-Gold `H 15°` (`18.9°`) | `3` flat (`20 Hz`) | `306→360 px` core / `279→315 px` sides; uniform heat | **Dragon Lance** (compresses side sweeps to `±3°..±11°` while static twin core blazes dead-center) | Chained liquid-fire ribbon segments (`9 px/t`, `1 → 6` streams), **100% static center 1–2 beams (`0°`)** + **continuous unbroken back-and-forth (`120°–124°`) sweeping flanks**, wingtip ignition bulbs (`Lv 4–6`), and **3-sphere boiling fireball crowns**. |

---

## 4. Exact Lv 1 → Lv 6 Tier Tables & Verified Math Gates

*All emitters use pure integer `Q24.8` / `Angle1024` units. Post-pip jumps use locked `[1, 2, 3, 4, 5]` proportional max pips (`0% / 5.0% / 6.66% / 7.5% / 8.0%`).*

### 4.1 `wpn_spread` — Cyan Storm Fan
| Tier | `cd` | Shots & Composition | Arc (Unfoc → FOCUS) | Exact Emitters (`count × damageSub @ spread, offX, r`) | Emitted DPS | Post-Pip Jump |
|---|---:|---|---|---|---:|---:|
| **Lv 1** | `6` | **3**: 1 Spear + 2 Chevrons | `18.3° → 6.4°` | `1×1100 @ 0°, r=3.5` · `2×400 @ ±9.1°, r=2.75` | **190** | — |
| **Lv 2** | `6` | **5**: 1 Heavy Spear + 4 Chevrons | `30.9° → 10.8°` | `1×1250 @ 0°, r=4.0` · `2×550 @ ±6.3°` · `2×350 @ ±15.5°` | **305** | **+60.5%** |
| **Lv 3** | `5` | **8**: 2 Spears + 4 Mid + **2 Crescents** | `45.0° → 15.8°` | `2×750 @ ±5px, r=4.0` · `2×450 @ ±7°` · `2×350 @ ±14.8°` · `2×300 @ ±22.5°, r=3.25` | **444** | **+38.6%** |
| **Lv 4** | `5` | **10**: 2 Spears + 4 Mid + 4 Crescents | `57.7° → 20.2°` | `2×950 @ ±5px, r=4.5` · `2×550 @ ±6.7°` · `2×450 @ ±14.1°` · `2×325 @ ±21.8°` · `2×275 @ ±28.8°, r=3.5` | **612** | **+29.2%** |
| **Lv 5** | `4` | **13**: **3 Spears** + 4 Mid + 6 Crescents | `69.6° → 24.4°` | `1×800@0` + `2×600@±6px` · `2×450@±6.3°` · `2×375@±13.4°` · `2×325@±20.7°` · `2×300@±27.8°` · `2×350@±34.8°, r=3.75` | **840** | **+27.7%** |
| **Lv 6** | `4` | **17**: **3 Overcharged Spears** + 6 Mid + **8 Horizon Crescents** | **`81.6° → 28.6°`** | `1×1000@0` + `2×750@±6px` · `2×525@±5.3°` · `2×450@±10.9°` · `2×375@±16.5°` · `2×350@±22.5°` · `2×325@±28.5°` · `2×300@±34.5°` · `2×225@±40.8°` | **1,140** | **+25.7%** |

### 4.2 `wpn_flame` — Shark Plasma Torch *(Cobalt Blue-Hot Limited-Reach Brawler)*
| Tier | `cd` | Nozzles & Hard Cap | Cone (Unfoc → FOCUS) | Pierce | Exact Emitters (`count × damageSub @ spread, r`) | Close DPS | Post-Pip Jump |
|---|---:|---|---|---:|---|---:|---:|
| **Lv 1** | `6` | **1 Heavy Torch** · **`170 px`** | `0°` (`17→25 px`) | `1` | `1×2000 @ 0°, r=8.5px` | **200** | — |
| **Lv 2** | `6` | **3 Tri-Nozzle** · **`190 px`** | `12.7° → 5.7°` | `2` | `1×1600 @ 0°, r=9.0` · `2×800 @ ±6.3°, r=7.0` | **320** | **+60.0%** |
| **Lv 3** | `5` | **5 Pressurized** · **`210 px`** | `20.4° → 9.2°` | `2` | `1×1300 @ 0°, r=10.0` · `2×750 @ ±4.9°, r=8.0` · `2×500 @ ±10.2°, r=7.0` | **456** | **+35.7%** |
| **Lv 4** | `5` | **7 Blast Furnace** · **`228 px`** | `28.1° → 12.7°` | `3` | `1×1500 @ 0°, r=10.5` · `2×850 @ ±4.2°` · `2×600 @ ±9.1°` · `2×450 @ ±14.1°` | **636** | **+30.8%** |
| **Lv 5** | `5` | **8 Twin-Core** · **`244 px`** | `33.0° → 14.9°` | `4` | `2×1350 @ ±6px, r=11.0` · `2×950 @ ±4.2°` · `2×700 @ ±9.8°` · `2×650 @ ±16.5°` | **876** | **+28.1%** |
| **Lv 6** | `4` | **9 Plasma Wall** · **`260 px`** | **`36.6° → 16.5°`** | **`5`** | `1×1800 @ 0°, r=12.0` · `2×1100 @ ±4.6°` · `2×850 @ ±9.1°` · `2×650 @ ±13.7°` · `2×500 @ ±18.3°` | **1,200** | **+26.8%** |

### 4.3 `wpn_beam` — Emerald Prism Laser *(Hollow-Rail Super-Cannon, `cd=3`, `14 px/t`)*
| Tier | Lanes & Logical Width (`<= 38 px` cap) | Swath (Unfoc → FOCUS) | Pierce (Core / Side) | Exact Emitters (`damageSub @ offX, r`) | Emitted DPS | Post-Pip Jump |
|---|---|---|---|---|---:|---:|
| **Lv 1** | **1 Single Razor** (`6 px` core) | `6 px → 6 px` | `99` | `1×880 @ 0, r=4.0px` | **176** | — |
| **Lv 2** | **2 Twin Prism** (`7+7 = 14 px`) | `17 px → 10 px` | `99 / 99` | `2×700 @ ±5px, r=4.5px` | **280** | **+59.1%** |
| **Lv 3** | **3 lanes**: **`12 px` Core** + 2×`4 px` rails (`20 px`) | `30 px → 16 px` | `99 / 2` | `1×1300 @ 0, r=6.0` · `2×350 @ ±13px, r=2.5` | **400** | **+36.1%** |
| **Lv 4** | **3 lanes**: **`14 px` Crystal** + 2×`5 px` rails (`24 px`) | `35 px → 18 px` | `99 / 3` | `1×1750 @ 0, r=7.0` · `2×500 @ ±15px, r=3.0` | **550** | **+28.9%** |
| **Lv 5** | **5 lanes**: **`17 px` Super-Beam** + 2×`5` + 2×`4` (`35 px`) | `50 px → 22 px` | `99 / 4 / 2` | `1×2100 @ 0, r=8.0` · `2×500 @ ±15px` · `2×300 @ ±23px` | **740** | **+25.2%** |
| **Lv 6** | **5 lanes**: **`20 px` Hyper-Prism** + 2×`5` + 2×`4` (`38 px`!) | **`54 px → 26 px`** | **`99 / 99 / 4`** | `1×2700 @ 0, r=9.0` · `2×700 @ ±16px` · `2×400 @ ±25px` | **980** | **+22.6%** |

### 4.4 `wpn_seeker` — Volt-Seeker Swarm *(100% Homing Macross Circus, `cd=8` = 7.5 salvos/s)*
| Tier | Salvo Composition (100% Homing!) | Launch Arc (Unfoc → FOCUS) | Exact Emitters (`count × damageSub @ spread, r`) | Emitted DPS | Post-Pip Jump |
|---|---|---|---|---:|---:|
| **Lv 1** | **2 Micro-Seekers** (`15/s`) | `±36° → ±25°` | `2×1120 @ ±36°, r=2.5` | **168** | — |
| **Lv 2** | **4 Micro-Seekers** (`30/s`, 2×!) | `±53° → ±37°` | `2×940 @ ±32°` · `2×860 @ ±53°, r=2.5` | **270** | **+60.7%** |
| **Lv 3** | **6 Micro + 2 Heavy Cruise = 8** (`60/s`) | `±60° → ±42°` | `2×1060 @ ±17°, r=3.75` *(Cruise)* · `6×500 @ ±60°, r=2.5` | **384** | **+35.4%** |
| **Lv 4** | **8 Micro + 2 Heavy Cruise = 10** (`75/s`) | `±65° → ±45°` | `2×1380 @ ±18°, r=4.0` *(Cruise)* · `8×525 @ ±65°, r=2.5` | **522** | **+27.4%** |
| **Lv 5** | **10 Micro + 2 Heavy Cruise = 12** (`90/s`) | `±70° → ±49°` | `2×1780 @ ±20°, r=4.25` *(Cruise)* · `10×580 @ ±70°, r=2.5` | **702** | **+25.1%** |
| **Lv 6** | **14 Micro + 2 Cruise = 16** (**`120/s`**!) | **`±75° → ±52°`** | `2×2000 @ ±20°, r=4.5` *(Cruise)* · `14×600 @ ±75°, r=2.5` | **930** | **+22.7%** |

### 4.5 `wpn_flamer` — 1989 Fire Shark Flamer *(Replaces `wpn_rail`, `cd=3`, `9 px/t`)*

**Exact Deterministic Fixed-Point Sweep Rule (Zero Floats / Zero Center Oscillation):**
- Repurpose `PlayerState.railShotCounter` → `flamerTick` (increments by `+1` each tick pilot fires `wpn_flamer`).
- **Static Core Beams (`role === 'core'`):** Heading is **strictly fixed at `ANGLE_UP = 768` (`0°`)** — zero sinusoidal wobble, zero angle drift! Only lateral pilot movement creates natural trailing liquid-fire whip curvature (because emitted segments retain world X at spawn), paired with 4-frame alternating scalloped flame ribbon sprites (`16×72 .. 24×78` at 2×) so consecutive `27 px` segments overlap seamlessly (`9–12 px` logical overlap).
- **Continuous Back-and-Forth Sweeping Flanks (`role === 'sideA' | 'sideB'`):** Pure integer constant-speed triangle wave (zero reset, zero beam detachment!) with full round-trip `period = 120` (Lv 3: `60t` out + `60t` back, `600 / 120 = 5` exact cycles) or `period = 150` (Lv 4–6: `75t` out + `75t` back, `600 / 150 = 4` exact cycles):
  ```ts
  const half = tier.sweepPeriod >> 1; // 60 (Lv 3) or 75 (Lv 4–6)
  const p = (flamerTick + lane.phaseTicks) % tier.sweepPeriod;
  const tri = p < half ? p : tier.sweepPeriod - p; // continuous 0 -> half -> 0
  const startA = focusHeld ? lane.focusStartAng : lane.startAng;
  const endA   = focusHeld ? lane.focusEndAng   : lane.endAng;
  const offAng = startA + divTrunc(tri * (endA - startA), half);
  const ang    = (ANGLE_UP + lane.side * offAng) & 1023;
  ```
- At **Lv 5–6**, `sideA` (`phaseTicks = 0`) and `sideB` (`phaseTicks = 75`) run **50% out of phase** along the exact same continuous back-and-forth sweep: as Pair A sweeps smoothly outward (`±10° → ±62°`), Pair B sweeps smoothly inward (`±62° → ±10°`), crossing cleanly mid-arc with **100% unbroken continuous ribbons** from nozzle to 3-orb boiling crown!

| Tier | Streams & Visual Milestone | Static Center (`0°`) | Continuous Side Sweep (`Unfoc → FOCUS`) | Pierce (Core/Side) | Exact Emitters (`count × damageSub @ offX, r, reach`) | Emitted DPS | Boss(144px) U / **FOCUS** | Post-Pip Jump |
|---|---|---|---|---:|---|---:|---|---:|
| **Lv 1** | **1 Static Flame Tongue** + boil crown | 1 (`0 px`) | — | `1` | `1×950 @ 0, r=5.0, 306 px` | **190** | `190 / 190` | — |
| **Lv 2** | **2 Static Twin Streams** | 2 (`±5 px`) | — | `1` | `2×750 @ ±5px, r=5.0, 315 px` | **300** | `300 / 300` | **+57.9%** |
| **Lv 3** | **2 Static + 2 Sweeping Sides** (`96°`) | 2 (`±5 px`) | `±8° ↔ ±48°` (`120t`) · FOC `±3°↔±10°` | `2 / 1` | `2×780 @ ±5px, r=5.5, 324 px` · `2×320 @ ±8px, r=4.5, 279 px` | **440** | `312 /` **405** | **+39.7%** |
| **Lv 4** | **2 Static + 2 Full-Sweep Sides (`120°`) + Wingtip Bulbs** | 2 (`±5 px`) | `±8° ↔ ±60°` (`150t`) · FOC `±3°↔±11°` | `2 / 2` | `2×1050 @ ±5px, r=6.0, 333 px` · `2×450 @ ±9px, r=5.0, 288 px` | **600** | `420 /` **546** | **+27.8%** |
| **Lv 5** | **6 Streams**: 2 Static + **4 Counter-Sweeps (`120°`)** | 2 (`±5 px`) | Pair A/B (`0/75t`): `±10° ↔ ±60°` · FOC `±3°↔±11°` | `3 / 2` | `2×1150 @ ±5px, r=6.5, 342 px` · `4×430 @ ±8/9px, r=5.0, 306 px` | **804** | `460 /` **701** | **+24.7%** |
| **Lv 6** | **6 MAX Fire Shark Inferno (`124°`) + 3-Orb Crowns** | 2 (`±5 px`) | Pair A/B (`0/75t`): **`±10° ↔ ±62°`** · FOC `±3°↔±11°` | **`3 / 2`** | `2×1500 @ ±5px, r=7.0, 360 px` · `4×600 @ ±8/9px, r=5.5, 315 px` | **1,080** | `600 /` **907** | **+24.4%** |

### 4.6 Machine-Verified Campaign Par TTK & Hard Budget Summary (`[1,2,3,4,5]` + Calibrated S1–S3 Boss HP)
- **Boss HP:** S1 `5,600 → 6,800`, S2 `8,600 → 10,400`, S3 `12,200 → 14,400`, S4 `16,200`, S5 `20,400`, S6 `24,800`.
- **`PAR_BUILD_BY_SECTOR`:** S1 `Lv 3+0 (1.00×)`, S2 `Lv 4+1 (1.15×)`, S3 `Lv 5+0 (1.20×)`, S4 `Lv 5+3 (1.20×)`, S5 `Lv 6+0 (1.35×)`, S6 `Lv 6+0 (1.35×)`.
- **Verified S1–S6 Par TTK (`<= 70.0 s` gate):**
  - `wpn_spread`: `49.4 / 46.5 / 46.1 / 48.9 / 42.8 / 52.0 s` **PASS**
  - `wpn_flame`: `48.1 / 44.7 / 44.2 / 46.9 / 40.6 / 49.4 s` **PASS**
  - `wpn_beam`: `54.8 / 51.7 / 52.3 / 55.5 / 49.7 / 60.5 s` **PASS**
  - `wpn_seeker`: `57.1 / 54.5 / 55.1 / 58.5 / 52.4 / 63.7 s` **PASS**
  - `wpn_flamer`: `49.9 / 47.4 / 48.1 / 51.1 / 45.1 / 54.9 s` **PASS**
- **Maxed-Build Anti-Cheese Gate (`>= 900 t = 15.0 s` on S1 & S6):** S1 `~16.9 s` **PASS** · S6 `~16.3–22.9 s` **PASS**.
- **2P Lv 6 Pool Usage (vs `MAX_PLAYER_SHOTS = 1,024`):** `87–383` base (`266–633` full Hades+Swarm) **SAFE**.
- **2P Lv 6 `L4_PlayerFire` Coverage (vs `<= 35.0%`):** Spread `17.38%` · Shark Torch `15.59%` · Prism Beam `12.81–14.09%` · Volt Seeker `4.50%` (trails on L5) · Fire Shark Flamer `17.52%` **ALL PASS (`+17.5%` min headroom)**.

---

## 5. Six Replacement Flamer Hammers & Silent Hammer/Boon VFX Upgrades

### 5.1 Six New `wpn_flamer` Hammers (Reusing `HAMMER_FLAG` `1<<24 .. 1<<29`)
- **Hammer #1 (`<= 1.35×` single-target across Lv 1–6):**
  1. `ham1_flamer_hydra_sweep` (*Hydra Sweep*): Accelerates the continuous back-and-forth sweep cadence (`period 150 → 100`, `+50%` faster sweep; `600 / 100 = 6` exact cycles), widens outer sweep ceiling `+10°` (`±72°` / `144°` total!), and spawns trailing ember sparks along flanking ribbons (`1.00×` single-target).
  2. `ham1_flamer_crown_nova` (*Crown Nova*): Leading boiling crowns & boss-hull impact burn caps detonate in a `26 px` non-boss splash blast (`aoe_pulse 'inferno_blast'`) + `+10%` core damage (`1.10×` single-target).
  3. `ham1_flamer_twin_core` (*Dragon Core*): Superheats the static center beam(s) (`+18%` core damage, `+1` non-boss pierce, `20%` `armorPenBps` on `e.armorBps`; `<= 1.18×` single-target).
- **Hammer #2:**
  4. `ham2_flamer_scorch_trail` (*Scorch Trail*): Sweeping flank streams ignite non-boss foes with `24 HP/s` Inferno burn (`180 ticks`) + flickering burn embers (`e.burnTicks > 0`).
  5. `ham2_flamer_dragon_focus` (*Dragon Lance*): While holding `FOCUS`, static center streams gain `+22%` damage + thicker white-hot spine visual.
  6. `ham2_flamer_solar_crown` (*Supernova Crown*): Every 8th volley launches an oversized piercing 3-orb solar fireball along each static center stream with `+30%` non-boss contact splash.

### 5.2 Visual Upgrades for Previously Invisible Hammers & Boons
- **New lightweight `aoe_pulse` event (`vfx.ts` 8-tick crisp ring + 4–6 sparks on `L5`, zero magenta):** Wired into `applyNonBossAoePulse` so `ham1_spread_buckshot`, `ham1_seeker_breach`, `ham2_seeker_proximity_fuse`, `boon_inferno_scorched_detonation`, `boon_inferno_thermal_purge`, `duo_plasma_storm`, and `duo_tempest_capacitor` visibly detonate!
- **Flagged Hammer sprite/VFX upgrades:** `ham1_flame_jet_lance` → elongated supersonic `shot_flame_lance` sprite; `ham2_spread_overpressure` → white-gold `shot_spread_hot` inner chevrons + `+1` non-boss pierce; `ham2_beam_overpierce` → hyper-bright `shot_beam_overpierce` core + `rail_pierce` shock-chevrons; `ham2_beam_resonance` → tightening emerald-gold target halo rings across ramp tiers 1–6; `ham2_flame_napalm_linger` → drops compact molten slag droplets even without Napalm #1; `ham2_flame_wildfire` → visible leaping orange-gold burn-spread arc to nearest foe within `44 px`; `ham2_seeker_focus_overclock` → glowing rail-pod afterburners + pulsing lock-reticle brackets on Focus; `e.burnTicks > 0` → flickering amber burn embers over burning foes.

---

## 6. Visual Spectacle, `POWER UP!` Juice, Audio & Flight Deck Overhaul

- **Core Atlas (`1024×1024`, `0 B` Extra VRAM):** Delete 14 `wpn_rail` sprites (`-5,972 px²`) + 4 legacy muzzles; bake 15 tiered muzzles (`_t1/_t2/_t3`, incl. twin glowing wing-root fireball bulbs on `fx_muzzle_flamer_t3`), sculpted Lv 1–6 silhouettes (hollow-rail Beam, rotated Spread chevrons/crescents, lacy flickering Cobalt Shark Fire Lv 4–6, 4-frame scalloped Fire Shark Flamer ribbons + 3-orb boiling crowns), 11 `L5` weapon-specific target-burn coronas (incl. Image 1's boiling boss-hull burn cap `fx_flamer_burn_0..2`), and `wing_pod_lv5`/`wing_pod_lv6`. Total: **233 sprites, `usedY = 476 / 1024` (`38.69%`), 1 page, `0 B` VRAM delta**.
- **Airframe & Dynamic Lighting:** Unlock `wing_pod_lv5/6` and `wingtipPips` 5–6 in `renderer.ts`; scale muzzle + projectile dynamic light radius (`0.80 + 0.08*lv`) and intensity (`0.78 + 0.06*lv`, `reducedFlash`-clamped) in `atmosphereLightFilter.ts`.
- **Unmistakable `POWER UP!` / `MAX POWER!` / `OVERCHARGE!` Moments (`reducedFlash`-compliant, zero hit-stop freeze):**
  - **Per-pip (`substep`):** Tight amber charge ring around ship + muzzle scale ramp `1 + 0.08 * pProgress` + HUD `.fs-pip.is-fresh` bloom + `LV n · x/y` (and `MAX · OC x/3` at Lv 6) + 5-step pentatonic `POWER_STEP_PITCH = [0, 2, 4, 7, 9]` + pre-level-up bell shimmer on `pProgress === req - 1`.
  - **Level-up (`Lv 2..5`):** Weapon-colored expanding shockwave ring + `1.5×` outlined `LV n!` callout + HUD pip pop & weapon card accent sweep.
  - **MAX POWER (`Lv 6`):** Dual staggered shockwave rings (weapon hue + solar gold) + 28 dual-tone sparks + `2×` **`MAX POWER!`** callout + gold HUD bar shimmer.
- **6-Tier YM2612 / PSG Audio (`13` OST Tracks 100% Untouched):**
  - Smooth 6-tier `shotTierGain` (`0.0 / +0.35 / +0.80 / +1.25 / +1.65 / +2.00 dB`, strictly `<= MAX_SHOT_BOOST_DB = 2`) & 6-tier `hitTierGain` + `kill_crunch_max` at Lv 6.
  - 3-band shot timbres (`_lo` Lv 1–2, `_mid` Lv 3–4, `_max` Lv 5–6; `<= 3` voices/shot) + new Fire Shark Flamer patches (`sfx_flamer_roar` Alg 1 feedback growl + `psg_flamer_crackle` / `psg_flamer_boil` 16-bit LFSR crackle).
  - 5-step ascending level-up arpeggio ladder: `+0 / +2 / +5 / +7 / +12 st` (full octave `weapon_level_max` chord + cymbal shimmer!).
- **Flight Deck Showcase (`WeaponSelectOverlay.tsx`, `ShotPatternPreview.tsx`, `arcade.css`):**
  - Unmask `.fs-spp-lv` tier badges, ambiently cycle unfocused weapon cards `Lv 1 ↔ Lv 6`, add `AUTO | LV 1 | LV 6 MAX` quick-compare pill, and render the live static-center + continuous back-and-forth `120°` sweeping Fire Shark Flamer directly in `ShotPatternPreview.tsx`.
- **Lossless V3 Save Migration (`src/platform/storage.ts`, `src/app/gameController.ts`):**
  - Keep `SquadronSaveV3.schemaVersion = 3`, bump `WRITER_BUILD_V3 = '0.5.0'`, map legacy `'wpn_rail'` → `'wpn_flamer'` across `migrateLoadoutV3`, `normalizeSquadronSaveV3`, V2 migration paths, mastery keys, and `gameController.ts` fallback so existing players keep 100% of saves & unlocks.

### 6.5 Controller `FOCUS` & Linux Gamepad Input Hardening
Forensic audit of `src/platform/inputPoller.ts`, `src/sim/systems/weapons.ts`, `src/render/renderer.ts`, and `src/ui/overlays/OptionsOverlay.tsx` uncovered five concrete causes behind `FOCUS` failing or appearing broken on controllers:
1. **Linux non-standard gamepad mapping (`pad.mapping !== 'standard'`) drops `LT`/`RT` & D-pad:** `GamepadLike` ignores `pad.mapping`; on raw Linux evdev pads (`xpadneo`/`xone`, DualShock/DualSense BT, 8BitDo, Switch Pro), `LT` is `axes[2]` and `RT` is `axes[5]` (`-1.0` rest → `+1.0` pulled, `0.0` before first touch), while `buttons[6]`/`[7]` are `Back`/`Start` and D-pad is `axes[6..7]`. **Fix:** Extend `GamepadLike` with optional `mapping?: string`; when `mapping !== 'standard'`, read `axes[2]` → `FOCUS` and `axes[5]` → `FIRE` with untouched-axis calibration (`> 0.25` uncalibrated, `> -0.65` once rest `< -0.5` is seen), map `buttons[7]` → Pause (alongside `9`), and read `axes[6..7]` D-pad hat!
2. **Analog trigger threshold too deep (`value > 0.5`):** In `readPadButtons()` (`inputPoller.ts:166`), light/half pulls (`0.15–0.49`) on standard `LT` (`buttons[6]`) and `RT` (`buttons[7]`) do nothing (especially with trigger stops). **Fix:** Lower trigger actuation threshold on buttons `6` & `7` to `value > 0.15`.
3. **Dead `RB` (`5`) and `Y` (`3`) buttons still bound to deleted `SWAP`:** Since weapon switching was removed in `b4b276c`, `RB/R1` (`5`) and `Y/Triangle` (`3`) emit a dead `SWAP` bit. **Fix:** Rebind **`RB (5)` → `FOCUS`** (so **`LB / LT / RB`** all engage Focus from either hand!) and **`Y (3)` → `ACTIVE`** (giving Avionics a real face button alongside `View / L3`), and update `COMBAT_CONTROLS` in `OptionsOverlay.tsx` to match (`FOCUS: SHIFT · LB / LT / RB`, `AVIONICS: V / E · Y / VIEW / L3`).
4. **Solo mode drops pads at index `>= 2`:** `consumeTickInput(0)` and `pilotForSource()` only check `p1Source`/`p2Source` (max 2 pads), ignoring a real controller pushed to index `2+` by virtual Linux HID devices. **Fix:** In `'solo'` mode, OR all connected pads in `padHeld` and route any connected pad's edges to pilot `0`.
5. **Unmistakable in-combat `FOCUS` feedback:** In addition to all 5 weapons visibly & mechanically transforming on `FOCUS`, raise `graze_ring` alpha (`0.35 → 0.58`), draw crisp focusing chevron brackets around the fighter on `L7_PlayerHitboxes` when focused, and show a live `FOCUS` badge highlight on the pilot HUD card in `CombatFrame.tsx` so controller input is verifiable at a glance.

---

## 7. Parallel Disjoint Execution Plan & Verification Gates

*Execution staffing: `neon.high` implementation workhorse · `Opus 5.5 xHigh` + `Astra 6.2 High` review councils.*

| Wave | Seats & Exclusive File Ownership | Deliverables & Exit Gate |
|---|---|---|
| **Wave 0** *(Lead Sequential Contract)* | `src/sim/constants.ts`, `src/content/types.ts`, `src/content/unlockRules.ts`, `src/sim/state/world.ts`, `src/sim/state/pools.ts`, `src/app/hudStore.ts` | Lock `SIM_SCHEMA_VERSION = 5`, `P_ICONS_FOR_NEXT_TIER = [1,2,3,4,5]`, `'wpn_rail' → 'wpn_flamer'`, 6 new `HammerId` literals, updated `PAR_BUILD_BY_SECTOR`, `aoe_pulse` event kind, `flamerTick`, optional `WeaponTierDef.hardRangeCapFx`, and `PilotHudSnapshot.focusHeld`. |
| **Wave 1** *(3 Parallel Disjoint `neon.high` Worktrees)* | **1A Sim/Content:** `src/content/{weapons,boons,bosses,strings.en,mastery,registry}.ts`, `src/sim/systems/{weapons,combat,economy,enemies,input,progression}.ts`<br>**1B Bakery/Palette:** `src/render/palette.ts`, `src/render/sprites/bakery/weapons.ts`, `src/render/sprites/proceduralBakery.ts`, `src/render/shaders/atmosphereLightFilter.ts`<br>**1C YM2612 Audio:** `src/audio/{types,patches,sfx}.ts` | All 5 reworked weapon tier tables, deterministic static-center + continuous back-and-forth Flamer kinematics, 6 Flamer Hammers, proportional zero-dead-pip substep, S1–S3 Boss HP calibration, Cobalt Torch + Scarlet Flamer sprites & tiered muzzles/pods (`0 B` VRAM delta), 6-tier YM2612 audio (13 OST tracks untouched).<br>**Gate:** Merge 1A+1B+1C → `check:boundaries` (incl. `ESM_VALUE_CYCLE`) + `typecheck` + Wave 1 Council (`Opus 5.5 xHigh` + `Astra 6.2 High`). |
| **Wave 2** *(3 Parallel Disjoint `neon.high` Worktrees)* | **2A Renderer/VFX:** `src/render/{vfx,renderer}.ts`<br>**2B Flight Deck/HUD:** `src/ui/format.ts`, `src/ui/viz/{patternModel.ts,ShotPatternPreview.tsx}`, `src/ui/overlays/{WeaponSelectOverlay,OptionsOverlay}.tsx`, `src/ui/hud/CombatFrame.tsx`, `src/ui/styles/arcade.css`<br>**2C Platform/Storage/App:** `src/platform/{inputPoller,storage}.ts`, `src/app/gameController.ts` | Flamer chained ribbon + 3-orb crown + burn-cap rendering, `POWER UP!`/`MAX POWER!` shockwaves & callouts, Lv 5–6 ship pods/pips, `L7` focus brackets, `aoe_pulse`/burn-ember VFX, live Flight Deck showcase, HUD pip pulse + `FOCUS` badge + OC counter, updated controls legend, Linux/standard controller `FOCUS` hardening (`LB/LT/RB`, `0.15` trigger threshold, raw-evdev `axes[2]/[5]` + hat + solo all-pads), lossless `'wpn_rail'→'wpn_flamer'` V3 save migration.<br>**Gate:** Merge 2A+2B+2C → `check:boundaries` + `typecheck` + `pnpm build` + Wave 2 Council (`Opus 5.5 xHigh` + `Astra 6.2 High`). |
| **Wave 3** *(2 Parallel Test/E2E Worktrees + Final Release Council)* | **3A Sim/Content/Audio/Platform Tests:** `tests/{content,sim,platform,app,audio}/**/*.test.ts`<br>**3B Render/UI/Playwright E2E:** `tests/{render,ui,e2e}/**/*` | Update tests for `wpn_flamer`, `[1,2,3,4,5]`, proportional substep, V3 save migration, standard & Linux raw-evdev controller `FOCUS` (`LB/LT/RB`, `value > 0.15`, `axes[2]/[5]`, solo pad index `>= 2`), 6-tier audio, 5-path CVD (`>= 17°`), Atlas `<= 10 MB` / Total VRAM `<= 22 MB`, 2P Lv 6 `L4 <= 35%`, re-freeze golden hashes, run 2 consecutive 5-worker Chromium+Firefox E2E passes (`v01a` `p95Frames <= 2.0`), inspect rendered Lv 1 & Lv 6 gameplay + Flight Deck screenshots, and pass Final Release Council (`Opus 5.5 xHigh` + `Astra 6.2 High`). |

---

## 8. Non-Negotiable Release Gates

```bash
pnpm run check:boundaries && pnpm run typecheck && pnpm test && pnpm run build && pnpm run test:e2e
```
- **0** `ESM_VALUE_CYCLE` or layer boundary violations (`pnpm dev` live smoke test verified).
- **0** forbidden magenta (`H 275°–345°`) pixels on player fire across all 5 CVD/HC paths (`min margin >= 17°`).
- **<= 10 MB** Sprite Atlas / **<= 22 MB** Total VRAM (`0 B` Core Atlas VRAM delta).
- **<= 35%** `L4_PlayerFire` coverage in 2P Lv 6 across all 5 weapons.
- **13 / 13** YM2612 OST tracks + boss tempo speed-up 100% untouched.
- **0** Tauri SDK refs in Web `dist/` + clean Rust `cargo test` & `cargo clippy -- -D warnings`.
- **2 consecutive green** Playwright E2E passes (Chromium + Firefox) with `v01a` SwiftShader `p95Frames <= 2.0` + visual screenshot inspection.
