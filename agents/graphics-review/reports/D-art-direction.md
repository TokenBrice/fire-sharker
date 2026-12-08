# Art Direction Review & Visual Overhaul Bible (Seat D)

**Audited:** All 9 Mega Drive *Fire Shark* frames (`ref-original/*.png`, 240×224) vs. all 16 current screenshots (`ref-current/v01a..v10*.png`, `classic-s1-*.png`), verified against `src/render/{palette,biomes,renderer,arcadeBanners}.ts`, `src/content/display.ts`, `src/render/terrain/backdropRaster.ts`, and `src/render/sprites/bakery/*.ts`.

## 1. Findings — Ranked Root Causes & Side-by-Side Critique

**First impression:** Original *Fire Shark* (`fireshark_md_demo_1..8.png`) bursts with jewel cobalt sea, sunlit sand, deep emerald forest canopies, chunky crimson/yellow warbirds, crisp black altitude shadows, and blazing fireballs. *Fire Sharker* looks like a cold telemetry dashboard flanking a narrow, muddy grey-brown strip of tiny miniatures.

### Ranked Root Causes
1. **Terrain Saturation/Value Guillotine:** `TERRAIN_LIMITS = { maxS: 0.45, maxV: 0.48 }` (`palette.ts:63`), enforced across all 16 biomes by `tests/render/biomes.test.ts:130–157`, crushes ocean (`0x2a3f4c`), desert (`0x7a664b`), snow (`0x68777a`), slag (`0x644939`, `S<=0.44`), and clouds (`0x7a766b`) into uniform dark mud. *Fire Shark* separates foreground from vivid cobalt sea (`S~0.90`) and bright sand (`V~0.78`) via bold outlines, peak luminance, and hard shadows.
2. **Microscopic Sprite Scale:** Player hulls bake at `40×44` 2× px (`airframes.ts:170–171` = `20×22` logical px; ~17 px wingspan = **6.3%** of 270 px width) vs. *Fire Shark*'s ~32 px biplane on 240 px (**13.3%**, >4× area). Small enemies (`enemies.ts:95,359`: `8×8`–`12×14` logical px = **3–5%**) blend into grass like pebbles and barely dwarf their `6×12` bullets (`classic-s1-start-canvas.png`). Bosses (`bossS1.ts:47`: `116×76` = 43% width) read as flat CAD boxes.
3. **Sine/Noise + Blanket 4×4 Bayer Dither Slop:** `backdropRaster.ts:24–122,148–350` and `authoredTileField.ts:254–1161` pipe continuous `Math.sin`/`vnoise` through `pickRamp4`/`pickRamp5` Bayer dither—yielding rubbery airbrushed blobs instead of crisp diagonal wave strokes, stepped beaches, and leaf clusters.
4. **Neutered Weapons & Hue Collisions:** `PLAYER_FIRE_GROUP_ALPHA = { solo: 0.7, coop2p: 0.4 }` (`palette.ts:45`) turns Lv 6 Beam into transparent cellophane (`v02-combat-beam-lv6.png`). Shark Torch (`weapons.ts:211`) stamps detached pale-blue jellyfish/skulls instead of roaring flame. Cyan Spread (`0x6ef2ff`) shares hue/value with S2 water, S5 ice, and S6 clouds. Only explosions (`v10-s4-dune-boss.png`) hit arcade luminance, though smoke edges turn muddy.
5. **Weak Shadows & Unblended Stamps:** Airborne shadows (`AIR_SHADOW_ALPHA = 0.42`, `renderer.ts:622`) fade into dark ground vs. *Fire Shark*'s crisp black silhouettes (`demo_1,2`). Bridges, bunkers, and Classic silos lack cast shadows; S2's lower-left island leaks its rectangular bounds (`sector2Ocean.ts:138`).
6. **Cramped Frame, Banners & Sterile Title:** Wide black letterbox voids isolate the 3:4 canvas from React sidebars (`CombatFrame.tsx`). Full-width cyan banners (`arcadeBanners.ts`) slice the field and duplicate the top HUD. `v02-title-1920x1080.png` reads as a spreadsheet matrix with zero hero warbird art vs. `fireshark_md_title.png`.

### Located Defects Per Screenshot
- **`v01a-solo-combat.png`**: ~10 px olive tanks camouflage into olive grass; radial-blur trees; grey-teal river (`0x2c4549`); 17 px player vanishes near tarmac; bridge lacks shadow.
- **`v01a-peak-boss.png`**: Monochromatic charcoal deck (`V<=0.42`); flat box Colossus lacks hull shadow; wispy cyan Spread; white shield circle swallows player ship.
- **`v02-combat-beam-lv6.png`**: 2P `0.40` alpha turns Beam into green cellophane; mechanical chevrons lack electric core; debug `COV 18.0%` clutters top-right; shield rings overpower ships.
- **`v02-combat-flame-lv6.png`**: Shark Torch reads as detached grey-blue skulls/jellyfish; `0.40` alpha turns plasma to fog; disconnected from nozzles; dark outlines clutter bullet reads.
- **`v02-title-1920x1080.png`**: Zero hero warbird art/sky; flat sans logo lacks chrome bevel; five wireframe cards read like DevOps UI.
- **`v03-boss-beam-shadow-1920x1080.png`**: Black letterbox pillars eat ~30% of 1080p frame; tiny player vanishes over Colossus hatch; hollow translucent Beam; treads lack contact AO.
- **`v03-gorge-flame-1920x1080.png`**: Five detached rows of blue jellyfish blobs; ~14 px silver fighters look like paperclips; river lacks cliff bevels/foam; vast black gutters.
- **`v10-s2-ocean.png`**: Grey-teal Bayer sine sausages replace waves; lower-left island leaks 1 px grey bounding box; cyan Spread matches foam; full-width `AZURE ARMADA` bar chops field and duplicates top HUD.
- **`v10-s3-foundry.png`**: Edge "molten slag" looks like brown spiderwebs (`S<=0.44`); flat charcoal rail deck lacks furnace glow; locomotive lacks speculars/shadow; weak cyan shots over noisy grates.
- **`v10-s4-dune-boss.png`**: "Scorched dunes" read as wet cardboard (`V<=0.48`); canyon walls lack stepped cliff shadows; flat runway chevrons; right boss hull blends into sand.
- **`v10-s5-arctic.png`**: Battleship-grey snow (`0x68777a`) reads as concrete; squiggly marker crevasses; grey Cryo-Carrier camouflages into ice; cyan Spread disappears.
- **`v10-s6-otakebi.png`**: Cloud sea looks like grey-blue leopard spots with fuzzy tan cores; toy-sized ~95 px Otakebi; cyan exhausts match Spread; cloud shadows clash with boss shadow.
- **`classic-s1-start-canvas/page.png`**: Muddy desert with wormy crack noise (`authoredTileField.ts:1147`); louver-grate runway ends in straight cut; 3×3 silos & lower-right rubble sit in dark boxes with zero shadows; ~14 px fighters barely dwarf bullets.
- **`classic-s1-mid-canvas/page.png`**: Dimmed field collapses to near-black hiding bottom-left gold medal; flat teal boon modal clashes with military pixel art; bushes/turrets merge into mush.

## 2. Target — Art Bible Proposal & Acceptance Criteria

**Target Look:** Toaplan's 1989–1992 arcade peak (*Fire Shark*, *Batsugun*, *Truxton II*) in crisp, sunlit, authored 2× Hi-Bit pixel art: vivid painted dioramas of saturated natural terrain masses beneath chunky, boldly silhouetted war machines firing opaque white-cored weapons and roaring explosions.

**16-Bit Low-Res vs. 2× Hi-Bit Verdict:** **Commit to disciplined, pixel-authored 2× Hi-Bit (`540×720`, already wired in `display.ts:7–13`)—not raw 1× downgrade and not soft shaders.** Raw 1× (`270×360`) worsens stair-stepping on 1440p/4K and rotated turrets; soft Perlin/alpha shaders caused our current mush. Disciplined 2× Hi-Bit (*Batsugun*/*Blazing Chrome* clarity) pairs crisp 2× pixel clusters and 5-stop ramps with selective additive core glow strictly on weapons, bullets, and blasts.

### Master Palette, Scale & Craft Rules
- **Palette:** 10 global material ramps + 4–5 biome ramps/stage, **5 hue-shifted stops** each (cool shadows → warm highlights). Terrain darks `S 0.50–0.88, V 0.14–0.38`; terrain lights `S 0.35–0.75, V 0.42–0.76`; units `S 0.45–0.85, V 0.18–0.92`; weapons/blasts `S 0.75–1.00, V 0.78–1.00` + `#FFFFFF` cores. **Reserved Enemy Bullets:** Exclusive **Electric Magenta** (`H 295°–335°, S>=0.85, V 1.0`) + `#FFFFFF` core + 2 px `#14041E` halo.
- **Scale (% of 270 logical / 540 render width):** Player **32–36 px** (`64–72` 2×, **12–13.5%**, vs. *Fire Shark* 13.3%); Small air/ground **22–28 px** (**8–10.5%**); Medium heavy/gunboat **42–56 px** (**16–21%**); Large bomber/cruiser **72–96 px** (**27–36%**); Boss **148–210 px** (**55–78%**); Bullets **7–9 px**; Pickups **16–20 px**.
- **Lighting:** Fixed top-left sun `[-0.65, -0.76]` (~45°): 1–2 px bright top-left bevel, 2–3 px dark bottom-right face; zero pillow-shading.
- **Outlines:** Selective dark colored outlines (`sel-out`), 1 logical px (`2` 2× px): `V<=0.14` bottom-right/outer contour, mid-dark lit edges.
- **Shadows:** Airborne: crisp black silhouette (`alpha 0.65–0.72`, zero blur) offset `+18,+22` logical px. Ground/cliffs/bridges: hard down-right cast shadows (`alpha 0.55`, `+4` to `+12` px by height).
- **Texture:** Ban raw Perlin/sine noise and blanket Bayer dither. Max **10% dithered pixels**/tile (2–4 px transitions only); 90% clean flat clusters and authored motifs.

### Biome Mood Boards (6 Core + 10 Classic)
- **S1 Emerald Foothills:** Sunlit meadow, golden roads, shadowed pine clusters, jewel-teal river + foam, stone viaducts.
- **S2 Azure Armada:** Deep Prussian sea (`S 0.85`), diagonal sky-blue wave ticks & white surf, sunlit sand atolls + shadowed sea-forts.
- **S3 Foundry Rail:** Gunmetal trestles over blazing orange/amber slag veins in dark basalt, copper pipes, hazard stripes.
- **S4 Scorched Dune:** Sunlit ochre/terracotta stepped mesas with cast shadows, turquoise oasis, bleached limestone bastions.
- **S5 Frostbound:** Glacier-blue ice & cool-ivory snow (`V 0.74`), sapphire crevasses, dark slate bunkers + amber beacons.
- **S6 Sky Citadel "Otakebi":** Royal-cerulean sky, warm-cream/lavender cumulus banks, sunlit brass-and-steel flying decks.
- **C1 Airbase:** Golden airfield, weathered runway, red-white hangars, ochre cliffs.
- **C2 Swamp Harbor:** Deep olive wetlands, teal channels, timber piers, rust-red hulls, sandy berms.
- **C3 Archipelago:** *Fire Shark* S1 spirit—cobalt sea, cream beaches with cliff shadow lip, emerald jungle islands.
- **C4 Chasm Rail:** Rust-brown abyssal gorge bridged by shadowed steel rail trusses.
- **C5 Olive Complex:** Sunlit olive bastion, dark bunker roofs with long shadows, bright sandbags.
- **C6 Dunes Maze:** Wind-rippled golden dunes framing sunken charcoal trenches and palm oases.
- **C7 Metropolis:** Steel-blue blocks, turquoise canals, terraced roofs with sharp drop shadows.
- **C8 Reef Armada:** Turquoise coral shallows dropping into midnight-cobalt ocean under gun platforms.
- **C9 Glacier Pipe:** Bright ice shelf scarred by burnt-orange pipelines, dark fjords, frosted silos.
- **C10 Citadel:** Terracotta brick & riveted gunmetal ramparts lit by furnace grates and searchlights.

### 10 Measurable "Fire Shark Level" Acceptance Tests
1. **Squint Separation:** Grayscale + 4 px blur retains `>= 25%` luminance delta units vs. terrain (`>= 40%` bullets/blasts).
2. **Player Scale:** Hull opaque width `11.5%–14.5%` of playfield (`31–39` logical px).
3. **Enemy/Boss Scale:** Smallest unit `>= 20` logical px (`7.4%`); Boss span `>= 55%` (`>= 148` px).
4. **Biome Vibrancy:** Hero terrain hues `S >= 0.55`, `maxV - minV >= 0.45`, `0` pixels in reserved bullet band (`H 295°–335°, S>0.30, V>0.35`).
5. **Weapon Presence:** Solo cores `>= 0.90` opacity (`>= 0.70` 2P) with `V>=0.95` center; Beam & Flamer/Torch unbroken.
6. **Zero-Noise Terrain:** `< 10%` dither pixels/tile; `0` rectangular island/prop bounding artifacts.
7. **Shadow & Altitude:** Air shadow `alpha 0.60–0.75` at `>= 16` px offset; structures/cliffs cast `>= 4` px down-right shadows.
8. **Bullet/Pickup Readability:** Under worst-case 2P Lv 6 fire, 100% of enemy bullets keep 2 px dark halo + `V>=0.98` core; pickups crisp at `16–20` px.
9. **Frame & Title:** Playfield `>= 88%` viewport height with flush bezel (zero black gutters); Title features hero warbird art (`>= 30%` area) + metallic logo.
10. **Director Review:** Side-by-side vs. `fireshark_md_demo_1..8.png`, every biome scores `>= 4/5` on vibrancy, silhouettes, terrain craft, and weapon punch.

## 3. Prioritised Recommendations

| Pri | Action | Effort | Affected Files | Tests / Budgets to Relax |
|---|---|---:|---|---|
| **P0** | **Repeal `S<=0.45, V<=0.48` Clamp**; adopt zoned palette law (bullet-hue exclusion only). | **M** | `palette.ts:63`, `biomes.ts` | Rewrite `biomes.test.ts:130–157` (`TERRAIN_LIMITS`, `iron_rail` `S<=0.44`). |
| **P0** | **Scale Sprites ~2× & Pivot to Authored PNG Pixel Art** (ships, enemies, bosses, pickups). | **L** | `bakery/{airframes,enemies*,bossS*}.ts`, `atlas.ts` | Raise `<=10 MB` atlas / `3.25 MB` sector VRAM (`atlas.ts:4–33`, `bakeryUnits.test.ts`, `v06.spec.ts`) to `32–48 MB`. |
| **P0** | **Replace Sine/Bayer Terrain with Authored Tilesets** (waves, beaches, canopies, cliffs, slag, clouds; fix S2 rect clip). | **L** | `backdropRaster.ts`, `authoredTileField.ts`, `sector2..6*.ts` | Retire `ZERO extra VRAM` 3-buffer test (`authoredTileField.test.ts:659–677`). |
| **P0** | **Rebuild Weapons & Restore Opacity** (continuous Torch/Flamer, opaque Beam, warm-gold/emerald Spread). | **M** | `bakery/weapons.ts`, `palette.ts:45,355–416`, `vfx.ts` | Raise `PLAYER_FIRE_GROUP_ALPHA` (`0.70/0.40`→`0.95/0.75`); retune `readability.test.ts`. |
| **P1** | **Stronger Shadows & Cleaner Shield** (air `alpha 0.68`, ground cast shadows, subtle wingtip ticks). | **S** | `renderer.ts:526–624`, `bakery/propsS2S6.ts` | Update shadow alpha tests in `tests/render/`. |
| **P1** | **Remove Black Gutters & Re-theme Banners/Title** (flush bezel, floating stage text, hero warbird art + chrome logo). | **M** | `CombatFrame.tsx`, `arcadeBanners.ts`, Title views | Refresh layout snapshots in `tests/e2e/`. |
| **P2** | **Multi-Deck Bosses & Blast Craters** (larger hulls, layered fireballs leaving charred L1 craters). | **M** | `bossVisuals*.ts`, `livingWorld.ts`, `palette.ts:50` | Raise `NAPALM_MAX_ALPHA` (`0.40`→`0.55`). |

## 4. Risks & Open Questions for the Owner

1. **Authored PNG Art vs. Procedural Code:** Procedural canvas code caps silhouette quality and tile craft. Confirm pivot to authored PNG tilesets/spritesheets (Aseprite pipeline), keeping procedural code strictly for VFX, lighting, and scroll.
2. **Enemy Hitbox Coupling:** Upscaling player visuals (`17→34 px`) keeps the `2 px` hitbox (`constants.ts:41`), but enlarging enemies (`10→24 px`) and bosses (`116→175 px`) requires deciding whether enemy collision stays forgiving inside larger hulls or expands with gameplay retuning.
3. **Playfield Aspect Framing:** Keeping 3:4 (`270×360`) on 16:9 leaves side space—fill seamlessly with integrated arcade artwork/HUD bezels (zero gameplay change), or widen playfield (`320×360`, pattern rebalance)?
4. **CVD Gate Scope:** Confirm 5-path CVD audits guard **enemy-bullet hue exclusivity** only, retiring global terrain desaturation.
