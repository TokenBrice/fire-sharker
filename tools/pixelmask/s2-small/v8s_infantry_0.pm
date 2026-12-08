id: v8s_infantry_0
layer: L2_GroundUnits
anchor: 4, 5
silhouette: true
tags: enemy, ground, infantry, frame_0
replaces: enemy_infantry

# Pass 2: Individual 6x8 human soldier trooper (stride frame 0, replaces enemy_infantry).
# High-contrast field-blue/slate tunic (navy_hull) + warm skin face + sunlit olive helmet + dark boots + bright steel rifle!
# Pops cleanly off grass, forest, sand, sea, AND grey tarmac at 1x!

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
  ..bd.s..
  .dk.dk..
  .k......
  ........
