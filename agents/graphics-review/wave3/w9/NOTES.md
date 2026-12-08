# w9: Classic Stage 9 "Glacier Pipe" stage tiles

To rebuild the assets, run `node tools/tilegen/stage/build.mjs classic_s9 [--check] [--preview <dir>]`. The source is `tools/tilegen/stage/configs/classic_s9.mjs`, which uses the k9 kit. The runtime shows the result behind `?v8art=1` through the `classic_s9` entry in `stageTiles/registry.ts`.

## Departure from the brief: no fjord water

The `classic_s9` semantic grid contains no water cells. It holds only four kinds:

| letter | kind | code | cells |
|---|---|---|---|
| `n` | ICE_SHEET | 13 | 4035 |
| `i` | CLIFF | 8 | 652 |
| `u` | CHASM | 20 | 925 |
| `y` | PIPELINE | 24 | 388 |

The sim treats every one of these cells as solid ground. Ground units spawn on chasm cells; for example, the shutter bunkers at r31 and r95 and the light tanks at r71. `stageTiles.test.ts` requires every semantic cell centre to keep its water/solid class at 100%.

As a result:

- **No woven sea, floes or ice-edge coast.** These cannot appear without contradicting the gameplay truth. The arctic-slate ramp is not used.
- **No coast-pass extension.** I did not build the ice-edge option, because no stage would use it. Stage 2 stays byte-identical.
- **The sea roles are bound to the kit's fjord ramp.** They are never painted.

The chasm bands take the "dark fjord" role instead. They are glacier gorges:

- a deep blue ice floor with crevasses, darker toward the middle;
- a black-blue north wall face;
- a long hard shadow cast by the north-west rim;
- a bright lit lip, `#f4f8f4`, on the south rim.

If the owner wants real water here, the semantic grid (sim data) has to gain water kinds first.

## What the config builds

| semantic | visual |
|---|---|
| `n` ice sheet | Calm snow, with the wind-streak variants only in low-frequency clusters. It also carries sastrugi blocks, bare-ice lakes with crevasse blocks, and rock nunataks. Lakes and nunataks are denser where a screen would otherwise be empty, judged by an openness measure. |
| `u` chasm (6 or more cells) | A gorge, as described above. Smaller chasm specks become light bare-ice lakes. |
| `i` cliff (6 or more cells) | A rock outcrop: the scree is closed into one solid mass, the outline smoothed, a facet light applied, a lit rim on the top-left, a dark rim on the bottom-right, and a 5 px shadow on the snow. Smaller specks stay snow. |
| `y` pipeline | Runs 1–3 cells wide become a pipe graph, with no ladders between parallel pipes. A height-field painter draws each tube with exact elbows, tees and caps. Details: flanges every 16 px, a trestle under every other straight cell, valves with handwheels, a hard shadow to the lower-right, and a selective `#0b0d1a` outline. Blocks of 4×4 cells or more become concrete pads. |

Other results:

- **Landmarks.** 13 landmarks of 8 types. The icebreaker is left out because there is no water. They keep clear of every Stage 9 spawn in the `k.*(R(), C())` format.
- **Tiles.** 1245 tiles, under the RAM cap.

## Look-and-fix rounds

Each round was judged at 1× and 3× against Stage 2 and the k9 mocks.

1. **Round 1.**
   - The gorges and lakes showed Wang stair-steps. Fix: smoothed the signed-distance outline.
   - Rock scree was spread everywhere. Fix: only cliff components of 4 or more cells become rock.
   - Chasm specks read as dark holes. Fix: they become lakes.
2. **Round 2 (first in-game round).**
   - The rock read as busy boulder lattices. Fix: closed the scree into solid masses, smoothed the outline, added facet light.
   - The open late stretches were blank. Fix: denser lakes and nunataks driven by openness.
   - Too many small outcrops. Fix: raised the minimum rock component to 6 cells.
   - I tried snow caps on the rock. They produced hollow "pens" and blew up the tile count, so I reverted them.
3. **Round 3 (in game).**
   - The rocks were too flat and dark at 1×. Fix: lifted them one tone, with the facets carrying the light.
   - Fix: a darker gorge face and shadow, a flat gorge floor and calmer snow, to raise macro/micro and lower p05.

In-game metrics (`cap4`, own art plus units):

| frame | V p05 | macro σV | macro/micro | %V>0.6 |
|---|---|---|---|---|
| start | 0.18 | 0.20 | 1.24 | 62% |
| mid | 0.18 | 0.19 | 1.30 | 75% |
| late | 0.18 | 0.20 | 1.14 | 64% |

These beat the k9 mocks, which reached p05 0.35–0.40 and macro/micro 1.25–1.29. They still miss the mixed-land gates of 0.15 and 1.5, because the snow is meant to stay a calm, bright mass.

## Readability

The table gives the OKLab ΔE×100 of the shot body (`#08e8dc`) and the bullet body (`#d41ae8`) against every terrain colour covering at least 0.5% of the stage. This check is pinned in `tests/render/stageTilesClassicS9.test.ts`.

| colour | area | shot ΔE | bullet ΔE |
|---|---|---|---|
| `#eae9de` snow | 59% | 17.2 | 42.4 |
| `#2c5791` gorge floor | 6.2% | 41.0 | 31.5 |
| `#7eaad0` lake ice | 6.1% | 17.0 | 29.5 |
| `#c9d7de` snow streak | 2.8% | **13.6** (lowest) | 37.6 |
| `#7899b8` | 2.1% | 21.1 | **28.1** (lowest) |

In game, the shots' `#0b0d1a` rim and S 0.97 keep them instantly readable on snow, ice and gorge. Magenta bullets read everywhere. See `ingame-s9-mid-readability-3x.png`. I made no palette tone change. The palette gained only the `pipeline` tile ramp, which is the existing pipe and steel colours.

## Units that fade on snow (not edited; for the unit-pack owners)

- `enemy_radar_spire`: a pale grey block on `#eae9de`. Its silhouette comes almost entirely from its shadow.
- `enemy_cryo_interceptor`, and the light-grey torpedo bombers: they read mainly through their outline and shadow.
- `enemy_shutter_bunker`: its cream roof is weak on snow, though acceptable thanks to its dark base and shadow.

See `ingame-s9-start-units-on-snow-3x.png`.

## Files

| file | contents |
|---|---|
| `ingame-s2mid-vs-s9-start-mid-late-boss-1x.png` | after |
| `before-legacy-s9-start-mid-late-boss-1x.png` | flag off, legacy |
| `stage-terrain-rows*.png` | whole-stage terrain and landmarks |
| `zoom-*-3x.png` | details |
