# q1: c-fort / c-rail checked in game (`?v8art=1`)

Both packs were previously judged only on contact sheets. Every unit was captured live with the debug bridge (`cap.mjs`
here: teleport the scroll cursor to the spawn row, frozen clock, 810x1080 canvas = exact 3x; `kill` frames move the
pilot under the target to capture wrecks). Throwaway helpers: `crop.py`, `units.py`, `ba.py`, `preview.py`. That
last one shows the packed sprite with the runtime's black silhouette shadow over the new-style stage-kit colours
(classic_s1 / s6 sand, s9 snow, concrete and steel) and a dark legacy tone.

Evidence: `<unit>-before-after-3x.png` (in-game, the same frame before and after), `wrecks-in-game-3x.png`,
`radar-sweep-in-game-3x.png`, `stage-kit-grounds-{before,after}-3x.png`, `c-rail-sheet-train-at-sim-spacing-3x.png`.

## Verification table

| Unit | Stage / scroll verified | Issues found | Status |
|---|---|---|---|
| radar spire | C9 scroll 0–1,100 (rows 23, 87) on legacy ice/rock | Read as a flat crate: 40 px pad, tiny mast, the dish a white smear. The tall mast showed only its shaded south face. Grey-on-grey on concrete. | **Fixed** (4 rounds): stepped oxide/ivory tower, small dark-kerbed plinth, wide bright bedspring antenna sweeping in 8 frames (rig `pulse`). The antenna is drawn in its own pass so its shadow doesn't blink the tower. Darker wreck. |
| citadel rail drone | C10 scroll 20–280 over citadel deck and dark sea | Grey-on-dark blob; the fans read as black holes; the body was hidden under the fans. | **Fixed** (3 rounds): ivory shell with an oxide spine, fans moved clear of the body, pale rotor discs, 3-frame rotor spin (rig `pulse`). |
| destructible bridge | C5 rows 76, 146 (scroll 864, 1,984) | **Spanned east–west across a river that runs east–west**, so the abutments stood in the water. The legacy olive bridge strip showed around it. Dark interior read as a fence. | **Fixed** (4 rounds): now spans north–south and is 51 px wide (covers the strip); asphalt deck, dashed centre line, bright walkways, ribbed plate girders, end portals; broken middle span. |
| train (loco + flak + cannon) | Core S3 set piece (rail path) | At the sim's ~53.4 px car spacing the cars overlapped: 8 px loco/flak, 2 px flak/cannon. | **Fixed**: loco art +8 px ahead of its anchor, cannon car −2 px (rig ring (0, −2)). Couplers meet; new test. Faces down = direction of travel. |
| flak / cannon cars, Classic | C4 rows 84–140, C6 rows 135–151 | Pairs spawned 20–28 px apart overlap heavily and crab sideways (`scroll_ground` vx). | **Open**: sim layout, out of scope (no render fix without moving sim data). |
| heavy crawler | C4 rows 97/169, C9, core S3 | Rust turret dome vanished into the rust hull at 1x. | **Fixed**: steel dome. Hull and turret pivot aligned; turret tracks the player. |
| locomotive | C4 rows 110, 162; core S3 | Mapped, shadow fine. Weathering blotches a little noisy. | OK (anchor shift only). |
| shutter bunker | C3, C4, C7 row 71, C9 | Closed / half / open switch correctly; shadow (7, 8) fine. | OK |
| coastal battery | C3 rows 136–180, C8 row 66 | Gun pivot and 16 directions track the player; ring reads on dirt, grass and sea. | OK |
| citadel flak turret | C10 rows 25–55 | Fine on deck and dark sea. | OK |
| turret grid node | C9 row 55 | Fine. Overlaps a shutter bunker by stage layout. | OK (layout noted) |
| bomb depot | C1 row 120, C3 row 139, C6 row 79 | Fine; the wreck switches correctly. | OK |
| supply convoy truck | C1 row 114, C5 row 116, C9 row 111 | Faces its sideways travel (16-direction hull). Flat cargo box, little shading. | OK, weakest of the untouched units |
| classic heavy tank | — | Superseded by c1-boss | **Removed** from the c-rail roster, build, sheet, MAPPING and test (`classicHeavyTank.ts` deleted) |

Every wreck was captured switching in game (`wrecks-in-game-3x.png`). All Classic stages except C2 still use the legacy
terrain. The bridge's dark legacy deck strip only matters there; the drone and radar were judged on both kinds of ground.
