id: v8s_jet_shrike_p1_b0
layer: L3_AirUnits
anchor: 18, 13
silhouette: true
tags: player, air, jet, shrike, p1, bank_b0
replaces: plane_spread_p1_b0

# FS-2 Cyan Shrike (wpn_spread), bank b0 (roll 0 deg). Grid drafted by tools/pixelmask/v7-planes-jets/draft.mjs;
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
  .....................................
  .................42k.................
  .................42k.................
  ................4421k................
  ................ijggk................
  ................ijggk................
  ................ijggk................
  ................ijggk................
  .............tngiggggtnk.............
  ............4322iggg1221k............
  ............422233211222k............
  ...........43222332112233k...........
  .........44c222233211222c43k.........
  ........4ccc222222211222ccc3k........
  ......44cc2222222221122222cc43k......
  .....4ccc222222222211222222ccc3k.....
  ...44cc2222222222221122222222cc43k...
  ..4ccc222222222222211222222222ccc3k..
  .dcc2222222222222221122222222222ccck.
  dcc222222222211222211222222222222ccck
  dc22222222221111222112222222222222cbk
  cb2222kkkkkk111122212322kkkkkk2222bbk
  kkkkkkk....11111222123222k....kkkkkkk
  ..........bb111122112222cck..........
  ..........bb1111k21k2222cck..........
  ..........kb1mmkkkkkktn2ckk..........
  ...........kkkkk.....kkkkk...........

overrides:
  # r4: both tailpipes read as one lit-left dark-metal pair (the draft lit them unevenly)
  13, 25 = nm
  21, 25 = nm
