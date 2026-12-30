> **Status:** Archived and superseded. Retained as dated audit evidence, not as open work.
> **Resolution:** Waves G0–G4 landed on `main` across `4ac9efe3..fc0eef77`; see the [wave plan](../plans/visual-polish-waves.md).
> **Current truth:** [ARCHITECTURE.md](../../ARCHITECTURE.md), [CORE_DESIGN.md](../../CORE_DESIGN.md) and the [decision ledger](../decisions.md).

# Fire Sharker — 20-Stage & 19-Boss Visual Quality Audit (Cross-Reviewed)

- **Audited Build:** `bb4056c6688d17ef175d2d1ae1485b8c88e45f72` (`main`, 2026-12-24)
- **Methodology:** 5 parallel **Gemini Neon** visual reviewers inspected all 20 stages (`start, mid, late, boss`), live-fire combat frames, `pnpm gfx:metrics`, sprite/landmark sheets, and `1280×720` cabinet HUD captures (`agents/graphics-review/captures/audit-2026-12-24/`). An independent **2-model cross-review (`gpt-6.3-astra` high + `claude-opus-5-6` high)** then fact-checked every P0/P1 finding against code, tilemaps, and raw sprite pixels, eliminated capture-harness false positives, and surfaced 7 additional code-level visual issues.
- **Art-Bible Benchmark:** `CORE_DESIGN.md §8.1`, `D-037`, `D-045`, `D-047`, `D-048`, `core-s10-units`, `core_s1-landmarks`.

---

## Executive Summary

Core combat readability holds up well across all 20 stages and 19 end-bosses (magenta/white enemy bullets per `D-048`, player fire, and `1280×720` cabinet layout are strong even on bright desert C6, bright snow C9, and dark storm S8 / twilight S10). Standout areas include **Core S1**, **Core S8 + Tempest Maw**, **Core S10 + Crimson Sovereign**, **Classic C2 Harbor Gantry Crawler**, **Classic S8 Coral Atolls**, and **Classic C6 Dune Camo Super-Bomber**.

The cross-model fact-check materially sharpened the action list:
1. **Harness Blind Spots (`G0`, fix evidence first):**
   - `tools/gfx/capture.mjs:378` teleports Classic `mid`/`late` scroll by `+1,340 px` without purging opening-wave ground enemies, creating **false positives** for "floating tanks/hangars on water" in `classic-s2-mid` and `classic-s5-mid` and phantom reef/trench clips in `classic-s6/s8/s9` `mid`/`late`.
   - Core default `mid`/`late` checkpoints land on air-only transits (`seg3`/`seg5`), leaving ground set-pieces (`seg2`, `seg4`, `seg6`) mostly unaudited; grades on Core S1–S9 stages are therefore provisional until `seg2/seg4/seg6` and Classic `arena` are captured.
   - All live-fire captures only exercised solo `wpn_spread` under forced invulnerability (`renderer.ts:6222` 65% opacity pulse); they do not replace multi-weapon / 5-vision-mode / CRT checks.
2. **Confirmed Real P0/P1 Defects (Code + Pixels Verified):**
   - **Classic S4 AA pit over canyon chasm** (`classicStages1to5.ts:563`, row 26 col 5 = `u` / kind `20` `CHASM` in `classic_s4.mjs:34`; `isClassicSolidLandTile` in `classicTilemaps.ts:1870` wrongly accepts every kind `>= 2`, also affecting row-32 tank & row-104 depot).
   - **Core S5 hangar over water-like black ice & `ice_wreck`** (`sector5.ts:46`, `x≈208`; `core_s5.mjs:3` marks black ice as solid `K_SNOW` and places decorative `ice_wreck` inside the spawn footprint).
   - **Classic C10 `QUAD` turret overlaps `RR` (`(58,−54)`)** (`classic-s10-boss-canvas.png`): gameplay deliberately moved `QUAD` to `(30,−36)` (`c10MegaFortress.ts:42`) for narrow-beam access while the baked hull (`src/render/bossVisualsClassic/c10MegaFortress.ts:25`) kept its old empty barbette at `x=0`. Fix hull socket & compact gunhouse silhouette **without** undoing the gameplay offset.
   - **HUD / Boss-Bar UX Bugs (caught by Astra + Opus):**
     - **Otakebi HP bar reads empty at full health** (`CombatFrame.tsx:745` uses the `off` tone while the core is sealed in `core-s6-boss-page.png`).
     - **Contradictory radar copy:** `V8WingCabinet.tsx:163` only checks boss activity, displaying green `AIRSPACE CLR` right next to `CAUTION // ELITE UNIT` (`core-s2-mid-page.png`, `classic-s9-late-page.png`, where the cream banner text also lacks a backing plate over bright snow).
     - **Right HUD panel jumps ~30 px vertically** when the `AUTO` chip appears (`core-s6-boss-page.png` vs `live-combat`).
     - **Debrief `.fs-ledger-row` wraps `BEST CAMPAIGN`** onto two lines and misaligns its clock icon (observed directly in the owner's Threat 5 clear screenshot; `DebriefOverlay.tsx:311-332`, `arcade.css:1407`, `v8cabinet.css:1275`).
   - **Otakebi shadow double-darkening** (`src/render/bossVisualsCore/s6Otakebi.ts:468`): separate shadow draws for docked hull and right wing overlap by 289 logical px, compounding opacity into a dark vertical stripe at x494–503.
   - **Flat `#FAFAF4` ivory hull on `enemy_citadel_rail_drone`** (`assets/sprites/c-rail/sheet.png`): **NOT** an alpha-keying bug (sheet alpha is clean, 438 transparent px; `build_nb3_fort_rail.mjs:178` specifies ivory armor flattened by commit `29eac10b`). Needs a shaded steel-ivory repaint of all 4 frames (`base` + `r0..r2`), never alpha keying.
   - **Hit-flash washes out enemy/boss form under sustained fire** (`v8HitFlash.ts` 55% ivory peak turns units/nacelles flat beige in `live-combat/core-s10-mid/boss`).
   - **Everyday enemy packs (`s2-ground` lime tank, pale-blue/cream heavy tank, stark-white AA dome; `s2-small`/`c-small` diagonal frames)** visibly trail `core-s10-units`.
   - **Boss figure-ground & framing:** S7 Ouroboros coil reads cluttered/grey-on-grey (mean lum 73 vs 42) and S9 Gatekeeper's sliding gates merge into the rail deck (mean lum 75 vs 62); Classic C7/C9 boss edges clip the viewport sides and C9 uses checkerboard shadows unlike other bosses.
   - **Severe stacked enemy spawns (`core-s2`, `core-s6`, `core-s10`, `classic-s6..s10`)** — fixed in Wave 1A + guarded by `tests/sim/spawnSeparation.test.ts`.

---

## 1. Full 20-Stage & 19-Boss Scorecard (Cross-Reviewed)

*(Note: Core S1–S9 stage grades are provisional pending `seg2/seg4/seg6` set-piece captures; Classic S1–S10 mid/late placement claims were purged after identifying the `capture.mjs` scroll-teleport artifact.)*

### Core Campaign (S1–S10 + 10 Bosses)

| Stage / Boss | Grade | Key Strength | Top Verified Visual Issue |
| --- | :---: | --- | --- |
| **Core S1** — Emerald Foothills | **A-** | Crisp sunlit Toaplan diorama; vivid cyan shots & `[P]` contrast | Horizontal aqueduct stubs at river bank (`core-s1-late-canvas.png`) |
| **S-1 Colossus** | **B** | Bold 4-tread silhouette & smoking damage crater in combat | Rotated `PLWR` turret overlaps hull rim with jagged barrels (`core-s1-boss-canvas.png`) |
| **Core S2** — Azure Armada | **B-** *(was C)* | Rich ocean weave (`mean S 0.66`) & sharp bullet pop | Naval stacking *(fixed in Wave 1A)*; `AIRSPACE CLR` contradicts elite destroyer banner (`core-s2-mid-page.png`) |
| **S-2 Dreadnought** | **B** | Crisp trimaran silhouette, bow/stern wakes & naval mines | Solid pitch-black cast shadow on water; stray yellow bar on left pontoon (`core-s2-boss-canvas.png`) |
| **Core S3** — Foundry Rail | **B+** | Cohesive lava-canyon contrast, armored train & crane shadows | Center rail cuts unbroken across turntable pit; unsupported lava grates (`core-s3-late-canvas.png`) |
| **S-3 Rail-Fortress** | **C+** | Menacing furnace-locomotive silhouette & clear prow fan | Noisy speckled hull (`uniq 1861`), awkward tilted `CAB`/prow corners (`core-s3-boss-canvas.png`) |
| **Core S4** — Scorched Dune | **B** *(was B-)* | Sunlit dunes (`%V>0.6 54%`), strong mesas & dark highway | Tan hover-fighters blend into sand; roadless canal bridge (`core-s4-mid-canvas.png`); S2 hangar art mismatch is P2 (sits on sand) |
| **S-4 Twin-Hull Leviathan** | **A-** | Cleanest Boss Rig v2 integration & silhouette | Minor inner shoulder turret overlap on vent caps (`core-s4-boss-canvas.png`) |
| **Core S5** — Frostbound Perimeter | **C+** | Cohesive icy palette (`chroma σ 0.07`) & crisp late snow cabins | **P0:** Tick-46 `enemy_destructible_hangar` (`x≈208`) sits on water-like black ice overlapping decorative `ice_wreck` (`core_s5.mjs:3`); abrupt blue ice-ridge seams (`core-s5-start/mid-canvas.png`) |
| **S-5 Cryo-Carrier** | **B-** | Frosted twin-tread chassis & crisp `[CHILLED]` status ring | Smooth-shaded left cryo-pod clashes slightly with 1× hull (`core-s5-boss-canvas.png`) |
| **Core S6** — Sky Citadel | **C+** *(was C-)* | Vibrant cobalt sky, layered clouds & clear `mid` deck | Flat `#FAFAF4` ivory hull on `enemy_citadel_rail_drone` (`c-rail`); confetti shadows on `core_s6-landmarks` (`core-s6-start/late-canvas.png`) |
| **S-6 Airborne Otakebi** | **B** | Heroic crimson/gold/slate silhouette & cyan thrusters | **P1:** HP bar looks empty at full health while sealed (`CombatFrame.tsx:745`); docked hull + wing shadow double-darkens at x494–503 (`s6Otakebi.ts:468`) |
| **Core S7** — Volcanic Caldera | **B** | Rich molten lava banks (`start`) & riveted foundry deck (`late`) | Dark-grey walkers low contrast on basalt; 1px orange wireframe hazard rings & asphalt road stub (`core-s7-start/mid-canvas.png`) |
| **S-7 Obsidian Ouroboros** | **C+** | Dramatic drill head & glowing magma vents | Coiled slate body reads as dark clutter over steel deck & turbine (lum 73 vs 42; `core-s7-boss-canvas.png`) |
| **Core S8** — Tempest Trench | **A-** | Moody storm sea & submerged wrecks pop projectiles cleanly | Upper-left hex-shield/unit clustering in `start` (`core-s8-start-canvas.png`) |
| **S-8 Tempest Maw** | **A** | Standout silhouette, electric cyan arc, wake foam & live VFX | Minor cyan particle crowding on exploding side pods (`live-combat/core-s8-boss-canvas.png`) |
| **Core S9** — Iron Bastion | **B** | Dramatic amber searchlight cones & detailed rail/pipe deck | Grey-on-grey ground tanks/turrets blend into slate tracks (`core-s9-mid/late-canvas.png`) |
| **S-9 The Gatekeeper** | **C+** | Crisp rail-gun architecture & searchlight orbs | Dark iron sliding blast-wall gates merge into rail deck (lum 75 vs 62; `core-s9-boss-canvas.png`); dim dossier portrait |
| **Core S10** — Apex Overlord | **A-** | Dusk clouds, crimson/teal fan deck & amber reactor trench | Center-lane enemy stacking *(fixed in Wave 1A)*; 55% hit-flash washes out units (`live-combat/core-s10-mid-canvas.png`) |
| **S-10 Crimson Sovereign** | **A** | Grand full-canvas crimson/gold dreadnought & crystal readability | Dim `TARGET LOCKED` dossier portrait; 55% hit-flash turns nacelles flat beige (`live-combat/core-s10-boss-page.png`) |

### Classic Campaign (C1–C10 + 9 Bosses)

| Stage / Boss | Grade | Key Strength | Top Verified Visual Issue |
| --- | :---: | --- | --- |
| **Classic S1** — Coastal Airbase | **C+** | Crisp mesa/trench depth & vivid cyan live-fire | Repetitive runway/dunes & procedural Track-L spire/tower/planes (`classic-s1-start/late-canvas.png`) |
| **Classic S2** — Harbor & Sea *(Benchmark)* | **A-** *(was B)* | Vibrant Toaplan emerald/sea palette & top bullet contrast | *(Mid-frame "tanks on water" was a `capture.mjs` teleport artifact!)* Minor: lime tanks (`s2-ground`) & bright-white AA turret dome |
| **C2 Boss** — Harbor Gantry Crawler | **A** | Benchmark 1× industrial density, truss shadow & rail grounding | Minor off-center crop in `TARGET LOCKED` portrait (`classic-s2-boss-page.png`) |
| **Classic S3** — Archipelago | **B** | Lush woven sapphire ocean (`mean S 0.84–0.89`) & crisp cruisers | White surf-foam "sticker" rings around inland lighthouse/fort (`classic-s3-start/late-canvas.png`) |
| **C3 Boss** — Emerald Dreadnought | **A-** | Iconic battleship silhouette, stern wake & clear hardpoints | Port wake crowds upper-left islet (`classic-s3-boss-canvas.png`) |
| **Classic S4** — Canyon & Rails | **B-** | Cohesive terracotta canyon + steel rail yard; strong bunkers | **P0:** Row-26 col-5 AA pit spawns on `CHASM` (`classicStages1to5.ts:563`, `isClassicSolidLandTile` bug in `classicTilemaps.ts:1870`; also row-32 tank & row-104 depot) |
| **C4 Boss** — Rail Siege Dome | **B+** | Bold viaduct staging, giant riveted dome & magenta beam | Right `CAR` shuttle deck ends abruptly; grey railcar blends into grey tracks (`classic-s4-boss-canvas.png`) |
| **Classic S5** — Military Complex | **C+** *(was C)* | Crisp `"05"` runway markings & medical tents | *(Mid-frame "tanks in water" was a `capture.mjs` teleport artifact!)* Washed-out khaki palette (`S p90=0.45`), blurry non-1× hangar shadow & flat `H` helipad (`classic-s5-late-canvas.png`) |
| **C5 Boss** — Vanguard Hover-Tank | **B-** | Imposing skirted silhouette & hover-dust VFX | Hard vertical deck seam; pale steel blends into khaki; clips upper-right hangar; ambiguous `L/R` targets (`classic-s5-boss-canvas.png`) |
| **Classic S6** — Dunes & Trench Maze | **B+** | Cohesive PixelLab sunlit sand, trenches & oasis/rock props | Ochre fighters & gold medals lose contrast on bright sand (`%V>0.6 47–69%`) |
| **C6 Boss** — Dune Camo Super-Bomber | **A-** | Iconic flying-wing silhouette & crisp 45° SE ground shadow | Left nacelle clips viewport edge (`classic-s6-boss-canvas.png`) |
| **Classic S7** — Night Metropolis | **C** | Dark streets/canals give sharp magenta bullet pop | Weakest Classic terrain: untextured slab roofs, repeating asphalt cracks, sterile beige plazas, dim infantry (`classic-s7-start/mid/late-canvas.png`) |
| **C7 Boss** — Silver Heavy Bomber Wing | **C+** | High-contrast silver hulls pop over dark teal canal | Right escort wingtip clips viewport edge; escorts lack cast shadows (`classic-s7-boss-canvas.png`) |
| **Classic S8** — Coral Atolls | **A-** | Best Classic terrain: lush PixelLab atolls & rich cobalt sea | Left concrete piers look procedural; blue planes blend into sea *(mid/late reef clips were `capture.mjs` artifacts)* |
| **C8 Boss** — Reef Supercarrier | **B+** | Imposing hull, lively wake & angled stack smoke | Flat mid-grey deck beside painterly sea (`classic-s8-boss-canvas.png`) |
| **Classic S9** — Glacier Canyon | **B-** *(was C+)* | Crisp navy chasms & readable magenta bullets on snow | Silver planes blend into bright snow; cold-on-cold cyan bloom; procedural `classic_s9-landmarks`; cream `CAUTION` text lacks backing plate (`classic-s9-late-page.png`) |
| **C9 Boss** — Glacier Hovercraft Trio | **B-** | Dark hulls with crimson/yellow/green trim pop on ice | Trio crowds viewport edge-to-edge; checkerboard-dithered shadows mismatch other bosses; tiny off-center dossier (`classic-s9-boss-page.png`) |
| **Classic S10** — Citadel Stronghold | **C+** | Dark iron/furnace palette gives 10/10 bullet & laser clarity | Repeating rivet/mud-grid tiles; pale-blue/cream `s2-ground` heavy tank clashes with dark citadel |
| **C10 Boss** — Citadel Mega Fortress | **B-** | Grand finale silhouette, glowing furnace vents & winged emblem | **P0:** `QUAD` turret (`x=+30`) overlaps `RR` (`(58,−54)`) while baked hull paints empty barbette at `x=0` (`c10MegaFortress.ts:25,42`) |

---

## 2. Prioritized Polish Roadmap (Cross-Reviewed)

| Wave | Scope | Effort | Visual ROI |
| --- | --- | --- | --- |
| **G0 — Capture Harness Integrity** | Fix `tools/gfx/capture.mjs:378` to purge/resync live enemies on Classic scroll-teleport; add Core `seg2/seg4/seg6` & Classic `arena` coverage so visual reviews never see phantom ground overlaps or skip set-pieces. | Tiny | **Foundational** — guarantees trustworthy visual QA going forward. |
| **G1 — Surgical Visual & HUD Bug-Fix Wave** | 1) Fix **Otakebi empty-looking sealed HP bar** (`CombatFrame.tsx:745`), **contradictory `AIRSPACE CLR`** during mini-bosses + snow banner backing plate (`V8WingCabinet.tsx:163`), **30 px `AUTO` chip layout shift**, and **Debrief `.fs-ledger-row` `BEST CAMPAIGN` wrap** (`DebriefOverlay.tsx` / CSS).<br>2) Fix **Otakebi shadow double-darkening** (`s6Otakebi.ts:468`).<br>3) Fix **Core S5 black-ice hangar foundation** & exclude `ice_wreck` from spawn footprint (`core_s5.mjs`).<br>4) Brighten/re-frame S9/S10/C2/C9 boss dossier portraits & tighten HUD overhaul pill padding.<br>5) Separate sim-adjacent terrain fixes: **Classic S4 `isClassicSolidLandTile` chasm exclusion** (`classicTilemaps.ts:1870`, moving row 26/32/104 off `CHASM` or adding rock ledges) and **Classic C10 `QUAD` hull barbette + compact gunhouse** (`c10MegaFortress.ts:25`, keeping gameplay offset `(30,−36)`). | Small–Medium | **Massive** — clears every confirmed P0/P1 UI, grounding, and geometry defect. |
| **G2 — Everyday Units & Combat Readability** *(moved ahead of boss tweaks per Opus critique)* | Repaint the 4 most jarring recurring units to `core-s10-units` parity: **`s2-ground` lime tank**, **`s2-ground` pale-blue/cream heavy tank**, **stark-white AA turret dome**, and **`c-rail` flat `#FAFAF4` `enemy_citadel_rail_drone`** (all 4 frames). Tune `v8HitFlash.ts` (lower peak / rim accent) so sustained fire stops washing enemies flat beige. | Medium | **Highest playtime impact** — upgrades units seen across nearly all 20 stages. |
| **G3 — Boss Figure-Ground, Framing & Shadows** | Improve **S9 Gatekeeper sliding-gate contrast**, **S7 Ouroboros coil readability**, **C5 Hover-Tank deck seam & `L/R` target clarity**, **C7/C9 viewport edge framing**, **C7/C9 shadow consistency** (remove checkerboard dither), and **S3 Rail-Fortress** hull noise / rotated `CAB` polish. *(Keep D-045 slim top boss bar and intentional §8.1 additive bloom intact unless motion testing proves harm.)* | Medium | **Very High** — elevates boss climax readability across both campaigns. |
| **G4 — Legacy Classic Terrain & Landmarks + Core S6 Polish** | Prioritize **Classic S7 Night Metropolis** (weakest terrain: slab roofs + repeating asphalt cracks), then **`classic_s9-landmarks`**, **`classic_s1-landmarks`**, **`pilot-landmarks`**, **Classic S5 khaki re-grade & blurry hangar shadow**, **Classic S3 inland surf-foam rings**, and **Core S6 Sky Citadel** landmark shadow cleanup. | Medium–Large | **High** — brings remaining legacy stages up to Core S1/S8/S10 & Classic S2/S8 quality. |
