id: v8s_jet_chakram_p1_bm1
layer: L3_AirUnits
anchor: 16, 10
silhouette: true
tags: player, air, jet, chakram, p1, bank_bm1
replaces: plane_chakram_p1_bm1

# KX-6 Cobalt Glaive (wpn_chakram), bank bm1 (roll -19 deg). Grid drafted by tools/pixelmask/v7-planes-jets/draft.mjs;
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
  ..............................dk.
  ..dddk......................dddk.
  ..ddddk.......42k.........ddddddk
  ..ddcdddk....ijggk......ddddcddkk
  ..k333ddddk..ijgg1k...ddddc332dk.
  ...33333ddd4gjjgg14ddddd333332kk.
  ...2233333d3gjjgg123dc33333322k..
  ...k33333333gjiggg23333333322kk..
  ....223333332332212333333332kk...
  ....k2232233cdccb1233332332kk....
  .....k332233cdccb1133332222k.....
  ......222233cdddb113333222kk.....
  ......k42223cdddb12332321kk......
  .......322222cdbb11222321k.......
  .......121kk2ccbb1kkk3321k.......
  ......1121k.k32211k..3321k.......
  .....b1121k..nnnmkk..232ck.......
  .....b1121k..knmkk...k32ck.......
  .....b11nmk...kkk.....nnmk.......
  .....kkkkkk...........kkkk.......

overrides:
  # Polish: metallic wing bevels and crisp paired dark-metal nozzles
  5, 6 = 433
  8, 18 = nm
  23, 18 = nm
