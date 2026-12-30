# HG-9 Iron Bastion (`wpn_flame`) Revamp Plan — Short-Range Breach Flak Cannon

**Status:** Completed (2026-12-24; final tuned bare close DPS `264 → 1,545 HP/s` preserving the `≥ 15 s` boss TTK floor on Lv 1 Colossus & Peak Lv 6 Otakebi while staying #1 raw close-range weapon; shipped alongside KX-6 Cobalt Glaive Draven rebound & strict core Kinetic Tempo polish)  
**Base Commit:** `f35d1a3701845bc662bed04684a7876ebbc85de5` (`main`)  
**Internal Weapon Key Preserved:** `'wpn_flame'` (zero `ProfileSaveV4` migration, zero Threat badge / high score loss, zero `SIM_SCHEMA_VERSION` bump — stays `10`)  
**Airframe Art:** Keep existing chunky twin-boom `v7-planes-props` heavy gunship (`42×37`, `planeHulls.ts` unchanged; P1 Crimson / P2 White-Steel + Cyan trim per D-059).

---

## 1. Problem Statement & Owner Direction

Current `HG-9 Torch Bulwark` (`wpn_flame`) fails its core close-quarters brawler identity in three ways:
1. **Range doesn't enforce short-range exposure:** Lv 6 reaches `260 px` (**72%** of the `360 px` playfield), and Focus Rank I `Jet Lance` (`×1.40`) stretches it to **`364 px` (101% full screen)** — completely erasing the 2-shield trade-off.
2. **Damage doesn't reward close-range risk:** Current close DPS (`200 / 320 / 456 / 636 / 876 / 1,200`, `65%` far falloff) is lower than full-screen `FS-2 Cyan Shrike` (`1,423`) and `MK-I Fire Shark` (`1,366`) despite slower speed (`640/320`) and a wider `2.25 px` hitbox.
3. **Visual & mechanical overlap:** Orange-gold rolling fire waves visually overlap `MK-I Fire Shark`, while its piercing spread fan + long Focus jet reads like a `Cyan Shrike × Prism Lancer` crossover.

**Approved Direction (Option A):** Rework `wpn_flame` into **`HG-9 Iron Bastion`** — a **Heavy Breach Flak Cannon / Close-Quarters Howitzer** strictly hard-capped at **`≤ 50%` of the screen (`180 px` at Lv 6)** with **zero Focus range extension**, **brutal close-range punch** outperforming every other raw weapon inside `180 px`, and a brand-new **Gunmetal Steel + Solar Brass / Tungsten White-Gold** metallic artillery visual & audio identity.

---

## 2. Chassis, Range Wall & Base Weapon Contract

### 2.1 Chassis (Unchanged Armor / Brawler Pillar)
- **Designation / Callsign:** `HG-9 Iron Bastion` (`weaponId: 'wpn_flame'`, `shortKey: 'flame'`, `WEAPON_SHORT: 'FLAK CANNON'`)
- **Pillar:** `Armor / Brawler` — `hitboxRadiusFx = 576` (`2.25 px`), `moveSpeedFx = 640 / 320`, `grazeRadiusFx = 4_096` (`16 px`), `startBombs = 1 / maxBombs = 2`, **`startShieldCharges = 2 / maxShieldCharges = 2`** (`dual_aegis_hull`), `lives = 3`.
- **Eligible Modules:** Unchanged (`22/23`, excludes `sys_hull_heavy_plating` per D-049 2-shield ceiling).

### 2.2 Hard 50%-Screen Range Ceiling (Amends D-022)
- **Strict per-tier hard cap (`0 DPS` strictly past cap):**
  - Lv 1: **`115 px`** (`29_440 Fx` · 32% screen)
  - Lv 2: **`128 px`** (`32_768 Fx` · 36% screen)
  - Lv 3: **`141 px`** (`36_096 Fx` · 39% screen)
  - Lv 4: **`154 px`** (`39_424 Fx` · 43% screen)
  - Lv 5: **`167 px`** (`42_752 Fx` · 46% screen)
  - Lv 6: **`180 px`** (`46_080 Fx` · **50.0% exact**; `SHARK_FIRE_MAX_EDGE_FX = 46_080`)
- **Zero Focus range crutch:** No Overhaul card ever extends `hardRangeCapFx` or `rangeFx` beyond the tier's `115–180 px` wall.

### 2.3 Base Weapon — Breach Flak Cannon (`WEAPONS.wpn_flame`)
- **Chunky artillery cadence (`600 % cooldownTicks === 0`):** `cd = 12 / 12 / 10 / 10 / 10 / 8` ticks (`5.0 / 5.0 / 6.0 / 6.0 / 6.0 / 7.5 Hz`) — heavy, rhythmic breaching cannon volleys instead of rapid streams.
- **Velocity:** `speedFx = 2_560` (`10 px/t`) — punches cleanly to the `115–180 px` wall in `11–18 ticks`, detonating in an overlapping **metallic flak burst wall** right at the range limit.
- **Falloff:** `100%` within `96 px` (`24_576 Fx`) → **`80%`** (`8_000 bps`) at `180 px` (`46_080 Fx`), `0%` past cap.
- **Innate pierce:** `1 → 1 → 2 → 2 → 3 → 4` (stops on boss parts).
- **Lv 1–6 Base Emitted Close DPS (every tier jump `≥ +31%`, decisively #1 raw close-range weapon in the roster):**

| Level | `cd` | Shells | Cap (px) | Emitters (`damageSub × count @ spreadAng`) | Close DPS (HP/s) | vs Roster Max (`Wasp`/`Shrike`) |
| --- | ---: | ---: | ---: | --- | ---: | --- |
| **Lv 1** | 12 | 3 | 115 | `2_480 × 1` (0°) + `1_400 × 2` (±7°, 20 Ang) | **264** | +10.0% over Wasp (`240`) |
| **Lv 2** | 12 | 5 | 128 | `2_460 × 1` + `1_760 × 2` (24 Ang) + `1_260 × 2` (48 Ang) | **425** | +10.7% over Wasp (`384`) |
| **Lv 3** | 10 | 6 | 141 | `2_300 × 2` (±6 px) + `1_640 × 2` (28 Ang) + `1_260 × 2` (56 Ang) | **624** | +10.3% over Shrike (`566`) |
| **Lv 4** | 10 | 7 | 154 | `2_900 × 1` + `2_160 × 2` (26 Ang) + `1_860 × 2` (52 Ang) + `1_680 × 2` (78 Ang) | **858** | +11.2% over Shrike (`772`) |
| **Lv 5** | 10 | 8 | 167 | `3_180 × 2` (±6 px) + `2_520 × 2` (26 Ang) + `2_200 × 2` (54 Ang) + `1_900 × 2` (84 Ang) | **1,176** | +8.4% over Shrike (`1,085`) |
| **Lv 6** | 8 | 9 | 180 | `3_160 × 1` + `2_520 × 2` (26 Ang) + `2_300 × 2` (50 Ang) + `2_020 × 2` (74 Ang) + `1_880 × 2` (96 Ang) | **1,545** | +8.6% over Shrike (`1,423`) |

- **Analytic TTK Calibration (`WEAPON_UPTIME_FACTOR.wpn_flame = 0.25`):** Reflects genuine close-range boss uptime under a `≤ 180 px` hard wall, keeping all 1,248 analytic TTK cells inside `(12, 70) s` / `(12, 110) s` finales and keeping both Peak Lv 6 Otakebi and mastered S1 Colossus cleanly `≥ 15 s` (`900t`).

---

## 3. Nine Reworked Overhauls & Three Doctrine Kits

Internal card IDs (`wu_flame_{lance,napalm,backdraft}_{1,2,3}`), bit positions, and `FLAME_BOSS_TARGET_CEILING_BPS = 15_800` remain lossless for saved snapshots; player-facing family names, titles, mechanics, and icons shift fully to **Heavy Flak / Breaching Artillery**:

### Family 0 — `BREACH` (0 FOCUS — Shaped-Charge Armor Cracker, strictly ≤ 180 px)
- **Rank I — `Shaped Charge`** (`wu_flame_lance_1`, floor `+500` / peak `+500`): Focus halves the flak cone (`coneBps: 5_000`), adds `+1` pierce, and strips **35% stage armor** (`armorPenBps: 3_500`, `convergeRefBps: 8_000`). **Zero range increase (`reachBps` removed).**
- **Rank II — `Overpressure`** (`wu_flame_lance_2`, floor `+500` / peak `+1_300`): Each `0.5 s` of Focus adds an Overpressure charge (up to 4, `+25%` stage damage each = `+100%`; cools at half speed unfocused).
- **Rank III — `Bunker Buster`** (`wu_flame_lance_3`, Capstone, floor `+500` / peak `+2_800`): Overpressure climbs to 8 charges (`+200%` stage dmg). Full-pressure shells **fracture** stage targets (shredding armor & blasting `34 px` tungsten shrapnel on kill against air + ground, capped per tick).

### Family 1 — `BARRAGE` (1 FLIGHT — Forward Aggression & Flak Wall)
- **Rank I — `Recoil Drive`** (`wu_flame_napalm_1`, floor `+500` / peak `+500`): Pushing **forward (`UP`)** compresses cannon recoil for **`+15%` fire rate** (`cadenceBonusBps: 1_500`, modeled cleanly in `bossVolleyVariant` / `bossVolleyExpectation`!). End-cap flak bursts leave `28 px` **Shrapnel Craters** (`4 s`) that shred air & ground foes and `JAM` ground guns.
- **Rank II — `Flak Beacons`** (`wu_flame_napalm_2`, floor `+500` / peak `+500`): Holding still or Focus `0.2 s` plants a **Heavy Flak Beacon** (`anchor`, cap 4) at impact or at the `115–180 px` flak wall, pulsing `×2` concussive shrapnel and jamming ground guns.
- **Rank III — `Iron Curtain`** (`wu_flame_napalm_3`, Capstone, floor `+500` / peak `+3_000`): Consecutive Flak Beacons link into a **Concussion Flak Barrier** that slows enemy bullets to **`50%`** (D-070), damages air & ground foes, and boosts boss hits across linked parts.

### Family 2 — `BASTION` (2 ROLE — Close-Quarters Flak Defense & Ordnance Parry)
- **Rank I — `Flak Screen`** (`wu_flame_backdraft_1`, floor `+500` / peak `+500`): While firing, emits a `96 px` **Concussive Flak Pulse** every `1.0 s` (`60%` volley dmg); shells and pulses cut and burst destructible ordnance.
- **Rank II — `Counter-Battery`** (`wu_flame_backdraft_2`, floor `+500` / peak `+500`): Pulses fire every `0.75 s` (`85%` volley dmg); cut rockets & missiles ricochet back at their launcher for a full volley (mines burst).
- **Rank III — `Aegis Flak Ring`** (`wu_flame_backdraft_3`, Capstone, floor `+1_000` / peak `+1_300`): **6 Reactive Steel-Brass Flak Shields** orbit at `56 px`, cutting/reflecting ordnance, shredding close foes, and jamming open boss turrets (never boss cores, D-071); expands around the midpoint to cover an Alive co-op wingmate within `96 px`.

### Three Doctrine Kits (`src/content/doctrineKits.ts`)
- `kit_flame_lance` → **`Bunker Buster`**: *"Focus into a short-range shaped-charge cannon that cracks armor."*
- `kit_flame_napalm` → **`Iron Curtain`**: *"Push forward to fire faster and wall off the front with flak beacons."*
- `kit_flame_backdraft` → **`Flak Bastion`**: *"Intercept enemy rockets at close range and send them home."*

---

## 4. Visual Palette, VFX, Audio & UI Redesign

### 4.1 Distinct Palette (`WEAPON.flame` — Gunmetal Steel + Solar Brass / Tungsten White-Gold)
Zero crimson/orange fire overlap with `MK-I Fire Shark`; zero forbidden magenta (`280°–340°`), OKLab `ΔE ≥ 12` against enemy bullets across all 5 vision paths (D-048), `deep` keeps `V ≤ 0.27` under `HIGH_CONTRAST_MATRIX`:
- `deep: 0x222933` (gunmetal steel outline) · `outer: 0x566272` (armor steel casing) · `mid: 0x9aa6b5` (bright titanium rim)
- `bright: 0xe6b832` (solar brass `H ~45°`) · `core: 0xfff099` (tungsten pale-gold) · `hot: 0xffffff` (blinding shock core)
- `crest: 0xfff8dc` (champagne shock-ring) · `ring: 0xd4a428` (brass concussive pulse)

### 4.2 Procedural 1× Flak Sprites & Overhaul VFX
- `src/render/sprites/bakery/v8Fx.ts`: Repaint `V8_TORCH_GOUT_IDS` / `V8_TORCH_BACKDRAFT_IDS` as **compact steel-brass sabot shells escalating into wide flak detonation clouds at the cap** (solid alpha, 0 holes, `≤ 50%` 2P Lv 6 opaque coverage per D-044), `V8_TORCH_LANCE_IDS` as **shaped-charge armor-piercing spikes**, `V8_TORCH_SLAG_IDS` as **riveted Flak Beacons**, and `V8_TORCH_AEGIS_IDS` as **Reactive Steel-Brass Aegis Shields**.
- `src/render/overhauls/flame.ts` & `src/render/vfx.ts`: Render brass Overpressure pips, crisp **flak airburst shock-rings at the `115–180 px` hard wall**, concussive beacon links (`Iron Curtain`), and muzzle recoil shock-cones.
- `src/render/shaders/atmosphereLightFilter.ts`: Shift `wpn_flame` dynamic muzzle bounce light from orange-red to crisp **warm tungsten-gold** (`WEAPON.flame.bright`).
- `tools/uiart/build_overhaul_icons.mjs`: Rebuild the 9 `overhaul_wu_flame_*` icons with steel + brass + white-gold ramps (removing orange/rust fire colors).
- `src/ui/viz/patternModel.ts` & `ShotPatternPreview.tsx`: Draw the crisp **`115–180 px` (32%–50%) hard flak wall** + end-cap flak bursts + Focus cone compression (without moving the wall!).
- `src/audio/sfx.ts`: Rework `shot_flame`, `shot_flame_hi`, `shot_flame_max` into **deep low-end breaching cannon thump + crisp metallic flak crack-pop** (passing `weaponMix.test.ts` RMS and `effectRouting.test.ts`).

### 4.3 Bots, Bosses & Decisions
- `tests/sim/bots/campaignBots.ts` & `tests/sim/bots/humanBots.ts`: Tighten `wpn_flame` standoff to operate confidently inside the `115–180 px` flak wall (`flameCapY` & `hardRangeCapFx` tracking).
- `src/content/bosses/coreS10.ts`: Update `MIRROR_FLAME` short-range flak-cone comment/tuning (`135 px` mirror burst already fits!).
- `docs/decisions.md` & `CORE_DESIGN.md`: Amend **D-022**, **D-041**, **D-075**, and record **D-098** (`HG-9 Iron Bastion` revamp).

---

## 5. Wave Execution & Verification Plan

| Wave | Scope | Owners / Review | Gate |
| --- | --- | --- | --- |
| **Wave 1** | Content tables (`weapons.ts`, `weaponPlanes.ts`, `overhauls/flame.ts`, `doctrineKits.ts`, `strings.en.ts`), sim (`flame.ts`, `combat.ts`, `constants.ts`), bots (`campaignBots.ts`, `humanBots.ts`), and `tests/sim/overhauls/flame.test.ts` + `budgets.test.ts` + `v07TtkEnvelope.test.ts` + `v07Catalog.test.ts` | Neon High (isolated worktree) | `check:boundaries`, `typecheck`, `overhauls/flame`, `v07Balance`, `budgets`, `v07TtkEnvelope` |
| **Wave 2** | Palette (`palette.ts`), 1× flak sprites (`v8Fx.ts`, `v8OverhaulFx.ts`), overlays (`render/overhauls/flame.ts`, `vfx.ts`, `atmosphereLightFilter.ts`), SFX (`sfx.ts`), UI previews/copy (`patternModel.ts`, `ShotPatternPreview.tsx`, `format.ts`, CSS hue), and Overhaul icon rebuild | Neon High (isolated worktree) | `v8TorchFx`, `bulletContrast`, `readability`, `paletteBakery`, `overhaulPreview`, `tests/audio/`, `tests/ui/` |
| **Review + Wave 3** | Dual-reviewer audit (`gpt-6.3-astra` high + `claude-opus-5-6` high), live `pnpm balance:sweep` (T0 & T2 vs all 5 planes), `pnpm freeze:sim -- --write`, `docs/decisions.md` (`D-098`) + `CORE_DESIGN.md`, `PLAYWRIGHT_PORT=<free> pnpm verify:v1`, and `pnpm gfx:capture` visual verification (Flight Deck + in-flight close-range Iron Bastion combat) | Dual Council + Integration | Full `verify:v1` exit 0 + rendered visual sign-off |

---

## 6. Live Balance Sweep Telemetry (`average` bot, 12 seeds × T0 & T2)

| Plane | Core T0 (clears / boss s) | Classic T0 (clears / boss s) | Core T2 (clears / boss s) | Classic T2 (clears / boss s) |
| --- | --- | --- | --- | --- |
| **HG-9 Iron Bastion** | `12/12` · `27.8 s` | `12/12` · `26.6 s` | `10/12` · `33.7 s` | `12/12` · `32.3 s` |
| **KX-6 Cobalt Glaive** | `11/12` · `38.3 s` | `12/12` · `31.8 s` | `8/12` · `44.0 s` | `12/12` · `35.6 s` |
| **FS-2 Cyan Shrike** | `12/12` · `42.2 s` | `12/12` · `33.9 s` | `7/12` · `46.7 s` | `11/12` · `37.5 s` |
| **PL-7 Prism Lancer** | `9/12` · `39.7 s` | `12/12` · `33.0 s` | `7/12` · `44.9 s` | `10/12` · `37.1 s` |
| **MK-I Fire Shark** | `10/12` · `39.7 s` | `12/12` · `31.3 s` | `3/12` · `48.7 s` | `10/12` · `37.3 s` |
| **VX-5 Volt Wasp** | `8/12` · `35.1 s` | `12/12` · `26.2 s` | `3/12` · `40.4 s` | `9/12` · `29.3 s` |

- `CONTENT_HASH = 3_542_277_873` (`SIM_SCHEMA_VERSION = 10` preserved, all 20 Core & Classic golden windows `contentHash only`).
