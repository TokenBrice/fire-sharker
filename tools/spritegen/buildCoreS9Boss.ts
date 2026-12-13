#!/usr/bin/env node
// Rebuild assets/sprites/core-s9-boss with Node's TypeScript stripping.
import { monolith } from './units/bossS9/monolith.ts';
import { buildPack, writePack } from './units/bossS7/pack.ts';

export const buildItems = () => buildPack(monolith());
if (import.meta.url === `file://${process.argv[1]}`) writePack(monolith());
