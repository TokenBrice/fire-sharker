# PixelLab P10 R&D Probe Verdict — Small 16-Dir Units (Lane W1E)

- **Date:** 2026-12-17
- **Base SHA:** `0ee20528a10877c1d77ee70eedf63eed20f87f1e`
- **Lane / Budget:** `W1E` — **`74 / 150` gens spent** (`76` gens unspent, returned to reserve; `$10.00` USD credit untouched; 19/19 calls billed `type: "generations"`).
- **Targets (read-only on `assets/`):**
  - `v8s_aegis_ace` (`assets/sprites/c-small`, Track S `tools/pixelmask`, `28×28`, 16 dirs)
  - `v8l_light_tank_hull` (`assets/sprites/s2-ground`, Track L `tools/spritegen`, `42×42`, 16 dirs)
- **Probe script:** `tools/artgen/probe_w1e_16dir.mjs` (`--generate` cached, `--build` offline read-only on `assets/`).
- **Visual evidence (gitignored scratch):** `agents/pixellab-upgrade/w1e/comparison_4x.png`, `agents/pixellab-upgrade/w1e/sheets/{aegis_base_v1_4x,tank_base_v1_4x,tank_base_v2_4x,aegis_shortlist_8x,tank_v2_shortlist_6x}.png`, `agents/pixellab-upgrade/w1e/{metrics.json,usage-ledger.jsonl,balance-log.jsonl}`.

---

## **VERDICT: FAIL** (Multi-Direction Rotation) — `0°` Base Only: **PASS (Conditional)**

| Scope | Verdict | Summary |
| --- | --- | --- |
| Small fighters — 8/16-dir (`/create-8-direction-object` or `/rotate`) | **FAIL** | `/create-8-direction-object` outputs crisp palette-locked art, but uses an oblique `high top-down` (~50–53°) camera pitch (not 90° orthographic), shrinks volume by 25.8%, introduces 5.8× higher opaque-area CV, and outputs only 8 directions. `/rotate` breaks completely into standing 3D statues. |
| Tank hulls — 8/16-dir (`/create-8-direction-object` or `/rotate`) | **FAIL** | `/create-8-direction-object` exposes vertical oblique side treads on `NE/E/SE/SW/W/NW` (~50–56° pitch) and squashes the turret ring into an oval, breaking alignment with the 90° overhead `v8l_light_tank_turret` and failing `s2GroundPack.test.ts` (`darkEdgeFrac`, `lit`, `orphans`). `/rotate` additionally flips `E`/`W` facing and erases the turret ring on `S`. |
| `0°` north base only (`/generate-image-v2`) | **PASS (conditional)** | Native `1×` crisp pixel art, exact `units.json` sub-palette (`0` off-palette pixels raw), pure 90° orthographic, `0.0–0.6%` alpha asymmetry, 36–64 candidates/call. Conditional on `reference_images` when preserving a non-generic silhouette (e.g. `aegis_ace` drifted from heater-shield to delta jet) and aspect-tuned sizing for `s2-ground` bbox gates. |

**Conclusion:** v0.8 Gate G2 and `D-038` remain valid for multi-frame units. PixelLab v2's `/create-8-direction-object` has improved dramatically over v0.8's turret trial (and would shine in a 3/4 `high top-down` RPG/tactics game), **but** PixelLab's API literally lacks a `90°` orthographic view (`CameraView` / `view` only accept `side`, `low top-down`, `high top-down`) and lacks a 16-direction endpoint.

---

## 1. Exact Measured Generation Costs

All 19 calls logged in `agents/pixellab-upgrade/w1e/usage-ledger.jsonl` billed `usage.type === "generations"`. Global account balance started at **`3,863.9` gens** (`$10.00` USD) and ended at **`3,444.9` gens** (`$10.00` USD) immediately after the final call; note that parallel Wave 1 lanes (`W1A–W1D`) drew against the same subscription during long async polls (`~108–132 s`) and 3 of the 14 `/rotate` calls, so both `usage` (authoritative per-call charge) and `before - after` balance deltas are reported.

| Endpoint | Input / Canvas | Output / Call | Calls | Exact `usage` (gens/call) | Total `usage` (gens) | Observed `before - after` `getBalance()` delta |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `/generate-image-v2` (async) | `32×32` (`aegis_ace` v1) | 64 PNGs (`8×8` grid) | 1 | **10** | 10 | `10` (isolated: `3863.9 -> 3853.9`) |
| `/generate-image-v2` (async) | `34×38` / `38×34` (`tank` v1, v2) | 36 PNGs (`6×6` grid) | 2 | **15** | 30 | `80`, `75` *(+65 / +60 from concurrent Wave 1 lanes during 132s / 108s polls)* |
| `/create-8-direction-object` (async) | `28×28` ref (`aegis_ace`) | 8 PNGs (`28×28`) | 1 | **10** | 10 | `80` *(+70 concurrent during 109s poll; matches OpenAPI `10–25` floor)* |
| `/create-8-direction-object` (async) | `42×42` ref (`tank`) | 8 PNGs (`42×42`) | 1 | **10** | 10 | `60` *(+50 concurrent during 111s poll)* |
| `/rotate` (sync) | `32×32` (`aegis_ace`, 7 dirs) | 1 PNG (`32×32`) | 7 | **1** | 7 | `1, 1, 1, 1, 1, 1, 1` (7/7 isolated) |
| `/rotate` (sync) | `64×64` (`tank`, 7 dirs) | 1 PNG (`64×64`) | 7 | **1** | 7 | `1, 11*, 1, 11*, 1, 1, 16*` (4/7 isolated = `1`; `*` +10/+10/+15 concurrent) |
| **Total W1E** | — | — | **19** | — | **74** | USD credit unchanged at **`$10.00`** on every call |

> **Billing note for Wave 2/3 coordinator:** `docs/plans/pixellab-visual-upgrade.md` listed `/generate-image-v2` as a flat `10` gens/call. Both `34×38` and `38×34` (`36–41 px` max-dim bucket, 36 candidates) actually billed **`15` gens/call**, whereas `32×32` (`<= 32 px`, 64 candidates) billed **`10` gens/call**. Keep `estCost >= 15` (and re-check `usage`) for `> 32 px` `/generate-image-v2` jobs.

### Why 16-dir `/rotate` odd angles were stopped early
The 8 odd `22.5°` `/rotate` calls (`aegis-rot-16` + `tank-rot-16`, `16` gens total) were intentionally skipped after all 7 cardinal/intercardinal `/rotate` calls on both units failed catastrophically (standing 3D silhouette distortion on `aegis_ace`; wrong projection, flipped `E`/`W`, and missing turret ring on `tank`), saving `76` gens under the `150`-gen cap.

### Projected Cost — Full 8 Small Fighters + 2 Tank Hulls
Canvas sizes checked in manifests:
- **8 small fighters** (all fit `32×32` base @ `10` gens, 16 dirs required): `c-small` (`v8s_carrier_ace`, `v8s_aegis_ace`, `v8s_cryo_interceptor`, `v8s_foundry_interceptor`, all `28×28`); `s2-small` (`v8s_scout_fighter` `26×26`, `v8s_flank_interceptor` `28×28`, `v8s_mirage_ace` `28×28`, `v8s_dune_skimmer` `26×26`).
- **2 tank hulls** (16 dirs required): `v8l_light_tank_hull` (`42×42`, base `15` gens @ `38×34`, `8dir` `10` gens), `v8l_heavy_tank_hull` (`58×58`, est. base `15–20` gens, `8dir` `10–15` gens per OpenAPI `10–25` tier).

| Pipeline Option | 8 Fighters (no reroll) | 2 Tank Hulls (no reroll) | Total Min | Realistic (+~0.5 reroll/unit) | Usable? |
| --- | ---: | ---: | ---: | ---: | --- |
| `base + /create-8-direction-object` (**8-dir only**) | `8 × (10+10) = 160` | `2 × 15 + 10 + 15 = 55` *(50–65)* | **210–225** | ~280–340 | **No** (oblique pitch; 8-dir ≠ 16-dir) |
| `base + 15 × /rotate` (16-dir) | `8 × (10+15) = 200` | `2 × (15+15) = 60` *(60–65)* | **260–265** | ~330–370 | **No** (broken geometry/facing) |
| `base + 8-dir + 8 × /rotate` (16-dir hybrid) | `8 × (10+10+8) = 224` | `2 × 15 + 25 + 16 = 71` *(66–81)* | **290–305** | ~360–420 | **No** (oblique + broken odd frames) |
| `0°` base only (`/generate-image-v2`) | `8 × 10 = 80` | `2 × 15 = 30` *(30–35)* | **110–115** | ~170–190 | **Guide/static only** (needs external 16-dir pipeline) |

---

## 2. Curation & Quantitative Metrics

### Selected `0°` North Bases (from visual inspection of candidate sheets)
- **`aegis_ace`:** `w1e_aegis_base_v1/raw_3.png` (`32×32`, trimmed **`28×28`**, `418` opaque px, `0.0%` alpha asymmetry, `11` colors, `0` off-palette px raw, native `1×` grid). Chosen over 63 siblings (`raw_12`, `raw_16`, `raw_50` were runners-up) for crisp brass-gold collar/spine/wingtips, clear cyan glass canopy, and strong post-clean value hierarchy. Note: silhouette drifted from shipped convex heater-shield (`26×23`) toward a classic swept-delta jet (`28×28`).
- **`light_tank_hull`:** `w1e_tank_base_v1` (`34×38`) yielded 36 narrow candidates (`18–20×29`, failing `s2GroundPack.test.ts` width `[24, 30]`). One reroll `w1e_tank_base_v2` (`38×34`, explicit wide-squat prompt) yielded `30–34×32–34` hulls; selected **`raw_9.png`** (trimmed **`30×33`**, `953` opaque px, `0.6%` asymmetry, `8` raw / `9` cleaned colors, `0` off-palette px raw) — the only candidate hitting `s2-ground`'s `[24, 30] × [28, 34]` gate at native `1×` with zero scaling.

### Post-Cleaning & Consistency Metrics (8 Cardinal/Intercardinal Directions)
All PixelLab outputs were cleaned through `tools/artgen/clean.mjs` locked to the exact `units.json` sub-palettes (`aegis_ace`: 15 colors = `outline + aegis_slate + brass_bronze + glass`; `light_tank_hull`: 13 colors = `outline + armor_khaki + dark_metal + marking_yellow`), `orphanPasses: 2`, `removeStraySpecks: true`, `selectiveOutline: true`, `shadowThreshold: 0.08`.

| Set (`n = 8` even dirs) | `opaque` px mean (CV / spread) | `bboxArea` mean (CV / spread) | Centroid / BBox-Ctr drift | `litBias` (`>0` / `>0.08`, min) | `darkEdge30` mean `[min..max]` *(test `v<0.3`)* | `darkEdge22` mean *(`clean.mjs`)* | `orph8` total (max) | Raw `offPal` / max `cols` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Shipped `v8s_aegis_ace`** | **428** (0.93% / 1.87%) | 611.5 (2.21% / 4.42%) | 0.33 / 2.12 px | 8/8 / 8/8 (`+0.518`) | 0.39 `[0.329..0.443]` | 0.39 | 214 (34)* | 0 / 14 |
| PL `aegis` `8dir` (raw) | 310.3 (5.40% / 14.50%) | 585.0 (5.37% / 14.53%) | 2.94 / 1.12 px | 6/8 / 5/8 (`-0.361`) | 0.82 `[0.667..0.945]` | 0.82 | 100 (26) | 0 / 12 |
| PL `aegis` `8dir` (clean) | 310.3 (5.40% / 14.50%) | 585.0 (5.37% / 14.53%) | 2.94 / 1.12 px | 8/8 / 8/8 (`+0.210`) | 0.59 `[0.380..0.849]` | 0.56 | 9 (3) | 0 / 13 |
| PL `aegis` `/rotate` (raw) | 431.5 (5.81% / 20.16%) | 680.5 (9.72% / 28.80%) | 2.44 / 2.38 px | 7/8 / 5/8 (`-0.084`) | 0.66 `[0.558..0.744]` | 0.64 | 118 (32) | 3034 / 25 |
| PL `aegis` `/rotate` (clean) | 431.5 (5.81% / 20.16%) | 680.5 (9.72% / 28.80%) | 2.44 / 2.38 px | 8/8 / 8/8 (`+0.355`) | 0.63 `[0.570..0.684]` | 0.58 | 1 (1) | 0 / 12 |
| **Shipped `v8l_light_tank_hull`** | **812** (0.50% / 1.35%) | 1259 (33.52% / 67.04%)† | **0.34 / 0.00 px** | 8/8 / 8/8 (`+0.221`) | 0.62 `[0.518..0.736]` | 0.61 | **0 (0)** | 0 / 12 |
| PL `tank` `8dir` (raw) | 756.8 (3.33% / 7.80%) | 1036.6 (19.64% / 41.29%)† | 1.34 / 1.56 px | 4/8 / 1/8 (`-0.050`) | 0.98 `[0.946..1.000]` | 0.93 | 262 (47) | 0 / 10 |
| PL `tank` `8dir` (clean) | 756.8 (3.33% / 7.80%) | 1036.6 (19.64% / 41.29%)† | 1.34 / 1.56 px | 8/8 / **7/8 (`+0.065`)** | **0.87 `[0.805..0.944]`** | 0.64 | **31 (7)** | 0 / 11 |
| PL `tank` `/rotate` (raw) | 924.1 (2.60% / 8.87%) | 1240.3 (21.97% / 47.33%)† | 1.11 / 1.19 px | 8/8 / 5/8 (`+0.009`) | 0.94 `[0.805..1.000]` | 0.75 | 263 (81) | 6440 / 28 |
| PL `tank` `/rotate` (clean) | 924.1 (2.60% / 8.87%) | 1240.3 (21.97% / 47.33%)† | 1.11 / 1.19 px | 8/8 / 8/8 (`+0.128`) | **0.87 `[0.741..1.000]`** | 0.56 | **12 (3)** | 0 / 12 |

*\*`tests/render/artBible.test.ts` does not assert `orphans === 0` for `c-small`/`s2-small` (Track S relighting leaves 1px bevel speculars); `tests/render/s2GroundPack.test.ts` **does** assert `orphans === 0`, `0.35 <= darkEdgeFrac <= 0.85` (`v < 0.30`), and `lit > 0.08`.*
*†For a rotating rectangle, AABB area naturally grows at 45° (`27×31 = 837` vs `41×41 = 1681`, `67%` spread); `opaque` pixel count is the true volume-wobble metric. PixelLab tank's smaller `bboxArea` spread (`41.3%`) is caused by vertical oblique squashing of the diagonal frames (`40×31` instead of `41×41`).*
*All cleaned sets had `semi = 0`, `forbiddenMagenta = 0`, `offPalette = 0`, and `<= 13` colors. On `/rotate`, cropping back from `32→28` / `64→42` clipped minor spill (`aegis`: `E` 2 px, `W` 4 px; `tank`: `NE` 9 px, `SW` 5 px, `NW` 11 px).*

---

## 3. Honest Visual Critique (from `comparison_4x.png`)

1. **`/generate-image-v2` `0°` bases beat shipped art on surface craft.** Both `aegis_base_v1/raw_3` and `tank_base_v2/raw_9` are markedly richer and more readable as 16-bit Toaplan arcade sprites than the flat `v8s_aegis_ace` mask and bare `v8l_light_tank_hull` slab. `target_palette` produced zero off-palette pixels raw.
2. **`/create-8-direction-object` fails projection, scale, and pivot — not raw craft.**
   - **`aegis_ace` (`R2A`):** Every heading points correctly and keeps palette cohesion (`0` off-palette raw), **but** `N/S` trimmed to `25×25` while `E/W` squashed to `27×20` (`20/25 = 0.80`, ~53° oblique pitch). `E/W` draw a side-profile raised bubble canopy and vertical tail fin, whereas `N/S` read flat overhead. Total opaque area shrunk **25.8%** from the input (`418 -> 310` px mean), interior nose/thruster details shift across angles, and centroid shifts `±2.9 px` (`E` `x=11.07`, `W` `x=16.93`) as the delta wing orbits its bbox center. Raw lighting also failed NW consistency (`6/8`, min `-0.361`); `clean.mjs` fixes the 1px outer rim only, not interior shading.
   - **`light_tank_hull` (`R4A`):** Clean, cohesive 3/4 isometric tank hull (`N` `29×29`, `S` `28×29`, `E/W` `35×24`, diagonals `40×31` — ~50–56° pitch, vs shipped's exact `27×31` / `31×27` / `41×41`). Exposing the tall vertical side treads on `NE..NW` clashes directly with our 90° overhead tiles, landmarks, and turret sprites, and turns the circular turret socket into a squashed ellipse. Volume shrunk **20.6%** (`953 -> 757` px mean), and `darkEdge30` failed `<= 0.85` on 4/8 frames (`E=0.909`, `S=0.944`, `W=0.940`, `NW=0.871`) because `applySelectiveOutline` stops lifting at `v > 0.22` (landing on `#2d3c16` `V=0.235`, still `< 0.30`). `SE` also failed `lit > 0.08` (`0.065`), and 8/8 frames retained 1–7 orphans (`31` total).
3. **`/rotate` fails catastrophically on 90° top-down assets.**
   - **`aegis_ace` (`R2B`):** Treats the flat upward jet as a standing vertical statue spinning on a turntable. `E` becomes an upright helmet/boot, `SE` a sitting rounded pod, `SW` a conical shark-fin wedge. Completely unusable.
   - **`light_tank_hull` (`R4B`):** Tilts into ~45° oblique 3/4, swaps `E`/`W` facing (CCW instead of CW: `E` points left, `W` points right), mutates `SE` headlights, and **completely erases the turret ring on `S`**.
4. **No 16-direction path exists.** Both `artBible.test.ts` and `s2GroundPack.test.ts` require 16-frame direction sets (`count: 16`). Neither endpoint delivers 16 orthographic frames, and mixing `8dir` with `/rotate` odd frames produces severe projection and silhouette mismatch.

---

## 4. Recommendation for Wave 3 (`W3E`)

1. **Do NOT promote P10.** Keep `c-small` / `s2-small` on Track S (`tools/pixelmask`) and `s2-ground` on Track L (`tools/spritegen`) per `D-038`.
2. **Assign Wave 3 `W3E` (`200` gens) to `P9` (15 Rank-II Overhaul static icons).** Static `24×24` UI icons stay in `/generate-image-v2`'s `<= 32×32` (`10` gens/call, 64 candidates) sweet spot with zero rotation or projection risk.
3. **Return `76` unused gens** (`150 - 74`) from `W1E` to the Wave 2/3 reserve pool (helping absorb the `15`-gen tier on `> 32 px` `/generate-image-v2` calls).
4. **Optional post-Wave-3 idea (out of scope here):** If refreshing `c-small`/`s2-small` fighter aesthetics is ever revisited, `/generate-image-v2` `0°` bases (`10` gens/fighter at `32×32`, plus `reference_images` to hold unique silhouettes) are strong enough to serve as `0°` art-direction guides for 3-angle `pixelmask` masks — or for purely static 1-dir enemy hulls — without touching `/create-8-direction-object` or `/rotate`.
