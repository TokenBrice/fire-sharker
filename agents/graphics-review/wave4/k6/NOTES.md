# k6 — Core Stage 6 final boss `boss_s6_otakebi` at the v0.8 standard

All images in this directory show our own art only (the project's legacy art in the "before" half of the before/after).
No reference originals were copied, traced, extracted, committed or fed to a generator.

## What was built

- **Pack:** `assets/sprites/core-s6-boss/` (manifest v1, `sheet.png`, 138 sprites, [MAPPING.md](../../../../assets/sprites/core-s6-boss/MAPPING.md)).
  - `replaces` covers all 22 legacy ids.
  - `dirSets` gives 16 directions for the front triple cannons and the rear rail lances.
  - The whole machine uses 27 colours (≤32) and the hull 23; each part sprite stays within 16. No new ramps.
- **Generator:** `tools/spritegen/buildCoreS6Boss.ts` and `tools/spritegen/units/bossS6/*`.
  - It is deterministic.
  - `--studies <dir>` builds the A/B/C studies; `--sheet <dir>` builds contact sheets.
- **Rig:** `src/render/bossVisualsCore/s6Otakebi.ts` (`k6InstallV8`). It installs getters on the S6 spec that return the v8 values only when `isV8ArtEnabled()` is true:
  - parts and cores;
  - one scar layer;
  - 16 chain blasts;
  - jet-overdrive light and afterburners;
  - a whole hulk.

  `v8S6Overlay` draws:
  - the ship's shadow on the cloud deck far below (it sweeps in from far away on entry);
  - the outer wings sweeping back for jet mode;
  - booster-pod flames;
  - flames: blue cruise, long amber afterburners in jet mode, and sick or coughing ones;
  - pylon hatches sliding open;
  - per-engine smoke, soot and fire as engines fail one by one;
  - lamps and contrails;
  - entry cloud puffs;
  - death throes;
  - the break-up: both booms and the citadel crown tear away and fall down-screen until the clouds swallow them.
- **Test:** `tests/render/coreS6BossArtBible.test.ts` (16 tests).

## Studies (round 0)

The three studies are in `studies-A-B-C-r0-{1x,2x}.png`:
- **A:** a manta: one broad swept flying-wing mass with a raised spine and engines buried in the trailing edge.
- **B:** a sky battleship: a long keel with a ram bow, a glove sponson carrying the four batteries, twin enormous engine booms and a stepped citadel.
- **C:** a claw: a short heavy hull with forward-swept wings reaching toward the player, engine pods at the tips, and canards.

B was chosen. It has the most memorable silhouette, a few enormous masses, and the batteries read as distinct gilded shapes against the navy.

## Look-and-fix rounds

All rounds were captured in game with `capture-s6.mjs --query v8art=1` on port 4356. The 26 shots cover entry, cruise, a battery down, the jet transformation, pylons, overdrive tiers 0–3 and the defeat.

1. **First in-game pass.**
   - It is massive and reads at 1x.
   - The jet afterburners were hidden under the HUD.
   - The break-up happened behind the "SECTOR 06 CLEAR" banner.
   - The swept wings were too small.
2. **Fixes from round 1.**
   - The boom nozzle moved from y −44 to −36, so the afterburners clear the HUD.
   - The falling sections now drop down-screen and outward, below the banner, and the cloud deck swallows them.
   - The wing sweep pivot moved to (96,20), with sweep 0.6 plus a slide, so the swept wing stays visible.
3. **Battery wrecks and glove deck.**
   - Battery wrecks had read as radial "fans". They are now a barbette with one big torn bite and a single snapped barrel lying askew.
   - The flat glove deck is broken up by a raised spar between the batteries and an aft plate, both with bright bevels.
4. **Torn armour.**
   - Damage had read as orange specks. Torn plates are now bigger and jagged, with a bright peeled lip on the lit rim, a shadowed near wall, a lit far wall, and from tier 2 a hot amber heart with ribs across it in silhouette.
   - Soot streaks aft in columns.
   - The damage-spot radii were raised in both the generator and the rig table.
5. **Wreck stump.**
   - After the crown toppled, the centre wreck showed a clean flat grey slab. It is now a glowing crater where the keep was wrenched out.
6. **Pylon hatches and final checks.**
   - The pylon hatches had read as blank frames. They now show a brass-lipped centre seam, matching the leaves that slide apart.
   - The plate roofs were kept dark so the batteries stay more than 0.15 brighter than the hull median.
   - Bullet readability was checked at 1x: the magenta bullets read clearly over the navy hull and the amber damage.
   - `rounds-r1-vs-r6-2x.png` shows rounds 1 and 6 side by side.

## Flag-off verification

The base build (an untouched archive of the branch base) and this branch were both captured with `?flagoff=1` using the same harness:
- 24 of 26 shots are byte-identical.
- The other two (entry t44 and t104) differ only in the HUD warning band (y 0–41 at 2x). This is harness timing noise on the klaxon banner: two base-vs-base runs differ the same way.

## Notes and weakest points

- **Terrain:** the S6 boss stage currently renders a dark slate cloud layer, not the bright sky the brief describes. The ship reads through its outline and bright bevels, but its "dark against bright" contrast is lost there. `pack-*` sheets show it over the intended sky.
- **HUD overlap:** at hoverY 90 the citadel top and the jet afterburners reach the HUD band, and phase banners cover the upper third during transitions. The sim motion also swings the boss half off-screen in phase 1.
- **Swept wings:** in jet mode they are partly tucked behind the booms; the transformation reads mostly through the flames and pods.
- **Break-up timing:** part of the break-up still plays under the clear banner.
