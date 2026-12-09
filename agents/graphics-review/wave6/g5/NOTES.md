# Wave 6 Task `g5` — Classic Stage 5 (`classic_s5`, "Olive Military Complex")

## Deliverables
- **Palette:** `assets/palettes/classic_s5.json` (45 terrain colours ≤ 48; 0 forbidden magenta; 0 hazard yellow; all 5 colour-vision modes pass OKLab ΔE ≥ 12 vs enemy bullets: raw 29.86, protan 14.15, deutan 13.42, tritan 12.34, high_contrast 28.18).
- **Organic Kit:** `assets/tiles/classic_s5/kit.{png,json}` (104 tiles: dry grass ×4, 3×3 regular-row silver-green Mediterranean olive orchard macro block + dense fill, limestone ×4, terracotta red earth ×3, maquis scrub ×3, and 5 linked 16-tile Wang corner sets: `grass_olive`, `grass_limestone`, `grass_redearth`, `grass_scrub`, `sea_limestone`).
- **Landmarks Pack:** `assets/sprites/classic_s5-landmarks/{landmarks.png,manifest.json}` (8 PixelLab-generated, cleaned, decorative landmarks with unified `#0b0d1a@150` lower-right hard cast shadows: `hq_villa`, `water_tank`, `camo_dump`, `motor_pool`, `farmhouse`, `obs_tower`, `hospital_tents`, `helipad`; 12 placements across all 8 types).
- **Stage Config & Coded Military Complex:** `tools/tilegen/stage/configs/classic_s5.mjs` + `tools/artgen/stages/classic_s5_base.mjs` (coded concrete hardstands with markings, barracks/sheds with dark roofs & 8–9 px shadows, bunker lines with bright sandbag revetments, zig-zag trenches + barbed wire, ammo dumps under camo netting, antenna pads, canal bridges with gateways, centred blue-slate chevron airstrip, girder gantry, and woven moat canals).
- **Generated Tileset & Map:** `assets/tiles/classic_s5/tileset.{png,json}` (1,264 tiles, 100% semantic centre agreement, 99.93% area agreement), `assets/maps/classic_s5.json`.
- **Tests:** `tests/render/kitClassicS5.test.ts`, `tests/tools/tilegenClassicS5.test.ts`, and `classic_s5` row in `tests/render/stageTiles.test.ts`.

## PixelLab Generations Used
- **215 / 300 subscription generations** ($0.00 USD credit touched; cached under gitignored `agents/graphics-review/phase1/p1c/raw/g5/`):
  - 6 organic 64×64 patches (incl. `drygrass_v2` pure-ramp re-roll): 60 gens
  - 5 linked 16×16 Pro Wang corner sets: 75 gens
  - 8 decorative landmarks (16–25 candidates each): 80 gens

## Look-and-Fix Rounds (4)
1. **R1 (offline full-stage preview):** Fixed `R0` variable shadowing bug; added `BASTION` material so landmarks never land on walls/gantries/bridges; rejected coded buildings on olive orchards; turned off ocean coral reefs in moats (`coast.reefT: 2`); separated airstrip chevrons from south threshold piano keys; calmed `limestone_v2` diagonal crack repeat.
2. **R2 (in-game `?v8art=1`):** Verified live rendering on port 4542; identified 16 px Wang sawtooth on limestone terraces, stray dark asphalt strip outside left airstrip shoulder, bridge parapet blocking Bridge #1 north exit, neutral-grey airstrip lowering `late` saturation (`mean S 0.34`), and centre-lane opening landmark overlap.
3. **R3 (in-game):** Added 4 px morphological mask smoothing on limestone terraces & red-earth tracks + churned parallel tyre ruts; warmed limestone/concrete & shifted airstrip to deep slate-blue (`late` mean S `0.34 → 0.41`, overall non-boss mean S `0.47`); carved fortified bridge gateways at `r78..79` and `r148..149`; pushed landmarks off centre flame lane & airstrip shoulders; stopped trenches before olive orchards.
4. **R4 (in-game + 16-frame scroll filmstrip):** Cleared leftover pre-smoothed limestone shadow flecks for razor-clean 3 px dry-stone terrace shadows; symmetrically centred chevron airstrip on exact `TARMAC` bounds (`px 72..200`, zero stray gutter); shifted bridgehead/mid landmarks off centre roadway (`obs_tower@30,1183`, `hospital_tents@28,1667`).

## Unit & Boss Contrast Audit (Measured Mean OKLab ΔE×100, No Unit Packs Edited)
On operational surfaces (`dry_grass #bab054`, `limestone #d4c89e`, `concrete #bab290`), all Stage 5 ground units and the Stage 5 boss (`c5-boss`) stand out sharply (`ΔE 16.4–39.7`). Low-contrast pairings flagged for pack owners:
- `s2-ground` `v8l_light_tank_hull_d00` (`L=0.48`) / `turret_d00` (`L=0.47`) over `olive_canopy` (`#37532d`): ΔE **7.6 / 6.4** (still readable via dark treads & bright turret highlights; spawns on dry grass/concrete/asphalt where ΔE = **12.8–28.0**).
- `s2-small` `v8s_infantry_squad_0` (`L=0.47`) over `olive_canopy`: ΔE **8.0**, and over dark airstrip `asphalt` (`#354352`): ΔE **9.5** (`r259 col 12` spawns on airstrip).
- `s2-ground` `v8l_heavy_landship_hull` (`L=0.49`) over `red_earth` (`#964c24`): ΔE **5.7** (spawns on concrete parade ground at `r174` where ΔE = **27.9**).
- `s2-ground` `v8l_convoy_truck_d00` (`L=0.55`) over `olive_crown` (`#6c864e`): ΔE **6.3** / `red_earth`: ΔE **9.8** (spawns on concrete apron at `r116` where ΔE = **21.4**).
- `c-fort` `v8l_fort_bunker_closed` (`L=0.60`) over `olive_crown`: ΔE **8.2** (spawns on concrete/dry grass where ΔE = **16.4–17.5**).
- `c5-boss` `v8b_c5_hull` (`L=0.44`) over dark airstrip `asphalt`: ΔE **6.7** mean (mitigated by bone-white upper deck & orange chevrons; on its Stage 5 boss arena dry grass/limestone/concrete, mean ΔE is **32.6–39.7** and detached shadow/dust ring read clearly).

## Evidence Files (`agents/graphics-review/wave6/g5/`, ~1.2 MB total, own art only)
- `classic-s5-start-mid-late-boss-1x.png` + individual `classic-s5-{start,at1050,mid,late,boss}-1x.png`
- `classic-s5-scroll-filmstrip-16f.png` (16 frames, 6 ticks apart across `mid`)
- `classic-s5-full-1x.png` (full 270×4352 1× strip)
- `classic-s5-details-3x.png` (3× pixel detail board)
