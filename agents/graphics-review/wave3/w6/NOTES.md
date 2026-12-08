# w6: Classic Stage 6 "Dunes Maze" in game (v0.8 wave 3)

Own art only; Stage 2 panels are the approved reference. Regenerate: `node tools/tilegen/stage/build.mjs classic_s6`
(`--check` prints "identical" x3; Stage 2 `--check` also stays identical). Candidate A preview: `S6_WALL_STYLE=A node tools/tilegen/stage/build.mjs classic_s6 --preview <dir>` (this overwrites the assets; rebuild without the variable afterwards).

## Wall rework (the lead's flagged weak point)
The k6 tile-kit walls (flat grey strips round a flat dark grid, `before-after-maze-2x.png` left) are replaced by a coded
raster pass, `tools/artgen/stages/classic_s6_walls.mjs`, run from the config's `landPass` over the WALL-vertex footprint:
- sandstone-and-concrete ramparts: bright walkway top with a darker paved centre path and cross joints, crenellated
  parapet (lit merlons, shadowed crenels), lit N/W lips with a sandstone base course, deep dark S/E faces with a
  selective #0b0d1a outline at the foot;
- square towers (22 px) on convex corners (>= 52 px apart), with their own taller faces, corner merlons and a gun well;
  buttress piers (lit caps) every 30 px on long S/E faces; 13 gatehouses with iron doors on long south faces;
- hard 45-degree cast shadows: 9 px from ramparts, 14 px from towers, 4 px from towers onto walkways;
- lobed sand drifts against the windward N/W feet;
- thick masses keep a 13 px rampart ring round a sunken court: warm packed-earth slabs 24 x 12 (staggered, 3 tones, lit
  lips, dark joints), drain channels, tyre tracks, oxide-paint supply boxes on ~1 block in 4. All 48 x 48-periodic so
  courts deduplicate.
Candidates (`walls-candidates-A-vs-B-{1x,3x}.png`): A "battered" (sloped glacis on all four sides) vs B "elevated"
(3/4 view: 7 px masonry south face, 10 px on towers). **Chose B**: A read as bevelled flat tiles at 1x; B's tall dark
south face gives the walls real height and frames every corridor.

## Desert (derived in the config; the grid has only desert and wall)
Kit sand bases; hard-pan flats and lifted reg shelves (the k6 reg was near-black, now one step lighter) from value noise;
two sinuous wadi channels (2 vertices wide so they read as a channel, not a dotted line); two rare oases (grass ring +
pool); 19 crescent dune stamps via the new stamp layer (`tools/tilegen/stage/stamps.mjs`), all with the NW wind. 12-13
set-pieces from the k6 pack, clear of every structure spawn. `bunker_ruin` was retired from the manifest: a grey dome with
a dark door reads as the stage's destructible shutter bunker (the shared suite bans bunker look-alikes).

## Rounds
1. First raster pass: walls gained mass and long shadows, but towers read as wall sockets, lit-side buttresses were
   ugly nubs, reg blobs were black holes, only 5 dunes landed (one try per candidate cell).
2. A vs B built and compared at 1x/3x; B chosen. Towers enlarged with taller faces and corner merlons; buttresses only on
   S/E faces; stamp placement tries 8 positions per cell; reg lifted.
3. Walkway centre path and pier caps (the walkway over a pier read as a pale tab); wadi widened; court floor made
   48-periodic (tiles 1666 -> 1497, RAM cap ~1750) and markings thinned; in-game capture at port 4266.
4. In game: hard-pan flats trimmed; bunker_ruin retired; final captures.

## Readability (measured)
CIE76 dE of the enemy bullet body (#d41ae8 / #ff38d4) against every terrain colour: min 86.5 (oxide paint). Aqua shot
(#08e8dc) against every sand/ground/wall colour: min 53.3. Only the oasis pool teal is close to the shot (dE 29.7), on
two small pools. In the captures bullets keep their dark rim on both the cream walls and the brown courts
(`ingame-late-3x-crop.png`). These are pinned in `tests/render/classicS6Terrain.test.ts`.

Frame metrics (in-game, with sprites and fire): mean S 0.45-0.50, p95 V 0.92, p05 V 0.12-0.35, macro sigmaV 0.14-0.19.
The open-desert frames (start, mid) stay under the 0.18 macro diagnostic: calm bright sand is most of the screen.

## Weakest
The open-desert screens are still the plainest part of the stage beside Stage 2 (sand body plus a few dunes); the
oasis grass is a flat PixelLab rag; every tower is the same design. The tile budget is tight: 1524 tiles of about 1750
under the 2 MB cap, so more unique decoration needs care.
