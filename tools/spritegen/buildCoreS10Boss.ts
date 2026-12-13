#!/usr/bin/env node
// Rebuild assets/sprites/core-s10-boss with Node's TypeScript stripping.
import { sovereign } from './units/bossS10/sovereign.ts';
import { buildPack, writePack } from './units/bossS7/pack.ts';

export const buildItems = () => buildPack(sovereign());
if (import.meta.url === `file://${process.argv[1]}`) writePack(sovereign());
