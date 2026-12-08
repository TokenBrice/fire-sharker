// Design studies B and C for the C10 boss (round 0; rejected, kept for the evidence board). Variant A became hull.ts.

import type { Mesh, P2 } from '../../mesh.ts';
import { BRASS, BRASS_LT, BRICK, BRICK_DK, IRON, IRON_DK, block, disc, mirrorOutline, octo, ring } from './lib.ts';
import { SOCKETS, drum } from './hull.ts';

// ── Variant B: one colossal front rampart wall edge to edge, gatehouse core, asymmetric works behind ───────────────

export function hullB(): Mesh {
  const m: Mesh = [];
  // courtyard deck behind the wall
  m.push(...block(octo(-112, -104, 112, 48, 10), 0, 12, BRICK, BRICK_DK, BRICK, 2.5));
  // the great wall: full width, tall, a gun gallery in its south face
  m.push(...block([[-140, 46], [140, 46], [140, 70], [-140, 70]], 0, 32, BRICK, IRON_DK, IRON, 3));
  // gatehouse around the core
  m.push(...block(octo(-28, 14, 28, 58, 6), 0, 38, IRON, IRON_DK, IRON, 3));
  m.push(...block(ring(0, 36, 21, 24), 37, 39, IRON, IRON_DK, IRON, 1.5));
  for (const [x, y] of SOCKETS.bastions) {
    if (y > 0) m.push(...drum(x, y, 22, 44));
    else m.push(...block(octo(x - 22, y - 22, x + 22, y + 22, 6), 0, 40, BRICK, IRON_DK, BRICK, 3));
  }
  // the keep: one tall tower block with the main gun
  m.push(...block(octo(-30, -64, 30, -6, 7), 0, 26, IRON, IRON_DK, IRON, 3));
  m.push(...block(octo(-22, -56, 22, -16, 6), 26, 60, BRICK, IRON_DK, IRON, 3));
  m.push(...disc(0, -36, 14, 60, 60.3, IRON_DK, {}, 20));
  m.push(...block(ring(0, 0, 8, 16), 26, 30, BRASS, IRON_DK, BRASS_LT, 1.5));
  // asymmetric works: a blast furnace and twin stacks on the right, a long low gun gallery on the left
  m.push(...block(ring(104, -62, 24, 20), 0, 44, IRON, IRON_DK, IRON, 3));
  m.push(...block(ring(92, -94, 8, 12), 0, 92, BRICK, IRON_DK, BRICK, 1.5));
  m.push(...block(ring(116, -90, 7, 12), 0, 80, BRICK, IRON_DK, BRICK, 1.5));
  m.push(...block([[-138, -108], [-86, -108], [-86, 44], [-138, 44]], 0, 22, BRICK, IRON_DK, IRON, 3));
  return m;
}

// ── Variant C: Vauban star ziggurat: a star-shaped glacis, stepped terraces, bastion drums, crown with the main gun ─

export function hullC(): Mesh {
  const m: Mesh = [];
  const star: P2[] = [[0, -112], [44, -104], [112, -118], [96, -60], [138, -30], [104, 6], [118, 92], [60, 84], [0, 96]];
  m.push(...block(mirrorOutline(star), 0, 12, BRICK, BRICK_DK, BRICK, 3));
  m.push(...block(octo(-80, -84, 80, 70, 14), 12, 26, IRON, IRON_DK, IRON, 3));
  m.push(...block(octo(-46, -66, 46, 16, 10), 26, 40, BRICK, BRICK_DK, BRICK, 3));
  m.push(...block(octo(-21, -56, 21, -16, 6), 40, 60, IRON, IRON_DK, IRON, 3));
  m.push(...disc(0, -36, 14, 60, 60.3, IRON_DK, {}, 20));
  for (const [x, y] of SOCKETS.bastions) m.push(...drum(x, y, 20, y < 0 ? 44 : 36));
  m.push(...block(ring(0, 36, 22, 24), 25, 28, IRON, IRON_DK, IRON, 1.5));
  m.push(...block(ring(0, 0, 8, 16), 40, 44, BRASS, IRON_DK, BRASS_LT, 1.5));
  return m;
}

