# b1: Classic Stage 1 mini-boss `enemy_classic_heavy_tank` rebuilt as a heavy desert siege tank

This folder holds own art only (no reference pixels). The in-game captures use `?v8art=1` on port 4251, made with
`captureC1.mjs` (frozen clock, the tank's HP pinned at full / 55 % / 12 %, then killed for the wreck). The
translucent pilot is a capture artefact. The orange corner brackets on the turret are the game's lock-on UI, not boss art.

## What the sim dictates

C1 is a rail-held elite enemy, not a multi-part boss. It has one hitbox of radius 18 px, and both attacks spawn at the unit centre:

- the 3-orb curtain, read as the main gun;
- the aimed needle pair, read as the coaxial gun.

So the turret pivot is the unit centre: the volley visibly leaves the turret, and the weak-point vent on the turret
roof sits inside the hitbox. Sim data is untouched.

## Files

- `design-studies-A-B-{1x,3x}.png`: two full-size silhouette and value studies over the real Stage 1 dirt and over sand.
- `contact-sheet-{1x,3x}.png`: the committed pack over dirt and sand. It shows turret directions (d08, d05, d11, d00,
  d04), damage tiers 1–3 (the damaged turret from tier 2) and the wreck, with the FX frames along the bottom.
- `ingame-before-top-after-bottom-1x.png`: the second encounter (row 241). Top row is the legacy olive tank; bottom
  row is the new tank at full, firing, mid, near and wreck.
- `ingame-after-r4-encounter1-1x.png`: the first encounter (row 168): roll-in under the banner, full, main-gun shot,
  mid, near, wreck at 20 and 120 ticks.
- `ingame-after-full-gun-mid-near-3x.png`, `ingame-after-wreck-3x.png`: 3x crops.
- `rounds-ingame-r1-full-r2-full-r3-near-r4-near-3x.png`: in-game look-and-fix rounds.

## Design studies

- **A, siege tank (chosen).** A wide twin-track hull, one big round turret on the sim centre and one long main gun. The
  turret is where the bullets come from, it can traverse toward the pilot, and it reads as a tank at a glance.
- **B, casemate assault gun.** A long hull with a fixed bow howitzer and a small dorsal cupola. It had bigger oxide
  masses, but it read as a truck, and its gun muzzle sat 40 px below the real bullet origin.

## Look-and-fix log (3 biggest problems each round)

1. **Sprite r1** (preview over dirt and sand): (1) the silhouette was a flat square box, (2) the turret and gun were too
   small to dominate, (3) the wreck breach was a flat bright square.
   Fixes: turret 37 px wide, gun 58 px long with a fume extractor and muzzle brake, a longer glacis wedge, explicit lit
   bevels on the north and west edges of the deck, engine block and bins.
2. **In-game r1**: (1) the near-death fires buried the machine like a bonfire, (2) the deck was too light and flat
   against the engine block, (3) the wreck's "snapped" gun was still whole on the fallen turret.
   Fixes: at most 5 fires; tier-1 hits only steam. Deck one ramp step darker. The gun is built in pieces (a stub stays
   on the turret and the barrel lies on the sand).
3. **In-game r2**: (1) the engine's generic "<25 % HP" flame sat right on the turret vent and hid the weak point,
   (2) the light tread ladders were the noisiest element on screen, (3) the hull damage holes added stray colours.
   Fixes: the generic flame is skipped for this unit only (its overlay burns instead). Treads one step darker.
   Hole lips now use the next tone of their own ramp.
4. **In-game r3**: checked the main-gun sequence: recoil of 4 px decaying over 10 ticks, the turret kicks 1 px, and a
   3-frame muzzle blast appears at the barrel tip. Checked both encounters and the wreck.
   Remaining issues: (1) the damaged turret went over the 16-colour cap, (2) `-0` recoil offsets, (3) the busiest
   state is still near death. Fixed the first two. Kept near death busy on purpose: the machine still reads under it.
5. **r4** (accepted): compared side by side with the Stage 2 boss at 3x. It uses the same material language (gunmetal,
   red oxide, hazard bands, selective outline, long lower-right shadows) and is clearly smaller and simpler.

## Checks at r4

- Value range: from the darkest recess (V 0.09) to the brightest lit plate (V 0.94). The machine uses 21 colours,
  all from units.json ramps.
- The magenta orbs and needles stay readable over the gunmetal and oxide.
- Flag off: all 10 capture checkpoints are pixel-identical to a build of the base commit.

## Honest shortfall

- The silhouette is still a fairly regular rectangle. That is right for a tank, but less striking than the crane's
  asymmetric boom.
- The light engine-deck grilles compete a little with the turret for attention.
- Near death, the fires and smoke make it busy, though the machine stays legible.
- The engine's generic enemy muzzle flash still pops 6 px from the centre, on the turret, alongside this pack's own
  muzzle blast.
