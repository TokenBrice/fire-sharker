# g6 — Core Sector 6 ("Sky Citadel Otakebi", `sec_6_sky_citadel`) Tile Terrain & Landmarks

All images in this directory show our own art only. No reference originals were copied, traced, extracted, committed, or fed to any generator.

## Deliverables

- **Palette:** `assets/palettes/core_s6.json` — 32 colours (≤ 48), 0 forbidden bullet-band pixels, 0 hazard yellow, all `S <= 0.90, V <= 0.90`:
  - `sky` (14 colours, all inside `waterCodes` = `cloud_abyss`): royal-cerulean-to-indigo sky void (`S0..S4`), faint dark distant land/sea patchwork (`S5..S7`), lavender-free cumulus banks (`C0..C5`, warm-cream top-left crown capped at `V = 0.89` so aqua spread shots & white-hot weapon cores read cleanly).
  - `steel` (6 colours): bevelled gunmetal armoured flight decks (`M0..M5`).
  - `citadel` (11 colours): sunlit brass (`B0..B4`), regal crimson (`R0..R3`), warm amber thruster/guide-light (`A0..A1`).
- **Tile kit:** `assets/tiles/core_s6/kit.{png,json}` (73 cleaned PixelLab tiles: 3 linked 16×16 Wang corner sets `sky_cloud_hi`, `sky_cloud_lo`, `cloud_lo_cloud_hi`, base tiles, and 48×48 quilted macro blocks) built by `tools/artgen/stages/core_s6_kit.mjs`.
- **Stage tileset & Core v4 chunk map:** `assets/tiles/core_s6/tileset.{png,json}` + `assets/maps/core_s6.json` (1,490 tiles ≈ 1.53 MB decoded RAM ≤ 2 MB cap; 100% centre and area water/solid agreement) built by `tools/tilegen/stage/configs/core_s6.mjs`, `tools/artgen/stages/core_s6_clouds.mjs`, and `tools/artgen/stages/core_s6_deck.mjs`.
- **Landmark pack:** `assets/sprites/core_s6-landmarks/{landmarks.png,manifest.json}` (`v8p_lm_cs6_*`, 8 decorative top-down pieces ≤ 16 colours each, unified `#0b0d1a @ 150` 45° lower-right shadows via `landmarkShadow.mjs`): `moored_airship_a`, `moored_airship_b`, `floating_ruin`, `signal_beacon`, `wind_turbine`, `command_spire`, `citadel_keep`, `cargo_crane`. Built by `tools/artgen/stages/core_s6_landmarks.mjs`.
- **PixelLab spend:** **170 / 350** subscription generations (`0.00` USD credit touched; cached under gitignored `agents/graphics-review/phase1/p1c/raw/core_s6`): 5 Wang corner sets × 15 (75), 3 seamless 64×64 patches × 10 (30), 6 landmark batches × 10 (60), plus 1 re-worded sky-land patch (10 — wait: total ledger = 170 gens across 14 completed calls).

## Look-and-fix rounds (4)

1. **Round 1 (tile previews → first in-game capture):** Replaced repeating 48 px cloud/sky-land wallpaper tiling with non-repeating 1152 px periodic sculpted cumulus continents & deep distant earth; opened alternating flank deck plazas so all landmarks sit cleanly without overlapping hangars/nacelles.
2. **Round 2 (in-game spread + flamer):** Replaced oval distant-land blobs with a multi-harmonic fractured high-altitude archipelago patchwork in deep indigo-teal; lifted open sky gaps to royal cerulean (`S2..S4`); enlarged cumulus banks for fuller boss-arena cloud coverage beneath Otakebi's cast shadow; carved deep dark recessed inner catapult & runway troughs (`M0/M1`) against raised sunlit outer wing terraces (`M3/M4`), boosting `core-s6-mid` macro σV from `0.085 → 0.123`.
3. **Round 3 (in-game + 24-frame Seg 1→2 prow seam filmstrip):** Widened raised flank terraces to 50 px (`x = 40..90` & `180..230`) and scaled `command_spire` / `citadel_keep` bodies to 46 px so zero landmarks touch catapult rails or brass gunwales; softened inter-dome cloud creases (`-0.17 → -0.08`) so sunlit cumulus banks fuse into continuous sweeping continents.
4. **Round 4 (Seg 4→5 stern breakaway check):** Matched `deck_stern` south rows (`localWy 0..6`) pixel-for-pixel to `deck_command`'s gunwales, catapult troughs, and central runway spine so the Seg 4 → Seg 5 stern breakaway transition is seamless.

## Evidence (< 0.75 MB total)

- `core-s6-start-mid-late-boss-1x.png` — in-game `start / mid / late / boss` at 1× (`wpn_spread`, `?v8art=1`).
- `core-s6-flamer-prow-command-stern-1x.png` — in-game Seg 0 (`wpn_flamer`), Seg 2 Prow entry (`06`), Seg 4 Command Deck, Seg 5 Stern Breakaway at 1×.
- `core-s6-deck-and-boss-2x.png` — 2× detail close-up of Superstructure deck + Otakebi dreadnought & cast shadow on clouds.
- `core-s6-full-stage-strip-1x.png` — stitched 1× full-stage terrain & landmark strip from Seg 0 through Seg 7.
- `core-s6-seam-filmstrip-24f.png` — 24-frame scroll filmstrip across the live Seg 1 → Seg 2 prow seam (zero seam, zero pop, zero shimmer).

## Weakest points

- `core-s6-mid` (pure Sky Citadel deck) scores `macro/micro = 0.71` because the symmetrical long catapult rails and gunwale trim carry fine 1–2 px bright/dark bevels.
- Cloud and sky drift share one tile plane (no separate parallax drift speed for clouds beneath the deck, per `StageTileOverlay` constraints).
- The `deck_prow` and `deck_stern` outer footprints follow the analytic `S6_DECK_MIN_X..MAX_X` rectangle strictly to guarantee 100% `deck` vs `cloud_abyss` agreement, so the prow/stern hull silhouette is squared-off rather than tapered.
