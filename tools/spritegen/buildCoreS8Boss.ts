#!/usr/bin/env node
// Rebuild assets/sprites/core-s8-boss with Node's TypeScript stripping.
import { kraken } from './units/bossS8/kraken.ts';
import { buildPack, writePack } from './units/bossS7/pack.ts';

export const buildItems = () => buildPack(kraken());
if (import.meta.url === `file://${process.argv[1]}`) writePack(kraken());
