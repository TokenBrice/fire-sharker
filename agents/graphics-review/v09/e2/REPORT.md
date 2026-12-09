# v0.9 e2: Fire Shark `w50s` flank redesign + render pairing

Spec: `../m2/WEAPONS.md` §B (recommended `w50s`, render proposal) and §D changes 2-3. The task brief and WEAPONS.md
agree on every number; nothing had to be overridden.

## What changed
- `src/content/weapons.ts` `wpn_flamer` tiers, generated with the same rules as `m2/evidence/cf.ts` `flamerWide:w50s`:
  - flank share 40/45/50/50/50/50%;
  - one flank per side at Lv1-4, two at Lv5-6 (second pair `sweepPhaseTicks` 45 = half period);
  - sweep 12→100 Ang, `sweepPeriodTicks` 90 at every level;
  - flank radius 2,048 Fx at Lv1-3 and 2,304 Fx at Lv4-6, pierce 2 (3 at Lv6);
  - flank `rangeFx` 43,520/43,520/46,080/46,080/48,640/48,640 (170/170/180/180/190/190 px).
  - Core geometry, cadence and speeds are unchanged.
  - Per-volley damage is exactly unchanged: 950/1,500/2,200/3,000/4,020/5,400. `cf.ts` rounding gave 1,502 at Lv2 and
    4,022 at Lv5, so the core is trimmed by 1 there (Lv2 core 412, flank 338; Lv5 core 1,004, flank 503).
- `src/render/vfx.ts` `p1FlamerSegmentStyle`:
  - flanks use the 'med' ribbon at `FLAMER_FLANK_WIDTH_SCALE` 0.65 and `FLAMER_FLANK_ALPHA` 0.88;
  - tail fade over the last 20% of reach only;
  - the 56-96 px lateral fade and heat shimmer are removed;
  - core styling, nose clip and stitching are unchanged.
  - Additive glow follows the existing `coreAddAlpha × alpha²`.

## Sim: before → after (m2 `bench`/`boss` harness, bare tier, `data/`)
Delivered HP/s on a 10 px dummy at dx = 0 / 40 / 80 / 120 px to the side, **gap 120 px**:

| | before | after |
|---|---|---|
| Lv1 | 190 / 0 / 0 / 0 | 116.7 / 20.7 / 13.5 / 0 |
| Lv2 | 300 / 0 / 0 / 0 | 169.5 / 36.8 / 24 / 0 |
| Lv3 | 340 / 17.5 / 15 / 11.3 | 227.7 / 60 / 39.1 / 0 |
| Lv4 | 448 / 19.8 / 18.2 / 15.2 | 310.5 / 81.8 / 53.3 / 0 |
| Lv5 | 560 / 29.3 / 29.3 / 26.8 | 414.7 / 113.7 / 74.4 / 0 |
| Lv6 | 800 / 33.6 / 33.6 / 28 | 557.6 / 152.6 / 99.9 / 0 |

- At gap 60, Lv6 goes 800/72.8/53.2/19.6 → 646.7/208.6/0/0. At gap 200, the sides are 0 at Lv1-4 by design.
- After equals the `flamerWide:w50s` counterfactual to 0.1 HP/s, except Lv2/Lv5 (−0.4, the rounding fix above).
- Centre single-target DPS (`S_120_0`): 190/300/340/448/560/800 → 116.7/169.5/227.7/310.5/414.7/557.6.
- Moving target, pilot tracking (`MOVT`): 17.1/25.5/39.6/52.1/63.2/88.1 → 25.5/41/63.8/87/115.6/155.3.

Boss ticks, perfect bot, seeds 1+2, Lv3/4/5/6:

| boss | before | after |
|---|---|---|
| C2 Gantry | 1422/1184/920/666 | 1588/1230/927/648 |
| C3 Battleship | 1570/1187/930/721 | 1728/1234/926/702 |
| C4 Rail Dome | 1574/1300/1060/774 | 1712/1390/1066/770 |
| S1 Colossus | 1446/1050/892/591 | 1656/1225/832/655 |
| S2 Dreadnought | 2062/1531/1245/936 | 2364/1805/1374/1067 |

Bosses are **+6.6% slower on average** (−6.7% to +17.9% per cell); WEAPONS.md predicted about +7%.

## Readability (never measured before)
- **Method.**
  - `flankCapture.mjs` uses the tools/gfx frozen-clock bridge, builds before and after, and captures Lv4 and Lv6 on the
    Classic S2 and Core S1 boss fights.
  - Each run is 48 frames, 5 ticks apart. The pilot holds still at spawn, so aimed bullets cross the flanks.
  - Each frame's JSON records every bullet position and the renderer's `getCoverageStats`.
  - `flankReadability.exp.ts` uses the `bulletContrast.test.ts` conventions: OKLab ΔE×100, bullet-band body pixels,
    raw + 3 CVD simulations, floor 12.
  - It compares body pixels with the flame pixels in a ring 1.5-4 px around each bullet. It counts bullets with ≥ 20%
    flame in the ring, in the flank zone (ahead of the pilot, 12-110 px to the side).

| run | L4 cov mean/peak % | flame px mean % | bullets on flank | ΔE min raw / deut / prot / trit | trit median |
|---|---|---|---|---|---|
| before Lv4 | 6.2 / 8.4 | 7.3 | 16 | 26.9 / 21.1 / 24.8 / 7.7 | 11.4 |
| after Lv4 (α 0.88) | 5.9 / 7.0 | 7.5 | 24 | 26.6 / 21.3 / 25.0 / 6.2 | 11.4 |
| before Lv6 | 8.3 / 10.4 | 8.2 | 18 | 26.8 / 20.3 / 24.7 / 7.5 | 12.2 |
| after Lv6 (α 0.88) | 8.2 / 9.4 | 8.8 | 22 | 24.7 / 20.0 / 24.5 / 6.6 | 10.9 |

- **Coverage does not rise.** The reach clamp offsets the opaque flanks. The "20-25%" estimate in WEAPONS.md did not
  materialise.
- **Bullet bodies stay whole on flames.** L6 bullets sit above the L4 fire: the median body is 34-36 px on flame and
  28 px off it.
- **Raw, deuteranopia and protanopia pass** with a margin of 2× or more.
- **Tritanopia is below 12 against any orange flame, before and after**, and also on the centre core. Reducing flank
  alpha does not move it, measured on identical sim frames:
  - α 0.75: trit min 6.4 / 6.5 (Lv4 / Lv6);
  - α 0.62: trit min 6.7 / 6.7.
  - So the shortfall comes from the palette (magenta against orange under tritan simulation), not from flank opacity.
- **Final values: α 0.88, width 0.65** (both unchanged by the readability check).
- Raw rows: `data/readability_*.jsonl`. PNGs: `png/{before,after}-L{4,6}-*.png` (rows 100-360 of the playfield, 2×).

## Not measured
Waves/campaign play (m2 `waves` harness) after the change; per-overhaul profiles (bench rows exist only for bare in
`data/`); tritan contrast for the flame palette vs. bullets as a design target.
