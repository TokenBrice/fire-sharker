# w1: Classic Stage 1 (desert airbase) stage tiles

Config: `tools/tilegen/stage/configs/classic_s1.mjs` (build: `node tools/tilegen/stage/build.mjs classic_s1 [--check]`).
Outputs: `assets/tiles/classic_s1/tileset.{png,json}` (768 tiles), `assets/maps/classic_s1.json` (11 landmarks).

## Mapping (semantic → material)
- **Takeoff (rows 0-36).** Runway on exact vertices (x 63-207, centred). Markings:
  - chevrons and an end bar under the overpass, threshold keys, aiming blocks, edges, centre dashes;
  - craters, repair patches and rubber skid marks.
  - The bombed gap (rows 25-28) is drifted sand around a cracked crater pan.
  - Two west aprons and one east apron. The control tower and helicopter pad stand on the west aprons; the east apron has parking stands.
- **Rubble compounds** (rubble plus the wall and bunker cells joined to it) are rock mesas. Rubble interiors are raised terraces (`rock_highrock`), so cliff lips and shadows come from the kit.
- **Gun-port bands** (rows 99-102, 107-110, 118-121) are full-width concrete walls. Their openings are dark tarmac ports. The land pass adds a straight lit rim, a 3 px face and a 6 px cast shadow.
- **Bunker, wall and road clusters with no rubble** are rectangular concrete pads (the bounding box when compact). Thin bare wall lines stay sand.
- **Open ground (~59%)** is calm sand. The kit ripple is smoothed in broad patches so the 16 px repeat does not show. It is broken by:
  - value-noise rock outcrops with terraces;
  - cracked-earth pans;
  - loose scrub fields;
  - four dirt tracks that steer round obstacles and clear their verges.

## Palette and pipeline
- **Palette.** The k1 palette has no sea ramp. Every sea role is bound to one inert code (hardstand red, used only by the kit's kerb tiles, which this stage never draws). `landPass` asserts that no land pixel carries that code. The registry turns the sea layer and glints off.
- **Pipeline changes (minimal, marked w1):**
  - `assemble.mjs` gets an optional `composeTile` hook, the kit's sand + tarmac + concrete rule. It is needed wherever an apron meets the runway.
  - `landmarks.mjs` gets an optional per-type `y` band, so airfield pieces stay on the airfield.

## Images
| file | what it shows |
|---|---|
| `ingame-s1-start-miniboss-mid-late-vs-s2-1x.png` | in game, v8art; the last panel is Stage 2 |
| `ingame-s1-start-late-vs-s2-3x.png` | the same at 3x |
| `before-after-s1-start-mid-late-1x.png` | legacy and new, in pairs |
| `mocks-vs-ingame-airfield-desert-perimeter-1x.png` | each k1 mock next to the closest in-game frame |
| `takeoff-filmstrip-1x.png` | ticks 9-159: overpass, taxi, lift-off |
| `stage-full-6cols-1x.png` | the whole stage; the bottom-left column is the start |

## Open issues
- **Enemy scout fighters on sand.** Their tan-yellow bodies sit close to the sand's value, so they read only by outline and shadow (unit pack, not edited).
- **Landmark pack (k1).** `v8p_lm_s1_aircraft_a` has 8 px of `#b8860b` that trip the hazard-yellow check (exempted in the test row). `aircraft_a` and `hangar_row` never find room, so 8 of the 10 types are placed.
- **Concrete pads.** They are plain stained slabs with nothing built on them. Rubble-compound mesas keep some rectangular outlines from the semantic cells.
- **Dark end.** Dark values are thin (V p05 ≈ 0.27, against 0.10-0.15 on Stage 2): a sand stage has few dark masses beyond cliffs, shadows, ports and tarmac.
