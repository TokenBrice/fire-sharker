# Playtest v2 Tuning Plan — HG-9 Iron Bastion Mobile Rework, KX-6 Cobalt Glaive Draven Catch Polish & Stasis Field Tap-Once

**Status:** Completed (2026-12-24; reviewed by Astra + Opus dual council, re-frozen at `CONTENT_HASH = 4_157_904_827`, balanced across Core & Classic T0/T2)  
**Base Commit:** `57a1345907ba67daffeac1053552b6b30d7b001f` (`main`)  
**Schema Impact:** Zero `SIM_SCHEMA_VERSION` bump (stays `10`), lossless `ProfileSaveV4`, zero forbidden paths (`src/content/sectors/**`, `src/content/classic/**`, tiles/landmarks untouched).

---

## 1. HG-9 Iron Bastion (`wpn_flame`) — Range Compression & Mobile Brawler Overhauls

### 1.1 Compressed Close-Range Curve (Still Strictly `≤ 50%` Screen)
- **Hard range cap (`WEAPONS.wpn_flame`):** **`150 → 156 → 162 → 168 → 174 → 180 px`** (`38_400 → 39_936 → 41_472 → 43_008 → 44_544 → 46_080 Fx`, `41.7% → 50.0%` screen). Keeps `SHARK_FIRE_MAX_EDGE_FX = 46_080` (`180 px` exact 50% ceiling) while relieving the punishing `115 px` Lv 1 cliff.
- **Lv 1 cone relief:** Widen Lv 1 flank emitters from `20 Ang` (`±7°`) to **`28 Ang` (`±10°`)**.
- **Base close emitted DPS:** Keep `264 / 425 / 624 / 858 / 1,176 / 1,545 HP/s` (#1 raw close-range weapon; keeps Lv 1 Colossus & Peak Lv 6 Otakebi `≥ 15 s`).
- **D-022 clip preserved:** Primary shells, craters, Flak Smoke clouds, Drop Mines, Rolling Barrage links, and Bunker Buster shrapnel stay strictly clipped at or below the originating tier wall (`wallY = p.y - tierCapFx`).

### 1.2 Reworked `0 FOCUS` (`FLAK WALL`, `wu_flame_lance_{1,2,3}`) — Wide Coverage & Breathing Room
Replaces the narrow-cone/immobile-ramp `BREACH` family:
- **Rank I — `Airburst Wall`** (`wu_flame_lance_1`, floor `+500` / peak `+500`): Focus **widens** the flak arc (`coneBps: 13_500`, `+35%` wider!), adds `+1` pierce, and strips **`35%` stage armor** inside the `150–180 px` wall (zero range boost).
- **Rank II — `Concussion Shells`** (`wu_flame_lance_2`, floor `+500` / peak `+1_300`): Focused shells gain instant **`+35%` stage damage**, **shove non-boss air enemies back `24 px`**, and **`JAM` struck enemies for `0.6 s` (`36t`; reduced on boss turrets, never boss cores per D-071)**. Boss condition = focused (`shot.firedFocused ? 10_000 : 0`), instant on tap-Focus with zero ramp-up.
- **Rank III — `Bunker Buster`** (`wu_flame_lance_3`, Capstone, floor `+500` / peak `+2_800`): Focused shells gain **`+75%` stage damage**, **fracture** stage targets so fractured kills blast **`38 px` (`9_728 Fx`) tungsten shrapnel chains** (clipped to tier wall), and burst **`0.8 s` (`48t`) Flak Smoke clouds** (`30 px` radius, **`50%` bullet slow** per D-070, capped per pilot & 2P slow budget) at the flak line.

### 1.3 Reworked `1 FLIGHT` (`BARRAGE`, `wu_flame_napalm_{1,2,3}`) — Constant Movement & Weaving
Replaces the stationary "hold still to plant" Flak Beacons / Firewall:
- **Rank I — `Recoil Strafe`** (`wu_flame_napalm_1`, floor `+500` / peak `+500`): **Moving in any direction** grants **`+15%` fire rate** (`cadenceBonusBps: 1_500`); unfocused strafing leans the flak fan **`±18°` (`51 Ang`)** into your turn to sweep wide diagonal lanes. End-cap bursts leave `28 px` shrapnel craters (`180t` = `3 s`) clipped inside the tier wall that shred air/ground and jam ground guns.
- **Rank II — `Drop Mines`** (`wu_flame_napalm_2`, floor `+500` / peak `+500`, `primitive: 'anchor'`): **While moving and firing**, automatically deploys a pulsing **Flak Mine** (`anchor`, cap 4, `24 px` pulse radius) every **`1.0 s` (`60t`)** at your flak tip (clamped strictly inside the tier wall), pulsing `×2` concussive shrapnel and jamming ground guns — zero standing still required.
- **Rank III — `Rolling Barrage`** (`wu_flame_napalm_3`, Capstone, floor `+500` / peak `+3_000`, `primitive: 'anchor'`): Consecutive Drop Mines automatically link into a live **`50%` bullet-slowing Flak Curtain** (`SLOW_FIELD_KIND.SEGMENT`, `5_000 bps`) trailing your flight path, shredding air/ground and boosting boss hits across linked parts.

### 1.4 Family `2 ROLE` (`BASTION`, `wu_flame_backdraft_{1,2,3}`) — Preserved
- *Flak Screen* → *Counter-Battery* → *Aegis Flak Ring* (already ideal for aggressive close-quarters play).

---

## 2. Stasis Field (`sys_active_stasis`) — Tap-Once Fixed Duration

- **Problem:** Only Active Module requiring a continuous hold while dodging/firing/focusing.
- **Change (zero schema bump, reuses `stasisGauge` & `stasisActive`):**
  - `stasisGaugeMax = 900`, `stasisGaugeStart = 900`, `stasisDrainPerTick = 5` (**`180t` = `3.0 s` fixed active bubble**), `stasisRefillPerTick = 3` (**`300t` = `5.0 s` recharge** after expiry).
  - Pressing `ACTIVE` once (`rising & INPUT_BIT.ACTIVE`) when full activates the `56 px` `40%`-slow / `2×`-graze bubble for the full `3.0 s` regardless of key release; drops cleanly if the pilot dies.
  - HUD keeps the 6-segment Stasis gauge (`gauge: true`, `hold: false`), TouchControls switches from `HOLD`/`LIFT` to tap-once `ON`/`RDY`/`%`, and `refitModel.ts` / `systemModules.ts` update copy.

---

## 3. KX-6 Cobalt Glaive (`wpn_chakram`) — Coherent Draven Catch & Readable Reticle

- **Problem:** `12 px` catch ring was narrower than the plane's `31 px` wingspan, `32t` flips scrambled pockets mid-volley, `0t` drop grace + `75t` hold wiped stacks during normal bullet-dodging, and the `5 px` `0.36` alpha diamond was too faint.
- **Changes (zero schema bump; remembers last strafe direction in unused `plane.podAimAng[0]`):**
  - **Coherent Draven lead (`±24 px`, `CHAKRAM_DRAVEN_OFFSET_FX = 6_144`):** Tracks horizontal strafe direction and holds that lead across brief `<= 18t` (`0.3 s`) pauses/vertical dodges; only alternates side every **`60t` (`1.0 s`)** when parked completely still (`stillTicks > 18`), keeping stationary turret catches at **0** (`24 px > 18 px` catch ring!).
  - **Wingspan-honest `18 px` catch ring (`CHAKRAM_CATCH_RADIUS_FX = 4_608`):** Touching the crescent wingtips catches the blade while parked shots still miss cleanly.
  - **Fair Tempo economy:** **`120t` (`2.0 s`) base hold** / **`180t` (`3.0 s`) Catch Chain**, plus **`18t` (`0.3 s`) base miss grace** / **`30t` (`0.5 s`) Catch Chain** after any core catch (preserving `1.375×` Tempo ceiling & `24t` step decay).
  - **Clearer Draven pocket indicator ([render/overhauls/chakram.ts](../../../src/render/overhauls/chakram.ts)):** `7 px` (`0.65` alpha) cobalt-white landing diamond + inner tick for up to **2 nearest incoming core blades** at pilot altitude (local only, calm & non-blinding).

---

## 4. Execution & Verification Waves

| Wave | Scope | Agents | Gate |
| --- | --- | --- | --- |
| **Wave 1** | Parallel zero-overlap sim/content/HUD seats: **W1A** (Iron Bastion range + `FLAK WALL` + mobile `BARRAGE`) and **W1B** (Chakram coherent Draven catch + Stasis tap-once) | 2× Neon High (isolated worktrees) | `check:boundaries`, `typecheck`, owning sim/render/UI suites |
| **Wave 2** | Shared UI/preview sync (`refitModel.ts`, `patternModel.ts`, `viz/overhauls/flame.ts`, `overhaulPreview.test.ts`, `refitCardText.test.ts`, `determinism.test.ts`, `v07Baselines.test.ts`) | Integration | All UI/preview/refit/baseline tests |
| **Review + Wave 3** | Dual-reviewer audit (`gpt-6.3-astra` high + `claude-opus-5-6` high), fix findings, live `pnpm balance:sweep` (T0 & T2), `pnpm freeze:sim -- --write`, `docs/decisions.md` + `CORE_DESIGN.md`, full `PLAYWRIGHT_PORT=<free> pnpm verify:v1`, `gfx:capture` visual check | Dual Council + Integration | Full `verify:v1` exit 0 |

---

## 5. Live Balance Sweep Telemetry (`average` bot, 12 seeds × T0 & T2)

| Plane | Core T0 (clears / boss s) | Classic T0 (clears / boss s) | Core T2 (clears / boss s) | Classic T2 (clears / boss s) |
| --- | --- | --- | --- | --- |
| **HG-9 Iron Bastion** | `12/12` · `30.2 s` | `12/12` · `29.8 s` | `9/12` · `35.4 s` | `12/12` · `33.0 s` |
| **KX-6 Cobalt Glaive** | `12/12` · `33.1 s` | `12/12` · `28.3 s` | `9/12` · `37.5 s` | `12/12` · `31.0 s` |

- `CONTENT_HASH = 4_157_904_827` (`SIM_SCHEMA_VERSION = 10` preserved, all 20 Core & Classic golden windows `contentHash only`).
