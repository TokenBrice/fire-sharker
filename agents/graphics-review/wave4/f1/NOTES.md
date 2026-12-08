# f1: review n1 fixes for `c-seaair` (Track L) and `c-small` (Track S)

Sources: `tools/spritegen/units/c/{skyFrigate,missileCorvette,slagMinelayer,glacierGunship,torpedoBomber,seaConvoy}.ts`
(`node tools/spritegen/buildCSeaAir.ts`) and `tools/pixelmask/c-small/*` (`node tools/pixelmask/compile-c-small.mjs`).
Pack notes: the `f1 pass` sections in `assets/sprites/c-seaair/MAPPING.md` and `assets/sprites/c-small/MAPPING.md`.

The review (wave3/n1) judged the u3/u4 contact sheets from **before** the wave3/q2 in-game pass, so a few items were
already handled by q2 (marked below). Every unit was re-found in game with `?v8art=1` (1920×1080, exact 3x canvas)
before and after, using `tools/hunt.mjs` (q2's hunter ported to the v0.7 bridge `window.__FIRE_SHARKER__`, plane
`wpn_flamer`; port 4321): `node agents/graphics-review/wave4/f1/tools/hunt.mjs --port 4321 --out <dir> --jobs
agents/graphics-review/wave4/f1/tools/jobs.json`. Stages: convoy/bomber/carrier on S3, corvette on S1, gunship/bomber/
cryo/mine on S9 (all new tile terrain); minelayer and foundry on S4, frigate and aegis on S10 (old terrain; those
units do not spawn on 1/2/3/6/9).

## Root cause of the vanishing barrels

`render()` (tools/spritegen/render.ts, shared, not edited) drops every silhouette pixel with no 4-neighbour in its
jaggy pass. A 1.2-px barrel at 45° rasterises as a 1-px diagonal (8-connected only), so the whole barrel was deleted
on d02/d06/d10/d14. Barrels are now ≥ 1.9 px so the diagonal is a 2-px 4-connected staircase.

## Evidence

| File | What |
|---|---|
| `ingame-large-before-after-3x.png` | in game, row 1 before / row 2 after: convoy (S3), corvette (S1), minelayer (S4), glacier gunship (S9 snow), bomber (S3 sea), bomber (S9) |
| `ingame-small-before-after-3x.png` | in game, before / after: carrier ace (S3), aegis (S10), cryo interceptor (S9 snow), foundry (S4), mine drone (S9 snow) |
| `ingame-frigate-after-3x.png` | sky frigate before (S10 entry) and after, turrets tracking the player (barrels on the angled headings) |
| `ingame-mine-pulse-after-3x.png` | mine drone pulse frames on S9 snow, after |
| `sheet-frigate-turret-16dir-before-after-4x.png` | all 16 frigate turret frames, before (d02/06/10/14 bare circles) / after |
| `sheet-corvette-turret-16dir-before-after-4x.png` | all 16 corvette turret frames, before / after |
| `sheet-corvette-on-snow-before-after-3x.png` | corvette hull + turret on snow, before / after |
| `sheet-glacier-gunship-banks-snow-before-after-3x.png` | gunship bm1 / b0 / bp1 on snow, before / after |
| `sheet-torpedo-bomber-{sea,snow}-before-after-4x.png` | bomber frames with prop overlays, before / after |
| `sheet-minelayer-sand-before-after-4x.png` | minelayer on sand, before / after |
| `sheet-convoy-sea-before-after-3x.png` | convoy hull and wreck on the sea, before / after |
| `sheet-cryo-interceptor-snow-before-after-4x.png`, `sheet-cryo-mine-snow-before-after-6x.png` | cryo pair on snow, before / after |
| `sheet-carrier-ace-sea-before-after-4x.png`, `sheet-aegis-before-after-6x.png`, `sheet-foundry-45deg-before-after-6x.png` | the other c-small fixes |

## Review items

| # / unit | Review item | Status |
|---|---|---|
| #1 sky_frigate | turret barrels vanish on d02/d06/d10/d14 | **fixed**: 1.9-px barrels + lit muzzles, all 16 frames verified on the sheet and turrets tracking in game (S10) |
| sky_frigate | 1-px dark recessed bevel on the turret rings | **fixed**: dark ring between barbette and brass ring |
| #2 cryo_interceptor | vanishes on snow: dark-navy / arctic-orange dorsal panels | **fixed**: dark spine + orange wing roots (navy ramp pushed frames to 18-20 colours, so the spine uses dark_metal); verified on S9 snow |
| cryo_interceptor | thicken spindly 1-px 45° tail tips | **fixed**: chunkier tailplane tips in the draft |
| #2 cryo_mine_drone | vanishes on snow: dark gunmetal body, rim, cyan-white crescent | **fixed**: crane_gunmetal body, steel spikes, outline rim from relight, glass[3] crescent on all 4 pulse frames; verified on S9 snow |
| #5 carrier_ace | lift ace_navy mid/highlight +0.12 V | **already fixed by q2** (`ace_cobalt` ramp); verified on S3 sea |
| #5 carrier_ace | pale wing / canopy accents | **fixed**: ivory canopy frame + wing roundels (spinner moved to ivory to keep ≤ 16 colours) |
| #6 torpedo_bomber | prop discs invisible on dark sea | **fixed**: two-row pale-steel disc, alternating bright row and span (q2 had already made them pale 1-px bars) |
| #6 torpedo_bomber | wing shading: 2-px lit leading edge, dark trailing third, wing-walk stripe | **fixed**: chord bands on the wing surface; on nose-down frames the leading edge faces away from the key light, so the lit strip reads 1-2 px there, full 2 px on d00 |
| torpedo_bomber | unused mismatched bank frames | **already fixed by q2** (rig `bank` + renderer hook; `_b0` dropped) |
| #13 glacier_gunship | clones s2-air heavy_gunship | **fixed**: cranked delta + canards + single fuselage + canted fins (new silhouette) |
| glacier_gunship | real bank shading on bm1/bp1 | **fixed**: delta ridge + 6° dihedral and 22° roll give one lit and one shadowed wing (sheet); in game the S9 hover is at vx 0, so only b0 was captured |
| glacier_gunship | lift upper-left boom ridges for dark sea | **superseded**: no booms; the dorsal ridge is lit one step up |
| #13 missile_corvette | widen to 40+ px, dark spine, larger turret, thicker barrels | **fixed**: 41 px opaque on a 48-px canvas, charcoal spine + rails, turret house +25 %, 1.9-px barrels on all 16 frames; verified on S1 |
| #10 slag_minelayer | stub wings / thrusters, dark rim trim, deeper bay shadow | **fixed**: swept dark stub wings past the pods (54-px canvas), dark rim trim, black bays with shadowing lip; verified on S4 |
| sea_convoy | consolidate containers into 3-4 bold blocks | **fixed**: one block per hold (3) |
| sea_convoy wreck | stray bright cyan/orange side tabs → charred plates + dark oil | **fixed** |
| aegis_ace | twin dark/amber rear thruster notches | **fixed (subtle)**: slate well + brass lip notches; no new ramp (amber would break 16 colours) |
| aegis_ace | cool obsidian toward blue-slate | **already fixed by q2** (`aegis_slate`) |
| foundry_interceptor | 1-px dark crease cowl/wing on 45° frames | **fixed**: post-relight outline patches on d02/d06/d10/d14 (a dark_metal mask crease pushed d02/d10 to 18 colours) |

## Still weak

- Bomber prop discs are still small (2 rows × ~9 px); they read as a flicker in motion more than a still disc.
- Aegis thruster notches are subtle at 1x.
- Cryo interceptor wings are busy (dark tips + dark mid-span bands + orange roots); it now reads on snow but is the
  stripiest unit in the pack.
- Minelayer mines sit dark in the black bays (the colour cap merges them); bays read as lamps and spikes.
- Glacier gunship bank frames were checked on the sheet only; the S9 path I captured hovers with vx 0.
