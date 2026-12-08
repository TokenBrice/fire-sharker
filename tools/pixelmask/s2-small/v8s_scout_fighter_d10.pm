id: v8s_scout_fighter_d10
layer: L3_AirUnits
anchor: 13, 13
silhouette: true
tags: enemy, air, scout_fighter, dir_10
from: v8s_scout_fighter_d02
transform: rot180
relight: aircraftTopLeft

# Pass 4b: Clean selective shadow-side outline along true SW trailing edges of lower wing & tail.
overrides:
  24, 7 = k
  14, 17 = k
  15, 18 = k
  16, 19 = k
  17, 20 = k
  18, 21 = k
  19, 22 = k
  2, 13 = k
  3, 22 = k
