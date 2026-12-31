// Deterministic pixel-mask sprite compiler & art-bible linter (Track S, plan §5.2).
// Pure Node ESM, zero external dependencies (uses tools/gfx/png.mjs).
import { readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

/** Load assets/palettes/units.json and build lookup helpers. */
export function loadUnitsPalette(palettePath) {
  const raw = JSON.parse(readFileSync(palettePath, 'utf8'));
  const byRef = new Map();
  const rampOfHex = new Map();
  const hexToRgba = (hex) => {
    const clean = hex.replace('#', '');
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      255,
    ];
  };

  if (raw.shared?.outline) {
    const hex = raw.shared.outline.toLowerCase();
    byRef.set('shared.outline', { hex, rgba: hexToRgba(hex), ramp: 'shared.outline', index: 0 });
    rampOfHex.set(hex, { ramp: 'shared.outline', index: 0 });
  }
  for (const [key, val] of Object.entries(raw)) {
    if (!Array.isArray(val)) continue;
    val.forEach((h, idx) => {
      const hex = h.toLowerCase();
      const entry = { hex, rgba: hexToRgba(hex), ramp: key, index: idx };
      byRef.set(`${key}[${idx}]`, entry);
      rampOfHex.set(hex, { ramp: key, index: idx });
    });
  }
  return { raw, byRef, rampOfHex };
}

/** `x, y` as two integers. `Number('')` is 0, so a missing token has to be caught here rather than by NaN checks. */
function parseIntPair(text, where, what) {
  const tokens = text.split(',').map((s) => s.trim());
  if (tokens.length !== 2 || !tokens.every((t) => /^-?\d+$/.test(t))) {
    throw new Error(`${where}: invalid ${what} "${text}" (expected two integers "x, y")`);
  }
  return tokens.map(Number);
}

/**
 * Parse a .pm pixel-mask source file.
 *
 * Supported header keys:
 *   id: <sprite id>
 *   layer: <RenderLayerId>
 *   anchor: <x>, <y>
 *   silhouette: true|false
 *   tags: tag1, tag2
 *   mirrorX: true|false        (author left half; mirror horizontally before overrides/patches)
 *   mirrorCenter: even|odd     (default even; odd shares the rightmost column of grid as center axis)
 *   from: <base sprite id>     (derive grid from another sprite)
 *   transform: none|rot90cw|rot180|rot270cw|flipX|flipY|transpose|antitranspose
 *   relight: false|topLeft     (re-shade derived material clusters + selective outline for top-left key light)
 *   relightBarrelDir: <deg>    (optional barrel angle in degrees clockwise from north for barrel highlight cue)
 *
 * Sections:
 *   legend:
 *     <char> = transparent | shared.outline | <ramp>[<idx>]
 *   grid:
 *     <rows of 1-char-per-pixel, leading whitespace stripped uniformly or per-row trimmed>
 *   patch: <x>, <y>            (repeatable; '.' keeps existing pixel, '!' erases to transparent)
 *     <rows>
 *   overrides:
 *     <x>, <y> = <chars>       ('!' erases to transparent)
 */
export function parsePmFile(filePath, text = readFileSync(filePath, 'utf8')) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const meta = {
    filePath,
    id: basename(filePath, '.pm'),
    layer: 'L2_GroundUnits',
    anchorX: null,
    anchorY: null,
    silhouette: true,
    tags: [],
    mirrorX: false,
    mirrorCenter: 'even',
    from: null,
    transform: 'none',
    relight: false,
    relightBarrelDir: null,
    replaces: null,
    wreckOf: null,
    legend: new Map([['.', null]]),
    grid: null,
    patches: [],
    overrides: [],
  };

  let section = null;
  let currentPatch = null;

  for (let lineNo = 0; lineNo < lines.length; lineNo++) {
    const rawLine = lines[lineNo];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed === 'legend:') {
      section = 'legend';
      continue;
    }
    if (trimmed === 'grid:') {
      section = 'grid';
      meta.grid = [];
      continue;
    }
    if (trimmed === 'overrides:') {
      section = 'overrides';
      continue;
    }
    if (trimmed.startsWith('patch:')) {
      section = 'patch';
      const coords = parseIntPair(trimmed.slice('patch:'.length).trim(), `${filePath}:${lineNo + 1}`, 'patch header');
      currentPatch = { x: coords[0], y: coords[1], rows: [] };
      meta.patches.push(currentPatch);
      continue;
    }

    // Header key: value when not indented (or before sections)
    if (!rawLine.startsWith(' ') && !rawLine.startsWith('\t') && trimmed.includes(':')) {
      section = null;
      const idx = trimmed.indexOf(':');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      if (key === 'id') meta.id = val;
      else if (key === 'layer') meta.layer = val;
      else if (key === 'anchor') {
        const [ax, ay] = parseIntPair(val, `${filePath}:${lineNo + 1}`, 'anchor');
        meta.anchorX = ax;
        meta.anchorY = ay;
      } else if (key === 'silhouette') meta.silhouette = val === 'true';
      else if (key === 'tags') meta.tags = val ? val.split(',').map((s) => s.trim()).filter(Boolean) : [];
      else if (key === 'mirrorX') meta.mirrorX = val === 'true';
      else if (key === 'mirrorCenter') meta.mirrorCenter = val;
      else if (key === 'from') meta.from = val;
      else if (key === 'transform') meta.transform = val;
      else if (key === 'relight') meta.relight = val === 'topLeft' || val === 'aircraftTopLeft' ? val : false;
      else if (key === 'relightBarrelDir') meta.relightBarrelDir = Number(val);
      else if (key === 'replaces') meta.replaces = val || null;
      else if (key === 'wreckOf') meta.wreckOf = val || null;
      else throw new Error(`${filePath}:${lineNo + 1}: unknown header key "${key}"`);
      continue;
    }

    if (section === 'legend') {
      const eq = trimmed.indexOf('=');
      if (eq < 1) throw new Error(`${filePath}:${lineNo + 1}: invalid legend entry "${trimmed}"`);
      const ch = trimmed.slice(0, eq).trim();
      const ref = trimmed.slice(eq + 1).trim();
      if (ch.length !== 1) throw new Error(`${filePath}:${lineNo + 1}: legend key must be 1 char, got "${ch}"`);
      meta.legend.set(ch, ref === 'transparent' ? null : ref);
    } else if (section === 'grid') {
      meta.grid.push(trimmed);
    } else if (section === 'patch') {
      currentPatch.rows.push(trimmed);
    } else if (section === 'overrides') {
      const eq = trimmed.indexOf('=');
      if (eq < 1) throw new Error(`${filePath}:${lineNo + 1}: invalid override "${trimmed}"`);
      const left = trimmed.slice(0, eq).trim();
      const chars = trimmed.slice(eq + 1).trim();
      const [xs, ys] = parseIntPair(left, `${filePath}:${lineNo + 1}`, 'override coords');
      meta.overrides.push({ x: xs, y: ys, chars });
    } else {
      throw new Error(`${filePath}:${lineNo + 1}: unexpected line outside section: "${trimmed}"`);
    }
  }
  return meta;
}

/** Transform a 2D array of token refs (strings or null). */
function transformCells(cells, w, h, transform) {
  if (transform === 'none') return { cells: cells.slice(), w, h };
  let outW = w;
  let outH = h;
  if (transform === 'rot90cw' || transform === 'rot270cw' || transform === 'transpose' || transform === 'antitranspose') {
    outW = h;
    outH = w;
  }
  const out = new Array(outW * outH).fill(null);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = cells[y * w + x];
      let nx = x;
      let ny = y;
      switch (transform) {
        case 'rot90cw':
          nx = h - 1 - y;
          ny = x;
          break;
        case 'rot180':
          nx = w - 1 - x;
          ny = h - 1 - y;
          break;
        case 'rot270cw':
          nx = y;
          ny = w - 1 - x;
          break;
        case 'flipX':
          nx = w - 1 - x;
          ny = y;
          break;
        case 'flipY':
          nx = x;
          ny = h - 1 - y;
          break;
        case 'transpose':
          nx = y;
          ny = x;
          break;
        case 'antitranspose':
          nx = h - 1 - y;
          ny = w - 1 - x;
          break;
        default:
          throw new Error(`Unknown transform: ${transform}`);
      }
      out[ny * outW + nx] = v;
    }
  }
  return { cells: out, w: outW, h: outH };
}

/**
 * Deterministic top-left relight pass for rotated/flipped turret frames.
 * Preserves each pixel's material ramp (olive, steel, dark_metal, navy_hull, etc.),
 * re-computes lighting along top-left key light L=(-0.707, -0.707) using local
 * silhouette elevation + 4-neighbor exposure, and re-applies selective outline
 * (#0b0d1a on bottom/right exposed silhouette edges, ramp[0] on top/left lit edges).
 */
function relightTopLeft(cells, w, h, palette, barrelDirDeg) {
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && cells[y * w + x] !== null;

  // Step 1: Identify each opaque pixel's underlying material ramp.
  // For outline pixels, inherit the most common non-outline neighbor material.
  const matOf = new Array(w * h).fill(null);
  const rampLen = (ramp) => (Array.isArray(palette.raw[ramp]) ? palette.raw[ramp].length : 1);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ref = cells[y * w + x];
      if (!ref) continue;
      const entry = palette.byRef.get(ref);
      if (!entry) throw new Error(`Unknown palette ref: ${ref}`);
      if (entry.ramp !== 'shared.outline') {
        matOf[y * w + x] = entry.ramp;
      }
    }
  }
  // Fill outline pixels from adjacent non-outline material
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (cells[y * w + x] === null || matOf[y * w + x] !== null) continue;
      const counts = new Map();
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && matOf[ny * w + nx]) {
          const r = matOf[ny * w + nx];
          counts.set(r, (counts.get(r) ?? 0) + (dx === 0 || dy === 0 ? 2 : 1));
        }
      }
      let best = 'olive';
      let bestC = -1;
      for (const [r, c] of counts.entries()) {
        if (c > bestC) {
          best = r;
          bestC = c;
        }
      }
      matOf[y * w + x] = best;
    }
  }

  // Use canvas pivot center for steady dome shading across all rotation frames
  const cx = Math.floor(w / 2);
  const cy = Math.floor(h / 2);
  let minX = w, maxX = 0, minY = h, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const rad = Math.max(4, Math.min(w, h) * 0.34);

  const out = new Array(w * h).fill(null);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      const mat = matOf[y * w + x];
      const len = rampLen(mat);

      const nL = isOpaque(x - 1, y);
      const nR = isOpaque(x + 1, y);
      const nU = isOpaque(x, y - 1);
      const nD = isOpaque(x, y + 1);
      const n4 = (nL ? 1 : 0) + (nR ? 1 : 0) + (nU ? 1 : 0) + (nD ? 1 : 0);
      const isEdge = n4 < 4;

      // Thin protruding feature (e.g. gun barrel: 2-3 px wide) — never swallow the lit top-left face with outline!
      const isThinSteel = (mat === 'steel' || mat === 'dark_metal') && n4 <= 2;

      // Outward 2D silhouette normal at boundary
      if (isEdge) {
        let ox = 0;
        let oy = 0;
        if (!nL) ox -= 1;
        if (!nR) ox += 1;
        if (!nU) oy -= 1;
        if (!nD) oy += 1;
        // Dot with shadow direction (+0.707, +0.707) = bottom-right
        const shadowDot = ox * 0.707 + oy * 0.707;
        if (isThinSteel) {
          // Keep barrels crisp & metallic at every angle: bright top-left ridge, dark shadow edge
          if (shadowDot < -0.05) {
            out[y * w + x] = mat === 'steel' ? 'steel[3]' : 'steel[2]';
          } else if (shadowDot > 0.35 && (nL || nU)) {
            // Only outline the true bottom-right underside when backed by a top-left lit barrel pixel
            out[y * w + x] = 'shared.outline';
          } else {
            out[y * w + x] = mat === 'steel' ? 'steel[2]' : 'dark_metal[2]';
          }
          continue;
        }
        if (shadowDot > 0.05) {
          // Shadow-side selective outline
          out[y * w + x] = 'shared.outline';
        } else if (shadowDot < -0.05) {
          // Lit-side edge: darkest tone of material (or ramp[1] for bright steel barrel tip)
          out[y * w + x] = `${mat}[${mat === 'steel' ? 2 : mat === 'dark_metal' ? 1 : 0}]`;
        } else {
          // Grazing corner (top-right or bottom-left): use shared outline on bottom-left, dark ramp on top-right
          out[y * w + x] = oy > 0 ? 'shared.outline' : `${mat}[0]`;
        }
        continue;
      }

      // Interior pixel: combine local bevel normal (distance to lit vs shadow boundary) + global top-left slope
      const upLeftEdge = !isOpaque(x - 1, y - 1) || !isOpaque(x - 1, y) || !isOpaque(x, y - 1) ||
                         !isOpaque(x - 2, y) || !isOpaque(x, y - 2);
      const dnRightEdge = !isOpaque(x + 1, y + 1) || !isOpaque(x + 1, y) || !isOpaque(x, y + 1) ||
                          !isOpaque(x + 2, y) || !isOpaque(x, y + 2);

      // Material-transition bevel (e.g., hatch or mantlet rising above turret roof)
      const sameUL = matOf[(y - 1) * w + x] === mat && matOf[y * w + (x - 1)] === mat;
      const sameDR = matOf[(y + 1) * w + x] === mat && matOf[y * w + (x + 1)] === mat;

      // Global top-left light dot in [-1, 1]
      const gDot = (-(x - cx) * 0.72 - (y - cy) * 0.72) / rad;

      let score = 0.5 + gDot * 0.36;
      if (upLeftEdge) score += 0.24;
      if (dnRightEdge) score -= 0.28;
      if (!sameUL && sameDR) score += 0.14;
      if (!sameDR && sameUL) score -= 0.14;

      // Preserve crisp highlight on bright materials (steel / glass / marking_yellow)
      if (mat === 'steel') score += 0.08;
      if (mat === 'dark_metal') score -= 0.04;

      // Subtle boost along top-left edge of barrel if barrelDirDeg is set
      if (barrelDirDeg !== null && mat === 'dark_metal') {
        const radAng = (barrelDirDeg * Math.PI) / 180;
        const bx = Math.sin(radAng);
        const by = -Math.cos(radAng);
        const along = (x - cx) * bx + (y - cy) * by;
        if (along > 3) {
          // Cross-section normal perpendicular to barrel pointing toward top-left
          const px1 = -by, py1 = bx;
          const sign = px1 * -0.707 + py1 * -0.707 >= 0 ? 1 : -1;
          const nx = px1 * sign;
          const ny = py1 * sign;
          const across = (x - cx) * nx + (y - cy) * ny;
          if (across > 0.25) score += 0.25;
          else if (across < -0.25) score -= 0.22;
        }
      }

      // Quantize cleanly to ramp index (avoiding index 0 on lit interior unless dark)
      const clamped = Math.max(0, Math.min(0.999, score));
      let idx = Math.floor(clamped * len);
      // Restrain top highlight (len - 1) to only peak top-left pixels
      if (idx === len - 1 && score < 0.84) idx = len - 2;
      out[y * w + x] = `${mat}[${idx}]`;
    }
  }
  return out;
}

/**
 * Deterministic top-left relight pass tailored for 16-direction small aircraft & hover craft.
 * Preserves cockpit glass specularity, squadron markings, thin wingtips/tailplanes,
 * fuselage-over-wing 3D ridge shading, and selective #0b0d1a shadow-side outlines.
 */
function relightAircraftTopLeft(cells, w, h, palette) {
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && cells[y * w + x] !== null;
  const rampLen = (ramp) => (Array.isArray(palette.raw[ramp]) ? palette.raw[ramp].length : 1);

  // Step 1: Recover underlying material ramp for every opaque pixel.
  const matOf = new Array(w * h).fill(null);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ref = cells[y * w + x];
      if (!ref) continue;
      const entry = palette.byRef.get(ref);
      if (!entry) throw new Error(`Unknown palette ref: ${ref}`);
      if (entry.ramp !== 'shared.outline') matOf[y * w + x] = entry.ramp;
    }
  }
  // Fill outline pixels from adjacent non-outline material (2 passes in case of thick corner)
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (cells[y * w + x] === null || matOf[y * w + x] !== null) continue;
        const counts = new Map();
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && matOf[ny * w + nx]) {
            const r = matOf[ny * w + nx];
            // Prefer hull/wing body materials over glass & markings when inheriting outline
            const weight = (dx === 0 || dy === 0 ? 3 : 1) * (r === 'glass' || r === 'marking_yellow' || r === 'livery_orange' || r === 'livery_red' || r === 'pickup_gold' ? 0.12 : 1);
            counts.set(r, (counts.get(r) ?? 0) + weight);
          }
        }
        let best = null;
        let bestC = -1;
        for (const [r, c] of counts.entries()) {
          if (c > bestC) {
            best = r;
            bestC = c;
          }
        }
        if (best) matOf[y * w + x] = best;
      }
    }
  }
  for (let i = 0; i < w * h; i++) {
    if (cells[i] !== null && matOf[i] === null) matOf[i] = 'steel';
  }

  // Step 2: Distance transform from transparent exterior (thickness proxy: fuselage > wingtip)
  const dist = new Int16Array(w * h);
  const queue = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      if (!isOpaque(x - 1, y) || !isOpaque(x + 1, y) || !isOpaque(x, y - 1) || !isOpaque(x, y + 1)) {
        dist[y * w + x] = 1;
        queue.push(x, y);
      }
    }
  }
  let head = 0;
  while (head < queue.length) {
    const x = queue[head++];
    const y = queue[head++];
    const d = dist[y * w + x];
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (isOpaque(nx, ny) && dist[ny * w + nx] === 0) {
        dist[ny * w + nx] = d + 1;
        queue.push(nx, ny);
      }
    }
  }

  // Step 3: Global centroid + glass cockpit centroid
  let sumX = 0, sumY = 0, count = 0;
  let gSumX = 0, gSumY = 0, gCount = 0;
  let minX = w, maxX = 0, minY = h, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      sumX += x; sumY += y; count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (matOf[y * w + x] === 'glass') {
        gSumX += x; gSumY += y; gCount++;
      }
    }
  }
  const cx = count ? sumX / count : w / 2;
  const cy = count ? sumY / count : h / 2;
  const rad = Math.max(6, Math.max(maxX - minX, maxY - minY) * 0.52);
  const gcx = gCount ? gSumX / gCount : cx;
  const gcy = gCount ? gSumY / gCount : cy;

  const MARKING_RAMPS = new Set(['marking_yellow', 'livery_orange', 'livery_red', 'pickup_gold']);
  const out = new Array(w * h).fill(null);
  const outIdx = new Int8Array(w * h).fill(-1);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      const mat = matOf[y * w + x];
      const len = rampLen(mat);
      const nL = isOpaque(x - 1, y);
      const nR = isOpaque(x + 1, y);
      const nU = isOpaque(x, y - 1);
      const nD = isOpaque(x, y + 1);
      const n4 = (nL ? 1 : 0) + (nR ? 1 : 0) + (nU ? 1 : 0) + (nD ? 1 : 0);
      const isEdge = n4 < 4;
      const gDot = (-(x - cx) * 0.707 - (y - cy) * 0.707) / rad;

      // Cockpit glass: always jewel-lit from top-left (3-tone: 0, 2, 3 to stay well <= 16 colours)
      if (mat === 'glass') {
        const cDot = -(x - gcx) * 0.707 - (y - gcy) * 0.707;
        let idx = 0;
        if (cDot >= 0.45) idx = Math.min(len - 1, 3);
        else if (cDot >= -0.20) idx = Math.min(len - 1, 2);
        else idx = 0;
        out[y * w + x] = `glass[${idx}]`;
        outIdx[y * w + x] = idx;
        continue;
      }

      if (isEdge) {
        let ox = 0;
        let oy = 0;
        if (!nL) ox -= 1;
        if (!nR) ox += 1;
        if (!nU) oy -= 1;
        if (!nD) oy += 1;
        const shadowDot = ox * 0.707 + oy * 0.707;

        // Thin wingtips, booms, tail fins, nose cones (n4 <= 2): protect lit side & markings!
        if (n4 <= 2) {
          if ((shadowDot > 0.15 || (!nR && !nD)) && (nL || nU)) {
            out[y * w + x] = 'shared.outline';
          } else if (shadowDot < -0.05) {
            const idx = MARKING_RAMPS.has(mat)
              ? Math.max(0, mat === 'marking_yellow' ? 1 : len - 2)
              : mat === 'steel' || mat === 'livery_ivory'
                ? Math.min(len - 1, 3)
                : Math.min(len - 2, Math.max(1, Math.floor(len * 0.55)));
            out[y * w + x] = `${mat}[${idx}]`;
            outIdx[y * w + x] = idx;
          } else {
            const idx = shadowDot > 0.05 ? (mat === 'steel' ? 1 : 0) : Math.min(len - 2, 1);
            out[y * w + x] = shadowDot > 0.15 ? 'shared.outline' : `${mat}[${idx}]`;
            if (out[y * w + x] !== 'shared.outline') outIdx[y * w + x] = idx;
          }
          continue;
        }

        // Standard silhouette edge
        if (shadowDot > 0.02 || (!nR && !nD)) {
          out[y * w + x] = 'shared.outline';
        } else if (shadowDot < -0.02) {
          // Sunlit top/left edge: clean darker-mid rim on body, bright on markings/steel
          let idx;
          if (MARKING_RAMPS.has(mat)) {
            idx = gDot > -0.20 ? Math.min(len - 1, mat === 'marking_yellow' ? 1 : len - 2) : 0;
          } else if (mat === 'steel' || mat === 'livery_ivory') {
            idx = gDot > -0.15 ? Math.min(len - 1, 3) : 1;
          } else if (mat === 'dark_metal') {
            idx = gDot > 0 ? 2 : 1;
          } else {
            idx = gDot > 0.12 ? Math.min(len - 2, 2) : 1;
          }
          out[y * w + x] = `${mat}[${idx}]`;
          outIdx[y * w + x] = idx;
        } else {
          // Grazing corner (top-right or bottom-left): outline bottom-facing or right-facing grazers
          if (oy > 0 || ox > 0) {
            out[y * w + x] = 'shared.outline';
          } else {
            const idx = MARKING_RAMPS.has(mat) ? Math.min(len - 2, 1) : 1;
            out[y * w + x] = `${mat}[${Math.min(len - 1, idx)}]`;
            outIdx[y * w + x] = Math.min(len - 1, idx);
          }
        }
        continue;
      }

      // Interior pixel: combine global sun slope, local silhouette bevel, and 3D thickness ridge
      const upLeftEdge = !isOpaque(x - 1, y - 1) || !isOpaque(x - 1, y) || !isOpaque(x, y - 1) ||
                         !isOpaque(x - 2, y) || !isOpaque(x, y - 2);
      const dnRightEdge = !isOpaque(x + 1, y + 1) || !isOpaque(x + 1, y) || !isOpaque(x, y + 1) ||
                          !isOpaque(x + 2, y) || !isOpaque(x, y + 2);
      const dHere = dist[y * w + x];
      const dUL = dist[(y - 1) * w + (x - 1)];
      const dDR = dist[(y + 1) * w + (x + 1)];

      const sameUL = matOf[(y - 1) * w + x] === mat && matOf[y * w + (x - 1)] === mat;
      const sameDR = matOf[(y + 1) * w + x] === mat && matOf[y * w + (x + 1)] === mat;

      let score = 0.50 + gDot * 0.34;
      if (upLeftEdge) score += 0.20;
      if (dnRightEdge) score -= 0.24;
      if (dHere > dUL) score += 0.12;
      if (dHere > dDR && dHere >= 2) score -= 0.10;
      if (!sameUL && sameDR) score -= 0.10; // slight cast shadow from adjacent top-left structure
      if (!sameDR && sameUL) score += 0.08;

      if (MARKING_RAMPS.has(mat)) {
        // Keep squadron markings vivid and legible on both wings
        score = 0.54 + gDot * 0.34 + (upLeftEdge ? 0.12 : 0) - (dnRightEdge ? 0.16 : 0);
      } else if (mat === 'steel' || mat === 'livery_ivory') {
        score += 0.08;
      } else if (mat === 'dark_metal') {
        score -= 0.06;
      }

      const clamped = Math.max(0, Math.min(0.999, score));
      let idx = Math.floor(clamped * len);
      // Restrain peak highlight (len - 1) to crisp top-left sunlit crests
      if (idx === len - 1 && score < 0.82) idx = len - 2;
      // Keep marking_yellow restrained to [0, 1], steel >= 1, and dark_metal <= 1 on dark wells so palettes stay <= 15
      if (mat === 'marking_yellow' && idx > 1) idx = 1;
      if (mat === 'steel' && idx < 1) idx = 1;
      if (mat === 'dark_metal' && idx > 2) idx = 2;
      // Avoid pitch-dark index 0 in the brightly lit upper-left interior
      if (idx === 0 && gDot > 0.15 && !dnRightEdge) idx = 1;
      out[y * w + x] = `${mat}[${idx}]`;
      outIdx[y * w + x] = idx;
    }
  }

  // Step 4: Gentle 1-pass cluster smoothing on interior body pixels (reduces stray 1-px noise)
  const smoothed = out.slice();
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const idx = outIdx[i];
      if (idx < 0) continue;
      const mat = matOf[i];
      if (mat === 'glass' || MARKING_RAMPS.has(mat)) continue;
      if (!isOpaque(x - 1, y) || !isOpaque(x + 1, y) || !isOpaque(x, y - 1) || !isOpaque(x, y + 1)) continue;
      const nbrs = [];
      let same = 0;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const ni = (y + dy) * w + (x + dx);
        if (matOf[ni] === mat && outIdx[ni] >= 0) {
          if (outIdx[ni] === idx) same++;
          nbrs.push(outIdx[ni]);
        }
      }
      if (same === 0 && nbrs.length >= 3) {
        // Snap isolated tone to median neighbor index
        nbrs.sort((a, b) => a - b);
        const med = nbrs[Math.floor(nbrs.length / 2)];
        if (Math.abs(med - idx) === 1) {
          smoothed[i] = `${mat}[${med}]`;
        }
      }
    }
  }
  return smoothed;
}

/** Compile all .pm files of a directory (or a Map of file name -> text) into resolved pixel grids + RGBA buffers. */
export function compileAllSprites(source, palette) {
  const texts = source instanceof Map ? source : null;
  const files = (texts ? [...texts.keys()] : readdirSync(source))
    .filter((f) => f.endsWith('.pm'))
    .sort();

  const parsed = new Map();
  for (const f of files) {
    const pm = texts ? parsePmFile(f, texts.get(f)) : parsePmFile(join(source, f));
    if (parsed.has(pm.id)) throw new Error(`Duplicate sprite id: ${pm.id}`);
    parsed.set(pm.id, pm);
  }

  const resolved = new Map();

  function resolveSprite(id, stack = new Set()) {
    if (resolved.has(id)) return resolved.get(id);
    if (stack.has(id)) throw new Error(`Cyclic sprite inheritance: ${[...stack, id].join(' -> ')}`);
    const pm = parsed.get(id);
    if (!pm) throw new Error(`Missing sprite "${id}"`);
    stack.add(id);

    let cells;
    let w;
    let h;
    let legend = new Map(pm.legend);

    if (pm.from) {
      const base = resolveSprite(pm.from, stack);
      // Merge base legend with child legend so overrides can use either
      const mergedLegend = new Map(base.legend);
      for (const [k, v] of pm.legend.entries()) mergedLegend.set(k, v);
      legend = mergedLegend;

      const xformed = transformCells(base.cells, base.w, base.h, pm.transform);
      cells = xformed.cells;
      w = xformed.w;
      h = xformed.h;
      if (pm.relight === 'topLeft') {
        cells = relightTopLeft(cells, w, h, palette, pm.relightBarrelDir);
      } else if (pm.relight === 'aircraftTopLeft') {
        cells = relightAircraftTopLeft(cells, w, h, palette);
      }
      if (pm.anchorX === null) pm.anchorX = base.anchorX;
      if (pm.anchorY === null) pm.anchorY = base.anchorY;
    } else {
      if (!pm.grid || pm.grid.length === 0) {
        throw new Error(`${pm.filePath}: missing grid section`);
      }
      const rawH = pm.grid.length;
      const rawW = pm.grid[0].length;
      for (let y = 0; y < rawH; y++) {
        if (pm.grid[y].length !== rawW) {
          throw new Error(`${pm.filePath}: grid row ${y} length ${pm.grid[y].length} !== ${rawW}`);
        }
      }
      if (pm.mirrorX) {
        const odd = pm.mirrorCenter === 'odd';
        w = odd ? rawW * 2 - 1 : rawW * 2;
        h = rawH;
        cells = new Array(w * h).fill(null);
        for (let y = 0; y < rawH; y++) {
          for (let x = 0; x < rawW; x++) {
            const ch = pm.grid[y][x];
            if (!legend.has(ch)) throw new Error(`${pm.filePath}: unknown char "${ch}" at (${x},${y})`);
            const ref = legend.get(ch);
            cells[y * w + x] = ref;
            const mx = w - 1 - x;
            cells[y * w + mx] = ref;
          }
        }
      } else {
        w = rawW;
        h = rawH;
        cells = new Array(w * h).fill(null);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const ch = pm.grid[y][x];
            if (!legend.has(ch)) throw new Error(`${pm.filePath}: unknown char "${ch}" at (${x},${y})`);
            cells[y * w + x] = legend.get(ch);
          }
        }
      }
    }

    // Apply 2D patches ('.' keeps existing, '!' erases to transparent)
    for (const p of pm.patches) {
      for (let dy = 0; dy < p.rows.length; dy++) {
        const row = p.rows[dy];
        for (let dx = 0; dx < row.length; dx++) {
          const ch = row[dx];
          if (ch === '.') continue;
          const x = p.x + dx;
          const y = p.y + dy;
          if (x < 0 || y < 0 || x >= w || y >= h) {
            throw new Error(`${pm.filePath}: patch out of bounds at (${x},${y}) in ${w}x${h}`);
          }
          if (ch === '!') {
            cells[y * w + x] = null;
          } else {
            if (!legend.has(ch)) throw new Error(`${pm.filePath}: unknown patch char "${ch}" at (${x},${y})`);
            cells[y * w + x] = legend.get(ch);
          }
        }
      }
    }

    // Apply single-line overrides
    for (const ov of pm.overrides) {
      for (let i = 0; i < ov.chars.length; i++) {
        const ch = ov.chars[i];
        const x = ov.x + i;
        const y = ov.y;
        if (x < 0 || y < 0 || x >= w || y >= h) {
          throw new Error(`${pm.filePath}: override out of bounds at (${x},${y}) in ${w}x${h}`);
        }
        if (ch === '!') {
          cells[y * w + x] = null;
        } else {
          if (!legend.has(ch)) throw new Error(`${pm.filePath}: unknown override char "${ch}" at (${x},${y})`);
          cells[y * w + x] = legend.get(ch);
        }
      }
    }

    // Rasterize to RGBA
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const ref = cells[i];
      if (!ref) continue;
      const entry = palette.byRef.get(ref);
      if (!entry) throw new Error(`${pm.filePath}: palette ref "${ref}" not found in units.json`);
      const o = i * 4;
      data[o] = entry.rgba[0];
      data[o + 1] = entry.rgba[1];
      data[o + 2] = entry.rgba[2];
      data[o + 3] = 255;
    }

    const sprite = {
      id: pm.id,
      w,
      h,
      anchorX: pm.anchorX ?? Math.floor(w / 2),
      anchorY: pm.anchorY ?? Math.floor(h / 2),
      layer: pm.layer,
      silhouette: pm.silhouette,
      tags: pm.tags,
      replaces: pm.replaces,
      wreckOf: pm.wreckOf,
      legend,
      cells,
      data,
    };
    resolved.set(id, sprite);
    return sprite;
  }

  for (const id of parsed.keys()) resolveSprite(id);
  return [...resolved.values()];
}

/** Deterministic shelf-packer with 1px transparent padding between sprites. */
export function packSprites(sprites, maxWidth = 256, pad = 1, options = {}) {
  // Stable order: sort by height desc, then id asc for clean compact packing
  const sorted = [...sprites].sort((a, b) => (b.h - a.h) || a.id.localeCompare(b.id));
  let x = pad;
  let y = pad;
  let rowH = 0;
  let sheetW = 0;
  const placements = [];

  for (const s of sorted) {
    if (x + s.w + pad > maxWidth && x > pad) {
      x = pad;
      y += rowH + pad;
      rowH = 0;
    }
    placements.push({ sprite: s, x, y });
    x += s.w + pad;
    if (x > sheetW) sheetW = x;
    if (s.h > rowH) rowH = s.h;
  }
  const sheetH = y + rowH + pad;
  const data = new Uint8Array(sheetW * sheetH * 4);

  for (const { sprite, x: px, y: py } of placements) {
    for (let sy = 0; sy < sprite.h; sy++) {
      const srcOff = sy * sprite.w * 4;
      const dstOff = ((py + sy) * sheetW + px) * 4;
      data.set(sprite.data.subarray(srcOff, srcOff + sprite.w * 4), dstOff);
    }
  }

  // Output manifest entries sorted deterministically by sprite id
  const manifestSprites = placements
    .map(({ sprite, x: px, y: py }) => {
      const entry = {
        id: sprite.id,
        x: px,
        y: py,
        w: sprite.w,
        h: sprite.h,
        anchorX: sprite.anchorX,
        anchorY: sprite.anchorY,
        layer: sprite.layer,
        pixelScale: 1,
        silhouette: sprite.silhouette,
        tags: sprite.tags,
      };
      if (sprite.replaces) entry.replaces = sprite.replaces;
      if (sprite.wreckOf) entry.wreckOf = sprite.wreckOf;
      return entry;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const manifest = {
    version: 1,
    generator: 'pixelmask/v1',
    image: 'sheet.png',
    ...(options.dirSets && options.dirSets.length ? { dirSets: options.dirSets } : {}),
    sprites: manifestSprites,
  };

  return {
    image: { width: sheetW, height: sheetH, data },
    manifest,
  };
}

function rgbToHsv(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** Art-bible lint metrics for a compiled sprite. */
export function lintSprite(sprite) {
  const { w, h, cells, data } = sprite;
  const isOpaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && cells[y * w + x] !== null;

  const uniqueColors = new Set();
  let opaqueCount = 0;
  let edgeCount = 0;
  let darkEdgeCount = 0;
  let forbiddenCount = 0;
  let orphanCount = 0;
  let minX = w, maxX = -1, minY = h, maxY = -1;
  let tlVSum = 0, tlN = 0, brVSum = 0, brN = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isOpaque(x, y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ref = cells[y * w + x];
      if (!ref) continue;
      opaqueCount++;
      uniqueColors.add(ref);
      const o = (y * w + x) * 4;
      const { h: hue, s, v } = rgbToHsv(data[o], data[o + 1], data[o + 2]);
      if (hue >= 280 && hue <= 340 && s > 0.55 && v > 0.55) forbiddenCount++;

      const isEdge = !(isOpaque(x - 1, y) && isOpaque(x + 1, y) && isOpaque(x, y - 1) && isOpaque(x, y + 1));
      if (isEdge) {
        edgeCount++;
        if (ref === 'shared.outline') darkEdgeCount++;
      }

      // Check 4-connected orphan pixel (exact same color has 0 4-neighbors AND is not a highlight/glint/outline)
      let sameN = 0;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && cells[ny * w + nx] === ref) sameN++;
      }
      if (sameN === 0 && ref !== 'shared.outline' && !ref.endsWith('[4]') && !ref.endsWith('[3]') && !ref.endsWith('[2]')) {
        orphanCount++;
      }

      if (x <= midX && y <= midY) { tlVSum += v; tlN++; }
      if (x >= midX && y >= midY) { brVSum += v; brN++; }
    }
  }

  const darkEdgeFrac = edgeCount > 0 ? darkEdgeCount / edgeCount : 0;
  const tlV = tlN > 0 ? tlVSum / tlN : 0;
  const brV = brN > 0 ? brVSum / brN : 0;

  return {
    id: sprite.id,
    canvas: `${w}x${h}`,
    bbox: opaqueCount ? `${maxX - minX + 1}x${maxY - minY + 1}` : '0x0',
    colors: uniqueColors.size,
    darkEdgeFrac: Number(darkEdgeFrac.toFixed(2)),
    tlV: Number(tlV.toFixed(3)),
    brV: Number(brV.toFixed(3)),
    litBias: Number((tlV - brV).toFixed(3)),
    orphans: orphanCount,
    forbidden: forbiddenCount,
  };
}
