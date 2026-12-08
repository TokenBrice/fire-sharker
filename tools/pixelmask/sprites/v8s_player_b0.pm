id: v8s_player_b0
layer: L3_AirUnits
anchor: 17, 15
silhouette: true
tags: player, air, bank_0
mirrorX: true
mirrorCenter: even

# Stage 2 Polish Pass 2: Tighter radial cowling (y=1..4), crisp tapered-square warbird wingtips,
# clean flush leading-edge gun ports, distinct flap/aileron seam, and top-left light restraint on right yellow band.

legend:
  . = transparent
  k = shared.outline
  0 = livery_red[0]
  1 = livery_red[1]
  2 = livery_red[2]
  3 = livery_red[3]
  4 = livery_red[4]
  s = steel[1]
  S = steel[2]
  L = steel[3]
  W = steel[4]
  g = glass[0]
  c = glass[2]
  C = glass[3]
  y = marking_yellow[0]
  Y = marking_yellow[1]

grid:
  .................
  ................L
  ...............SL
  ..............sLW
  ..............034
  ..............024
  .............0234
  .............0234
  ............01343
  ..122222L22101333
  .1234444S3YY3023L
  1233333323YY30gcC
  1233333323YY30gcC
  1223322222YY20gcg
  1122211111yy20gcg
  .111111111yy10ggg
  ...11111111110232
  ......00111110232
  .............0232
  ..............022
  ..............023
  ..............023
  ..............023
  .............0123
  .........12221123
  ........123332223
  ........012222223
  ........001111023
  ...............12
  ................0

patch: 17, 0
  .................
  Wk...............
  Ssk..............
  Ssk..............
  21k..............
  21k..............
  21k..............
  21k..............
  210k.............
  21001222s221100..
  S0002333Yy32221k.
  g0002222Yy222221k
  g0002222Yy222221k
  g0002222yy222221k
  g0001111yy111110k
  g00011111111110k.
  210000000000kk...
  10000000kkkk.....
  10k..............
  10k..............
  10k..............
  10k..............
  10k..............
  10k..............
  1112210k.........
  12222210k........
  11111100k........
  100kkkkkk........
  0k...............
  k................

overrides:
  0, 14 = k
  1, 15 = k
  3, 16 = kkk
  6, 17 = kkkkkkkk
  8, 26 = k
  8, 27 = kkkkkkk
  15, 28 = k
  16, 29 = k
