# k2 — Core Sector 2 boss `boss_s2_dreadnought` at the v0.8 standard

All images here show our own art only. The 1990 reference was looked at and never copied, traced, extracted, committed
or fed to a generator.

## What was built

- **Pack:** `assets/sprites/core-s2-boss/` (manifest v1, `sheet.png` 1024×1011, 105 sprites,
  [MAPPING.md](../../../../assets/sprites/core-s2-boss/MAPPING.md)). `replaces` covers all 22 legacy ids; `dirSets`
  gives the four twin turrets one 9-direction set. Hull 28 colours, whole machine 32. Existing ramps only.
- **Generator:** `tools/spritegen/buildCoreS2Boss.ts` + `tools/spritegen/units/bossS2/*` (deterministic; byte-identical
  rebuilds). `--studies <dir>` and `--sheet <dir>` write the evidence boards.
- **Rig:** `src/render/bossVisualsCore/coreS2Fortress.ts`. `withCoreS2V8` wraps the legacy spec with getters on
  `isV8ArtEnabled()`: wash via overlay, one full-size scar layer, water shadow 9,11 at 0.95, orange reactor light,
  fixed missile batteries with their own wreck, wider chain blasts, whole hulk, and `v8CoreS2Overlay` (wash, radar,
  secondary traverse, missile hatch doors, nav and warning lamps, uptake smoke, damage smoke/soot/fires by tier, burning
  turret pits, flooding splashes, oil and flotsam, defeat fires and splashes).
- **Test:** `tests/render/coreS2BossArtBible.test.ts` (14 tests).
- **Capture:** `capture-core-s2.mjs` (v0.7 bridge, port 4352): full, mid, near and wreck frames.

## Design

A brutal armoured monitor, not a ship: a hard-chamfered raft wider than long, dark steel-blue armour belt and walkway
skirt with a bright lit edge, a light armour deck, dark twin gun-houses with white rear plates and yellow ID bands, a
white citadel holding the reactor well, two six-cell missile batteries, gun sponsons, and two long white outrigger
pontoons on truss arms with red-oxide waterlines (open water shows between them and the hull). Distinct from C3 (long,
pale planked deck, pagoda bridge) and C8 (flat grey flight deck, island).

## Studies (round 0)

`studies-A-B-r0-1x.png` (silhouette, colour, luma value; legacy blue sea on top, new woven sea below) and `-3x.png`.
A: hexagonal raft with outriggers. B: turtle-back hull with integral sponson bulges. B read as a blob; A won on
silhouette (the outriggers make it unmistakable at 1x). The first pass was grey on grey (white turrets on a light deck,
rounded "saucer" outline): fixed with a hard-chamfered outline, a dark walkway skirt, dark gun-houses and a value view
in luma instead of HSV V (blue water is far darker than its V says).

## Look-and-fix rounds (in game, `?v8art=1`, legacy Core S2 ocean)

1. Imposing and readable, but the twin-screw wakes were two bright white pillars competing with bullets; the faint foam
   step was darker than the bright legacy sea (dirt); near death showed a rash of fires; the citadel's white was
   hidden by shutter tracks; the wreck read as one dark blob with dashed outlines (submerged material clashed with
   scorched plating).
2. Wakes narrowed, broken up and faded; faint step dropped; only the largest tier-3 holes burn; tracks removed; wreck
   halves pulled apart, submerged plating given its own dark navy ramp, white kept (scorched one step) on the wreck.
3. Flank foam reduced to a thin crest (the bow keeps the heavy cushion); turret pits burn small; battery wrecks
   redrawn (they read as orange crosses); uptake smoke lighter; rounder gun-house fronts.
4. Churning white water right under the stern; uptakes moved outboard and whitened (the red bands made a ring around
   the tower); glass dropped to hold the 32-colour budget. Final: `ingame-final-*-3x.png`,
   `ingame-final-sequence-1x.png`, `ingame-rounds-r1-r4-full-1x.png`, `ingame-before-after-full-near-1x.png`
   (legacy left of each pair). Magenta bullets, the player's aqua shots and pickups stay readable over every state.

Contact sheets over both seas: `sheet-final-*` (the wreck is easiest to judge here: in game the Core "SECTOR CLEAR"
banner covers it from about tick 90).

## Flag off

Built HEAD (389c962) in a scratch worktree and captured the same nine frames with `?v8art=0` on both builds: 8 are
byte-identical; `entry-t60` differs only inside the top 42 px HUD banner (same as b10 observed between two runs of one
build). `rendererFoundations`, `classicBossVisuals`, `bakeryUnits`, `artBible`, `arcadePresentation` and
`c3BossArtBible` tests stay green.

## Honest shortfall

- **Middle of the deck.** The light armour deck between the batteries and the breakwater is still the largest flat area;
  plate seams help, but it is quieter than the reference's density.
- **Conning tower.** At 1x the stern tower reads as a dark block with a white bar (the radar) more than as a tower; the
  height is sold mostly by its shadow.
- **Turrets** are chunky dark boxes; the white rear plates can read as snow caps at 3x.
- **Wreck in game** is mostly hidden by the sector-clear banner; the break reads best on the contact sheet.
- **Sim summons** (torpedo bombers from the port battery) often sit on top of the hull; the hatch-door cycle is a render
  loop, not synced to the actual launches.
- **Patrol sway** (up to ±64 px) pushes an outrigger off-screen at the extremes.
- Not yet checked in game on the new woven sea (Core S2 still uses its legacy ocean); only on the contact sheets.
