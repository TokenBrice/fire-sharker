# f4: Classic Stage 6 (Dunes Maze) and Stage 9 (Glacier Pipe) terrain repairs (v0.8 wave 4)

All images show own art only. Stage 2 (mid) is the approved reference in the 1x boards. "Before" is commit 389c962 and "after" is this branch. All captures used `--query v8art=1 --weapon wpn_spread` (aqua shots) on port 4324. No PixelLab: every repair is a deterministic code pass or a coded sprite.

## Regenerate

| Command | What it does |
|---|---|
| `node tools/artgen/stages/classic_s6_dunes.mjs [--check]` | Builds the v2 dune stamps (`assets/tiles/classic_s6/dunes.*`). |
| `node tools/artgen/stages/classic_s6_landmarks.mjs` | Builds the new `s6_wreck` and repacks the committed sheet. The retired `bunker_ruin` pixels are dropped. |
| `node tools/artgen/stages/classic_s9.mjs retone` | Maps the k9 snow ramp to the new ramp in `kit.png`. Idempotent. |
| `node tools/artgen/stages/classic_s9.mjs landmarks` | Rebuilds the coded set-pieces. Keeps the nunatak (retoned) and drops the icebreaker. |
| `node tools/tilegen/stage/build.mjs classic_s6\|classic_s9 [--check]` | Builds the stage. Stage 2 `--check` still prints identical x3. |

## Defect table

The defects come from the baseline in-game review (start, mid, late, boss and landmark frames, at 1x and 3x, against the kit mocks, Stage 2 and the reference) and from the n1 review (k6, k9, items #3, #4 and #12).

| # | Stage | Defect (before) | Fix | Status |
|---|---|---|---|---|
| 1 | S6 | Crescent dunes read as pasted "banana stickers": a flat lit band with a hard edge on the base sand and a chocolate rim (n1 #4). | New stamp generator `classic_s6_dunes.mjs`. The outer third of the windward slope is drawn as wind-ripple lines only, so it feathers into the sand. The lit slope has D4/D6 ripples. A 1 px sunlit D6 crest gives a crisp edge. The slip face is crisp D1 under the crest, then deep D2, then a longer D3 lee shadow with a broken toe. | fixed |
| 2 | S6 | The D7 crest `#fae6b2` (V 0.98) was over the sand cap. | D7 is retired from the stamps. Sand now peaks at D6 (V 0.94), on crest lines only (0.9% of the stage). | improved |
| 3 | S6 | `s6_wreck` was a plane nose stuck in a smooth beige egg (n1 #4). | Coded height-field wreck. The fuselage lies along the dune line. The nose and port wing are buried under a wind-carved drift with a feathered ripple slope, a sunlit crest and a dark slip face where the sand spills over the nose. The exposed part shows panel frames, a standing fin, a torn starboard wing and an oxide-burnt hole. Only the metal casts shadow. | fixed |
| 4 | S6 | The oasis pool was a tiny flat teal blob on a jagged grass rag (n1 #4). | The pools are bigger (radius 1.25 → 1.9 vertices). The outlines are smoothed. Inside: a calm, static weave A in the pool ramp, a 2 px bank shadow on the N/W, and a sunlit lap line on the S/E. Outside: a dark wet-bank ring. The grass gets a lit N/W rim, a shaded S/E rim and a 2 px shade. | fixed |
| 5 | S6 | Rocky reg patches read as dark speckle clouds with near-black holes. | Each patch is closed into one low shelf. The outline is rounded and the texture calmed (no R1 holes). The lip is lit on the N/W and shaded on the S/E, with a 2 px drop onto the sand. | fixed |
| 6 | S9 | Snow `#eae9de` (V 0.92, warm ivory) was blinding, and the shot body had no value margin over it (n1 #3). | The snow ramp is retoned to a cool ice-grey-white: body S5 `#c4cdd4` (V 0.83), S0–S4 lowered to match. `kit.png` and the landmarks are remapped by role. | fixed |
| 7 | S9 | The snow showed no visible drifts. | Drift pass: 56 long wind lenses on uninterrupted snow, each with a rippled windward feather, a lit crest (`#d9e0e4`, V 0.89), a crisp lee face and a fading toe. They keep clear of pipes, gorges, rock and landmarks. | fixed (subtle) |
| 8 | S9 | The `sastrugi_a` kit block left a grey rectangular wash on the retoned snow. | The block is dropped from the snow block pool. | fixed |
| 9 | S9 | Chasm bands were a mid-blue "lake" floor with stepped Wang outlines. They were not a strong dark element. | Crevasse voids. N/W: a lit, bevelled ice-cliff face 7–9 px tall, with a rim bevel, ice bands, vertical striations, ledge lines and icicles hanging 1–3 px into the void. The west face is bevelled. The floor is deep blue-black `#11203a` with darker cracks and sparse ice slivers. S/E: hard shadow `#060a14` and a crisp `#0b0d1a` edge. A cornice crest runs on the N/W rim. Outlines are smoothed at radius 5 (no scallops). Whole gorge tiles count as void, so crevasse blocks no longer draw false rims. | fixed |
| 10 | S9 | The kit included woven fjord water and an icebreaker, but the grid has no water. | No sea is built. The icebreaker is dropped from the manifest (it only makes sense on water). | done |
| 11 | S9 | `s9_pump_station` had 17 colours counting its shadow (n1 #12). | 15 opaque colours plus the shadow tint. The builder now enforces "15 + shadow" for every coded landmark. | fixed |
| 12 | S9 | `s9_derrick` had no `#0b0d1a` outline and highlights at V 1.00 (n1 #12). | Highlights are capped at `#e08a34` (V 0.88). New step-outline: shadow-side `#0b0d1a` where a part drops at least 4 px to its lower-right neighbour, which works over the derrick's own pad. | fixed |
| 13 | S9 | Sliced triangular snow wedges cut across `supply_huts` and `snowcat_wreck` (n1 #12). | Wedges removed. Rounded drift mounds now bank against the wall feet, and the snowcat carries a rounded snow load on its rear deck. | fixed |
| 14 | S9 | Pipeline highlights reached V 1.00 (`#ffc47a`, 0.46% of the stage). | Two top tones capped (`pipecap` ramp: V 0.88 / 0.90). | fixed |

## Readability (in game and measured)

The board `readability-shots-bullets-pickups-before-top-after-bottom-3x.png` pastes the game's baked spread shot, two bullets and three pickups onto in-game frames: sand, snow, and void plus ice cliff. All of them stay instantly readable.

- On the new snow the shot body (V 0.91) is now brighter than the ground (V 0.83). It used to be level with it.
- OKLab ΔE×100 between the shot and the snow body is 13.7, against 17.2 before. The lightness gap shrank while the chroma gap now carries the separation. Pinned: ≥ 12.
- Bullet ΔE is ≥ 31 on every common terrain colour.

In-game frame metrics:

| Stage | Frames | V p95 | V p05 | macro/micro |
|---|---|---|---|---|
| S9 | start / mid / late | 0.92 → 0.86–0.90 | 0.18 → 0.15 | 1.23 → 1.31, 1.15 → 1.34 |
| S6 | mid | 0.92 → 0.90 | — | — |

## Tests

`kitClassicS6`, `classicS6Terrain`, `kitClassicS9`, `stageTilesClassicS9` and `stageTiles` all pass, with hashes re-pinned. Semantic agreement is still 100%. Tile counts: S6 1553, S9 1339.

| Test change | Reason |
|---|---|
| Snow V band set to 0.78–0.86 | Deliberate retone. |
| `snowfx` / `pipecap` ramps added to the allowed palettes | New ramps. |
| Icebreaker removed from the expected manifest | Dropped with the water. |
| Landmark colour limit set to 15 + shadow | Matches the builder's new rule. |
| Gorge interiors: ≥ 0.85 dark and ≥ 0.93 dark-or-ice-face (was ≥ 0.90 dark) | The new lit N/W cliff faces cover some centres of the 3-cell bands. |

## Weakest

- **Stage 9, busy at 1x.** The semantic grid scatters many small chasm and cliff specks, so the screen carries lots of small dark shapes. The icicle fringe repeats on every rim. Pipe fragments float over the void where pipeline cells sit inside chasms.
- **Stage 9 drifts.** They are subtle at 1x.
- **Stage 6 oasis.** The grass ring is still the lattice's plus-shape.
- **Stage 6 wreck.** It is small at 1x.
