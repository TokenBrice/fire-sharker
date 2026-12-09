# r1 — core-a (Core sectors 1-3 roster gaps)

Audit (`audit.mjs`, port 4361, `?v8art=1`): every segment 0-7 of Core S1, S2, S3 played with an invulnerable pilot,
active enemy ids logged per segment (`captures/r1-audit/audit.json`, gitignored). Every enemy id seen was already
replaced by an earlier pack except `enemy_boss_drone` (S-1 Colossus summon). The S1 decorative freight train
(`train_loco`, `train_flatcar_0/1`, Seg 5-6) was the other legacy sprite still on screen. Coverage table:
`assets/sprites/core-a/MAPPING.md`; `tests/render/coreAPack.test.ts` re-checks it against all listed packs.

Files: `before-after-3x.png` (legacy vs new, in game, 1x field upscaled 3x), `core-a-sheet-1x-4x.png` (sheet over
valley green / ballast / apron grey / sea), `core-s1-s3-start-mid-late-1x.png` (capture tool, `--query v8art=1`).
`preview.mjs` composites pack sprites over a capture with renderer shadows for look-and-fix.

## Look-and-fix rounds (drone, locomotive, tank car)

1. Drone: dark rotor wells sank into the grey boss apron and the S1 green (read as a red X only). Loco: flat boxes,
   huge flat ivory cab roof. Tank car: dull; tiny black filler dome. Every car end carried yellow chevrons (busy ring).
2. Drone: arms shortened to the duct lip, bigger amber eye, rotor wells -> pale blur discs with dark blades.
   Loco: long hood rebuilt as one rounded oxide mass (lit left, shaded right), oxide roof plate, chevrons only on the
   nose. Tank car: red-oxide filler dome ties it to the loco.
3. Loco: lit roof hatch strip on the hood crown. Drone: de-orphan pass (art-bible orphan rule). Re-checked in game
   at S1 Seg 5 (train) and S1 boss phase 2 (drones).

## Not reached / open

- Legacy sprites still visible in Core S1-3 that are outside this pack: the S1-S3 bosses (core-sN-boss packs),
  ordnance missiles/mines (bullet family), and the legacy Core terrain props.
- Finding for the s2-ground owner: the light tank's olive hull is olive-on-green on the Core S1 valley (seg 0-2);
  it reads on Classic sand but not here. Not changed (global id, owned by s2-ground).
