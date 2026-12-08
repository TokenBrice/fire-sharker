# Track S (`p1b`) Pixel-Mask Sprite Critique Log

All 34 sprites in `assets/sprites/pilot-s/` (`sheet.png` + `manifest.json` v1) are hand-authored, palette-indexed 1× logical-pixel grids (`tools/pixelmask/sprites/*.pm`) strictly locked to `assets/palettes/units.json`. Every pass was rendered at 1× and 6× over flat mid-green (`#4f9a3a`), cobalt blue (`#1f4aa8`), and sand (`#dfc083`) and visually compared side-by-side (in private scratch sheets, never committed) against crops of `ref-original/fireshark_md_demo_{2,7,8}.png`.

All IDs, orientations, turret direction conventions, and turret ring offsets follow `v08/p1a-spritegen:assets/sprites/PILOT_IDS.md` (player nose UP; tank hull & gunboat hull facing DOWN; tank turret `d00` = down increasing clockwise; gunboat turret `d04` = bow/down, `d00` = screen right, `d08` = screen left; turret rings `(0, -2)` tank and `(0, +9)` gunboat).

---

## 1. Player Red Propeller Fighter (`v8s_player_b{m2,m1,0,p1,p2}`, 34×30) — 4 Passes (+ 4b polish)

- **Pass 1 (initial block-in):**
  - *Critique:* Silhouette read too blobby ("red sausages" wings, conical grey nose, clover-shaped tailplane, tiny bug-antenna gun nubs). Colour count hit `20 > 16` (included `dark_metal`). Right wing on `b0` went far too dark (`r0/r1` mud on cobalt sea). Bank frames `bm2` and `bp2` read almost identically (no real 3D roll; wings just looked unevenly cropped).
  - *Fixes:* Cut palette strictly to 15 colours (dropped `dark_metal`, tightened `glass` to 3 steps). Redesigned wings with broader root chord, straighter trailing edge, yellow squadron bands, and a sculpted fuselage-root cast shadow. Re-architected `bm2..bp2` with true perspective roll (foreshortened dipped wing, tilted dorsal plane catching/turning from top-left light, exposed fuselage flank + steel belly keel, canted vertical rudder fin).
- **Pass 2 (roll & lighting overhaul):**
  - *Critique:* Roll animation immediately started reading left vs right! Colour count dropped to 15 with zero forbidden pixels. Still looked slightly soft/rounded next to `ref-original/fireshark_md_demo_8.png`: radial cowling too tall/pointy, right-wing yellow stripe only 1 px vs 2 px on left (lopsided livery), wings lacked crisp panel/flap seams, and nose jumped 1 px laterally on hard banks.
  - *Fixes:* Anchored nose spinner strictly at `x=16..17` across all 5 bank frames. Shortened and sculpted the radial steel cowling, added symmetric 2-px yellow wing bands (`Y` sunlit left, `Y/y` shaded right), added steel mid-wing cannon barrels at `x=8,25`, sharpened wing chord geometry and flap seams, and turned the dart-like tail into a crisp horizontal stabilizer + slender vertical rudder.
- **Pass 3 (fighter silhouette & panel craft):**
  - *Critique:* Huge jump in silhouette crispness and 1× punch across all three backgrounds; matches reference scale parity. Cowling still 1 row too tall ("tin can"), right cannon drew too dark (`k`), canopy read slightly rectangular, and right wing trailing edge carried a thick 3-px dark slab.
  - *Fixes:* Compacted steel radial cowling to 3 rows with sculpted nose lip, turned right cannon to crisp steel `S/s`, rounded canopy into a teardrop with steel windshield bow (`SL`), straightened horizontal tailplane leading/trailing edges, and trimmed excessive dark-red banding on the right wing.
- **Pass 4 & 4b (selective outline & roll polish):**
  - *Critique:* `b0` and `bm1` `darkEdge` dipped to `0.40/0.43` (just under the `0.45` selective-outline target); `bp2` upper-right dipped wingtip had a 1-px notch.
  - *Fixes:* Added selective `#0b0d1a` pixels along right wingtip/trailing shadow edges (`darkEdge` now `0.45–0.51` across all 5 frames) and smoothed `bp2`'s dipped wing curve. Confirmed smooth 5-frame roll in `player-bank-filmstrip-6x.png`.

---

## 2. Light Tank (`v8s_tank_light_hull`, `v8s_tank_light_turret_d{00..15}`, `v8s_tank_light_wreck`) — 3 Passes (+ 3b & PILOT_IDS alignment)

- **Pass 1 (initial hull + 16-dir turret + wreck):**
  - *Critique:* Severe hull silhouette issues: transparent gaps made tracks look detached/floating, alternating 1-px tread rows looked like ladder rungs, and symmetric visor + headlights accidentally read like a cartoon face (`-_ -`). On the 16-frame turret filmstrip, an off-center turret dome caused visible pivot wobble on 90° rotations, and `relightTopLeft` swallowed thin diagonal barrels in black `#0b0d1a` outline on SE/SSE/SW angles.
  - *Fixes:* Rebuilt hull with unified olive armored mudguards bridging over treads, broad sloped glacis with asymmetric driver visor + single right-fender yellow ID bar, and chunkier 2-px tread links. Updated `relightTopLeft` in `tools/pixelmask/lib.mjs` to preserve metallic `steel[2..3]` on thin protruding barrels and anchor dome shading to canvas pivot center `(10,10)`.
- **Pass 2 (monolithic hull + centered turret):**
  - *Critique:* Massive improvement on hull readability and barrel contrast. However, the base turret body (`13×10` oval) popped aspect ratio (`10×13`) between `d04` and `d05` on 90° rotations, and `v8s_tank_light_wreck` was 3 px narrower (`23×30`) than the intact hull (`26×30`).
  - *Fixes:* Resculpted all 5 base turret angles on an exact `11×11` rounded-octagonal dome centered at `(10,10)` with constant barrel tip radius `9.85–10.0 px` across all 16 directions, and aligned the wreck track gauge to exact `26×30`.
- **Pass 3 & 3b (barrel straightening + PILOT_IDS.md alignment):**
  - *Critique:* `22.5°` / `67.5°` barrels showed a subtle 1-px mid-shaft bend when rotated into `d05/d09/d13`; SE barrels (`d05..d07`) looked slightly dim. Upon checking `v08/p1a-spritegen:assets/sprites/PILOT_IDS.md`, re-aligned tank hull & wreck to face **DOWN (+y)** with turret ring at `(0, -2)` and shifted turret direction indices so `d00` = down increasing clockwise (`d04` = left, `d08` = up, `d12` = right). Filled interior wreck gap with charred rubble so background never pokes through.
  - *Result:* All 16 turret frames lock cleanly on pivot `(0, -2)` with straight metallic barrels, top-left lighting on every angle, `9–12` colours, and `0` lint warnings.

---

## 3. Gunboat (`v8s_gunboat_hull`, `v8s_gunboat_turret_d{00..08}`, `v8s_gunboat_wreck`) — 3 Passes (+ 3b & PILOT_IDS alignment)

- **Pass 1 (initial hull + 9-dir twin-barrel turret + wreck):**
  - *Critique:* Right-side patch was 8 cols instead of 11, placing a black stripe *inside* the starboard deck (`darkEdge=0.11`). Hull read like a rounded soap bar/capsule with vertical zipper stripes instead of a tapered warship. Blue-grey turret blended into the blue-grey deck, and `v8s_gunboat_wreck` was accidentally `16×44` instead of `22×44`.
  - *Fixes:* Rebuilt `22×44` warship hull with flat transom stern, transverse deck bulkheads, tiered armored bridgehouse + red-banded funnel + wraparound cyan-lit glass, sharp pointed battleship bow, and full-width `22×44` wreck. Switched turret housing to high-contrast bright `steel[1..4]` with twin parallel barrels and a small red naval roof stripe so it pops cleanly off the `navy_hull` deck.
- **Pass 2 (warship silhouette & steel twin-barrel turret):**
  - *Critique:* Dramatic improvement — reads immediately as an armored patrol gunboat. Remaining flaws: trailing `.` on hull right patch shifted `#0b0d1a` 1 px inward (`darkEdge=0.12`), wreck had a transparent midship hole showing terrain behind it, `d01/d07` twin barrels merged slightly into one thick bar, and red roof mark jumped sides on `flipX` (`d04 -> d05`).
  - *Fixes:* Fixed hull right-edge outline to column `21` (`darkEdge=0.52`), added midship deck hatches/bollards and foredeck V-wavebreaker, replaced transparent wreck cutout with dark flooded bilge cavity while keeping a jagged breached starboard edge, added crisp 1-px `dark_metal[1]` barrel separation groove on `d01/d07`, and centered the 2-px red roof ID stripe across all 9 frames.
- **Pass 3 & 3b (PILOT_IDS.md alignment & symmetry polish):**
  - *Critique:* Removed residual vertical red pixel on `d00/d08` and white tip dot on `d07`. Aligned gunboat turret indices to `PILOT_IDS.md` (`d00` = screen right / 90° CCW from bow, `d04` = bow / down, `d08` = screen left / 90° CW from bow) and positioned the bow barbette & wreck crater at `(0, +9)` relative to hull anchor `(11, 22)`.
  - *Result:* All 11 gunboat sprites compile with `7–15` colours, `darkEdge = 0.43–0.52`, consistent top-left key light, and clean twin-barrel motion across `gunboat-turret-filmstrip-6x.png`.
