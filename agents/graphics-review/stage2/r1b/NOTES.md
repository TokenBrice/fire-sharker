# r1b: Stage 2 boss `boss_c2_gantry` rebuilt as a harbour crane-fortress

Own art only in this folder (no reference pixels). In-game captures use `?v8art=1` on a local preview (port 4222).
Invulnerable-pilot translucency in the captures is a capture artefact.

## Files

- `design-studies-A-A2-A3-B-ortho-2x.png`: silhouette and value studies over the real arena terrain.
- `hull-before-after-wreck-{1x,3x}.png`: the old olive slab hull (s2-air), the new hull, and the new collapsed-crane wreck.
- `ingame-before-1x.png`: the old boss in-game (mid, near, wreck).
- `ingame-after-r5-1x.png`: round 5 in-game, at full health, mid damage, near death, during the entrance (t30, t80) and in the defeat sequence (w20, w70, w120).
- `ingame-after-{full,mid,near,wreck120}-3x.png`: top of the playfield at 3x.
- `rounds-full-r1-r5-1x.png`: full-health frame from each look-and-fix round.

## Design studies (rejected candidates)

- **A, boom along the back edge**: the boom ended up under the HUD bar and the boss read as a flat slab.
- **A2, transverse boom across the middle**: it cut the boss in two and ran across every bullet origin.
- **B, open portal gantry on two legs**: it read light and toy-like, and the two legs read as separate machines (the old design's flaw).
- **A, orthographic**: flatter than the oblique version, with no stacked height.
- **Chosen, A3**: a forward lattice boom down the left side, oblique lift 0.4. It gives the strongest height read through the long detached boom shadow, it is asymmetric, and it keeps the deck mass.

## Look-and-fix log (each round: in-game capture plus a same-scale side-by-side with the reference crop; 3 biggest differences)

1. **r1**: (1) ruts too wide, (2) dust read as bushes, lamp glows too big, (3) the entrance lead shadow was hidden by the WARNING banner and the locked core did not read as a weak point.
   Fixes: split the ruts into belts, made the dust lighter and sparser, made the lamp glow smaller, set the lead shadow to 170, added amber core slits and a pulsing glow, gave the crawler warheads, used fewer and larger deck plates, and lengthened the hull shadow to (16,20).
2. **r2**: (1) the rut trails ran down the whole screen like ghost stripes, (2) the wreck was a placeholder of flat grey slabs, (3) the deck plates lacked the reference's bold bevels.
   Fixes: ruts limited to 110 px, the wreck rebuilt from the real hull (crushed, sagging into a central chasm, scorched, boom fallen across, orphan cleanup), plates raised 2.4 px.
3. **r3**: the wreck now reads as the crushed crane splitting apart. (1) The deck between the plates had the same value as the plates, (2) there was less large-mass value structure than the reference, (3) shadows were shorter than the reference's.
   Fix: deck surface one step darker.
4. **r4**: (1) the plates still read weakly, (2) a pale square on the live casemate turned out to be the generic hit flash (not boss art), (3) the dust under the right track was still slightly blotchy.
   Fix: lit north and west bevel strips on every big plate.
5. **r5**: the bevels now read and all checks pass (see below). Accepted.

Checks at r5:
- The boss dominates the top half (about 225×170 logical px).
- The silhouette reads at a glance (crawler tracks, deck, core housing, boom).
- The boom shadow sells the height.
- Enemy bullets (magenta) stay readable over the gunmetal and oxide.
- The core reads as the weak point.
- Fires stay lit by damage tier, the boom buckles in the last phase, and the wreck collapses.

## Honest shortfall vs the reference

The reference gets its punch from very few large masses with hard bright bevels and long, uniform dark shadows.
This boss still carries more small detail (rivets, grilles, pipes) than the reference. Its value range across the deck is narrower, so at a glance it reads busier and flatter.
Its ground shadow is mostly hidden under the outboard tracks.
