# k1: Core S1 boss `boss_s1_colossus` (v0.8 wave 4)

The boss is a land battleship on four track units. It has four distinct corner turrets around a raised core
housing, and is painted gunmetal and red-oxide with hazard markings. All art is mine: no reference image was
traced, copied or fed to a tool.

## Files here

| File | What it shows |
|---|---|
| `studies-r0-A-B-1x.png` | Round 0: the first pass of the two silhouette and value studies over the green valley |
| `studies-A-B-1x.png`, `-2x.png` | The final studies, each as silhouette, colour, value. A is the chosen design: a wide hull with a cut-in plan, tracks at the corners, stern engine block. B is a slab hull with tracks tucked in and a big stern cupola; it was dropped because its silhouette reads as one brick. The last panel is A over the grey plate floor of the in-game arena. |
| `states-1x.png` | Pack contact sheet over the valley: full, armour broken, near-death, wreck, and full over plate |
| `full-3x.png`, `broken-3x.png`, `near-3x.png`, `wreck-3x.png` | The four acceptance states at 3x |
| `ingame-before-after.png` | In game at full and at wreck age 60: legacy with the flag off (left) against `?v8art=1` (right) |
| `ingame-states-final.png` | Round 4 in game: full, armour broken, near-death (8% HP), wreck |
| `ingame-sequence-1x.png` | Round 4 sequence at 1x: entry t20/t60/t110, full, two turrets down, shutters, phase 2, phase 3, near-death, wreck at ages 20/60/100/135 |
| `rounds-1x.png` | Rounds 1 to 4 side by side (rows: full, armour broken, wreck) |
| `flag-off-identity.png` | Flag-off captures with HEAD's `bossVisuals.ts` and with this branch's. All 12 capture frames are byte-identical (`cmp`). |
| `capture-core-s1.mjs` | The capture driver, run on port 4351 |

## Look-and-fix rounds

- **r0 (studies):** chose A. It pushes the tracks out to the corners, so the boss fills the road and valley and
  reads as a land battleship rather than a tank.
- **r1:**
  - The stern was hidden under the HUD, so the layout was compressed south.
  - The rear barrels were grey on grey; they became dark twin barrels.
  - The dust read as rocks; it became soft concrete puffs at a lower alpha.
- **r2:**
  - The walkway and casemate roofs were too light (now GM_DK and GM).
  - The wreck was too dark (lighter scorch).
  - All four barbettes burned the same way; now fl and rr burn while fr and rl smoke.
- **r3:** the decks were bland. Added a riveted plate-seam pass on the oxide decks and grew the plates to 28×17,
  so they read at 1x without noise.
- **r4:** checked the final build in game in all states. No further changes.
