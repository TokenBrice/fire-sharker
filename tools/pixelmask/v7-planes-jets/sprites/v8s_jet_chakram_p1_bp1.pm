id: v8s_jet_chakram_p1_bp1
layer: L3_AirUnits
anchor: 16, 10
silhouette: true
tags: player, air, jet, chakram, p1, bank_bp1
replaces: plane_chakram_p1_bp1

# KX-6 Cobalt Glaive (wpn_chakram), bank bp1 (roll 19 deg). Grid drafted by tools/pixelmask/v7-planes-jets/draft.mjs;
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
  .dk..............................
  .ddck......................dddk..
  dddcdck.........42k.......dcdck..
  kddbccdck......jjggk....ddccddk..
  .d122bccdck...4jjggk..ddcc222kk..
  .k222222ccddd32jiggg3dcc22221k...
  ..12222222bb223jiggg1c2222221k...
  ..k12222222222ijiggg12222221kk...
  ...k122222222233222111222221k....
  ....k2222122223dccbb1122221kk....
  .....1122122223dccbb112211kk.....
  .....k122122222cdddb112211k......
  ......k42112222cdddb11221kk......
  .......42111112ccdb111221k.......
  .......4111kkk3ccbb1kk422k.......
  .......3111k..22211kk.4222k......
  .......b111k..knnmmk..4222ck.....
  .......b11kk...knmkk..3222ck.....
  .......nmmk.....kkk...nn22ck.....
  .......kkkk...........kkkkkk.....

overrides:
  # Polish: metallic wing bevels and crisp paired dark-metal nozzles
  4, 6 = 333
  8, 18 = nm
  23, 18 = nm
