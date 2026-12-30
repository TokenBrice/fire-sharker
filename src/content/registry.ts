// Fire Sharker v0.1 — canonical content registry and deterministic FNV-1a contentHash.
//
// Zero external imports, zero Math.* calls, zero DOM globals.
import { BOSSES } from './bosses';
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from './classic';
import { DOCTRINE_KITS } from './doctrineKits';
import { ARCADE_PURE_BOSS_HP_BPS, CLASSIC_REFIT_SCHEDULE, CORE_REFIT_SCHEDULE, PAR_BUILD_BY_SECTOR } from './draftSchedule';
import { ENEMIES, ORDNANCE } from './enemies';
import { BUILTIN_FLIGHT_PATHS } from './flightPaths';
import { SECTOR_1 } from './sectors/sector1';
import { SECTOR_2 } from './sectors/sector2';
import { SECTOR_3 } from './sectors/sector3';
import { SECTOR_4 } from './sectors/sector4';
import { SECTOR_5 } from './sectors/sector5';
import { SECTOR_6 } from './sectors/sector6';
import { SECTOR_7 } from './sectors/sector7';
import { SECTOR_8 } from './sectors/sector8';
import { SECTOR_9 } from './sectors/sector9';
import { SECTOR_10 } from './sectors/sector10';
import { SYSTEM_MODULES, SYSTEM_MODULE_PARAMS } from './systemModules';
import { THREAT_RANKS } from './threatRanks';
import { TROPHY_BOONS } from './trophyBoons';
import type { ContentRegistry, DraftScheduleTables, SectorId } from './types';
import { WEAPONS } from './weapons';
import { CHASSIS_RULE_PARAMS, WEAPON_PLANES } from './weaponPlanes';
import { WEAPON_UPGRADES } from './weaponUpgrades';

const FNV_OFFSET_BASIS = 0x811c_9dc5;

function fnvMixByte(h: number, byte: number): number {
  const x = (h ^ (byte & 0xff)) >>> 0;
  // Exact 32-bit FNV prime (0x01000193 = 16777619) via shifts/adds (no Math.imul).
  return (x + ((x << 1) >>> 0) + ((x << 4) >>> 0) + ((x << 7) >>> 0) + ((x << 8) >>> 0) + ((x << 24) >>> 0)) >>> 0;
}

function fnvMixString(h: number, s: string): number {
  let out = fnvMixByte(h, 0x53); // 'S' tag
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out = fnvMixByte(out, c & 0xff);
    if (c > 0xff) out = fnvMixByte(out, (c >>> 8) & 0xff);
  }
  return fnvMixByte(out, 0x00);
}

/**
 * Mixes a 32-bit integer (signed, or unsigned such as a hash or full bitmask). Anything `n | 0` would truncate throws:
 * a coerced value could change the sim without moving the hash.
 */
function fnvMixInt(h: number, n: number, path: string): number {
  const v = n | 0;
  if (v !== n && n >>> 0 !== n) throw new Error(`CONTENT_HASH: ${path} is not a 32-bit integer (${String(n)})`);
  let out = fnvMixByte(h, 0x49); // 'I' tag
  out = fnvMixByte(out, v & 0xff);
  out = fnvMixByte(out, (v >>> 8) & 0xff);
  out = fnvMixByte(out, (v >>> 16) & 0xff);
  return fnvMixByte(out, (v >>> 24) & 0xff);
}

function hashValue(h: number, value: unknown, path: string): number {
  if (value === null) return fnvMixByte(h, 0x4e);
  if (value === undefined) return fnvMixByte(h, 0x55);
  if (typeof value === 'boolean') return fnvMixByte(h, value ? 0x54 : 0x46);
  if (typeof value === 'number') return fnvMixInt(h, value, path);
  if (typeof value === 'string') return fnvMixString(h, value);
  if (Array.isArray(value)) {
    let out = fnvMixByte(h, 0x41);
    out = fnvMixInt(out, value.length, path);
    for (let i = 0; i < value.length; i++) {
      out = hashValue(out, value[i], `${path}[${i}]`);
    }
    return out;
  }
  if (value instanceof Uint8Array) {
    let out = fnvMixByte(h, 0x42); // 'B' tag
    out = fnvMixInt(out, value.length, path);
    for (let i = 0; i < value.length; i++) {
      out = fnvMixByte(out, value[i]!);
    }
    return out;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    let out = fnvMixByte(h, 0x4f);
    out = fnvMixInt(out, keys.length, path);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      out = fnvMixString(out, k);
      out = hashValue(out, obj[k], `${path}.${k}`);
    }
    return out;
  }
  throw new Error(`CONTENT_HASH: ${path} holds an unsupported ${typeof value}`);
}

const SECTORS = {
  sec_1_emerald_foothills: SECTOR_1,
  sec_2_azure_armada: SECTOR_2,
  sec_3_foundry_rail: SECTOR_3,
  sec_4_scorched_dune: SECTOR_4,
  sec_5_frostbound_perimeter: SECTOR_5,
  sec_6_sky_citadel: SECTOR_6,
  sec_7_volcanic_caldera: SECTOR_7,
  sec_8_tempest_trench: SECTOR_8,
  sec_9_iron_bastion: SECTOR_9,
  sec_10_apex_overlord: SECTOR_10,
} as const;

const SECTOR_ORDER: readonly SectorId[] = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
  'sec_7_volcanic_caldera',
  'sec_8_tempest_trench',
  'sec_9_iron_bastion',
  'sec_10_apex_overlord',
] as const;

/** v0.7 Refit schedules grouped into one hashed table (core cadence, classic cadence, par builds). */
const DRAFT_SCHEDULE: DraftScheduleTables = {
  core: CORE_REFIT_SCHEDULE,
  classic: CLASSIC_REFIT_SCHEDULE,
  parBuildBySector: PAR_BUILD_BY_SECTOR,
};

export function computeContentHash(registry: Omit<ContentRegistry, 'contentHash'>): number {
  return hashValue(FNV_OFFSET_BASIS, registry, 'registry') >>> 0;
}

const BASE_CONTENT: Omit<ContentRegistry, 'contentHash'> = {
  weaponPlanes: WEAPON_PLANES,
  chassisRuleParams: CHASSIS_RULE_PARAMS,
  weapons: WEAPONS,
  weaponUpgrades: WEAPON_UPGRADES,
  systemModules: SYSTEM_MODULES,
  systemModuleParams: SYSTEM_MODULE_PARAMS,
  draftSchedule: DRAFT_SCHEDULE,
  arcadePureBossHpBps: ARCADE_PURE_BOSS_HP_BPS,
  doctrineKits: DOCTRINE_KITS,
  threatRanks: THREAT_RANKS,
  flightPaths: BUILTIN_FLIGHT_PATHS,
  enemies: ENEMIES,
  ordnance: ORDNANCE,
  bosses: BOSSES,
  sectors: SECTORS,
  sectorOrder: SECTOR_ORDER,
  classicSectors: CLASSIC_SECTORS,
  classicSectorOrder: CLASSIC_SECTOR_ORDER,
  classicParBuildByStage: CLASSIC_PAR_BUILD_BY_STAGE,
  trophyBoons: TROPHY_BOONS,
};

export const CONTENT_HASH: number = computeContentHash(BASE_CONTENT);

export const CONTENT_REGISTRY: ContentRegistry = {
  ...BASE_CONTENT,
  contentHash: CONTENT_HASH,
};

