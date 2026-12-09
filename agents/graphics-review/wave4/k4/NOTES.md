# k4: Core S4 'S-4 Twin-Hull Leviathan' rebuild (v0.8 wave 4)

All images here show our own art only. In-game captures use `?v8art=1` on port 4354 with a frozen clock (`capture-k4.mjs`).
The capture tool draws the invulnerable player semi-transparent; that is a tool artefact. The magenta beams and orbs are sim enemy bullets.

## Files

| File | What it shows |
|---|---|
| `studies-A-B-1x.png`, `studies-A-B-2x.png` | Two full-size silhouette and value studies over the arena sand. **A** (chosen): twin hulls with an aft bridging superstructure. **B**: twin hulls with no bridge, which lost the catamaran identity and read as two separate tanks. |
| `sheet-states-1x.png`, `sheet-*-3x.png` | Generator contact sheets of the final pack: full, one hull down, near death, wreck. |
| `before-after-1x.png` | Top row: legacy. Bottom row: the new rig. Columns: entry, full, one hull down, near death, wreck at 20, 60 and 120 ticks. |
| `after-states-2x.png` | 2x crops: legacy full, full, turrets traversed, one hull down, near death, wreck at 60 ticks, hulk at 120 ticks. |
| `rounds-legacy-r1-r4-1x.png` | The same two shots (full and one hull down) for legacy and each look-and-fix round. |

## Look-and-fix rounds

There was one study round (A/B), three generator-sheet rounds, and four in-game rounds (r1 to r4; the images are in `rounds-legacy-r1-r4-1x.png`). The main fixes:

- **Value and colour:**
  - The decks were too light, so the deck went down two tones and the citadel went dark.
  - Bone-white is kept for the big masses only.
  - The turret houses were lifted one tone so they separate from the deck.
- **Reading:**
  - The turret caps read as "eyeballs", so they became dark cupolas.
  - The castle mast moved off a "clock face" layout.
  - In r4 the blank bone-white castle roof got a rangefinder bar and a hatch.
- **States:**
  - The dead-core pit glowed like a live core, so the amber went down two tones.
  - The wreck pass showed exposed cores, so `core_dead` covers were added.
  - The overlay draws turret wrecks so they ride with the dragged dead hull.
  - Orphan pixels were removed from the wreck.
- **Effects:** dead hulls and defeat had too many fires. Dead hulls now burn only at the heaviest damage spots and show soot elsewhere.

## Checks

- **Flag off:** a temporary worktree at base `389c962` was built and captured. All 11 flag-off frames are byte-identical to this branch.
- **Tests:** `tests/render/coreS4BossArtBible.test.ts` passes 17/17. `rendererFoundations`, `livingWorld`, `classicBossVisuals` and `shaders` all pass.
- **Static checks:** `pnpm typecheck` and `pnpm check:boundaries` are clean.
- **Determinism:** pack rebuilds are deterministic; the hashes are pinned.

## Honest weak points

- The dead hull's drag (2 px) and yaw are subtle. It reads as "dead and smouldering" more than "being dragged".
- The HUD panel covers the sterns at the top of the screen in some phases.
- Some fires at part death come from livingWorld's generic part-wreck VFX, not from this rig.
- The `core_dead` pit still reads slightly warm in the near-death shot.
- There is no in-game side-by-side against Core S1 or Classic S1/S2/S5. Distinctness was judged from the sheets: no other boss uses twin hulls, the blue-grey and bone-white palette, or exposed tracks.
