import { FX_SCALE } from '@sim/constants';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { OverhaulRenderFrame } from './types';

const TRAIL = { width: 1, color: 0, alpha: 0.8 };

/**
 * Trace only the last few pixels of travel, as the hooked arrow of returned ordnance.
 * `_bolt` is a retired variant, still passed as `false` by the weapon seats.
 */
export function drawResponse(frame: OverhaulRenderFrame, shot: Readonly<PlayerShotSlot>, _bolt: false): void {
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
  const reach = Math.min(length / FX_SCALE, 23);
  const cx = x * scale / FX_SCALE;
  const cy = y * scale / FX_SCALE;
  TRAIL.color = colors.torchEmberHot!.color;
  TRAIL.width = 2 * scale;
  g.moveTo(cx - ux * reach, cy - uy * reach).lineTo(cx, cy).stroke(TRAIL);
  TRAIL.color = colors.sparkTorchCrest!.color;
  g.moveTo(cx - ux * 6 - uy * 4, cy - uy * 6 + ux * 4)
    .lineTo(cx, cy)
    .lineTo(cx - ux * 6 + uy * 4, cy - uy * 6 - ux * 4)
    .stroke(TRAIL);
}
