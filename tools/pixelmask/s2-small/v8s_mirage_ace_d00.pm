id: v8s_mirage_ace_d00
layer: L3_AirUnits
anchor: 14, 14
silhouette: true
tags: enemy, air, mirage_ace, dir_00
mirrorX: true
mirrorCenter: even

# Pass 2: Elite Mirage Ace cranked-delta + forward-canard jet (28x28, 28px span, nose UP / d00).
# Bold fiery-orange ace wing chevrons, pearl-ivory fuselage, crisp dark-metal spine & twin nozzles.

legend:
  . = transparent
  k = shared.outline
  0 = livery_ivory[0]
  1 = livery_ivory[1]
  2 = livery_ivory[2]
  3 = livery_ivory[3]
  4 = livery_ivory[4]
  d = dark_metal[1]
  D = dark_metal[2]
  o = livery_orange[1]
  O = livery_orange[2]
  A = livery_orange[3]
  g = glass[0]
  c = glass[2]
  C = glass[3]

grid:
  ..............
  .............3
  ............24
  ............24
  ...........134
  ..........1234
  ........122344
  .......1343234
  ........01223D
  ...........13D
  ..........12cC
  .........123cC
  ........1233cC
  .......12343cg
  ......12AA33cg
  .....12AA332gg
  ....12OO33221D
  ...12OO332211D
  ..12oo3322112D
  .123332221123D
  1234322211234D
  122222111023dD
  .11111110012dd
  ..0000000001dd
  ..........00dD
  ...........0dd
  ..............
  ..............

patch: 14, 0
  ..............
  2k............
  31k...........
  31k...........
  32k...........
  221k..........
  32110k........
  22210k........
  d210k.........
  d10k..........
  g10k..........
  g210k.........
  g2210k........
  g22210k.......
  g22OO10k......
  g12OO210k.....
  d112oo210k....
  d1122oo210k...
  d11122oo210k..
  d2111222210k..
  d2211122210k..
  dd210111110k..
  dd10000000k...
  dd000000kk....
  dk............
  dk............
  ..............
  ..............

overrides:
  7, 8 = kkkk
  0, 21 = k
  1, 22 = k
  2, 23 = kkkkkkkkk
  10, 24 = kk
  11, 25 = kkkk
  14, 24 = kk
  14, 25 = kk
