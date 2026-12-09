id: v8s_jet_lancer_exhaust_1
layer: L3_AirUnits
anchor: 1, 0
silhouette: false
tags: player, air, jet, lancer, exhaust, frame_1

# PL-7 Prism Lancer, one plume per nozzle (drawn twice): afterburner flicker frame 1/4, hand-authored. Anchor = the nozzle exit (row 0 sits right under the nozzle).
# Attach points per bank frame: src/render/sprites/v7PlanesJets.ts and assets/sprites/v7-planes-jets/MAPPING.md.

legend:
  . = transparent
  a = jets_emerald[0]
  b = jets_emerald[1]
  c = jets_emerald[2]
  d = jets_emerald[3]
  y = livery_ivory[4]

grid:
  .y.
  dyd
  cdc
  bdb
  .c.
  .b.
  ...
