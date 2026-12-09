id: v8s_jet_shrike_exhaust_1
layer: L3_AirUnits
anchor: 1, 0
silhouette: false
tags: player, air, jet, shrike, exhaust, frame_1

# FS-2 Cyan Shrike, one plume per nacelle (drawn twice): afterburner flicker frame 1/4, hand-authored. Anchor = the nozzle exit (row 0 sits right under the nozzle).
# Attach points per bank frame: src/render/sprites/v7PlanesJets.ts and assets/sprites/v7-planes-jets/MAPPING.md.

legend:
  . = transparent
  a = jets_cyan[0]
  b = jets_cyan[1]
  c = jets_cyan[2]
  d = jets_cyan[3]
  y = livery_ivory[4]

grid:
  .y.
  dyd
  dyd
  cdc
  bcb
  .c.
  .b.
  ...
