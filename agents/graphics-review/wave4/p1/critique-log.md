# p1 — v0.7 jets at the v0.8 art standard (Track S): critique log

Pack `assets/sprites/v7-planes-jets/` (see its `MAPPING.md`): VX-5 Volt Wasp (`wpn_seeker`), PL-7 Prism Lancer
(`wpn_beam`), FS-2 Cyan Shrike (`wpn_spread`); 5 bank frames each for P1 and P2 (30 frames, `replaces` all 30 legacy
`plane_{seeker,beam,spread}_{p1,p2}_<bank>` ids) and 4 exhaust flicker frames per plane. Sources in
`tools/pixelmask/v7-planes-jets/`.

## Method

The approved Track S fighter (`tools/pixelmask/sprites/v8s_player_*.pm`) and the u4 lessons set the method. Each plane
starts from v0.7's design (IMPLEMENTATION_PLAN_V0.7 §2.1, `src/content/planeHulls.ts`, the legacy bakery art in
`bakery/weaponPlanes.ts`) and keeps its silhouette family: the Wasp's forward-swept wings, mandible canards and
abdomen, the Lancer's lance and rear delta, and the Shrike's wide swept wing with nacelles. The planform plus a coarse
height model (`geometry.mjs`) drafts each bank frame's `grid:` (`draft.mjs`). Roll is a real rotation about the
fuselage, the lower wing projects shorter, the one key light is top-left at 45°, hard self-shadows are marched through
the height field, pixels snap to the material ramp by material, a lit rim runs on top/left edges, and the #0b0d1a
outline sits on the shadow side only. Hand fixes go in `overrides:` blocks. P2 is a ramp recolour (`variants.mjs`).
Every round was judged on `sheets.mjs` boards (Stage 2 grass, the Stage 2 woven sea, Stage 2 sand, snow, tarmac;
1x/3x/4x), with the approved red fighter and the s2 scout alongside, and in game (Stage 2, `?v8art=1`, port 4301)
through `tools/gfx/capture.mjs --weapon` and the co-op P1/P2 capture `capture-coop.mjs`. The original 1990 frames were
viewed only as a same-scale side-by-side in scratch and never copied or committed.

## Round 0: first draft (sheets)

- **All three:** the silhouettes already read as three different aircraft at 1x. Canopies were large, bright glass[2]
  slabs, and the hard right bank (bp2) dropped the whole plane one ramp step, murky on the dark sea.
- **Wasp:** wings were thin sticks, so the plane read as a stick figure, scrawny next to the approved fighter. The black
  wasp bands on the abdomen did not show (dark metal shaded up to grey). The missile rails poked forward like horns.
- **Lancer:** good lance, but the emerald capacitor spine was a 1 px hairline.
- **Shrike:** strong wide arrow and a good cyan band inside the leading edge, but the nacelles striped the centre like a
  barcode.

## Round 1 (sheets): fixes

- Wasp wing chord widened (root −1.4..6.8, tips forward to −6.2); thorax and abdomen thickened; canopy shortened. The
  bands became their own material (`band`, dark_metal[0..1]).
- Lancer spine widened (|φ| < 0.62) with a brighter core.
- Glass ramp limited to glass[0]/[2]/[3]: dark canopies with a top-left glint.
- Shading normals turn by 60% of the roll, so the lit side still swaps with the bank but bp2 no longer goes murky.
- Lint pass: 18–22 colours dropped to 14–16 (the livery's darkest step dropped, since the outline carries it; metals
  share 4 tones). Spans trimmed to the target sizes: Wasp 29×29, Lancer 23×38, Shrike 37×26 (b0). The perspective
  reference moved to the wing root, so b0 is 1:1.
- *Result:* the Wasp now reads as a wasp (striped volt-lime abdomen, broad forward-swept wings) and the Lancer spine
  carries its emerald identity.

## Round 2 (first in-game check plus sheets)

- In game (Stage 2 mid, each `--weapon`): the pack loads and every bank frame resolves through `replaces`. Seeker
  micro-missiles leave the ±12 px wing rails, the beam starts on the lance tip, and the spread fan leaves just ahead of
  the nose. The shield/focus arcs size themselves to the new hulls. The new exhaust plumes sit under the nozzles.
- *Found:* v0.7's gold wing-pod sprites still sit at their v0.7 render sockets, worst on the Wasp (±5 px on the wing
  root, while its missiles leave at ±12). See the mismatch table.
- *Fixes:* the Shrike's nacelles are tucked under the wing (only the intakes beside the canopy and the tailpipes behind
  the trailing edge show), so the centre is one clean mass. The Wasp's rails were shortened so they stop reading as
  horns. The legacy jet plume is skipped for these three planes under the flag; with the larger hulls it would have
  peeked out below the hull during a dash.

## Round 3 (in game, co-op P1/P2, focus, hard bank)

- P1 crimson and P2 amber side by side on the dark sea and forest: instantly told apart, and each keeps its weapon
  colour (volt-lime, emerald, cyan) in both liveries. The P2 Wasp is the closest to an enemy livery (the s2 amber
  scout), but its striped abdomen and forward-swept planform separate it.
- The focus hitbox dot lands on the wing root or cockpit centre of each plane. Graze ring and brackets are unobstructed.
- The hard left bank (bm2) reads as a real roll: the lower wing shortens, the fuselage flank shows, and the lit side
  swaps.
- *Fixes:* the Shrike's twin fins were canted harder (0.55 rad), so they show as a light and a dark blade with cyan tips.
  The Shrike's plumes were lengthened (3×8), because in game they read as two dots.
- Same-scale check against the 1990 reference (scratch only): our jets are larger (by design, 32–38 px against its
  ~24 px biplane) and hold value contrast on the woven sea as well as its sprite does.

## Round 4 (pixel polish plus final in-game check)

- Wasp: a volt-lime stripe one pixel inside the wing leading edge, following the u4 lesson that edge bands get eaten.
  It ties the wings to the abdomen and gives the big red wing mass one marking, like the approved fighter's yellow
  bands.
- Shrike: hand `overrides:` on all five banks recolour the two tailpipes as one dark-metal pair lit on the left; the
  draft had lit them unevenly.
- Final in-game capture (Stage 2 mid and late, each `--weapon`; co-op focus over forest; co-op bank-right over concrete):
  all three read on dark forest, sea and light concrete, P1 against P2 is clear, and the air shadow is the solid
  silhouette from the manifest.
- Lint: every frame has ≤ 16 colours, 0 bullet-band pixels, dark edge 0.61–0.67, and a lit edge brighter than the
  shadow edge. `LIT_BIAS` (quadrant heuristic) flags the left-bank frames because their up wing is the right one. That
  is physically right, and the art-bible edge test passes.

## Mismatch table (for the sim re-freeze task; nothing under `src/sim/` or in content was changed)

Logical px from the hitbox. Field 270×360; player clamp x 8..262, y 10..350 (`src/sim/constants.ts`).

| Plane | Item | Sim / v0.7 value | New art | Mismatch |
|---|---|---|---|---|
| Wasp | seeker shot origin | x ±12, y 0 | missile rails at x ±11.6 | none |
| Wasp | muzzle VFX `muzzleNoseDyPx` | 6 | nose tip at −12 | flash lands on the canopy, 6 px behind the nose |
| Wasp | wing pods (render `PLANE_WING_POD_SOCKETS`) | (±5, −0.5) | rails at ±12 | pods sit on the wing root; suggest (±12, −2) |
| Wasp | jet plume (`PLANE_PROPULSION`) | (±1.5, 6) | nozzle (0, 17) | replaced under the flag by the pack plume |
| Wasp | x clamp overhang | half span 8 → 0 px | −14 / +15 | 6 px off-field at x 8, 7 px at x 262 |
| Wasp | y clamp | | nose −12, tail +17 | 2 px above at y 10, 7 px below at y 350 |
| Lancer | beam lanes | 0, ±5 (L2), ±13–16, ±23–25 | lance tip 0; pods at ±5 on the delta | outer lanes are off the hull (as in v0.7) |
| Lancer | muzzle VFX | 13 | lance tip at −17 | beam base 4 px behind the tip, over the steel probe: reads fine |
| Lancer | jet plume | (±2, 12) | nozzles (±1.5, 21) | replaced by the pack plume |
| Lancer | x clamp | half span 8 → 0 px | −11 / +12 | 3 / 4 px off-field |
| Lancer | y clamp | v0.7 tail +14 → 4 px | nose −17, tail +21 | 7 px above at y 10, **11 px below at y 350** (largest) |
| Shrike | spread lanes | 0, ±5–6 | wing roots at ±5–6 | none |
| Shrike | muzzle VFX | 5 | nose −12 | flash lands on the canopy, 7 px behind the nose |
| Shrike | wing pods | (±8.5, 1.5) | on the wing | acceptable |
| Shrike | jet plume | (±3.5, 6) | nacelle nozzles (±4.2, 14) | replaced by the pack plume |
| Shrike | x clamp | half span 13 → 5 px | −18 / +19 | **10 / 11 px off-field** |
| Shrike | y clamp | | nose −12, tail +14 | 2 px above, 4 px below |

Flight Deck UI: the plane cards draw vector schematics from `PLANE_HULLS` (`ShipSchematic`, `ShotPatternPreview`),
not sprites. The new art keeps each schematic's silhouette family, but proportions differ (the Wasp's schematic wings
sweep from further aft, the Lancer schematic has no long probe, the Shrike's nacelles are visible). Plan §5.2 asks that
one source drive both, so that is a follow-up for whoever owns `planeHulls.ts`.

## Honest read: weakest points

1. The bank frames are drafted from a height model and then hand-touched; they are not drawn pixel by pixel like the
   approved fighter's. bm1/bp1 have small stair-step irregularities on the Wasp's volt stripe and the Shrike's wing
   band.
2. The Lancer's fin barely shows in any bank. It was meant as a roll cue but is lost at 1x.
3. The Wasp's gold v0.7 wing pods (render socket, out of scope here) still sit on the wing root.
4. The P2 Wasp's amber is close to the s2 amber scout's livery; shape and stripes carry the difference, not hue.

## Evidence (this folder)

`lineup-{1x,3x}.png` (approved fighter, scout, each jet P1+P2, five grounds), `<plane>-banks-{1x,4x}.png`,
`<plane>-exhaust-6x.png`, `ingame-before-after-p1p2-3x.png` (top: v0.7 art under the flag; bottom: this pack, same
tick, P1 in focus), `ingame-bank-right-3x.png`, `ingame-edge-clamp-3x.png` (both pilots at x 8 / 262, y 350),
`ingame-s2-mid-<weapon>.png` (`tools/gfx/capture.mjs --weapon`, invulnerable pilot drawn semi-transparent: L8).
