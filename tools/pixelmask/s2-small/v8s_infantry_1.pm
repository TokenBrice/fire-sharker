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
  h = armor_khaki[1]
  H = armor_khaki[3]
  L = armor_khaki[4]
  f = livery_ochre[4]
  F = livery_ochre[3]
  u = naval_steel[1]
  U = naval_steel[3]
  b = naval_steel[0]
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
