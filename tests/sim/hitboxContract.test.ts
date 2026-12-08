/**
 * Fire Sharker v0.7 — Phase 0 Seat 0A Player Hitbox Contract (IMPLEMENTATION_PLAN_V0.7.md §3.1).
 *
 * Characterizes the single uniform pilot collision radius on `v07-base`: every enemy bullet / capsule
 * beam (rail laser) collision in `combat.ts` uses `PLAYER_HITBOX_R_FX` (512 Fx = 2 px, inclusive).
 * Wave 3.1A rewires all 36 sites to the per-plane `pilotHitboxRadiusFx(p)` radii (`1.50..2.25 px`);
 * Wave 3.2A extends this file to the 5 planes.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { PilotLoadout } from '@content/saveTypes';
import { BGM_BOSS_SECTOR, type ContentRegistry, type SectorDef } from '@content/types';
import { FX_SCALE, PLAYER_HITBOX_R_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import { resolvePlayerLoadout } from '@sim/systems/progression';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMBAT_PATH = path.join(ROOT, 'src', 'sim', 'systems', 'combat.ts');
const PX = FX_SCALE;

/** Sector 1 with every scripted spawn removed so only the probe bullet exists. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusSalvage: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
};

const LOADOUT: PilotLoadout = {
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_spread',
  primaryEvolutionId: null,
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
};

function quietWorld(): WorldState {
  const resolved = resolvePlayerLoadout(LOADOUT, CONTENT_REGISTRY, { masteryBps: 0 });
  return createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 1,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
  });
}

interface ProbeOptions {
  readonly bulletRadiusFx: number;
  /** Capsule beam (rail laser) length in Fx; omitted for a standard bullet. */
  readonly beamLengthFx?: number;
  /** Capsule heading in Angle1024 units (0 = +x, 512 = −x). */
  readonly beamAngleAng?: number;
}

/** Stationary probe placed relative to P1 (zero velocity, no graze credit). */
function spawnProbe(world: WorldState, dxFx: number, dyFx: number, opts: ProbeOptions): EnemyBulletSlot {
  const p1 = world.players[0];
  const index = allocEnemyBullet(world);
  const bullet = world.pools.enemyBullets[index] as EnemyBulletSlot;
  bullet.x = p1.x + dxFx;
  bullet.y = p1.y + dyFx;
  bullet.vx = 0;
  bullet.vy = 0;
  bullet.radiusFx = opts.bulletRadiusFx;
  bullet.maxAgeTicks = 10_000;
  bullet.grazeEligible = false;
  if (opts.beamLengthFx !== undefined) {
    // `syncBoundBossBeams` cancels every beam without a live on-screen emitter, so park a stationary
    // source enemy 100 px above P1 (out of hull contact) and keep the capsule unbound at its own origin.
    const source = world.pools.enemies[allocEnemy(world)] as EnemySlot;
    source.enemyId = null;
    source.layer = 'ground';
    source.path = 'straight';
    source.x = p1.x;
    source.y = p1.y - 100 * PX;
    source.spawnX = source.x;
    source.spawnY = source.y;
    source.hpSub = 1_000_000;
    source.maxHpSub = source.hpSub;
    source.radiusFx = 4 * PX;
    source.attackTimers.length = 0;
    bullet.isBeam = true;
    bullet.shape = 'needle';
    bullet.lengthFx = opts.beamLengthFx;
    bullet.angleAng = opts.beamAngleAng ?? 0; // capsule extends from its origin along this heading
    bullet.bindToSource = false;
    bullet.sourceEnemyUid = source.uid;
  }
  return bullet;
}

interface ProbeResult {
  readonly hit: boolean;
  readonly bulletActive: boolean;
}

/** One quiet tick with the probe in place; a hit is a shield shatter / i-frames / non-Alive status. */
function probe(dxFx: number, dyFx: number, opts: ProbeOptions): ProbeResult {
  const world = quietWorld();
  const p1 = world.players[0];
  expect(p1.iFrames).toBe(0);
  const bullet = spawnProbe(world, dxFx, dyFx, opts);
  stepWorld(world, 0, 0, QUIET_REGISTRY);
  const hit = p1.shieldCharges < p1.loadout.maxShieldCharges || p1.iFrames > 0 || p1.status !== 'Alive';
  return { hit, bulletActive: bullet.active };
}

/* ------------------------------------------------------------------ */
/* Source contract                                                     */
/* ------------------------------------------------------------------ */

function combatAst(): ts.SourceFile {
  return ts.createSourceFile(COMBAT_PATH, readFileSync(COMBAT_PATH, 'utf8'), ts.ScriptTarget.Latest, true);
}

/** Identifier usages of `PLAYER_HITBOX_R_FX` outside import declarations. */
function countHitboxUsages(fileName: string): number {
  const sf = ts.createSourceFile(fileName, readFileSync(fileName, 'utf8'), ts.ScriptTarget.Latest, true);
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node) && node.text === 'PLAYER_HITBOX_R_FX') count += 1;
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return count;
}

describe('v0.7 Phase 0A — PLAYER_HITBOX_R_FX source contract on v07-base', () => {
  it('pins the uniform pilot collision radius to 512 Fx = 2.00 px (one radius for every pilot and airframe)', () => {
    expect(PLAYER_HITBOX_R_FX).toBe(512);
    expect(PLAYER_HITBOX_R_FX / PX).toBe(2);
  });

  it('every pilot-collision call in combat.ts routes its radius argument through PLAYER_HITBOX_R_FX (no literal radius)', () => {
    const sf = combatAst();
    const COLLISION_FNS = new Set(['touchesPilot', 'bulletTouchesPilot', 'pilotTouchesBox', 'circleHitsBox']);
    const constantCalls: string[] = [];
    const forwardingCalls: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const callee = ts.isIdentifier(node.expression) ? node.expression.text : node.expression.getText(sf);
        let usesConstant = false;
        let forwardsRadiusParam = false;
        let usesLiteral = false;
        const scan = (child: ts.Node): void => {
          if (ts.isIdentifier(child) && child.text === 'PLAYER_HITBOX_R_FX') usesConstant = true;
          if (ts.isIdentifier(child) && child.text === 'radiusFx') forwardsRadiusParam = true;
          if (ts.isNumericLiteral(child)) usesLiteral = true;
          ts.forEachChild(child, scan);
        };
        // Scan every argument: `bulletTouchesPilot(p, b, PLAYER_HITBOX_R_FX + b.radiusFx, swept)` trails a boolean.
        for (const argument of node.arguments) scan(argument);
        const at = `${callee} @ ${sf.getLineAndCharacterOfPosition(node.pos).line + 1}`;
        if (usesConstant) {
          // Every direct radius consumer is one of the 4 pilot collision predicates or `fxWithinRadius` (obstacle clearance).
          expect(COLLISION_FNS.has(callee) || callee === 'fxWithinRadius', at).toBe(true);
          expect(usesLiteral, `${at} literal radius`).toBe(false);
          constantCalls.push(at);
        } else if (forwardsRadiusParam && COLLISION_FNS.has(callee)) {
          expect(usesLiteral, `${at} literal radius`).toBe(false);
          forwardingCalls.push(at);
        } else if (COLLISION_FNS.has(callee)) {
          expect(usesConstant || forwardsRadiusParam, `${at} radius source`).toBe(true);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    // 13 collision-predicate radii + 2 `fxWithinRadius` obstacle-clearance checks = 15 call-argument usages,
    // plus the `isClearOfAirBossObstacles` clearance pad = 16 constant usages in combat.ts.
    expect(constantCalls).toHaveLength(15);
    // `pilotTouchesBox` recurses into `circleHitsBox` 3× forwarding its own `radiusFx` parameter.
    expect(forwardingCalls).toHaveLength(3);
    expect(countHitboxUsages(COMBAT_PATH)).toBe(16);
  });

  it('pins the 36 PLAYER_HITBOX_R_FX sites Wave 3.1A rewires: 16 combat.ts + 8 campaignBots + 3 sector1Bots + 9 engineWave1, nothing else outside the constants.ts definition', () => {
    const expected: Readonly<Record<string, number>> = {
      'src/sim/systems/combat.ts': 16,
      'tests/sim/bots/campaignBots.ts': 8,
      'tests/sim/bots/sector1Bots.ts': 3,
      'tests/sim/engineWave1.test.ts': 9,
    };
    const definition = path.join(ROOT, 'src', 'sim', 'constants.ts');
    const referencing = new Map<string, number>();
    const scanDir = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) {
          scanDir(full);
          continue;
        }
        if (!entry.endsWith('.ts') || full === definition || full === fileURLToPath(import.meta.url)) continue;
        const count = countHitboxUsages(full);
        if (count > 0) referencing.set(path.relative(ROOT, full), count);
      }
    };
    scanDir(path.join(ROOT, 'src'));
    scanDir(path.join(ROOT, 'tests'));
    expect(Object.fromEntries([...referencing].sort())).toEqual(expected);
    expect(countHitboxUsages(definition)).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Live collision contract                                             */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 0A — live pilot collision radius (bullet / capsule beam)', () => {
  it('a 0-radius bullet shatters exactly at 512 Fx (2 px) centre distance and misses at 513 Fx (inclusive boundary)', () => {
    for (const d of [0, 1, 256, 511, 512]) {
      const result = probe(d, 0, { bulletRadiusFx: 0 });
      expect(result.hit, `d=${d}`).toBe(true);
      expect(result.bulletActive, `d=${d} bullet consumed`).toBe(false);
    }
    for (const d of [513, 514, 768, 4 * PX]) {
      const result = probe(d, 0, { bulletRadiusFx: 0 });
      expect(result.hit, `d=${d}`).toBe(false);
      expect(result.bulletActive, `d=${d} bullet survives`).toBe(true);
    }
    // Control: an empty quiet tick never shatters.
    expect(probe(64 * PX, 0, { bulletRadiusFx: 0 }).hit).toBe(false);
  });

  it('the bullet radius adds to the pilot radius: a 256 Fx (1 px) bullet hits at 768 Fx and misses at 769 Fx', () => {
    expect(probe(768, 0, { bulletRadiusFx: 256 }).hit).toBe(true);
    expect(probe(769, 0, { bulletRadiusFx: 256 }).hit).toBe(false);
    // Diagonal probes obey the same circle: 360² + 360² = 259_200 ≤ 512² = 262_144, 363² × 2 = 263_538 > 262_144.
    expect(probe(360, 360, { bulletRadiusFx: 0 }).hit).toBe(true);
    expect(probe(363, 363, { bulletRadiusFx: 0 }).hit).toBe(false);
    expect(probe(384, 384, { bulletRadiusFx: 256 }).hit).toBe(true);
  });

  it('a capsule beam (rail laser) uses the same 512 Fx pilot radius at its perpendicular distance and persists after the hit', () => {
    const beamLength = 16 * PX;
    const beamStartDx = -8 * PX; // segment spans P1.x − 8 px … P1.x + 8 px
    for (const d of [0, 256, 512]) {
      const result = probe(beamStartDx, -d, { bulletRadiusFx: 0, beamLengthFx: beamLength });
      expect(result.hit, `beam d=${d}`).toBe(true);
      expect(result.bulletActive, `beam d=${d} persists`).toBe(true);
    }
    for (const d of [513, 600]) {
      const result = probe(beamStartDx, -d, { bulletRadiusFx: 0, beamLengthFx: beamLength });
      expect(result.hit, `beam d=${d}`).toBe(false);
      expect(result.bulletActive, `beam d=${d} persists`).toBe(true);
    }
    // Beyond the capsule's span the end-cap circle governs (beam heading −x so it never crosses P1):
    // a beam ending 512 Fx right of P1 still hits, 513 Fx misses. The start cap behaves identically.
    expect(probe(512 + beamLength, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength, beamAngleAng: 512 }).hit).toBe(true);
    expect(probe(513 + beamLength, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength, beamAngleAng: 512 }).hit).toBe(false);
    expect(probe(512, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength }).hit).toBe(true);
    expect(probe(513, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength }).hit).toBe(false);
  });
});
