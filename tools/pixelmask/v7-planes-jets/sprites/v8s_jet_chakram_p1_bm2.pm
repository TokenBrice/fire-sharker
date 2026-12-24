id: v8s_jet_chakram_p1_bm2
layer: L3_AirUnits
anchor: 16, 10
silhouette: true
tags: player, air, jet, chakram, p1, bank_bm2
replaces: plane_chakram_p1_bm2

# KX-6 Cobalt Glaive (wpn_chakram), bank bm2 (roll -38 deg). Grid drafted by tools/pixelmask/v7-planes-jets/draft.mjs;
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
  .....dk.....................dk...
  .....ddk..................dddk...
  .....dddk.....41k........dddddk..
  .....ddddk...ji2k.....dddddddkk..
  .....33dddk.ijgg1k..dddd3332dk...
  .....2333dddijgg14dddd333332kk...
  .....k4333d3ijgg133c33333322k....
  ......33333gijgg12333333332kk....
  ......23333333221233333332kk.....
  ......k33333cdc21233333322k......
  .......22333cdc2123333222kk......
  .......k2333ddc2123333t2kk.......
  ........k423ddc212322321k........
  ........2322cdc212222221k........
  ........221kccc11kkk3221k........
  .......2121kk3211k..3221k........
  ......b1121k.nnmmk..3111k........
  ......b1121k.knmkk..2111k........
  ......b11nmk..kkk...knmmk........
  ......kkkkkk.........kkkk........

overrides:
  # Polish: metallic wing bevels and crisp paired dark-metal nozzles
  9, 18 = nm
  21, 18 = nm
