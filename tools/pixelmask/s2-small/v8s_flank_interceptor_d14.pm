id: v8s_flank_interceptor_d14
layer: L3_AirUnits
anchor: 14, 14
silhouette: true
tags: enemy, air, flank_interceptor, dir_14
from: v8s_flank_interceptor_d02
transform: rot270cw
relight: aircraftTopLeft

# Pass 3 selective shadow-edge reinforcement on NW diagonal (d14).
overrides:
  11, 23 = k
  12, 22 = k
  13, 21 = k
  21, 14 = k
  22, 13 = k
  23, 12 = k
