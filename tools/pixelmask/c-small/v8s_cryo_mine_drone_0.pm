id: v8s_cryo_mine_drone_0
layer: L3_AirUnits
anchor: 10, 10
silhouette: true
tags: enemy, air, cryo_mine_drone, pulse_0
replaces: enemy_cryo_mine_drone
from: v8s_cryo_mine_drone_m00
transform: none
relight: aircraftTopLeft

# u4 lamp pulse frame 0 of 4 (dim -> warm -> flare -> warm); loop at 8 ticks per frame.

legend:
  a = core_amber[0]
  b = core_amber[1]
  c = core_amber[2]
  d = core_amber[3]
  e = core_amber[4]
  w = glass[3]

patch: 7, 7
  ......
  ..aa..
  .abba.
  .abba.
  ..aa..
  ......

# f1: cyan-white specular crescent on the upper-left of the dark gunmetal sphere
patch: 6, 5
  ..w.
  .w..
  w...
  w...
