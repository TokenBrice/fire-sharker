/**
 * Fire Sharker v0.7 — Per-Plane Pilot Hitbox Contract (Wave 3.2A; extends the Phase 0A uniform-radius oracle).
 *
 * Five weapon-bound aircraft carry distinct immutable hitboxes (`pilotHitboxRadiusFx(p)`, §2.1):
 * Wasp `384` (1.50 px), Lancer `448` (1.75 px), Shrike `448` (1.75 px), Fire Shark `512` (2.00 px),
 * Bulwark `576` (2.25 px). Every pilot-collision site in `combatCollisions.ts` (point bullets, capsule beams,
 * air-boss hull boxes / pods and the post-shatter `isClearOfAirBossObstacles` push-out) routes its
 * radius through the per-pilot `combatStats.hitboxRadiusFx`; no System Module ever changes it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { CONTENT_REGISTRY } from '@content/registry';
import { SYSTEM_MODULE_ORDER, isModuleEligibleForPlane, type SystemModuleId } from '@content/systemModules';
import type { ContentRegistry, SectorDef, WeaponId } from '@content/types';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { FX_SCALE, PLAYER_HITBOX_R_FX, PLAYER_MAX_X_FX, PLAYER_MAX_Y_FX, PLAYER_MIN_X_FX, PLAYER_MIN_Y_FX } from '@sim/constants';
import { clampInt, divTrunc, fxWithinRadius, intSqrt } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, type EnemyBulletSlot, type EnemySlot } from '@sim/state/pools';
import { pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import { createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { spawnBoss, stepBossAI } from '@sim/systems/boss';
import { stepCollisionsShatterAndBeacons } from '@sim/systems/combat';
import { installPilotModules } from '@sim/systems/refitOffer';
import { createTestRegistry } from './helpers/testRegistry';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SYSTEMS_DIR = path.join(ROOT, 'src', 'sim', 'systems');
const CONSTANTS_PATH = path.join(ROOT, 'src', 'sim', 'constants.ts');
const PX = FX_SCALE;
/** Post-shatter push-out clearance pad beyond the pilot hitbox (`BOSS_PUSH_CLEARANCE_FX` in `combatCollisions.ts`, 4 px). */
const PUSH_PAD_FX = 1_024;

/** The five aircraft in canonical Flight Deck order with their locked hitbox radii (Fx and hundredths of a px). */
const PLANES: Readonly<Record<WeaponId, { readonly hitboxFx: number; readonly hitboxHundredthsPx: number }>> = {
  wpn_seeker: { hitboxFx: 384, hitboxHundredthsPx: 150 },
  wpn_beam: { hitboxFx: 448, hitboxHundredthsPx: 175 },
  wpn_spread: { hitboxFx: 448, hitboxHundredthsPx: 175 },
  wpn_flamer: { hitboxFx: 512, hitboxHundredthsPx: 200 },
  wpn_flame: { hitboxFx: 576, hitboxHundredthsPx: 225 },
  wpn_chakram: { hitboxFx: 448, hitboxHundredthsPx: 175 },
};
const PLANE_LABEL: Readonly<Record<WeaponId, string>> = {
  wpn_seeker: 'Volt Wasp',
  wpn_beam: 'Prism Lancer',
  wpn_spread: 'Cyan Shrike',
  wpn_flamer: 'Fire Shark',
  wpn_flame: 'Iron Bastion',
  wpn_chakram: 'Cobalt Glaive',
};

/** Sector 1 with every scripted spawn removed so only the probe bullet exists. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss_act',
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = createTestRegistry({
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
});

function quietWorld(weaponId: WeaponId, modules: readonly SystemModuleId[] = []): WorldState {
  const world = createWorldState({
    contentHash: QUIET_REGISTRY.contentHash,
    runSeed: 1,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    registry: QUIET_REGISTRY,
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    weapons: [weaponId, null],
  });
  if (modules.length > 0) installPilotModules(world.players[0], modules, QUIET_REGISTRY);
  return world;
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
function probe(weaponId: WeaponId, dxFx: number, dyFx: number, opts: ProbeOptions): ProbeResult {
  const world = quietWorld(weaponId);
  const p1 = world.players[0];
  expect(p1.iFrames).toBe(0);
  const bullet = spawnProbe(world, dxFx, dyFx, opts);
  stepQuiet(world);
  const hit = p1.shieldCharges < p1.combatStats.maxShieldCharges || p1.iFrames > 0 || p1.status !== 'Alive';
  return { hit, bulletActive: bullet.active };
}

function stepQuiet(world: WorldState): void {
  stepCollisionsShatterAndBeacons(world, QUIET_REGISTRY);
}

/* ------------------------------------------------------------------ */
/* Source contract                                                     */
/* ------------------------------------------------------------------ */

/** Identifier usages of `name` outside import declarations (an import clause is not a read). */
function countIdentifierUsages(fileName: string, name: string): number {
  const sf = ts.createSourceFile(fileName, readFileSync(fileName, 'utf8'), ts.ScriptTarget.Latest, true);
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node) && node.text === name) count += 1;
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return count;
}

function listTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      listTsFiles(full, out);
      continue;
    }
    if (entry.endsWith('.ts') || entry.endsWith('.tsx')) out.push(full);
  }
  return out;
}

describe('v0.7 Wave 3.2A — per-plane hitbox source contract', () => {
  it('every pilot-collision radius in combat*.ts / combat/** routes through pilotHitboxRadiusFx(p) (hitR) or the graze ring, never a literal', () => {
    // `combat.ts` plus any `combat*.ts` / `combat/**/*.ts` it is split into; the counts below hold for their sum.
    const combatFiles = listTsFiles(SYSTEMS_DIR).filter((f) => path.relative(SYSTEMS_DIR, f).startsWith('combat'));
    // callee → index of the radius argument.
    const PREDICATES: Readonly<Record<string, number>> = {
      touchesPilot: 3,
      bulletTouchesPilot: 2,
      pilotTouchesBox: 5,
      isClearOfAirBossObstacles: 5,
    };
    const checked: string[] = [];
    let pilotHitboxCalls = 0;
    const hitRInits: string[] = [];
    const visit = (node: ts.Node, sf: ts.SourceFile): void => {
      // An unrelated call can wrap a collision predicate or a hitbox read.
      ts.forEachChild(node, (child) => visit(child, sf));
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'pilotHitboxRadiusFx') {
        pilotHitboxCalls += 1;
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === 'hitR' &&
        node.initializer !== undefined
      ) {
        hitRInits.push(node.initializer.getText(sf));
      }
      if (ts.isCallExpression(node)) {
        const callee = ts.isIdentifier(node.expression) ? node.expression.text : node.expression.getText(sf);
        const radiusIdx = PREDICATES[callee];
        if (radiusIdx === undefined) return;
        const arg = node.arguments[radiusIdx];
        if (arg === undefined) throw new Error(`${callee} call without radius argument`);
        const text = arg.getText(sf);
        const at = `${callee} @ ${path.relative(SYSTEMS_DIR, sf.fileName)}:${sf.getLineAndCharacterOfPosition(node.pos).line + 1}: ${text}`;
        // Radius sources: the pilot hitbox (`hitR` / `pilotHitboxRadiusFx(...)`) or the graze ring (`grazeR`).
        expect(
          /\bhitR\b/.test(text) || /pilotHitboxRadiusFx\(/.test(text) || /\bgrazeR\b/.test(text),
          at,
        ).toBe(true);
        let usesLiteral = false;
        const scan = (child: ts.Node): void => {
          if (ts.isNumericLiteral(child)) usesLiteral = true;
          ts.forEachChild(child, scan);
        };
        scan(arg);
        expect(usesLiteral, `${at} literal radius`).toBe(false);
        checked.push(at);
      }
    };
    for (const file of combatFiles) {
      const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      visit(sf, sf);
    }
    // 4 hitbox reads: the push-out pad, the Ramming Prow dash sweep, the ordnance blast test and the Step 7 core-hitbox pass.
    expect(pilotHitboxCalls).toBe(4);
    expect(hitRInits).toEqual(['pilotHitboxRadiusFx(p)', 'pilotHitboxRadiusFx(p)', 'pilotHitboxRadiusFx(p)']);
    // Per-plane reads: every predicate radius is hitR / grazeR derived.
    expect(checked.filter((at) => /\bgrazeR\b/.test(at))).toHaveLength(1); // the graze ring keeps its own radius
    expect(checked.length).toBeGreaterThanOrEqual(15);
  });

  it('the uniform v0.6 PLAYER_HITBOX_R_FX is a render/UI default only: zero reads anywhere in src/ outside constants.ts', () => {
    expect(PLAYER_HITBOX_R_FX).toBe(512);
    const files = listTsFiles(path.join(ROOT, 'src')).filter((f) => f !== CONSTANTS_PATH);
    const readers = files.filter((f) => countIdentifierUsages(f, 'PLAYER_HITBOX_R_FX') > 0).map((f) => path.relative(ROOT, f));
    expect(readers).toEqual([]);
    expect(countIdentifierUsages(CONSTANTS_PATH, 'PLAYER_HITBOX_R_FX')).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Resolved radii                                                      */
/* ------------------------------------------------------------------ */

describe('v0.7 Wave 3.2A — six aircraft, six immutable hitboxes', () => {
  it('pins pilotHitboxRadiusFx(p) to 384 / 448 / 448 / 512 / 576 / 448 Fx (1.50 / 1.75 / 1.75 / 2.00 / 2.25 / 1.75 px) and matches the content table', () => {
    expect(WEAPON_PLANE_ORDER).toEqual(['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame', 'wpn_chakram']);
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const spec = PLANES[weaponId];
      const p = quietWorld(weaponId).players[0];
      expect(pilotHitboxRadiusFx(p), PLANE_LABEL[weaponId]).toBe(spec.hitboxFx);
      expect(p.combatStats.hitboxRadiusFx).toBe(spec.hitboxFx);
      expect(QUIET_REGISTRY.weaponPlanes[weaponId].hitboxRadiusFx).toBe(spec.hitboxFx);
      expect(divTrunc(spec.hitboxFx * 100, PX)).toBe(spec.hitboxHundredthsPx);
    }
  });

  it('no System Module changes the hitbox (every chassis-legal module installed, incl. Knife-Edge)', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const eligible = SYSTEM_MODULE_ORDER.filter((id) => isModuleEligibleForPlane(id, weaponId) && QUIET_REGISTRY.systemModules[id].category !== 'active');
      expect(eligible.length, PLANE_LABEL[weaponId]).toBeGreaterThanOrEqual(6);
      // Six full bays (the first six non-Active ordinals): the hitbox never moves.
      const world = quietWorld(weaponId, eligible.slice(0, 6));
      const p = world.players[0];
      expect(p.modules).toHaveLength(6);
      expect(pilotHitboxRadiusFx(p), PLANE_LABEL[weaponId]).toBe(PLANES[weaponId].hitboxFx);
      // Knife-Edge only swaps the graze ring while focused, never the hitbox; the derived ring stays the chassis one.
      const knife = quietWorld(weaponId, ['sys_focus_knife_edge']).players[0];
      expect(pilotHitboxRadiusFx(knife)).toBe(PLANES[weaponId].hitboxFx);
      expect(knife.combatStats.grazeRadiusFx).toBe(QUIET_REGISTRY.weaponPlanes[weaponId].grazeRadiusFx);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Live collision contract — bullets                                   */
/* ------------------------------------------------------------------ */

describe('v0.7 Wave 3.2A — live per-plane hitbox against bullets', () => {
  it('a 0-radius bullet shatters exactly at the plane radius (inclusive) and misses one Fx beyond', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const r = PLANES[weaponId].hitboxFx;
      for (const d of [0, 1, 256, r - 1, r]) {
        const result = probe(weaponId, d, 0, { bulletRadiusFx: 0 });
        expect(result.hit, `${PLANE_LABEL[weaponId]} d=${d}`).toBe(true);
        expect(result.bulletActive, `${PLANE_LABEL[weaponId]} d=${d} bullet consumed`).toBe(false);
      }
      for (const d of [r + 1, r + 2, 4 * PX]) {
        const result = probe(weaponId, d, 0, { bulletRadiusFx: 0 });
        expect(result.hit, `${PLANE_LABEL[weaponId]} d=${d}`).toBe(false);
        expect(result.bulletActive, `${PLANE_LABEL[weaponId]} d=${d} bullet survives`).toBe(true);
      }
    }
  });

  it('the bullet radius adds to the plane radius: a 256 Fx (1 px) bullet hits at r + 256 and misses at r + 257', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const r = PLANES[weaponId].hitboxFx;
      expect(probe(weaponId, r + 256, 0, { bulletRadiusFx: 256 }).hit, PLANE_LABEL[weaponId]).toBe(true);
      expect(probe(weaponId, r + 257, 0, { bulletRadiusFx: 256 }).hit, PLANE_LABEL[weaponId]).toBe(false);
    }
  });

  it('diagonal probes obey the same circle: floor(sqrt(r² / 2)) hits and one Fx further misses on both axes', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const r = PLANES[weaponId].hitboxFx;
      const d = intSqrt(divTrunc(r * r, 2));
      expect(2 * d * d, PLANE_LABEL[weaponId]).toBeLessThanOrEqual(r * r);
      expect(2 * (d + 1) * (d + 1), PLANE_LABEL[weaponId]).toBeGreaterThan(r * r);
      expect(probe(weaponId, d, d, { bulletRadiusFx: 0 }).hit, `${PLANE_LABEL[weaponId]} diag ${d}`).toBe(true);
      expect(probe(weaponId, d + 1, d + 1, { bulletRadiusFx: 0 }).hit, `${PLANE_LABEL[weaponId]} diag ${d + 1}`).toBe(false);
    }
  });

  it('the planes are ordered: a bullet 450 Fx out only shatters the Fire Shark and Bulwark; 513 Fx out only the Bulwark', () => {
    expect(probe('wpn_seeker', 400, 0, { bulletRadiusFx: 0 }).hit).toBe(false);
    expect(probe('wpn_beam', 400, 0, { bulletRadiusFx: 0 }).hit).toBe(true); // 400 <= 448
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const hit = probe(weaponId, 450, 0, { bulletRadiusFx: 0 }).hit;
      expect(hit, `${PLANE_LABEL[weaponId]} @450`).toBe(PLANES[weaponId].hitboxFx >= 450);
    }
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const hit = probe(weaponId, 513, 0, { bulletRadiusFx: 0 }).hit;
      expect(hit, `${PLANE_LABEL[weaponId]} @513`).toBe(weaponId === 'wpn_flame');
    }
  });
});

/* ------------------------------------------------------------------ */
/* Live collision contract — capsule beams                             */
/* ------------------------------------------------------------------ */

describe('v0.7 Wave 3.2A — live per-plane hitbox against capsule beams', () => {
  it('a perpendicular capsule beam uses the plane radius at its perpendicular distance and persists after the hit', () => {
    const beamLength = 16 * PX;
    const beamStartDx = -8 * PX; // segment spans P1.x − 8 px … P1.x + 8 px
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const r = PLANES[weaponId].hitboxFx;
      for (const d of [0, 256, r]) {
        const result = probe(weaponId, beamStartDx, -d, { bulletRadiusFx: 0, beamLengthFx: beamLength });
        expect(result.hit, `${PLANE_LABEL[weaponId]} beam d=${d}`).toBe(true);
        expect(result.bulletActive, `${PLANE_LABEL[weaponId]} beam d=${d} persists`).toBe(true);
      }
      for (const d of [r + 1, r + 2, 600]) {
        const result = probe(weaponId, beamStartDx, -d, { bulletRadiusFx: 0, beamLengthFx: beamLength });
        expect(result.hit, `${PLANE_LABEL[weaponId]} beam d=${d}`).toBe(false);
        expect(result.bulletActive, `${PLANE_LABEL[weaponId]} beam d=${d} persists`).toBe(true);
      }
    }
  });

  it('beyond the capsule span the end-cap circle governs with the same plane radius', () => {
    const beamLength = 16 * PX;
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const r = PLANES[weaponId].hitboxFx;
      // Heading −x: the far cap sits `beamLength` right of the origin, `r` from P1 hits, `r + 1` misses.
      expect(probe(weaponId, r + beamLength, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength, beamAngleAng: 512 }).hit, PLANE_LABEL[weaponId]).toBe(true);
      expect(probe(weaponId, r + 1 + beamLength, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength, beamAngleAng: 512 }).hit, PLANE_LABEL[weaponId]).toBe(false);
      // Heading +x: the near cap sits at the origin.
      expect(probe(weaponId, r, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength }).hit, PLANE_LABEL[weaponId]).toBe(true);
      expect(probe(weaponId, r + 1, 0, { bulletRadiusFx: 0, beamLengthFx: beamLength }).hit, PLANE_LABEL[weaponId]).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Live collision contract — airborne boss hull & pods                 */
/* ------------------------------------------------------------------ */

/** Airborne S6 Otakebi hovering on its patrol line with every pod synced and nothing fired yet. */
function airBossWorld(weaponId: WeaponId): WorldState {
  const world = quietWorld(weaponId);
  spawnBoss(world, 'boss_s6_otakebi', QUIET_REGISTRY);
  const boss = world.boss;
  const bossDef = BOSSES.boss_s6_otakebi;
  expect(bossDef.layer).toBe('air');
  // One entry tick lands the hull on its hover line and syncs every pod; no attack timer has elapsed.
  boss.y = bossDef.hoverYFx;
  boss.entryRemainingTicks = 1;
  stepBossAI(world, QUIET_REGISTRY);
  expect(boss.entryRemainingTicks).toBe(0);
  expect(boss.y).toBe(bossDef.hoverYFx);
  return world;
}

/** Airborne S6 Otakebi in Phase 2 (Wing-Drone Separation) so all 4 wing pods are live & clear of the hull. */
function airBossWingPhaseWorld(weaponId: WeaponId): WorldState {
  const world = airBossWorld(weaponId);
  for (const e of world.pools.enemies) {
    if (e.active && e.bossPartId !== null && (e.bossPartId === 'boss_s6_otakebi_pylon_l' || e.bossPartId === 'boss_s6_otakebi_pylon_r')) {
      e.hpSub = 0;
      e.active = false;
    }
  }
  stepBossAI(world, QUIET_REGISTRY);
  expect(world.boss.phaseIndex).toBe(1);
  return world;
}

function wingSlot(world: WorldState): EnemySlot {
  const wing = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s6_otakebi_wing_fl');
  if (wing === undefined) throw new Error('S6 front-left wing missing');
  return wing;
}

describe('v0.7 Wave 3.2A — airborne boss hull box & pod clearance use the plane radius', () => {
  it('the S6 hull contact box shatters at halfH + r below the hull centre and misses one Fx further', () => {
    const box = BOSSES.boss_s6_otakebi.hullContactBox;
    expect(box).toBeDefined();
    if (box === undefined) return;
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const r = PLANES[weaponId].hitboxFx;
      const hit = airBossWorld(weaponId);
      const pH = hit.players[0];
      // Centre column, clear of every pod: only the hull AABB can reach the pilot.
      pH.x = hit.boss.x;
      pH.y = hit.boss.y + box.halfH + r;
      expect(
        hit.pools.enemies.some((e) => e.active && e.bossPartId !== null && fxWithinRadius(pH.x, pH.y, e.x, e.y, e.radiusFx + r)),
        'probe clear of pods',
      ).toBe(false);
      stepCollisionsShatterAndBeacons(hit, QUIET_REGISTRY);
      expect(pH.shieldCharges, `${PLANE_LABEL[weaponId]} hull edge`).toBe(pH.combatStats.maxShieldCharges - 1);
      expect(pH.stats.shatters, `${PLANE_LABEL[weaponId]} hull edge`).toBe(1);

      const miss = airBossWorld(weaponId);
      const pM = miss.players[0];
      pM.x = miss.boss.x;
      pM.y = miss.boss.y + box.halfH + r + 1;
      stepCollisionsShatterAndBeacons(miss, QUIET_REGISTRY);
      expect(pM.shieldCharges, `${PLANE_LABEL[weaponId]} beyond hull`).toBe(pM.combatStats.maxShieldCharges);
      expect(pM.stats.shatters, `${PLANE_LABEL[weaponId]} beyond hull`).toBe(0);
    }
  });

  it('a shatter on an airborne wing ejects the pilot clear of every pod and the hull by exactly radius + hitbox + 4 px', () => {
    const box = BOSSES.boss_s6_otakebi.hullContactBox;
    expect(box).toBeDefined();
    if (box === undefined) return;
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const r = PLANES[weaponId].hitboxFx;
      const world = airBossWingPhaseWorld(weaponId);
      const p = world.players[0];
      const wing = wingSlot(world);
      p.x = wing.x;
      p.y = wing.y;
      p.prevX = p.x;
      p.prevY = p.y;
      expect(fxWithinRadius(p.x, p.y, wing.x, wing.y, wing.radiusFx + r)).toBe(true);
      spawnProbe(world, 0, 0, { bulletRadiusFx: 0 });
      stepCollisionsShatterAndBeacons(world, QUIET_REGISTRY);

      expect(p.status, PLANE_LABEL[weaponId]).toBe('Alive');
      expect(p.stats.shatters, PLANE_LABEL[weaponId]).toBe(1);
      expect(p.iFrames, PLANE_LABEL[weaponId]).toBeGreaterThan(0);
      expect(p.x).toBeGreaterThanOrEqual(PLAYER_MIN_X_FX);
      expect(p.x).toBeLessThanOrEqual(PLAYER_MAX_X_FX);
      expect(p.y).toBeGreaterThanOrEqual(PLAYER_MIN_Y_FX);
      expect(p.y).toBeLessThanOrEqual(PLAYER_MAX_Y_FX);
      // First clear candidate is straight down from the struck wing: distance = pod radius + hitbox + 4 px pad.
      expect(p.x, PLANE_LABEL[weaponId]).toBe(wing.x);
      expect(p.y - wing.y, PLANE_LABEL[weaponId]).toBe(wing.radiusFx + r + PUSH_PAD_FX);
      // Strictly clear of every live airborne pod and the hull AABB.
      for (const e of world.pools.enemies) {
        if (!e.active || e.bossPartId === null) continue;
        expect(fxWithinRadius(p.x, p.y, e.x, e.y, e.radiusFx + r), `${PLANE_LABEL[weaponId]} pod ${e.bossPartId}`).toBe(false);
      }
      const nx = clampInt(p.x, world.boss.x - box.halfW, world.boss.x + box.halfW);
      const ny = clampInt(p.y, world.boss.y - box.halfH, world.boss.y + box.halfH);
      expect(fxWithinRadius(p.x, p.y, nx, ny, r), `${PLANE_LABEL[weaponId]} hull`).toBe(false);
    }
  });

  it('the push-out scales with the plane: Bulwark lands 192 Fx (0.75 px) farther from the wing than the Wasp', () => {
    const wasp = airBossWingPhaseWorld('wpn_seeker');
    const bulwark = airBossWingPhaseWorld('wpn_flame');
    for (const world of [wasp, bulwark]) {
      const p: PlayerState = world.players[0];
      const wing = wingSlot(world);
      p.x = wing.x;
      p.y = wing.y;
      spawnProbe(world, 0, 0, { bulletRadiusFx: 0 });
      stepCollisionsShatterAndBeacons(world, QUIET_REGISTRY);
    }
    const waspDy = wasp.players[0].y - wingSlot(wasp).y;
    const bulwarkDy = bulwark.players[0].y - wingSlot(bulwark).y;
    expect(bulwarkDy - waspDy).toBe(PLANES.wpn_flame.hitboxFx - PLANES.wpn_seeker.hitboxFx);
    expect(bulwarkDy - waspDy).toBe(192);
  });
});
