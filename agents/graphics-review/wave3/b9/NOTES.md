# b9: Classic Stage 9 boss `boss_c9_hovercraft_trio`, three arctic assault hovercraft (v0.8 wave 3)

Where things live:
- **Pack:** `assets/sprites/c9-boss/` (see `MAPPING.md`).
- **Sources:** `tools/spritegen/units/bossC9/` and `tools/spritegen/buildC9Boss.ts`.
- **Rig:** `src/render/bossVisualsClassic/c9HovercraftTrio.ts`, gated by `isV8ArtEnabled()`.
- **Test:** `tests/render/c9BossArtBible.test.ts`.

No PixelLab generations were used. All art in this folder is our own.

In-game captures come from `pnpm build`, the vite preview on port 4289 and `capture-c9.mjs` with `?v8art=1` (frozen clock, the pilot's own fire finishes parts). The translucent pilot in the captures is a capture artefact. The orange corner brackets are the game's lock-on UI.

**Important:** in game, `classic_s9` still uses the legacy dark slate rock terrain, because the k9 glacier kit is not wired into the terrain registry yet. So the in-game captures show the boss over dark rock, and the contact sheets (`sheet-r4-*-over-snow-*`) show it over the intended snowfield built from the k9 kit tiles. It has to read over both, and it does: the bright steel rim and dark skirt separate it from both grounds.

## Files

**Studies**
- `studies-A-B-{1x,2x}.png`: two full-size design studies over the snowfield, each as a silhouette, in colour and in greyscale.
  - A: oval hulls, twin stern fans, a bow chevron and flank bands.
  - B: boxy wedge hulls, a single big stern fan, a thin bow stripe.

**Contact sheets over the snowfield**
- `sheet-r4-states-over-snow-1x.png`: full, one escort down, near death, wreck.
- `sheet-r4-{full,near,wreck}-over-snow-3x.png`
- `sheet-r4-spin-frames-1x.png`: the 16 spin-out headings of each escort.

**In-game**
- `ingame-before-after-full-1x.png`: legacy (flag off) versus v0.8 at full strength.
- `ingame-r4-sequence-a-1x.png`: entry, full, the port escort spinning out (u12, u28) and crashing (u48).
- `ingame-r4-sequence-b-1x.png`: the escort wreck carried away by the glacier (u118), near death, and the defeat at ages 20, 70 and 92 (the crash wreck appearing).
- `ingame-r4-{full,one-down,near,spinout}-3x.png`
- `ingame-rounds-r1-r4-full-1x.png`: the full-strength frame from each in-game round.

## Design studies

- **B rejected.** It reads as a slab, with little signal colour and one fan. The three craft look alike, and the single round duct reads as a hole rather than a fan.
- **A chosen.** It has few, big masses:
  - a dark skirt ring;
  - a bright rim;
  - a navy deck;
  - signal chevrons and bands;
  - two big fan shrouds.

  Each craft is named by its colour at a glance, and the family share one silhouette language. The escorts use exactly the same shape.

## Look-and-fix log (three biggest problems per round)

| Round | Problems seen | Fixes |
|---|---|---|
| r0 sheet | (1) the deck was mid-grey, too light for a "dark hull"; (2) the crevasse tile in the evidence backdrop was an opaque square; (3) the wreck's scorch was a per-pixel rash | Deck one step darker, backdrop cleaned, scorch in 8 px patches |
| r1 in-game | (1) the deck plates had no readable bevel; (2) the locked core read as a grey wheel, not a weak point; (3) the escort turrets were dull blobs | Raised armour plates with lit north and west bevels; the core became iris leaves over a glowing amber furnace (it now reads as a hot star); bright roof plates on the guns and turrets |
| r2 in-game | (1) the crash scars were hidden under the wrecks; (2) the wrecks looked like intact craft painted dark; (3) the skirt did not look deflated | Bigger crash scars with radial cracks; the wreck skirt splays out and gets the tier-3 holes and tears; one fan shroud is torn off the command wreck |
| r3 in-game | (1) the smoke and soot puffs read as hard balls; (2) the plume puffs were hard-edged; (3) the defeat cluster was busy | Dithered soft rims on the smoke, soot and snow puffs |
| r4 sheet + in-game | (1) on white snow the plume was near-invisible (white on white); (2) the plume puffs were small. Accepted after the fix. | Puffs shaded with a deeper ice-blue side and grown slightly; checked again over snow and over rock |

**Checks at r4**
- **Flag off:** all 14 capture frames match a build of the base commit, except the HUD timer strip on the entry frame. That strip also differs between two runs of the same build, so it is capture noise.
- **Colours:** each craft uses 24 colours (at most 32 including its damage overlays). Parts use at most 16. All colours come from units.json.
- **Value range:** from V 0.09 in the skirt to V 1.0 on the rim (≥ 0.5 required).
- **Readability:** magenta bullets stay readable over the navy decks and the amber core. Nothing on the sprites sits in the bullet hue band, across all 5 colour-vision and high-contrast paths.

## Honest shortfall

- **The craft are untested on the real snow.** In game the boss sits on the legacy dark rock. On snow, checked only in the contact sheets, the dark hulls and detached shadows are very strong, but the snow plume is subtle: pale puffs on pale snow, read mostly by their blue shade.
- **The decks are the weakest mass.** The mid-navy plates read as a calm field, not bold bevelled armour like the Stage 2 crane. Most of the punch comes from the rim, the fans and the signal colour.
- **The craft do not bob.** The hover bob is carried only by the shadow, because the renderer draws hulls and parts at their sim positions.
- **The escorts snap at the boss's death.** An escort that is still alive when the core dies (unusual, because the core is armoured until they fall) snaps to its nominal socket for 18 ticks. That is how the renderer's defeat pass places parts. It then spins out from there.
- **The command hulk is mostly hidden.** The hulk appears at age 82, under the STAGE CLEAR banner.
- **The fires are basic.** They are simple 4-frame tongues, and the engine's own brown explosion smoke still mixes with our soot during the defeat.
