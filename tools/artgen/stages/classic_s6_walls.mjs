// Classic Stage 6 "Dunes Maze" rampart system (v0.8 wave 3, task w6): coded, pixel-exact, palette codes only.
// Replaces the k6 tile-kit walls (flat grey strips round a flat dark grid) with massive sandstone-and-concrete
// ramparts painted on the whole-stage raster, so shadows, towers and drifts can cross tile edges freely.
//
// Input: a top-down code canvas (y grows south), the wall footprint (1 = wall), the stage codes. Light and wind come
// from the north-west: lit glacis faces N/W, deep shadow faces S/E with a dark selective outline at their foot, hard
// cast shadows to the lower-right (towers cast longer ones), sand drifted against the windward N/W feet.
// Thick wall masses keep a rampart ring and become a sunken court: warm packed-earth slabs, drain channels, tyre
// tracks and supply markings. Convex corners carry square towers; long straight outer runs carry buttresses; long
// horizontal runs carry gatehouses.
//
// Two styles (the w6 candidates):
//   A "battered": a sloped glacis on all four sides (lit N/W, dark S/E), crenellated parapet, paved walkway.
//   B "elevated": a 3/4 view with a tall dark south face of masonry courses (real height), thin lit N/W lips,
//                 crenellated parapet, paved walkway.
import { hash, valueNoise } from '../../tilegen/stage/lattice.mjs';

export const STYLES = {
  A: { n: 4, w: 4, s: 4, e: 4, ring: 12, shadow: 9, towerShadow: 13, tower: { n: 4, w: 4, s: 5, e: 5 } },
  B: { n: 2, w: 3, s: 7, e: 3, ring: 13, shadow: 9, towerShadow: 14, tower: { n: 2, w: 3, s: 10, e: 3 } },
};

/** Chebyshev distance to the nearest pixel with `src[p] === 0` (canvas edges are not boundaries). */
function chebyshev(src, W, H, cap = 255) {
  const d = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) d[p] = src[p] ? cap : 0;
  const pass = (y0, y1, dy, x0, x1, dx) => {
    for (let y = y0; y !== y1; y += dy) for (let x = x0; x !== x1; x += dx) {
      const p = y * W + x;
      if (!d[p]) continue;
      let m = d[p];
      for (const [ox, oy] of [[-dx, 0], [0, -dy], [-dx, -dy], [dx, -dy]]) {
        const xx = x + ox, yy = y + oy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        m = Math.min(m, d[yy * W + xx] + 1);
      }
      d[p] = m;
    }
  };
  pass(0, H, 1, 0, W, 1);
  pass(H - 1, -1, -1, W - 1, -1, -1);
  return d;
}

/** Directional distance to the nearest `low` pixel (0 on low pixels), capped; off-canvas counts as not low. */
function dirDist(low, W, H, cap = 32) {
  const N = new Uint8Array(W * H), S = new Uint8Array(W * H), Wd = new Uint8Array(W * H), E = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) {
    let r = cap;
    for (let y = 0; y < H; y++) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); N[p] = r; }
    r = cap;
    for (let y = H - 1; y >= 0; y--) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); S[p] = r; }
  }
  for (let y = 0; y < H; y++) {
    let r = cap;
    for (let x = 0; x < W; x++) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); Wd[p] = r; }
    r = cap;
    for (let x = W - 1; x >= 0; x--) { const p = y * W + x; r = low[p] ? 0 : Math.min(cap, r + 1); E[p] = r; }
  }
  return { N, S, W: Wd, E };
}

/**
 * Paint the rampart system onto `c` (Uint8Array W x H codes, top-down) in place.
 * o: { style: 'A'|'B', K (outline), T: { WK, F1, F2, F3, J, T0, T1, T2, L0, L1, B, I0, I1, OX } (wall codes),
 *      floor: { R0, R1, R2, R3, W0, W1, W2, W3, paint }, sand: { D3, D4, D5, D6 }, isSand(code), shade(code),
 *      isFree(x, y) (drifts and shadows may touch this ground) }.
 * Returns stats.
 */
export function paintWalls(c, W, H, foot0, o) {
  const st = STYLES[o.style ?? 'A'];
  const T = o.T, K = o.K;
  const N = W * H;
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  // clamp to the canvas so walls running off the field edge keep going (no faces at the edge)
  const F0 = (x, y) => foot0[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];

  // ── 1. Courts: wall pixels deeper than the rampart ring, opened so no sliver survives ────────────────────────────
  const depth = chebyshev(foot0, W, H);
  let court = new Uint8Array(N);
  for (let p = 0; p < N; p++) court[p] = depth[p] > st.ring ? 1 : 0;
  const OPEN = 5;
  const er = chebyshev(court, W, H);
  const core = new Uint8Array(N);
  for (let p = 0; p < N; p++) core[p] = er[p] > OPEN ? 1 : 0;
  const back = chebyshev(core.map((v) => v ^ 1), W, H);
  for (let p = 0; p < N; p++) court[p] = court[p] && back[p] <= OPEN + 1 ? 1 : 0;

  // ── 2. Towers on convex outer corners (>= 44 px apart), gatehouses on long horizontal runs ──────────────────────
  const towers = [];
  const TS = 22, PRO = 3; // tower side, protrusion past the wall face
  const corners = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!foot0[y * W + x]) continue;
    const n = !F0(x, y - 1), s = !F0(x, y + 1), w = !F0(x - 1, y), e = !F0(x + 1, y);
    if (n && w && !F0(x - 1, y - 1)) corners.push([x - PRO, y - PRO]);
    if (n && e && !F0(x + 1, y - 1)) corners.push([x + PRO - TS + 1, y - PRO]);
    if (s && w && !F0(x - 1, y + 1)) corners.push([x - PRO, y + PRO - TS + 1]);
    if (s && e && !F0(x + 1, y + 1)) corners.push([x + PRO - TS + 1, y + PRO - TS + 1]);
  }
  corners.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const turretPads = o.turretPads ?? [];
  const nearTurretPad = (x, y, r) => turretPads.some((p) => Math.abs(p.x - x) <= r && Math.abs(p.y - y) <= r);
  for (const [x0, y0] of corners) {
    const cx = x0 + TS / 2, cy = y0 + TS / 2;
    if (towers.some((t) => Math.hypot(t.cx - cx, t.cy - cy) < 52)) continue;
    if (nearTurretPad(cx, cy, 22)) continue; // a5 (#20): keep protruding corner towers clear of wall-mounted turrets
    // a tower needs wall under most of its body (no towers on 1-block nubs of a staircase)
    let under = 0;
    for (let y = y0; y < y0 + TS; y++) for (let x = x0; x < x0 + TS; x++) under += F0(x, y);
    if (under < TS * TS * 0.45) continue;
    towers.push({ x0, y0, x1: x0 + TS - 1, y1: y0 + TS - 1, cx, cy, kind: 'tower' });
  }
  const tower = new Uint8Array(N);
  const foot = foot0.slice();
  for (const t of towers) for (let y = t.y0; y <= t.y1; y++) for (let x = t.x0; x <= t.x1; x++) if (inb(x, y)) { tower[y * W + x] = 1; foot[y * W + x] = 1; court[y * W + x] = 0; }
  const nearTower = (x, y, r) => towers.some((t) => x >= t.x0 - r && x <= t.x1 + r && y >= t.y0 - r && y <= t.y1 + r);

  // ── 3. Buttresses on long straight outer edges (every 26 px), gatehouses on long south faces ───────────────────
  const BW = 8, BD = 4, BSP = 30;
  const gates = [];
  const pier = new Uint8Array(N);
  const addRect = (x0, y0, x1, y1, m = foot) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inb(x, y)) m[y * W + x] = 1; };
  const outside = (x, y) => !F0(x, y);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!foot0[y * W + x] || court[y * W + x]) continue;
    for (const [dx, dy] of [[0, 1], [1, 0]]) {
      if (!outside(x + dx, y + dy)) continue;
      const along = dy ? x : y;
      const ph = (along + Math.floor(hash(dy ? y >> 4 : x >> 4, dx * 3 + dy, 61) * BSP)) % BSP;
      if (ph !== 0) continue;
      // the edge must run straight for the whole buttress plus margins, with open ground beyond
      let ok = true;
      for (let k = -4; k < BW + 4 && ok; k++) {
        const ex = dy ? x + k : x, ey = dy ? y : y + k;
        if (!F0(ex, ey) || !outside(ex + dx, ey + dy)) ok = false;
        for (let q = 1; q <= BD + 3 && ok; q++) if (F0(ex + dx * q, ey + dy * q)) ok = false;
      }
      if (!ok || nearTower(x, y, 8) || nearTurretPad(x + 4, y, 18)) continue;
      // gatehouse: a wider block on long south faces of thick ramparts, roughly every other candidate
      if (dy === 1 && depth[y * W + x] <= 1 && hash(x >> 5, y >> 4, 67) < 0.22 && !gates.some((g) => Math.hypot(g.cx - x, g.cy - y) < 90)) {
        let run = 0;
        for (let k = -10; k < 22; k++) if (F0(x + k, y) && outside(x + k, y + 1)) run++;
        if (run === 32) { gates.push({ x0: x - 7, y0: y - 13, x1: x + 16, y1: y + 5, cx: x + 4, cy: y }); continue; }
      }
      if (dy) { addRect(x, y + 1, x + BW - 1, y + BD); addRect(x, y + 1, x + BW - 1, y + BD, pier); }
      else { addRect(x + 1, y, x + BD, y + BW - 1); addRect(x + 1, y, x + BD, y + BW - 1, pier); }
    }
  }
  const gate = new Uint8Array(N);
  for (const g of gates) { addRect(g.x0, g.y0, g.x1, g.y1, gate); addRect(g.x0, g.y0, g.x1, g.y1); }
  for (let p = 0; p < N; p++) if (gate[p]) { tower[p] = 1; court[p] = 0; }

  // heights: 0 ground / court, 1 rampart, 2 tower / gatehouse
  const h = new Uint8Array(N);
  for (let p = 0; p < N; p++) h[p] = tower[p] ? 2 : foot[p] && !court[p] ? 1 : 0;
  const H_ = (x, y) => (inb(x, y) ? h[y * W + x] : h[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))]);

  // ── 4. Ground: court floor, cast shadows, drifts ─────────────────────────────────────────────────────────────────
  const out = c.slice();
  const Fl = o.floor;
  let shadowPx = 0, driftPx = 0, courtPx = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (h[p]) continue;
    if (court[p]) { out[p] = courtFloor(x, y, Fl); courtPx++; }
    // hard cast shadow, 45 degrees to the lower-right: ramparts st.shadow px, towers st.towerShadow px
    let shDist = 0;
    for (let t = 1; t <= st.towerShadow && !shDist; t++) {
      const hh = H_(x - t, y - t);
      if (hh === 2 || (hh === 1 && t <= st.shadow)) shDist = t;
    }
    // the straight edge under a south / east face: fill the 1 px notch the diagonal sweep leaves
    if (!shDist && (H_(x - 1, y) || H_(x, y - 1))) shDist = 1;
    if (shDist && (court[p] || o.isFree(x, y))) {
      const deep = shDist <= 5;
      out[p] = court[p]
        ? (deep && Fl.deepShade ? Fl.deepShade(out[p]) : Fl.shade(out[p]))
        : (deep && o.deepShade ? o.deepShade(out[p]) : o.shade(out[p]));
      shadowPx++;
      continue;
    }
    // windward drift: sand piled against a wall foot that lies to the east or south (wind from the north-west)
    if (!court[p] && o.isFree(x, y)) {
      const dS = (() => { for (let k = 1; k <= 6; k++) if (H_(x, y + k)) return k; return 0; })();
      const dE = (() => { for (let k = 1; k <= 6; k++) if (H_(x + k, y)) return k; return 0; })();
      const lob = (a, salt) => 1 + Math.round(3.2 * valueNoise(a, salt, 7, 83) + 1.6 * valueNoise(a, salt, 3, 84));
      const lN = dS ? lob(x, y >> 4) : 0, lW = dE ? lob(y, x >> 4) : 0;
      if ((dS && dS <= lN) || (dE && dE <= lW)) {
        const edge = (dS && dS === lN) || (dE && dE === lW);
        out[p] = edge ? o.sand.D6 : (dS === 1 || dE === 1) ? o.sand.D4 : o.sand.D5;
        driftPx++;
      }
    }
  }

  // ── 5. Ramparts: faces, parapet, walkway ─────────────────────────────────────────────────────────────────────────
  const lowR = new Uint8Array(N);
  for (let p = 0; p < N; p++) lowR[p] = h[p] === 0 ? 1 : 0;
  const dR = dirDist(lowR, W, H);
  const lowT = new Uint8Array(N);
  for (let p = 0; p < N; p++) lowT[p] = h[p] === 2 ? 0 : 1;
  const dT = dirDist(lowT, W, H);
  const B = { n: st.n, w: st.w, s: st.s, e: st.e };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (h[p] !== 1) continue;
    const dn = dR.N[p], ds = dR.S[p], dw = dR.W[p], de = dR.E[p];
    // which face (if any): the side whose band this pixel lies in, nearest first; ties favour the lit side
    const cand = [['s', ds], ['e', de], ['n', dn], ['w', dw]].filter(([k, d]) => d <= B[k]).sort((a, b) => a[1] / B[a[0]] - b[1] / B[b[0]] || 'nwse'.indexOf(a[0]) - 'nwse'.indexOf(b[0]));
    const innerCourt = (k) => { const [dx, dy] = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[k]; const d = { n: dn, s: ds, w: dw, e: de }[k]; return court[(y + dy * d) * W + x + dx * d] === 1; };
    if (cand.length) {
      const [k, d] = cand[0];
      out[p] = faceCode(k, d, B[k], k === 'n' || k === 's' ? x : y, o, st);
      continue;
    }
    // top surface: parapet (1 px merlon row + 1 px shadow row) on every edge, walkway inside
    const m = Math.min(dn - B.n, ds - B.s, dw - B.w, de - B.e);
    const side = m === dn - B.n ? 'n' : m === dw - B.w ? 'w' : m === ds - B.s ? 's' : 'e';
    const along = side === 'n' || side === 's' ? x : y;
    const merlon = Math.floor(along / 3) % 2 === 0;
    const inner = innerCourt(side);
    if (m === 1) {
      out[p] = inner ? T.T2 : merlon ? (side === 'n' || side === 'w' ? T.L1 : T.T2) : T.J;
      continue;
    }
    if (m === 2 && !inner && (side === 'n' || side === 'w')) {
      out[p] = merlon ? T.J : T.T0; // merlons shade the walkway beside them
      continue;
    }
    // pier caps: the walkway over a buttress is a raised lit block (lit west / top edge, shaded east edge)
    const capS = (() => { for (let k = 1; k <= BD + B.s; k++) if (pier[(y + k) * W + x]) return true; return false; })();
    const capE = !capS && (() => { for (let k = 1; k <= BD + B.e; k++) if (pier[y * W + x + k]) return true; return false; })();
    if ((capS || capE) && y + 1 < H) {
      const inCap = (xx, yy) => { for (let k = 1; k <= BD + (capS ? B.s : B.e); k++) if (pier[capS ? (yy + k) * W + xx : yy * W + xx + k]) return true; return false; };
      out[p] = !inCap(x - 1, y) || !inCap(x, y - 1) ? T.L1 : !inCap(x + 1, y) ? T.J : T.L0;
      continue;
    }
    // walkway: a darker paved path down the middle with cross joints, pale margins with sparse joints
    const horiz = dn + ds <= dw + de;
    const a = horiz ? x : y;
    const q = horiz ? dn - B.n - 1 : dw - B.w - 1;
    const wid = horiz ? dn + ds - B.n - B.s - 1 : dw + de - B.w - B.e - 1;
    const mid = (wid - 1) / 2;
    let v;
    if (wid >= 6 && Math.abs(q - mid) <= (wid >= 12 ? 2 : 1)) v = a % 8 === 0 ? T.J : Math.abs(q - mid) > (wid >= 12 ? 1.5 : 0.5) && q < mid ? T.T1 : T.T0;
    else v = (a + 4) % 8 === 0 ? T.T0 : T.T1;
    out[p] = v;
  }

  // ── 6. Towers and gatehouses: taller blocks with their own faces, corner merlons, a gun well / door ─────────────
  const TB = st.tower;
  for (const t of [...towers.map((t) => ({ ...t, g: false })), ...gates.map((g) => ({ ...g, g: true }))]) {
    const rw = t.x1 - t.x0 + 1 - TB.w - TB.e, rh = t.y1 - t.y0 + 1 - TB.n - TB.s;
    const cx = t.x0 + TB.w + (rw - 1) / 2;
    for (let y = t.y0; y <= t.y1; y++) for (let x = t.x0; x <= t.x1; x++) {
      if (!inb(x, y)) continue;
      const p = y * W + x;
      if (h[p] !== 2) continue;
      const dn = dT.N[p], ds = dT.S[p], dw = dT.W[p], de = dT.E[p];
      let v;
      if (ds <= TB.s && ds / TB.s <= de / TB.e) {
        // south face: masonry courses, an arrow slit (towers) or the gate (gatehouses)
        const r = TB.s - ds; // 0 = top lip
        const door = t.g && Math.abs(x - cx) <= 4.5 && r >= 2;
        if (ds === 1) v = door ? T.B : o.K;
        else if (r === 0) v = T.F3;
        else if (door) v = Math.abs(x - cx) > 3.5 || r === 2 ? o.K : (x & 1 ? T.I0 : T.I1);
        else if (!t.g && Math.abs(x - cx) <= 0.5 && r >= 2 && r <= Math.min(5, TB.s - 2)) v = T.WK;
        else if (TB.s >= 6 && r % 3 === 0) v = T.F1;
        else v = (x + Math.floor(r / 3) * 3) % 6 === 0 ? T.F1 : r >= TB.s - 2 ? T.F1 : T.F2;
      } else if (de <= TB.e) v = de === 1 ? o.K : de === TB.e ? T.F3 : T.F1;
      else if (dn <= TB.n && dn <= dw) v = dn === 1 ? T.B : dn === TB.n ? T.L1 : T.L0;
      else if (dw <= TB.w) v = dw === 1 ? T.B : dw === TB.w ? T.L1 : T.L0;
      else {
        const rx = x - t.x0 - TB.w, ry = y - t.y0 - TB.n;
        const cm = (rx < 4 || rx >= rw - 4) && (ry < 4 || ry >= rh - 4); // corner merlon blocks
        const mx = rx < 4 ? rx : rx - (rw - 4), my = ry < 4 ? ry : ry - (rh - 4);
        const hx = Math.abs(rx - (rw - 1) / 2), hy = Math.abs(ry - (rh - 1) / 2);
        if (cm) v = mx === 3 || my === 3 ? T.F3 : mx === 0 || my === 0 ? T.L1 : T.L0;
        else if (rx === 0 || ry === 0) v = T.L1;
        else if (rx === rw - 1 || ry === rh - 1) v = T.J;
        else if (!t.g && hx <= 2.5 && hy <= 2.5) v = rx - (rw - 1) / 2 >= 1.5 || ry - (rh - 1) / 2 >= 1.5 ? T.F3 : T.WK;
        else if (t.g && hx <= 4.5 && hy <= 1.5) v = hy >= 1.5 && ry > (rh - 1) / 2 ? T.F3 : T.WK;
        else v = (rx + ry) % 5 === 0 ? T.T0 : T.T1;
      }
      out[p] = v;
    }
  }
  // shadows of towers on the rampart walkway (4 px)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (h[p] !== 1) continue;
    let sh = false;
    for (let t = 1; t <= 4 && !sh; t++) if (H_(x - t, y - t) === 2) sh = true;
    if (sh || H_(x - 1, y) === 2 || H_(x, y - 1) === 2) out[p] = o.wallShade(out[p]);
  }
  // a5 (#20): recessed dark-stone gun-emplacement pads under wall-mounted turrets so corner turrets read cleanly
  for (const tp of turretPads) {
    const cx = Math.round(tp.x), cy = Math.round(tp.y), R = 10;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx, y = cy + dy;
      if (!inb(x, y)) continue;
      if (Math.abs(dx) + Math.abs(dy) > R + 5) continue; // bevelled octagonal bastion plinth
      const p = y * W + x;
      const edge = Math.abs(dx) === R || Math.abs(dy) === R || Math.abs(dx) + Math.abs(dy) === R + 5;
      const inner = Math.abs(dx) <= R - 3 && Math.abs(dy) <= R - 3 && Math.abs(dx) + Math.abs(dy) <= R + 1;
      if (edge) out[p] = dx + dy < 0 ? T.L1 : o.K;
      else if (inner) out[p] = dx < -(R - 5) || dy < -(R - 5) ? T.WK : T.F1; // dark recessed barbette pit
      else out[p] = dx + dy < 0 ? T.L0 : T.F3; // raised parapet collar
    }
  }
  c.set(out);
  return { towers: towers.length, gates: gates.length, shadowPx, driftPx, courtPx };
}

/** Face pixel code: k = side, d = distance to its foot (1 = foot), b = band width, a = coordinate along the face. */
function faceCode(k, d, b, a, o, st) {
  const T = o.T;
  if (k === 's' || k === 'e') {
    if (d === 1) return o.K;
    if (d === b) return T.F3; // top lip catches a little light
    if (k === 's' && b >= 6) {
      // tall south face: masonry courses (2 rows each), staggered joints, darkest at the foot
      const course = Math.floor((d - 2) / 2);
      const joint = (a + course * 4) % 8 === 0;
      if ((d - 2) % 2 === 1) return T.F1; // bed joint
      return joint ? T.F1 : d <= 3 ? T.F1 : T.F2;
    }
    if (d === 2) return T.F1;
    return (a + d * 2) % 7 === 0 ? T.F1 : T.F2;
  }
  // lit faces (north / west): sandstone base course at the foot, pale glacis, bright bevel at the top
  if (d === 1) return T.B;
  if (d === b) return T.L1;
  if (b >= 4 && d === 2 && a % 6 === 0) return T.B;
  return T.L0;
}

/**
 * Court floor at canvas (x, y): packed-earth slabs 24 x 16 (staggered), lit top-left lips, dark joints, slab tone
 * variation, drain channels every 64 px, a pair of tyre tracks, sparse painted supply markings.
 */
export function courtFloor(x, y, F) {
  // everything repeats every 48 x 48 px (3 x 3 tiles) so the court interiors deduplicate into few tiles
  const X = ((x % 48) + 48) % 48, Y = ((y % 48) + 48) % 48;
  const row = Math.floor(Y / 12);
  const sx = (X + (row & 1) * 12) % 24, sy = Y % 12;
  const slab = Math.floor(((X + (row & 1) * 12) % 48) / 24);
  // drain channel: a dark 2 px gutter with grate ticks and a lit far lip
  if (Y === 36 || Y === 37) return X % 4 === 0 && Y === 36 ? F.R2 : F.R0;
  if (Y === 38) return F.W2;
  // tyre tracks: two 1 px lines running north-south, 5 px apart
  if (X === 17 || X === 22) return sy === 0 ? F.R0 : F.R1;
  // markings: a painted box on one slab of about one 48 x 48 block in four
  const marked = hash(Math.floor(x / 48), Math.floor(y / 48), 74) < 0.28;
  if (marked && slab === 1 && row === 0 && sx >= 5 && sx <= 18 && sy >= 3 && sy <= 9) {
    if (sx === 5 || sx === 18 || sy === 3 || sy === 9) return F.paint;
    if (sy === 6 && sx >= 8 && sx <= 15 && (sx - 8) % 3 !== 2) return F.mark;
  }
  if (sx === 0 || sy === 0) return F.R0;
  if (sx === 1 || sy === 1) return F.W2;
  const tone = (slab * 5 + row * 3) % 7;
  return tone === 2 ? F.R1 : tone === 5 ? F.R2 : F.W1;
}
