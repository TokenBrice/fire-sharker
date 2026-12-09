# Wave 7 (`p2`): Classic Stage 1 & Classic Stage 6 Terrain Overhaul

Captures: `?v8art=1`, port 4602, seed 7. Own art only (`1.3 MB`).
PixelLab spend: **130 / 250** subscription generations (`$0.00` USD touched; all cached under gitignored `agents/graphics-review/phase1/p1c/raw/p2_*`).
Look-and-fix rounds: **5** for Classic S1, **3** for Classic S6.

## Before vs After Metrics (`--hold-fire`, `270×360`)

| Frame | V p05 (before → after) | V p95 (before → after) | %V>0.6 (before → after) | macro σV (before → after) | macro/micro (before → after) |
|---|---:|---:|---:|---:|---:|
| `classic-s1-start` | 0.29 → 0.26 | 0.84 → 0.84 | 46% → 45% | 0.178 → 0.188 | 2.07 → 2.10 |
| `classic-s1-mid` | 0.13 → **0.10** | 0.84 → 0.84 | 66% → **32%** | 0.105 → **0.155** | 0.64 → **0.90** |
| `classic-s1-at2450` | 0.24 → **0.10** | 0.84 → 0.84 | 75% → **30%** | 0.146 → **0.167** | 1.46 → 1.15 |
| `classic-s1-late` | 0.13 → **0.10** | 0.84 → 0.84 | 76% → **29%** | 0.157 → **0.182** | 1.24 → 1.21 |
| `classic-s6-start` | 0.24 → **0.16** | 0.86 → 0.84 | 76% → **69%** | 0.147 → **0.188** | 1.27 → 1.26 |
| `classic-s6-mid` | 0.24 → **0.11** | 0.86 → **0.81** | 79% → **54%** | 0.139 → **0.230** | 1.33 → **1.66** |
| `classic-s6-late` | 0.17 → **0.11** | 0.89 → **0.87** | 50% → **48%** | 0.170 → **0.196** | 1.03 → 1.02 |
| `classic-s6-boss` | 0.13 → **0.10** | 0.88 → **0.85** | 57% → **49%** | 0.197 → **0.211** | 1.35 → 1.28 |

## Evidence Boards
- `s1-before-after-ingame-1x.png` — Classic S1 `start / mid / at2450 / late` (before top, after bottom).
- `s6-before-after-ingame-1x.png` — Classic S6 `start / mid / late / boss` (before top, after bottom).
- `s1-full-strip-before-after-1x.png` — Classic S1 full-stage 1x strip (before left, after right).
- `s6-full-strip-before-after-1x.png` — Classic S6 full-stage 1x strip (before left, after right).
- `weapons-readability-5x2-1x.png` — All 5 weapons (`flamer`, `spread`, `beam`, `seeker`, `flame`) at Lv4 on S1 mid & S6 mid (magenta bullet min OKLab ΔE*100: 27.3 on S1, 27.9 on S6; CIELAB ΔE > 60).
