# b6: Classic Stage 6 boss `boss_c6_super_bomber`, the six-engine super bomber (v0.8 wave 3)

Pack: `assets/sprites/c6-boss/` (see `MAPPING.md`). Sources: `tools/spritegen/units/bossC6/`, `tools/spritegen/buildC6Boss.ts`.
Rig: `src/render/bossVisualsClassic/c6SuperBomber.ts`, behind `isV8ArtEnabled()`. Test: `tests/render/c6BossArtBible.test.ts`.
No PixelLab generations. Own art only in this folder. In-game captures: `pnpm build`, `capture-c6.mjs` on port 4286 with
`?v8art=1`. Canvas captures are the 540×720 backbuffer (2× logical). The translucent pilot is a capture artefact.

## Evidence
- `studies-A-B-1x.png`: two full-size silhouette + value studies over the golden dunes (silhouette, colour, greyscale).
  A is a straight tapered wing with six radial engines, a fuselage and a tail. B is a swept flying wing with buried jets.
  **A was chosen**: its cross-shaped silhouette and six repeated prop discs and cowl rings read at a glance, and its long
  shadow carries the altitude. B read as one dark chevron slab, and its engines vanished into the wing.
- `sheet-states-full-mid-near-wreck-1x.png`, `sheet-full-3x.png`: contact sheet over the dunes.
- `ingame-before-after-full-mid-near-canvas2x.png`: legacy camo bomber vs v0.8, at full, mid and near death.
- `ingame-r5-full-mid-near-top-canvas2x.png`, `ingame-r5-full-top-4x.png`: final round.
- `ingame-rounds-r1-r5-full-canvas2x.png`, `ingame-rounds-r1-r5-near-canvas2x.png`: rounds.
- `ingame-r5-defeat-a20-...-a136-canvas2x.png`: defeat and break-up sequence.

## Look-and-fix log

| Round | Seen | Fixed |
|---|---|---|
| r0 (studies) | The first airframe was mid blue-grey, close to toy-like. The nacelles were long pale tubes that read as pipes. The white bands hid behind the outer nacelles. | Wing one ramp step darker. Nacelles shorter and navy. Bands moved outboard. Props redrawn as edge-on discs, then squashed less so they read as discs. |
| r1 | Mid and near damage showed a rash of identical fires (every hole, every dead gun, every engine). The core hatch was a pale box. | Only two holes and the burning engines show flame. Dead guns and other holes smoke. Smoke puffs per source reduced. Core leaves made navy. |
| r2 | Smoke read as scattered dark balls. The break-up was hidden under the STAGE CLEAR banner. | Denser, shorter-lived puffs, so the trails read as columns. |
| r3 | The wing read as one flat navy plane. Bevel lines were faint, and the regular spar line made a grid. | The aft half of each panel is now one step lighter (a big lit plane behind the spar). The spar line was dropped. The remaining breaks have a black groove and a near-white lip. |
| r4 | The falling sections still dropped behind the banner. | Sections lose airspeed and drop behind the centre section (up-screen), tumbling outward. Each one's shadow closes in until it hits the sand, where a fireball and sand plume rise. |
| r5 | Accepted: big dark mass, bright bands and bevels, crisp long shadow, readable bullets, staged damage, visible break-up. | Hashes pinned. |

## Honest shortfall
- **The wing still reads flat beside the original's bevels.** Its value structure is two tones plus thin bevel lines. The
  reference gets more from thick raised plates.
- **Fins and tail are under the HUD.** At the sim's hover height, the fin and tailplane sit under the boss bar for most of the fight.
- **The break-up overlaps the banner.** It now plays above and beside the STAGE CLEAR banner, but its first ~15 ticks still overlap it.
- **The props are discs seen almost edge-on (22-28×13 px).** They are bold as a repeated row, but they are not big round discs.
- **No roll.** The gentle bob is carried only by the shadow breathing. A hull roll would move the turrets off their sim sockets.
- **Ground gap.** The stage terrain under the arena is still the striped legacy dune fill in captures. The plane was also
  checked over the new dune palette (contact sheets).
