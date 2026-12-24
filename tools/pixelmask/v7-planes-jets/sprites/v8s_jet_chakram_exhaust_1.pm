id: v8s_jet_chakram_exhaust_1
layer: L3_AirUnits
anchor: 1, 0
silhouette: false
tags: player, air, jet, chakram, exhaust, frame_1

# KX-6 Cobalt Glaive, one plume per nacelle (drawn twice): afterburner flicker frame 1/4, hand-authored. Anchor = the nozzle exit (row 0 sits right under the nozzle).
# Attach points per bank frame: src/render/sprites/v7PlanesJets.ts and assets/sprites/v7-planes-jets/MAPPING.md.

legend:
  . = transparent
  a = ace_cobalt[1]
  b = ace_cobalt[2]
  c = ace_cobalt[3]
  d = ace_cobalt[4]
  y = livery_ivory[4]

grid:
  .y.
  dyd
  dyd
  cdc
  bcb
  .b.
  .a.
  ...
