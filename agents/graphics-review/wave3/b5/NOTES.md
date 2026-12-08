# b5: Classic Stage 5 boss `boss_c5_hover_tank`, the armoured hovercraft fortress (v0.8 wave 3)

- **Pack:** `assets/sprites/c5-boss/`. `MAPPING.md` covers every legacy id, and `dirSets` covers both shield pods.
- **Sources:** `tools/spritegen/units/bossC5/` and `tools/spritegen/buildC5Boss.ts`.
- **Rig:** `src/render/bossVisualsClassic/c5HoverTank.ts`, behind `isV8ArtEnabled()`. With the flag off, the getters return the legacy data.
- **Test:** `tests/render/c5BossArtBible.test.ts`.
- No PixelLab generations were used. All art here is our own; nothing is traced from or derived from the reference.

## Evidence

All in-game captures come from `pnpm build`, vite preview on port 4285 and `capture-c5.mjs` with `?v8art=1`, on the `classic_s5` boss checkpoint. The "1x" images are the 540×720 canvas reduced to 270×360. The translucent pilot is a capture artefact.

**Studies**
- `studies-A-B-r0-{1x,2x}.png`: two full-size silhouette and value studies over an olive and concrete stand-in ground, in colour and greyscale.
  - **A** is a broad octagonal fortress.
  - **B** is a long arrowhead.
  - A was chosen. Its width carries the two slide channels the pods glide in, so they stay on the hull at their ±62 px peak. It reads as one heavy mass. B left the pods hanging off its flanks and read as a narrow, plain slab.

**In-game captures**
- `ingame-before-top-after-bottom-1x.png`: legacy versus v0.8 at full health, mid, near death and in the defeat sequence.
- `ingame-r4-sequence-1x.png`: entry, full, full at peak pod glide, mid (tier 2, port pod down), near (tier 3, both pods down, core open) and wreck at ages 20, 70 and 95.
- `ingame-r4-{full,mid,near}-3x.png`
- `ingame-rounds-r1-r4-full-near-1x.png`: full health and near death in each in-game round.

**Contact sheets** (over the stand-in ground)
- `sheet-r{1..4}-states-1x.png`: full at peak glide, full, mid, near and wreck.
- `sheet-r4-full-3x.png`, `sheet-r4-wreck-3x.png`
- `sheet-r4-dust-frames-1x.png`

## Design

Deep blue-grey (`steel`) armour, bone-white (`canvas_cream`) upper masses and signal-orange (`livery_orange`) markings.

**Masses**
- A black rubber skirt (`dark_metal`) with a bright bone fender rim.
- Two huge lift-fan ducts with orange lips and spinning blades.
- A raised engine deck carrying the stepped bridge and a radar dome. The dome makes the layout asymmetric.
- Two deep black slide channels across the deck.
- Bow glacis plates with orange chevrons and the secondary mounts.

**Parts**
- **Core:** the heavy twin-gun turret, whose guns line up with the sim's twin needle streams. Its roof hatch is ringed in orange and glows amber, so it reads as the weak point. It opens to a white-hot reactor.
- **Pods:** bone shells with 5-tube launchers that traverse toward the player through 9 direction frames. The renderer adds recoil.

**Render-only overlay**
- A detached, soft ground shadow (core plus penumbra) at (18,24) that bobs ±1 px.
- A dust haze and grit ring blown out from the skirt.
- Rear exhaust, lamps and fires by damage tier.
- At tier 2 the port fan stalls and smokes. At tier 3 it burns, the skirt tears, and the cushion bleeds out: the starboard skirt sags, the shadow drops closer, wobbles as the hull lists, and the starboard fan slows.
- On defeat the shadow settles, a dust burst rings the hull as it slams down, and the hulk appears: dropped flat on the deflated skirt and broken by an ember-lit crack.

## Look-and-fix log

| Round | Problems seen | Fixes |
|---|---|---|
| r0 (studies) | Pick a direction. A's deck was too pale, the fender slab covered the channels (they rendered cream), the skirt was thin, the chevrons were 1 px lines. | Chose A. Turned the fender into a ring loft, so the channels are now deep black. Deepened the deck to blue-grey tone 2. Thickened the skirt. Made the chevrons slab bands. Enlarged the bridge. |
| r1 (in game) | The deck was one flat slab. The dust read as a thin dotted line. The secondaries vanished on the bone plates. The core hatch was weak. The shadow was too faint on the dark concrete (measured at 0.39× ground luma, but hard to read). | Raised the engine deck one step, which adds a lit bevel and a wall into the channel. Rebuilt the dust as clumps travelling along the skirt normals. Made the secondaries steel. Added an orange danger ring and wider amber slits to the hatch. |
| r2 | The shadow still hugged the skirt. The dust read as pebbles. The wreck crack was too subtle and the wreck too bright. | Moved the shadow to (18,24) and the sag to (12,15). Added a broken haze band hugging the skirt and thinned the grit. Scorched the wreck two steps. Pushed the bow section further askew with embers on both lips. Added soot blotches. Added two raised panels flanking the gun trough. |
| r3 | The white tail-lamp glows bloomed at the top edge. The defeat dust burst read as brown balls. | Halved the white glows. Made the burst 14 smaller translucent puffs on the `under` layer. |
| r4 | The core opens to a white-hot reactor. Fans, pods, dust and shadow all read. Magenta needles stay clear over the bone and steel. | Accepted. Pinned the hashes. |

## Honest shortfall

- **The deck is still a wide plain mass.** The front deck between the glacis plates and the channels is one tone of blue-grey with only a few bevels. That is closer to the reference's restraint than to clutter, but it reads flatter than the reference's bold plating.
- **The shadow and dust are judged on the legacy terrain.** `classic_s5` still has the legacy dark concrete in game. The detached shadow reads much better over olive grass (see the contact sheets) than over the dark concrete. Re-check them once the new stage-5 terrain lands.
- **The hulk is mostly seen under the banner.** In the defeat captures the hulk shows mostly under the STAGE CLEAR banner and fading. The full wreck is best judged on `sheet-r4-wreck-3x.png`.
- **The power-blimp covers the core at near death.** The sim's phase-2 power-blimp pickup carrier spawns over the core, so it hides the open reactor in the near-death captures.
- **The listing hull is suggested, not shown.** The hull sprite is pixel-locked to the sim, so the list is carried only by the sagging starboard skirt and the lower, wobbling shadow. It never tilts.
