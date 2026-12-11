import { FX_SCALE } from '@sim/constants';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { OverhaulRenderFrame } from './types';

const TRAIL = { width: 1, color: 0, alpha: 0.8 };

/** Trace only the last few pixels of travel. A hooked arrow returns ordnance, a bolt answers a graze. */
export function drawResponse(frame: OverhaulRenderFrame, shot: Readonly<PlayerShotSlot>, bolt: boolean): void {
  const { g, scale, alpha, colors } = frame;
  const x = shot.prevX + (shot.x - shot.prevX) * alpha;
  const y = shot.prevY + (shot.y - shot.prevY) * alpha;
  const dx = x - shot.originX;
  const dy = y - shot.originY;
  const length = Math.hypot(dx, dy);
  if (length < FX_SCALE) return;
  // Homing micros can turn after launch, so follow their current heading.
  const speed = Math.hypot(shot.vx, shot.vy);
  if (!speed) return;
  const ux = shot.vx * scale / speed;
  const uy = shot.vy * scale / speed;
  const reach = Math.min(length / FX_SCALE, bolt ? 15 : 23);
  const cx = x * scale / FX_SCALE;
  const cy = y * scale / FX_SCALE;
  TRAIL.color = bolt ? colors.grazeSpark!.color : colors.torchEmberHot!.color;
  TRAIL.width = (bolt ? 1.5 : 2) * scale;
  g.moveTo(cx - ux * reach, cy - uy * reach);
  if (bolt) {
    g.lineTo(cx - ux * reach * 0.4 - uy * 2, cy - uy * reach * 0.4 + ux * 2)
      .lineTo(cx - ux * reach * 0.6 + uy * 2, cy - uy * reach * 0.6 - ux * 2);
  }
  g.lineTo(cx, cy).stroke(TRAIL);
  if (bolt) return;
  TRAIL.color = colors.sparkTorchCrest!.color;
  g.moveTo(cx - ux * 6 - uy * 4, cy - uy * 6 + ux * 4)
    .lineTo(cx, cy)
    .lineTo(cx - ux * 6 + uy * 4, cy - uy * 6 - ux * 4)
    .stroke(TRAIL);
}
