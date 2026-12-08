# u4 — Classic small air units (`c-small`, Track S): critique log

Pack: `assets/sprites/c-small/` (68 sprites: 4 × 16 direction frames + 4 mine-drone pulse frames). Sources:
`tools/pixelmask/c-small/*.pm`, planform drafts in `tools/pixelmask/c-small/drafts/`. Method and wiring: see
`assets/sprites/c-small/MAPPING.md`.

Every pass was judged on sheets from `tools/pixelmask/render-c-small-sheets.mjs`, rendered at 1×, 3× and 6× over five grounds:
Stage 2 grass (approved `classic_s2` tiles), the Stage 2 deep woven sea (the real `classic_s2` sea weave, decoded from
`tileset.json`), Stage 2 sand, wind-packed snow and a steel deck. The red player and the approved `s2-small` scout, flank
interceptor and mirage ace sit at the left of every line-up for scale and consistency. Close-ups at 5–10× were used
for pixel work. Evidence in this folder: `pass1-lineup-*.png`, `pass2-lineup-6x.png`, and the final `lineup-{1,3,6}x.png`,
`<unit>-headings-{1,3}x.png` (8 principal headings × 5 grounds), `<unit>-dir16-ring-1x.png`, `<unit>-dir16-filmstrip-6x.png`
and `mine-pulse-filmstrip-6x.png`.

Livery and silhouette brief, against the existing roster: red straight-wing player; amber straight-wing scout; steel-blue
twin-boom flank interceptor; ivory/orange delta mirage ace.

| Unit | Silhouette | Livery |
|---|---|---|
| carrier ace | gull "M" wing, radial cowl | navy + yellow |
| aegis ace | heater shield flying point-first | obsidian + brass |
| cryo interceptor | forward-swept jet, twin fins | ice white + black |
| foundry interceptor | twin-engine heavy, H-tail | rust + steel + hazard yellow |
| cryo mine drone | 8-spike sphere | frost white + dark spikes + amber lamp |

---

## Process lessons (apply to the next Track S unit)

- **The relighter eats shadow-side markings.** `relightAircraftTopLeft` turns every shadow-facing edge pixel into outline.
  A 1-px leading-edge stripe therefore disappears in exactly the frames that show the leading edge facing down/right,
  including `d08`, the pose players see most. Put marking bands **one pixel inside** the edge.
- **`k` in a mask is not dark.** Outline pixels in a mask get re-materialised from their neighbours, so "dark intakes"
  drawn with `shared.outline` come out as body colour. Use a real dark ramp, or nothing.
- **One glass centroid per sprite.** All glass is lit around a single centroid, so a second glass cluster (exhausts)
  pulls the canopy off-centre and turns it into a dark slot.
- Nudging rotated drafts by hand is slow and loses proportions. Describing the planform as polygons and
  supersampling it at 0°, 22.5° and 45° kept proportions consistent across headings. Hand corrections live in mask
  `overrides:` blocks and survive a redraft.

---

## 1. Carrier ace (`v8s_carrier_ace_d00..d15`, 28×28) — 3 passes

- **Pass 1.** Navy (`ace_navy`) popped on every ground, but the first planform was a straight, round-tipped wing with a
  round tailplane: a near-copy of the red player. Its yellow folding outer panels hung off the wing like detached claws.
  Redrawn as an inverted-gull "M" wing (leading edge peaks at the fold) with square folded tips. *Then:* the yellow
  leading edge vanished in `d04`–`d12` (the outline issue above), so the band moved one pixel inside. At 45°, `d02`/`d10`
  read as an "X" because the short rear fuselage and big tailplane matched the wing in weight. The rotated 22.5°/45°
  drafts also had broken, stair-stepped yellow.
- **Pass 2.** Redrafted from the planform: longer tapering rear fuselage, compact tailplane, 2-px yellow cowl ring.
  `d00`/`d08`/`d01` now read instantly as a gull-wing naval fighter, and the yellow chevrons trace the "M". *Remaining:*
  6-px yellow blobs on the 45° tailplane tips. The cowl in the shadow-facing frames (`d05`–`d07`) went to a dark navy
  ball, losing the nose.
- **Pass 3.** Hand `overrides:` in `m02`: trimmed the tail-tip yellow to 2 px and doubled the cowl ring behind its outer
  edge. Hand `patch:` on `d06` (diagonal toward the player) re-shades the cowl as a lit dome with a bright ring around the
  steel spinner. *Result:* 12–15 colours, darkEdge 0.33–0.43, no lint flags. Stepping in `carrier-dir16-filmstrip-6x.png`
  is coherent. **Still weak:** `d05`/`d07` noses are darker than the rest (physically right for the light, but less
  crisp than `d06`). The 45° frames remain the least "plane-like" of the set.

## 2. Aegis ace (`v8s_aegis_ace_d00..d15`, 28×28) — 4 passes

- **Pass 1.** Shield flying wing, broad edge forward, point aft. Field in the first, darker `aegis_obsidian` with brass
  rim, gold spine outline and gold fin lines. At 1× it read as a dark brown lump on sea and deck. The fins read as
  stripes, and it read as a beetle rather than an aircraft.
- **Pass 2.** Brightened my own new `aegis_obsidian` ramp, made the spine solid brass, added forward shoulder cannon pods,
  then a brass heraldic chevron to break the single muddy field into masses. *Critique:* in `d08` the pods hung down
  like insect legs. Shield + pods + nose pod read as a bell or umbrella (dome plus handle). The aft-pointing chevron
  plus the tail point formed an **up-arrow in `d08`**, so the most-seen pose read as flying away from the player.
- **Pass 3.** Flipped the concept: the heater shield flies **point-first** (the point is the nose). Convex ogive flanks
  sweep to a flat trailing edge with short horns, and the chevron apex sits at the nose. `d08` is now an unmistakable
  shield-shaped arrow toward the player, and nothing like the ivory straight-edged mirage delta.
- **Pass 3b.** `d08` canopy relit as a dark slot because the glass exhausts shared the glass centroid. Removed the glass
  exhausts (the horned trailing edge marks the tail). *Result:* 14 colours, darkEdge 0.29–0.47. **Still weak:** `d14`
  sits at darkEdge 0.29 (lint flag; the brass rim takes edge pixels). The brass share is high, though at 26 px it is not
  confusable with the round medal pickups.

## 3. Cryo interceptor (`v8s_cryo_interceptor_d00..d15`, 28×28) — 3 passes

- **Pass 1.** Forward-swept wing jet with a needle nose and twin fins: a distinct silhouette. Livery was too close to the
  steel-blue flank interceptor in value and hue, and the dark markings were only wingtips and nose.
- **Pass 2.** Lightened my new `cryo_ice` ramp toward white. Widened the wing chord. Added dark mid-span bands and dark
  tailplane tips, giving a clear white-and-black "orca" scheme that reads on snow through value and markings, not
  outline alone. *Remaining:* at 45° the dark tip and mid-span band crossed into a zebra/checker on the NW wing.
- **Pass 3.** Hand `overrides:` in `m02`: solid dark tip, clean white gap, 2-px chordwise band. *Result:* 11 colours,
  darkEdge 0.37–0.43, no flags. **Still weak:** on snow it relies on its markings and outline more than its body value.
  It is still the same hue family as the flank interceptor (silhouettes differ completely).

## 4. Foundry interceptor (`v8s_foundry_interceptor_d00..d15`, 28×28) — 4 passes

- **Pass 1.** Twin-engine heavy fighter, H-tail, rust wing, long gunmetal nacelles, black/yellow hazard tips. At 1× it was
  grey-on-grey over the deck and sea, and the rust wing was hidden by the nacelles.
- **Pass 2.** Rust nacelles: better contrast, but at 45° the rust nacelles fused with the rust wing into star-shaped blobs,
  and the 1-px black hazard stripe turned into a checkerboard. Then fat gunmetal pods: they buried the rust and it went
  grey again.
- **Pass 3.** Rust owns the big masses (wing, fuselage, tailplane). Stubby steel-ramp engine cowls ahead of the wing and
  steel exhaust fairings aft read as engines passing through the wing. Steel nose and end-plate fins. Plain yellow
  hazard tips.
- **Pass 3b.** The dark intakes (drawn in `k`) were being re-materialised as steel. Removed them. *Result:* 12–15
  colours, darkEdge 0.33–0.44, no flags. **Still weak:** on Stage 2 sand the rust is close in hue (value and outline
  still separate it), and the 45° frames are busy.

## 5. Cryo mine drone (`v8s_cryo_mine_drone_0..3`, 20×20) — 3 passes

- **Pass 1.** The vector draft lost the diagonal spikes at 20 px, so the mine was hand-drawn (4-fold symmetric
  `mirrorX` mask): gunmetal sphere, four long and four short spikes with frost tips, steel lamp ring, amber lamp. Reads
  as a mine at 1×, but grey-on-grey on the deck and dark sea.
- **Pass 2.** Inverted the values: frost-white (`cryo_ice`) sphere with dark gunmetal spikes. Now high contrast on every
  ground: the white body carries it on dark grounds, the dark spikes on snow. The legacy unit does not rotate, so
  **4 pulse frames** patch the lamp after relighting: dim → warm → flare (the steel ring catches the glow) → warm.
- **Pass 3.** Checked `mine-pulse-filmstrip-6x.png` stepped at 8 ticks per frame. The loop reads as a slow warning blink
  with no jitter (only the lamp changes) and no magenta (amber `core_amber` only). Checked against the medal and P
  pickups for confusion: clearly distinct (spiked silhouette, dark spikes). 10–11 colours, no flags.

---

## Final checks

- All 68 frames: ≤ 16 colours (10–15), units.json ramps only, zero semi-alpha, zero bullet-band pixels, lit edges
  brighter than shadow edges. Same canvas and anchor within every set (`tests/render/artBible.test.ts`, c-small block).
- 1× line-up (`lineup-1x.png`): five clearly different silhouettes and liveries, none olive-on-green or grey-on-grey,
  all distinct from the red player and the three `s2-small` fighters on all five grounds.
- Not captured in-game: no capture port was assigned to this task. Judgement is from the contact sheets over real
  Stage 2 terrain plus synthetic snow and deck.
