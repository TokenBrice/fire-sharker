/**
 * Fire Sharker v0.6 — Classic 10-Stage Campaign Overhaul, Phase B Seat 1 (`C2-Stages6to10`):
 * Hand-Crafted Balanced Classic Stages 6–10.
 *
 * Gates:
 *  1. Locked stage table (identity, acts, OST, tech tier, boss, XP, HP scale, scroll span, tilemap, `[scroll_map, boss]`).
 *  2. Strict tile-surface alignment: every ground / sea / bridge spawn (all members) lands on the authored
 *     landmark tilemap — sea units on water (`0 | 1`), destructible bridges on `BRIDGE` (7), everything else on
 *     solid land (`>= 2`) with a +/-1 column footprint on landships / cruisers / hangars / bridges. Stage 10's
 *     cloud-abyss ascent (`r0..32`) and open cloud-sea finale (`r266..299`) carry ZERO ground spawns.
 *  3. Budget & economy invariants: exact HP scales (with the `10_000` exemptions), Red Blimps (3 on S6, 2 on
 *     S7–S10), Retrofit Zeppelin on S8 only, Bomb Depots on S6 & S9 only, 2–3 Fuel Depots, max 3 hangars
 *     (>= 500 px apart), socket-exact heavy turret mounts, zero on-screen spline pop-in, `<= 120 px` max
 *     inter-spawn gap, escalating Solo T0 enemy counts, 6–7 tracked squadrons (`medal_cache`), 1 Elite
 *     Mini-Boss per stage with par TTK `<= 12 s`, 2 Heavy Multi-Turret Vehicles, 1–2 destructible bridges.
 *  4. REAL LIVE PLAYABILITY: a temporary registry overlay carries Stages 6–10 and a par-level `baseline`
 *     Campaign bot (Lv 5 at Stage 6, climbing to Lv 6) flies `classic_s6 -> ... -> classic_s10 -> Victory`
 *     on both `wpn_spread` and `wpn_beam`: all 5 stages and all 5 bosses clear with ZERO timeouts, the live
 *     observer re-verifies every spawned ground tile and off-screen spline entry, and two independent runs are
 *     bit-identical (`computeStateHash` + `serializeWorldState`).
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_STAGES_6_TO_10 } from '@content/classic/classicStages6to10';
import {
  CLASSIC_STAGE_ROWS,
  CLASSIC_TILEMAPS,
  classicTileAtScroll,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from '@content/classic/classicTilemaps';
import { ENEMIES } from '@content/enemies';
import { BUILTIN_FLIGHT_PATHS, FLIGHT_PATH_IDS } from '@content/flightPaths';
import { CLASSIC_SECTOR_ORDER } from '@content/romImport/classicCampaignBuilder';
import { computeContentHash, CONTENT_REGISTRY } from '@content/registry';
import type { RetrofitCommand } from '@content/saveTypes';
import {
  BGM_BOSS_SECTOR,
  getWeaponTier,
  type BossId,
  type ClassicSectorId,
  type ContentRegistry,
  type EnemyId,
  type ScrollMapSegmentDef,
  type ScrollSpawnEventDef,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { FX_SCALE, PLAYFIELD_H_FX, PLAYFIELD_W_FX, SCROLL_BASE_FX, TICK_HZ } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';
import { campaignBotInput, createStarterPilotLoadout } from '../sim/bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

type SeatStageId = keyof typeof CLASSIC_STAGES_6_TO_10;
const STAGE_IDS: readonly SeatStageId[] = ['classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10'];
const STAGES: readonly SectorDef<ClassicSectorId>[] = STAGE_IDS.map((id) => CLASSIC_STAGES_6_TO_10[id]);

interface StageExpectation {
  readonly id: ClassicSectorId;
  readonly index: number;
  readonly actIndex: 1 | 2 | 3;
  readonly actSalvageBps: number;
  readonly trackId: SectorDef['trackId'];
  readonly bossTrackId: SectorDef['bossTrackId'];
  readonly techTier: 1 | 2 | 3;
  readonly bossId: BossId;
  readonly clearXpReward: number;
  readonly hpScaleBps: number;
  readonly totalScrollPx: number;
  readonly rows: number;
  readonly parWeaponLevel: WeaponLevel;
  /** Solo T0 stage enemy budget (sum of `count` over non-coop, threat-0 events). */
  readonly soloEnemies: readonly [number, number];
  readonly redBlimps: number;
  readonly zeppelins: number;
  readonly bombDepots: number;
  readonly bridges: readonly [number, number];
}

const EXPECTED: readonly StageExpectation[] = [
  { id: 'classic_s6', index: 5, actIndex: 2, actSalvageBps: 13_000, trackId: 'bgm_sector2', bossTrackId: BGM_BOSS_SECTOR, techTier: 2,
    bossId: 'boss_s3_rail_fortress', clearXpReward: 220, hpScaleBps: 21_500, totalScrollPx: 4_608, rows: 288,
    parWeaponLevel: 5, soloEnemies: [148, 160], redBlimps: 3, zeppelins: 0, bombDepots: 1, bridges: [1, 2] },
  { id: 'classic_s7', index: 6, actIndex: 2, actSalvageBps: 13_000, trackId: 'bgm_sector5', bossTrackId: 'bgm_boss_act', techTier: 2,
    bossId: 'boss_s4_twin_leviathan', clearXpReward: 240, hpScaleBps: 25_500, totalScrollPx: 4_608, rows: 288,
    parWeaponLevel: 6, soloEnemies: [154, 166], redBlimps: 2, zeppelins: 0, bombDepots: 0, bridges: [1, 2] },
  { id: 'classic_s8', index: 7, actIndex: 3, actSalvageBps: 16_000, trackId: 'bgm_sector3', bossTrackId: BGM_BOSS_SECTOR, techTier: 3,
    bossId: 'boss_s4_twin_leviathan', clearXpReward: 260, hpScaleBps: 30_000, totalScrollPx: 4_608, rows: 288,
    parWeaponLevel: 6, soloEnemies: [160, 172], redBlimps: 2, zeppelins: 1, bombDepots: 0, bridges: [1, 2] },
  { id: 'classic_s9', index: 8, actIndex: 3, actSalvageBps: 16_000, trackId: 'bgm_sector2', bossTrackId: BGM_BOSS_SECTOR, techTier: 3,
    bossId: 'boss_s5_cryo_carrier', clearXpReward: 280, hpScaleBps: 34_500, totalScrollPx: 4_800, rows: 300,
    parWeaponLevel: 6, soloEnemies: [166, 178], redBlimps: 2, zeppelins: 0, bombDepots: 1, bridges: [1, 2] },
  { id: 'classic_s10', index: 9, actIndex: 3, actSalvageBps: 16_000, trackId: 'bgm_sector6', bossTrackId: 'bgm_boss_otakebi', techTier: 3,
    bossId: 'boss_s6_otakebi', clearXpReward: 320, hpScaleBps: 39_000, totalScrollPx: 4_800, rows: 300,
    parWeaponLevel: 6, soloEnemies: [172, 186], redBlimps: 2, zeppelins: 0, bombDepots: 0, bridges: [1, 2] },
];

const LANDSHIP_MOUNTS = [
  { offsetXFx: 0, offsetYFx: -1_536 },
  { offsetXFx: 0, offsetYFx: 1_280 },
] as const;
const CRUISER_MOUNTS = [
  { offsetXFx: 0, offsetYFx: -3_712 },
  { offsetXFx: 0, offsetYFx: 2_816 },
] as const;

const HEAVY_HULL_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>(['enemy_heavy_landship', 'enemy_heavy_cruiser', 'enemy_super_bomber']);
const WIDE_FOOTPRINT_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>([
  'enemy_heavy_landship',
  'enemy_heavy_cruiser',
  'enemy_destructible_hangar',
  'enemy_destructible_bridge',
]);
/** Economy carriers never scale with stage HP (same exemption family as the core pacing gates). */
const ECONOMY_HP = 10_000;
const BRIDGE_TILE = 7;
const MAX_INTER_SPAWN_GAP_PX = 120;
const MAX_TAIL_PX = 140;
const MAX_FIRST_SPAWN_PX = 48;
const MIN_HANGAR_SPACING_PX = 500;
const MINI_BOSS_SCROLL_BPS: readonly [number, number] = [6_500, 7_200];
const MAX_MINI_BOSS_TTK_SEC = 12;
/** Elites are real set pieces (several volleys), tuned so a par pilot kills them inside their kill window. */
const MIN_MINI_BOSS_TTK_SEC = 1.2;
/** Ground metatile rows that must stay free of ground spawns on the Sky Fortress (cloud abyss). */
const S10_GROUND_FREE_ROWS: readonly (readonly [number, number])[] = [[0, 32], [266, 299]];

function scrollMapOf(sector: SectorDef<ClassicSectorId>): ScrollMapSegmentDef {
  const [first] = sector.segments;
  if (first === undefined || first.kind !== 'scroll_map') throw new Error(`${sector.id} missing scroll_map`);
  return first;
}

function eventsOf(sector: SectorDef<ClassicSectorId>): readonly ScrollSpawnEventDef[] {
  return scrollMapOf(sector).events;
}

function isSoloT0(ev: ScrollSpawnEventDef): boolean {
  return ev.coopOnly !== true && (ev.minThreatRank ?? 0) === 0;
}

function isExemptFromHpScale(enemyId: EnemyId): boolean {
  if (enemyId === 'enemy_retrofit_zeppelin') return true;
  const def = ENEMIES[enemyId];
  const drop = def.guaranteedDrop;
  if (drop === 'power' || drop === 'retrofit_crate' || drop === 'blueprint_fragment') return true;
  return def.tags.includes('supply');
}

/** Effective scroll distance of member `i` (members trail their anchor by `spacingTicks` scroll px at 1 px/tick). */
function memberScrollPx(ev: ScrollSpawnEventDef, i: number): number {
  return ev.atScrollPx + i * ev.spacingTicks;
}

function memberXFracBps(ev: ScrollSpawnEventDef, i: number): number {
  return Math.max(500, Math.min(9_500, ev.xFracBps + i * ev.xStepBps));
}

/** Metatile row under a top-edge ground spawn (1:1 with `AuthoredTileTerrainField.sampleSurface`). */
function rowAtScroll(scrollPx: number, rows: number): number {
  return Math.min(rows - 1, Math.max(0, Math.floor((scrollPx + 360) / 16)));
}

/** Required surface class for a ground-layer event and the tile every footprint column must satisfy. */
function surfaceOk(sectorId: ClassicSectorId, ev: ScrollSpawnEventDef, xFracBps: number, scrollPx: number): boolean {
  const tile = classicTileAtScroll(sectorId, xFracBps, scrollPx);
  if (ev.enemyId === 'enemy_destructible_bridge') return tile === BRIDGE_TILE;
  if (ENEMIES[ev.enemyId].surface === 'sea') return isClassicWaterTile(tile);
  return isClassicSolidLandTile(tile);
}

/* ------------------------------------------------------------------ */
/* 1. Locked stage table                                               */
/* ------------------------------------------------------------------ */

describe('C2-Stages6to10 — locked stage table', () => {
  it('matches the exact Stage 6–10 table (identity, acts, OST, tech tier, boss, XP, HP scale, scroll span, tilemap)', () => {
    expect(Object.keys(CLASSIC_STAGES_6_TO_10)).toEqual([...STAGE_IDS]);
    for (const [i, exp] of EXPECTED.entries()) {
      const sector = STAGES[i]!;
      expect(sector.id, exp.id).toBe(exp.id);
      expect(sector.index, exp.id).toBe(exp.index);
      expect(sector.actIndex, exp.id).toBe(exp.actIndex);
      expect(sector.actSalvageBps, exp.id).toBe(exp.actSalvageBps);
      expect(sector.trackId, exp.id).toBe(exp.trackId);
      expect(sector.bossTrackId, exp.id).toBe(exp.bossTrackId);
      expect(sector.techTier, exp.id).toBe(exp.techTier);
      expect(sector.bossId, exp.id).toBe(exp.bossId);
      expect(sector.clearNoHitBonusSalvage, exp.id).toBe(10);
      expect(sector.clearXpReward, exp.id).toBe(exp.clearXpReward);
      expect(sector.displayName, exp.id).toBe(exp.id === 'classic_s6' ? 'IRON HARBOR' : exp.id === 'classic_s7' ? 'FROZEN AIRBASE' : exp.id === 'classic_s8' ? 'FOUNDRY CITADEL' : exp.id === 'classic_s9' ? 'DREADNOUGHT FLEET' : 'SKY FORTRESS');
      expect(sector.tilemap, exp.id).toBe(CLASSIC_TILEMAPS[exp.id]);
      expect(CLASSIC_STAGE_ROWS[exp.id], exp.id).toBe(exp.rows);
      expect(sector.tilemap!.rows * sector.tilemap!.rowHeightPx, exp.id).toBe(exp.totalScrollPx);
      expect(CONTENT_REGISTRY.bosses[exp.bossId].id, exp.id).toBe(exp.bossId);
    }
    // Strictly escalating Act II -> Act III climax: HP scale and enemy budget climb monotonically.
    for (let i = 1; i < EXPECTED.length; i++) {
      expect(EXPECTED[i]!.hpScaleBps).toBeGreaterThan(EXPECTED[i - 1]!.hpScaleBps);
      expect(EXPECTED[i]!.soloEnemies[0]).toBeGreaterThan(EXPECTED[i - 1]!.soloEnemies[0]);
    }
  });

  it('builds every stage from exactly [scroll_map, boss] with the locked speeds, spans and boss entry', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const sector = STAGES[i]!;
      expect(sector.segments.map((s) => s.kind), exp.id).toEqual(['scroll_map', 'boss']);
      const map = scrollMapOf(sector);
      expect(map.index, exp.id).toBe(0);
      expect(map.scrollSpeedFx, exp.id).toBe(SCROLL_BASE_FX);
      expect(map.totalScrollPx, exp.id).toBe(exp.totalScrollPx);
      expect(sector.segments[1], exp.id).toEqual({ kind: 'boss', index: 1, bossId: exp.bossId, entryTicks: 120 });
      for (const ev of map.events) {
        expect(ev.atScrollPx, `${exp.id} ${ev.enemyId}`).toBeGreaterThanOrEqual(0);
        expect(ev.atScrollPx, `${exp.id} ${ev.enemyId}`).toBeLessThan(exp.totalScrollPx);
        expect(ev.count, `${exp.id} ${ev.enemyId}`).toBeGreaterThan(0);
        expect(ev.spacingTicks, `${exp.id} ${ev.enemyId}`).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(ev.atScrollPx) && Number.isInteger(ev.hpScaleBps), `${exp.id} integers`).toBe(true);
        expect(ENEMIES[ev.enemyId], `${exp.id} ${ev.enemyId}`).toBeDefined();
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* 2. Strict tile-surface alignment                                    */
/* ------------------------------------------------------------------ */

describe('C2-Stages6to10 — strict tile-surface alignment', () => {
  it('lands every ground / sea / bridge spawn (all members) on its required tile surface with the wide-unit footprint', () => {
    let groundSpawns = 0;
    let seaSpawns = 0;
    let bridgeSpawns = 0;
    for (const sector of STAGES) {
      const rows = sector.tilemap!.rows;
      for (const ev of eventsOf(sector)) {
        const def = ENEMIES[ev.enemyId];
        if (def.layer !== 'ground') continue;
        const wide = WIDE_FOOTPRINT_IDS.has(ev.enemyId);
        for (let i = 0; i < ev.count; i++) {
          const scrollPx = memberScrollPx(ev, i);
          const xFrac = memberXFracBps(ev, i);
          const col = Math.floor((xFrac * 20) / 10_000);
          const row = rowAtScroll(scrollPx, rows);
          const label = `${sector.id} ${ev.enemyId}@${ev.atScrollPx} member ${i} (r${row} c${col})`;
          for (let dc = wide ? -1 : 0; dc <= (wide ? 1 : 0); dc++) {
            const c = col + dc;
            if (c < 0 || c > 19) continue;
            expect(surfaceOk(sector.id, ev, c * 500 + 250, scrollPx), `${label} footprint col ${c}`).toBe(true);
          }
          groundSpawns += 1;
          if (def.surface === 'sea') seaSpawns += 1;
          if (ev.enemyId === 'enemy_destructible_bridge') bridgeSpawns += 1;
        }
      }
    }
    // Every stage fields naval units on real water and a destructible bridge on a real BRIDGE crossing.
    expect(seaSpawns).toBeGreaterThan(0);
    expect(bridgeSpawns).toBeGreaterThanOrEqual(5);
    expect(groundSpawns).toBeGreaterThan(150);
  });

  it('keeps Stage 10 ground-free on the cloud-abyss ascent (r0..32) and the open cloud-sea finale (r266..299)', () => {
    const s10 = CLASSIC_STAGES_6_TO_10.classic_s10;
    const rows = s10.tilemap!.rows;
    let groundSpawns = 0;
    for (const ev of eventsOf(s10)) {
      if (ENEMIES[ev.enemyId].layer !== 'ground') continue;
      for (let i = 0; i < ev.count; i++) {
        const row = rowAtScroll(memberScrollPx(ev, i), rows);
        for (const [r0, r1] of S10_GROUND_FREE_ROWS) {
          expect(row < r0 || row > r1, `${ev.enemyId}@${ev.atScrollPx} member ${i} lands on cloud-abyss row ${row}`).toBe(true);
        }
        groundSpawns += 1;
      }
    }
    expect(groundSpawns).toBeGreaterThan(0);
  });

  it('sorts events by scroll distance ascending', () => {
    for (const sector of STAGES) {
      const events = eventsOf(sector);
      for (let i = 1; i < events.length; i++) {
        expect(events[i]!.atScrollPx, `${sector.id}[${i}]`).toBeGreaterThanOrEqual(events[i - 1]!.atScrollPx);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Budget & economy invariants                                      */
/* ------------------------------------------------------------------ */

describe('C2-Stages6to10 — budget & economy invariants', () => {
  it('escalates Solo T0 stage enemies cleanly across the Act II -> Act III climax', () => {
    const counts = STAGES.map((sector) => eventsOf(sector).filter(isSoloT0).reduce((sum, ev) => sum + ev.count, 0));
    for (const [i, exp] of EXPECTED.entries()) {
      expect(counts[i], exp.id).toBeGreaterThanOrEqual(exp.soloEnemies[0]);
      expect(counts[i], exp.id).toBeLessThanOrEqual(exp.soloEnemies[1]);
    }
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]!);
  });

  it('applies the exact stage HP scale with strict 10_000 exemptions on the economy carriers', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      for (const ev of eventsOf(STAGES[i]!)) {
        const label = `${exp.id} ${ev.enemyId}@${ev.atScrollPx}`;
        if (ev.isMiniBoss === true) {
          expect(ev.hpScaleBps, label).toBeGreaterThan(exp.hpScaleBps);
          continue;
        }
        expect(ev.hpScaleBps, label).toBe(isExemptFromHpScale(ev.enemyId) ? ECONOMY_HP : exp.hpScaleBps);
      }
    }
  });

  it('paces every stage: first solo spawn <= 48 px, max inter-spawn gap <= 120 px, tail before the boss <= 140 px', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const anchors = eventsOf(STAGES[i]!).filter(isSoloT0).map((ev) => ev.atScrollPx);
      expect(anchors[0], `${exp.id} first spawn`).toBeLessThanOrEqual(MAX_FIRST_SPAWN_PX);
      for (let a = 1; a < anchors.length; a++) {
        expect(anchors[a]! - anchors[a - 1]!, `${exp.id} gap at ${anchors[a]}`).toBeLessThanOrEqual(MAX_INTER_SPAWN_GAP_PX);
      }
      expect(exp.totalScrollPx - anchors[anchors.length - 1]!, `${exp.id} tail`).toBeLessThanOrEqual(MAX_TAIL_PX);
    }
  });

  it('carries the locked Red Blimp / Retrofit Zeppelin / Bomb Depot / Fuel Depot economy', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const events = eventsOf(STAGES[i]!);
      const blimps = events.filter((e) => e.enemyId === 'enemy_red_blimp');
      expect(blimps, exp.id).toHaveLength(exp.redBlimps);
      for (const b of blimps) {
        expect(b.hpScaleBps).toBe(ECONOMY_HP);
        expect(b.path).toBe('hover_then_leave');
        expect(b.guaranteedDrop).toBe('power');
        expect(new Set(blimps.map((x) => x.atScrollPx)).size, `${exp.id} blimps spread out`).toBe(blimps.length);
      }
      const zeppelins = events.filter((e) => e.enemyId === 'enemy_retrofit_zeppelin');
      expect(zeppelins, exp.id).toHaveLength(exp.zeppelins);
      for (const z of zeppelins) {
        expect(z.hpScaleBps).toBe(ECONOMY_HP);
        expect(z.guaranteedDrop).toBe('retrofit_crate');
        // Mid-stage (~52% scroll) Retrofit draft.
        const bps = divTrunc(z.atScrollPx * 10_000, exp.totalScrollPx);
        expect(bps, `${exp.id} zeppelin at ${bps} bps`).toBeGreaterThanOrEqual(5_000);
        expect(bps).toBeLessThanOrEqual(5_400);
      }
      const depots = events.filter((e) => e.enemyId === 'enemy_bomb_depot');
      expect(depots, exp.id).toHaveLength(exp.bombDepots);
      for (const d of depots) {
        expect(d.hpScaleBps).toBe(ECONOMY_HP);
        expect(d.guaranteedDrop ?? ENEMIES.enemy_bomb_depot.guaranteedDrop).toBe('bomb');
        expect(d.path).toBe('scroll_ground');
      }
      const fuel = events.filter((e) => e.enemyId === 'enemy_fuel_depot');
      expect(fuel.length, `${exp.id} fuel depots`).toBeGreaterThanOrEqual(2);
      expect(fuel.length, `${exp.id} fuel depots`).toBeLessThanOrEqual(3);
      for (const f of fuel) expect(f.hpScaleBps).toBe(ECONOMY_HP);
    }
  });

  it('fields 2–3 well-spaced destructible hangars (>= 500 px apart) and 1–2 destructible bridges per stage', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const events = eventsOf(STAGES[i]!);
      const hangars = events.filter((e) => e.enemyId === 'enemy_destructible_hangar').map((e) => e.atScrollPx).sort((a, b) => a - b);
      expect(hangars.length, `${exp.id} hangars`).toBeGreaterThanOrEqual(2);
      expect(hangars.length, `${exp.id} hangars`).toBeLessThanOrEqual(3);
      for (let h = 1; h < hangars.length; h++) {
        expect(hangars[h]! - hangars[h - 1]!, `${exp.id} hangar spacing`).toBeGreaterThanOrEqual(MIN_HANGAR_SPACING_PX);
      }
      const bridges = events.filter((e) => e.enemyId === 'enemy_destructible_bridge');
      expect(bridges.length, `${exp.id} bridges`).toBeGreaterThanOrEqual(exp.bridges[0]);
      expect(bridges.length, `${exp.id} bridges`).toBeLessThanOrEqual(exp.bridges[1]);
    }
  });

  it('mounts 2 Heavy Multi-Turret Vehicles per stage with socket-exact turret pods (flying fortresses carry none)', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const events = eventsOf(STAGES[i]!);
      const heavies = events.filter((e) => HEAVY_HULL_IDS.has(e.enemyId) && e.isMiniBoss !== true);
      expect(heavies.length, `${exp.id} heavy vehicles`).toBe(2);
      for (const ev of events) {
        const label = `${exp.id} ${ev.enemyId}@${ev.atScrollPx}`;
        if (ev.enemyId === 'enemy_heavy_landship') {
          expect(ev.linkedTurrets, label).toEqual(LANDSHIP_MOUNTS);
          expect(ev.path, label).toBe('scroll_ground');
        } else if (ev.enemyId === 'enemy_heavy_cruiser') {
          expect(ev.linkedTurrets, label).toEqual(CRUISER_MOUNTS);
          expect(ev.path, label).toBe('sea_drift');
        } else if (ev.enemyId === 'enemy_super_bomber') {
          // The flying fortress hull paints no ground turret sockets; an elite bomber holds station mid-screen.
          expect(ev.linkedTurrets, label).toBeUndefined();
          expect(ev.path, label).toBe(ev.isMiniBoss === true ? 'rail' : 'spline');
        } else {
          expect(ev.linkedTurrets, label).toBeUndefined();
        }
      }
      // Every stage fields at least one turret-linked ground vehicle (landship or cruiser).
      expect(events.some((e) => e.linkedTurrets !== undefined), `${exp.id} linked vehicle`).toBe(true);
    }
  });

  it('tracks 6–7 air squadrons per stage (unique ids 1..7, medal_cache only, left + right mirror pincers)', () => {
    for (const sector of STAGES) {
      const events = eventsOf(sector);
      const formed = events.filter((e) => e.formationId !== undefined);
      const ids = [...new Set(formed.map((e) => e.formationId!))].sort((a, b) => a - b);
      expect(ids.length, `${sector.id} squadrons`).toBeGreaterThanOrEqual(6);
      expect(ids.length, `${sector.id} squadrons`).toBeLessThanOrEqual(7);
      expect(ids, `${sector.id} squadron ids`).toEqual(ids.map((_, i) => i + 1));
      let mirrorPairs = 0;
      for (const id of ids) {
        const members = formed.filter((e) => e.formationId === id);
        expect(members.reduce((sum, e) => sum + e.count, 0), `${sector.id} formation ${id}`).toBeGreaterThanOrEqual(2);
        const edges = new Set<number>();
        for (const m of members) {
          expect(m.formationBonusDrop, `${sector.id} formation ${id}`).toBe('medal_cache');
          expect(ENEMIES[m.enemyId].layer, `${sector.id} formation ${id}`).toBe('air');
          expect(m.path, `${sector.id} formation ${id}`).toBe('spline');
          const start = BUILTIN_FLIGHT_PATHS[m.splineId as (typeof FLIGHT_PATH_IDS)[number]]!.startXFx ?? 0;
          edges.add(start < 0 ? -1 : start > PLAYFIELD_W_FX ? 1 : 0);
        }
        if (edges.has(-1) && edges.has(1)) mirrorPairs += 1;
      }
      expect(mirrorPairs, `${sector.id} mirror pincers`).toBeGreaterThanOrEqual(1);
      // Supply carriers and ground units never masquerade as squadrons.
      for (const ev of events) {
        if (ev.enemyId === 'enemy_red_blimp' || ENEMIES[ev.enemyId].layer === 'ground') {
          expect(ev.formationId, `${sector.id} ${ev.enemyId}`).toBeUndefined();
        }
      }
    }
  });

  it('flies every air wave on a built-in off-screen spline with zero on-screen pop-in', () => {
    let splineMembers = 0;
    for (const sector of STAGES) {
      for (const ev of eventsOf(sector)) {
        // Every regular air wave flies a spline; only the hover / hold elites and economy balloons do not.
        if (ENEMIES[ev.enemyId].layer === 'air' && ev.isMiniBoss !== true && ev.guaranteedDrop === undefined) {
          expect(ev.path, `${sector.id} ${ev.enemyId}@${ev.atScrollPx}`).toBe('spline');
        }
        if (ev.path !== 'spline') continue;
        const label = `${sector.id} ${ev.enemyId}@${ev.atScrollPx}`;
        expect(ev.xFracBps, label).toBe(-1);
        expect(ev.entryOffsetFx, label).toBe(0);
        expect(ev.splineId !== undefined && (FLIGHT_PATH_IDS as readonly string[]).includes(ev.splineId), `${label} builtin spline`).toBe(true);
        const path = BUILTIN_FLIGHT_PATHS[ev.splineId as (typeof FLIGHT_PATH_IDS)[number]]!;
        expect(path.startXFx, label).toBeDefined();
        expect(path.startYFx, label).toBeDefined();
        // Left-edge paths stagger further left, right-edge paths further right: no member drifts on-screen.
        if (path.startXFx! < 0) expect(ev.xStepBps, `${label} left-edge stagger`).toBeLessThanOrEqual(0);
        if (path.startXFx! > PLAYFIELD_W_FX) expect(ev.xStepBps, `${label} right-edge stagger`).toBeGreaterThanOrEqual(0);
        const radiusFx = ENEMIES[ev.enemyId].hitboxRadiusFx;
        for (let i = 0; i < ev.count; i++) {
          splineMembers += 1;
          // 1:1 with `spawnEnemyFromEvent` + `clearPlayfieldEdgeFx`.
          let x = path.startXFx! + i * ev.xStepBps;
          if (x < 0) x = Math.min(x, -radiusFx - 1);
          if (x > PLAYFIELD_W_FX) x = Math.max(x, PLAYFIELD_W_FX + radiusFx + 1);
          let y = path.startYFx!;
          if (y < 0) y = Math.min(y, -radiusFx - 1);
          if (y > PLAYFIELD_H_FX) y = Math.max(y, PLAYFIELD_H_FX + radiusFx + 1);
          const onScreen = x >= 0 && x <= PLAYFIELD_W_FX && y >= 0 && y <= PLAYFIELD_H_FX;
          expect(onScreen, `${label} member ${i} pops in on-screen (x=${x}, y=${y})`).toBe(false);
        }
      }
    }
    expect(splineMembers).toBeGreaterThan(400);
  });

  it('layers 2–3 co-op-only air flank waves and 1–2 Threat-Rank-1 waves per stage', () => {
    for (const sector of STAGES) {
      const events = eventsOf(sector);
      const coop = events.filter((e) => e.coopOnly === true);
      expect(coop.length, `${sector.id} coop waves`).toBeGreaterThanOrEqual(2);
      expect(coop.length, `${sector.id} coop waves`).toBeLessThanOrEqual(3);
      for (const c of coop) expect(ENEMIES[c.enemyId].layer, `${sector.id} coop ${c.enemyId}`).toBe('air');
      const threat = events.filter((e) => (e.minThreatRank ?? 0) >= 1);
      expect(threat.length, `${sector.id} threat waves`).toBeGreaterThanOrEqual(1);
      expect(threat.length, `${sector.id} threat waves`).toBeLessThanOrEqual(2);
      for (const t of threat) expect(ENEMIES[t.enemyId].layer, `${sector.id} threat ${t.enemyId}`).toBe('air');
    }
  });

  it('fields 1 Elite Mini-Boss per stage at 65–72% scroll with par TTK <= 12 s at the expected weapon level', () => {
    const spread = CONTENT_REGISTRY.weapons.wpn_spread;
    for (const [i, exp] of EXPECTED.entries()) {
      const miniBosses = eventsOf(STAGES[i]!).filter((e) => e.isMiniBoss === true);
      expect(miniBosses, exp.id).toHaveLength(1);
      const mb = miniBosses[0]!;
      expect(mb.guaranteedDrop, exp.id).toBe('medal_cache');
      const bps = divTrunc(mb.atScrollPx * 10_000, exp.totalScrollPx);
      expect(bps, `${exp.id} mini-boss at ${bps} bps`).toBeGreaterThanOrEqual(MINI_BOSS_SCROLL_BPS[0]);
      expect(bps, `${exp.id} mini-boss at ${bps} bps`).toBeLessThanOrEqual(MINI_BOSS_SCROLL_BPS[1]);
      const def = ENEMIES[mb.enemyId];
      const hpSub = scaleBps(def.maxHpSub, mb.hpScaleBps);
      const tier = getWeaponTier(spread, exp.parWeaponLevel);
      let perVolley = 0;
      for (const em of tier.emitters) perVolley += em.damageSub * em.count;
      const rawDpsSub = divTrunc(perVolley * TICK_HZ, tier.cooldownTicks);
      const effDpsSub = scaleBps(rawDpsSub, 10_000 - def.armorBps);
      const parTtkSec = hpSub / Math.max(1, effDpsSub);
      expect(parTtkSec, `${exp.id} mini-boss ${mb.enemyId} par TTK=${parTtkSec.toFixed(1)}s`).toBeLessThanOrEqual(MAX_MINI_BOSS_TTK_SEC);
      expect(parTtkSec, `${exp.id} mini-boss ${mb.enemyId} is a real elite (TTK >= 1.2s)`).toBeGreaterThanOrEqual(MIN_MINI_BOSS_TTK_SEC);
      // Elites are pod-free hulls: their linked turret pods would otherwise scale with the elite HP budget.
      expect(mb.linkedTurrets, `${exp.id} mini-boss mounts`).toBeUndefined();
      // Elite mini-bosses hold the mid-screen kill window (`rail` / `sea_drift`) or hover (`hover_then_leave`).
      expect(['rail', 'sea_drift', 'hover_then_leave'], exp.id).toContain(mb.path);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 4. Real live playability — baseline bot, Stages 6 -> 10 -> Otakebi  */
/* ------------------------------------------------------------------ */

const overlayOrder: readonly ClassicSectorId[] = [...CLASSIC_SECTOR_ORDER];
const LAST_SECTOR_INDEX = overlayOrder.length - 1; // classic_s10 sits at campaign index 9
const STEP_OPTS = { maxSectorIndex: LAST_SECTOR_INDEX } as const;
const RUN_SEED = 20261207;
const MAX_RUN_TICKS = 80_000;
const EXPECTED_BOSSES: readonly BossId[] = EXPECTED.map((e) => e.bossId);
/** Act II hands over 2 of the 5 pips needed for Lv 5 -> 6: the three Stage 6 Red Blimps finish the climb. */
const ARRIVAL_P_PROGRESS = 2;

/**
 * Temporary registry overlay carrying Stages 6–10 (the base registry is never touched). The registry type
 * declares a full 10-stage `classicSectors` record; this seat only owns 6–10, so the partial map is widened
 * here — the run launches at `classic_s6` (campaign index 5) and only ever resolves the five authored stages.
 */
function buildOverlayRegistry(): ContentRegistry {
  const overlay = {
    ...CONTENT_REGISTRY,
    classicSectors: CLASSIC_STAGES_6_TO_10 as unknown as Record<ClassicSectorId, SectorDef<ClassicSectorId>>,
    classicSectorOrder: overlayOrder,
  };
  return { ...overlay, contentHash: computeContentHash(overlay) };
}

function launchWorld(registry: ContentRegistry, weaponId: WeaponId): WorldState {
  const loadout = resolvePlayerLoadout(createStarterPilotLoadout(weaponId), registry);
  const world = createWorldState({
    contentHash: registry.contentHash,
    runSeed: RUN_SEED,
    mode: 'solo',
    sectorId: 'classic_s6',
    sectorIndex: 5,
    loadouts: [loadout, null],
    // Par level: Lv 5 at Stage 6 (2/5 pips banked from Act II), climbing to Lv 6 on the Stage 6 Red Blimps.
    startWeaponLevel: 5,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules: { maxWeaponLevel: 6, startSectorIndex: 5, maxSectorIndex: LAST_SECTOR_INDEX },
  });
  initSectorTimeline(world, 'classic_s6', 5, registry);
  world.players[0]!.pProgress = ARRIVAL_P_PROGRESS;
  return world;
}

interface StageTelemetry {
  readonly sectorId: ClassicSectorId;
  readonly startTick: number;
  readonly clearTick: number;
  readonly bossSpawnTick: number;
  readonly bossId: BossId | null;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly stageSpawns: number;
  readonly groundSpawns: number;
  readonly splineSpawns: number;
  readonly miniBossKilled: number;
  readonly miniBossEscaped: number;
}

/**
 * Per-tick observer: re-verifies every live spawn against the landmark tilemap (ground units) and the
 * off-screen entry law (spline fliers), counts distinct spawns per stage, and settles every Elite Mini-Boss
 * as killed or escaped (an elite seen leaving the playfield while still alive escaped its kill window).
 */
class LiveObserver {
  private readonly seen = new Set<number>();
  private readonly miniBoss = new Map<number, { enemyId: string; entered: boolean; offscreen: boolean }>();
  stageSpawns = 0;
  groundSpawns = 0;
  splineSpawns = 0;
  miniBossKilled = 0;
  miniBossEscaped = 0;

  resetStage(): void {
    this.stageSpawns = 0;
    this.groundSpawns = 0;
    this.splineSpawns = 0;
    this.miniBossKilled = 0;
    this.miniBossEscaped = 0;
    this.miniBoss.clear();
  }

  observe(world: WorldState, registry: ContentRegistry): void {
    const pool = world.pools.enemies;
    const sectorId = world.timeline.sectorId as ClassicSectorId;
    const scrollPx = divTrunc(world.timeline.segmentScrollPxFx, FX_SCALE);
    const liveMiniBosses = new Set<number>();
    for (let i = 0; i < pool.length; i++) {
      const e = pool[i]!;
      if (!e.active || e.bossPartId !== null) continue;
      if (e.isMiniBoss) {
        liveMiniBosses.add(e.uid);
        const record = this.miniBoss.get(e.uid) ?? { enemyId: e.enemyId ?? '?', entered: false, offscreen: false };
        if (e.y >= 0 && e.y <= PLAYFIELD_H_FX) record.entered = true;
        // Hover elites enter from above the top edge: only a unit that already reached the playfield and then
        // left it while still alive has escaped its kill window.
        if (record.entered && (e.y < 0 || e.y > PLAYFIELD_H_FX)) record.offscreen = true;
        this.miniBoss.set(e.uid, record);
      }
      if (e.parentEnemyUid >= 0 || this.seen.has(e.uid)) continue;
      this.seen.add(e.uid);
      this.stageSpawns += 1;
      if (e.enemyId === null || !(e.enemyId in registry.enemies)) throw new Error(`tick ${world.tick}: unknown EnemyId ${e.enemyId}`);
      const def = registry.enemies[e.enemyId!];
      const where = `tick ${world.tick} ${sectorId} ${e.enemyId} uid ${e.uid} (x=${e.x}, y=${e.y})`;
      if (def.layer === 'ground') {
        this.groundSpawns += 1;
        if (world.timeline.segmentKind !== 'scroll_map') throw new Error(`${where}: ground spawn outside a scroll_map`);
        const xFracBps = divTrunc(e.x * 10_000, PLAYFIELD_W_FX);
        const tile = classicTileAtScroll(sectorId, xFracBps, scrollPx);
        const ok = e.enemyId === 'enemy_destructible_bridge'
          ? tile === BRIDGE_TILE
          : def.surface === 'sea'
            ? isClassicWaterTile(tile)
            : isClassicSolidLandTile(tile);
        if (!ok) throw new Error(`${where}: ground spawn on tile ${tile} (${def.surface ?? 'land'})`);
        if (sectorId === 'classic_s10') {
          const row = rowAtScroll(scrollPx, CLASSIC_STAGE_ROWS.classic_s10);
          for (const [r0, r1] of S10_GROUND_FREE_ROWS) {
            if (row >= r0 && row <= r1) throw new Error(`${where}: ground spawn on cloud-abyss row ${row}`);
          }
        }
      } else if (e.path === 'spline') {
        this.splineSpawns += 1;
        const onScreen = e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX;
        if (onScreen) throw new Error(`${where}: spline member popped in on-screen`);
      }
    }
    for (const [uid, record] of this.miniBoss) {
      if (liveMiniBosses.has(uid)) continue;
      if (record.offscreen) this.miniBossEscaped += 1;
      else this.miniBossKilled += 1;
      this.miniBoss.delete(uid);
    }
  }
}

/** Auto-resolves every open Retrofit / Hades draft with `pick_0`; returns false when nothing progressed. */
function resolveRetrofitOffers(world: WorldState, registry: ContentRegistry, commands: RetrofitCommand[]): boolean {
  let progressed = false;
  while (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
    const hasChoice = world.retrofitOffer.options[0].length > 0 || world.retrofitOffer.draftOptions[0].length > 0;
    if (!world.retrofitOffer.confirmed[0] && hasChoice) {
      const cmd: RetrofitCommand = { atTick: world.tick, pilot: 0, action: 'pick_0' };
      if (!applyRetrofitCommand(world, cmd, registry)) break;
      commands.push(cmd);
      progressed = true;
      continue;
    }
    break;
  }
  return progressed;
}

interface CampaignResult {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly deaths: number;
  readonly finalWeaponLevel: number;
}

/** Flies the `baseline` Campaign bot from Stage 6 (Lv 5) through the whole overlay until Victory / GameOver. */
function runCampaign(registry: ContentRegistry, weaponId: WeaponId): CampaignResult {
  const world = launchWorld(registry, weaponId);
  const observer = new LiveObserver();
  const commands: RetrofitCommand[] = [];
  const stages: StageTelemetry[] = [];
  let current: { sectorId: ClassicSectorId; startTick: number; bossSpawnTick: number; bossId: BossId | null; bossDefeated: boolean; bossTimedOut: boolean } = {
    sectorId: 'classic_s6',
    startTick: 0,
    bossSpawnTick: -1,
    bossId: null,
    bossDefeated: false,
    bossTimedOut: false,
  };
  observer.resetStage();
  const settle = (tick: number): void => {
    stages.push({
      sectorId: current.sectorId,
      startTick: current.startTick,
      clearTick: tick,
      bossSpawnTick: current.bossSpawnTick,
      bossId: current.bossId,
      bossDefeated: current.bossDefeated,
      bossTimedOut: current.bossTimedOut,
      stageSpawns: observer.stageSpawns,
      groundSpawns: observer.groundSpawns,
      splineSpawns: observer.splineSpawns,
      miniBossKilled: observer.miniBossKilled,
      miniBossEscaped: observer.miniBossEscaped,
    });
  };
  for (let guard = 0; guard < MAX_RUN_TICKS && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    if (world.phase === 'RetrofitOffer') {
      if (!resolveRetrofitOffers(world, registry, commands)) break;
      continue;
    }
    if (world.phase !== 'Playing') break;
    const prevSectorIndex = world.timeline.sectorIndex;
    stepWorld(world, campaignBotInput('baseline', world, 0), 0, registry, STEP_OPTS);
    if (current.bossSpawnTick < 0 && world.boss.active) {
      current.bossSpawnTick = world.tick;
      if (world.boss.bossId === null) throw new Error(`active boss without an id in ${current.sectorId}`);
      current.bossId = world.boss.bossId;
    }
    if (world.boss.defeated || world.boss.timedOut) {
      current.bossDefeated = world.boss.defeated;
      current.bossTimedOut = world.boss.timedOut;
    }
    if (world.timeline.sectorIndex !== prevSectorIndex) {
      settle(world.tick);
      const nextId = world.timeline.sectorId as ClassicSectorId;
      if (!(STAGE_IDS as readonly string[]).includes(nextId)) throw new Error(`Classic campaign left the overlay into ${nextId}`);
      current = { sectorId: nextId, startTick: world.tick, bossSpawnTick: -1, bossId: null, bossDefeated: false, bossTimedOut: false };
      observer.resetStage();
    }
    observer.observe(world, registry);
  }
  settle(world.tick);
  return {
    world,
    stages,
    retrofitCommands: commands,
    deaths: world.players[0]!.stats.deaths,
    finalWeaponLevel: world.players[0]!.weaponLevel,
  };
}

describe('C2-Stages6to10 — live baseline bot: Stages 6 -> 10 -> Otakebi Victory', () => {
  const registry = buildOverlayRegistry();

  it('never touches the base registry: the overlay hash differs and the core sectors stay intact', () => {
    expect(registry.contentHash).not.toBe(CONTENT_REGISTRY.contentHash);
    expect(CONTENT_REGISTRY.classicSectors).toBeUndefined();
    expect(registry.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(overlayOrder.slice(5)).toEqual([...STAGE_IDS]);
    expect(registry.sectors).toBe(CONTENT_REGISTRY.sectors);
    expect(registry.sectorOrder).toBe(CONTENT_REGISTRY.sectorOrder);
    expect(buildOverlayRegistry().contentHash).toBe(registry.contentHash);
  });

  for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
    it(`baseline Lv 5->6 ${weaponId} clears all 5 stages & bosses with ZERO timeouts into Otakebi Victory, bit-identical across 2 runs`, { timeout: 600_000 }, () => {
      const first = runCampaign(registry, weaponId);
      const label = (r: CampaignResult): string =>
        r.stages.map((s) => `${s.sectorId}:${s.clearTick - s.startTick}t(boss=${s.clearTick - s.bossSpawnTick}t,def=${s.bossDefeated},to=${s.bossTimedOut},spawns=${s.stageSpawns})`).join(', ');
      expect(first.world.phase, `${weaponId} [${label(first)}]`).toBe('Victory');
      expect(first.stages.map((s) => s.sectorId), weaponId).toEqual([...STAGE_IDS]);
      expect(first.world.timeline.sectorIndex, weaponId).toBe(LAST_SECTOR_INDEX);
      expect(first.world.timeline.sectorId, weaponId).toBe('classic_s10');
      expect(first.world.boss.defeated, weaponId).toBe(true);
      expect(first.world.boss.timedOut, weaponId).toBe(false);
      expect(first.world.economy.trueClear, weaponId).toBe(true);
      expect(first.world.boss.bossId, weaponId).toBe('boss_s6_otakebi');
      for (const [i, s] of first.stages.entries()) {
        expect(s.bossId, `${weaponId} ${s.sectorId} boss id`).toBe(EXPECTED_BOSSES[i]);
        expect(s.bossDefeated, `${weaponId} ${s.sectorId} boss defeated`).toBe(true);
        expect(s.bossTimedOut, `${weaponId} ${s.sectorId} zero timeout`).toBe(false);
        expect(s.bossSpawnTick, `${weaponId} ${s.sectorId} boss spawned`).toBeGreaterThan(s.startTick);
        expect(s.stageSpawns, `${weaponId} ${s.sectorId} live spawns`).toBeGreaterThan(100);
        expect(s.groundSpawns, `${weaponId} ${s.sectorId} live ground spawns`).toBeGreaterThan(15);
        expect(s.splineSpawns, `${weaponId} ${s.sectorId} live spline spawns`).toBeGreaterThan(60);
        // The Elite Mini-Boss is a fair, killable set piece: the par bot never lets one escape its window.
        expect(s.miniBossKilled, `${weaponId} ${s.sectorId} elite mini-boss killed`).toBe(1);
        expect(s.miniBossEscaped, `${weaponId} ${s.sectorId} elite mini-boss escaped`).toBe(0);
      }
      expect(first.world.players[0]!.status, weaponId).toBe('Alive');
      expect(first.finalWeaponLevel, `${weaponId} reached Lv 6`).toBe(6);
      expect(first.retrofitCommands.length, `${weaponId} post-boss drafts`).toBeGreaterThanOrEqual(4);

      // The whole arc is a pure function of the content and the pilot policy.
      const second = runCampaign(registry, weaponId);
      expect(second.world.phase, weaponId).toBe('Victory');
      expect(second.world.tick, weaponId).toBe(first.world.tick);
      expect(second.stages, weaponId).toEqual(first.stages);
      expect(second.retrofitCommands, weaponId).toEqual(first.retrofitCommands);
      expect(second.deaths, weaponId).toBe(first.deaths);
      expect(computeStateHash(second.world), weaponId).toBe(computeStateHash(first.world));
      expect(serializeWorldState(second.world), weaponId).toEqual(serializeWorldState(first.world));

      console.log(
        `[C2-Stages6to10] ${weaponId}: clear ticks per stage = ${first.stages.map((s) => `${s.sectorId} ${s.clearTick - s.startTick}t (boss ${s.clearTick - s.bossSpawnTick}t)`).join(' | ')}; total ${first.world.tick}t; deaths ${first.deaths}; Lv ${first.finalWeaponLevel}`,
      );
    });
  }
});
