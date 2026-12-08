id: v8s_carrier_ace_d06
layer: L3_AirUnits
anchor: 14, 14
silhouette: true
tags: enemy, air, carrier_ace, dir_06
from: v8s_carrier_ace_m02
transform: rot90cw
relight: aircraftTopLeft

# Pass 3 hand polish: d06 (diagonal toward the player) relit its whole cowl to ace_cobalt[1], a dark navy ball.
# Hand-shade the cowl as a lit dome (top-left highlight) and give it a bright yellow ring around the steel spinner.

legend:
  A = ace_cobalt[3]
  B = ace_cobalt[2]
  i = ace_cobalt[1]
  Y = marking_yellow[1]
  S = livery_ivory[4]
  s = livery_ivory[3]

patch: 15, 17
  ..BBBB....
  .BBAABB...
  .BAAABBi..
  ..BABBBiY.
  ...BBBiiY.
  ....BBYSs.
  ....YYYs..
