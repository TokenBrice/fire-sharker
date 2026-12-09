# Wave 12 diag — Core S1 opening "hard to kill at Lv1" (CORE_S1_TTK)

Diagnosis only; no source changed. Evidence: `evidence/` (harness `opening.exp.ts`, bench `ttk.exp.ts`, summarisers `agg.py` / `summarize.py` / `events.py`, gzipped run logs and tables in `evidence/out/`). Re-run: `EXP_FILE=opening EXP_OUT=$PWD/<out>.jsonl [EXP_ROOT=<v0.7 checkout>] npx vitest run -c agents/graphics-review/wave12/diag/evidence/vitest.exp.config.ts`.

## Verdict

**v0.8 did not cause this. It was already in v0.7 (5f37e53), with the same numbers.** Two pieces of authored content cause it, and neither changed in v0.8:

1. **Classic S1 is authored at 0.6× HP. Core S1 is at 1.0×.** `classicStages1to5.ts:74` has `const H_S1 = 6_000`, and every non-economy Classic S1 event uses it. Core S1 events use `hpScaleBps: 10_000`. Base enemy HP is the same in both campaigns, but the *effective* HP is not: a Classic light tank has 48 HP, a Core one 80; infantry is 21 vs 35, scouts 27 vs 45, AA turrets 66 vs 110. Unchanged since v0.6 (`b988f93`); the lead checked sector1 but not Classic.
2. **Core S1 seg0 puts its ground units in the edge lanes.** Infantry, light tanks, the AA turret and the depots sit at x = 41 px and 203–230 px (`xFracBps` 1_500 / 7_500 / 8_500). Classic S1's opening ground units sit between 61 and 196 px. With a narrow Lv1 stream and air waves to handle, edge units scroll past and leak (§3), which reads as "can't kill them".

Together, Core puts **58 % more enemy HP on screen in the first 15 s** (1,905 HP vs 1,209) and **+42 % in the first 30 s** (4,199 vs 2,965). Core also reaches **Lv3 about 17 s later** (median second level-up at 62 s vs 44 s).

The v0.8 lead-in adds about 0.25 s of "visible but intangible" pre-roll to each unit. It is the same in Core and in Classic, and it does not change hit→death or kill rates.

## 1. Harness

`opening.exp.ts`: 2 stages × 5 planes × 2 bots (`track` = `campaignBotInput('mastered')` with bombs stripped; `centre` = hold (135, 288) px and fire) × 8 seeds, 5,400 ticks or until the stage ends (Classic S1 clears at about 73 s). Test-side i-frame top-up keeps both bots alive. The visible box is main's v0.8 sprite extents for **both** trees; *hittable* = visible, `leadInTicks === 0` and shutter open. Shot overlaps are a point-in-box test (approximate for beam and flame). `HP_SWAP=1` and `CF=seg0_hp|lanes|both` are test-side registry rewrites. The same file runs unchanged on a 5f37e53 worktree through `EXP_ROOT`.

## 2. Main vs v0.7, Core vs Classic (all 5 weapons × 8 seeds, enemies spawned in the first 20 s)

| tree | stage | bot | killed % | leaked/run | kills/min | vis→death s | hit→death s | vis-intangible t/enemy | 1st / 2nd LvUp s |
|---|---|---|---|---|---|---|---|---|---|
| main | Core S1 | track | **74** | **11.3** | 95 | 1.57 | 1.31 | 16.5 | 10.8 / 62.0 |
| main | Classic S1 | track | **83** | **5.6** | 82 | 1.45 | 1.15 | 18.7 | 10.4 / 44.4 |
| main | Core S1 | centre | 50 | 21.4 | 63 | 2.20 | 1.94 | 16.5 | 13.3 / – |
| main | Classic S1 | centre | 58 | 13.8 | 58 | 2.04 | 1.75 | 18.6 | 13.2 / – |
| v0.7 | Core S1 | track | **70** | **13.0** | 90 | 1.23 | 1.23 | 0 | 11.5 / 61.2 |
| v0.7 | Classic S1 | track | **82** | **5.8** | 79 | 1.23 | 1.21 | 0 | 11.3 / 44.6 |
| v0.7 | Core S1 | centre | 46 | 23.0 | 59 | 1.98 | 1.98 | 0 | 13.2 / – |
| v0.7 | Classic S1 | centre | 58 | 13.4 | 56 | 1.74 | 1.72 | 0 | 13.2 / – |
| main, HP swapped | Core S1 @0.6× | track | 78 | 9.4 | 103 | 1.24 | 1.05 | 16.4 | 11.2 / 59.4 |
| main, HP swapped | Classic S1 @1.0× | track | 74 | 8.5 | 74 | 1.67 | 1.36 | 18.6 | 11.3 / 44.4 |
| main, HP swapped | Core S1 @0.6× | centre | 61 | 16.9 | 78 | 2.00 | 1.75 | 16.4 | 13.3 / – |
| main, HP swapped | Classic S1 @1.0× | centre | 51 | 16.2 | 50 | 2.20 | 1.91 | 18.6 | 13.2 / – |

- **v0.7 already has the gap.** Core S1 is 9–12 points behind Classic S1 and leaks twice as many enemies. Main is slightly *better* than v0.7 on Core: 74 % vs 70 % killed, and 11.3 vs 13.0 leaked.
- **Swapping the HP scale reverses the gap** for both bots. HP scale is the main lever for the overall numbers.

Ground opening units only (infantry, light tank, AA turret, fuel depot; first 20 s):

| | Core track | Classic track | Core centre | Classic centre |
|---|---|---|---|---|
| main | 53 % killed, 8.0 leaked | 90 %, 1.4 | 36 %, 10.8 | 60 %, 5.6 |
| v0.7 | 49 %, 8.6 | 91 %, 1.2 | 38 %, 10.6 | 58 %, 5.4 |
| HP swapped (Core 0.6×, Classic 1.0×) | 65 %, 6.0 | 80 %, 2.8 | 40 %, 10.2 | 51 %, 6.8 |

Even at equal HP, Core's ground units still leak more than Classic's. That residual is the lane placement (§3).

By weapon (track bot, 30 s, main, Core / Classic killed %): flamer 83/93, spread 83/85, beam 80/94, seeker 40/38, flame 84/93. The default hero plane (flamer) shows the full 10-point gap.

## 3. Per-enemy evidence (main, 30 s window, all weapons and both bots)

| enemy | Core HP | Classic HP | Core killed % | Classic killed % | Core hit→death s | Classic hit→death s | visible-intangible ticks (Core / Classic) |
|---|---|---|---|---|---|---|---|
| infantry_squad | 35 | 21 | 60 | 76 | 1.85 | 1.19 | 12 / 12 |
| light_tank | 80 | 48 | **33** | **86** | 2.70 | 1.56 | 29 / 29 |
| aa_turret | 110 | 66 | 15 | 42 | 2.21 | 1.82 | 26 / 26 |
| fuel_depot (60 HP in both) | 60 | 60 | **25** | **60** | 1.12 | 2.36 | 26 / 26 |
| scout_fighter | 45 | 27 | 77 | 75 | 1.38 | 1.32 | 12 / 11 |
| red_blimp | 60 | 60 | 76 | 80 | 1.37 | 1.18 | 51 / 41 |

The fuel depot has the same HP in both campaigns, yet Core kills it far less often. That points to placement, not HP. The per-spawn table (`out/events_main_flamer.md`) shows it directly. In Core seg0, both bots kill **0 %** of these:

- the light tanks at x = 230 px (spawned at 0.0, 4.0 and 9.5 s);
- the infantry at x = 41 px (2.5 s);
- the AA turret at 203 px;
- the fuel depot at 41 px.

Classic's first-20 s light tanks sit at 61–196 px, and the tracking bot kills **100 %** of them.

The lane counterfactual changes only Core seg0 (first 18 s): ground lanes are clamped to 68–203 px, and/or the HP scale is set to 0.6×.

| variant (Core S1, spawns in the first 18 s) | track killed % / leaked | track ground killed % | centre killed % / leaked |
|---|---|---|---|
| main baseline | 72 / 10.8 | 53 | 46 / 20.4 |
| seg0 at 0.6× HP | 76 / 9.2 | 65 | 58 / 15.8 |
| seg0 lanes pulled in | 69 / 11.6 | 67 | 49 / 19.4 |
| **both** | **82 / 6.8** | **75** | **59 / 15.5** |
| *Classic S1 main baseline (reference)* | *83 / 5.3* | *90* | *59 / 12.8* |

## 4. Candidates tested

- **(a) Lead-in intangibility: not the cause.** Visible-intangible time is set by sprite geometry and is identical per type in both campaigns (infantry 12 t, light tank 29 t, corvette 34 t; 16.5 t per enemy on Core vs 18.7 t on Classic). It adds about 0.26 s of visible→death pre-roll, but hit→death is unchanged versus v0.7 (1.31 vs 1.23 s) and main kills slightly more. Shots crossing intangible sprites are 7.9 % of shots fired on Core and 10.8 % on Classic; they are not consumed. No enemy left the screen before becoming hittable. The R2/R2.1 timing edits barely touch Core seg0 (only the first infantry, tick 5 → 14).
- **(b) Armour and layers:** standard shots hit both layers at Lv1 (`stepShotsVsEnemies` has no layer filter). Armour is per enemy and the same in both campaigns. The flame plane's 170 px Lv1 range is also campaign-independent.
- **(c) Shot-hit radius: slightly helps, as intended.** 41 of 240 bench cells differ from v0.7, and main is always equal or faster (0 to −7 ticks).
- **(d) Hit-stop and the firing gate: neutral.** Hit-stop is about 1 % of ticks (60–70 per 90 s on Core). The hull-on-screen gate (`enemies.ts:720`) only gates enemy fire.
- **(f) Power-ups:** the first level-up is the same in both campaigns (10.4–11.5 s); Lv3 comes at about 62 s on Core vs 44 s on Classic, on both trees.
- **(g) Pre-existing:** the HP budget and lane differences are identical on v0.7 (1,845 vs 1,065 HP in the first 15 s).
- **(e)** Time to kill on target is under a second for every opening unit (bench below). HP scale moves each cell by about 30 %, which is the whole per-target Core vs Classic difference. "Hard to kill" is therefore **coverage**: too much HP across too many lanes for one narrow Lv1 stream.

Lv1 time-to-kill bench (`ttk.exp.ts`): one enemy pinned straight ahead with a 100 px gap. Each cell is ticks from first trigger to kill (shot flight of about 10 t included), as **1.0× / 0.6×**.

| weapon | infantry | light tank | scout | interceptor | AA turret | corvette |
|---|---|---|---|---|---|---|
| flamer | 19 / 16 | 37 / 25 | 22 / 16 | 28 / 22 | 48 / 33 | 66 / 42 |
| spread | 34 / 22 | 36 / 24 | 46 / 28 | 64 / 40 | 47 / 29 | 65 / 41 |
| beam | 16 / 13 | 36 / 24 | 22 / 16 | 28 / 19 | 48 / 30 | 69 / 42 |
| seeker | 44 / 36 | 67 / 51 | 44 / 36 | 52 / 44 | 81 / 57 | 112 / 72 |
| flame | 17 / 17 | 34 / 22 | 23 / 17 | 29 / 17 | 46 / 28 | 64 / 40 |

## 5. Recommendations (ranked)

Every Core S1 content edit moves the Core S1 golden hash (`GOLDEN_SECTOR_HASHES`), the content hash and the Sector 1 golden replay. Classic and the other sectors are untouched.

1. **Recommended (a gameplay decision for the owner): soften Core S1 seg0, the first 18 s.** Set the non-economy seg0 events to `hpScaleBps` 6_000–7_000 (Classic's Act-1 is 0.6×). Pull the outer ground lanes in: `xFracBps` 8_500/8_000 → 7_500 and 1_500 → 2_500, which keeps hulls ≥ 40.5 px east of the river. Measured with both changes: tracking bot 72 → 82 % killed and leaks 10.8 → 6.8 (Classic: 83 % / 5.3); ground units 53 → 75 %; centre bot 46 → 59 %. Low risk, content only. Re-check the budgets.test.ts score gate and the terrain overlay so no ground hull sits on water.
2. **Smallest edit:** seg0 at 6_000 HP alone gives 72 → 76 % (ground 53 → 65 %, centre 46 → 58 %). Same hash impact.
3. **Optional (gameplay):** an earlier Lv3 on Core. Move Red Blimp #2 (elastic final, `atTick 53`) forward, or add a P carrier at about 25–30 s. Same hash impact.
4. **Render-only, no hash change:** an "incoming" dim/desaturate while `leadInTicks > 0`. This makes the 0.2–0.5 s pre-roll readable; it does not fix balance.
5. **Not recommended:** hittable-on-screen lead-in. It moves every golden hash, breaks the R1 "identical state on the authored tick" invariant, and the data shows the lead-in is not what costs kills.
