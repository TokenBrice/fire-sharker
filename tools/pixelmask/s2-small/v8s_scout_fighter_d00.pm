id: v8s_scout_fighter_d00
layer: L3_AirUnits
anchor: 13, 13
silhouette: true
tags: enemy, air, scout_fighter, dir_00
mirrorX: true
mirrorCenter: even

# Pass 4: Final polished WWII/Toaplan olive-drab light fighter (26x26, 26px wingspan, nose UP / d00).
# Clean angular clipped wings, bold yellow outboard recognition bars, crisp wing-root shadow crease,
# compact brushed-steel inline cowling & nose spinner, teardrop sky-glass canopy, sharp 10px T-tail.

legend:
  . = transparent
  k = shared.outline
  0 = scout_amber[0]
  1 = scout_amber[1]
  2 = scout_amber[2]
  3 = scout_amber[3]
  4 = scout_amber[4]
  s = steel[1]
  S = steel[2]
  L = steel[3]
  W = steel[4]
  g = glass[0]
  c = glass[2]
  C = glass[3]
  y = livery_red[2]
  Y = livery_red[3]

grid:
  .............
  ............L
  ...........SL
  ..........sLW
  ..........023
  ..........024
  .........0234
  .122222210234
  123444432023L
  12YY333320gcC
  12YY332220gcC
  11yy222110gcg
  .111111100ggg
  ....001100232
  ..........023
  ..........023
  ..........023
  ..........023
  .........0123
  ........12223
  .......123333
  .......012223
  .......001122
  ...........12
  ............0
  .............

patch: 13, 0
  .............
  Wk...........
  Ssk..........
  Ssk..........
  21k..........
  21k..........
  210k.........
  21012222210k.
  S10233322210k
  g0022222Yy21k
  g0022222Yy21k
  g0011111yy10k
  g0000111110k.
  1000000kk....
  10k..........
  10k..........
  10k..........
  10k..........
  10k..........
  11221k.......
  222221k......
  111110k......
  10kkkk.......
  0k...........
  k............
  .............

overrides:
  0, 11 = k
  1, 12 = kkkkkkk
  4, 13 = kkkkkk
  7, 21 = k
  7, 22 = kkkkk
  11, 23 = k
  12, 24 = k
