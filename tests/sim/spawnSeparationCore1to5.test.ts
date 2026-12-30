import { describe } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { checkCoreStages } from './spawnSeparationScan';

describe('Spawn separation invariants', () => {
  checkCoreStages(CONTENT_REGISTRY.sectorOrder.slice(0, 5));
});
