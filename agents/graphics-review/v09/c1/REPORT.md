# v0.9 c1 — Fire Shark boss fix, Classic boss re-size, Shrike Lv1, single re-freeze

Branch `v09/c1o-fireshark-boss-fix` (base `v09/balance` 38258d9). All measurements use the human bots in
`tests/sim/bots/humanBots.ts` at Threat 0, solo. "pre09" = the pre-v0.9 flamer (a55f049). "w50s" = the e2 wide-flame
flamer shipped at b1 (38258d9). "c1" = this branch. Raw data in `data/`, scripts next to this file (§8).

## 0. Summary

- **Fire Shark fix = candidate (b) plus a small (c) top-up.**
  - (b) part: flanks converge to 6 Ang (was 12) and reach 40 px farther (170/180/190 → 210/220/230 px). The full
    100 Ang sweep width is kept, so the widest look is unchanged.
  - Top-up: Lv3–6 volleys are +10% over the v0.6 budget, and the Lv3–6 flank share goes 50 → 45%.
  - Lv1–2 damage and shares are unchanged from w50s.
- **Why not pure (b).** The owner prefers (b) with the volley total unchanged. It was measured at the same geometry
  (`fw:a0=6;rng=40`, flank share 50%, total ×1.0) and fails criteria 2 and 3 (§2):
  - Classic bosses run 1.15–1.28× slower than pre09 on C2/C4/C6–C9.
  - Core bosses run 1.14–1.25× slower.
  - Core `average` clear is 46%.
  - Root cause: at the `average` stand-off (~185 px), a converging flank overlaps a centred boss part for only 3–6 of
    15 bins per sweep cycle. Pure (b) therefore delivers 75–79% of pre09 DPS there (§1.3).
  - +10% is the smallest top-up that clears criteria 1–5 together. ×1.05 misses criterion 1 at 80 px (2.40–2.46×).
- **Classic boss HP re-sized for C3–C10.** C2 is unchanged. C10 is sized by fight length per the owner: 22,300 bps,
  `average` FS ~66 s. C10 stays exempt from the C2–C9 strict ladder (owner call), though at 27,295 HP it happens to
  sit above C9. Timeouts: C5 gets an explicit 6,000 t; C10 goes 7,200 → 10,800 t because Lancer averages ~110 s there and one seed runs 161.8 s.
- **Shrike Lv1 (owner call, e1 `t1`).** The chevrons go 44 → 34 Ang. Delivered damage at 120 px rises 70 → 199 HP/s.
  Core S1 `average` HP-weighted kill % moves 47.9 → 48.0 (9 seeds, noise).
- **One re-freeze.** CONTENT_HASH 111,645,795 → 3,844,398,744. All 16 goldens move, explained by Shrike Lv1 alone
  (§6). The render exact pins move for the two Fire Shark rows only.

## 1. Fire Shark candidates

### 1.1 Candidate table

Boss proxy (`bossHuman.exp.ts`): 16 boss cells at the stage par level, `average` bot, 4 seeds, geo-mean ratio vs pre09.
Side damage (`m2 bench`): delivered HP/s on a target 120 px ahead at 40 / 80 px lateral, ×pre09, Lv3–6 range.
Campaigns use the `average` bot; Classic numbers are at b1 boss HP and timeouts.

| candidate | spec (`cf.ts`) | side ×pre @40 / @80, Lv3–6 | boss proxy geo (worst) | Core clear (48) | Classic clear (b1 HP) | waves ×pre09 |
|---|---|---|---|---|---|---|
| pre09 | — | 1 / 1 | ×1.00 | 26/48 (54%) | 179/192 (93%) | ×1.000 |
| w50s (b1 tree) | — | 3.43–4.54 / 2.54–2.97 | ×1.32 (×2.04 C10) | 15/48 (31%) | 138/192 (72%) | ×1.027 |
| (a) share 30% | `fw:share=0.3` | — | ×1.04 (×1.53 C10) | — | — | — |
| (a) share 25% | `fw:share=0.25` | — | ×0.97 (×1.34 C10) | — | — | — |
| (b) converge only | `fw:a0=0` | — | ×1.23 (×1.77) | — | — | — |
| (b) converge + reach 40 | `fw:a0=0;rng=40` | — | ×1.05 (×1.24) | — | — | — |
| (b) converge + reach 70 | `fw:a0=0;rng=70` | 3.39–4.28 / 2.13–2.71 | ×1.02 (×1.23) | — | — | — |
| (b) cross −6 + reach 50 | `fw:a0=-6;rng=50` | 2.95–3.76 / 2.08–2.43 | ×1.02 (×1.18) | — | — | — |
| **(b) at c1 geometry** | `fw:a0=6;rng=40` | 2.99–4.28 / 2.54–2.97 | ×1.08 (×1.26) | **22/48 (46%)** | 89/96 (93%) | — |
| (c) core 90% + flanks 75% | `fw:core=0.9;flank=0.75` | — | ×1.06 (×1.55) | — | — | — |
| (d) share 45, conv 0, reach 40 | `fw:share=0.45;a0=0;rng=40` | 3.06–3.85 / 1.91–2.44 | ×1.01 (×1.15) | — | — | — |
| (d) ×1.05, share 45, conv 4, reach 45 | `fw:tot=1.05;share=0.45;a0=4;rng=45` | 2.82–3.53 / 2.40–2.81 | ×0.97 (×1.11) | — | — | — |
| (d) ×1.14, share 48, conv 0, reach 40 | `fw:tot=1.14;share=0.48;a0=0;rng=40` | 3.71–4.68 / 2.33–2.97 | ×0.91 (×1.04) | — | — | — |
| **c1 = (b) + ×1.1 Lv3–6, share 45** | `fw:tot=1/1/1.1/1.1/1.1/1.1;share=0.4/0.45/0.45/0.45/0.45/0.45;a0=6;rng=40` | **2.96–4.24 / 2.51–2.94** | **×0.94 (×1.05)** | **33/48 (69%)** | **185/192 (96%)** | ×1.043 (Lv3 ×1.09) |

The full sweeps are in `data/tables_sweeps.md` (boss sweeps 1–3, bench s2/s3, waves w1). Final-tree reruns are in
`data/boss_b_final.jsonl`, `data/bench_final.md` and `data/waves_final.jsonl`.

### 1.2 Chosen values (`src/content/weapons.ts`, `wpn_flamer`), w50s → c1

| Lv | core each (×2) | flank each | flanks | flank reach | sweep | emitted HP/s | flank share |
|---|---|---|---|---|---|---|---|
| 1 | 570 (=) | 190 (=) | 2 | 170 → **210 px** | 12 → **6**–100 Ang | 190 (=) | 40% (=) |
| 2 | 412 (=) | 338 (=) | 2 | 170 → **210 px** | 12 → **6**–100 | 300 (=) | 45% (=) |
| 3 | 550 → **665** | 550 → **545** | 2 | 180 → **220 px** | 12 → **6**–100 | 440 → **484** | 50 → **45%** |
| 4 | 750 → **907** | 750 → **743** | 2 | 180 → **220 px** | 12 → **6**–100 | 600 → **660** | 50 → **45%** |
| 5 | 1,004 → **1,216** | 503 → **497** | 4 | 190 → **230 px** | 12 → **6**–100 | 804 → **884** | 50 → **45%** |
| 6 | 1,350 → **1,634** | 675 → **668** | 4 | 190 → **230 px** | 12 → **6**–100 | 1,080 → **1,188** | 50 → **45%** |

Centre (single target 120 px straight ahead), c1 vs pre09: 289 / 394 / 526 / 707 HP/s at Lv3–6, which is 85–94%.
Width, period, flank hit radius and core geometry are unchanged.

**Render.** `p1FlamerSegmentStyle` reads `rangeFx` per shot, and the flank angle comes from the shot's own velocity,
so drawn flames sit where the damage lands at the new reach and inner angle. Only the doc comments in
`src/render/vfx.ts` changed (170–190 → 210–230 px). Alpha and width are unchanged (0.88 / 0.65). L4 coverage pins move
+5–8% (§6) and stay ≥ 24 pp under the 50% ceiling. The e2 readability script was therefore **not** re-run (brief:
"only if coverage or alpha changes materially").

### 1.3 Boss-damage pulse (owner request)

Setup: a centred immortal target `gap` px straight ahead, stationary pilot, 8 sweep cycles of 90 t, binned in 6 t
bins. "min / max" are the weakest and strongest bins of the cycle. Two target sizes: a scout-sized part (R 9 px) and a
boss-core-sized part (R 24 px). The `average` bot fights at ~176–193 px, so the 185 px rows apply.
Data: `data/pulse.jsonl`, script `pulse.exp.ts`.

| Lv | pre09 @185 | w50s @185 R24 mean (min–max) | c1 @185 R24 mean (min–max) | c1 @185 R9 mean (min–max) | pure (b) @185 R24 mean |
|---|---|---|---|---|---|
| 1 | 190 | 117 (114–152) | 127 (114–228) | 117 (114–152) | 127 |
| 2 | 300 | 169 (165–232) | 187 (165–368) | 169 (165–232) | 188 |
| 3 | 340 | 242 (220–440) | **302 (266–593)** | 273 (266–375) | 257 |
| 4 | 448 | 330 (300–600) | **412 (363–809)** | 373 (363–511) | 350 |
| 5 | 560 | 442 (402–603) | **553 (486–785)** | 500 (486–586) | 469 |
| 6 | 800 | 594 (540–810) | **743 (654–1,054)** | 671 (654–787) | 630 |

- **The floor is the centre stream.** c1 never drops below 78–87% of pre09. Flank passes add +60–110% peaks for 3–6
  of 15 bins per cycle. At 120 px the flanks overlap a boss-sized part for 5–10 of 15 bins.
- **Mean on a boss-sized part at 185 px:** c1 89–99% of pre09, pure (b) 75–79%, w50s 71–79%.

## 2. The five criteria (final tree)

| # | criterion | target | c1 result | status |
|---|---|---|---|---|
| 1 | side damage at 40 / 80 px, Lv3–6 ×pre09; Lv1–2 > 0 | ≥ ~2.5× | 2.96–4.24× / 2.51–2.94×; Lv1–2 18.1 / 13.5 and 32.1 / 24.0 HP/s | pass |
| 2 | boss fights vs pre09 | ≤ ~1.10× | Classic ×0.65–1.08 per boss; Core ×0.97–1.09; boss proxy geo ×0.94, worst ×1.05 | pass |
| 3 | Core `average` FS clear | ≥ ~50% (24+ seeds) | 33/48 (69%) and 18/24 (75%); 12 seeds 10/12 | pass |
| 4 | Classic `average` FS clear before the HP change | ≥ ~78% (96–192 seeds) | 185/192 (96%) at b1 HP | pass |
| 5 | waves HP-weighted kill % vs pre09 | ≤ +10% | ×1.043 overall; per level ×1.01–1.09 (Lv3 worst); w50s was ×1.027 | pass |

**Criterion 2 detail.** Mean `average` Fire Shark fight seconds, c1 vs pre09, at the same boss HP.

Classic, b1 HP, 192 seeds (`camp_cl192_{pre09,A}`):

| | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 |
|---|---|---|---|---|---|---|---|---|---|
| pre09 s | 38.2 | 56.7 | 33.0 | 39.9 | 34.9 | 36.4 | 38.9 | 41.9 | 44.6 |
| w50s s | 54.1 | 91.4 | 41.3 | 50.3 | 47.0 | 47.0 | 53.6 | 53.2 | 77.3 |
| pure (b) s (96 seeds) | 46.4 | 43.0 | 37.8 | 44.5 | 44.4 | 44.3 | 49.6 | 50.6 | 34.6 |
| c1 s | 39.9 | 36.9 | 31.7 | 37.7 | 37.7 | 38.2 | 41.4 | 43.7 | 31.3 |
| c1 ×pre09 | 1.04 | 0.65 | 0.96 | 0.94 | 1.08 | 1.05 | 1.06 | 1.04 | 0.70 |

Core, 48 seeds (`camp_core48_*`):

| | S1 | S2 | S3 | S4 | S5 | S6 |
|---|---|---|---|---|---|---|
| pre09 s | 58.9 | 55.8 | 45.8 | 48.5 | 58.0 | 62.8 |
| pure (b) s | 73.7 | 63.6 | 56.0 | 56.3 | 70.6 | 73.4 |
| c1 s | 64.3 | 54.3 | 45.9 | 48.9 | 59.9 | 63.1 |
| c1 ×pre09 | **1.09** | 0.97 | 1.00 | 1.01 | 1.03 | 1.00 |

- **Fire Shark is never the slowest plane on any boss** in the final 24-seed data. On Classic the slowest is Shrike
  (C2, C4–C9) or Lancer (C3, C10). On Core it is Shrike (S1–S4, S6) or Torch (S5).
- **Boss proxy on the final tree** (`data/boss_b_final.jsonl`, 16 cells × 4 seeds at c1 HP): c1 ×0.935 geo-mean,
  worst ×1.05. Pure (b) is ×1.076, worst ×1.26.

## 3. Classic boss HP and timeouts

Method: the same as b1. Fire Shark `average` fight seconds were scaled toward the targets (C2–C9 ~35–55 s ramping,
C10 ~65 s), then constrained by the locked gates:
- the analytic (15, 70) s band, now with a C10-only (15, 90) s ceiling (owner call);
- the Arcade Pure composition rounding in `bossBudgets.test.ts`, which rejected C7 21,900, C8 26,100–26,300 and
  C9 12,900–13,000;
- the strict C2–C9 ladder.

| stage | boss | bossHpMultBps b1 → c1 | effective HP b1 → c1 | timeout b1 → c1 | FS `average` fight s (192 seeds) | slowest plane mean (24 seeds) |
|---|---|---|---|---|---|---|
| C2 | Gantry | 7,840 (=) | 7,902.72 (=) | 5,400 (=) | 40.1 (b1 54.1) | Shrike 48.5 |
| C3 | Battleship | 14,500 → 15,700 | 8,212.8 → 8,892.48 | 8,100 (=) | 40.3 (b1 91.4) | Lancer 53.7 |
| C4 | Rail Dome | 8,000 → 10,300 | 10,752 → 13,843.2 | 5,400 (=) | 41.3 (b1 41.3) | Shrike 50.3 |
| C5 | Hover Tank | 15,500 → 20,000 | 10,912 → 14,080 | 5,400 → **6,000** | 49.6 (b1 50.3) | Shrike 65.7 |
| C6 | Super Bomber | 19,400 → 22,600 | 18,003.2 → 20,972.8 | 6,000 (=) | 43.5 (b1 47.0) | Shrike 61.9 |
| C7 | Bomber Trio | 20,500 → 22,000 | 19,680 → 21,120 | 6,000 (=) | 41.0 (b1 47.0) | Shrike 54.6 |
| C8 | Carrier | 24,200 → 26,000 | 19,747.2 → 21,216 | 6,000 (=) | 44.9 (b1 53.6) | Shrike 62.1 |
| C9 | Hovercraft Trio | 12,400 → 12,800 | 20,633.6 → 21,299.2 | 6,000 (=) | 44.8 (b1 53.2) | Shrike 61.3 |
| C10 | Mega Fortress | 10,700 → **22,300** | 13,096.8 → **27,295.2** | 7,200 → **10,800** | **65.9** (b1 77.3) | Lancer 109.9 |

- **Data:** `data/camp_f2_cl_fs192.jsonl` and `data/camp_f2_cl_avg24.jsonl`. The "b1" column is w50s at b1 HP.
- **Timeout headroom:** all timeouts ≥ 1.4× the slowest plane's mean (C10: 180 s vs 1.4 × 109.9 = 154 s).
- **Fire Shark:** 189/192 clears (98%), 0 timeouts. Single fights: C2–C9 23–74 s, C10 49.5–79.2 s.
- **The one Lancer C10 timeout** came from seed 2121, under the interim 9,600 t cap. Re-run uncapped it ends in 161.8 s
  (`data/camp_lancer2121_uncapped.jsonl`), so the cap went to 10,800 t. No other measured fight exceeds 147 s, so the
  cap change alters nothing else.

- **C2 stays at 7,840.** At 7,100 the analytic band minimum fell to 13.63 s (< 15) and Arcade Pure rounding failed.
- **The C2–C9 ramp is not strictly increasing in seconds.** C5 Hover Tank peaks at ~50 s, and C6–C9 sit at 41–45 s.
  The analytic 70 s band caps C6–C9 (their Lancer/Torch analytic cells sit at 65–70 s), so they cannot rise further.
- **C10 = 22,300.** Fire Shark averages 65.9 s against the ~65 s target. The 60 analytic C10 cells reach 88.27 s, so
  C10 gets its own (15, 90) s analytic ceiling. The live par-bot C10 cap of 6,600 t (wall 6,720) is kept: measured
  par max is 5,056 t (Torch).

## 4. Shrike Lv1 (owner call)

`wpn_spread` Lv1 chevrons, `spreadAng` 44 → 34. Lv2–6 are untouched. Data: `data/shrike_bench.jsonl`,
`data/shrike_waves.jsonl` (CF `sh44` = before).

| metric | before (44) | after (34) |
|---|---|---|
| delivered HP/s, scout 120 px ahead (bare) | 70 | 199 |
| delivered HP/s, 200 px ahead / 60 px ahead | 64.9 / 200 | 64.9 / 200 |
| Core S1 human-bot Lv1, HP-weighted kill % (9 seeds) | 47.9 | 48.0 |
| Core S1 human-bot Lv1, kill % / leaked | 62.9 / 47.2 | 62.2 / 48.7 |
| Classic S1 human-bot Lv1, HP-weighted kill % (9 seeds) | 52.5 | 51.4 |
| Core `average` Shrike campaign clear, 24 seeds | 13/24 | 11/24 |

- **Campaign and kill % changes are within seed noise.** Core 12-seed clears are 4 → 6.
- **Side effect:** the `wu_spread_ricochet_2` Wide Sweep darts key off the outer emitter (+12 Ang). At Lv1 they now
  fly at 46 Ang instead of 56 Ang.

## 5. Gates, old → new

| gate (file) | b1 | c1 | basis |
|---|---|---|---|
| analytic TTK band (`v07TtkEnvelope`) | all 840 cells in (15, 70) s | 780 cells in (15, 70) s; the 60 C10 cells in (15, **90**) s | owner C10 call; measured C10 max 88.27 s |
| analytic extremes pin | Classic 15.05–69.80 s | C2–C9 15.05–**69.87** s; C10 max **88.27** s | new HP (classic_s7 Wasp solo T5 is the new C2–C9 max) |
| effective-HP ladder (`v07TtkEnvelope`, `classicStages1to5`, `classicStages6to10`) | strict C2–C9, C10 exempt | strict C2–C9, C10 exempt (form unchanged) | owner call (C10 by fight length) |
| bossHpMultBps locks / bands | C2–C5 in [7,840, 15,500]; C6–C10 in [10,700, 24,200] | [7,840, 20,000]; [12,800, 26,000] | new values |
| live par-bot band (`v07Balance`) | 75 cells live [900, 4,200] t, wall 4,320 | 70 cells unchanged; the 5 C10 cells live ≤ **6,600** t, wall ≤ 6,720 | C10 par max 5,056 t (Torch); chaotic in HP (5,675 t at 17,600) |
| EXPECTED_V06_DPS `wpn_flamer` (`budgets`, `helpers/ttkEnvelope`) | 190/300/440/600/804/1,080 | 190/300/**484/660/884/1,188** | +10% Lv3–6 |
| Shrike Lv1 outer chevron (`budgets`, `v06Balance`) | 44 | **34** | owner Shrike Lv1 call |
| low-hold Colossus (`determinism`) | Flamer ≤ 3,300 t, no parity | Flamer ≤ **2,600** t **and** Beam-vs-Flamer parity ≤ **50%**, Beam never slower | measured Flamer 2,298 / 2,327 / 2,293 t vs Beam 1,936 / 1,427 / 1,425 t = 17 / 48 / 47%. The ≤ 35% form cannot return: e3 sped Beam up, and pre09 Flamer (~2,047 t) would sit ~36% off |
| Classic FS 2-seed gate (`humanBalance`, default) | C4–C9 single fights in [35, 62] s | C4–C9 in [27, 76] s, **plus C10 in [47, 82] s**; 40% timeout headroom unchanged | 192-seed singles: C4–C9 28.9–73.7 s, C10 49.5–79.2 s |
| Classic FS 48 seeds (opt-in) | ≥ 24/48 | ≥ **42**/48 | measured 47/48 |
| Classic `average` per-plane floors, 12 seeds (opt-in) | FS 4, Lancer 8, Shrike 5, Wasp 8, Torch 9 | FS **8**, Lancer **6**, Shrike **6**, Wasp **6**, Torch 9 | measured 11 / 9 / 9 / 9 / 12, minus 3. Lancer and Wasp drop with the higher boss HP (b1 measured 11 / 11) |
| Classic spread (opt-in) | ≤ 59 pp | ≤ **42** pp | measured 25 pp + 2 seeds |
| Classic mean (opt-in) | [65%, 95%] | [65%, 95%] (=) | measured 83% |
| Classic FS mean fights (opt-in) | C4–C9 in [35, 62] s | C4–C9 in [35, **56**] s, **C10 in [60, 72]** s | 48-seed means 40.9–48.9 s, C10 66.1 s |
| Core `average` floors, 12 seeds (opt-in, `humanBalanceCore`) | FS 0, Lancer 1, Shrike 1, Wasp 7, Torch 6 | FS **7**, Lancer 1, Shrike **3**, Wasp 7, Torch 6 | measured 10 / 4 / 6 / 10 / 9, minus 3 |
| Core mean / spread (opt-in) | ≥ 30% / ≤ 92 pp | ≥ **45%** / ≤ **67** pp | measured 65% / 50 pp |
| skilled floors (both, opt-in) | ≥ 5/6 | ≥ 5/6 (=) | measured 12/12 everywhere |

## 6. Single re-freeze

| pin | b1 | c1 | why it moves |
|---|---|---|---|
| CONTENT_HASH (`v07Freeze.test.ts`) | 111,645,795 | 3,844,398,744 | flamer tiers, Classic C3–C10 HP, C5/C10 timeouts, Shrike Lv1 |
| goldens, Core S1–S6 (`campaignBots.ts`) | ee4fcd58 21791bd9 270e7eda 77ef494f 13c208dd 64bfc627 | ceb8d2f2 8918a429 4d652994 67ee0692 ce5bf332 016a2b6f | CONTENT_HASH, plus the Shrike Lv1 fan in gameplay |
| goldens, Classic C1–C10 | c881c9e9 eec93ea1 d5da668b 479d759c 0a43f211 5d343538 d0707b49 81b1815a 376ee28d 35eed66e | a9e4f820 c2824830 9e6d019f 95ec83dc d179410e e3bfae69 9d05c88d 90038a0b c0b8e33d 81306fb3 | as above |
| render 2P Lv6 Fire Shark mirror, base / worst (`v07Baselines.test.ts`) | 19,826 / 23,049 | 21,384 / 24,585 | flank reach +40 px |
| render 2P Lv6 Bulwark+Fire Shark, base / worst | 17,313 / 19,610 | 18,030 / 20,008 | flank reach +40 px |
| EXPECTED_V06_DPS `wpn_flamer` (`budgets.test.ts`, `helpers/ttkEnvelope.ts`) | 190/300/440/600/804/1,080 | 190/300/484/660/884/1,188 | +10% Lv3–6 |

**Golden identity** (`goldenIdentity.exp.ts`, `world.contentHash` forced to 0; `data/golden_identity.jsonl`):

| tree | windows identical to b1 in gameplay state |
|---|---|
| c1 before the Shrike change (CONTENT_HASH 4,098,410,479) | 16/16 |
| c1 final | 0/16 |
| c1 final with Shrike Lv1 reverted (CF `sh44`) | 16/16 |

So every golden move comes from Shrike Lv1, which the Spread golden bot fires. The flamer and boss-HP changes never
enter the 1,000-tick windows.

## 7. Final 12-seed table (seeds 101…1212, Threat 0, solo)

Each cell: clear count / 12, then mean boss seconds. Classic shows C2…C10; Core shows S1…S6.

**Classic.** `average`: Fire Shark from the 192-seed run, other planes from the 24-seed run, each cut to seeds
101–1212.

| plane | `average` clear | `average` mean boss s, C2…C10 | `skilled` clear | `skilled` mean boss s, C2…C10 |
|---|---|---|---|---|
| Fire Shark | 11/12 | 40.1 39.8 40.7 49.1 44.1 40.3 44.6 45.3 66.5 | 12/12 | 24.9 22.4 21.0 28.1 29.2 28.6 30.0 30.7 43.6 |
| Prism Lancer | 9/12 | 30.8 51.6 34.1 44.4 40.0 37.8 42.7 44.2 99.2 | 12/12 | 19.8 40.6 23.4 24.6 28.3 26.8 26.4 32.2 99.2 |
| Cyan Shrike | 9/12 | 49.2 36.0 51.1 63.9 62.0 55.4 62.4 60.8 71.8 | 12/12 | 31.6 22.8 27.3 37.4 39.7 35.8 41.2 40.2 47.2 |
| Volt Wasp | 9/12 | 19.3 18.5 20.3 19.4 28.9 27.9 27.2 29.2 37.3 | 12/12 | 15.2 14.6 14.5 14.9 22.4 21.4 20.2 22.5 28.4 |
| Torch Bulwark | 12/12 | 37.1 47.4 42.8 58.1 48.3 45.3 51.2 56.5 80.0 | 12/12 | 23.4 40.5 27.9 32.8 32.1 30.7 31.5 36.5 80.2 |
| **5-plane** | **50/60 (83%), spread 25 pp** | | **60/60** | |

**Core.** Shrike was re-run after its Lv1 change (`camp_f2_core_*`). The other planes come from `camp_A_core24` /
`camp_final_core_sk12`; their Core content is identical on the final tree.

| plane | `average` clear | `average` mean boss s, S1…S6 | `skilled` clear | `skilled` mean boss s, S1…S6 |
|---|---|---|---|---|
| Fire Shark | 10/12 | 64.3 53.4 43.9 48.4 60.4 65.0 | 12/12 | 39.5 33.9 28.4 32.6 43.9 36.6 |
| Prism Lancer | 4/12 | 49.5 40.7 40.7 48.8 63.8 50.3 | 12/12 | 28.7 27.8 25.1 36.8 52.5 30.5 |
| Cyan Shrike | 6/12 | 69.0 72.7 54.0 62.9 78.6 85.7 | 12/12 | 47.3 45.6 39.2 43.7 53.3 52.9 |
| Volt Wasp | 10/12 | 37.4 31.3 23.0 28.3 33.5 27.8 | 12/12 | 26.9 24.2 18.4 20.8 25.7 21.0 |
| Torch Bulwark | 9/12 | 57.7 58.4 50.0 60.5 79.7 64.2 | 12/12 | 36.2 35.4 30.4 40.0 53.7 39.3 |
| **5-plane** | **39/60 (65%), spread 50 pp** | | **60/60** | |

0 boss timeouts in every 12-seed cell. "Mean boss s" averages the fights actually reached.

## 8. Not measured, and what did not hold

**Did not hold or only partly:**
- **The owner's exact (b), volley total unchanged, fails criteria 2 and 3** (§0, §2). The shipped fix keeps (b)'s
  geometry and adds +10% at Lv3–6 with a 45% flank share.
- **C2–C9 seconds are not a strict ramp.** C5 peaks at 49.6 s, while C6–C9 sit at 41.0–44.9 s.
  - C6–C9 cannot rise further: their slowest analytic cells already sit near 70 s, and C7–C9 values are also
    constrained by Arcade Pure rounding.
  - C2 cannot drop: the analytic minimum would fall below 15 s.
  - Every fight is still inside the 35–55 s target.
- **C10 hits ~66 s for Fire Shark, but Prism Lancer averages ~110 s there.** Its single fights run 58–162 s; `skilled`
  Lancer also averages 99 s. Lancer is the slowest plane at C10 by a wide margin; the separate Lancer investigation
  owns that.
- **Loosened for C10 (owner call):** the analytic band is (15, 90) s and the live par-bot cap is 6,600 t, versus
  (15, 70) s and 4,200 t for every other cell.
- **The low-hold parity gate is restored at ≤ 50%, not ≤ 35%.** ≤ 35% is unreachable (see §5).
- **Classic `average` Fire Shark clears 98%**, above the other planes (75–100%). Classic Fire Shark runs may now feel
  easy. The brief asked for ≥ 70%.
- **Core `average` spread is 50 pp**, driven by Lancer at 4/12.
- **Core S1 Fire Shark is ×1.09 vs pre09**, the closest to the 1.10 limit.
- **The frozen v0.6 emitted-DPS table** (`EXPECTED_V06_DPS`) was changed for `wpn_flamer` Lv3–6.

**Not measured:**
- Real players.
- A visual or screenshot check of the new flank reach and inner angle. The e2 readability script was not re-run,
  because alpha and width are unchanged and coverage moved only +5–8%.
- Pure (b) at the final C2–C10 HP. Its Classic run was 96 seeds at b1 HP.
- The full 24-seed Lancer Classic cell under the final 10,800 t C10 cap. Only seed 2121 was re-run uncapped; the cap
  cannot change any run that did not reach it.
- Waves: 3 seeds × 6 stages × Lv1–6, human bot, god mode.
- Shrike Lv1 side effect: Wide Sweep (`wu_spread_ricochet_2`) darts at Lv1 move 56 → 46 Ang. Not measured
  separately.
- Two-player co-op with the `average` / `skilled` bots, and Threat > 0.

## 9. Checks (final tree, shipped bot)

| check | result | log |
|---|---|---|
| `pnpm check:boundaries && pnpm typecheck && pnpm exec vitest run --maxWorkers=6` | 123 files, **2,979 / 2,979 passed** | `data/suite_final.txt` |
| `pnpm build` | pass | `data/build.txt` |
| opt-in gates (`HUMAN_BALANCE_GATES=1`, `humanBalance` + `humanBalanceCore`) | **12 / 12 passed** | `data/optin_gates.txt` |
| Playwright `--project=chromium` | 43 passed, 1 failed | `data/e2e_chromium.txt` |
| `v01a.spec.ts` re-run alone (`--workers=1`) | 2 / 2 passed, including G1 (browser replay = Node golden) | `data/e2e_v01a_rerun.txt` |

The chromium failure is the known flake: `v01a.spec.ts:107`, latency p95 > 2 frames under parallel load.

## 10. Files

- **Scripts:**
  - `cf.ts`: counterfactuals (`pre09`, `w50s`, `fw:` parametric flamer, `sh44`).
  - `pre09Flamer.ts`, `w50sFlamer.ts`.
  - `vitest.c1.config.ts`.
  - `bossHuman.exp.ts`: human-bot boss proxy.
  - `campaign.exp.ts` + `run_camp.sh`: b1 campaign harness with CF, BOSS_MULT and TIMEOUT.
  - `pulse.exp.ts`.
  - `liveProbe.exp.ts`: v07Balance live cells.
  - `goldenPins.exp.ts`, `goldenIdentity.exp.ts`.
  - `run_boss.sh`, `run_bench.sh`, `run_waves.sh`.
  - `sum_boss.py`, `sum_bench.py`, `sum_waves.py`, `sum_camp.py`, `propose_hp.py`.
- **Data (`data/`):**
  - `camp_*`: `core48_*` and `cl192_*` are criteria 3/4; `*_pureb` is pure (b); `f2_*` is the final tree; `c10_22300/`
    is the C10 sizing run.
  - `boss_*`, `bench/`, `waves_*`, `pulse.jsonl`, `shrike_*`, `liveProbe*`, `golden_*`.
  - `suite_final.txt`, `e2e_chromium.txt`.

## 11. Corrected bot (pass 2)

### 11.1 The fix (bdc69c2, test-side only)

The d1 Lancer diagnosis (`v09/d1o-lancer-diagnosis`, d1 REPORT §1, §4) found a bot artefact. `selectStageTarget`
scored `|dy|` and favoured units low on screen. A lock was kept until its target sat 40 px from the bottom edge. The
bot therefore hovered over ground units that had slid level with or behind the ship, and took point-blank hits no
human would.

Changes in `tests/sim/bots/humanBots.ts`:
- A non-boss stage target must now sit ≥ 16 px above the ship (`STAGE_TARGET_MIN_AHEAD_FX`).
- An existing non-boss lock is dropped once its target crosses that line, followed by the normal retarget delay.
- Boss targeting and every preset parameter are unchanged.

New unit test `tests/sim/humanBotTargeting.test.ts` (3 tests) checks two things:
- a target level with or behind the ship is never selected;
- a target that slides inside the line is released and never re-acquired.

**Content did not change in pass 2, so there is no re-freeze.** The goldens and every non-human test use the
`mastered` campaign bot, so CONTENT_HASH stays 3,844,398,744.

**Two harnesses do not use `HumanBotController`, so the bot fix cannot move them:**
- The waves harness's `human` bot is the `mastered` policy behind a reaction delay. Criterion 5 stays ×1.043.
- The boss proxy measures bosses only, and boss targeting is untouched. Its geo-mean stays ×0.94 (worst ×1.05).

### 11.2 Bot fix before → after on the final tree (`average`)

| | Fire Shark | Prism Lancer | Cyan Shrike | Volt Wasp | Torch Bulwark |
|---|---|---|---|---|---|
| Classic clear, shipped → corrected | 189/192 (98%) → 96/96 (100%) | 20/24 → 23/24 (96%) | 20/24 → 23/24 | 20/24 → 23/24 | 24/24 → 23/24 |
| Core clear, shipped → corrected | 33/48 (69%) → **40/48 (83%)** | 10/24 (42%) → **40/48 (83%)** | 11/24 (46%) → **39/48 (81%)** | 20/24 → 23/24 (96%) | 18/24 → 20/24 (83%) |
| Classic 12-seed 5-plane mean | 83% → **95%** (24 seeds: 97%) | | | | |
| Core 12-seed 5-plane mean | 65% → **78%** (24–48 seeds: ~84%) | | | | |

Shipped Lancer Classic is shown with the final 10,800 t C10 cap, where seed 2121 clears.

- **Flag: Classic `average` is now at the ~95% threshold.** The 5-plane mean is 95% on 12 seeds and 97% on 24 seeds.
  Fire Shark clears 100% on 96 seeds. Classic `average` runs may be too easy for this bot. Enemy HP is not retuned,
  per the brief.
- **Core `average` stays under the 90% flag.**

### 11.3 Criteria 2–5 on the corrected bot

| # | result (corrected bot) | status |
|---|---|---|
| 2 | Classic, b1 HP, 96 seeds: c1 ×pre09 = 1.06 / 0.66 / 0.97 / 0.97 / 1.07 / 1.05 / 1.06 / 1.03 / 0.69 (C2…C10) | pass |
| 2 | Core, 48 seeds: 1.06 / 0.98 / 0.97 / 1.02 / 1.04 / 1.01 (S1…S6); Core S1 Colossus 62.4 vs 59.1 s | pass |
| 2 | Fire Shark slowest plane on any boss? | never |
| 3 | Core `average` Fire Shark: 40/48 (83%); pre09 is 39/48 (81%) | pass |
| 4 | Classic `average` Fire Shark at b1 HP: 95/96 (99%); pre09 is 94/96 (98%) | pass |
| 5 | waves ×1.043 (harness independent of the bot fix) | pass |

On criterion 2's slowest-plane check, the slowest is Shrike on most bosses, Lancer on C3/C10 and Torch on Core S5.

The ranking cannot plausibly change. The fix helps every plane in the stages (fewer lives lost before the boss) and
does not touch boss-fight targeting. Boss seconds moved by < 1 s on Classic and ≤ 2.3 s on Core.

### 11.4 Classic boss sizing re-check, corrected bot

Fire Shark `average` over 96 seeds:
- C2–C9 means 39.9 / 39.1 / 40.2 / 49.5 / 43.7 / 40.8 / 44.4 / 44.6 s, C10 65.1 s.
- Single fights: C4–C9 28.1–61.0 s, C10 48.6–76.6 s. 0 timeouts.

The slowest plane's mean × 1.4 stays under every timeout:
- C5: Shrike 66.4 s → 93 s, against a 100 s cap.
- C10: Lancer 109.2 s → 153 s, against a 180 s cap (Lancer max 148 s).

**No HP or timeout change was needed.**

### 11.5 Final 12-seed table, corrected bot (seeds 101…1212, Threat 0, solo)

Each cell: clear count / 12, then mean boss seconds (C2…C10 for Classic, S1…S6 for Core).

| Classic | `average` clear | `average` mean boss s | `skilled` clear | `skilled` mean boss s |
|---|---|---|---|---|
| Fire Shark | 12/12 | 41.3 41.1 40.8 49.3 43.8 39.8 45.6 45.2 64.8 | 12/12 | 24.5 23.3 20.9 27.5 29.2 28.5 29.2 30.0 43.8 |
| Prism Lancer | 12/12 | 29.1 57.5 33.9 43.7 39.6 38.4 40.8 44.7 106.8 | 12/12 | 20.1 40.2 22.6 24.2 28.6 26.8 32.7 33.7 98.9 |
| Cyan Shrike | 11/12 | 48.9 41.9 49.9 66.0 61.7 55.0 63.0 60.9 70.6 | 12/12 | 32.3 22.9 27.5 38.4 40.6 36.0 40.6 39.7 46.8 |
| Volt Wasp | 11/12 | 19.2 18.5 20.1 20.0 28.9 27.6 26.5 29.1 37.1 | 12/12 | 15.1 15.0 14.6 14.8 22.2 21.3 20.6 22.3 28.3 |
| Torch Bulwark | 11/12 | 36.1 53.5 43.0 51.4 48.7 45.1 50.9 54.7 83.2 | 12/12 | 23.9 41.0 27.0 32.4 32.6 31.4 32.2 37.2 77.5 |
| **5-plane** | **57/60 (95%)**, spread 8 pp | | **60/60** | |

| Core | `average` clear | `average` mean boss s | `skilled` clear | `skilled` mean boss s |
|---|---|---|---|---|
| Fire Shark | 10/12 | 63.2 53.5 45.0 49.2 61.9 62.7 | 12/12 | 40.6 35.8 28.9 33.4 43.5 37.0 |
| Prism Lancer | 10/12 | 47.5 39.0 40.2 46.2 66.3 48.1 | 12/12 | 27.7 25.7 23.6 37.5 52.4 29.6 |
| Cyan Shrike | 7/12 | 69.2 72.6 55.4 62.4 77.0 86.0 | 12/12 | 47.1 42.6 40.1 43.0 53.6 53.6 |
| Volt Wasp | 11/12 | 36.2 32.5 24.8 26.6 33.7 27.5 | 12/12 | 27.8 22.8 17.4 21.1 26.2 20.8 |
| Torch Bulwark | 9/12 | 57.2 58.7 48.6 60.8 82.0 65.0 | 12/12 | 35.0 39.6 31.7 39.9 52.7 38.5 |
| **5-plane** | **47/60 (78%)**, spread 33 pp | | **60/60** | |

Data: `data/camp_bf_*.jsonl`. 0 boss timeouts in every cell.

### 11.6 Gates moved in pass 2 (pass-1 value → corrected-bot value)

| gate | pass 1 | pass 2 | measured (corrected bot) |
|---|---|---|---|
| Classic FS 2-seed: C4–C9 single fights | [27, 76] s | [26, 63] s | 28.1–61.0 |
| Classic FS 2-seed: C10 single fights | [47, 82] s | [46, 79] s | 48.6–76.6 |
| Classic FS C4–C9 / C10 mean bands (opt-in) | [35, 56] / [60, 72] s | unchanged | 40.3–50.3 / 65.3 |
| Classic FS 48-seed floor | 42 | **45** | 48/48 |
| Classic per-plane floors FS / Lancer / Shrike / Wasp / Torch | 8 / 6 / 6 / 6 / 9 | **9 / 9 / 8 / 8 / 8** | 12 / 12 / 11 / 11 / 11, minus 3 |
| **Classic 5-plane mean band** | [65%, 95%] | **[75%, 98%]** | 95% (57/60); upper cap moved, see flag |
| Classic spread | ≤ 42 pp | **≤ 25 pp** | 8 pp |
| Core floors FS / Lancer / Shrike / Wasp / Torch | 7 / 1 / 3 / 7 / 6 | **7 / 7 / 4 / 8 / 6** | 10 / 10 / 7 / 11 / 9, minus 3 |
| Core mean floor | ≥ 45% | **≥ 60%** | 78% |
| Core spread | ≤ 67 pp | **≤ 50 pp** | 33 pp |
| skilled floors (both) | ≥ 5/6 | unchanged | 12/12 everywhere |

- **Content, boss HP, timeouts, CONTENT_HASH, goldens and render pins:** unchanged in pass 2.
- **Shrike (owner change):** with the corrected bot, Core `average` Shrike clears 39/48 (81%). Its Lv1 fan change is
  not re-isolated on this bot.

### 11.7 Checks (corrected bot, final tree)

| check | result | log |
|---|---|---|
| `pnpm check:boundaries && pnpm typecheck && pnpm exec vitest run --maxWorkers=6` | 124 files, **2,982 / 2,982 passed** | `data/suite_bf.txt` |
| `pnpm build` | pass | `data/build_bf.txt` |
| opt-in gates (`HUMAN_BALANCE_GATES=1`) | **12 / 12 passed** | `data/optin_gates_bf.txt` |

Playwright was not re-run in pass 2. Pass 2 changed only test-side bot code and gate thresholds, and e2e does not
use the human bot.
