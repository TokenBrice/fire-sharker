# b8: Classic Stage 8 boss `boss_c8_carrier`, rebuilt as a fleet aircraft carrier (v0.8 wave 3)

The pack is in `assets/sprites/c8-boss/` (see `MAPPING.md`). Sources are in `tools/spritegen/units/bossC8/` and
`tools/spritegen/buildC8Boss.ts`. The rig is in `src/render/bossVisualsClassic/c8Carrier.ts`, gated by
`isV8ArtEnabled()`. The test is `tests/render/c8BossArtBible.test.ts`. No PixelLab generations were used.

All art in this folder is our own; no reference pixels are included. In-game captures come from `pnpm build`, the
vite preview on port 4288 and `capture-c8.mjs` with `?v8art=1`. In them, the translucent pilot is a capture
artefact, and the bright blue sea is the legacy Stage 8 sea (its new terrain is not merged here).

## Files

- `studies-A-B-r0-{1x,2x}.png`: two full-size silhouette and value studies over the dark navy weave, each in colour and in greyscale.
  - A: an axial deck with the island on a port sponson.
  - B: an angled landing deck bulging to port, with a starboard deck-edge island.
  - A was chosen. Its island shadow falls across the pale deck, and its asymmetric silhouette reads as a carrier at a glance. In B the island shadow fell on the water, so the deck stayed one flat slab.
- `ingame-before-after-full-near-1x.png`: the legacy catamaran and the new carrier, at full health and near death.
- `ingame-rounds-r1-r4-full-1x.png`: the full-health frame from each in-game round.
- `ingame-final-sequence-1x.png`: entry, full, lifts lowered, mid (tier 2, two elevators down), near (tier 3, all down, core open) and the defeat sequence.
- `ingame-final-{full,full-c,mid,near}-3x.png`: 3x crops. `full-c` shows the other shutter group lowered into the hangar.
- `sheet-states-full-closed-mid-near-wreck-1x.png`, `sheet-wreck-3x.png`: contact sheets over the dark sea.
- `sheet-wreck-r2-before-fix-3x.png`: the wreck before its rework.

## Look-and-fix log

| Round | Biggest problems | Fixes |
|---|---|---|
| r0 (studies) | Choosing a direction. The deck was a bland flat grey and the parked aircraft read pale. | Chose A. Made the aircraft dark navy. Added darker deck-edge gutters and a bigger deck number. |
| r1 (in game) | The island was pale on pale with little height. The funnel smoke was invisible. The mid-deck was one flat slab. | Raised the island (funnel to deck +41) and made the funnel trunk dark gunmetal with a white band and a black cap. Painted value zones on the deck: scorched catapult lanes, a darker landing area and transverse plate seams. Widened the hull so the starboard side and boot stripe show. |
| r2 (sheet) | The wreck was a flat dark slab over a striped teal block. | Rebuilt it as broken-backed. Both sections dip into the break, plating more than 5 px deep is dropped, and the pale deck is kept under painted char and craters. Flattened the drowned plating to one teal with sparse ripples. |
| r2 (in game) | The plume hugged the island. The core-door chevrons read as noise. | The plume now streams across the deck to starboard. The doors carry two bold chevrons per leaf. |
| r3 (in game, side by side with Stage 3 and the reference) | The carrier reads as a clearly different ship, but the island sat at the deck's value (grey on grey). | Lit pale island roofs over dark walls. |
| r4 (in game) | Accepted. | Palette union brought to 32 or fewer. Full rings on the raised lifts. Hashes pinned. |

## Checks

- Flag off: 9 of 10 capture checkpoints are pixel-identical to a build with the base-commit runtime files. The entry frame differs between two captures of the same build, so that is harness nondeterminism, not this change.
- Magenta bullets stay readable over the pale deck and the dark pits. The core glow is amber, never aqua.

## Weak points

- **Planes are not launched.** The sim spawns no fighters from the boss, only a power blimp, so planes are not launched, to avoid decoys that look like enemies. The catapult fighter only has a ready light.
- **The mid deck is still a large flat field.** At 1x it reads cleaner and flatter than the Stage 3 boss. Its punch comes from the markings, the island shadow and the lifts more than from lit bevels.
- **The bow is hidden.** The bow (the "8", the catapults and the clipper bow) sits under the HUD at hover height, so it mostly shows during the entry.
- **Lifts rise from a prediction.** The rising animation is predicted from the phase's shutter period. A phase change mid-cycle can snap a lift up early, which is harmless but visible.
- **The submerged stern is simple.** It is one flat teal shape with ripple dashes.
