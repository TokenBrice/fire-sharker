id: v8s_player_b0
layer: L3_AirUnits
anchor: 17, 15
silhouette: true
tags: player, air, bank_0
mirrorX: true
mirrorCenter: even

# Pass 4: Refined crimson radial-engine warbird (34x30, 15 colours).
# Compact sculpted radial cowling, crisp straight-taper fighter wings with panel seams
# and steel wing cannons, tapered teardrop canopy, crisp horizontal tailplane + slender dorsal fin,
# tightened pixel clusters and clean selective outline.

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
  ................S
  ..........sSLLWWW
  ...............SL
  ..............sLW
  ..............SLW
  ..............sSL
  .............0234
  ........L....0234
  ........S...01343
  ....1222S22101333
  ..12344333YY302SL
  .123333323YY30gcC
  1233333323YY30gcC
  1233322222YY20gcg
  1222222222yy20gcg
  .111211111yy10ggg
  ..111111111110232
  .....001111110232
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

# Asymmetric right-half shadow shading & selective outline (#0b0d1a on shadow/bottom/right edges).
patch: 17, 0
  k................
  LLSSsk...........
  Ssk..............
  Ssk..............
  Ssk..............
  ssk..............
  21k..............
  21k.....S........
  210k....s........
  21001222s2110....
  S0002333YY3221k..
  g0002222YY22221k.
  g0002222YY222221k
  g0002222yy222221k
  g0001111yy111110k
  g00011111111110k.
  2100000000000kk..
  100000000kkkk....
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

# Selective shadow-side outline on bottom trailing edges of left wing & tailplane
overrides:
  0, 14 = k
  1, 15 = k
  2, 16 = kkk
  5, 17 = kkkkkkkkk
  8, 26 = k
  8, 27 = kkkkkkk
  15, 28 = k
  16, 29 = k
