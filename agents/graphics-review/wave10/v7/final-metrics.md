# Wave 10 v7: final metric table (legacy look vs final vs the 1990 original)

**Build:** `cf28ccb` (`v08/graphics`), `pnpm install --offline --frozen-lockfile && pnpm build`.
**Captures (gitignored):** `pnpm gfx:capture -- --port 4920`, 1920×1080, seed 7, scroll-teleport checkpoints, **mid** checkpoint for all 16 stages:
- final, firing: `--label v7-final` (default look, no query; MK-I Fire Shark, flamer LV4);
- final, hold-fire: `--label v7-hold --hold-fire`;
- legacy, firing: `--label v7-legacy --query v8art=0`;
- legacy, hold-fire: `--label v7-legacy-hold --hold-fire --query v8art=0`.

**Metrics:** `pnpm gfx:metrics -- <dir> --match mid-canvas --summary --json …`, plus `--ref /home/ahirice/Documents/git/fire-sharker/agents/graphics-review/ref-original` (read in place, as in `phase0/baseline-metrics.md`; nothing copied).
Playfield resampled to 270×360 (macro block 18 px). The reference frames are 240×210 native crops (macro block 16 px).
Columns: mean saturation; value p05/p95; share of pixels with V > 0.6; colours covering 95% of pixels (3-bit/channel); unique colours; σ of block-mean V (macro), mean in-block σV (micro), and their ratio.
Sea = Classic 2, 3, 8 and Core 2 mid (the harness `OPEN_SEA` tag); land = the other 12 (Core 5's frozen sea counts as land here, as in the harness).

**Baseline caveat.** `?v8art=0` on this commit is not the pre-overhaul game. It keeps the Phase 0/4 changes that are not behind the flag: the opaque v0.8 flamer, rimmed and strobed bullets, and no haze. The legacy *firing* rows therefore carry the new flamer, which lifts V p95 to 0.84.
**The honest "before" is the legacy hold-fire row** (old terrain and old units, no player fire). For context, the true pre-overhaul baseline at `492cd84` (`phase0/baseline-metrics.md`, firing, all 48 non-boss frames) was: S 0.31, V p05 0.15, V p95 0.47, %V>0.6 3%, cols95 14, uniq 9,380, macro/micro 0.82.

### Table A — per stage, mid, hold-fire (terrain + units; legacy → **final**)

| stage | S | Vp05 | Vp95 | %V>.6 | cols95 | uniq | macroσV | microσV | mac/mic |
|---|---|---|---|---|---|---|---|---|---|
| classic-s1 | 0.15 → **0.36** | 0.11 → **0.10** | 0.43 → **0.84** | 1% → **32%** | 11 → **16** | 2961 → **593** | 0.038 → **0.155** | 0.090 → **0.172** | 0.42 → **0.90** |
| classic-s2 (sea) | 0.36 → **0.88** | 0.18 → **0.12** | 0.48 → **0.54** | 0% → **4%** | 8 → **10** | 6511 → **270** | 0.041 → **0.067** | 0.086 → **0.106** | 0.48 → **0.63** |
| classic-s3 (sea) | 0.78 → **0.87** | 0.36 → **0.17** | 0.75 → **0.66** | 28% → **6%** | 17 → **18** | 14574 → **592** | 0.050 → **0.071** | 0.097 → **0.114** | 0.52 → **0.62** |
| classic-s4 | 0.36 → **0.53** | 0.14 → **0.10** | 0.41 → **0.84** | 0% → **41%** | 7 → **19** | 2459 → **640** | 0.060 → **0.201** | 0.063 → **0.190** | 0.96 → **1.06** |
| classic-s5 | 0.25 → **0.50** | 0.17 → **0.13** | 0.40 → **0.82** | 0% → **47%** | 9 → **27** | 2911 → **801** | 0.042 → **0.197** | 0.051 → **0.144** | 0.83 → **1.37** |
| classic-s6 | 0.51 → **0.47** | 0.20 → **0.11** | 0.89 → **0.81** | 68% → **54%** | 13 → **15** | 2142 → **486** | 0.179 → **0.231** | 0.111 → **0.139** | 1.62 → **1.66** |
| classic-s7 | 0.21 → **0.40** | 0.12 → **0.10** | 0.33 → **0.85** | 1% → **25%** | 7 → **18** | 2171 → **624** | 0.038 → **0.177** | 0.061 → **0.162** | 0.62 → **1.09** |
| classic-s8 (sea) | 0.77 → **0.84** | 0.29 → **0.15** | 0.73 → **0.89** | 8% → **11%** | 16 → **28** | 14596 → **1315** | 0.050 → **0.125** | 0.110 → **0.153** | 0.45 → **0.82** |
| classic-s9 | 0.29 → **0.27** | 0.11 → **0.11** | 0.48 → **0.83** | 1% → **65%** | 9 → **24** | 2872 → **372** | 0.067 → **0.205** | 0.084 → **0.144** | 0.80 → **1.42** |
| classic-s10 | 0.22 → **0.44** | 0.10 → **0.07** | 0.36 → **0.74** | 2% → **10%** | 11 → **25** | 4896 → **972** | 0.054 → **0.137** | 0.088 → **0.135** | 0.61 → **1.01** |
| core-s1 | 0.37 → **0.51** | 0.20 → **0.11** | 0.40 → **0.83** | 0% → **21%** | 8 → **24** | 3710 → **1049** | 0.044 → **0.136** | 0.041 → **0.134** | 1.08 → **1.01** |
| core-s2 (sea) | 0.76 → **0.77** | 0.33 → **0.14** | 0.73 → **0.83** | 25% → **21%** | 25 → **31** | 13585 → **1675** | 0.070 → **0.090** | 0.091 → **0.169** | 0.76 → **0.53** |
| core-s3 | 0.21 → **0.40** | 0.12 → **0.10** | 0.39 → **0.83** | 0% → **21%** | 9 → **15** | 4098 → **547** | 0.035 → **0.147** | 0.068 → **0.193** | 0.52 → **0.77** |
| core-s4 | 0.38 → **0.62** | 0.22 → **0.08** | 0.46 → **0.84** | 0% → **43%** | 7 → **21** | 3334 → **472** | 0.051 → **0.191** | 0.049 → **0.175** | 1.03 → **1.09** |
| core-s5 | 0.13 → **0.53** | 0.29 → **0.09** | 0.85 → **0.85** | 70% → **43%** | 17 → **10** | 5400 → **375** | 0.136 → **0.215** | 0.132 → **0.193** | 1.04 → **1.11** |
| core-s6 | 0.21 → **0.45** | 0.18 → **0.10** | 0.45 → **0.84** | 0% → **20%** | 8 → **20** | 4181 → **413** | 0.043 → **0.135** | 0.062 → **0.166** | 0.69 → **0.81** |

### Table B — group means, mid

| stage | S | Vp05 | Vp95 | %V>.6 | cols95 | uniq | macroσV | microσV | mac/mic |
|---|---|---|---|---|---|---|---|---|---|
| legacy, hold-fire — all 16 | 0.37 | 0.19 | 0.53 | 13% | 11 | 5650 | 0.062 | 0.080 | 0.78 |
| legacy, hold-fire — land 12 | 0.27 | 0.16 | 0.49 | 12% | 10 | 3428 | 0.066 | 0.075 | 0.85 |
| legacy, hold-fire — sea 4 | 0.67 | 0.29 | 0.67 | 15% | 16 | 12316 | 0.053 | 0.096 | 0.55 |
| **final, hold-fire** — all 16 | 0.55 | 0.11 | 0.80 | 29% | 20 | 700 | 0.155 | 0.156 | 0.99 |
| **final, hold-fire** — land 12 | 0.45 | 0.10 | 0.83 | 35% | 20 | 612 | 0.177 | 0.162 | 1.11 |
| **final, hold-fire** — sea 4 | 0.84 | 0.15 | 0.73 | 11% | 22 | 963 | 0.088 | 0.136 | 0.65 |
| legacy, firing (flamer LV4) — all 16 | 0.39 | 0.20 | 0.84 | 18% | 24 | 9322 | 0.115 | 0.104 | 1.13 |
| legacy, firing (flamer LV4) — land 12 | 0.31 | 0.17 | 0.83 | 17% | 21 | 6636 | 0.123 | 0.101 | 1.25 |
| legacy, firing (flamer LV4) — sea 4 | 0.66 | 0.30 | 0.89 | 20% | 33 | 17381 | 0.088 | 0.115 | 0.77 |
| **final, firing (flamer LV4)** — all 16 | 0.55 | 0.12 | 0.88 | 32% | 38 | 4594 | 0.168 | 0.166 | 1.02 |
| **final, firing (flamer LV4)** — land 12 | 0.47 | 0.11 | 0.88 | 38% | 37 | 4517 | 0.184 | 0.173 | 1.08 |
| **final, firing (flamer LV4)** — sea 4 | 0.82 | 0.16 | 0.86 | 14% | 42 | 4823 | 0.118 | 0.145 | 0.83 |
| 1990 original — mixed land/sea (demo 3–6) | 0.62 | 0.05 | 0.82 | 39% | 23 | 3581 | 0.232 | 0.130 | 1.79 |
| 1990 original — open sea (demo 1,2,7,8) | 0.84 | 0.14 | 0.49 | 3% | 14 | 3015 | 0.045 | 0.098 | 0.44 |

### Table C — 1990 original frames (240×210 native crop)

| stage | S | Vp05 | Vp95 | %V>.6 | cols95 | uniq | macroσV | microσV | mac/mic |
|---|---|---|---|---|---|---|---|---|---|
| fireshark_md_demo_3 | 0.65 | 0.02 | 0.82 | 38% | 21 | 3101 | 0.235 | 0.117 | 2.01 |
| fireshark_md_demo_4 | 0.79 | 0.15 | 0.83 | 24% | 28 | 3767 | 0.188 | 0.117 | 1.60 |
| fireshark_md_demo_5 | 0.45 | 0.02 | 0.84 | 58% | 20 | 3641 | 0.258 | 0.140 | 1.84 |
| fireshark_md_demo_6 | 0.60 | 0.01 | 0.82 | 36% | 23 | 3814 | 0.249 | 0.147 | 1.69 |
| fireshark_md_demo_1 | 0.89 | 0.16 | 0.54 | 4% | 15 | 2978 | 0.066 | 0.106 | 0.62 |
| fireshark_md_demo_2 | 0.66 | 0.13 | 0.51 | 4% | 19 | 3188 | 0.079 | 0.100 | 0.79 |
| fireshark_md_demo_7 | 0.88 | 0.13 | 0.49 | 3% | 15 | 3186 | 0.022 | 0.099 | 0.22 |
| fireshark_md_demo_8 | 0.93 | 0.15 | 0.44 | 0% | 6 | 2709 | 0.012 | 0.086 | 0.14 |

### Table D — per stage, mid, firing (default MK-I Fire Shark, flamer LV4; legacy → **final**)

| stage | S | Vp05 | Vp95 | %V>.6 | cols95 | uniq | macroσV | microσV | mac/mic |
|---|---|---|---|---|---|---|---|---|---|
| classic-s1 | 0.19 → **0.38** | 0.11 → **0.10** | 0.73 → **0.85** | 6% → **33%** | 23 → **31** | 7032 → **4458** | 0.117 → **0.163** | 0.119 → **0.179** | 0.99 → **0.91** |
| classic-s2 (sea) | 0.38 → **0.85** | 0.18 → **0.12** | 0.80 → **0.79** | 6% → **8%** | 20 → **30** | 11739 → **4184** | 0.105 → **0.114** | 0.113 → **0.124** | 0.93 → **0.92** |
| classic-s3 (sea) | 0.77 → **0.85** | 0.37 → **0.17** | 0.92 → **0.82** | 31% → **9%** | 33 → **36** | 19619 → **4859** | 0.070 → **0.102** | 0.111 → **0.124** | 0.63 → **0.82** |
| classic-s4 | 0.39 → **0.56** | 0.15 → **0.10** | 0.82 → **0.87** | 6% → **45%** | 19 → **39** | 5514 → **4647** | 0.116 → **0.205** | 0.091 → **0.193** | 1.28 → **1.07** |
| classic-s5 | 0.29 → **0.51** | 0.19 → **0.13** | 0.78 → **0.89** | 6% → **49%** | 20 → **46** | 6171 → **4408** | 0.114 → **0.204** | 0.082 → **0.151** | 1.38 → **1.35** |
| classic-s6 | 0.53 → **0.48** | 0.20 → **0.15** | 0.95 → **0.91** | 70% → **54%** | 24 → **31** | 4996 → **4835** | 0.176 → **0.228** | 0.120 → **0.155** | 1.46 → **1.47** |
| classic-s7 | 0.24 → **0.41** | 0.12 → **0.10** | 0.82 → **0.89** | 6% → **29%** | 18 → **41** | 5495 → **4313** | 0.119 → **0.190** | 0.094 → **0.172** | 1.26 → **1.11** |
| classic-s8 (sea) | 0.75 → **0.82** | 0.30 → **0.19** | 0.93 → **0.93** | 13% → **16%** | 34 → **54** | 19510 → **5454** | 0.088 → **0.154** | 0.127 → **0.158** | 0.69 → **0.97** |
| classic-s9 | 0.31 → **0.29** | 0.12 → **0.13** | 0.89 → **0.92** | 7% → **67%** | 22 → **44** | 6654 → **5051** | 0.122 → **0.202** | 0.106 → **0.147** | 1.14 → **1.37** |
| classic-s10 | 0.27 → **0.45** | 0.10 → **0.07** | 0.93 → **0.92** | 8% → **15%** | 29 → **46** | 8494 → **5223** | 0.133 → **0.171** | 0.120 → **0.156** | 1.11 → **1.10** |
| core-s1 | 0.39 → **0.53** | 0.20 → **0.11** | 0.80 → **0.85** | 6% → **25%** | 19 → **42** | 6457 → **3872** | 0.121 → **0.150** | 0.072 → **0.148** | 1.68 → **1.01** |
| core-s2 (sea) | 0.75 → **0.75** | 0.33 → **0.14** | 0.92 → **0.89** | 29% → **24%** | 44 → **48** | 18656 → **4796** | 0.089 → **0.104** | 0.106 → **0.175** | 0.84 → **0.60** |
| core-s3 | 0.26 → **0.43** | 0.12 → **0.10** | 0.78 → **0.85** | 6% → **24%** | 17 → **31** | 6523 → **4163** | 0.129 → **0.165** | 0.099 → **0.201** | 1.31 → **0.82** |
| core-s4 | 0.41 → **0.61** | 0.22 → **0.08** | 0.78 → **0.85** | 6% → **47%** | 15 → **31** | 6169 → **4722** | 0.107 → **0.182** | 0.079 → **0.190** | 1.34 → **0.95** |
| core-s5 | 0.15 → **0.51** | 0.32 → **0.09** | 0.89 → **0.90** | 74% → **46%** | 29 → **27** | 8859 → **4264** | 0.112 → **0.209** | 0.141 → **0.206** | 0.80 → **1.01** |
| core-s6 | 0.24 → **0.46** | 0.18 → **0.11** | 0.78 → **0.87** | 6% → **23%** | 17 → **35** | 7265 → **4250** | 0.115 → **0.142** | 0.089 → **0.176** | 1.28 → **0.80** |

## Reading: what the numbers show

1. **The value range now matches the original. It did not before.** On land, V p95 went from 0.49 to 0.83 (original 0.82) and %V>0.6 from 12% to 35% (original 39%). The legacy look was a murky mid-grey slab; the final look has the original's bright share and highlight ceiling. The dark floor improved from V p05 0.16 to 0.10, but the original's is 0.05. **Its near-black shadow masses are the one value band we still under-use.**
2. **Per stage, the extremes remain.**
   - **Too bright:** C9 Glacier is 65% bright and C6 Dune Fortress 54%.
   - **Darker than the original:** C10 (10%), Core 1, 3 and 6 (20–21%) and C7 (25%).
   - **Brightest frame:** C8 mid's V p95 of 0.89 (pale atoll sand rings and wake foam).

   None of these is out of range for a stage identity. Snow is meant to be bright and a citadel dark.
3. **Saturation rose from 0.27 to 0.45 on land (original 0.62) and from 0.67 to 0.84 on sea (original 0.84).** The sea now matches the original exactly. Land sits deliberately below the Mega Drive's punchier greens and browns; C9 (0.27) and C1 (0.36) are the lowest.
4. **Palette breadth is now level with the original.** cols95 is 20 for both land and sea (original 23 land, 14 sea); legacy was 10–16.
5. **Contrast structure has improved but is still the largest gap.**
   - **Macro:** land macro σV rose from 0.066 to 0.177 (original 0.232), so big light/dark shapes are 2.7× stronger than in legacy but still about 25% weaker than the original.
   - **Micro:** micro σV is 0.162, *above* the original's 0.130. Our land carries more fine texture than the 1990 tiles and less big-shape contrast.
   - **Ratio:** land macro/micro is 1.11 (legacy 0.85, original 1.79). By stage, C6 (1.66), C9 (1.42) and C5 (1.37) come closest; C1 (0.90), Core 3 (0.77) and Core 6 (0.81) are still "busy-flat".
   - **What the eye agrees with:** the remaining terrain weakness is composition, meaning too few dark masses per screen and lane-like layouts, not texture.
6. **Firing costs little.** With the default flamer at LV4, %V>0.6 rises 3 points (land 35→38%) and macro/micro barely moves (1.11→1.08). v3 measured flamer coverage up to 23% at LV6 when it "carpeted" the screen; the tamed flamer no longer floods the value statistics. Unique colours jump from about 700 to 4,600 because additive glow blends colours. That is expected and not a palette problem.

## What the numbers do not show

- **macro/micro is a land diagnostic only.**
  - **Sea:** on water it measures cloud-shadow blobs and wave weave, not composition. The original's open-sea frames score 0.14–0.79 because they are near-empty water. Our sea frames score 0.53–0.82 because they contain islands, piers and ships (C8 0.82, Core 2 0.53). Neither number means better or worse.
  - **Core 2:** its *drop* from 0.76 to 0.53 is the woven sea replacing a noisy procedural one. It is an improvement, despite the lower number.
- **Unique colours are not a quality axis.** The legacy 3–15k came from gradients and procedural noise. The final 400–1,700 is clean, palette-locked pixel art. The original's ~3.5k is inflated by emulator capture scaling (the frames carry a "Video resized" overlay). Do not chase the original's count.
- **Silhouette, readability and lookalikes are not measured.** Medals piling up in the shot column, enemy/landmark lookalikes, the floating Core 5 bridge slab, staircase edges and repetition between checkpoints are all invisible to these statistics. See `FINAL_REVIEW.md`.
- **These are single frames at seed 7.** One frame per stage at mid is noisy, especially for stages whose mid lands on an unrepresentative chunk (C8 mid on bright atolls; Core 2 mid on a dense pier cluster). Use the group means for direction and the per-stage rows only as flags.
- **Hold-fire still includes enemies, enemy bullets and medals.** Masks are not generated yet (`computeMetrics` mask hook), so "terrain" numbers are terrain plus units.
