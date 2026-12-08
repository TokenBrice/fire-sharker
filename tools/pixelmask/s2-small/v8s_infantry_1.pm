id: v8s_infantry_1
layer: L2_GroundUnits
anchor: 4, 5
silhouette: true
tags: enemy, ground, infantry, frame_1
replaces: enemy_infantry_1

# Pass 2: Individual 6x8 human soldier trooper (stride frame 1, replaces enemy_infantry_1).
# High-contrast field-blue tunic + sunlit olive helmet + warm skin face + alternating stride & rifle.

legend:
  . = transparent
  k = shared.outline
  h = olive[1]
  H = olive[3]
  L = olive[4]
  f = livery_ochre[4]
  F = livery_ochre[3]
  u = navy_hull[1]
  U = navy_hull[3]
  b = navy_hull[0]
  d = dark_metal[1]
  s = steel[2]
  S = steel[4]

grid:
  ........
  ..LHh...
  .LHhhk..
  ..fFbk..
  .UUuuS..
  .UuuuSk.
  ..db.sk.
  ..dk.dk.
  .....k..
  ........
