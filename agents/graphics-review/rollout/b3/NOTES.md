# b3: Classic Stage 3 boss `boss_c3_battleship`, the dreadnought (v0.8 roll-out wave)

The pack is in `assets/sprites/c3-boss/` (see `MAPPING.md`). Sources are in `tools/spritegen/units/bossC3/` and
`tools/spritegen/buildC3Boss.ts`. The rig is in `src/render/bossVisualsClassic/c3Battleship.ts`, gated by `isV8ArtEnabled()`.
The test is `tests/render/c3BossArtBible.test.ts`. No PixelLab generations were used.

## Evidence in this folder

All art here is our own; nothing is traced from or derived from the reference images.

**Studies**
- `studies-A-B-r0-{1x,2x}.png`: two full-size silhouette and value studies over the dark sea, each in colour and in greyscale.
  - A is a bow-up dreadnought with sponson bastions.
  - B is a broad, bow-down fortress hull.
  - A was chosen. It agrees with the down-scrolling sea, so the wake trails toward the player. B read as a slab.

**Contact sheets over the dark sea**
- `sheet-r{1..4}-states-1x.png`: full, mid, near-death and wreck, one sheet per round.
- `sheet-r4-{full,near,wreck}-3x.png`
- `sheet-r4-wash-frames-1x.png`: the 8 wake frames.

**In-game captures**
Captured from `pnpm build`, the vite preview on port 4253 and `capture-c3.mjs` with `?v8art=1`.
- `ingame-before-after-1x.png`: legacy versus v0.8 at full health.
- `ingame-r4-sequence-1x.png`: entry, full, full-b, mid (tier 2, two turrets down), near (tier 3, every turret down) and wreck at ages 20, 70, 110 and 135.
- `ingame-r4-{full,mid,near,wreck-a70}-3x.png`: 3x crops.
- `ingame-rounds-r1-r4-1x.png`: full, mid, near and wreck in each of the four in-game rounds.

## Look-and-fix log

| Round | Problems seen | Fixes |
|---|---|---|
| r0 (studies) | Pick a direction | Chose A. Moved tall structures south of the part sockets, because the oblique lift moves roofs north and parts draw over the hull. |
| r1 | The deck rendered near-white because the flare slab roof overlapped it. The plank seams were lost as orphan pixels. The pagoda read as a blob. The funnel read dark. The wreck stern never looked sunk. The wake was a bright rectangle. In the in-game captures, damage tiers never showed, because the core part's own HP overrode `boss.coreHpSub`. | Built the flare as a loft. Made the seams continuous. Rebuilt the pagoda as stepped, lit tiers with bright platform bars. Gave the funnel a light trunk and rim. Subdivided the wreck triangles and sank the stern deeper aft. Tapered the churn. Fixed the capture driver. |
| r2 | Funnel smoke was invisible. The radar read as a red stick. The core glow washed out the core. | Added a big smoke plume streaming aft. Made the radar a steel mattress. Darkened the core lid and brightened its slits, and lowered the glow. |
| r3 | Tier 3 had too many identical fires, so it read as noise. | Fires now burn only at tier-3 spots and turret pits; the other spots smoke. Brought the machine palette union down to 32 or fewer, which moved the glazing to the teal and ivory ramps. |
| r4 | The oil read as black rocks. | Made the oil a translucent, stretched film with a teal and oxide sheen at 0.62 alpha. Final pass: cleaned up dead code and pinned the hashes. |

## Weak points

- **The bridge does not tower.** The oblique compression flattens the pagoda, so it reads as a stepped block rather than a tall tower. Its shadow carries most of the height.
- **The bow is hidden at full health.** At full health the bow and bow wave sit under the HUD and warning band, so the pointed bow mostly shows during the entry.
- **The sunken stern is flat.** The submerged stern of the wreck is a fairly flat dark teal shape. A few more breaking-wave highlights would sell the depth.
- **The in-game sea is still the old one.** `classic_s3` still uses the legacy bright-blue sea, because another agent's terrain is not merged. The contact sheets show the boss over the intended dark weave, and it pops harder there.
- **Small sprites lose detail.** The secondary mounts and radar are small, and their rotated frames are soft. Both are excluded from the strict edge rule.
