# b10 — Classic Stage 10 final boss `boss_c10_mega_fortress` at the v0.8 standard

All images in this directory show our own art only. The 1990 reference was looked at and never copied, traced,
extracted, committed or fed to a generator.

## What was built

- **Pack:** `assets/sprites/c10-boss/` (manifest v1, `sheet.png` 1024×1220, 110 sprites, [MAPPING.md](../../../../assets/sprites/c10-boss/MAPPING.md)).
  - `replaces` covers all 17 legacy ids.
  - `dirSets` gives 16 directions for the bastion guns and for the main gun.
  - The hull uses 20 colours; the whole machine stays within 32.
- **Generator:** `tools/spritegen/buildC10Boss.ts` and `tools/spritegen/units/bossC10/*`. It is deterministic (byte-identical rebuilds).
- **Rig:** `src/render/bossVisualsClassic/c10MegaFortress.ts`, gated by getters on `isV8ArtEnabled()`.
  - Main gun aimed via 16-direction frames instead of spinning.
  - One full-size scar layer.
  - Hull shadow plus a longer shadow from the tall front works.
  - Amber core light.
  - Whole hulk.
  - `v8C10Overlay` adds searchlights, gallery shutters, furnace glow, stack smoke, alarms, and masonry and fires by tier.
- **Test:** `tests/render/c10BossArtBible.test.ts` (14 tests).

## Studies (round 0)

Three full-size silhouette and value studies over the citadel floor: `studies-A-B-C-r0-1x.png` / `-2x.png` / `studies-silhouettes-r0-1x.png`.
- **A:** a stepped keep in a bastioned enceinte.
- **B:** a long curtain-wall front.
- **C:** a star fort.

A read as the most massive while leaving the bullet lanes readable. C's angular outworks were grafted onto it to push the silhouette to the screen edges.

Failures caught by eye during the studies:
- an apron that made all three silhouettes identical (removed);
- grey on grey (fixed with bevelled masses and a value ladder);
- cast shadows invisible on dark decks (fixed with lit terracotta terraces);
- the brick tier hidden under the crown (fixed by deepening the terraces).

## Look-and-fix rounds

1. **Pack build, 1x/3x contact sheets.**
   - Big flat terracotta planes looked like a toy.
   - The core bay and exposed states rendered as solid brass discs: the collar was a filled disc and hid the pit. Fixed with an open annulus.
   - Bastion guns looked like skulls with stubby teeth. Fixed with longer parallel barrels.
   - The main gun read as a "robot" (side arms like limbs).
   - The wreck scorch made an 8 px checkerboard. Fixed with organic scorch blots.
2. **Masonry and value ladder.**
   - Added a masonry pass driven by the recorded footprints: ashlar joints on lit decks, brick courses on brick walls, nothing inside cast shadows.
   - Outworks one tone down, upper keep terrace one tone up.
   - The main gun was still a box on two legs.
3. **Main gun.** Rebuilt as one colossal siege cannon (stepped jacket, hoops, muzzle brake), clearly distinct from the bastions' triple rake. Moved the roof details because they had formed a face.
4. **In game, round 1** (`capture-c10.mjs`, port 4290, `?v8art=1`).
   - The 8-tube battery peeking under the barrel read as a skull. Replaced with a brass-framed furnace grate.
   - The locked iris read as a ship's wheel because its seams were radial. Fixed with swirled, overlapping camera-iris blades.
5. **In game, round 2.** The locked-on searchlights were too faint to "find the player". They are now brighter while locked during the entrance (when no bullets fly) and fade back once the shooting starts.
6. **In game, round 3** (final): `phases-ingame-1x.png`, `before-after-ingame-1x.png` (legacy on top), `full-ingame-3x.png`, `tier3-ingame-3x.png`, `pack-states-over-floor-1x.png`, `parts-4x.png`.
   - Magenta bullets and aqua shots stay readable over brick and iron in every phase.

## Flag off

I built a baseline from HEAD and captured it with the flag off, then compared its 16 in-game frames with the flag-off frames from this branch:
- 13 frames are byte-identical.
- The 3 entrance frames differ only inside the top 42 px HUD warning banner. That banner also differs between two runs of the same build.

`tests/render/classicBossVisuals.test.ts` stays green.

## Honest shortfall

- **The keep's tiers.** At 1x they read as concentric frames more than as a towering stack. The main gun covers the crown, so the height is sold mostly by the long shadows of the stacks, bastions and tiers.
- **The furnace core.** The crucible (bay and exposed states) reads as a molten swirl: a clear weak point, but not a crafted object.
- **The brick decks.** They are still the biggest flat areas. The ashlar joints help, but the outworks are quieter than the reference's density.
- **The sim's sideways patrol** (up to ±64 px in phase 3) exposes floor at one screen edge, so "edge to edge" holds only near the centre.
- **Hit flash.** The engine's white hit flash on a triple-barrel gun can read as a skull for a frame. This is the engine, not the art.
- **Falling masonry** is not occluded by the walls.
- **Locked searchlights** step between 13 cone angles.
- **No Stage 2 comparison.** This session judged the boss against the legacy art and the reference board, not side by side with the Stage 2 boss in game.
