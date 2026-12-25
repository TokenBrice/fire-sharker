# v7-planes-jets — v0.8 Track S + NB3 art for the four jet aircraft (wasp, lancer, shrike, chakram)

Loaded with `?v8art=1` (listed in `assets/sprites/packs.json`). `sheet.png` + `manifest.json` (schema v1,
`generator: pixelmask/v1`, `pixelScale: 1`, 1 art px = 1 logical px). 56 sprites: 40 bank frames + 16 exhaust frames.

## Sources and rebuild

| What | Where |
|---|---|
| P1 bank frames (hand-finished grids) | `tools/pixelmask/v7-planes-jets/sprites/v8s_jet_<plane>_p1_<bank>.pm` |
| Exhaust flicker frames (hand-authored) | `tools/pixelmask/v7-planes-jets/sprites/v8s_jet_<plane>_exhaust_<0..3>.pm` |
| Planform / height model used to draft the bank grids | `tools/pixelmask/v7-planes-jets/geometry.mjs`, `draft.mjs` |
| P2 recolour (ramp map, no pixel edits) | `tools/pixelmask/v7-planes-jets/variants.mjs` |
| Compile to this folder | `node tools/pixelmask/v7-planes-jets/compile.mjs` |
| Critique sheets (5 grounds, 1x/3x/4x/6x) | `node tools/pixelmask/v7-planes-jets/sheets.mjs --out <dir>` |
| Exhaust attach points from the compiled frames | `node tools/pixelmask/v7-planes-jets/attach.mjs` |
| In-game P1/P2 side-by-side capture | `node tools/pixelmask/v7-planes-jets/capture-coop.mjs --weapon wpn_seeker` (after `pnpm build`) |

`draft.mjs` rewrites only the `grid:` block of a .pm; the hand work lives in each file's `overrides:` / `patch:`
blocks and survives a redraft as long as the canvas does not change. Palette: `assets/palettes/units.json`; this pack
added `jets_amber` (P2 livery), `jets_volt`, `jets_emerald`, `jets_cyan` (weapon accents and plumes).

## Ids and `replaces`

| Plane (weapon) | Sprite ids | Replaces | Canvas, anchor (= sim hitbox) | Drawn b0 size |
|---|---|---|---|---|
| VX-5 Volt Wasp (`wpn_seeker`) | `v8s_jet_wasp_p{1,2}_{bm2,bm1,b0,bp1,bp2}` | `plane_seeker_p{1,2}_<bank>` | 29×30 @ (14, 13) | 29×29 |
| PL-7 Prism Lancer (`wpn_beam`) | `v8s_jet_lancer_p{1,2}_<bank>` | `plane_beam_p{1,2}_<bank>` | 23×38 @ (11, 17) | 23×38 |
| FS-2 Cyan Shrike (`wpn_spread`) | `v8s_jet_shrike_p{1,2}_<bank>` | `plane_spread_p{1,2}_<bank>` | 37×27 @ (18, 13) | 37×26 |
| KX-6 Cobalt Glaive (`wpn_chakram`) | `v8s_jet_chakram_p{1,2}_<bank>` | `plane_chakram_p{1,2}_<bank>` | 33×20 @ (16, 10) | 31×20 |

All bank frames: `layer: L3_AirUnits`, `silhouette: true` (the renderer's solid air shadow and hit-flash come from
the manifest silhouette), same canvas and anchor within a plane, so the shield/focus arcs (sized from the b0 entry)
and the bank switch never jump. Banks are a real roll about the fuselage axis (bm2 −38°, bm1 −19°, bp1 +19°,
bp2 +38°; the lower wing projects shorter; the lit side follows the roll). Per D-100, each jet carries its own
signature P1 livery (Wasp: yellow-gold + neon volt-lime pods; Lancer: emerald-jade + mint-white rail; Shrike:
arctic white/silver + electric cyan leading edges; Glaive: royal cobalt + ice-silver crescent blades) and a
high-contrast deterministic P2 wingman livery (pearl-white/pale-steel on Wasp/Lancer/Glaive, deep marine-teal +
ice-cyan on Shrike), keeping exact 0-px alpha parity and each plane's weapon colour identity in both liveries.

## Exhaust flicker (render hook `src/render/sprites/v7PlanesJets.ts`)

Frames `v8s_jet_<plane>_exhaust_0..3` (`silhouette: false`), anchor = top centre of the plume (row 0 sits right under
the nozzle), stepped every 2 render ticks, staggered per pilot, drawn before the hull at:

| Plane | Plume | bm2 | bm1 | b0 | bp1 | bp2 |
|---|---|---|---|---|---|---|
| Wasp | 4×8, one | (−1, 17) | (−1, 17) | (0, 17) | (1, 17) | (1, 17) |
| Lancer | 3×7, two | (−3, 21) (0, 21) | (−2, 21) (0, 21) | (−2, 21) (1, 21) | (−1, 21) (1, 21) | (−1, 21) (2, 21) |
| Shrike | 3×8, two | (−5, 14) (2, 14) | (−5, 14) (3, 14) | (−5, 14) (4, 14) | (−4, 14) (4, 14) | (−3, 14) (4, 14) |
| Chakram | 3×8, two | (−7, 10) (5, 10) | (−8, 10) (7, 10) | (−8, 10) (7, 10) | (−8, 10) (7, 10) | (−6, 10) (6, 10) |

Logical px from the hull anchor. Takeoff and the dash afterburner stretch the plume vertically, as for the v0.7 plume,
which is not drawn for these three planes under the flag.

## Where guns and sockets sit (sim is unchanged)

Sim shots spawn on the hitbox row (`muzzleOffsetFx = 0`): seeker micro-missiles at x = ±12, beam lanes 0 / ±5 / ±13–16
/ ±23–25, spread lanes 0 / ±5–6. The art puts the Wasp's missile rails at x = ±11.6, the Lancer's beam on the lance
tip, and the Shrike's spread on the wing roots. Mismatches for the sim re-freeze are listed in
`agents/graphics-review/wave4/p1/critique-log.md` (§ Mismatch table).
