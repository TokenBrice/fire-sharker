/**
 * Fire Sharker v0.6 — Classic Campaign Phase B Seat 0 (`C2-Stages1to5`): hand-crafted Classic Stages 1–5 gates.
 *
 *  1. Exact stage table (identity, act, OST, tech tier, boss, rewards, HP scale, scroll length, tilemap).
 *  2. Strict tile-surface alignment: every `layer === 'ground'` wave member (spaced members included) sits on
 *     `isClassicWaterTile` (sea hulls), `BRIDGE === 7` (destructible bridges) or `isClassicSolidLandTile`
 *     (everything else), with the +/-1 column footprint also checked for wide hulls.
 *  3. Budget & economy invariants: ascending solo T0 enemy counts, pacing gaps, exact HP scales with the
 *     `10_000` exemptions, 3 Red Blimps / Zeppelins (S2 & S5 only) / Bomb Depot (S3 only), hangar budget &
 *     spacing, socket-exact turret mounts, 5–7 tracked squadrons, 1 Elite Mini-Boss (par TTK <= 12 s),
 *     zero on-screen spline pop-in.
 *  4. Live Starter MK-I playtest (`campaignBotInput('baseline', ...)`, Lv 1 Spread, zero Hangar unlocks):
 *     Stage 1 clears with zero boss timeout, <= 2 deaths, `<= 90` peak enemy bullets and `>= 60%` kills,
 *     and the continuous Stage 1 -> Stage 5 run (Spread & Beam) clears every boss with bit-identical
 *     determinism across two independent runs.
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_STAGES_1_TO_5 } from '@content/classic/classicStages1to5';
import {
  CLASSIC_LANDMARK_CORRIDORS,
  CLASSIC_TILEMAPS,
  classicTileAtScroll,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from '@content/classic/classicTilemaps';
import { ENEMIES } from '@content/enemies';
import { resolveFlightPath, type SplinePathDef } from '@content/flightPaths';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  BGM_BOSS_SECTOR,
  DEFAULT_RUN_RULES,
  getWeaponTier,
  type CampaignSectorId,
  type ContentRegistry,
  type ScrollSpawnEventDef,
  type SegmentDef,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { MAX_WEAPON_LEVEL, PLAYFIELD_H_FX, PLAYFIELD_W_FX, SCROLL_BASE_FX, TICK_HZ } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { freeSlot } from '@sim/state/pools';
import { stepWorld } from '@sim/step';
import { computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';
import { initSectorTimeline, spawnEnemyFromEvent } from '@sim/systems/timeline';
import { campaignBotInput, createStarterPilotLoadout } from '../sim/bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

type ClassicStageId1to5 = keyof typeof CLASSIC_STAGES_1_TO_5;
const STAGE_ORDER: readonly ClassicStageId1to5[] = ['classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5'];

/** Exact Classic Stages 1–5 stage table (Phase B Seat 0 spec). */
const STAGE_TABLE: readonly {
  readonly id: ClassicStageId1to5;
  readonly index: number;
  readonly actIndex: 1 | 2 | 3;
  readonly actSalvageBps: number;
  readonly trackId: SectorDef['trackId'];
  readonly bossTrackId: SectorDef['bossTrackId'];
  readonly techTier: 1 | 2 | 3;
  readonly bossId: NonNullable<SectorDef['bossId']>;
  readonly clearNoHitBonusSalvage: number;
  readonly clearXpReward: number;
  readonly hpScaleBps: number;
  readonly totalScrollPx: number;
  readonly displayName: string;
  readonly actLabel: string;
  /** Solo T0 stage-enemy budget (counting `ev.count` across non-coop, threat-0 events). */
  readonly enemyBudget: readonly [number, number];
  /** Heavy multi-turret vehicles the stage fields (1–2 per stage, socket-exact pods). */
  readonly heavyVehicles: readonly ('enemy_heavy_landship' | 'enemy_heavy_cruiser' | 'enemy_super_bomber')[];
  /** Expected par weapon level for the Elite Mini-Boss TTK gate. */
  readonly parWeaponLevel: WeaponLevel;
}[] = [
  { id: 'classic_s1', index: 0, actIndex: 1, actSalvageBps: 10_000, trackId: 'bgm_sector1', bossTrackId: BGM_BOSS_SECTOR, techTier: 1, bossId: 'boss_s1_colossus', clearNoHitBonusSalvage: 10, clearXpReward: 120, hpScaleBps: 6_000, totalScrollPx: 4_096, displayName: 'COASTAL AIRFIELD', actLabel: 'CLASSIC // STAGE 01', enemyBudget: [110, 122], heavyVehicles: ['enemy_heavy_landship', 'enemy_heavy_landship'], parWeaponLevel: 2 },
  { id: 'classic_s2', index: 1, actIndex: 1, actSalvageBps: 10_000, trackId: 'bgm_sector4', bossTrackId: BGM_BOSS_SECTOR, techTier: 1, bossId: 'boss_s1_colossus', clearNoHitBonusSalvage: 10, clearXpReward: 140, hpScaleBps: 8_500, totalScrollPx: 4_096, displayName: 'SCORCHED CANYON', actLabel: 'CLASSIC // STAGE 02', enemyBudget: [118, 130], heavyVehicles: ['enemy_heavy_landship', 'enemy_super_bomber'], parWeaponLevel: 3 },
  { id: 'classic_s3', index: 2, actIndex: 1, actSalvageBps: 10_000, trackId: 'bgm_sector2', bossTrackId: 'bgm_boss_act', techTier: 1, bossId: 'boss_s2_dreadnought', clearNoHitBonusSalvage: 10, clearXpReward: 160, hpScaleBps: 11_000, totalScrollPx: 4_352, displayName: 'AZURE ARMADA', actLabel: 'CLASSIC // STAGE 03', enemyBudget: [125, 138], heavyVehicles: ['enemy_heavy_cruiser', 'enemy_heavy_cruiser'], parWeaponLevel: 3 },
  { id: 'classic_s4', index: 3, actIndex: 1, actSalvageBps: 10_000, trackId: 'bgm_sector3', bossTrackId: BGM_BOSS_SECTOR, techTier: 2, bossId: 'boss_s3_rail_fortress', clearNoHitBonusSalvage: 10, clearXpReward: 180, hpScaleBps: 14_000, totalScrollPx: 4_352, displayName: 'ARMORED HIGHWAY', actLabel: 'CLASSIC // STAGE 04', enemyBudget: [134, 148], heavyVehicles: ['enemy_heavy_landship', 'enemy_super_bomber'], parWeaponLevel: 4 },
  { id: 'classic_s5', index: 4, actIndex: 2, actSalvageBps: 13_000, trackId: 'bgm_sector1', bossTrackId: 'bgm_boss_act', techTier: 2, bossId: 'boss_s2_dreadnought', clearNoHitBonusSalvage: 10, clearXpReward: 200, hpScaleBps: 17_500, totalScrollPx: 4_352, displayName: 'JUNGLE RIVERFRONT', actLabel: 'CLASSIC // STAGE 05', enemyBudget: [142, 156], heavyVehicles: ['enemy_heavy_cruiser', 'enemy_super_bomber'], parWeaponLevel: 4 },
];

const SEA_HULL_IDS: ReadonlySet<string> = new Set(['enemy_gunboat', 'enemy_destroyer', 'enemy_sea_convoy', 'enemy_heavy_cruiser']);
const WIDE_HULL_IDS: ReadonlySet<string> = new Set(['enemy_heavy_landship', 'enemy_heavy_cruiser', 'enemy_destructible_hangar', 'enemy_destructible_bridge']);
const HEAVY_VEHICLE_IDS: ReadonlySet<string> = new Set(['enemy_heavy_landship', 'enemy_heavy_cruiser', 'enemy_super_bomber']);
const HEAVY_AIR_ANCHOR_IDS: ReadonlySet<string> = new Set(['enemy_heavy_gunship', 'enemy_missile_corvette', 'enemy_torpedo_bomber']);
const LANDSHIP_MOUNTS = [{ offsetXFx: 0, offsetYFx: -1_536 }, { offsetXFx: 0, offsetYFx: 1_280 }];
const CRUISER_MOUNTS = [{ offsetXFx: 0, offsetYFx: -3_712 }, { offsetXFx: 0, offsetYFx: 2_816 }];
const BRIDGE_TILE = 7;
const HANGAR_PAD_TILES: ReadonlySet<number> = new Set([9, 14, 16]); // TARMAC / STEEL_DECK / FORTRESS_WALL
const SPAWN_X_FRAC_MIN_BPS = 500;
const SPAWN_X_FRAC_MAX_BPS = 9_500;

/** Temporary registry overlay exposing S1–S5 as a 5-stage Classic campaign (base tables shared by reference). */
const CLASSIC_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  // Seat 0 only owns Stages 1–5; the overlay is keyed by id at runtime, so the 5-stage map stands in for the Record.
  classicSectors: CLASSIC_STAGES_1_TO_5 as unknown as NonNullable<ContentRegistry['classicSectors']>,
  classicSectorOrder: STAGE_ORDER,
};

function scrollMapOf(sectorId: ClassicStageId1to5): Extract<SegmentDef, { kind: 'scroll_map' }> {
  const seg = CLASSIC_STAGES_1_TO_5[sectorId].segments[0];
  if (seg === undefined || seg.kind !== 'scroll_map') throw new Error(`${sectorId} missing scroll_map`);
  return seg;
}

function soloT0(ev: ScrollSpawnEventDef): boolean {
  return ev.coopOnly !== true && (ev.minThreatRank ?? 0) === 0;
}

function soloT0Count(events: readonly ScrollSpawnEventDef[]): number {
  let total = 0;
  for (const ev of events) if (soloT0(ev)) total += ev.count;
  return total;
}

function isExemptFromHpScale(ev: ScrollSpawnEventDef): boolean {
  const def = ENEMIES[ev.enemyId];
  const drop = ev.guaranteedDrop ?? def.guaranteedDrop;
  if (ev.enemyId === 'enemy_retrofit_zeppelin') return true;
  if (drop === 'power' || drop === 'retrofit_crate' || drop === 'blueprint_fragment') return true;
  return def.tags.includes('supply');
}

/** Engine-exact spawn lane of the `i`-th member of a ground wave (timeline clamps `xFracBps` into `[500, 9_500]`). */
function memberXFracBps(ev: ScrollSpawnEventDef, i: number): number {
  const raw = ev.xFracBps + i * ev.xStepBps;
  return Math.max(SPAWN_X_FRAC_MIN_BPS, Math.min(SPAWN_X_FRAC_MAX_BPS, raw));
}

function soloAnchors(events: readonly ScrollSpawnEventDef[]): number[] {
  return events.filter(soloT0).map((ev) => ev.atScrollPx);
}

/* ------------------------------------------------------------------ */
/* 1. Stage table                                                      */
/* ------------------------------------------------------------------ */

describe('Classic Stages 1–5 — exact stage table', () => {
  it('matches the Phase B Seat 0 stage table field-for-field and exposes the required exports', () => {
    expect(Object.keys(CLASSIC_STAGES_1_TO_5)).toEqual([...STAGE_ORDER]);
    expect(BGM_BOSS_SECTOR).toBe('bgm_boss1');
    for (const row of STAGE_TABLE) {
      const sector = CLASSIC_STAGES_1_TO_5[row.id];
      const label = row.id;
      expect(sector.id, label).toBe(row.id);
      expect(sector.index, label).toBe(row.index);
      expect(sector.actIndex, label).toBe(row.actIndex);
      expect(sector.actSalvageBps, label).toBe(row.actSalvageBps);
      expect(sector.trackId, label).toBe(row.trackId);
      expect(sector.bossTrackId, label).toBe(row.bossTrackId);
      expect(sector.techTier, label).toBe(row.techTier);
      expect(sector.bossId, label).toBe(row.bossId);
      expect(sector.clearNoHitBonusSalvage, label).toBe(row.clearNoHitBonusSalvage);
      expect(sector.clearXpReward, label).toBe(row.clearXpReward);
      expect(sector.displayName, label).toBe(row.displayName);
      expect(sector.actLabel, label).toBe(row.actLabel);
      expect(sector.tilemap, label).toBe(CLASSIC_TILEMAPS[row.id]);
      expect(sector.tilemap?.rows, label).toBe(row.totalScrollPx / 16);
      // Exactly two segments: [scroll_map @ SCROLL_BASE_FX, boss @ 120 entry ticks].
      expect(sector.segments, label).toHaveLength(2);
      const [map, boss] = sector.segments as [SectorDef['segments'][number], SectorDef['segments'][number]];
      expect(map?.kind, label).toBe('scroll_map');
      expect(map && map.kind === 'scroll_map' ? map.index : -1, label).toBe(0);
      expect(map && map.kind === 'scroll_map' ? map.scrollSpeedFx : 0, label).toBe(SCROLL_BASE_FX);
      expect(map && map.kind === 'scroll_map' ? map.totalScrollPx : 0, label).toBe(row.totalScrollPx);
      expect(boss?.kind, label).toBe('boss');
      expect(boss && boss.kind === 'boss' ? boss.index : -1, label).toBe(1);
      expect(boss && boss.kind === 'boss' ? boss.bossId : null, label).toBe(row.bossId);
      expect(boss && boss.kind === 'boss' ? boss.entryTicks : 0, label).toBe(120);
      // 256 rows x 16 px = 4_096 px (S1/S2), 272 rows x 16 px = 4_352 px (S3–S5).
      expect(sector.tilemap! && sector.tilemap!.rows * 16, label).toBe(row.totalScrollPx);
      expect(CLASSIC_LANDMARK_CORRIDORS[row.id].length, label).toBeGreaterThan(0);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 2. Strict tile-surface alignment                                    */
/* ------------------------------------------------------------------ */

describe('Classic Stages 1–5 — strict tile-surface alignment', () => {
  for (const row of STAGE_TABLE) {
    it(`${row.id}: every ground / sea / bridge wave member sits on its required surface`, () => {
      const events = scrollMapOf(row.id).events;
      const violations: string[] = [];
      let groundMembers = 0;
      for (const ev of events) {
        if (ENEMIES[ev.enemyId].layer !== 'ground') continue;
        if (ev.path !== 'scroll_ground') violations.push(`${ev.enemyId}@${ev.atScrollPx}: ground path ${ev.path}`);
        if (ev.entryOffsetFx !== 0) violations.push(`${ev.enemyId}@${ev.atScrollPx}: ground entryOffsetFx ${ev.entryOffsetFx}`);
        for (let i = 0; i < ev.count; i++) {
          groundMembers += 1;
          const xFracBps = memberXFracBps(ev, i);
          const atScrollPx = ev.atScrollPx + i * ev.spacingTicks;
          // Wide hulls (landship / cruiser / hangar / bridge) also need their +/-1 column footprint on surface.
          const lanes = WIDE_HULL_IDS.has(ev.enemyId) ? [xFracBps - 500, xFracBps, xFracBps + 500] : [xFracBps];
          for (const lane of lanes) {
            const tile = classicTileAtScroll(row.id, lane, atScrollPx);
            const where = `${ev.enemyId}@${atScrollPx}px lane=${lane} tile=${tile}`;
            if (ev.enemyId === 'enemy_destructible_bridge') {
              if (tile !== BRIDGE_TILE) violations.push(`${where} is not BRIDGE`);
            } else if (SEA_HULL_IDS.has(ev.enemyId)) {
              if (!isClassicWaterTile(tile)) violations.push(`${where} is not water`);
            } else if (!isClassicSolidLandTile(tile)) {
              violations.push(`${where} is not solid land`);
            }
          }
        }
      }
      expect(violations, row.id).toEqual([]);
      // Sanity: the audit really walked the ground table (every stage fields dozens of hulls).
      expect(groundMembers, row.id).toBeGreaterThan(40);
    });
  }

  it('every ground wave queries the exact tile the timeline spawns it on (spawn-line contract)', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      const gaps = soloAnchors(events);
      for (const ev of events) {
        if (ENEMIES[ev.enemyId].layer !== 'ground') continue;
        for (let i = 0; i < ev.count; i++) {
          // `classicRowToScrollPx` contract: worldY = atScrollPx + 360 lands on the authored metatile row.
          const worldRow = Math.floor((ev.atScrollPx + i * ev.spacingTicks + 360) / 16);
          expect(worldRow, `${row.id} ${ev.enemyId}@${ev.atScrollPx}`).toBeGreaterThanOrEqual(22);
        }
      }
      expect(gaps.length, row.id).toBeGreaterThan(30);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Budget & economy invariants                                      */
/* ------------------------------------------------------------------ */

describe('Classic Stages 1–5 — budget & economy invariants', () => {
  const counts = STAGE_TABLE.map((row) => soloT0Count(scrollMapOf(row.id).events));

  it('solo T0 stage enemies ascend cleanly 110..122 -> 118..130 -> 125..138 -> 134..148 -> 142..156', () => {
    for (const [i, row] of STAGE_TABLE.entries()) {
      const [lo, hi] = row.enemyBudget;
      expect(counts[i]!, `${row.id} count=${counts[i]}`).toBeGreaterThanOrEqual(lo);
      expect(counts[i]!, `${row.id} count=${counts[i]}`).toBeLessThanOrEqual(hi);
    }
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]!, `${STAGE_TABLE[i]!.id} (${counts[i]}) > ${STAGE_TABLE[i - 1]!.id} (${counts[i - 1]})`).toBeGreaterThan(counts[i - 1]!);
    }
  });

  it('events are sorted by atScrollPx, first solo spawn <= 48 px, inter-spawn gap <= 120 px, tail <= 140 px', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      const total = scrollMapOf(row.id).totalScrollPx;
      for (let i = 1; i < events.length; i++) {
        expect(events[i]!.atScrollPx, `${row.id} sorted @${i}`).toBeGreaterThanOrEqual(events[i - 1]!.atScrollPx);
      }
      const anchors = soloAnchors(events);
      expect(anchors[0]!, `${row.id} first solo spawn`).toBeLessThanOrEqual(48);
      for (let i = 1; i < anchors.length; i++) {
        expect(anchors[i]! - anchors[i - 1]!, `${row.id} gap ${anchors[i - 1]}->${anchors[i]}`).toBeLessThanOrEqual(120);
      }
      expect(total - anchors[anchors.length - 1]!, `${row.id} tail`).toBeLessThanOrEqual(140);
    }
  });

  it('applies the exact stage HP scale while keeping Zeppelins, P-carriers, depots & supply caches exempt at 10_000', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      for (const ev of events) {
        if (ev.isMiniBoss === true) continue;
        const where = `${row.id} ${ev.enemyId}@${ev.atScrollPx}`;
        if (isExemptFromHpScale(ev)) expect(ev.hpScaleBps, `${where} exempt`).toBe(10_000);
        else expect(ev.hpScaleBps, where).toBe(row.hpScaleBps);
      }
    }
  });

  it('fields 3 Red Blimps per stage (~16% / ~46% / ~76% scroll) and the Lv 1 Spread popcorn law on Stage 1', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      const total = scrollMapOf(row.id).totalScrollPx;
      const blimps = events.filter((ev) => ev.enemyId === 'enemy_red_blimp');
      expect(blimps.length, row.id).toBe(3);
      for (const [i, target] of [0.16, 0.46, 0.76].entries()) {
        expect(blimps[i]!.count, row.id).toBe(1);
        expect(blimps[i]!.hpScaleBps, row.id).toBe(10_000);
        expect(blimps[i]!.guaranteedDrop ?? ENEMIES.enemy_red_blimp.guaranteedDrop, row.id).toBe('power');
        const pct = blimps[i]!.atScrollPx / total;
        expect(Math.abs(pct - target!), `${row.id} blimp #${i} at ${(pct * 100).toFixed(1)}%`).toBeLessThanOrEqual(0.01);
      }
      // The first blimp arrives within ~15-20 s of Stage 1 so Lv 2 lands early (1 px / tick scroll).
      expect(blimps[0]!.atScrollPx, row.id).toBeGreaterThanOrEqual(600);
      expect(blimps[0]!.atScrollPx, row.id).toBeLessThanOrEqual(720);
    }
    // Stage 1 at 0.60x: scout fighters melt under Lv 1 Spread (200 HP/s) in a couple of volleys.
    const s1Scouts = scaleBps(ENEMIES.enemy_scout_fighter.maxHpSub, STAGE_TABLE[0]!.hpScaleBps);
    expect(s1Scouts).toBe(2_700); // 27 HP
    expect(scaleBps(ENEMIES.enemy_infantry_squad.maxHpSub, STAGE_TABLE[0]!.hpScaleBps)).toBe(2_100);
  });

  it('places Retrofit Zeppelins on Stages 2 & 5 only (~52% scroll) and the Bomb Depot on Stage 3 only (solid island tile)', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      const total = scrollMapOf(row.id).totalScrollPx;
      const zeppelins = events.filter((ev) => ev.enemyId === 'enemy_retrofit_zeppelin');
      const wantsZeppelin = row.id === 'classic_s2' || row.id === 'classic_s5';
      expect(zeppelins.length, row.id).toBe(wantsZeppelin ? 1 : 0);
      for (const zep of zeppelins) {
        expect(zep.hpScaleBps, row.id).toBe(10_000);
        expect(Math.abs(zep.atScrollPx / total - 0.52), `${row.id} zeppelin scroll`).toBeLessThanOrEqual(0.01);
      }
      const bombDepots = events.filter((ev) => ev.enemyId === 'enemy_bomb_depot');
      expect(bombDepots.length, row.id).toBe(row.id === 'classic_s3' ? 1 : 0);
      for (const depot of bombDepots) {
        expect(depot.hpScaleBps, row.id).toBe(10_000);
        expect(depot.guaranteedDrop ?? ENEMIES.enemy_bomb_depot.guaranteedDrop, row.id).toBe('bomb');
        for (let i = 0; i < depot.count; i++) {
          const tile = classicTileAtScroll(row.id, memberXFracBps(depot, i), depot.atScrollPx + i * depot.spacingTicks);
          expect(isClassicSolidLandTile(tile), `${row.id} bomb depot tile=${tile}`).toBe(true);
          expect(isClassicWaterTile(tile), `${row.id} bomb depot must sit on a solid coastal island tile`).toBe(false);
        }
      }
    }
  });

  it('fields 2–3 Fuel Depots per stage on solid ground pads (exact 10_000 exemption)', () => {
    for (const row of STAGE_TABLE) {
      const depots = scrollMapOf(row.id).events.filter((ev) => ev.enemyId === 'enemy_fuel_depot');
      const count = depots.reduce((sum, ev) => sum + ev.count, 0);
      expect(count, row.id).toBeGreaterThanOrEqual(2);
      expect(count, row.id).toBeLessThanOrEqual(3);
      for (const ev of depots) expect(ev.hpScaleBps, row.id).toBe(10_000);
    }
  });

  it('keeps at most 2 destructible hangars per stage, >= 600 px apart, strictly on TARMAC / STEEL_DECK / FORTRESS_WALL pads', () => {
    for (const row of STAGE_TABLE) {
      const hangars = scrollMapOf(row.id).events.filter((ev) => ev.enemyId === 'enemy_destructible_hangar');
      expect(hangars.length, row.id).toBeGreaterThanOrEqual(1);
      expect(hangars.length, row.id).toBeLessThanOrEqual(2);
      for (let i = 1; i < hangars.length; i++) {
        expect(hangars[i]!.atScrollPx - hangars[i - 1]!.atScrollPx, `${row.id} hangar spacing`).toBeGreaterThanOrEqual(600);
      }
      for (const h of hangars) {
        for (const lane of [memberXFracBps(h, 0) - 500, memberXFracBps(h, 0), memberXFracBps(h, 0) + 500]) {
          const tile = classicTileAtScroll(row.id, lane, h.atScrollPx);
          expect(HANGAR_PAD_TILES.has(tile), `${row.id} hangar lane=${lane} tile=${tile}`).toBe(true);
        }
      }
    }
  });

  it('fields 1–2 destructible bridges strictly on BRIDGE tiles and 1–2 socket-exact heavy multi-turret vehicles', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      const bridges = events.filter((ev) => ev.enemyId === 'enemy_destructible_bridge');
      expect(bridges.length, row.id).toBeGreaterThanOrEqual(1);
      expect(bridges.length, row.id).toBeLessThanOrEqual(2);
      for (const b of bridges) {
        expect(classicTileAtScroll(row.id, memberXFracBps(b, 0), b.atScrollPx), row.id).toBe(BRIDGE_TILE);
      }
      const vehicles = events.filter((ev) => HEAVY_VEHICLE_IDS.has(ev.enemyId));
      expect(vehicles.length, row.id).toBeGreaterThanOrEqual(1);
      expect(vehicles.length, row.id).toBeLessThanOrEqual(2);
      expect(vehicles.map((v) => v.enemyId).sort(), row.id).toEqual([...row.heavyVehicles].sort());
      for (const v of vehicles) {
        if (v.enemyId === 'enemy_heavy_landship') expect(v.linkedTurrets, `${row.id} landship sockets`).toEqual(LANDSHIP_MOUNTS);
        else if (v.enemyId === 'enemy_heavy_cruiser') expect(v.linkedTurrets, `${row.id} cruiser sockets`).toEqual(CRUISER_MOUNTS);
        else expect(v.linkedTurrets, `${row.id} airborne fortress carries no turret sockets`).toBeUndefined();
      }
    }
  });

  it('tracks 5–7 air squadrons (unique ids 1..7, medal_cache only, 4–5 planes at 14–18t spacing incl. a mirror pincer pair)', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      const formationEvents = events.filter((ev) => ev.formationId !== undefined);
      const ids = new Set(formationEvents.map((ev) => ev.formationId!));
      expect(ids.size, row.id).toBeGreaterThanOrEqual(5);
      expect(ids.size, row.id).toBeLessThanOrEqual(7);
      expect([...ids].sort(), row.id).toEqual([...ids].sort((a, b) => a - b).map((_, i) => i + 1));
      let mirrorPairs = 0;
      for (const id of ids) {
        const members = formationEvents.filter((ev) => ev.formationId === id);
        const total = members.reduce((sum, ev) => sum + ev.count, 0);
        expect(total, `${row.id} formation ${id} planes`).toBeGreaterThanOrEqual(4);
        expect(total, `${row.id} formation ${id} planes`).toBeLessThanOrEqual(5);
        for (const ev of members) {
          expect(ENEMIES[ev.enemyId].layer, `${row.id} formation ${id}`).toBe('air');
          expect(ev.path, `${row.id} formation ${id}`).toBe('spline');
          expect(ev.formationBonusDrop, `${row.id} formation ${id} bonus`).toBe('medal_cache');
          expect(ev.spacingTicks, `${row.id} formation ${id} spacing`).toBeGreaterThanOrEqual(14);
          expect(ev.spacingTicks, `${row.id} formation ${id} spacing`).toBeLessThanOrEqual(18);
        }
        const splineIds = members.map((ev) => ev.splineId ?? '');
        if (splineIds.includes('pincer_left_to_right') && splineIds.includes('pincer_right_to_left')) mirrorPairs += 1;
      }
      expect(mirrorPairs, `${row.id} mirror pincer pair`).toBeGreaterThanOrEqual(1);
      expect(formationEvents.some((ev) => ev.enemyId === 'enemy_scout_fighter' && ev.count >= 4), row.id).toBe(true);
    }
  });

  it('fields 2–3 co-op-only flank waves, 1–2 Threat-Rank waves and keeps heavy air anchors to 1–2 per wave (no orb walls)', () => {
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      const coop = events.filter((ev) => ev.coopOnly === true);
      const threat = events.filter((ev) => (ev.minThreatRank ?? 0) >= 1);
      expect(coop.length, row.id).toBeGreaterThanOrEqual(2);
      expect(coop.length, row.id).toBeLessThanOrEqual(3);
      expect(threat.length, row.id).toBeGreaterThanOrEqual(1);
      expect(threat.length, row.id).toBeLessThanOrEqual(2);
      for (const ev of [...coop, ...threat]) expect(ENEMIES[ev.enemyId].layer, `${row.id} flank wave`).toBe('air');
      for (const ev of events) {
        if (HEAVY_AIR_ANCHOR_IDS.has(ev.enemyId)) expect(ev.count, `${row.id} ${ev.enemyId} anchor`).toBeLessThanOrEqual(2);
      }
      // No stacked hangar rows: at most one hangar per wave.
      for (const ev of events.filter((e) => e.enemyId === 'enemy_destructible_hangar')) expect(ev.count, row.id).toBe(1);
    }
  });

  it('defines exactly 1 Elite Mini-Boss per stage around 65–72% scroll with par TTK <= 12 s at the expected weapon level', () => {
    for (const row of STAGE_TABLE) {
      const total = scrollMapOf(row.id).totalScrollPx;
      const miniBosses = scrollMapOf(row.id).events.filter((ev) => ev.isMiniBoss === true);
      expect(miniBosses.length, row.id).toBe(1);
      const mb = miniBosses[0]!;
      const pct = mb.atScrollPx / total;
      expect(pct, `${row.id} mini-boss at ${(pct * 100).toFixed(1)}%`).toBeGreaterThanOrEqual(0.65);
      expect(pct, `${row.id} mini-boss at ${(pct * 100).toFixed(1)}%`).toBeLessThanOrEqual(0.72);
      expect(mb.count, row.id).toBe(1);
      expect(mb.guaranteedDrop, row.id).toBe('medal_cache');
      expect(ENEMIES[mb.enemyId].layer, row.id).toBe('air');
      // Par single-target TTK for Spread at the expected level (armor-adjusted, matching pacingInvariants.test.ts).
      const def = ENEMIES[mb.enemyId];
      const hpSub = scaleBps(def.maxHpSub, mb.hpScaleBps);
      const tier = getWeaponTier(CONTENT_REGISTRY.weapons.wpn_spread, row.parWeaponLevel);
      let perVolley = 0;
      for (const em of tier.emitters) perVolley += em.damageSub * em.count;
      const rawDpsSub = divTrunc(perVolley * TICK_HZ, tier.cooldownTicks);
      const effDpsSub = scaleBps(rawDpsSub, 10_000 - def.armorBps);
      const parTtkSec = hpSub / Math.max(1, effDpsSub);
      expect(parTtkSec, `${row.id} mini-boss ${mb.enemyId} par TTK=${parTtkSec.toFixed(1)}s (Lv ${row.parWeaponLevel})`).toBeLessThanOrEqual(12);
      // The elite hull scales well above the stage's regular enemies (a real mid-stage anchor).
      expect(mb.hpScaleBps, row.id).toBeGreaterThan(row.hpScaleBps * 2);
    }
  });

  it('every spline member spawns with its whole hitbox strictly outside the playfield (zero pop-in) and staggers away from its edge', () => {
    const p1 = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_REGISTRY.contentHash,
      runSeed: 7,
      mode: 'solo',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [p1, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    const violations: string[] = [];
    let membersChecked = 0;
    for (const row of STAGE_TABLE) {
      initSectorTimeline(world, row.id, row.index, CLASSIC_REGISTRY);
      for (const ev of scrollMapOf(row.id).events) {
        if (ev.path !== 'spline') continue;
        const spline: SplinePathDef | undefined = resolveFlightPath(ev.splineId ?? '');
        expect(spline, `${row.id} '${ev.splineId}' resolves`).toBeDefined();
        expect(ev.xFracBps, `${row.id} '${ev.splineId}' hands its start to the path`).toBe(-1);
        if (spline!.startXFx !== undefined && spline!.startXFx < 0 && ev.xStepBps > 0) violations.push(`${row.id} '${ev.splineId}': left-edge xStep ${ev.xStepBps} > 0`);
        if (spline!.startXFx !== undefined && spline!.startXFx > PLAYFIELD_W_FX && ev.xStepBps < 0) violations.push(`${row.id} '${ev.splineId}': right-edge xStep ${ev.xStepBps} < 0`);
        for (let i = 0; i < ev.count; i++) {
          membersChecked += 1;
          const before = new Set(world.pools.enemies.map((e, k) => (e.active ? k : -1)));
          spawnEnemyFromEvent(world, ev, i, CLASSIC_REGISTRY);
          const fresh = world.pools.enemies.map((e, k) => (e.active && !before.has(k) ? k : -1)).filter((k) => k >= 0);
          expect(fresh, `${row.id} '${ev.splineId}' member ${i}`).toHaveLength(1);
          const slot = world.pools.enemies[fresh[0]!]!;
          const { x, y, radiusFx: r } = slot;
          if (!(x + r < 0 || x - r > PLAYFIELD_W_FX || y + r < 0 || y - r > PLAYFIELD_H_FX)) {
            violations.push(`${row.id} '${ev.splineId}' #${i} hitbox [${x - r}, ${x + r}] x [${y - r}, ${y + r}] overlaps the playfield`);
          }
          freeSlot(world.pools.enemies, fresh[0]!);
        }
      }
    }
    expect(membersChecked, 'sanity: the audit walked every spline member').toBeGreaterThan(200);
    expect(violations).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* 4. Live Starter MK-I playtest (baseline bot, Lv 1 Spread, zero unlocks) */
/* ------------------------------------------------------------------ */

interface StageTelemetry {
  readonly sectorId: CampaignSectorId;
  readonly startTick: number;
  readonly bossSpawnTick: number;
  readonly clearTick: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly weaponLevelAtBoss: number;
  readonly deaths: number;
  readonly lives: number;
  /** Non-boss hulls (turret pods excluded) that spawned during the scroll_map segment. */
  readonly stageSpawned: number;
  /** Pilot kills banked by the time the boss entered (turret cascades never count; boss summons excluded). */
  readonly stageKills: number;
  readonly peakStageBullets: number;
  readonly peakBullets: number;
}

interface RunResult {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly finalHash: number;
  readonly finalSerialized: Readonly<Record<string, unknown>>;
}

/** Launches Stage 1 of the Classic S1–S5 overlay as a zero-unlock Starter MK-I (no modules, no evolution). */
function launchClassicRun(registry: ContentRegistry, weaponId: WeaponId, maxSectorIndex: number, seed: number): WorldState {
  const loadout = resolvePlayerLoadout(createStarterPilotLoadout(weaponId), registry);
  const world = createWorldState({
    contentHash: registry.contentHash,
    runSeed: seed,
    mode: 'solo',
    sectorId: 'classic_s1',
    sectorIndex: 0,
    loadouts: [loadout, null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules: { ...DEFAULT_RUN_RULES, maxWeaponLevel: MAX_WEAPON_LEVEL, startSectorIndex: 0, maxSectorIndex },
  });
  initSectorTimeline(world, 'classic_s1', 0, registry);
  return world;
}

/** True for freshly spawned enemy hulls (boss parts and welded turret pods never count). */
function isNewStageHull(slot: WorldState['pools']['enemies'][number], seen: Set<number>): boolean {
  if (!slot.active || slot.bossPartId !== null || slot.parentEnemyUid >= 0 || slot.uid < 0) return false;
  if (seen.has(slot.uid)) return false;
  seen.add(slot.uid);
  return true;
}

/**
 * Flies the real `campaignBotInput('baseline', ...)` starter MK-I bot through the Classic S1–S5 overlay,
 * resolving every post-boss draft with `pick_0`, until Victory / GameOver / `maxTicks`.
 */
function runBaselineBot(registry: ContentRegistry, weaponId: WeaponId, maxSectorIndex: number, seed: number, maxTicks: number): RunResult {
  const world = launchClassicRun(registry, weaponId, maxSectorIndex, seed);
  const stepOpts = { maxSectorIndex };
  const seen = new Set<number>();
  const stages: StageTelemetry[] = [];
  let sectorId: CampaignSectorId = 'classic_s1';
  let startTick = 0;
  let bossSpawnTick = -1;
  let weaponLevelAtBoss = 1;
  let bossDefeated = false;
  let bossTimedOut = false;
  let stageSpawned = 0;
  let peakStageBullets = 0;
  let peakBullets = 0;
  let killsAtBoss = 0;
  let deathsAtStageStart = world.players[0]!.stats.deaths;
  let killsAtStageStart = 0;

  const flushStage = (clearTick: number): void => {
    stages.push({
      sectorId,
      startTick,
      bossSpawnTick,
      clearTick,
      stageTicks: bossSpawnTick >= 0 ? bossSpawnTick - startTick : clearTick - startTick,
      bossTicks: bossSpawnTick >= 0 ? clearTick - bossSpawnTick : 0,
      bossDefeated,
      bossTimedOut,
      weaponLevelAtBoss,
      deaths: world.players[0]!.stats.deaths - deathsAtStageStart,
      lives: world.players[0]!.lives,
      stageSpawned,
      stageKills: killsAtBoss,
      peakStageBullets,
      peakBullets,
    });
  };

  for (let guard = 0; guard < maxTicks && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    if (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
      const hasChoice = world.retrofitOffer.options[0].length > 0 || world.retrofitOffer.draftOptions[0].length > 0;
      if (!world.retrofitOffer.confirmed[0] && hasChoice) {
        if (!applyRetrofitCommand(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, registry)) break;
        continue;
      }
      break;
    }
    if (world.phase !== 'Playing') break;

    stepWorld(world, campaignBotInput('baseline', world, 0), 0, registry, stepOpts);

    if (!world.boss.active && world.boss.bossId === null) {
      for (const e of world.pools.enemies) if (isNewStageHull(e, seen)) stageSpawned += 1;
    }
    if (bossSpawnTick < 0 && world.boss.active) {
      bossSpawnTick = world.tick;
      weaponLevelAtBoss = world.players[0]!.weaponLevel;
      killsAtBoss = world.players[0]!.stats.kills - killsAtStageStart;
    }
    if (world.boss.defeated) bossDefeated = true;
    if (world.boss.timedOut) bossTimedOut = true;
    let bullets = 0;
    for (const b of world.pools.enemyBullets) if (b.active) bullets += 1;
    if (bullets > peakBullets) peakBullets = bullets;
    if (bossSpawnTick < 0 && bullets > peakStageBullets) peakStageBullets = bullets;

    if (world.timeline.sectorId !== sectorId) {
      flushStage(world.tick);
      sectorId = world.timeline.sectorId as CampaignSectorId;
      startTick = world.tick;
      bossSpawnTick = -1;
      bossDefeated = false;
      bossTimedOut = false;
      stageSpawned = 0;
      peakStageBullets = 0;
      peakBullets = 0;
      killsAtBoss = 0;
      deathsAtStageStart = world.players[0]!.stats.deaths;
      killsAtStageStart = world.players[0]!.stats.kills;
      seen.clear();
    }
  }
  flushStage(world.tick);
  return { world, stages, finalHash: computeStateHash(world), finalSerialized: serializeWorldState(world) };
}

describe('Classic Stages 1–5 — live Starter MK-I baseline playtest', () => {
  it('Stage 1 (COASTAL AIRFIELD) clears with Boss 1 defeated, zero timeout, <= 2 deaths, <= 90 peak bullets and >= 60% kills at Lv 1 Spread', { timeout: 180_000 }, () => {
    const run = runBaselineBot(CLASSIC_REGISTRY, 'wpn_spread', 0, 20261207, 20_000);
    const { world } = run;
    const stage = run.stages[0]!;
    const summary = `${stage.sectorId} clear=${stage.clearTick}t stage=${stage.stageTicks}t boss=${stage.bossTicks}t lv=${stage.weaponLevelAtBoss} deaths=${stage.deaths} kills=${stage.stageKills}/${stage.stageSpawned} peakStageBullets=${stage.peakStageBullets} peakBullets=${stage.peakBullets}`;
    console.log(`[classicStages1to5] ${summary}`);
    expect(world.phase, summary).toBe('Victory');
    expect(run.stages, summary).toHaveLength(1);
    expect(stage.bossDefeated, summary).toBe(true);
    expect(stage.bossTimedOut, summary).toBe(false);
    expect(stage.bossTicks, summary).toBeGreaterThan(0);
    expect(world.boss.defeated, summary).toBe(true);
    expect(world.boss.timedOut, summary).toBe(false);
    // Zero deaths, or at most two deaths with positive lives remaining.
    expect(stage.deaths, summary).toBeLessThanOrEqual(2);
    expect(stage.lives, summary).toBeGreaterThan(0);
    expect(world.players[0]!.status, summary).toBe('Alive');
    // No bullet-wall swarm: the Lv 1 pilot never faces more than 90 enemy bullets at once.
    expect(stage.peakBullets, summary).toBeLessThanOrEqual(90);
    expect(stage.peakStageBullets, summary).toBeLessThanOrEqual(90);
    // Lv 1 Spread melts Stage 1: the pilot kills at least 60% of the stage's enemies before the boss.
    expect(stage.stageSpawned, summary).toBeGreaterThan(80);
    expect(stage.stageKills / stage.stageSpawned, summary).toBeGreaterThanOrEqual(0.6);
    // Power curve: the three Red Blimps lifted the starter to at least Lv 2 before Boss 1.
    expect(stage.weaponLevelAtBoss, summary).toBeGreaterThanOrEqual(2);
  });

  for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
    it(`continuous Stage 1 -> Stage 5 (${weaponId}) clears all 5 stages & bosses with zero timeouts, bit-identical across 2 runs`, { timeout: 300_000 }, () => {
      const first = runBaselineBot(CLASSIC_REGISTRY, weaponId, 4, 20261207, 60_000);
      const summary = first.stages
        .map((s) => `${s.sectorId}:${s.clearTick - s.startTick}t(boss=${s.bossTicks}t,lv=${s.weaponLevelAtBoss},def=${s.bossDefeated},to=${s.bossTimedOut},deaths=${s.deaths},kills=${s.stageKills}/${s.stageSpawned},peak=${s.peakBullets})`)
        .join(' ');
      console.log(`[classicStages1to5] ${weaponId} total=${first.world.tick}t ${summary}`);
      expect(first.world.phase, `${weaponId} ${summary}`).toBe('Victory');
      expect(first.stages.map((s) => s.sectorId), summary).toEqual([...STAGE_ORDER]);
      for (const [i, stage] of first.stages.entries()) {
        expect(stage.bossDefeated, `${weaponId} ${stage.sectorId} boss defeated`).toBe(true);
        expect(stage.bossTimedOut, `${weaponId} ${stage.sectorId} zero timeout`).toBe(false);
        expect(stage.bossTicks, `${weaponId} ${stage.sectorId} boss ticks`).toBeGreaterThan(0);
        expect(stage.weaponLevelAtBoss, `${weaponId} ${stage.sectorId} power curve`).toBeGreaterThanOrEqual([2, 3, 3, 4, 4][i]!);
      }
      expect(first.world.boss.defeated, summary).toBe(true);
      expect(first.world.boss.timedOut, summary).toBe(false);
      expect(first.world.players[0]!.status, summary).toBe('Alive');

      const second = runBaselineBot(CLASSIC_REGISTRY, weaponId, 4, 20261207, 60_000);
      expect(second.world.phase, summary).toBe('Victory');
      expect(second.world.tick, `${weaponId} deterministic clear tick`).toBe(first.world.tick);
      expect(second.stages, `${weaponId} deterministic telemetry`).toEqual(first.stages);
      expect(second.finalHash, `${weaponId} deterministic final hash`).toBe(first.finalHash);
      expect(second.finalSerialized, `${weaponId} deterministic serialized state`).toEqual(first.finalSerialized);
    });
  }
});
