id: v8s_gunboat_hull
layer: L2_GroundUnits
anchor: 11, 22
silhouette: true
tags: enemy, naval, gunboat, hull
mirrorX: true
mirrorCenter: even

# Final (PILOT_IDS.md aligned): Armored patrol gunboat facing DOWN (+y, 22x44, 15 colours).
# Flat transom stern (y=0..4), tiered armored bridgehouse + red-banded funnel (y=6..19),
# midship hatches & bollards (y=20..24), circular bow turret barbette centered at (11,31) = anchor+(0,9),
# sharp tapered battleship bow (y=36..43), full-width selective #0b0d1a shadow outline.

legend:
  . = transparent
  k = shared.outline
  n = naval_deck[0]
  N = naval_deck[1]
  b = naval_deck[2]
  B = naval_deck[3]
  I = naval_deck[4]
  s = naval_steel[1]
  S = naval_steel[2]
  L = naval_steel[3]
  W = naval_steel[4]
  d = dark_metal[0]
  D = dark_metal[1]
  g = glass[0]
  c = glass[2]
  R = livery_red[2]

grid:
  ...nBBBBBBB
  ..nBIIBBBBB
  .nBIbbDbbBB
  .nBIbbSbbBB
  nBIbbbbbbbb
  nBIbnnnnnnn
  nBIbnBIIBBB
  nBIbnBIWLLL
  nBIbnBIWddd
  nBIbnBIWddD
  nBIbnBIIRRR
  nBIbnBIISSS
  nBIbnBIWLLL
  nBIbnBIcggL
  nBIbnBIcggL
  nBIbnBIccgL
  nBIbnBIILLL
  nBIbnBBBBBB
  nBIbnnnnnnn
  nBIbbbbbbbb
  nBIbbLSbSSS
  nBIbbDSbLbb
  nBIbbbbbbbb
  nBIbbSSbbbb
  nBIbbbbbbbb
  nBIbbbbnnNN
  nBIbbbnNSSS
  nBIbbnNSdDD
  nBIbbnNSddd
  nBIbbnNSddd
  nBIbbnNSddd
  nBIbbnNSddd
  nBIbbnNSddd
  .nBIbnNSddd
  .nBIbnNSdDD
  ..nBInNSSSS
  ..nBIbbnnNN
  ...nBIbLbbb
  ....nBIbLBb
  .....nBIbLb
  ......nBILS
  .......nBIL
  ........nBI
  .........nB

# Exact 11-column right-half shadow shading with selective #0b0d1a outline on outer right/bow wall
patch: 11, 0
  BBBBbbnk...
  BBBBbbNNk..
  BBbDbbNNNk.
  BBbSbbNNNk.
  bbbbbbbNNNk
  nnnnnnnbNNk
  BBBBbNbbNNk
  LLLSbNbbNNk
  dddsbNbbNNk
  DddsbNbbNNk
  RRRsbNbbNNk
  SSssbNbbNNk
  LLssbNbbNNk
  gggsbNbbNNk
  gggsbNbbNNk
  gggsbNbbNNk
  LLssbNbbNNk
  BBssbNbbNNk
  nnnnnnnbNNk
  bbbbbbbNNNk
  SSSbSsbNNNk
  bbbbDSbNNNk
  bbbbbbbNNNk
  bbbbSSbNNNk
  bbbbbbbNNNk
  NNnnbbbNNNk
  SSSNnbbNNNk
  DDsNnbbNNNk
  ddsNnbbNNNk
  ddsNnbbNNNk
  ddsNnbbNNNk
  ddsNnbbNNNk
  ddsNnbbNNNk
  ddsNnbNNNk.
  DDsNnbNNNk.
  SSSSnbbNNk.
  NNnnbbbNNk.
  bbbLbbNk...
  bbLbbNk....
  bLbbNk.....
  SbbNk......
  bbNk.......
  bNk........
  kk.........

# Selective shadow-side outline on bottom-left bow waterline
overrides:
  1, 34 = k
  2, 36 = k
  3, 37 = k
  4, 38 = k
  5, 39 = k
  6, 40 = k
  7, 41 = k
  8, 42 = k
  9, 43 = kk
