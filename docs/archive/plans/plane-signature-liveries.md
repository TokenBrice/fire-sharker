# Per-Plane Signature Liveries (D-100, Superseding D-059)

## 1. Goal & Owner Decision

Supersede **D-059** (uniform P1 Crimson / P2 White-Steel+Cyan across all aircraft) with **D-100**: give all six weapon-bound aircraft unmistakable, callsign-aligned **per-plane P1 signature liveries** paired with high-contrast **P2 alternate wingman liveries** across in-game banking sprites, Flight Deck 3/4 portraits, title/debrief plane extracts, and combat HUD wing plaques.

## 2. Locked Palette Table (Strictly `assets/palettes/units.json`)

Every sprite (`<= 16` colors) and portrait (`<= 32` colors) stays strictly inside `assets/palettes/units.json` with 0 semi-alpha pixels, 0 forbidden magenta (`280°–340°`, `S, V > 0.55`), 0 4-connected orphans (except MK-I Fire Shark's preserved checkered cowl), top-left directional lighting (`litMean > shadowMean`, `darkEdgeFrac` in `(0.30, 0.80)`), and exact 0-pixel P1↔P2 alpha mask parity.

| # | Aircraft (`WeaponId`) | P1 Signature Livery | P2 Wingman Livery |
|---|---|---|---|
| 01 | **VX-5 Volt Wasp** (`wpn_seeker`) | **Electric Wasp Yellow-Gold** (`pickup_gold` / `marking_yellow`) + neon **Volt-Lime** (`jets_volt`) wingtip pods & reactor | **Cool Pearl-White / Naval Steel** + Deep Teal shadows + neon **Volt-Lime** pods |
| 02 | **PL-7 Prism Lancer** (`wpn_beam`) | **Vivid Emerald-Jade** (`pickup_emerald` / `jets_emerald`) + incandescent **Mint-White** dorsal prism rail | **Crisp Pearl-White / Naval Steel** + Deep Teal shadows + vivid **Emerald** dorsal rail |
| 03 | **FS-2 Cyan Shrike** (`wpn_spread`) | **Crisp Arctic White / Pearl-Silver** (`livery_ivory` / `naval_steel`) + vivid **Electric Cyan** (`jets_cyan`) leading wing edges | **Deep Marine-Teal** (`livery_teal`) + blazing **Ice-Cyan / White** leading edges |
| 04 | **MK-I Fire Shark** (`wpn_flamer`) | **Iconic 1989 Crimson Red** (`livery_red`) + cream-white stripes & shark teeth *(unchanged — now uniquely crimson)* | **Cool Pearl-White / Naval Steel** + vivid **Cyan-Teal** stripes *(unchanged)* |
| 05 | **HG-9 Iron Bastion** (`wpn_flame`) | **Battleship Gunmetal Steel** (`carrier_deck` / `dark_metal`) + gleaming **Solar Brass / Gold** (`brass_bronze` / `marking_yellow`) spine, engine trim, pods & amber visor *(0 blue pixels, matching D-098)* | **Crisp Pale Naval-Steel / White** + rich **Teal-Cyan** engine cowls, spine & trim |
| 06 | **KX-6 Cobalt Glaive** (`wpn_chakram`) | **Deep Royal Cobalt** (`ace_navy` / `ace_cobalt`) + razor **Ice-Silver** (`ace_cobalt[3..4]` / `cryo_frost[4]`) crescent blades & central bay | **Crisp Pearl-White / Pale Steel** + vivid **Electric Cyan-Cobalt** crescent blades |

## 3. Owned Files & Rebuild Chain

1. **In-game 1× banking sheets (60 sprites):**
   - `tools/artgen/planes/build_nb3_planes.mjs` — update `PLANE_SPECS` (signature P1 palettes/prompts, per-plane `p2Map`, Iron Bastion callsign, and D-100 `validateSpriteGate` checks).
   - `assets/sprites/v7-planes-jets/nb3_sources/*.png` & `assets/sprites/v7-planes-props/nb3_sources/*.png` — repaint all 5 non-Fire-Shark planes (5 banks × P1/P2 = 50 updated sprites; Fire Shark P1/P2 untouched).
   - `node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-jets` & `--pack v7-planes-props` — deterministically patch `sheet.png` + `manifest.json`.
   - `assets/sprites/v7-planes-jets/MAPPING.md` & `assets/sprites/v7-planes-props/MAPPING.md` — document D-100 liveries.
2. **Flight Deck portraits, title/debrief plane extracts, & HUD wing plaques:**
   - `tools/uiart/build_plane_portraits.mjs` — update `HANGAR_SPECS` (signature P1 palettes/prompts, per-plane `p2Map`, Iron Bastion callsign).
   - `assets/ui/portraits/sources/portrait_wpn_*.png` — repaint 5 non-Fire-Shark portrait sources, then run `node tools/uiart/build_plane_portraits.mjs` to rebuild all 12 portraits + `portraits.manifest.json`.
   - `node tools/uiart/build_title_art.mjs` — refresh `assets/ui/title/planes/wpn_*_p{1,2}.png` + `assets/ui/title/manifest.json` from the updated sprite packs (hero key art untouched).
   - `tools/uiart/build_wing_plaques.mjs` — update `wpn_flame` callsign to `HG-9 Iron Bastion` and solar-brass flak crest (matching D-098), then rebuild `assets/ui/wing-plaque-wpn_*.png` + `assets/ui/wing-plaques.manifest.json`.
3. **Fallback bakery, tests, hash pins & docs:**
   - `src/render/sprites/bakery/weaponPlanes.ts` — align procedural `wpn_chakram` P1 fallback trim with Cobalt + Ice-Silver (no red stripe) and P2 with Pearl-White + Cyan-Cobalt.
   - `tests/render/artBible.test.ts` — re-pin `v7-planes-jets` & `v7-planes-props` hashes (`pnpm freeze:art`) and replace the old P1-all-crimson hue check with D-100 signature-livery & P1↔P2 separation assertions across all 6 planes.
   - `tests/ui/titleArtManifest.test.ts` — update co-op test wording to match D-100.
   - `docs/decisions.md` — record **D-100** and mark **D-059** `superseded by D-100`.
   - `CORE_DESIGN.md` — update §4.1 roster livery description (preserving existing working-tree edits).

## 4. Verification Gates

- Offline deterministic checkers: `build_nb3_planes.mjs --check`, `apply_nb3_pack.mjs --all --check`, `build_plane_portraits.mjs --check`, `build_title_art.mjs --check`, `build_wing_plaques.mjs --check`.
- Vitest suites: `tests/render/artBible.test.ts`, `tests/tools/nb3Bridge.test.ts`, `tests/ui/titleArtManifest.test.ts`, `tests/ui/v8PolishP6.test.ts`, `tests/render/bulletContrast.test.ts`, `tests/render/airframes.test.ts`, `tests/render/rendererFoundations.test.ts`, `tests/render/v07Baselines.test.ts`, `tests/render/paletteBakery.test.ts`, plus `pnpm verify:fast`.
- Visual QA: inspect final rendered Flight Deck portrait board, all-biome contact sheet, wing plaques, and live built Flight Deck / in-game captures via `pnpm gfx:capture`.
