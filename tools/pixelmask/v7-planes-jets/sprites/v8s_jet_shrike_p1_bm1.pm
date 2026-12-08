id: v8s_jet_shrike_p1_bm1
layer: L3_AirUnits
anchor: 18, 13
silhouette: true
tags: player, air, jet, shrike, p1, bank_bm1
replaces: plane_spread_p1_bm1

# FS-2 Cyan Shrike (wpn_spread), bank bm1 (roll -19 deg). Grid drafted by tools/pixelmask/v7-planes-jets/draft.mjs;
# hand fixes live in the patch:/overrides: blocks below and survive a redraft.

legend:
  . = transparent
  k = shared.outline
  0 = livery_red[0]
  1 = livery_red[1]
  2 = livery_red[2]
  3 = livery_red[3]
  4 = livery_red[4]
  a = jets_cyan[0]
  b = jets_cyan[1]
  c = jets_cyan[2]
  d = jets_cyan[3]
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
  .................2k..................
  ................42k..................
  ................421k.................
  ................421k.................
  ...............ijg1k.................
  ...............ijggk.................
  ...............ijggk.................
  ...............iigg1k................
  .............tgiggg1ktnk.............
  .............43iggg1432k.............
  ............43333211333k.............
  ...........43333321133344k...........
  ..........4d33333211333dd4k..........
  ........4ddc333222113333dd44k........
  .......4dcc33332221133333cdd44k......
  ......4dc333333222113333333cd44k.....
  .....4dc333333322211333333333dd44k...
  ....4dc33333333222113333333333cdd4dk.
  ...dd333333323322212333333333333cddck
  ..dc33333332122222112222233333333cdck
  ..cc322222211222221k32112222222233cck
  ..kb222kkk111222221k3211kkkkk22222bbk
  ...kkkkk..111221221k3211k....kkkkkkkk
  .........b111221221k32c1k............
  .........b111121211k32ckk............
  .........b111nnkkkkktnck.............
  .........kkkkkkk....kkkk.............

overrides:
  # r4: both tailpipes read as one lit-left dark-metal pair (the draft lit them unevenly)
  13, 25 = nm
  20, 25 = nm
