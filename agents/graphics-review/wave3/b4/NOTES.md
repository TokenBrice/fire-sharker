# b4: Classic Stage 4 boss `boss_c4_rail_dome`, the railway fortress (v0.8 wave 3)

Pack: `assets/sprites/c4-boss/` (see `MAPPING.md`). Sources: `tools/spritegen/units/bossC4/`, `tools/spritegen/buildC4Boss.ts`.
Rig: `src/render/bossVisualsClassic/c4RailDome.ts`, behind `isV8ArtEnabled()`. Test: `tests/render/c4BossArtBible.test.ts`.
No PixelLab generations. Every image here is our own art (game captures and generator output); nothing from the reference.
In-game captures: `pnpm build`, then `capture-c4.mjs` on port 4284 with `?v8art=1`. The faded pilot is a capture artefact.

## Design

The sim moves this boss **east-west** (`rail_traverse`, x 80–134) and stops the scroll for the fight, so the fortress
rides two east-west trestles spanning the chasm (render-only overlay, screen-fixed, entry glide undone) on four bogies
whose spoked wheels and coupling rods roll with its x (8 frames, one per 3.3 px). The gun car runs north-south on its own
spur, carried by an outrigger cradle on the fortress's right side, so its sim slide stays physically plausible.

Masses, in value order: the pale segmented dome (brightest, crown top-left near-white), the red-oxide wing plates and
engine house, the brass louvres of the radiator banks, dark gunmetal chassis and cradle, hazard-striped buffer beams.
The hull shadow is an overlay silhouette (12,16) drawn after the trestles, so it falls across them; the trestles cast
their own shadow 18 px down onto the gorge floor.

Weak point: the dome crown is 8 petals in a separate sprite. They open one step per fortress part lost plus one in
phase 2 (reactor glow leaking through the seams), and splay fully open when the four fortress parts are gone, showing
the reactor rising out of its well.

Damage: holes, scorch and soot; cracks across the dome petals that glow at tier 3; fires only at the two big tier-3
hits (the rest pour soot); cannon pits burn; torn radiator banks vent steam; the gun car is knocked off its spur and
burns in the cradle (`hideWhenWrecked: false` with the flag on). Wreck: the dome caved in and split, the chassis broken
behind the gun deck with its front section slewed off the south trestle, the left front bogie derailed, the stack
toppled, fires in the break. The trestles drift and fade with the hulk (the ground scrolls again after the kill).

## Files

- `studies-A-B-{1x,2x}.png`: two full-size silhouette and value studies over a rust-brown gorge (silhouette, colour, value).
  - **A (chosen):** dome-dominant traverser with an asymmetric outrigger cradle.
  - **B (rejected):** stepped ziggurat citadel on a long crawler with banks of small bogies. It read as a pale, toy-like slab; the small dome lost dominance.
- `sheet-final-{states-1x,full-3x,near-3x,wreck-3x}.png`: generator contact sheets (full, mid, near, wreck) over the gorge.
- `ingame-before-after-1x.png`: legacy (left four) against v0.8 (right four) at full, mid, near and wreck age 60.
- `ingame-rounds-r1-r4-1x.png`: full, mid, near and wreck age 110 for each in-game round.
- `ingame-r4-sequence-1x.png`: entry, full ×2, mid ×2, near, wreck ages 20/60/110/135.
- `ingame-r4-{full,mid,near}-3x.png`: top of the playfield at 3x.
- `capture-c4.mjs`: the capture driver (adapted from rollout/b3).

## Look-and-fix log

| Round | Seen (in game, side by side with Stage 2/3 and the reference) | Fix |
|---|---|---|
| r0 (sheet) | The chassis was as light as the dome; the dome was neither dominant nor bright; the cannon barrels read as ladders. | Dome enlarged (R 34) on `crane_plate` +1; chassis roof one step darker; barrels rebuilt as one housing. |
| r1 | Near-death was noise (a fire on every tier-3 spot and every dead socket); the cannons read as thin sticks; the trestle ties were nearly as loud as the boss. | Fires only at the two big tier-3 hits and in the cannon pits; banks vent steam; bigger cannon house and barrel; ties one step darker. |
| r2 | Next to Stage 2/3 the boss was grey on grey inside its own outline; the fully open petals flared white. | Red-oxide wing plates and engine house; gunmetal stack; petal opening reduced (max 1.4 rad). |
| r3 | The core's dynamic light washed the pale dome out around the open crown. | Core light 0.56 → 0.34, radius 140 → 104. |
| r4 | Accepted. The boss dominates the top half; bullets stay readable over the dome and oxide; the crown opening reads as the weak point. | Final pass: hashes pinned. |

## Honest shortfall

- **Still a rectangle.** The chassis outline is a chamfered box, and the dome and banks sit inside it. The silhouette
  reads "big machine on rails" rather than the reference's broken, stepped outlines. A rounder chassis would help.
- **The fully open crown is pale and busy.** At near-death the splayed petals, steam from the dead banks and soot pile up
  around the core into a light haze. It reads, but not as crisply as the closed dome.
- **The bogies are mostly hidden.** Only the left pair shows past the chassis. The rolling rods are visible only in
  motion and at 3x.
- **The gun car is plain** next to the fortress: a grey car with a pale turret. Its trucks only glint (the wheels face
  east-west, so they are not visible from above).
- **The in-game terrain is still the legacy classic_s4 tiles.** The trestles are this boss's own overlay. If the stage kit
  adds its own trestles, the two may double up near the boss.
- The wreck sprite is darker and lower in contrast than the live hull, by design (scorched). Its broken outline does most of the work.
