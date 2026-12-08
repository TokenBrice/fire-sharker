# Stage 2 Small Units & Pickups (`s2c`, Track S) Critique Log

All 101 sprites in `assets/sprites/s2-small/` (`sheet.png` + `manifest.json` v1) and the polished 9 player/prop sprites in `assets/sprites/pilot-s/` are hand-authored, palette-indexed 1× logical-pixel grids (`tools/pixelmask/s2-small/*.pm` and `tools/pixelmask/sprites/v8s_player_*.pm`), strictly locked to `assets/palettes/units.json`.

Every authoring pass was rendered at 1× and 6× over **real Stage 2 terrain tiles** extracted directly from `assets/tiles/pilot-p/classic_s2.png` (grass, forest, sea, sand, tarmac) and visually compared side-by-side (in private scratch sheets outside the repo, never committed) against 1×-downsampled crops of `ref-original/fireshark_md_demo_{4,7,8}.png` and against the red player aircraft for scale and distinctness.

Added 6 new hue-shifted ramps (all adjacent steps `ΔV >= 0.11`, zero bullet-band pixels) to `assets/palettes/units.json`: `livery_teal`, `livery_ochre`, `livery_orange`, `livery_ivory`, `pickup_gold`, `pickup_emerald`. Added `relight: aircraftTopLeft` to `tools/pixelmask/lib.mjs` (leaving existing `relight: topLeft` untouched) to re-light all $D_4$-derived direction frames with fixed top-left 45° key light, jewel-lit `glass` canopies, and selective `#0b0d1a` shadow outlines.

---

## 1. Player Aircraft Polish (`assets/sprites/pilot-s/v8s_player_b*` + `v8s_player_prop_0..3`) — 3 Passes

- **Pass 1 (prop extraction & nose/wing cleanup):**
  - *Critique:* Removing the static row-1 horizontal prop bar from `v8s_player_bm2..bp2` freed the silhouette, and `v8s_player_prop_0..3` (`16×3`, anchor `8, 1`, attach offset `(0, -14)`) rendered cleanly over all 5 Stage 2 terrains. However, the 3-px tall prop disc looked heavy/blocky ("silver moustache" on `prop_0` and narrow T-bar on `prop_2`), the red wing cannons still protruded slightly like grey pegs, the grey radial cowling still ran 4 rows tall, and the right-wing yellow band was just as bright as the sunlit left-wing band.
  - *Fixes:* Sculpted a sleek 1-px high-RPM spinning blade streak on `v8s_player_prop_0..3` with subtle spinner highlight at `y=0` and dark hub accent at `y=2`. Tightened the radial cowling to 3 rows (`y=1..3`), tucked wing cannons flush into leading-edge ports, flattened the wing leading edge for sharper warbird wingtips, and stepped the right-wing yellow band darker.
- **Pass 2 (prop strobe & wingtip sharpness):**
  - *Critique:* Dramatic jump in tautness and arcade warbird silhouette — reads heroically over grass, forest, sea, sand, and tarmac at 1×. Two minor flaws caught at 6×: `v8s_player_prop_1` and `prop_3` carried a lone detached `L` pixel floating on row `y=0`, and the right-wing yellow band (`yY`) was shaded backwards (dark left, bright right) against the top-left key light.
  - *Fixes:* Removed the detached row-0 pixels on `prop_1`/`prop_3` and flipped right-wing yellow bands to `Yy` (sunlit left edge, shaded right edge) across `b0`, `bm1`, `bm2`, and `bp1`.
- **Pass 3 (final verification):**
  - *Result:* All 5 bank frames keep exact `34×30` canvas and `(17, 15)` anchor, `15` colours, `darkEdge = 0.48–0.54`, clean top-left light (`tlV = 0.66–0.74` vs `brV = 0.24–0.41`), and `v8s_player_prop_0..3` step smoothly across `player-prop-filmstrip-6x.png`.

---

## 2. Scout Fighter (`v8s_scout_fighter_d00..d15`, 26×26) — 4 Passes (+ 4b)

- **Pass 1 (initial 3 base angles + 13 derived):**
  - *Critique:* Olive livery separated well from the red player, but `d00`/`d08` wings were too narrow-chord ("green crucifix/dart"), `d02` (45° NE) read like a skinny 2-px scissor-cross with an oversized blob tail, `d01` had lopsided wings, and `d08`/`d10` hit `17 > 16` colours because `relightAircraftTopLeft` emitted 4 glass tones + 5 steel tones.
  - *Fixes:* Restricted `relightAircraftTopLeft` to 3 glass tones (`glass[0,2,3]`) and `steel[1..4]`. Rebuilt `d00`, `d01`, and `d02` with chunky 5–6 px chord straight-leading-edge clipped WWII monoplane wings, bold yellow outboard recognition bars, slender waisted rear fuselage, and a crisp 10-px rectangular T-tail.
- **Pass 2 (chunky fighter silhouette & palette discipline):**
  - *Critique:* Colour count dropped to `11–15` across all 16 angles and the silhouette immediately read as a proper fighter at 1×. Caught a relighter bug on `d04`: black trailing-edge outline pixels adjacent to yellow wing stripes inherited `marking_yellow` after 90° rotation, smearing yellow along `d04`'s top leading edge! Also `d01` right wing was still 1 px shorter than its left wing, `d08` (hero downward pose) looked slightly flat on its wings, and `d10` dipped to `darkEdge = 0.28`.
  - *Fixes:* Weighted `marking_yellow`/`livery_orange` low (`0.12`) during outline-material inheritance in `relightAircraftTopLeft` (completely eliminating stripe bleed on `d04`/`d12`). Widened wingspan to full `26 px` on `d00` for stronger 1× presence, recomputed exact `+22.5°` rotated wingtip/tail coordinates for `d01`, and balanced `d02`'s diagonal wing chord.
- **Pass 3 (bleed fix, full 26 px wingspan & geometric symmetry):**
  - *Critique:* Zero stripe bleed across all 16 angles and strong 1× pop over all 5 Stage 2 terrains (including bright grass and dark forest). Remaining polish items: `d01` tailplane was slightly wide on the left side, mid-wing steel gun dots produced stray grey flecks on `d06`/`d14`, `d08` deserved hand-tuned fuselage-root contrast and spinner glint since players see `d08` most often, and `d10` sat at `darkEdge = 0.27`.
  - *Fixes:* Removed stray mid-wing steel flecks, balanced `d01`'s tailplane symmetrically, added a crisp hand-shaded `patch:` on `v8s_scout_fighter_d08.pm` restoring fuselage highlight ridge, wing-root shadow crease, and steel nose glint, and reinforced `d10`'s shadow edge.
- **Pass 4 & 4b (hero `d08` & `d10` edge verification):**
  - *Critique:* First pass of manual `d10` overrides landed 1–2 px inside the wing body; inspected exact cell coordinates and moved them strictly onto the outer SW trailing shadow edge.
  - *Result:* All 16 frames pass with `0` lint warnings, `11–15` colours, `darkEdge = 0.31–0.52`, consistent top-left key light (`tlV > brV` on every angle), and smooth 360° stepping in `scout-dir16-filmstrip-6x.png`.

---

## 3. Flank Interceptor (`v8s_flank_interceptor_d00..d15`, 28×28) — 3 Passes

- **Pass 1 (initial twin-boom cool-teal fighter):**
  - *Critique:* Twin-boom silhouette + cool seafoam-teal (`livery_teal`) + amber-orange (`livery_orange`) stripes popped immediately from both the red player and olive scout across all 5 terrains (including Stage 2 sea). However, `d00`'s open twin-boom bay looked slightly wide/boxy while outer wings were stubby, `d01`'s right boom bent inward awkwardly, `d02`'s rear tail bridge tilted off-axis, and `d14` dipped to `darkEdge = 0.29`.
  - *Fixes:* Pulled twin booms 1 px closer (`x=8..10, 17..19`) and extended tapered outer wings to full `28 px` span on `d00`. Recomputed parallel twin-boom vectors for `d01` (`22.5°`) and `d02` (`45°`) with a true perpendicular rear bridge stabilizer.
- **Pass 2 (sleeker P-38 twin-boom proportions):**
  - *Critique:* Cardinals (`d00/d04/d08/d12`) and diagonals (`d02/d06/d10/d14`) became razor-sharp, but `d01`'s right boom still showed a slight mid-span kink and `d14` stayed at `darkEdge = 0.29`.
  - *Fixes:* Redrew `d01` along exact straight parallel boom lines `(12,4)->(5,20)` and `(21,8)->(14,24)` with a clean perpendicular rear bridge, and reinforced `d14`'s NW outer shadow edges.
- **Pass 3 (final verification):**
  - *Result:* All 16 frames pass with `0` lint warnings, `12–15` colours, `darkEdge = 0.32–0.45`, clear open twin-boom bay at every angle, and silky rotation in `interceptor-dir16-filmstrip-6x.png`.

---

## 4. Mirage Ace (`v8s_mirage_ace_d00..d15`, 28×28) — 3 Passes (+ 3b)

- **Pass 1 (initial pearl-ivory & fiery-orange delta-canard):**
  - *Critique:* Cardinals (`d00/d04/d08/d12`) read instantly as an elite high-rank ace fighter, distinct from every other craft. However, `d01` and `d02` had a broken trailing-edge split that made the diagonal frames read like two separate moth lobes instead of a continuous delta wing, and `d04/d08/d14` sat at `darkEdge = 0.29`.
  - *Fixes:* Rebuilt `d01` and `d02` from rotated delta-triangle vertex math so the trailing edge runs continuously across the twin dark-metal exhaust nozzles.
- **Pass 2 (continuous delta geometry):**
  - *Critique:* `d01` improved dramatically, but `d02` still had a triangular bite between the left wingtip and nose (leaving a detached thin bar on the upper-left wing), and `d04/d08/d10` stayed at `darkEdge = 0.29`.
  - *Fixes:* Filled `d02`'s full swept delta-wing triangle from canard root `(17,10)` to left wingtip `(2,9)` and right wingtip `(18,25)` with bold parallel orange ace chevrons, filled `d01`'s minor trailing notch, and added shadow-side outlines on `d04` and `d08`.
- **Pass 3 & 3b (hero `d08` edge alignment):**
  - *Critique:* `d02/d06/d10/d14` snapped into a razor-sharp swept delta; initial `d08` outline overrides landed 1 px inside the lower-left edge and were shifted 1 px left onto the true outer leading edge (`darkEdge = 0.48`, popping crisply even on bright Stage 2 sand).
  - *Result:* All 16 frames pass with `0` lint warnings, `13–16` colours, `darkEdge = 0.31–0.52`, and consistent top-left light in `ace-dir16-filmstrip-6x.png`.

---

## 5. Dune Skimmer (`v8s_dune_skimmer_d00..d15`, 26×26 + `v8s_dune_skimmer_wreck`, 24×24) — 3 Passes

- **Pass 1 (initial ochre twin-turbofan hover skimmer + wreck):**
  - *Critique:* Cardinals read cleanly as a chunky non-winged hover skimmer distinct from all 3 fighters, and popped even on sand. However, `d03/d04/d05/d07/d09` hit `17 > 16` colours (combining full `steel` + full `dark_metal` + full `livery_ochre`), and `d02` had a pinched bowtie waist between the nose and left hover duct.
  - *Fixes:* Replaced `dark_metal` with `steel[0]` in Pass 2 and filled the forward shoulders on `d01`/`d02`; enlarged `v8s_dune_skimmer_wreck` to match the intact footprint with twin breached turbine ducts.
- **Pass 2 (silhouette fix & relighter discovery):**
  - *Critique:* Colour count dropped to `12–14` and the bowtie pinch disappeared, **but** replacing `dark_metal` with `steel[0]` caused `relightAircraftTopLeft` (which clamps `steel >= 1`) to flatten the dark hollow turbine fan wells into solid grey discs on all derived frames `d03..d15`! Also `d02` had a small rear notch below the left fan shroud.
  - *Fixes:* Restored `dark_metal[0..1]` strictly for the hollow turbine fan wells and rear thruster while capping `dark_metal <= 2` in `relightAircraftTopLeft` and using `steel[1..3]` for the metallic shroud rings (keeping all 16 frames `<= 16` colours!). Filled `d02`'s rear shoulder notch into a solid hexagonal diamond hover-hull.
- **Pass 3 (final verification):**
  - *Result:* All 16 skimmer frames + wreck pass with `0` lint warnings, `10–16` colours, crisp deep dark hollow fan wells inside metallic rings at every angle in `skimmer-dir16-filmstrip-6x.png`.

---

## 6. Infantry Squad (`v8s_infantry_0..1`, 8×10 + `v8s_infantry_squad_0..1`, 22×18) — 3 Passes

- **Pass 1 (individual 6×8 troopers + 4-man tripod LMG weapon team):**
  - *Critique:* Already read clearly as tiny human soldiers with helmets, faces, rifles, and boots at 1×! However, khaki-tan (`livery_ochre`) tunics blended slightly into Stage 2 sand, and the kneeling ammo-bearer in `v8s_infantry_squad_*` lacked clear separation from the flanking rifleman above him.
  - *Fixes:* Switched field uniforms to high-contrast slate-blue (`navy_hull[0..3]`) paired with sunlit olive helmets (`olive[1,3,4]`), warm skin faces (`livery_ochre[3..4]`), dark boots, bright steel rifles, and a 2-px gold brass ammo belt feeding into the tripod LMG.
- **Pass 2 (high-contrast uniform pass):**
  - *Critique:* Massive readability jump over ALL 5 Stage 2 terrains (grass, forest, sea, sand, tarmac) at 1×! One minor crowding issue remained: the top-right rifleman's boots nearly touched the ammo-bearer's helmet below him.
  - *Fixes:* Shifted the ammo-bearer 1 px down-right and widened the tripod legs on `v8s_infantry_squad_0..1` for crisp silhouette breathing room between all 4 human figures.
- **Pass 3 (final verification):**
  - *Result:* Both individual troopers (`v8s_infantry_0..1`, replacing legacy `enemy_infantry`/`enemy_infantry_1`) and the composite weapon-team squad (`v8s_infantry_squad_0..1`) read unmistakably as people at 1× across all 5 terrains, `12–15` colours, `0` lint warnings.

---

## 7. Pickups & Beacons (`L5_ExplosionsPickups`, 16×16, 32 sprites across 8 families) — 3 Passes (+ 3b)

- **Pass 1 (initial 8 families: Power 4f, Bomb 4f, Medal 6f spin, 1UP 4f, Salvage 4f, Fragment 4f, Blueprint 4f, Rescue Beacon 2f):**
  - *Critique:* Strong arcade readability and instant colour-coding across all 5 terrains. Visual inspection at 6× caught 5 concrete flaws: (1) `v8s_pickup_medal_0` had a 1-px transparent hole in the red center emblem showing terrain through the coin, and the emblem shape read slightly blobby; (2) `v8s_pickup_bomb_0..3` hit `17 > 16` colours; (3) `v8s_pickup_1up_0..3` used a block-bar `1` that read like `IUP`; (4) `v8s_pickup_fragment_0..3`'s schematic lines looked like a religious double-cross; (5) `v8s_pickup_power_3`'s trailing yellow sheen washed over the red interior.
  - *Fixes:* Filled `medal_0`'s hole and reshaped the emblem into a crisp crimson lightning bolt foreshortened cleanly across the 6-frame spin; trimmed `bomb` to 15 colours; added a serif flag to `1` on `1UP`; redesigned `fragment` with an angular high-tech circuit trace; restrained `power_3`'s glint strictly to the lower-right gold rim.
- **Pass 2 (refinement & typography check):**
  - *Critique:* `0` lint warnings across all 32 pickup frames! Visual inspection caught two final issues: (1) on `v8s_pickup_1up_0`, row 7's serif foot on `1` merged into the bottom of `U`, making it read like `WP`; (2) `pickup_bomb`'s bright emerald interior lost slight contrast on Stage 2 grass, and `medal_5`'s bolt needed sharper alignment with `medal_0`/`medal_1`.
  - *Fixes:* Separated `1`, `U`, and `P` with clean 1-px emerald gaps + dark drop shadow on `v8s_pickup_1up_0..3` (and in Pass 3b trimmed `v8s_pickup_1up_1`'s 4-row patch to 3 rows so row 3 never overwrote the top of `1UP`), deepened `pickup_bomb`'s emerald interior (`E`/`m`) so the glossy black bomb and sizzling spark pop harder over grass, and sharpened `medal_5`'s bolt.
- **Pass 3 & 3b (final verification):**
  - *Result:* All 32 pickup/beacon frames pass with `0` lint warnings, `7–15` colours, zero forbidden bullet-band pixels, crisp 1× legibility across all 5 Stage 2 terrains, and smooth animation loops in `pickup-medal-spin-filmstrip-6x.png` and `pickups-anim-filmstrip-6x.png`.
