id: v8s_tank_light_hull
layer: L2_GroundUnits
anchor: 13, 15
silhouette: true
tags: enemy, ground, tank_light, hull
mirrorX: true
mirrorCenter: even

# Final (PILOT_IDS.md aligned): Monolithic chunky arcade light tank hull facing DOWN (+y, 26x30, 13 colours).
# Rear louvered engine deck at top (y=2..8), circular turret ring socket centered at (13, 13) = anchor+(0,-2),
# sloped front glacis with driver visor & right-fender yellow ID mark facing DOWN (y=20..27),
# integrated armored mudguards over wide tracks, consistent top-left key light & selective shadow outline.

legend:
  . = transparent
  k = shared.outline
  o = armor_khaki[0]
  O = armor_khaki[1]
  g = armor_khaki[2]
  G = armor_khaki[3]
  h = armor_khaki[4]
  d = dark_metal[0]
  D = dark_metal[1]
  m = dark_metal[2]
  M = dark_metal[3]
  s = steel[1]
  S = steel[2]
  L = steel[3]
  y = marking_yellow[0]
  Y = marking_yellow[1]

grid:
  .DMMm........
  DMMMm.sSLoOOo
  oGGGGOGGGgggg
  OGhhGOGGggggg
  DmDDmOGgDDmDD
  DMMMmOGgmMMMm
  DmDDmOGgDDmDD
  DMMMmOGgmMMMm
  DmDDmOGgDDmDD
  DMMMmOGggooOO
  DmDDmOGgoDDdd
  DMMMmOGgoDddd
  DMMMmOGgoDddd
  DmDDmOGgoDddd
  DMMMmOGgoDddd
  DMMMmOGgoDddd
  DmDDmOGgoDddd
  DMMMmOGgoDDdd
  DMMMmOGggooOO
  DmDDmOGgggggg
  DMMMmOGgggggg
  DMMMmOGgggggg
  DmDDmOGgggggg
  OGGGgOGgggggg
  OGhhGOGGggggg
  oGGGGOGGGgggg
  DMMMmOGGGgggO
  DmDDmoOGGGggO
  DMMMm..sL....
  .DDDd........

# Asymmetric front-left driver visor & glacis highlight on lower glacis (facing down)
patch: 5, 22
  OGhGGgg.
  OGddGgg.
  OGDDGgg.

# Asymmetric right-half shadow shading & selective outline (#0b0d1a on right/bottom edges)
patch: 13, 0
  ........mDDk.
  ooosSo..mDDDk
  gggOOOGGOOOOk
  gggOOOGgOOoOk
  DDmDOOGgmDDDk
  MMMmOOGgmDmDk
  DDmDOOGgmDDDk
  MMMmOOGgmDDDk
  DDmDOOGgmDmDk
  OOooOOGgmDDDk
  ddDDoOGgmDmDk
  dddDoOGgmDDDk
  dddDoOGgmDDDk
  dddDoOGgmDmDk
  dddDoOGgmDDDk
  dddDoOGgmDDDk
  dddDoOGgmDmDk
  ddDDoOGgmDDDk
  OOooOOGgmDDDk
  gggOOOGgmDmDk
  gggOOOGgmDDDk
  gggOOOGgmDDDk
  gggOOOGgmDmDk
  ggYYOOGgOOoOk
  gggOOOGgOOoOk
  gggOOOGGOOOOk
  ggggOo..mDmDk
  gOOOOo..mDDDk
  ....Ls..mDDDk
  ........kkkk.

# Selective bottom shadow outline on left track & front bow bumper
overrides:
  1, 29 = kkkk
  6, 27 = kkkkkkk
  13, 27 = kkkkkkk
