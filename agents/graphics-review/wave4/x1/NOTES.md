# x1 — PL-7 Prism Lancer (wpn_beam) + VX-5 Volt Wasp (wpn_seeker) v0.8 art

All new art is behind `?v8art=1`. Code lives in the x1 blocks of `src/render/sprites/bakery/v8Fx.ts`; routing is in `src/render/v8BeamSeeker.ts`; tests are in `tests/render/v8FxBeamSeeker.test.ts`.

## Built
- **Beam**
  - Solid jade plasma column with a white-hot spine, a hot band and a deep-emerald edge. The rim (#0b0d1a) sits on the shadow (right) side.
  - Core widths per level are 7/5/9/13/15/19 px. Lv2 is the twin-lane tier, so each of its two lanes is narrower.
  - 4-frame climbing chevron pattern, phase-locked across 42 px segment spacing. There are no seams and no holes (tested).
  - Rail variant: hot rail lines along the column.
  - Prism lanes: lo 3 px, hi 5 px. Wing lanes: 3 px, soft.
  - Rail Cannon lance slug; prism shard for split, Nova and Harmonic shots; 2-frame arc bolt.
  - 3-frame emitter flare in 3 tiers; 4-frame molten weld on L5.
- **Seeker**
  - 7 missile kinds: micro s/m/l, cruise lo/hi, breach (steel nose), and wasp drone (delta).
  - Each is baked at 16 headings × 2 thruster frames with screen-space top-left lighting, so lighting never rotates with the sprite.
  - 4-frame vapour puffs and 4-frame ion trail sprites replace the old white squares.
  - 4-frame lock/impact burst; 3-tier muzzle.

## ΔE2000 (body colour vs …)

beam #3cf59a, minimum 16.6:
| vs | grass | light grass | forest | sand | dune (S6) | snow (S9) | ice (S9) | dark sea | S9 sea | tarmac | concrete |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ΔE | 23.9 | 16.6 | 55.8 | 32.7 | 39.7 | 25.6 | 34.6 | 80.4 | 79.8 | 52.7 | 31.3 |

| vs | magenta bullet | bullet glow | flamer | flame gold | spread |
|---|---|---|---|---|---|
| ΔE | 96.1 | 62.1 | 56.6 | 31.8 | 18.8 |

seeker #b8f024, minimum 18.0:
| vs | grass | light grass | sand | dune (S6) | snow (S9) | ice (S9) | dark sea | tarmac |
|---|---|---|---|---|---|---|---|---|
| ΔE | 27.5 | 18.4 | 24.4 | 30.9 | 28.3 | 44.1 | 88.3 | 58.1 |

| vs | magenta bullet | flamer | flame gold | spread |
|---|---|---|---|---|
| ΔE | 92.6 | 46.2 | 18.0 | 33.9 |

beam vs seeker: 19.9.

Cobalt #3a6bff measured better for the beam (minimum 22.4). I rejected it to keep the emerald identity already used for the PL-7 plane accents and HUD.

## Coverage (opaque-core mask, classic_s2 seed 19, ticks 35–99)
| case | before | after |
|---|---|---|
| beam Lv1 / Lv4 / Lv6 solo | 1.94 / 7.73 / 12.25 % | 2.25 / 6.11 / 11.26 % |
| beam 2P Lv6 | 23.86 % | 22.19 % |
| beam 2P Lv6 Rail III | 16.88 % | 23.48 % |
| beam 2P Lv6 Kaleidoscope III | 26.58 % | 25.78 % |
| seeker Lv1 / Lv4 / Lv6 solo | 0.40 / 3.92 / 8.86 % | 0.48 / 2.85 / 4.39 % |
| seeker 2P Lv6 | 16.97 % | 8.69 % |
| seeker 2P Lv6 MIRV III | 16.82 % | 8.74 % |
| seeker 2P Lv6 Wasp III | 15.24 % | 8.63 % |

Every peak is within the 48,600 px budget.

Rail III rises because the rail column is now the full core width plus 2 px, as the card describes; the legacy rail sprite was narrower.

## Look-and-fix log
**Beam**
1. Board r1: too much white, and the thin lanes with a black rim read as railroad tracks. Fix: jade body, odd widths, rim on the core only.
2. In-game r2: column solid and chevrons climb, but the additive pass washed the Lv6 body to mint. Fix: emissive cut (white 220→190, hot 120→40, pulse 70).
3. In-game r3: thin lanes still had white spines. Fix: white spine only on the pulse.
4. In-game r4: Lv1 was mostly white. Fix: on narrow cores the hot band flanks the spine only on the pulse.
5. Checked on S6 dunes and S9 glacier, plus Rail, Arc and Refraction Overhauls.

**Seeker**
1. Board r1: the 16-heading strip read correctly for every kind.
2. In-game r1: the missiles read as missiles, but the Lv6 swarm clumped. Fix: shorter micro_l (10→9 px, shorter flame).
3. In-game r2: checked on S2 sea, S6 and S9, plus the Salvo, Breach and Macross Overhauls. Breach steel noses read clearly.

## Files
- Image sets: `beam-before-after.png`, `seeker-before-after.png`, `stages-lv4-s6-s9.png`, `overhauls-lv6.png`.
- `zoom-3x.png`: in-game crops at 3×.
- `board.png` and `board-seekers.png`: own-art boards.
- "Before" captures come from the parent commit build (389c962). The capture tool draws the invulnerable player semi-transparent; that is an artefact of the tool, not of the art.
