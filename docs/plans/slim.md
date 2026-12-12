# Slim portrait flight

Approved for implementation and release from 83de5f0. One local integration on balance-v5. The lead owns UI, renderer, app wiring, tests and documentation. No delegated changes.

- Use Slim for single-grip portrait touch flight. Reserve a short instrument rail or the real top inset, whichever is taller. Float the controls and let a held steering contact cross them without activating them.
- Map the shared 270 × 360 flight to the available portrait height, about 270 × 604 on the reference phone. Preserve simulation, hit geometry, save and replay identity and online synchronization. Preserve the native desktop presentation, wide touch wings and local co-op.
- Test action clearance, explicit cutouts, orientation changes, overlay visibility, pointer capture, co-op and the existing campaign suites. Validate a production build in Chromium, run verify:fast and verify:v1 and fast-forward main only after the exact head passes. Confirm Pages deployment.
