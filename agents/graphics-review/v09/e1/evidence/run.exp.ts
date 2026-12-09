// e1 wrapper: runs the m2 `bench` or `waves` harness (E1_RUN=bench|waves, same env as m2) with the e1 Shrike
// counterfactuals (`CF=shrikeFan:<variant>`, see shrikeCf.ts) layered over m2's cf.ts.
import { vi } from 'vitest';
vi.mock('@exp/cf', async (orig) => {
  const m: any = await orig();
  const { shrikeCf } = await import('@e1/shrikeCf');
  return { ...m, applyCf: (reg: any, cf: any) => shrikeCf(m.applyCf, reg, cf) };
});
await import(process.env.E1_RUN === 'waves' ? '@exp/waves.exp' : '@exp/bench.exp');
