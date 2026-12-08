# w3: Classic Stage 3 (tropical archipelago) in game

Build: `node tools/tilegen/stage/build.mjs classic_s3 [--preview dir] [--check]` (config `tools/tilegen/stage/configs/classic_s3.mjs`,
sea layers `tools/tilegen/stage/seaLagoon.mjs`). Stage 2 stays byte-identical (`build.mjs classic_s2 --check`).

## Images
| file | shows |
|---|---|
| `ingame-start-mid-isle1-isle2-late-boss-2x.png` | in game, `?v8art=1`: start, mid, first island, second island, late, boss |
| `s2ref-vs-mock-vs-ingame-ocean-coast-2x.png` | S2 approved sea, k3 ocean mock, in-game ocean, k3 coast mock, in-game coast |
| `before-after-mid-and-island-2x.png` | legacy terrain vs tile terrain (ocean, first island) |
| `filmstrip-16f-mid-3x.png` | 16 frames, 3 ticks apart, world-locked crop: the water drifts, nothing shimmers |
| `rounds-r1-r2-r4-ocean-island-2x.png` | look-and-fix rounds on the same two windows |
| `boss-c3-over-lagoon-sea-3x.png` | the rebuilt c3-boss battleship over the new water |
| `stage-full-1x.png` | whole stage, frame 0, landmarks |

## Rounds
1. First wiring: shoals, reefs, trenches present; island interiors read as sand with ice-hole pools (pinned semantic shallow
   cells drawn as foam discs); all sea set-pieces on the left.
2. Tide pools (small enclosed water: bank shadow L0, lit far lip, calm lagoon, no surf); set-pieces alternate sides.
3. In game: white structures sat on cream sand (light on light). Sand clearings round every spawn dropped, jungle made the
   inland default (structures now read light-on-dark), gun platforms only under emplacements; wider coast shelf.
4. Against the ocean mock the shoals were small single discs: satellite lobes, larger free shoals, more coral.

Per-frame pattern change: deep weave <= 2.6% of pixels, lagoon <= 10%, reef / sandbar static (`tests/render/stageTilesClassicS3.test.ts`).

## Boss (c3-boss, not edited)
The cream-deck battleship reads strongly on the dark weave and its lower-right cast shadow lands on deep water. Weak points:
the stage end puts a jade shoal under its left flank (the boss arena is not authored for the boss: the hull edge still
separates, but its shadow is weaker on jade), and its pale-cyan wake zigzag is close in hue to the aqua player shots.

## Weak spots
- Tileset is 1631 tiles, ~1.97 MB of the 2 MB per-stage budget: more static detail in the sea needs a tile-count trim first.
- Jungle edges are the 16 px Wang staircase and the 48 px macro block repeats; island interiors are fragmented by the
  ~20 pinned semantic pools.
- Stilt huts, fishing boats and the radio mast are never chosen by the one-per-window placer (7 of 10 types used).
- Gunboat columns sail across sea set-pieces (spawn points are kept clear, their paths are not).
