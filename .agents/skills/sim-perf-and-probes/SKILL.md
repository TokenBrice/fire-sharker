---
name: sim-perf-and-probes
description: Change or measure the Fire Sharker simulation safely. Use for src/sim or src/content edits, bullet-pool performance, stage metrics and balance work.
---

# Sim, performance and probes

- `src/sim` and `src/content` are integer-only and deterministic. Use the helpers in `src/sim/math/fixed.ts` and the seeded RNG. `pnpm check:boundaries` enforces the import law.
- Scan enemy bullets with `nextLiveBullet(pool, from)` from `src/sim/state/pools.ts`, never every slot. Shared pool predicates live in `src/sim/state/poolQueries.ts`.
- Change bullet liveness only through `b.active` or `freeSlot`.
- Stage metrics: `node scripts/sim-probe.mjs --stage classic_s1 --seeds 7,8`. Call it directly when piping JSONL, because pnpm prints a banner. `--list` shows valid ids.
- Balance changes (D-078) need `pnpm balance:sweep` and `HUMAN_BALANCE_GATES=1 pnpm exec vitest run tests/sim/humanBalance.test.ts tests/sim/humanBalanceCore.test.ts`. Compare boss builds with `pnpm balance:probe`.
- Arguments: [verification.md](../../../docs/verification.md#probes-visuals-and-freezes).
