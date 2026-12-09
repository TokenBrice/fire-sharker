# Wave 5 Task `a4` — Classic Bosses (`s2-boss`, `c3-boss`, `c5-boss`, `c8-boss`)

All images in this directory are our own art only (captured with `capture-a4.mjs`, `?v8art=1`, port 4404). Total directory size: ~1.2 MB (< 3 MB). Semi-transparent pilot is a capture harness artefact.

## Baseline Reproduction Audit on `main` (post-wave4 `f5`)

| Review item | Boss | Reproduces on `main`? | Action / Outcome |
|---|---|---|---|
| #11 (`S2 #1`) | `s2-boss` (Stage 2) | **No — already fixed by `f5`** | Verified in `c2-c3-verified-main-1x.png`: stepped dark gunmetal bevels (`#677284`/`#414a5a`) cleanly frame the shutter bay and hold at near death. |
| #14 deck (`S3 #2`) | `c3-boss` (Stage 3) | **No — already fixed by `f5`** | Verified in `c2-c3-verified-main-1x.png`: deck is warm `ship_deck_warm` (`#d2a66e`) with staggered plank joins; no Venetian blinds. |
| #14 islands (`S3 #3`) | `c3-boss` (Stage 3) | **Yes — still reproduces** | Deferred to terrain owner (no edit to `assets/maps/classic_s3.json`); exact conflicting rows/columns documented below. |
| #7 barrels (`S3 #1`) | `c3-boss` (Stage 3) | **Yes (shared `renderer.ts`)** | Out of scope (Top-20 #7 hit-flash cap in shared `renderer.ts`). |
| #12 (`S8 #1`) | `c8-boss` (Stage 8) | **Yes — flat slab & elevator flash** | **Fixed** across 3 look-and-fix rounds (`c8-rounds-r1-r3-1x.png`, `c8-before-after-1x.png`, `c8-deck-before-after-2x.png`). |
| #19 (`S5 #1`, §3 #8) | `c5-boss` (Stage 5) | **Yes — flat, plastic, L–R mirrored** | **Fixed** across 3 look-and-fix rounds (`c5-rounds-r1-r3-1x.png`, `c5-before-after-1x.png`, `c5-hull-before-after-2x.png`). (`heavy_cruiser` barbettes belong to `c-seaair`, outside `a4`.) |

## Stage 3 Island Corridor Conflict Report (`assets/maps/classic_s3.json` — read-only inspection)

The Dreadnought hull (~128 px wide, ±28 px sway) sweeps `x ≈ 43..227` (`cols 2..14` on the 17-column, 16 px tile grid).
1. **Direct boss-segment start (`capture.mjs` / `startDirectCombat({ segmentIndex: 1 })`):** `totalScrollPxFx` starts at `0` rather than `classicStageTotalScrollPx('classic_s3') = 4352` (where clamped `row 272` is pure water). Scrolling north from `scrollPx = 0` drives the Dreadnought directly across decorative open-sea islands baked into `sea~*` tiles:
   - `rows 14..22` (`wy 216..359`), `cols 0..8` + `v8_landmark_lighthouse_rock` (`x=36, y=290`)
   - `rows 28..47` (`wy 440..759`), `cols 0..16` + `v8_landmark_sea_fort_ruin` (`x=180, y=694`) — primary full/mid overlap
   - `rows 53..70` (`wy 840..1127`), `cols 0..16` + `v8_landmark_beached_wreck` (`x=30, y=1091`) — near-death/wreck overlap
   - `rows 79..95` (`wy 1256..1527`), `cols 0..16` + `v8_landmark_rock_stacks` (`x=188, y=1484`)
2. **Late-stage approach just before `wy = 4352`:** `rows 227..244` (`wy 3624..3911`, `cols 8..16`, `v8_landmark_rock_stacks` `y=3884`) and `rows 253..270` (`wy 4040..4327`, `cols 0..9`, `v8_landmark_beached_wreck` `y=4291`) sit immediately south of pure-water `rows 271..272`.

## Look-and-Fix Logs

### Stage 8 Supercarrier (`c8-boss`, #12)
- **R1:** Added `finishCarrierDeck()` post-render surface pass preserving island/plane cast shadows (staggered plate seams, low-contrast `#959da6` plate variation, 2-px tie-down padeyes, tyre skids, JBD blast scorch, island soot/oil weathering, arrestor fairleads); removed redundant outer hazard lip from `liftMesh` so elevator hit-flashes never bleach the hull's yellow/black hazard rims.
- **R2:** Replaced uniform brick grid with irregular naval deck bays + softer longitudinal seams; toned arrestor sheave caps from bright steel to gunmetal; softened landing-zone corners and removed bright wire clips.
- **R3:** Replaced barcode-like vertical skids with flared organic touchdown smudges tapering forward; tightened exposed core light (`150/0.60` → `116/0.45`) so the deck around the open core keeps its contrast; added matching deck plate seams in `finishWreck`.

### Stage 5 Hover-Tank (`c5-boss`, #19)
- **R1:** Shifted 3-tier bridge + mast to port (`x=-10`), added starboard exhaust drums, radar dome, and diagonal orange crane jib; darkened bow glacis & pods 1 step (`BN_DK`), added deep dark recessed turret aprons (`ST_DK`/`RB_DK`), asymmetric bow gun-trough housings & orange markings; added `finishHoverHull()` for steel deck seams/rivets and segmented rubber skirt pleats + scuff grime; tightened core light (`120/0.55` → `84/0.38`).
- **R2:** Separated starboard radar tower (`[25,-54]`) from the rotary crane (`[17,-34]`) so every deck-rig silhouette reads cleanly; stepped bridge base to dark steel + warm-tan cab; toned skirt pleats to dark vulcanized rubber; added flank cooling/hydraulics steps and dark steel bezel around the core hatch.
- **R3:** Nudged starboard radar (`[26,-49]`) & exhaust stack (`[14,-50]`) south so all three starboard deck-rig elements clear the HUD at full health; replaced piecewise skirt pleats with true 360° arc-length spacing (64 pleats, zero corner seam); added bow bumper tow-shackle lugs and wreck steel seams.
