id: v8s_jet_chakram_p1_b0
layer: L3_AirUnits
anchor: 16, 10
silhouette: true
tags: player, air, jet, chakram, p1, bank_b0
replaces: plane_chakram_p1_b0

# KX-6 Cobalt Glaive (wpn_chakram), bank b0 (roll 0 deg). Grid drafted by tools/pixelmask/v7-planes-jets/draft.mjs;
# hand fixes live in the patch:/overrides: blocks below and survive a redraft.

legend:
  . = transparent
  k = shared.outline
  0 = livery_red[0]
  1 = livery_red[1]
  2 = livery_red[2]
  3 = livery_red[3]
  4 = livery_red[4]
  a = ace_cobalt[0]
  b = ace_cobalt[1]
  c = ace_cobalt[2]
  d = ace_cobalt[3]
  g = glass[0]
  h = glass[1]
  i = glass[2]
  j = glass[3]
  m = dark_metal[0]
  n = dark_metal[1]
  o = dark_metal[2]
  p = dark_metal[3]
  s = steel[1]
  t = steel[2]
  u = steel[3]
  v = steel[4]
  w = livery_ivory[2]
  x = livery_ivory[3]
  y = livery_ivory[4]

grid:
  .dk...........................dk.
  .ddck.......................dddk.
  .ddcck.........42k.........dcddk.
  .ddccdck......jjggk......ddccddk.
  .2222ccddck..ijjgggk..dddcc2222k.
  .k32222cccdd4ijiggg3ddccc22222kk.
  ..32222222cc2ijiggg2cc22222222k..
  ..22222222222ijiggg12222222222k..
  ..k22223222223322211222322222kk..
  ...k2223222223dccb1122232222kk...
  ....k22322222cdccbb12223222kk....
  .....k2322222cddddb1222322kk.....
  ......k422222cddddb122232kk......
  .......3212222cddb1122232k.......
  .......121kkk3ccbb1kkk322k.......
  ......1121k..222111k..3222k......
  ......b121k..knnmmkk..322ck......
  .....bb121k...knmkk...322cck.....
  .....kb1nmk....kkk....nn2ckk.....
  ......kkkkk...........kkkkk......

overrides:
  # Polish: sunlit metallic crimson wing bevels, dark recessed wing-root vents, and crisp paired dark-metal nozzles
  4, 6 = 333
  6, 7 = 33
  10, 8 = 11
  21, 8 = 11
  9, 10 = 33
  22, 10 = 33
  13, 10 = n
  18, 10 = n
  8, 18 = nm
  23, 18 = nm
