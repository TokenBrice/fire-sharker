// Placeholder landmark set-pieces for the Classic Stage 2 pilot (ids v8_landmark_{bunker,hangar,pier,radar}):
// flat-shaded roofs lit from the top-left, dark outline on the shadow side only, and a hard cast shadow >= 6 px to the
// lower-right (SHADOW code, drawn as translucent black at runtime). Plus placement along the stage on compatible cells.
import { MAT, isWaterMaterial } from '../../src/render/terrain/pilotS2/geometry.ts';
import { G, K, S, SHADOW, V } from './palette.mjs';
import { FIELD_W, semAt } from './visualMap.mjs';

function canvas(w, h) {
  const px = new Uint8Array(w * h);
  return {
    w, h, px,
    set(x, y, c) { if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = c; },
    get(x, y) { return x >= 0 && y >= 0 && x < w && y < h ? px[y * w + x] : 0; },
  };
}

/** Cast the structure's silhouette (all non-zero pixels) by (d, d) as SHADOW under it. */
function castShadow(cv, solid, d) {
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      if (solid(x, y) && cv.get(x + d, y + d) === 0) cv.set(x + d, y + d, SHADOW);
    }
  }
}

function roundRect(x, y, x0, y0, w, h, r) {
  if (x < x0 || y < y0 || x >= x0 + w || y >= y0 + h) return false;
  const cx = Math.min(Math.max(x + 0.5, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y + 0.5, y0 + r), y0 + h - r);
  return Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r;
}

function bunker() {
  const RW = 26, RH = 17, FACE = 4, SH = 7;
  const cv = canvas(RW + SH + 1, RH + FACE + SH + 1);
  const inRoof = (x, y) => roundRect(x, y, 0, 0, RW, RH, 5);
  const inFace = (x, y) => x >= 1 && x < RW - 1 && y >= RH - 3 && y < RH + FACE;
  castShadow(cv, (x, y) => inRoof(x, y) || inFace(x, y), SH);
  for (let y = 0; y < cv.h; y++) for (let x = 0; x < cv.w; x++) {
    if (inFace(x, y) && !inRoof(x, y)) cv.set(x, y, y === RH + FACE - 1 ? K : x > RW - 6 ? K : G[6]);
  }
  for (let x = 9; x < 17; x++) cv.set(x, RH, K); // gun slit
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    if (!inRoof(x, y)) continue;
    const edgeR = !inRoof(x + 1, y) || !inRoof(x, y + 1);
    const edgeL = !inRoof(x - 1, y) || !inRoof(x, y - 1);
    let c = G[8];
    if (edgeR) c = K;
    else if (edgeL) c = G[9];
    else if (!inRoof(x + 2, y) || !inRoof(x, y + 2)) c = G[7];
    cv.set(x, y, c);
  }
  // camouflage blotches on the roof: lit V3 body with a V2 lower-right edge
  for (const [bx, by, r] of [[8, 6, 3.2], [17, 10, 2.6]]) {
    for (let y = 2; y < RH - 2; y++) for (let x = 2; x < RW - 2; x++) {
      const d = Math.hypot(x + 0.5 - bx, y + 0.5 - by);
      if (d <= r) cv.set(x, y, x + y - bx - by > r * 0.6 ? V[2] : V[3]);
    }
  }
  return cv;
}

function hangar() {
  const RW = 44, RH = 26, FACE = 6, SH = 8;
  const cv = canvas(RW + SH + 1, RH + FACE + SH + 1);
  const inRoof = (x, y) => x >= 0 && x < RW && y >= 0 && y < RH;
  const inFace = (x, y) => x >= 0 && x < RW && y >= RH && y < RH + FACE;
  castShadow(cv, (x, y) => inRoof(x, y) || inFace(x, y), SH);
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    // arched roof, ridge running north-south: shade by the cylinder normal across x, corrugated every 3 px
    const nx = (x + 0.5 - RW / 2) / (RW / 2);
    const lit = -nx * 0.9 + 0.15;
    const steps = [G[6], G[7], G[8], G[9]];
    let k = lit > 0.55 ? 3 : lit > 0.05 ? 2 : lit > -0.45 ? 1 : 0;
    if (x % 3 === 2 && k > 0) k -= 1;
    let c = steps[k];
    if (x === RW - 1 || y === 0 && x > RW / 2) c = K;
    if (y === 0 && x <= RW / 2) c = G[9];
    cv.set(x, y, c);
  }
  for (let y = RH; y < RH + FACE; y++) for (let x = 0; x < RW; x++) {
    let c = x === RW - 1 || y === RH + FACE - 1 ? K : G[7];
    if (x >= 10 && x < RW - 10 && y > RH) c = y === RH + 1 ? G[6] : K; // open door
    if (y === RH) c = x === RW - 1 ? K : G[9];
    cv.set(x, y, c);
  }
  return cv;
}

function radar() {
  const R = 11, SH = 6;
  const W = 2 * R + SH + 2;
  const cv = canvas(W, W);
  const cx = R, cy = R;
  // concrete pad (flat, no shadow)
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (d <= R) cv.set(x, y, d > R - 1 ? (x + y > cx + cy ? G[7] : G[9]) : G[8]);
  }
  // dish on a mast: bowl lit on its lower-right inner wall (concave), dark rim on the shadow side
  const dx = cx - 1, dy = cy - 2, dr = 6.5;
  const inDish = (x, y) => Math.hypot(x + 0.5 - dx, (y + 0.5 - dy) * 1.25) <= dr;
  castShadow(cv, inDish, SH);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    if (!inDish(x, y)) continue;
    const fx = x + 0.5 - dx, fy = (y + 0.5 - dy) * 1.25;
    const d = Math.hypot(fx, fy);
    let c = (fx + fy) / dr > 0.2 ? G[9] : (fx + fy) / dr > -0.4 ? G[8] : G[7];
    if (d > dr - 1.1) c = fx + fy > 0 ? K : G[9];
    cv.set(x, y, c);
  }
  cv.set(dx, dy, K); cv.set(dx - 1, dy, K); cv.set(dx, dy - 1, G[9]); // feed horn
  return cv;
}

function pier() {
  const W = 12, L = 56, SH = 6;
  const cv = canvas(W + SH + 1, L + SH + 1);
  const inDeck = (x, y) => x >= 1 && x < W - 1 && y >= 0 && y < L;
  const inPost = (x, y) => (x === 0 || x === W - 1) && y % 8 >= 2 && y % 8 < 4;
  castShadow(cv, (x, y) => inDeck(x, y) || inPost(x, y), SH);
  for (let y = 0; y < L; y++) for (let x = 0; x < W; x++) {
    if (inPost(x, y)) { cv.set(x, y, y % 8 === 2 ? G[3] : K); continue; }
    if (!inDeck(x, y)) continue;
    const plank = y % 3;
    let c = plank === 0 ? G[3] : plank === 1 ? G[1] : G[0];
    if (x === W - 2) c = K;
    else if (x === 1 && plank !== 2) c = G[3];
    cv.set(x, y, c);
  }
  return cv;
}

export const LANDMARK_ART = { bunker: bunker(), hangar: hangar(), pier: pier(), radar: radar() };

/** Structure (non-shadow) footprint of a landmark. */
function footprint(cv) {
  const out = [];
  for (let y = 0; y < cv.h; y++) for (let x = 0; x < cv.w; x++) {
    const c = cv.get(x, y);
    if (c !== 0 && c !== SHADOW) out.push([x, y]);
  }
  return out;
}

const SEM_WATER = (k) => k === 0 || k === 1;

function fits(type, fp, cv, maps, x0, yTop) {
  const stageH = maps.stageH;
  if (x0 < 4 || x0 + cv.w > FIELD_W - 4 || yTop > stageH - 8 || yTop - cv.h < 8) return false;
  let landEnd = 0;
  for (const [x, y] of fp) {
    const wx = x0 + x, wy = yTop - y;
    const top = maps.top[wy * FIELD_W + wx];
    const k = maps.sem[wy * FIELD_W + wx];
    if (type === 'bunker' && !((top === MAT.GRASS || top === MAT.DIRT || top === MAT.SAND) && k === 3)) return false;
    if (type === 'hangar' && !(top === MAT.CONCRETE && k === 9)) return false;
    if (type === 'radar' && !((top === MAT.GRASS || top === MAT.DIRT || top === MAT.CONCRETE) && (k === 3 || k === 9))) return false;
    if (type === 'pier') {
      const land = !isWaterMaterial(top) && !SEM_WATER(k);
      if (y < 6) { if (!land) return false; landEnd++; } else if (y > 8 && (land || !SEM_WATER(k))) return false;
    }
  }
  if (type === 'pier' && landEnd === 0) return false;
  // keep shadows off the stage edge
  return true;
}

const ORDER = ['hangar', 'bunker', 'radar', 'pier'];

/** One landmark per ~400 px window (1.1 screens), at least 3 types, each on semantically compatible cells. */
export function placeLandmarks(lat, sem) {
  const stageH = sem.length * 16;
  const maps = { stageH, top: new Uint8Array(FIELD_W * stageH), sem: new Uint8Array(FIELD_W * stageH) };
  for (let y = 0; y < stageH; y++) for (let x = 0; x < FIELD_W; x++) {
    maps.top[y * FIELD_W + x] = lat.topAt(x, y);
    maps.sem[y * FIELD_W + x] = semAt(sem, x, y);
  }
  const fps = Object.fromEntries(Object.entries(LANDMARK_ART).map(([k, cv]) => [k, footprint(cv)]));
  const out = [];
  const used = new Map();
  for (let w0 = 60; w0 + 400 <= stageH + 60; w0 += 400) {
    const centreY = w0 + 200;
    let best = null;
    const types = [...ORDER].sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0));
    for (const type of types) {
      const cv = LANDMARK_ART[type];
      for (let yTop = w0 + cv.h; yTop < w0 + 400; yTop += 2) {
        for (let x0 = 4; x0 + cv.w <= FIELD_W - 4; x0 += 2) {
          const score = Math.abs(yTop - cv.h / 2 - centreY) + 0.15 * Math.abs(x0 + cv.w / 2 - FIELD_W / 2) + 90 * (used.get(type) ?? 0);
          if (best && score >= best.score) continue;
          if (!fits(type, fps[type], cv, maps, x0, yTop)) continue;
          best = { type, x: x0, y: yTop, w: cv.w, h: cv.h, score };
        }
      }
    }
    if (best) {
      used.set(best.type, (used.get(best.type) ?? 0) + 1);
      out.push({ id: `v8_landmark_${best.type}`, x: best.x, y: best.y, w: best.w, h: best.h });
    }
  }
  return out;
}

export { S };
