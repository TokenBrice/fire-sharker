// d1 bot-artefact probe (test-side, no edits to tests/): when BOTFIX=1, the human bot's stage target picker ignores
// enemies that are level with or below the ship (e.y > p.y - BOTFIX_MARGIN_PX, default 16 px). The shipped picker
// scores |dy| (absolute) and boosts enemies in the lower half, so it often locks a ground unit that has already
// scrolled past the ship, which no forward-firing weapon can hit. Everything else in the bot is unchanged.
import { HumanBotController } from '../../../../tests/sim/bots/humanBots';
import { PLAYFIELD_H_FX } from '@sim/constants';

const PX = 256;
export function applyBotFix(): void {
  if (process.env.BOTFIX !== '1') return;
  const margin = Number(process.env.BOTFIX_MARGIN_PX ?? 16) * PX;
  const proto: any = HumanBotController.prototype;
  if (proto.__d1fix) return;
  proto.__d1fix = true;
  proto.selectStageTarget = function (world: any, p: any) {
    let best: any = null;
    let bestScore = Number.MAX_SAFE_INTEGER;
    for (const e of world.pools.enemies) {
      if (!this.enemyPerceivable(e) || e.bossPartId !== null) continue;
      if (e.y > p.y - margin) continue; // d1: never chase what the gun cannot reach
      const dx = Math.abs(e.x - p.x);
      const dy = Math.abs(p.y - e.y);
      let score = dx * 2 + dy;
      if (e.layer === 'air') score = Math.trunc((score * 8) / 10);
      if (e.y > PLAYFIELD_H_FX >> 1) score = Math.trunc((score * 7) / 10);
      if (e.guaranteedDrop === 'power' || e.guaranteedDrop === 'retrofit_crate') score = Math.trunc((score * 6) / 10);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  };
  const origFind = proto.findEnemyByUid;
  proto.findEnemyByUid = function (world: any, uid: number) {
    const e = origFind.call(this, world, uid);
    if (e !== null && e.bossPartId === null && e.y > world.players[0].y - margin) return null; // drop a lock that slid past
    return e;
  };
}
