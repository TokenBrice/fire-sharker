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

# f1 (review n1 #2): the frost-white sphere vanished on Stage 9 snow; the body is now dark gunmetal (B) with steel
# spikes and frost tips, so it reads as a dark mine on snow and keeps a lit top-left rim on the dark fjord water.
# The cyan-white specular crescent is a patch in each pulse frame.

legend:
  . = transparent
  G = steel[2]
  I = cryo_ice[2]
  B = crane_gunmetal[2]
  s = steel[2]
  A = core_amber[2]

grid:
  .........I
  .........I
  .........G
  ...I.....G
  ....GG..BB
  ....GGBBBB
  ......BBBB
  .....BBBBs
  .....BBBsA
  IIGGGBBsAA
  IIGGGBBsAA
  .....BBBsA
  .....BBBBs
  ......BBBB
  ....GGBBBB
  ....GG..BB
  ...I.....G
  .........G
  .........I
  .........I
