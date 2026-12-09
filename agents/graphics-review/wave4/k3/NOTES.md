# k3: Core S3 boss `boss_s3_rail_fortress`, the foundry war-engine (v0.8)

All images here show our own art only, rendered by `tools/spritegen/buildCoreS3Boss.ts` or captured in game with `capture-s3.mjs`.

## Captures

| File | What it shows |
|---|---|
| `studies-A-B-1x.png` / `-2x.png` | Two full-size silhouette + value studies over a dark metal floor. A is a long smelter-locomotive, nose south (chosen). B is a squat crawler block with four stacks (rejected: it reads as a flat toy box with no direction). |
| `sheet-states-1x.png`, `sheet-{full,near,wreck}-3x.png` | Generator contact sheets over the foundry floor |
| `rounds-full-r1-r5.png` | The `full` in-game shot after each look-and-fix round |
| `ingame-before-after-2x.png` | Legacy (flag off) above, v8 (`?v8art=1`) below, at full / mid / near / wreck. Same seed, same frozen clock. |
| `ingame-final-states-3x.png` | Final round: full, mid (phase 2, FL down, tier 2), near (phase 3, all turrets down, core 15 %), wreck at age 60 and 135 |

Reproduce on port 4353 with:

```
pnpm build
node agents/graphics-review/wave4/k3/capture-s3.mjs --out <dir> --label x
```

Add `--query ''` to capture flag off.

## Look-and-fix log

### Round 0 (studies and parts sheet)
- Fixes:
  - Top cut off in the study.
  - Rust swamped the body. It is now iron.
  - The locked core read as a book or pause icon. It is now a round hatch of two D leaves.
  - Peepholes made a face. Removed.
  - Stacked oblique discs made a "smiley" crescent in the bay. The molten zones are now flat at one height.
  - The rack was a bland block. It is now a roof-launch pod with glowing tubes.
  - Barrels were too thin.

### Round 1 (first in-game run)
- Problems:
  - The hull was 226 px tall, so at hover y 90 the stacks and crucibles were off the top of the screen.
  - The chutes read as planks.
  - The two lamps and the curved rust ram made a face.
  - The twin front barrels read as legs.
  - The wheels read as pale chain links.
- Fixes:
  - Re-laid the north end (smelter -74..-34, crucibles at y -50/-54, stacks at -70/-64). The hull is now 196×190 with its top at y ≈ 10.
  - The ram top is iron with a rust lip. The grille is wider, and the lamps moved out to the ram corners.
  - The front turrets now carry a single heavy howitzer barrel with a slotted muzzle brake.
  - The tyres are iron.

### Round 2
- Problems:
  - The west wheels face straight into the key light and still showed as tan discs.
  - The chutes were still pale.
  - The pour sprite read as a key or glyph.
  - The wreck's toppled stacks were invisible.
  - The capture failed to kill the shuttered RR turret.
- Fixes:
  - The west drive frames are knocked down one ramp step.
  - The chute walls are dark iron.
  - The pour is now a smooth tapering stream with a flat crusted splash.
  - The stacks fall over the flanks, and the wreck slews and drops further (-0.17 rad, west side down).
  - The capture now holds the part at 1 hp until it dies.

### Round 3
- Problem: the slag channel was still a cream stick.
- Fix: the channel is darker amber, white-hot only at the lip.

### Round 4
- Results:
  - The chutes now read as runners of molten slag.
  - The wheels read as dark spoked drivers with rods.
  - The wreck reads derailed and burst.

### Round 5
- Final captures, and the flag-off check:
  - `full` and `full-b` are byte-identical to the pre-change capture set.
  - `entry-t50` differs only in the top 42 rows, where the DOM warning banner blinks. It is not boss art.

## Honest shortfalls
- **Drive wheels are the weakest element.** At 1× they are small edge-on ellipses half under the hull. They read as "wheels and rods" mainly in motion, not in a still.
- **Stacks read short.** Oblique lift is 0.4, and the screen-height budget forced the smelter down.
- **The wreck is mostly hidden.** The game's "SECTOR 03 CLEAR" banner covers its middle from about age 82 onward, so the burst boiler is mostly seen during the fade.
- **The deck is a fairly flat field.** The mid-tone iron deck between the flank plates carries little detail. Its value contrast comes from the glows, not the plating.
- **Rack turrets still look a little like boxes.** The aft rocket racks read best when they are aimed; at d04 they look somewhat box-like.
