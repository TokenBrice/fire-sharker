# f2: review fixes for c-fort, c-rail, s2-ground, pilot-l (Track L)

Source: the independent review `agents/graphics-review/wave3/n1/REVIEW.md` (ranked items #9, #10, #15, plus every
other defect it lists for these four packs). Fixed in the generator sources (`tools/spritegen/units/c/*.ts`,
`tools/spritegen/units/s2/*.ts`). Packs rebuilt with `node tools/spritegen/build{CFort,CRail,S2Ground}.ts`, hashes
re-pinned in `tests/render/{cFortPack,cRailPack,s2GroundPack}.test.ts`.

## How it was checked

In game with `?v8art=1` on port 4322: `cap.mjs` here (the wave3/q1 capture script moved to the v0.7 bridge
`window.__FIRE_SHARKER__`) teleports the scroll cursor to a spawn row on a frozen clock and grabs the 810x1080
canvas (exact 3x). "Before" is a detached worktree of the base commit (389c962) built and captured with the same
`shots.json`. Unit positions in both runs are identical, so the crops line up. `ba.py` writes the before|after crops.
New tile terrain checked: Stage 1 and Stage 6 desert sand, Stage 9 snow, Stage 2 and Stage 3 sea. Stages 4, 5 and 10
are still on legacy terrain. `pv.py` / `ship.py` give the packed-sprite views: the runtime's black silhouette
shadow over the stage-kit ground colours (s1 sand, s6 sand, s9 snow, s9 concrete, s9 steel, legacy dark).

Evidence (only our own art):
- In game: `grid_node-ingame-s9-3x.png`, `radar_spire-ingame-s9-3x.png`, `cruiser-ingame-s2-3x.png`,
  `wakes-ingame-s2-3x.png`, `crawler-ingame-s4-3x.png`, `fort_structures-ingame-3x.png`,
  `desert_units-ingame-s1s6-3x.png`, `rail_vehicles-ingame-3x.png`.
- All frames / packed: `grid_node-gun-frames-3x.png` and `cruiser-turret-frames-3x.png` (all 16 directions before and
  after), `cruiser-turrets-packed-3x.png`, `crawler-vs-landship-packed-3x.png`, `fort-packed-3x.png`,
  `rail_cars-packed-3x.png`, `desert_units-packed-3x.png`, `wrecks-packed-3x.png`.

## Review item → status

| Review item | Status | What changed |
|---|---|---|
| #9 grid node gun d13–d15 L-hooked barrels | **fixed** | Gun rebuilt: bigger oxide dome on a gunmetal collar, thick steel tubes (r 1.5, ±3 px) with no cradle boxes or dark muzzle rings (both made the hooks). Barrels are straight and separate in all 16 frames. d05 and d11 still show a normal 22.5° stair-step. |
| grid node: flat toy pad, no snow / concrete separation | **fixed** | Dark gunmetal kerb skirt, four recessed gunmetal deck panels. |
| #9 heavy cruiser: fused "brick" triple barrels | **fixed** | Wider gun house, three steel barrels 4.5 px apart: three lines show in every frame, including 45° and 90°. |
| #9 heavy cruiser: pale "snowman" barbettes | **fixed** | Dark gunmetal turret ring under each house. Live-turret barbettes are gunmetal rings. The baked B / X turrets sit on gunmetal barbettes with a darker house, so the stack reads as two masses. |
| heavy cruiser: smooth deck | **fixed** | Staggered plank butt joins and four deck hatches. |
| #10 delete dead `v8l_classic_heavy_tank` | **already done (q1)** | Not in the c-rail pack, build, MAPPING or test (checked). |
| #10 heavy crawler clones heavy landship / oversized | **fixed** | Redesigned: waisted gunmetal body on four separate corner track pods, red-oxide trim, stepped roof with dark hatches and vents, solid yellow bumper blocks, single-barrel oxide wedge turret. Opaque 39x45 (was 47x51). Frames 64² / 50² / 50x54; MAPPING and test size band updated. Ring (0, −1) unchanged. |
| #15 destroyer / gunboat wake on the transom | **fixed** | `V8_UNIT_RIGS` `wakeY` 3 px aft: gunboat −22 → −25, destroyer −47 → −50. With 4 px the gunboat wake came loose from the hull in game. |
| #15 radar spire pad vanishes on concrete; enlarge dish | **fixed** | Darker recessed floor inside a raised gunmetal kerb, dark footing ring, yellow range markers. Reflector ~30 % larger. Frame 56x64 → 60x68, anchor 27,38 → 29,42 (still the plinth centre) so no sweep pose clips. |
| radar spire wreck: smooth fish-like dish | **fixed** | The fallen reflector is broken into ribs (alternate panels removed). |
| fort bunker: pale rim blends; open barrels dim | **fixed** | 1 px dark gunmetal footing bezel; open-state barrels lit steel. |
| coastal battery: pale ring bleeds; barrel-neck jaggies | **fixed** | Darker outer skirt ring (not on the wreck); thicker gunmetal barrel and neck. |
| citadel flak: barrel gap on diagonals; intact wreck collar | **fixed** | Pairs 1 px further apart; collar breached in three segments on the wreck. |
| bomb depot: specular stripe; bare wreck cradle | **fixed** | Upper-left highlight stripe on the roof curve; charred buckled ribs and rubble in the wreck. |
| bridge: asphalt and lane markings, 2 px girders | **already done (q1)** | q1 rebuilt it north–south with an asphalt deck, dashed centre line and plate girders. No change. |
| locomotive: split boiler highlight; black-hole stack | **fixed** | One continuous upper-left highlight strip; the stack has a lit 2 px lip round a small sooty mouth. The dome still casts a small shadow onto the boiler. |
| rail flak car: short dark barrels; reads like the cannon car | **fixed** | Barrels 2 px longer (3 px broke the art-bible dark-edge limit on d06) in lit steel with pale flash hiders. The rear end is a planked deck with two pale steel lockers. |
| rail cannon car: wandering yellow pixel; thin barrel tip | **fixed** | Centred steel roof hatch, stable in all 16 frames; barrel 1 px thicker to the muzzle. |
| citadel rail drone: beetle read; dark pods | **already done (q1)** | q1 rework: ivory shell, ducted pale rotor rings, 3-frame spin. Checked in game on S10. No change. |
| supply truck: canvas edge merges into sand; twin of convoy truck | **fixed** | Dark-brown tie-down rails along the canvas skirts; roof rack and spare wheel on the cab. |
| Vanishing check, desert sand (S1/S6) and snow (S9) | **fixed** | The s2-ground desert shutter bunker, AA pit and rocket battery (tan rings) melted into the bright sand. Each now has a dark earth footing under a darker sandbag / berm ring. The other ground units in these packs hold on sand and snow (see crops). |
| `slag_minelayer` (named in #10) | **deferred** | It is in c-seaair, which another task owns. |
| pilot-l | **no review items** | The review lists nothing for it. Its tank and gunboat are overridden at runtime by s2-ground, so it was not rebuilt. |

## Still weak

- The cruiser's baked superfiring turrets point their barrels under the live turrets. That is correct for the
  geometry, but from above it reads as barrel-less turret houses.
- Wrecks could not be judged in game: flamer fire and explosion FX cover them for many frames. They are checked as
  packed sprites only (`wrecks-packed-3x.png`). The radar wreck's ribbed reflector is subtle at 1x.
- The locomotive never spawned inside my teleport windows, so it was checked on the packed preview only.
- On the dark legacy ground of Stage 4, the new gunmetal crawler body is darker than the old rust one. The oxide pods
  and turret carry it.
