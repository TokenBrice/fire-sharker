import { FX_SCALE, PLAYFIELD_H_PX, PLAYFIELD_W_PX } from '@sim/constants';
import { enemyOnAirLayer, nextLiveBullet } from '@sim/state/poolQueries';
import type { HazardSlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';
import { computeCapsuleBeamEndpoints } from '@render/simGeometry';
import type { TouchZone } from './hudStore';

function isThreatHazard(h: Readonly<HazardSlot>): boolean {
  switch (h.kind) {
    case 'mortar_zone':
    case 'slag_pool':
    case 'cryo_zone':
    case 'trench_wall':
    case 'thermal_aura':
    case 'solid_wall':
    case 'vortex_field':
      return true;
    case 'slag_jet':
    case 'lightning_column':
      return h.damageSub > 0;
    default:
      return false;
  }
}

// Guard a little beyond the silhouette so the button clears before contact,
// including during shake, interpolation and high-speed needle fire.
export function updateTouchZones(zones: readonly TouchZone[], world: Readonly<WorldState>, alpha: number): void {
  const bullets = world.pools.enemyBullets;
  outer: for (const zone of zones) {
    const l = zone.left * PLAYFIELD_W_PX, r = zone.right * PLAYFIELD_W_PX;
    const t = zone.top * PLAYFIELD_H_PX, b = zone.bottom * PLAYFIELD_H_PX;
    if (b <= 0) continue;
    for (const p of world.players) {
      if (!p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
      const x = p.x / FX_SCALE, y = p.y / FX_SCALE;
      if (x >= l - 24 && x <= r + 24 && y >= t - 23 && y <= b + 23) {
        zone.showOverlap('plane');
        continue outer;
      }
    }
    for (const h of world.pools.hazards) {
      if (!h.active || !isThreatHazard(h)) continue;
      const x = h.x / FX_SCALE, y = h.y / FX_SCALE;
      const dx = (h.shape === 'rect' ? h.halfWFx : h.radiusFx) / FX_SCALE + 3;
      const dy = (h.shape === 'rect' ? h.halfHFx : h.radiusFx) / FX_SCALE + 3;
      if (x < l - dx || x > r + dx || y < t - dy || y > b + dy) continue;
      zone.showOverlap('threat');
      continue outer;
    }
    for (const e of world.pools.enemies) {
      if (!e.active || e.hpSub <= 0 || !enemyOnAirLayer(e)) continue;
      const x = e.x / FX_SCALE, y = e.y / FX_SCALE;
      const pad = Math.max(e.bodyRadiusFx, e.radiusFx) / FX_SCALE + 4;
      if (x < l - pad || x > r + pad || y < t - pad || y > b + pad) continue;
      zone.showOverlap('threat');
      continue outer;
    }
    for (let i = nextLiveBullet(bullets, 0); i < bullets.length; i = nextLiveBullet(bullets, i + 1)) {
      const shot = bullets[i]!;
      const pad = shot.radiusFx / FX_SCALE + 9;
      if (shot.isBeam || shot.lengthFx > 0) {
        const { x0, y0, x1, y1 } = computeCapsuleBeamEndpoints(shot, alpha);
        if (Math.max(x0, x1) < l - pad || Math.min(x0, x1) > r + pad ||
            Math.max(y0, y1) < t - pad || Math.min(y0, y1) > b + pad) continue;
        // The other separating axis is the normal of the beam segment.
        const dx = x1 - x0, dy = y1 - y0;
        if (Math.abs((l + r - 2 * x0) * dy - (t + b - 2 * y0) * dx) >
            (r - l + 2 * pad) * Math.abs(dy) + (b - t + 2 * pad) * Math.abs(dx)) continue;
      } else {
        const x = shot.x / FX_SCALE, y = shot.y / FX_SCALE;
        if (x < l - pad || x > r + pad || y < t - pad || y > b + pad) continue;
      }
      zone.showOverlap('threat');
      continue outer;
    }
    zone.showOverlap('clear');
  }
}
