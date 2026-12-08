# f5: fixes to the Stage 2 and Stage 3 bosses (review n1, ranked items #7 and #11)

All art here is our own. In-game captures use `capture-boss.mjs` (this folder) on the v0.7 bridge with `?v8art=1`,
port 4325. They are 2x canvases, so a "2x" crop is 2x art. The pilot shows semi-transparent: that is a capture
artefact. The clear banner covers the Stage 2 wreck in game, so `s2-wreck-before-after-2x.png` composites the wreck
sprite over a crop of the real in-game ground.

## Stage 2 boss (`s2-boss`)

| Round | Problem seen | Fix |
|---|---|---|
| r1 | The core plinth was a flat pale slab. The wreck slab was flat grey with one scorch. | Rebuilt the housing roof as a recessed well (rim, `#677284` step, `#414a5a` floor, iris). Added a wreck char pass with a crater. |
| r1b | The char was speckle, then a 4 px checkerboard. The crater sat under the boom. | Switched to smooth value noise. Moved the crater north-east of the boom. Clustered the embers so the orphan clean-up keeps them. |
| r2 | The full-health well reads. At near death the well still washed to a flat warm grey. | Found the cause: it is not hull art (it survives retro quality and a disabled overlay). It is the exposed-core dynamic light, at 150 px radius and 0.6 intensity. |
| r3/r4 | At 96 / 0.4 the wash halved. | At 64 / 0.32 the glow stays round the core and the well's steps hold (`s2-core-rounds-near-2x.png`). |

## Stage 3 dreadnought (`c3-boss`)

| Round | Problem seen | Fix |
|---|---|---|
| r1 | The deck was blinding `#eee6cc` with blind-like seams. Damage was peppercorn dots. The bridge roof was a flat white band and symmetric. | Warm `ship_deck_warm` deck with staggered plank joins. Broad soot fields and real breaches. Gunmetal, asymmetric bridge with a starboard rangefinder. |
| r2 (new sea) | The starboard and stern flare, the 1 px boot and the outline were dark-on-dark on the deep navy. The tier-2 oil read as a ghost hull with a red outline. Over the beach, the lead wake showed before the ship did. | Continuous red boot stripe and a lifted flare. Oil repainted as a dark, ragged film. The wash fades in over the entry. |
| r3 | The near-death core casing bleached white under the core light. | Core light 104 / 0.42. The wreck deck chars two steps. |

On the lagoon and the deep water, the hull now separates on every side. The wake's white churn and quarter arms read
against the sea's own cyan dashes. The water shadow stays to the lower-right (`c3-water-before-after-2x.png`).
The contact sheets now render on the real `classic_s3` water (`c3-sheet-*`). The old backdrop imported a removed tile
generator and broke the build.

## Weakest points

- The Stage 2 crater is only 21 px across. At 1x it reads as a dark burnt patch with a few embers more than as a deep
  crater.
- The Stage 3 wake still runs over islands that scroll under it, because the overlay has no terrain mask. The entry
  fade only covers the arrival.
- With the flag on, the near-death core light is tighter on both bosses. This is a render-only spec value, but the
  core glow is a little less dramatic.
