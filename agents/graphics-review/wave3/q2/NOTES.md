# q2: c-seaair and c-small judged in game

Every unit in `assets/sprites/c-seaair` and `assets/sprites/c-small` was found in a real Classic stage with `?v8art=1`
and captured at exact 3x (1920x1080 viewport, so the canvas is 810x1080 = 3 x 270x360), then fixed in its sources and
checked again in game.

Capture method: `tools/hunt.mjs` is a throwaway script using the same debug-bridge and frozen-clock approach as
`tools/gfx/capture.mjs`. It launches a stage, jumps the scroll to just before the spawn, steps until the enemy id is on
screen, then saves logical 1x/3x crops around it over N frames. `tools/capture.mjs` itself is unchanged. Helper scripts:
`montage.mjs`, `crop.mjs`, `extract.mjs` (pack sprites with composites), `lineup.mjs` (sprites on flat new-style
terrain colours with a hard offset shadow), `colours.mjs` (ramp usage per sprite), `frig.sh`. Example run:
`node agents/graphics-review/wave3/q2/tools/hunt.mjs --port 4272 --out <dir> --jobs agents/graphics-review/wave3/q2/tools/jobs.json`.

## Evidence

| File | What |
|---|---|
| `ba-large-3x.png` | before / after, 3x in game: convoy, corvette, minelayer, glacier gunship, bomber (S3), bomber (S9) |
| `ba-frigate-3x.png` | sky frigate before (S10 entry) / after (S10 second frigate, mid-screen, radial volley) |
| `frigate-final-sprite-3x.png` | final frigate hull with its three turrets, plus the corvette and the minelayer, on S10 ground and S3 sea |
| `ba-small-3x.png` | before / after, 3x in game: carrier ace, aegis ace, cryo interceptor, foundry interceptor, mine drone |
| `film-carrier-turn-before-after-3x.png` | carrier ace u-turn on S3 (down → SW → W), 24 frames 4 ticks apart; rows 1–2 before, 3–4 after |
| `film-bomber-bank-3x.png` | torpedo bomber on S3 (`bomber_pause_broadside`): d08 → bank right → stop → leave (row 1 + 3 frames), then the S3 cruise sweep (before) |
| `film-gunship-bank-3x.png` | glacier gunship on S9: drift-in banks, hover, leave |
| `film-mine-pulse-aegis-cryo-3x.png` | mine drone lamp pulse (S9), aegis ace dive hook (S10), cryo interceptor dive hook (S9) |
| `convoy-wreck-sink-2x.png` | convoy killed on S3: explosion, burning husk, sink-and-fade |
| `lineup-new-terrain-3x.png` | red player, s2-small scout / flank / mirage, every c-small unit and the bomber on the new palettes: S3 sea, S9 fjord water, S9 snow, S9 ice, S1 sand, S6 sand, S3 jungle, dark citadel |
| `lineup-new-terrain-3x-before-cryo-fix.png` | the same line-up before the cryo and the final cobalt and slate ramps |

## Look-and-fix rounds

- **Torpedo bomber (37 spawns).** R1 in game: headings correct through the S3 sweep, a solid offset shadow, ivory reads
  on the sea, but the bank frames and the prop overlay were never drawn: nothing in the renderer used them. Fix: rig
  `bank`/`props` plus a marked renderer hook. R2 in game: the props, rendered as 1-px dark blades, were invisible. They
  became hand-placed pale blur bars for every heading and both banks, and the frames lost their static prop bar. The
  bank roll was also the wrong way round (`bp1` raised the screen-right wing); I flipped the sign. R3 in game: at 24°
  the right bank turned the whole aircraft dull grey; settled on 20°.
- **Carrier ace (37 spawns).** R1 in game: navy-on-navy over the S3 sea weave, nearly invisible (headings track the
  u-turn correctly). Moved to a new cobalt ramp. R2: the line-up on new terrains and 16 headings were fine, but the
  in-game crops showed the body mostly lands on ramp step 1, so the lift was only one step. R3: lifted the low end of
  the cobalt ramp. Now clearly brighter than the dark sea, yellow edges intact, distinct from the red player, the
  amber scout and the grey-blue flank interceptor.
- **Sky frigate (showpiece).** R1 in game: a flat tan "wooden boat", hairline keel, ivory barbettes under ivory turrets,
  no visible engines. First fix darkened the deck: wrong direction (lost value against the dark S10 ground). R2: flipped
  to the reference's light-on-dark masses: pale deck, ivory pods, dark navy barbettes and gun houses. The 16-colour cap
  kept dropping the bridge glass, nozzle glow and planks (they are the rarest colours, and the old bridge glass sat
  inside the citadel mesh). R3: hull capped at 11 + outline with those details stamped afterwards, plus red pod nose
  caps as an identity accent. In game it now reads as a warship and stays clear of the magenta radial ring.
- **Others:** aegis ace obsidian → slate (sank into the dark S10 ground); cryo interceptor ice → frost (white on S9
  snow and ice); glacier gunship bank wired and its sign fixed.

## Table

| Unit | Stage / scroll where verified | Issues found | Status |
|---|---|---|---|
| sea convoy | S3, scroll ≈2760–2840 (killed ≈2840, wreck to ≈3070) | none: bow wave, stern wake, boot stripe; wreck burns, sinks and fades with the loader | verified, no change |
| missile corvette | S1, scroll 3440–3563 (hover by the red blimp) | none: pale hull pops on the dirt; bow turret aims at the player, which is where its aimed shots go | verified, no change |
| slag minelayer | S4, scroll 287 and 624–764 | none: ochre on brown dirt keeps its value contrast; solid shadow | verified, no change |
| sky frigate | S10, scroll 295 (entry) and 1075–1229 | flat and bland, invisible keel, turrets merged into barbettes, engines unreadable, details lost to the colour cap | **fixed** (3 rounds). Turrets aim at the player like its aimed rockets; the radial ring fires from the hull centre (sim) |
| glacier gunship | S9, scroll 1362–1557 | bank frames never drawn; bank sign inverted | **fixed**. Open: navy on the *legacy* S9 grey concrete is only medium contrast (strong on the new snow) |
| torpedo bomber | S3 309–515 (sweep), S3 pause-broadside, S9 251–458 | banks and props never drawn; props invisible; bank sign inverted | **fixed** (3 rounds) |
| carrier ace | S3, scroll 531–641 (u-turn) | navy on the dark sea | **fixed** (3 rounds) |
| aegis ace | S10, scroll 147 and 336+ | dark field on dark ground | **fixed** (slate ramp) |
| cryo interceptor | S9, scroll 147 and 720+ | ice white on snow and ice | **fixed** (frost ramp) |
| foundry interceptor | S4, scroll 147 | none: rust and hazard yellow read on the dark S4 ground | verified, no change |
| cryo mine drone | S9, scroll 886 | none: the 4-frame lamp pulse plays (rig `pulse`) | verified, no change |

## Still weak

- Air shadows (renderer-wide: silhouette at 22,26) almost vanish on the darkest grounds (S10 citadel, the dark sea).
  That is outside these packs; I did not touch it.
- The bomber's right bank (`bp1`) is still a little duller than `d08`, because the roll turns its top away from the light.
- Prop bars are 1 px. They read as a flicker in motion, but are subtle in a still frame.
- Bank comes from lateral velocity, not turn rate. That is enough for these sim paths (velocity changes in steps).
