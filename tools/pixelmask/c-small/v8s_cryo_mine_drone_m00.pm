id: v8s_cryo_mine_drone_m00
layer: L3_AirUnits
anchor: 10, 10
silhouette: true
tags: mask
mirrorX: true
mirrorCenter: even

# u4 cryo mine drone: flat-material authoring mask (hand-drawn, 4-fold symmetric). Frost-white sphere, four long
# dark gunmetal cardinal spikes and four short diagonal ones with frost-white tips, steel lamp ring around an amber warning lamp.
# The legacy mine drone does not turn to face its velocity, so it gets a 4-frame lamp pulse (_0.._3), not dNN frames.

legend:
  . = transparent
  G = crane_gunmetal[2]
  I = cryo_ice[2]
  s = steel[2]
  A = core_amber[2]

grid:
  .........I
  .........I
  .........G
  ...I.....G
  ....GG..II
  ....GGIIII
  ......IIII
  .....IIIIs
  .....IIIsA
  IIGGGIIsAA
  IIGGGIIsAA
  .....IIIsA
  .....IIIIs
  ......IIII
  ....GGIIII
  ....GG..II
  ...I.....G
  .........G
  .........I
  .........I
