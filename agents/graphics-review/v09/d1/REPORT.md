# v0.9 d1: Prism Lancer (PL-7, `wpn_beam`) Core diagnosis

Branch `v09/d1o-lancer-diagnosis` on `v09/balance` (`38258d9`). This is a measurement-only task: no file under
`src/` or `tests/` is changed in the commit. Every candidate is a test-side registry copy (`lib.ts`, `CF=` grammar).
The bot probe is a prototype patch that lives in the experiment process (`botfix.ts`, `BOTFIX=1`).

All runs use Threat 0, solo, a continuous campaign, the `average` human bot (`tests/sim/bots/humanBots.ts`) and seeds
`101·k`. "Hits/min" means shatters + deaths per pre-boss stage minute, which is b1's definition. Boss seconds are
engaged `world.boss.elapsedTicks / 60` over fights that ended.

## 0. Headlines

- **Most of Lancer's extra S1 damage taken comes from the bot, not the weapon.**
  - The bot's stage target picker scores `|dy|` (absolute) and gives a ×0.7 bonus to anything in the lower half of
    the screen. It therefore locks onto ground units that have already scrolled **level with or past the ship**.
  - It then hovers over them laterally. No forward weapon can reach them there, and they fire point-blank upward.
  - In S1, 34 of Lancer's 42 bullet hits (81 %) came from a shooter that was level with or below the ship
    (`dy ≤ 8 px`) when it fired. 27 of those 34 were the bot's own locked target.
  - That "passed shooter" rate is **0.75 hits/min for Lancer**, against 0.32 Torch, 0.35 Shrike, 0.08 Wasp and
    0.63 Fire Shark. Every other kind of hit is at par: 0.18/min, against 0.06–0.28 for the others.
- **With the bot's target rule fixed** (never pick or keep a target that is less than 16 px above the ship;
  `botfix.ts`):
  - Lancer S1 stage hits/min drop 0.93 → 0.27, where the other planes are at 0.15–0.43.
  - **Core clear on 72 seeds: Lancer 85 %, Torch 88 %, Wasp 90 %, Shrike 68 %.** Lancer is at par.
- **b1's 33–42 % was partly seed luck.** On 72 seeds with the shipped bot, Lancer clears **56 %**, against Torch 65 %,
  Shrike 50 % and Wasp 85 %. Seeds k = 1..24 gave Lancer 10/24 and Torch 18/24. Seeds k = 25..72 give 30/48 and 29/48.
- **The narrow lane does cost something, but only in combination with that bot rule.**
  - Per minute spent locked on a target level with or below the ship, the narrow planes take 2–3× the hits: Lancer
    6.0/min, Fire Shark 6.5, Shrike 3.0, Torch 2.3.
  - Lancer's beam is spawned at the nose, 8–12 px wide at Lv 1–3. It clears nothing beside or level with the ship
    while the bot camps there.
  - The time spent in that state is the same as for the other planes (Lancer 10 % of S1, Torch 13 %, Shrike 10 %).
- **Offence and "accumulation" are normal in the bot.**
  - S1 kill % is 78 (others 74–88). On-screen life per unit is 2.1 s (others 1.8–2.4).
  - Visible enemies 3.5 and enemy bullets on screen 5.4 are the lowest or near-lowest of the five planes.
  - The player's "enemies are hard to kill → accumulation" report is **not reproduced** by the bot. The bot reads lanes
    exactly (±8 px drift), which a human does not.
- **Best single weapon-side change: wider core hit radius at Lv 1–3 only** (`coreR13`, 1024/1152/1536 →
  2048/2304/3072 Fx).
  - Shipped bot: Core **68 % (49/72)**, S1 0.58 hits/min, 2.67 lives at S2, boss fights unchanged, Classic 11/12.
  - Under the fixed bot it overshoots to **97 %** (best of all planes). Even the mildest +2 px variant reaches 96 %
    there.
  - My recommendation is to **fix the bot first** (§4). With the fixed bot Lancer needs no change.

## 1. Why Lancer gets hit more (Q1)

### 1.1 Instrumented S1/S2 runs (`diag.exp.ts`, 24 seeds k = 1..24, shipped bot)

`data/diag_base.jsonl`; full tables in `data/diag_tables.md`.

| plane | S1 hits/min | S2 hits/min | S1 deaths (incl. boss) | lateral travel px/s | mean \|dx\| to target | under target (≤ 10 px) % | visible enemies | enemy bullets on screen | bullets < 72 px | S1 kill % | S1 on-screen s / unit | S1 enemy bullets fired / min | S1 leaks / min |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Lancer** | **0.93** | 1.26 | **25** | 79.6 | 32.9 | 34 | 3.52 | 5.4 | 1.37 | 78.4 | 2.08 | 150 | 22.0 |
| Torch | 0.39 | 1.40 | 2 | 67.8 | 35.5 | 32 | 3.86 | 6.1 | 1.62 | 74.2 | 2.34 | 166 | 25.5 |
| Shrike | 0.63 | 0.99 | 21 | 76.5 | 30.3 | 39 | 3.93 | 6.2 | 1.61 | 75.7 | 2.37 | 175 | 24.2 |
| Wasp | 0.23 | 1.11 | 6 | 64.2 | 25.4 | 50 | 3.52 | 6.3 | 1.66 | 88.4 | 1.84 | 166 | 13.3 |
| Fire Shark | 0.75 | 1.54 | 44 | 69.5 | 29.7 | 39 | 3.71 | 5.7 | 1.47 | 77.2 | 2.30 | 160 | 22.0 |

- **Lancer is not "under its target" more than the others.** Its time share is 34 %, against 32–50 %. The bot sits
  under its target for every plane.
- **Lancer travels the most:** 80 px/s, against 64–77.
- **Pressure on Lancer is the lowest, not the highest:** fewest enemy bullets on screen and fewest fired per minute.
- **Per enemy type, time from visible to kill is the same as the others** (S1, seconds):

  | enemy | Lancer | Torch | Shrike | Fire Shark |
  |---|---:|---:|---:|---:|
  | scout | 1.0 | 1.1 | 1.3 | 1.2 |
  | light tank | 2.7 | 2.6 | 2.6 | 2.9 |
  | heavy tank | 2.8 | 2.7 | 3.0 | 3.1 |
  | AA turret | 2.9 | 2.9 | 3.0 | 2.9 |

  Wasp is faster on ground targets (2.1–2.5 s).

**What hits it** (pre-boss stage hits, S1):

| plane | hits | aimed bullet (< 6° off line at fire) | source = locked target | \|dx\| to target ≤ 12 px at the hit | source within 16 px laterally at fire | dodging at the hit | top sources |
|---|---:|---:|---:|---:|---:|---:|---|
| Lancer | 42 | 50 % | 69 % | **88 %** (median 5 px) | 83 % | 64 % | AA turret 19, light tank 7, shutter bunker 7, heavy landship 4 |
| Torch | 18 | 83 % | 83 % | 53 % | 72 % | 44 % | light tank 5, AA turret 5, bunker 3, scout 3 |
| Shrike | 29 | 54 % | 61 % | 44 % | 75 % | 48 % | bunker 8, AA turret 7, light tank 4 |
| Wasp | 9 | 50 % | 50 % | 57 % | 25 % | 78 % | (spread) |
| Fire Shark | 35 | 66 % | 69 % | 71 % | 69 % | 51 % | light tank 9, AA turret 9, scout 5 |

How to read this table:

- **Every hit is a bullet.** No hit came from a body or a hazard.
- **Nearly every source is an `aimed` enemy.** The "< 6°" column under-counts aimed fire: the AA turret fires a 2-way
  `aimed` bracket at ±5.6°, so its bullets read as 6°.
- **The source's height at fire decides it** (`data/diag_passed_shooter.md`). In this table, "level / below" means the
  source was at `dy ≤ 8 px` when it fired.

| plane | S1 bullet hits | source level / below at fire | of which source = locked target | passed-shooter hits / min | other hits / min |
|---|---:|---:|---:|---:|---:|
| **Lancer** | 42 | **34 (81 %)** | 27 | **0.75** | 0.18 |
| Torch | 18 | 15 | 14 | 0.32 | 0.06 |
| Shrike | 28 | 16 | 14 | 0.35 | 0.28 |
| Wasp | 8 | 3 | 1 | 0.08 | 0.15 |
| Fire Shark | 35 | 29 | 24 | 0.63 | 0.13 |

In S2 the share is about 50 % for every plane. The other S2 hits are mostly from destroyers and carrier aces. There,
Lancer's 1.26/min sits inside the 0.99–1.54 range of the others.

**Trace** (`trace.exp.ts`, seed 101, S1 t = 530–565, Lv 1):

1. The bot is locked on an infantry squad at y = 324 px, with the ship at y = 277.
2. It switches to a light tank that has slid to y = 296, also below the ship, with 8 HP left.
3. The tank fires straight up from 20 px below (vy −2.1 px/t). The ship shatters at t = 565.

The bot never perceives bullets younger than 11 ticks (`bulletReactionTicks`), so it cannot dodge a point-blank shot.

### 1.2 Counterfactual decomposition (S1 / S2 stage hits/min, Lancer, 24 seeds)

| probe | S1 | S2 | reading |
|---|---:|---:|---|
| shipped | 0.93 | 1.26 | |
| Torch chassis on Lancer (hitbox 576, speed 608, Torch hull) | 1.05 | 1.25 | not the chassis |
| Torch hull bounds only | 0.90 | 1.65 | not the narrower hull clamp |
| bot: perfect aim (no drift / overshoot, 2 px deadzone) | 0.67 | 1.09 | Shrike 0.63 → 0.50, Torch 0.39 → 0.43: a small narrow-lane aim artefact |
| **bot: target rule fixed (`BOTFIX=1`)** | **0.27** | **0.66** | Torch 0.28 / 0.91, Shrike 0.43 / 0.91, Wasp 0.15 / 0.75, Fire Shark 0.30 / 0.84 |
| weapon ×1.3 damage at Lv 1–3 | 0.48 | 0.90 | faster kills before units pass the ship |
| Lv 1–3 core radius ×2 (`coreR13`) | 0.66 | 1.13 | wider lane catches units beside the lane |

### 1.3 Campaign effect of the bot rule (Core `average`, 72 seeds k = 1..72)

| plane | shipped bot clear | `BOTFIX=1` clear | shipped S1 / S2 hits/min | `BOTFIX` S1 / S2 hits/min | shipped lives @S2 | `BOTFIX` lives @S2 | boss mean s |
|---|---:|---:|---|---|---:|---:|---:|
| **Prism Lancer** | 40/72 (56 %) | **61/72 (85 %)** | 0.77 / 1.08 | 0.39 / 0.67 | 2.25 | 2.54 | 49 |
| Torch Bulwark | 47/72 (65 %) | 63/72 (88 %) | 0.54 / 1.47 | 0.34 / 0.87 | 2.70 | 2.75 | 61 |
| Cyan Shrike | 36/72 (50 %) | 49/72 (68 %) | 0.68 / 1.20 | 0.42 / 0.99 | 2.33 | 2.63 | 71 |
| Volt Wasp | 61/72 (85 %) | 65/72 (90 %) | 0.28 / 0.98 | 0.22 / 0.85 | 2.85 | 2.88 | 30 |

With `BOTFIX=1`, the Lv 1–3 width candidates overshoot: Lancer + `coreRp2L13` clears 69/72 (96 %) and Lancer +
`coreR13` 70/72 (97 %) (`data/botfix_table.md`).

Fire Shark was not re-run on 72 seeds (it is being changed on another branch). On seeds k = 1..24 it goes from 4/24
to 13/24 with `BOTFIX`, the largest gain after Lancer: the other narrow plane.

### 1.4 How much is bot artefact?

**My estimate is that about 80 % of the gap is bot artefact.**

- **S1 hits/min excess over Torch:** 0.23 with the shipped bot, 0.05 with `BOTFIX`.
- **Clear gap to Torch:** 9 pp with the shipped bot, 3 pp with `BOTFIX`. To Wasp: 29 pp → 5 pp.

The artefact is specific:

- A human does not steer to hover over a tank that has already slid behind the ship.
- The bot does, because `selectStageTarget` scores `|dy|` and boosts the lower half of the screen.
- The lock-reconsider rule (line 1060) only lets go once the target is within 40 px of the bottom edge.

The remaining real part is in two places:

- **Narrow lane (real).** Lancer at Lv 1–3 kills only what is in an 8–12 px lane. Units beside the lane reach the
  ship's line alive more often. A human who drifts after a target does meet this.
- **Aim (small).** Perfect aim helps Lancer 28 % against Shrike 21 % and Torch −10 %.

The player's "accumulation" complaint is not reproduced by the bot. A human hits a narrow lane less reliably than
the bot's ±8 px drift does. I did not measure that: there is no human data.

## 2. Damage profile (Q2, m2 bench method, `bench.exp.ts`, bare tier, `data/bench_base.jsonl`)

Delivered HP/s on a 1e9-HP scout dummy, 120 px ahead (or 200 px) and dx px to the side:

- **MOV**: the target sweeps 40↔230 px at 2 px/t and the pilot stays static.
- **MOVT**: the pilot tracks the target's x.

| plane | Lv | table | dx 0 | dx 10 | dx 20 | dx 40 | gap 200 dx 0 | gap 200 dx 20 | MOV | MOVT |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Lancer | 1 | 176 | 176 | 176 | **0** | 0 | 176 | 0 | 26 | 12 |
| Lancer | 2 | 280 | 280 | 140 | **0** | 0 | 280 | 0 | 42 | 27 |
| Lancer | 3 | 400 | 260 | 330 | 70 | 0 | 260 | 70 | 62 | 93 |
| Lancer | 4 | 550 | 350 | 450 | 100 | 0 | 350 | 100 | 91 | 131 |
| Lancer | 6 | 980 | 570 | 720 | 205 | **0** | 570 | 205 | 172 | 251 |
| Torch | 1 | 200 | 197 | 197 | 0 | 0 | 0 | 0 | 36 | 20 |
| Torch | 2 | 320 | 312 | 236 | 77 | 0 | 131 | 65 | 56 | 29 |
| Torch | 3 | 456 | 330 | 300 | 294 | 0 | 267 | 243 | 84 | 83 |
| Shrike | 1 | 200 | 70 | 134 | 65 | 0 | 65 | 60 | 26 | 14 |
| Shrike | 2 | 322 | 197 | 132 | 127 | 0 | 63 | 60 | 46 | 68 |
| Shrike | 3 | 492 | 253 | 127 | 122 | 59 | 120 | 58 | 71 | 117 |
| Wasp | 1–3 | 126–288 | full at every dx and in motion | | | | | | | |
| Fire Shark | 1 | 190 | 117 | 121 | 12 | 21 | 114 | 0 | 27 | 25 |
| Fire Shark | 3 | 440 | 228 | 239 | 145 | 60 | 220 | 110 | 63 | 64 |

The full Lv 1–6 grid for all planes is in `data/bench_base.jsonl`.

**Reading:**

- **Width at Lv 1–2 and no side coverage are what differ:**
  - zero damage from dx = 20 px at Lv 1–2;
  - zero damage at dx = 40 px at every level;
  - no off-axis lane at all until Lv 3 (rails at ±13 px).
- **Damage, reach and cadence are not the problem:**
  - centre DPS is mid-pack, and the best at Lv 2;
  - reach is full screen (unlike Torch, which is 0 at 200 px at Lv 1);
  - cadence is 20 volleys/s.
- **Moving targets:** at Lv 1–2 Lancer is the worst tracker (MOVT 12 / 27). A 14 px/t beam needs 11 ticks to reach a
  target 150 px ahead, which has moved 22 px meanwhile, against an effective hit half-width of about 12 px. A 22 px/t
  beam (`speed22`) raises MOVT to 176 / 147, but campaign play barely moved (§3).
- **Piercing is already there.** The core has pierce 99. `lingerTicks` exists in the content type but **is not read by
  the sim** (`grep lingerTicks src/sim` is empty). "Damage linger" therefore cannot be measured as a parameter change.

## 3. Candidates (Q3, counterfactual, not applied)

Core `average`:

- 72 seeds (k = 1..72) where stated, otherwise 24 (k = 1..24).
- "Core clear k=1..24" is the same 24 seeds as b1.

Classic `average`: 12 seeds (`DEFAULT_SEEDS_12`). Diag S1/S2 = the instrumented runner on 24 seeds. Boss seconds are
S1..S6 means over ended fights. Generated by `python3 -I cand_table.py <labels>`.

| candidate | Core clear (all seeds) | Core clear k=1..24 | S1 hits/min | S2 hits/min | lives @S2 | kill % S1/S2/all | boss s S1..S6 | boss mean | Classic clear | diag S1/S2 stage hits/min |
|---|---:|---:|---:|---:|---:|---|---|---:|---:|---|
| base | 40/72 (56%) | 10/24 | 0.77 | 1.08 | 2.25 | 77.4/77.1/78.7 | 49/40/39/49/68/50 | 49.2 | 11/12 | 0.93/1.26 |
| bombs2 | 48/72 (67%) | 18/24 | 0.68 | 1.24 | 2.52 | 79.5/78.6/79.3 | 48/39/39/49/67/48 | 48.4 | 9/12 | 0.60/1.22 |
| coreRp2L13 | 44/72 (61%) | 13/24 | 0.61 | 1.05 | 2.62 | 79.3/79.8/79.2 | 47/39/39/49/67/49 | 48.6 | 10/12 | 0.69/1.11 |
| coreR13 | 49/72 (68%) | 13/24 | 0.58 | 0.95 | 2.67 | 83.1/81.3/80.3 | 46/39/40/49/67/49 | 48.2 | 11/12 | 0.66/1.13 |
| coreRp2 | 45/72 (62%) | 12/24 | 0.61 | 1.14 | 2.62 | 79.3/80.8/80.4 | 47/39/38/47/73/47 | 48.5 | 10/12 | 0.69/1.19 |
| coreRmid | 57/72 (79%) | 19/24 | 0.61 | 1.01 | 2.51 | 79.9/80.5/81.6 | 46/38/37/46/75/45 | 47.9 | 11/12 | 0.81/1.10 |
| coreRp4 | 58/72 (81%) | 19/24 | 0.55 | 0.84 | 2.65 | 82.0/82.9/82.4 | 45/37/37/45/75/44 | 47.2 | 10/12 | 0.52/0.91 |
| coreRall | 61/72 (85%) | 20/24 | 0.58 | 0.92 | 2.67 | 83.1/85.0/84.1 | 46/38/38/47/74/44 | 47.6 | 12/12 | 0.66/1.03 |
| refr13 | 15/24 (62%) | 15/24 | 0.53 | 1.27 | 2.67 | 78.1/77.3/78.4 | 48/38/41/49/64/49 | 48.1 | 7/12 | 0.53/1.30 |
| refr13w | 9/24 (38%) | 9/24 | 0.81 | 1.16 | 2.18 | 77.6/76.5/77.3 | 50/40/39/50/66/49 | 48.9 | 10/12 | 0.86/1.16 |
| dmg13 | 57/72 (79%) | 22/24 | 0.54 | 0.91 | 2.75 | 83.4/82.5/80.5 | 37/38/37/48/68/49 | 46.2 | 8/12 | 0.48/0.90 |
| speed22 | 15/24 (62%) | 15/24 | 0.82 | 1.26 | 2.21 | 78.2/81.6/79.5 | 46/37/37/45/55/45 | 44.1 | 10/12 | 0.82/1.26 |

Reference planes, 72 seeds, shipped bot (`python3 -I others_table.py`):

| plane | Core clear 72 | S1 hits/min | S2 hits/min | lives @S2 | kill % all | boss s S1..S6 | boss mean |
|---|---:|---:|---:|---:|---:|---|---:|
| Prism Lancer | 40/72 (56%) | 0.77 | 1.08 | 2.25 | 78.7 | 49/40/39/49/68/50 | 49.2 |
| Torch Bulwark | 47/72 (65%) | 0.54 | 1.47 | 2.70 | 78.7 | 57/55/50/62/80/63 | 61.2 |
| Cyan Shrike | 36/72 (50%) | 0.68 | 1.20 | 2.33 | 75.3 | 69/72/57/63/79/86 | 70.7 |
| Volt Wasp | 61/72 (85%) | 0.28 | 0.98 | 2.85 | 84.2 | 36/33/25/27/33/27 | 30.0 |

Candidate definitions (`lib.ts`; each is a single parameter family):

| label | change |
|---|---|
| `bombs2` | `weaponPlanes.wpn_beam.startBombs` 1 → 2 (b1's band-aid) |
| `coreRp2L13` | core `hitboxRadiusFx` Lv 1–3: 1024 / 1152 / 1536 → 1536 / 1664 / 2048 (+2 px); Lv 4–6 unchanged |
| `coreR13` | core `hitboxRadiusFx` Lv 1–3: → 2048 / 2304 / 3072 (×2); Lv 4–6 unchanged |
| `coreRp2` | core radius +2 px at every level: 1536 / 1664 / 2048 / 2304 / 2560 / 2816 |
| `coreRmid` | core radius ×1.5 at every level: 1536 / 1728 / 2304 / 2688 / 3072 / 3456 |
| `coreRp4` | core radius +4 px at every level: 2048 / 2176 / 2560 / 2816 / 3072 / 3328 |
| `coreRall` | core radius ≈ ×2 at every level: 2048 / 2304 / 3072 / 3328 / 3584 / 3840 |
| `refr13` | Lv 1–2: a ±7° refraction pair (2.5 px radius, pierce 2), 130 / 105 sub-HP per lane taken out of the core (emitted DPS unchanged) |
| `refr13w` | same at ±11° |
| `dmg13` | ×1.3 damage at Lv 1–3 (emitted 176 / 280 / 400 → 229 / 364 / 520) |
| `speed22` | beam speed 14 → 22 px/t at every level (range unchanged) |

**Notes:**

- **Width works; refraction does not reliably.**
  - Every core-width variant lowers S1/S2 hits and raises lives at S2, with boss fights unchanged (±2 s on the mean).
  - The ±7° refraction pair helps S1 (0.53) but not S2. Classic falls to 7/12.
  - The wider ±11° pair does nothing (the side lanes diverge too fast to hit anything).
- **`dmg13` works on stages but breaks boss parity:** the S1 Colossus goes 49 → 37 s, which ties Wasp as the
  fastest. Classic falls to 8/12.
- **`speed22` fixes the bench tracking number, not the campaign:** S1 0.82 hits/min. It is also the fastest boss
  killer among the Lancer variants.
- **`bombs2` is 67 % on 72 seeds (not 75 %), and it does not reduce hits:** S1 0.68. It only adds a save. Classic
  falls to 9/12.
- **Width at Lv 4–6 matters on stages too.** `coreRall` gives 85 % against `coreR13` at 68 %, because S2 is played at
  Lv ≈ 4. But it overshoots (it ties Wasp) and breaks the 38 px Lv 6 width budget.

## 4. Recommendation (Q4)

**First, and above any weapon change: fix the human bot's stage target rule.** This is test-side, in
`tests/sim/bots/humanBots.ts`:

- In `selectStageTarget` (lines 620–643), skip enemies with `e.y > p.y - 16 px`.
- In the lock check (`findEnemyByUid`, lines 597–606, or the reconsider rule at line 1060), drop a non-boss lock once
  its target slides below that line.

Results (§1.3) and the costs to weigh:

- **Effect:** Lancer is at par (85 % vs Torch 88 % / Wasp 90 %) without touching the weapon.
- **It moves other planes too:** Shrike 50 → 68 %, Fire Shark 4/24 → 13/24.
- **Gates:** the opt-in human-balance gates and b1's Classic numbers would need a re-measure on the corrected bot.
- **Scope:** I did not change the bot; that is the owner's call.

**If a weapon-side change is wanted anyway, on the shipped bot: widen the Lv 1–3 core only.**

**Change:** `src/content/weapons.ts`, `wpn_beam` core lanes (`shotClass: 1`) only.

| Lv | file line | `hitboxRadiusFx` now | proposed | hit diameter |
|---|---|---:|---:|---|
| 1 | line 20 | 1,024 | **2,048** | 8 → 16 px |
| 2 | lines 27–28 (both twin cores) | 1,152 | **2,304** | 9 → 18 px each |
| 3 | line 35 (core only; rails unchanged) | 1,536 | **3,072** | 12 → 24 px |
| 4–6 | — | unchanged | unchanged | |

Damage, cadence, speed, range, rails, wings, chassis and bombs are all unchanged, and so is emitted DPS.

| measure (shipped bot, Core `average`) | base | `coreR13` |
|---|---:|---:|
| Core clear (72 seeds) | 56 % | **68 % (49/72)** |
| Core clear on b1's seeds k = 1..24 | 10/24 | 13/24 |
| S1 / S2 stage hits/min | 0.77 / 1.08 | **0.58 / 0.95** |
| lives on S2 arrival | 2.25 | **2.67** |
| wave kill % | 78.7 | **80.3** |
| boss fights S1..S6 (s) | 49 / 40 / 39 / 49 / 68 / 50 | 46 / 39 / 40 / 49 / 67 / 49 |
| Classic (12 seeds) | 11/12 | 11/12 |

- **Hits and lives:** S1 hits now sit between Torch (0.54) and Shrike (0.68). Lives at S2 match Torch (2.70).
- **Boss parity:** unchanged (mean 48.2 vs 49.2 s). Lancer stays second behind Wasp (30 s), well ahead of Torch
  (61 s). Boss parts are wider than any core, so the radius barely changes boss damage.
- **Identity kept:**
  - zero damage at dx ≥ 20 px at Lv 1 (the bench hit tolerance grows from about ±12 to ±16 px);
  - zero damage at dx = 40 px at every level;
  - no new lanes;
  - Lv 3–6 still fit the 38 px volley budget.

**What it costs:**

- **It overshoots if the bot is fixed.** With `BOTFIX=1`, Lancer + `coreR13` clears **97 %** (70/72), above every
  plane. Even the minimal `coreRp2L13` (+2 px at Lv 1–3) gives 96 %. **Apply it only if the bot rule stays as
  shipped.** If the bot is fixed, apply nothing.
- **Art:** the drawn core must widen to match the damage. The m2 rule is "what is drawn is where damage lands".
  - Lv 1 sprite 6 → about 16 px, Lv 2 twin cores 7 → about 18 px each, Lv 3 core 12 → about 24 px.
  - At Lv 2 the twin cores at ±5 px become one 28 px band. That is an art and identity call.
- **Test pins that move** (vitest run with the change applied temporarily, then reverted;
  `data/suite_coreR13.txt`, 4 failed / 2,975 passed):
  1. `tests/content/budgets.test.ts:403`: the `coreRadiusFx` pin becomes `[2048, 2304, 3072, 1792, 2048, 2304]`.
  2. `tests/sim/v07Freeze.test.ts:50`: CONTENT_HASH.
  3. `tests/sim/determinism.test.ts:480`: golden sector hashes.
  4. `tests/sim/determinism.test.ts:497`: golden Classic stage hashes.

  The last three are a re-freeze. No behavioural gate failed. Opt-in `HUMAN_BALANCE_GATES` were not run.
- **Smaller alternative:** `coreRp2L13` (+2 px radius at Lv 1–3: 1,536 / 1,664 / 2,048).
  - Core 61 % (44/72), S1 0.61 hits/min, lives at S2 2.62, boss unchanged, Classic 10/12.
  - It is inside the band, but its clear gain over base (+4 of 72 runs) is within noise. `coreR13`'s +9 is about
    1.5σ.

**Bombs:** `startBombs` 2 gives a similar clear rate (67 %) but leaves the hit rate alone. It also stacks badly with a
bot fix. I would not use it.

## 5. Not measured

- Real humans. The bot's lane-reading is exact apart from ±8 px drift, so the "accumulation" report is unverified.
- `novice` / `skilled` presets, Threat 1–5, and 2P co-op.
- Opt-in `HUMAN_BALANCE_GATES` and Playwright with the recommended change. I ran only the plain vitest suite with it
  applied temporarily (§4).
- Rendering:
  - no art was made for wider Lv 1–3 cores;
  - the Lv 2 twin cores at ±5 px with a 9 px radius would merge into one 28 px damage band. Whether that still reads
    as "twin lances" is an art call.
- `lingerTicks` as a mechanic. The sim does not implement it.
- Fire Shark on 72 seeds (another branch is changing it).
- Overhaul-specific interactions: Shock-Rail's +2 px stacks on a wider core. I did not isolate it; campaign runs
  include the bot's overhaul picks.
- Boss-only bench (Boss Practice). Boss seconds come from campaign fights only.

## Reproduce (repo root)

- **Instrumented S1/S2:**
  - `agents/graphics-review/v09/d1/run.sh <label> diag "<weapons>" [shards]` → `data/<label>.jsonl`
  - env: `CF`, `PLANE_OVERRIDE`, `BOT`, `BOTFIX=1`, `SEEDS`, `MAXSEC`
  - summarise with `python3 -I analyze_diag.py data/<label>.jsonl`
- **Campaign:** `CAMPAIGN=core|classic PRESET=average agents/graphics-review/v09/d1/run.sh <label> campaign
  "<weapons>" [shards]`. This is b1's `campaign.exp.ts` with the d1 registry. Summarise with `b1/summarize.py`.
- **Candidates:**
  - `agents/graphics-review/v09/d1/cands.sh "<label>|<CF>" ...` (Core 24, Classic 12, diag 24);
  - extension seeds k = 25..72 go to `data/cand_core48_<label>.jsonl`;
  - tables: `cand_table.py`, `others_table.py`, `botfix_table.py`.
- **Bench:** `WEAPONS=… CF=… TAG=… EXP_OUT=<abs> EXP_FILE=bench pnpm exec vitest run -c
  agents/graphics-review/v09/d1/vitest.d1.config.ts`.
- **Data labels:**

  | label | contents |
  |---|---|
  | `diag_base` / `diag_botfix` | 5 planes × 24 seeds |
  | `dx_*` | §1.2 probes |
  | `core_base` / `core48_others` | shipped-bot campaigns |
  | `core_botfix` / `core48_botfix` | fixed-bot campaigns |
  | `cand_*` | candidates |
  | `bench_*` | bench |
  | `suite_coreR13.txt` | vitest with `coreR13` applied temporarily |
