# k5: Core Sector 5 boss (Cryo-Carrier) rebuild: evidence and look-and-fix log

All images are own art only. Generated with `node tools/spritegen/buildCoreS5Boss.ts --studies <dir> --sheet <dir>`.
In-game captures come from `capture-k5.mjs`, on port 4355 with `?v8art=1`, at the Core Sector 5 boss checkpoint with
a frozen clock.

| File | What |
|---|---|
| `studies-A-B-1x.png`, `-2x.png` | Two full-size silhouette and value studies over snow. **A** is the tracked crawler-carrier, which was chosen. **B** is the runner sledge with saw-disc cutters. B was rejected because its discs read as cartoon donuts and its body was too narrow for the sim sockets. |
| `states-1x.png` | All states at 1× over arctic snow: full, tiers 1–3, wreck |
| `full-3x.png`, `mid-3x.png`, `near-3x.png`, `wreck-3x.png` | Close-ups at 3× |
| `ingame-before-after.png` | In game, legacy (top) against v0.8 (bottom): full, mid, near-death, wreck at age 70, hulk at age 110 |
| `ingame-rounds.png` | The four in-game look-and-fix rounds (full and near) |

## Look-and-fix rounds

0. **Studies (sheets).** A was chosen over B. Then:
   - Armour moved from `navy_hull`, which was too pale and grey on snow, to `ace_navy` with a bias of −1.
   - The plough got a real top face, because a loft has no cap.
1. **r1 (in game).** Two problems:
   - The plough tip at −101 sat under the HUD bar.
   - Vapour from `snowPuff` read as grey static.

   Fix: re-laid the hull out with the bow at −82, the stern at +80 and the tracks at −64..84.
2. **r2.** Changes:
   - New solid `vapourPuff` billows.
   - Track grousers now run north, because the scroll continues during the fight.
   - The wreck was rebuilt as a 2D snap of the scorched hull. The earlier triangle-split wreck looked shredded and had white foam rings.
3. **r3.** Changes:
   - The mortars read as "88", so they were rebuilt as two fat tubes with solid orange caps.
   - The pylon crystal rasterised dark, so it is now a hand-stamped frost spike.
   - Closed bay hatches looked like grey squares, so the closed frame now shows navy leaves with an orange seam.
   - The locked core showed an orange bar, so the orange ticks moved to the outer edges and the seam is cyan-white.
4. **r4.** Changes:
   - The starboard bridge island was enlarged and rimed.
   - The new art-bible test flagged a stray orphan pixel on the crystal, so it was cleaned.
   - Captures accepted: the hull reads as a dark saturated block on snow, magenta bullets stay clear over the cobalt deck, and turret and pylon losses read at mid and near-death.

## Known shortfalls

- On this branch the in-game Core S5 terrain is still the legacy grey industrial kit, which has snow strips. Contrast
  against the bright ivory arctic snow is checked only in the contact sheets (`states-1x.png`).
- The wreck and hulk are mostly hidden under the SECTOR CLEAR banner in game. They read properly only on the sheets.
- The silhouette is boxy, a long rectangle on two tracks. The plough and the island break it up only a little.
- At the top waypoints the plough slips under the HUD bar.
- The pylon frost spike is hand-stamped rather than modelled, so it is lit flatter than the meshes around it.
- The red pod minions and the fire at the centre of the core in the near-death shots come from sim or other systems,
  not from this pack.
