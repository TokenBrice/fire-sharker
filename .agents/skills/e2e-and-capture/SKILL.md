---
name: e2e-and-capture
description: Run Fire Sharker Playwright specs and capture rendered evidence. Use for UI, render or input changes, screenshots and visual comparisons.
---

# E2E and capture

- Run `pnpm build` first. Playwright and capture both reject a stale `dist/`.
- Set `PLAYWRIGHT_PORT` to a free port, never `4173`. Each run starts its own server. Set `PLAYWRIGHT_REUSE_SERVER=1` only to reuse one you started from this worktree.
- One spec: `PLAYWRIGHT_PORT=<free> pnpm exec playwright test tests/e2e/<spec> --project=chromium`. Smoke: `pnpm test:smoke`.
- Input latency (D-066, p95 ≤ 2.0 frames) runs alone: `--project=chromium-timing`.
- Capture: `pnpm gfx:capture -- --port <free> --label <name>`. Read its `manifest.json` for `failures` before trusting any frame.
- Compare with `pnpm gfx:metrics`, `pnpm gfx:sheet` and `pnpm gfx:compare`. Flags: [gfx README](../../../tools/gfx/README.md).
