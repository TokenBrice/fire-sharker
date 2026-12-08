# Graphics Review — Lens E: VFX, Weapons & Animation

## 1. Findings (Ranked Root Causes)

Comparing [ref-current/](file:///home/ahirice/Documents/git/fire-sharker/agents/graphics-review/ref-current) against *Fire Shark* ([ref-original/](file:///home/ahirice/Documents/git/fire-sharker/agents/graphics-review/ref-original)) and genre benchmarks (*Batsugun*, *Raiden II*, *DoDonPachi*, *Battle Garegga*), our VFX lack arcade impact for **six root causes**:

### 1.1 `L4_PlayerFire` Alpha & Coverage Straightjacket (Critical)
[palette.ts:45–48](file:///home/ahirice/Documents/git/fire-sharker/src/render/palette.ts#L45-L48) locks `PLAYER_FIRE_GROUP_ALPHA` to `0.70` (solo) / `0.40` (2P) and caps union coverage at `35%` (`34,020` logical px). [renderer.ts:1562,4812](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L4812) composites shots and muzzles into one `normal`-blend RT at that alpha ([readability.test.ts:198–219,531–703,819,2141](file:///home/ahirice/Documents/git/fire-sharker/tests/render/readability.test.ts#L198-L219)). To pass 35% at 2P Lv6, [weapons.ts:265,642,892,1326](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/weapons.ts#L265) carves `alpha=0` holes, hollow rail gaps, wing slots, and pinched waists into shots. Result: `wpn_flame` reads as **ghostly blue-grey skulls** (`v02-combat-flame-lv6.png`, `v03-gorge-flame-1920x1080.png`) and Lv6 `wpn_beam` as **faint green railroad tracks** (`v02-combat-beam-lv6.png`), vs *Fire Shark*'s 100%-opaque orange-white streams sweeping edge-to-edge (`fireshark_md_demo_3..6.png`).

### 1.2 Discarded Emissive Pipeline & Zero Combat Additive Glow (Critical)
Weapons, muzzles, explosions, coronas, and afterburners bake emissives via `px.setEmissive(...)` ([weapons.ts:323,669,1361](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/weapons.ts#L323), [terrainAndFx.ts:1032](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/terrainAndFx.ts#L1032)), yet [renderer.ts:1865](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L1865) uses `emissiveMode: 'runtime'`, which [atlas.ts:16,193,625](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/atlas.ts#L625) restricts solely to `boss_*_core_*`. Across 5,725 lines of [renderer.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts), `blendMode = 'add'` appears only thrice (lines 3628, 3691, 4475). Meanwhile [atmosphereLightFilter.ts:472](file:///home/ahirice/Documents/git/fire-sharker/src/render/shaders/atmosphereLightFilter.ts#L472) caps `L0` at `V <= 0.52`, muting dynamic light bounce (`0.26–0.44` intensity).

### 1.3 Barebones Bomb & Vector-Primitive FX (Critical)
`fx_bomb_ring` (`128×128`, [terrainAndFx.ts:1805](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/terrainAndFx.ts#L1805)) is **never drawn**. Standard bombs ([renderer.ts:4963,5000](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L4963)) draw only **two thin vector circles** (`r=0→190`, `32t`) + a white screen quad (`≤0.55α`, `18t`). Smoke ([renderer.ts:3922](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L3922)), enemy muzzles ([renderer.ts:4110](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L4110)), and contrails ([renderer.ts:3989](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L3989)) are plain `Graphics.circle()` primitives; sparks ([renderer.ts:4870](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L4870)) and seeker trails ([renderer.ts:4858](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L4858)) are `1–2 px` white squares.

### 1.4 Under-Animated Sprites & Tiny, Cold Projectiles (High)
`wpn_spread` (`v01a-solo-combat.png`, `v10-s6-otakebi.png`) fires 1-frame `5–9 px` cyan darts vs *Fire Shark*'s chunky `~8×18 px` green/white capsules (`fireshark_md_demo_1..2.png`). `wpn_flame` uses cold cobalt (`H 208°–220°`, cap `170–260 px`, [weapons.ts:89–139](file:///home/ahirice/Documents/git/fire-sharker/src/content/weapons.ts#L89-L139)). Warm 1989 `wpn_flamer` ([weapons.ts:1287](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/weapons.ts#L1287)) is pinched to `8–11 px` wide at `0.70/0.40α`. Explosions have only **5–6 frames** (`15–24t`) with Bayer noise, and `large` merely 2×-scales `32×32` ([vfx.ts:1241,1685](file:///home/ahirice/Documents/git/fire-sharker/src/render/vfx.ts#L1685)). Enemy bullets, medals, bombs, salvage, and blueprints are **1 static frame**.

### 1.5 Combat Hit-Stop & Damage-State Vacuum (High)
`world.hitStopTicks` triggers **only on weapon level-up** (`2t`/`4t`, [economy.ts:72,539](file:///home/ahirice/Documents/git/fire-sharker/src/sim/systems/economy.ts#L72), [combat.ts:1070](file:///home/ahirice/Documents/git/fire-sharker/src/sim/systems/combat.ts#L1070))—**0t** on heavy kills, boss parts, boss death, bombs, or player death. Boss hardpoint breaks ([vfx.ts:2317](file:///home/ahirice/Documents/git/fire-sharker/src/render/vfx.ts#L2317)) emit one `large` blast with **zero turret debris, shockwave, or socket fire**. Non-boss enemies lack damaged smoke/fire trails (only DoT `burnTicks` draws 4 tiny squares, [renderer.ts:5018](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L5018)). Husks emit 1 flat smoke circle every `18t` (`≤0.40α`, [livingWorld.ts:2414](file:///home/ahirice/Documents/git/fire-sharker/src/render/livingWorld.ts#L2414)) with no fire—unlike *Fire Shark*'s ember craters (`fireshark_md_demo_2.png`) and *Raiden II*/*Garegga*'s burning wrecks.

### 1.6 Flat Banners & Minimal Enemy Motion (Medium)
[arcadeBanners.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/arcadeBanners.ts) + [renderer.ts:5521](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L5521) draw flat dark bars with simple `10t`/`14t` fades (`v10-s2-ocean.png`). Airframes (`20×22`) have good 5-angle banking (`livingWorld.ts:566`) and 3f prop/jet ([airframes.ts:596–657](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/airframes.ts#L596-L657)), but regular enemies have zero prop/rotor/thruster animation and Classic bosses ([bossVisualsClassic/](file:///home/ahirice/Documents/git/fire-sharker/src/render/bossVisualsClassic)) use 2f treads/wakes.

### Current VFX Quantitative Audit (Logical px = 2× ÷ 2; 60 Hz ticks)

| Effect Class | Logical Size | Frames | Timing / Rate | Pool / Cap | Blend / Alpha | Ref |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `wpn_spread` Lv1–6 | Ctr `8×10`→`18×21`; Side `5×7`→`11×15` | 1 | `cd 6→4t`, `3→17`/vol | `1024` shots | `normal` `0.70`/`0.40`, ≤35% | `weapons.ts:2505` |
| `wpn_flame` Lv1–6 | `10×13`→`19×24` (+1.35×); Tip `18–20` | 1 (1–2), 2 (3–6) | `cd 6→4t`, cap `170→260px` | 1–9 nozzles | `normal` `0.70`/`0.40`, 42–46% fill | `weapons.ts:2449` |
| `wpn_flamer` Lv1–6 | `8×36`→`11×37`; Crown `15–23` | 4 rib, 2 crn/blb | `cd 3t`, 1–6 tendrils | 12 crowns | `normal` `0.70`/`0.40`, 50–55% fill | `weapons.ts:2534` |
| `wpn_beam` Lv1–6 | Core `6×50`→`20×50`; Wing `4–5×50` | 1 (1–5), 2 (6) | `cd 3t`, `14px/t`, 1–5 lanes | ≤38px wide | `normal` `0.70`/`0.40`, hollow gaps | `weapons.ts:2477` |
| `wpn_seeker` Lv1–6 | `6×9`→`11×15`; Cruise `9×14`/`12×18` | 1 | `cd 8t`, `2→16`/salvo | `256` trails (`9–10t`) | Shots `0.70`/`0.40`; trail `0.42` | `weapons.ts:2523` |
| Enemy Bullets `L6` | Orb `8`, Dia `10`, Needle `6×12` | 1 | Uncapped | `2048` | `normal` `1.0` (unlit/unfiltered) | `terrainAndFx.ts:1827` |
| Muzzles (P / E) | P `10×7`→`28×18`; E vec `r=2.5–5` | 1 (P), vec (E) | P `2–3t`; E `≤3t` | 2 P; `32` E | P `0.70`/`0.40`; E `0.90` | `vfx.ts:664` |
| Hit Flash / Sparks | Sil; `1–2px` sq; Corona `13–21` | 1 fl; 2–3 cor | Fl `4t`; Spk `8–26t`; Cor `4–6t` | `384` spk; `64` cor | Fl `0.90` (`0.40` RF); `normal` | `vfx.ts:1168,1220` |
| Explosions Sm/Md/Lg | `16` / `32` / `32`×2 (`64`) | 5 sm, 6 md/lg | `15t` / `18t` / `24t` (+3 sm) | `96` | `normal` `1.0` (emissive dropped) | `vfx.ts:1241,1674` |
| Boss Death | 14 chain blasts + split hulk | 14 + implosion | `180t` (`12`/`56`/`14`/`73` fade) | `64` deb/smk, `32` arc | Flash `≤0.45`; smoke `≤0.34` | `livingWorld.ts:2122` |
| Craters / Husks | Crat `16`/`28`; Husk `18×20`→`24×28` | 1 static | `900t` TTL; smoke `q18t` | `48` dec/hsk; `64` smk | Scorch/smoke `≤0.40` | `terrainAndFx.ts:1783` |
| Pickups / Medals | `12×12` (`10` salv); Beacon `16` | `P`/Bcn `2f`; **rest `1f`** | `P` bob `±1px`, glint `6/24t` | `512` | `normal` `1.0` | `terrainAndFx.ts:1815` |
| Bomb Effect | **Vector rings** (`fx_bomb_ring` unused) | 0 std; 1 EMP/nap | Ring `32t` (`r=190`), flash `18t` | `24` rings/plumes | Flash `≤0.55` (`0.15` RF); `normal` | `renderer.ts:4945` |
| Shadows / Shake / HS | `(3,4)` gnd / `(22,26)` air | — | Shake `≤6px`; **0t combat HS** | Pooled sils | Shadow `0.42`; `LEVEL_UP` `2t`/`4t` | `renderer.ts:527,622` |
| Props / Jets / Banks | Prop `8×2`; Jet `6×8`; Ship `20×22` | 3f prop/jet; 5 bnk | `2t/f`; `14`-node contrail | 2 pilots | Jet `0.92` `normal`; trail `≤0.28` | `airframes.ts:596` |
| Banners / Victory | `270×22–76`; 180t dance | Scroll chevrons | `48–180t`, fade `10t`/`14t` | 1 L5 + 1 L8 | Band `0.84` | `arcadeBanners.ts:580` |

---

## 2. Target: "Fire Shark Level or Better" Specification

### 2.1 VFX & Animation Spec per Class
- **Player Fire (`L4` + Additive Core Pass)**:
  - Raise `PLAYER_FIRE_GROUP_ALPHA` to `{solo: 0.92, coop2p: 0.68}` (plus user opacity slider `50–100%`) and 2P Lv6 coverage cap `35% → 50%`. Move muzzle flares out of the dimmed L4 RT onto a 100%-alpha + additive-core sub-pass.
  - **Flamethrower (`wpn_flamer` & `wpn_flame`)**: Solid scalloped crimson→orange→yellow→white-hot ribbons (`14–20 px` logical wide Lv4–6, **8 scroll frames**, **4f** boiling crowns, full-screen continuous overlap). Strip `alpha=0` skull-holes from `wpn_flame`, shift palette to **oxy-gold/white-amber** (or blazing orange-gold rim), **6 billowing frames**, continuous tongues.
  - **Spread / Beam / Seeker**: `wpn_spread` chunky `10×18`→`18×28` **2–3f** pulsing plasma bolts with crisp dark outlines; `wpn_beam` solid `10–22 px` **4f** scrolling plasma column + additive core + `32×32` **4f** molten contact weld; `wpn_seeker` **2f** missile thrusters + **4f** textured smoke-puff sprites (replacing white squares).
- **Explosions (`L5` + Additive Core Flash)**:
  - **Small**: `24×24` logical, **8f** (`2t/f` = `16t`). **Medium**: `44×44`, **10f** (`2–3t/f` = `24t`). **Large**: Native `72×72` (never 2×-upscaled `32×32`), **12–14f** (`3t/f` = `36–42t`) with flat-shaded Toaplan/*Metal Slug* color blocks (white core → yellow/orange billow → crimson/charcoal rolling smoke break-up) + **3f** additive core bloom.
  - **Boss Implosion**: Native `128×128` **16f** bloom + `20–24` staggered mixed-size blasts + radial flying turret debris with smoke trails + burning split hulk.
- **Bomb Spectacle**: Standard bomb = **24f (`72t`)** Fire Shark firestorm—rolling wall of `6–10` overlapping `72×72` animated fireballs (or flaming shark wave) sweeping upward + actually rendered `fx_bomb_ring` with additive glow + radial embers + ground scorch.
- **Enemy Bullets (`L6`) — Keeping Readability Without Neutering Weapons**:
  - Preserve strict `L6` top priority, unlit/unfiltered path, and exclusive magenta (`H 285°–335°`) + `#FFFFFF` core.
  - **Under-Bullet Dark Knock-Out Halo**: Bake a soft dark radial drop-halo (`#100218`, `0.65α`, `2–3` logical px beyond the `1.5 px` solid outline) beneath every `L6` bullet. Bullets pop cleanly over 100%-opaque white-hot flames and explosions.
  - **4-frame Bullet Animation**: Core strobe + rotating rim petals (`orb` `10×10`, `med` `13×13`, `diamond` `12×12`, `needle` `8×16` logical).
- **Aftermath, Pickups & Motion**: **4f** animated fire (`12×14`) + **4f** pixel-art smoke puffs on fresh craters, husks, destroyed boss sockets (`180–360t`), and damaged enemies (`<50%` smoke / `<25%` fire). **6f** spinning gold medals (`14×14`) + collection sparkle burst; **4f** pulsing power/bomb badges; **3f** enemy props/rotors; darker cast shadows (`0.58α`); slide-in + metallic bevel/scanline sweep on Arcade Banners.

### 2.2 Arcade "Impact Checklist" (Sign-Off Bar; Accessibility-Aware)

| Event | Hit-Stop | Flash | Shake Trauma | Debris / Sparks | Shockwave | Lingering Fire / Smoke |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Shot Hit** | `0t` | `3t` sil (`100%` f0) | `0` | `3–6` streak sparks + `4f` additive corona | — | — |
| **Small Kill** | `0t` | `1t` core bloom | `0.06` | `6–8` streaks + `1–2` shards | — | `12t` pixel smoke wisp |
| **Med/Heavy Kill** | `2t` (heavy) | `2t` local additive | `0.20–0.38` | `12–18` streaks + `3–5` steel plates | `10t` ring (`r=28–42`) | Crater/husk + **4f fire + smoke** (`240t`) |
| **Boss Part Break** | `4t` | `3t` local (`≤0.22` scr) | `0.42` | `20` streaks + `6` turret chunks | `16t` double (`r=54`) | Permanent **4f socket fire + smoke** |
| **Boss Death** | `8t` + `6t` impl | `18t` (`≤0.55`, `0.15` RF) | `0.75` (`≤9px`) | `40+` streaks + `12` smoking plates | Dual `r=90`/`150` | Burning split hulk (`4f` fires) |
| **Bomb** | `4t` | `16t` (`≤0.55`, `0.15` RF) | `0.65` | `30` embers + cancel sparkles | `fx_bomb_ring` + fireball wall | Ground scorch + `90t` embers |

---

## 3. Prioritised Recommendations

### P0 — Core Visual Punch
1. **Relax L4 Caps + Under-Bullet Dark Halos & 4f Bullets (Effort: M)** — Raise `PLAYER_FIRE_GROUP_ALPHA` `0.92`/`0.68`, coverage `35%→50%`, add opacity slider, bake dark halos + 4f anims on `L6`. *Files*: [palette.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/palette.ts), [renderer.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts), [terrainAndFx.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/terrainAndFx.ts). *Rewrite*: [readability.test.ts:198–219,364,531–703,819,2141](file:///home/ahirice/Documents/git/fire-sharker/tests/render/readability.test.ts#L198-L219) (replace fixed `0.70/0.40`/`35%`/`normal`-only gates with local-contrast checks + `50%` cap).
2. **Activate Core Emissive / Additive Glow Pass (Effort: M)** — Pack weapon cores, muzzles, explosion f0–2, coronas, and afterburners into a `512×512` Core emissive page (`+1 MB`), drawn `blendMode: 'add'`; move player muzzles out of dimmed L4 RT. *Files*: [atlas.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/atlas.ts), [renderer.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts). *Budgets*: Sprite VRAM `10→20 MB`, total `22→48 MB` (`tests/e2e/v06.spec.ts`, `tests/render/*.test.ts`).
3. **Rebuild All 5 Weapon Sets (Effort: L)** — Remove `alpha=0` skull/barcode cutouts; widen `wpn_flamer` (8f ribbons, 4f crowns), warm `wpn_flame` (6f), thicken `wpn_spread` (2–3f), solidify `wpn_beam` (4f + weld), add textured `wpn_seeker` smoke. *Files*: [weapons.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/weapons.ts), [palette.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/palette.ts), [vfx.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/vfx.ts). *Tests*: drop `<=16×26` flame cap at [readability.test.ts:787](file:///home/ahirice/Documents/git/fire-sharker/tests/render/readability.test.ts#L787).
4. **Native Multi-Stage Explosions (8/10/12/16f) & Fire Shark Bomb (Effort: L)** — Author native `24`/`44`/`72`/`128` logical sheets (no 2× upscale, bold flat ramps) and replace the 2-circle vector bomb with a sweeping fireball wave + `fx_bomb_ring`. *Files*: [terrainAndFx.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/terrainAndFx.ts), [vfx.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/vfx.ts), [renderer.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts).

### P1 — Kinesthetics & Living Battlefield
5. **Combat Hit-Stop, Streak Sparks & Boss Part-Break Payoff (Effort: M)** — Add deterministic `world.hitStopTicks` (`2t` heavy, `4t` part/bomb, `8t+6t` boss death — *gameplay-adjacent*: freezes sim identically for replays), `MAX_SHAKE_PX` `6→9`, streak sparks, and turret debris + shockwaves on part breaks. *Files*: [combat.ts](file:///home/ahirice/Documents/git/fire-sharker/src/sim/systems/combat.ts), [vfx.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/vfx.ts), [livingWorld.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/livingWorld.ts), [renderer.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts).
6. **Animated Wreck Fires, Pixel Smoke & Damaged-Enemy Trails (Effort: M)** — Replace `Graphics.circle()` smoke & enemy muzzles with 4f pixel smoke + 3f muzzle bursts; add 4f fire on craters/husks/boss sockets and `<50%`/`<25%` HP trails on enemies. *Files*: [terrainAndFx.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/sprites/bakery/terrainAndFx.ts), [livingWorld.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/livingWorld.ts), [renderer.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts). *Relax*: `HUSK_SMOKE_MAX_ALPHA` & `NAPALM_MAX_ALPHA` `0.40→0.60`.

### P2 — Polish
7. **Animated Pickups, Enemy Props, Deeper Shadows & Banner Motion (Effort: S/M)** — 6f spinning medals + collect bursts, 4f badges, 3f enemy props/rotors, `AIR_SHADOW_ALPHA` `0.42→0.58`, slide-in + bevel/scanline shine on [arcadeBanners.ts](file:///home/ahirice/Documents/git/fire-sharker/src/render/arcadeBanners.ts) / [renderer.ts:5521](file:///home/ahirice/Documents/git/fire-sharker/src/render/renderer.ts#L5521) & [bossVisualsClassic/](file:///home/ahirice/Documents/git/fire-sharker/src/render/bossVisualsClassic).

---

## 4. Risks & Open Questions for the Owner

1. **Co-op Weapon Opacity**: Raising 2P L4 alpha to `0.68` (+ additive cores) dramatically boosts juice while under-bullet halos preserve readability, but two Lv6 Flamers will be busier. Approve adding a user **Player Fire Opacity** slider (`50–100%`)?
2. **Dual Flame Weapon Identity**: Should `wpn_flame` (Shark Torch) pivot from desaturated oxy-cobalt blue (`v02-combat-flame-lv6.png`) to **white-hot solar-gold/amber**, or should warm 1989 `wpn_flamer` become the Core campaign's default starter flame?
3. **Combat Hit-Stop & Replay Hashes**: Adding `2–8t` hit-stop on heavy kills, part breaks, and boss deaths stays 100% deterministic but shifts golden replay hashes and sortie tick totals. Is updating replay fixtures approved?
4. **New VRAM Budget Ceiling**: Native 8–16f explosions, 4f bullets, 6f medals, and a real Core emissive atlas add ~`+8–14 MB` GPU memory. Should test ceilings move from `10/22 MB` to `24/48 MB` (or `32/64 MB`)?
