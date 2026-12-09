# f3: Classic Stage 1 (desert airbase) and Stage 3 (archipelago) in-game fixes

All captures are in game with `?v8art=1` on port 4323, mostly with hold fire so the ground shows.
Before = the k1/w1 and k3/w3 assets at `389c962`; after = this branch.
Mini-boss frames use the capture tool's `atNNNN` scroll checkpoints, because Stage 1 has no end boss.
Judged at 1x and 3x beside Stage 2. Three look-and-fix rounds per stage; round 3 includes a helipad redo after the 3x look.

## Images
| file | shows |
|---|---|
| `s1-before-after-ingame-1x.png` | Stage 1 at start, the helipad apron (420), the canyon (1600) and both mini-bosses (2130, 3190); Stage 2 reference on the right |
| `s3-before-after-ingame-1x.png` | Stage 3 at start, 420, mid, the first island (2130), 3190 and the boss |
| `s1-details-before-after-3x.png` | 3x: mesa bevel, scrub and raised pad; the helipad; the cracked pan |
| `s3-details-before-after-3x.png` | 3x: island sand and the edge pool; shoal rim and sandbars; the lighthouse shoal |
| `classic_s1-landmarks-before-after-3x.png`, `classic_s3-landmarks-before-after-3x.png` | the landmark packs on stage ground |
| `s1-s3-after-with-fire-1x.png` | firing (wpn_spread): shots, magenta bullets and pickups on the new ground |

## Defect table
| # | stage | defect (in game) | fix | status |
|---|---|---|---|---|
| 1 | S1 | `aircraft_b` is a 1 px black wireframe octagon round a tiny spindle (n1 #8). A round ring plus a crossed rotor read as a gun sight at 3x (round 3). | Track L rebuild: square bevelled helipad with a painted H beside the machine; bigger ivory pod with a brick band; skids; a stopped three-blade rotor with long blade shadows | fixed |
| 2 | S1 | The fuel bowsers' and the hangar row's saturated livery red competes with enemies. | Muted to `citadel_brick` (S 0.64-0.68). Hangar row renamed `vault_sheds`. | fixed; `lookAlikeOk` removed |
| 3 | S1 | The empty `gun_pit` (closed sandbag horseshoe) looks like a turret pit / `aa_base`. | Replaced by `crate_berm`, a coded Track L mesh: a straight L sandbag berm, crates, a tarp pallet and drums. No ring, no opening. | fixed |
| 4 | S1 | `aircraft_a` has 8 px of `#b8860b` (hazard yellow, test exemption). | Wheel chocks are now dark rubber. | fixed; `hazardYellowOk` removed |
| 5 | S1 | Sand has the same 2-3 flecks in every 16 px tile: a rigid dot grid. | `ripples.mjs`: plain sand tiles are re-rippled from a 64 px non-grid pattern. Marks stay inside their tile; density per tile comes from diagonal drift noise. | fixed |
| 6 | S1 | Mesa tops are flat, with the same "\" fleck grid; dark kit notches sit on the lit north rim. | Diagonal fissures from the same pattern; 1-2 px lit bevel on the north and west rims; notches cleared to sand; broken strata 5 px inside the south and east rims | fixed |
| 7 | S1 | Cracked pans read as cobble paving: grey plates, thick dark grout. | Thick grout thinned (warm brown fringe), plates warmed to the dirt ramp. | improved (still a cell pattern) |
| 8 | S1 | Scrub fields are rows of identical clumps on the 16 px lattice. | Density down: open-ground scrub 0.45 to 0.3, semantic scrub thinned 30%. | improved (lattice rows remain) |
| 9 | S1 | Concrete pads and slivers past the takeoff are flat grey placeholders with wandering kerb bumps. | Squared off on the vertex lattice. Each becomes a raised plinth: lit north and west rim, 2 px south face, 3 px cast shadow lower-right. | fixed |
| 10 | S3 | The palette holds 57 unique colours (n1 #14). | Nine landmark-only `structures` colours folded into terrain colours (OKLab dE <= 6.1). Ramps keep their names. Now 48. | fixed |
| 11 | S3 | Beach sand body `#f9ebc4` (V 0.98) is blinding and washes out the aqua shots. | Sand S2-S4 at x0.9 (body `#e0d4b0`, V 0.88). Sparse warm ripple dashes on plain sand tiles. | fixed |
| 12 | S3 | Radio mast guy wires are jagged dotted 1 px runs. | Redrawn at exact 1:2 slopes in one cable grey, with lit anchor blocks. | fixed (the placer still never picks the mast) |
| 13 | S3 | Open-sea shoals have a near-white rim and pale sandbars (V 0.86), so they read as islets. | Shoal lip more than 44 px from a beach uses jade R2. Sandbars `#93a877` / `#a3b585` (submerged sand), rimmed with their own lighter tone. | fixed |
| 14 | S3 | A small water pocket cut by the field edge is drawn as a pure-white surf blob (island at 2130). | Pockets under 1200 px that touch the edge are tide pools (`coast.edgePoolMax`). | fixed |
| 15 | S3 | Jungle masses keep the 16 px Wang staircase. A straight macro-block seam shows inside the canopy. | none | open: the weakest S3 area |
| 16 | S3 | Gunboat columns sail across the sea-fort and lighthouse set-pieces (they spawn clear, but their paths cross). | none (would need path-aware placement) | open |
| 17 | S3 | A one-cell sand islet with a full surf ring under the start position reads like a fried egg. | none (semantic land cell; must stay solid) | open |
| 18 | S1 | Mesa outlines are still lattice-stepped with right-angle notches. | none | open: the weakest S1 area |

## Pipeline notes
- **New files.**
  - `tools/tilegen/stage/ripples.mjs`: the shared ripple pass.
  - `tools/artgen/stages/classic_s1_landmarks_f3.ts`: the S1 pack rebuild. It needs no PixelLab cache: palms and wreck are kept from the committed sheet, everything else is rendered from Track L meshes. Idempotent.
  - `tools/artgen/stages/classic_s3_f3.mjs`: S3 palette fold, sand and sandbar recolour of the kit, water sheet and pack, and the mast redraw. It uses an explicit old-to-new map, so a second run changes nothing.
  - `tools/spritegen/units/s1lm/crateBerm.ts`.
- **`seaLagoon.mjs`** gets three parameters: `open.lipLit` / `open.lipFar`, `bar.rimLit` and `coast.edgePoolMax`. Their defaults reproduce the old output, and Stage 2 still regenerates byte-identical.
- **Tile counts.** S1 grew from 768 to 911 tiles (1.24 MB); S3 from 1631 to 1649 (about 1.99 MB of the 2 MB cap: almost no headroom left).
- **Agreement.** 100% water/solid agreement at semantic cell centres on both stages.
