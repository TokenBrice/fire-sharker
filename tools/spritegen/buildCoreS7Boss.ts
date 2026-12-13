#!/usr/bin/env node
// Rebuild assets/sprites/core-s7-boss with Node's TypeScript stripping.
import { behemoth } from './units/bossS7/behemoth.ts';
import { buildPack, writePack } from './units/bossS7/pack.ts';

export const buildItems = () => buildPack(behemoth());
if (import.meta.url === `file://${process.argv[1]}`) writePack(behemoth());
