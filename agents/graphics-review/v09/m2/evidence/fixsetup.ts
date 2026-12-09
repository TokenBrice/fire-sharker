// setupFiles hook for vitest.fixsuite.config.ts: with SEEKER_FIX=2 every repo test runs against the generated
// seeker.ghostfix.ts (bare-tier steering keeps true speed in the live homing step AND the boss-calibration ghost).
import { vi } from 'vitest';
vi.mock('@sim/systems/weapons/seeker', async (orig) => (process.env.SEEKER_FIX === '2' ? await import('@exp/seeker.ghostfix') : await orig()));
