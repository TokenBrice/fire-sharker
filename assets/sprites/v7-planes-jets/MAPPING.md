# v7-planes-jets — Track S + NB3 art for the four jet aircraft (wasp, lancer, shrike, chakram)

Loaded unconditionally at boot as a core pack in `assets/sprites/packs.json`. `sheet.png` + `manifest.json`
(schema v1, `generator: pixelmask/v1`, `pixelScale: 1`, 1 art px = 1 logical px). 56 sprites: 40 bank frames
(4 jets × 5 banks × P1/P2) + 16 exhaust frames (4 jets × 4 frames).

## Sources and rebuild

| What | Where |
|---|---|
| Committed 1× NB3 bank overlays (D-100 P1/P2 liveries) | `assets/sprites/v7-planes-jets/nb3_sources/v8s_jet_<plane>_p{1,2}_<bank>.png` + `config.json` |
| Track S base silhouette `.pm` grids & exhaust flicker frames | `tools/pixelmask/v7-planes-jets/sprites/` |
| NB3 plane builder & art-bible/P2 parity checker | `node tools/artgen/planes/build_nb3_planes.mjs --check` (or `--generate` / `--build`) |
| Blit `nb3_sources/` into `sheet.png` & refresh `manifest.json` | `node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-jets [--check]` |
| Compile Track S `.pm` base silhouettes & exhausts | `node tools/pixelmask/v7-planes-jets/compile.mjs` |
| Exhaust attach points from compiled frames | `tools/pixelmask/v7-planes-jets/attach.mjs` |

All committed overlays lock strictly to `assets/palettes/units.json`, 0 forbidden magenta, 0 semi-alpha,
0 orphans (`config.json`: `alphaLock: true, p1p2Parity: true, zeroOrphans: true`), and exact 0-px P1↔P2 alpha parity.
After any intentional sprite change, re-verify `node tools/artgen/planes/build_nb3_planes.mjs --check`,
`node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-jets --check`, and update pinned hashes via
`pnpm freeze:art -- --pack v7-planes-jets --write`.

## Ids and `replaces`

| Plane (weapon) | Sprite ids | Replaces | Canvas, anchor (= sim hitbox) | Drawn b0 size |
|---|---|---|---|---|
| VX-5 Volt Wasp (`wpn_seeker` — Volt Wing-Pods) | `v8s_jet_wasp_p{1,2}_{bm2,bm1,b0,bp1,bp2}` | `plane_seeker_p{1,2}_<bank>` | 29×30 @ (14, 13) | 29×29 |
| PL-7 Prism Lancer (`wpn_beam` — Emerald Prism Laser) | `v8s_jet_lancer_p{1,2}_<bank>` | `plane_beam_p{1,2}_<bank>` | 23×38 @ (11, 17) | 23×38 |
| FS-2 Cyan Shrike (`wpn_spread` — Cyan Storm Fan) | `v8s_jet_shrike_p{1,2}_<bank>` | `plane_spread_p{1,2}_<bank>` | 37×27 @ (18, 13) | 37×26 |
| KX-6 Cobalt Glaive (`wpn_chakram` — Kinetic Chakram) | `v8s_jet_chakram_p{1,2}_<bank>` | `plane_chakram_p{1,2}_<bank>` | 33×20 @ (16, 10) | 31×20 |

All bank frames: `layer: L3_AirUnits`, `silhouette: true` (the renderer's solid air shadow and hit-flash come from
the manifest silhouette), same canvas and anchor within a plane, so the shield/focus arcs (sized from the b0 entry)
and the bank switch never jump. Banks are a real roll about the fuselage axis (`bm2` −38°, `bm1` −19°, `bp1` +19°,
`bp2` +38°; the lower wing projects shorter; the lit side follows the roll). Per D-100, each jet carries its own
signature P1 livery (Wasp: electric wasp yellow-gold + neon volt-lime pods; Lancer: emerald-jade + mint-white rail;
Shrike: arctic white/silver + electric cyan leading edges; Glaive: royal cobalt + ice-silver crescent blades) and a
high-contrast deterministic P2 wingman livery (pearl-white/pale-steel on Wasp/Lancer/Glaive, deep marine-teal +
ice-cyan on Shrike), keeping exact 0-px alpha parity and each plane's weapon colour identity in both liveries.

## Exhaust flicker (render hook `src/render/sprites/v7PlanesJets.ts`)

Frames `v8s_jet_<plane>_exhaust_0..3` (`silhouette: false`), anchor = top centre of the plume (row 0 sits right under
the nozzle), stepped every 2 render ticks, staggered per pilot, drawn before the hull at:

| Plane | Plume | bm2 | bm1 | b0 | bp1 | bp2 |
|---|---|---|---|---|---|---|
| Wasp | 4×8, one | (−1, 17) | (−1, 17) | (0, 17) | (1, 17) | (1, 17) |
| Lancer | 3×7, two | (−3, 21) (1, 21) | (−2, 21) (1, 21) | (−2, 21) (2, 21) | (−1, 21) (2, 21) | (−1, 21) (3, 21) |
| Shrike | 3×8, two | (−5, 14) (3, 14) | (−6, 14) (4, 14) | (−5, 14) (5, 14) | (−4, 14) (6, 14) | (−3, 14) (5, 14) |
| Chakram | 3×8, two | (−7, 10) (6, 10) | (−8, 10) (7, 10) | (−8, 10) (8, 10) | (−7, 10) (8, 10) | (−6, 10) (7, 10) |

Logical px from the hull anchor (live `V7_JET_EXHAUST` renderer offsets in `src/render/sprites/v7PlanesJets.ts`).
Raw `tools/pixelmask/v7-planes-jets/attach.mjs` floor-based measurements report `b0` right-nozzle `x = 1, 4, 7` for
Lancer, Shrike, and Chakram; the live renderer table adjusts the twin odd-width plumes to be symmetric around
`anchor x = 0` (`b0` right-nozzle `x = 2, 5, 8` and mirrored bank offsets). Takeoff and the Afterburner dash stretch
the plume vertically for all four jets.

## Where guns and sockets sit

Drawn hull envelopes (`hullHalfWFx`, `hullNoseFx`, `hullTailFx`) in `src/content/weaponPlanes.ts` clamp each jet to
≤ 2 px playfield overhang. Volt Wasp's trailing Volt Wing-Pods (`D-097`), Prism Lancer's dorsal rail, Cyan Shrike's
wing-root fans, and Cobalt Glaive's central chakram bay align visually with their rendered sprite geometry.
