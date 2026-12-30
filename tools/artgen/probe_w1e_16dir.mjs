#!/usr/bin/env node
// Lane W1E — P10 Hard-Capped Gated R&D Probe: Small 16-Dir Units (read-only on assets/).
//
// Evaluates PixelLab v2 (/generate-image-v2, /create-8-direction-object, /rotate) against
// shipped v8s_aegis_ace (c-small, Track S, 28x28) and v8l_light_tank_hull (s2-ground, Track L, 42x42).
// NEVER writes to assets/, src/, or tests/. All cache, logs, cleaned probe PNGs, and contact sheets
// live under gitignored `agents/pixellab-upgrade/w1e/`.
//
// Usage:
//   node tools/artgen/probe_w1e_16dir.mjs                # offline --build (metrics + contact sheets)
//   node tools/artgen/probe_w1e_16dir.mjs --build        # offline --build (metrics + contact sheets)
//   node tools/artgen/probe_w1e_16dir.mjs --balance      # print live PixelLab balance only
//   node tools/artgen/probe_w1e_16dir.mjs --generate [--stage <name>]
//
// Stages (all cached & strictly guarded by LANE_BUDGET = 150 gens and MIN_LEFT = 50 gens):
//   bases            : aegis_ace + light_tank_hull 0-deg north /generate-image-v2 (2 x 10 = 20 gens)
//   aegis-reroll     : optional 1 reroll for aegis_ace north base (10 gens)
//   tank-reroll      : optional 1 reroll for light_tank_hull north base (10 gens)
//   aegis-8dir       : 1x /create-8-direction-object on curated aegis_ace north base (est <= 25 gens)
//   aegis-rot-probe  : 1x /rotate north -> north-east on aegis_ace (32x32, measure exact cost)
//   aegis-rot-rest   : remaining 6 cardinal/intercardinal /rotate calls on aegis_ace (32x32)
//   aegis-rot-16     : 8 odd 22.5-deg /rotate calls via direction_change on aegis_ace (32x32)
//   tank-rot-probe   : 1x /rotate north -> north-east on light_tank_hull (64x64, measure exact cost)
//   tank-rot-rest    : remaining 6 cardinal/intercardinal /rotate calls on light_tank_hull (64x64)
//   tank-8dir        : 1x /create-8-direction-object on curated light_tank_hull north base (est <= 25 gens)
//   tank-rot-16      : 8 odd 22.5-deg /rotate calls via direction_change on light_tank_hull (64x64)

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  cleanImage,
  countOrphanPixels,
  measureDarkEdgeFraction,
  rgbToHex,
  rgbToHsv,
} from './clean.mjs';
import { trimAlpha } from './landmarkShadow.mjs';
import { REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

export const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w1e');
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const CLEAN_DIR = join(RAW_DIR, 'cleaned');
const LEDGER_PATH = join(RAW_DIR, 'usage-ledger.jsonl');
const BALANCE_LOG_PATH = join(RAW_DIR, 'balance-log.jsonl');

const LANE_BUDGET = 150; // ABSOLUTE HARD STOP (gens)
const MIN_LEFT = 50; // Never touch $10 USD credit
const MAX_RETRIES = 3;
const RETRY_DELAYS_MS = [5000, 10000, 15000];

// Curated north-facing (0-deg) base selections updated after visually inspecting candidate sheets.
const PICKS = {
  aegis: { cacheKey: 'w1e_aegis_base_v1', file: 'raw_3.png' },
  tank: { cacheKey: 'w1e_tank_base_v2', file: 'raw_9.png' },
};

const DIRS_8 = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
];
const DIR8_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// Exact 16-dir convention: d00 = N (0°), d04 = E (90° CW), d08 = S (180°), d12 = W (270°).
// PixelLab /rotate direction_change is integer degrees (-180..180); sign verified on probe.
const ODD_16_ANGLES = [
  { idx: 1, deg: 23, label: '01' },
  { idx: 3, deg: 68, label: '03' },
  { idx: 5, deg: 113, label: '05' },
  { idx: 7, deg: 158, label: '07' },
  { idx: 9, deg: -158, label: '09' },
  { idx: 11, deg: -113, label: '11' },
  { idx: 13, deg: -68, label: '13' },
  { idx: 15, deg: -23, label: '15' },
];

const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const uniq = (a) => [...new Set(a)];
const OUTLINE = UNITS.shared.outline.toLowerCase();
const ALL_UNITS_HEX = new Set([OUTLINE]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALL_UNITS_HEX.add(c.toLowerCase());
}

// Exact sub-palettes matching shipped v8s_aegis_ace (15 colors) and v8l_light_tank_hull (13 colors).
const AEGIS_PAL_HEX = uniq([
  OUTLINE,
  ...UNITS.aegis_slate,
  ...UNITS.brass_bronze,
  ...UNITS.glass,
]);
const TANK_PAL_HEX = uniq([
  OUTLINE,
  ...UNITS.armor_khaki,
  ...UNITS.dark_metal,
  ...UNITS.marking_yellow,
]);
const AEGIS_PAL = buildPaletteEntries(AEGIS_PAL_HEX);
const TANK_PAL = buildPaletteEntries(TANK_PAL_HEX);

const AEGIS_BASE_PROMPT =
  'pure orthographic top-down 90-degree overhead 16-bit Toaplan arcade pixel art elite enemy interceptor fighter jet flying straight north with nose pointing straight up and tail straight down, distinct pointed heater-shield ogival delta flying-wing silhouette with convex curved flanks, two short swept tail-fin horns and twin recessed brass-rimmed jet thruster nozzles on the flat trailing edge, slate blue-indigo armored hull plates with crisp panel seams and bevels, polished warm brass-gold outer trim band and forward chevron spine, sleek bright cyan glass teardrop cockpit canopy near the nose, bold chunky pixel clusters, single top-left 45-degree sunlight key light highlighting upper-left edge in pale slate and bright gold, selective very dark navy-black outline on lower-right shadow edges only, no dither, no text, no cast shadow, transparent background';

const AEGIS_REROLL_PROMPT =
  'strictly flat 90-degree vertical overhead orthographic top-down 16-bit arcade shoot-em-up enemy fighter aircraft pointing directly up north, bilaterally symmetric broad ogival shield-wing airframe filling the frame cleanly, slate-blue metal armor panels with bright brass-gold border rim, center spine, and chevron stripe, small glowing cyan cockpit canopy near pointed top nose, two dark recessed twin exhaust vents with brass nozzles on the flat bottom edge between two short wingtip horns, crisp Toaplan-style pixel art with bold readable clusters, strong top-left 45-degree key light, dark navy outline only on bottom-right edge, no perspective tilt, no oblique view, no dither, no ground shadow, transparent background';

const TANK_BASE_PROMPT =
  'pure orthographic top-down 90-degree overhead 16-bit Toaplan arcade pixel art armored military light tank hull facing straight north with front pointing straight up and rear pointing straight down, strictly NO turret and NO cannon barrel and NO gun, bare rectangular tank chassis with a recessed circular dark turret ring opening centered on the upper armor deck, heavy dark charcoal steel ribbed caterpillar treads running along the full left and right sides, olive-khaki green sloped beveled armor plates with crisp panel seams and rivets, dark armored driver vision slit and two tiny amber-yellow headlights on the chamfered top front glacis, dark louvered metal engine grille deck and twin exhaust stubs at the bottom rear, bold chunky pixel clusters, single top-left 45-degree sunlight key light highlighting upper-left tread and armor bevel in pale yellow-green, selective very dark navy-black outline on lower-right shadow edges only, no dither, no cast shadow, transparent background';

const TANK_REROLL_PROMPT =
  'strictly flat 90-degree vertical overhead orthographic top-down 16-bit arcade military light tank lower hull chassis pointing straight up north, wide squat boxy nearly-square footprint filling the full width (width nearly equal to length), broad heavy dark grey metal segmented caterpillar treads on far left and far right edges, completely empty flat olive-khaki green armored upper deck between the treads with NO turret and NO gun and NO cannon barrel and NO dome, only a clean flat dark recessed circular turret-ring socket in the middle, beveled armor plates, tiny rivets, dark louvered rear engine vent grille at the bottom, and two tiny bright yellow headlights at the top front corners, Toaplan-era arcade pixel art, bold clean pixel clusters, single top-left 45-degree sunlight, dark navy outline only on bottom-right shadow side, no perspective tilt, no dither, no ground shadow, transparent background';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─────────────────────────────────────────────────────────────────────────────
// Budget & billing ledger guards
// ─────────────────────────────────────────────────────────────────────────────

function readJsonl(p) {
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function getLedgerSummary() {
  const entries = readJsonl(LEDGER_PATH);
  let totalGens = 0;
  const byEndpoint = new Map();
  for (const e of entries) {
    const u = e.usage;
    if (!u || u.type !== 'generations') {
      throw new Error(`BILLING ABORT: non-generation usage record for ${e.cacheKey}: ${JSON.stringify(u)}`);
    }
    const g = Number(u.generations ?? 0);
    totalGens += g;
    const ep = e.endpoint;
    const prev = byEndpoint.get(ep) ?? { calls: 0, gens: 0 };
    prev.calls += 1;
    prev.gens += g;
    byEndpoint.set(ep, prev);
  }
  return { totalGens, entries, byEndpoint };
}

function readBalanceLog() {
  return readJsonl(BALANCE_LOG_PATH);
}

/** Conservative lane spend: ledger total, plus fallback estimate if a logged call lacked usage. */
function getConservativeLaneSpent() {
  const { totalGens } = getLedgerSummary();
  const logged = readBalanceLog();
  let extraUnreported = 0;
  for (const row of logged) {
    if (!row.usage || row.usage.length === 0) {
      extraUnreported += Math.max(0, row.deltaGens ?? 0);
    }
  }
  return totalGens + extraUnreported;
}

function lastMeasuredEndpointCost(endpointPrefix, fallback) {
  const { entries } = getLedgerSummary();
  const matches = entries.filter(
    (e) => e.endpoint === endpointPrefix || e.endpoint.startsWith(`${endpointPrefix}:`),
  );
  if (!matches.length) return fallback;
  return Math.max(...matches.map((e) => Number(e.usage.generations ?? 0)));
}

function getEndpointCost(cacheKey) {
  const { entries } = getLedgerSummary();
  const matches = entries.filter((e) => e.cacheKey === cacheKey);
  if (!matches.length) return null;
  return matches.reduce((s, e) => s + Number(e.usage.generations ?? 0), 0);
}

function isCached(cacheKey) {
  return existsSync(join(RAW_DIR, cacheKey, 'meta.json'));
}

async function runBudgetedCall({ cacheKey, endpoint, mode, body, estCost }) {
  mkdirSync(RAW_DIR, { recursive: true });
  if (isCached(cacheKey)) {
    const meta = JSON.parse(readFileSync(join(RAW_DIR, cacheKey, 'meta.json'), 'utf8'));
    console.log(`  [CACHE] ${cacheKey} (${meta.files?.length ?? 0} files)`);
    return { meta, cached: true };
  }

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const laneSpent = getConservativeLaneSpent();
    if (laneSpent + estCost > LANE_BUDGET) {
      throw new Error(
        `BUDGET STOP: ${cacheKey} estCost=${estCost} would exceed hard cap (${laneSpent.toFixed(2)} + ${estCost} > ${LANE_BUDGET})`,
      );
    }
    const balBefore = await getBalance();
    const subBefore = Number(balBefore.subscription?.generations ?? 0);
    const usdBefore = Number(balBefore.credits?.usd ?? 0);
    if (subBefore < estCost + MIN_LEFT) {
      throw new Error(
        `BALANCE STOP: sub=${subBefore.toFixed(2)} < estCost(${estCost}) + MIN_LEFT(${MIN_LEFT})`,
      );
    }

    const t0 = Date.now();
    try {
      const meta = await generateCached({ cacheKey, endpoint, mode, body, rawDir: RAW_DIR });
      const durationMs = Date.now() - t0;
      const usageList = meta.usage ?? [];
      for (const u of usageList) {
        if (u.type !== 'generations') {
          throw new Error(`BILLING ABORT: ${cacheKey} charged non-generation usage: ${JSON.stringify(u)}`);
        }
      }
      const balAfter = await getBalance();
      const subAfter = Number(balAfter.subscription?.generations ?? 0);
      const usdAfter = Number(balAfter.credits?.usd ?? 0);
      const deltaGens = Number((subBefore - subAfter).toFixed(4));
      const usageGens = usageList.reduce((s, u) => s + Number(u.generations ?? 0), 0);

      const logRow = {
        ts: new Date().toISOString(),
        cacheKey,
        endpoint,
        mode,
        estCost,
        usage: usageList,
        usageGens,
        subBefore: Number(subBefore.toFixed(4)),
        subAfter: Number(subAfter.toFixed(4)),
        deltaGens,
        usdBefore,
        usdAfter,
        durationMs,
        fileCount: meta.files?.length ?? 0,
      };
      appendFileSync(BALANCE_LOG_PATH, `${JSON.stringify(logRow)}\n`);

      if (usdAfter < usdBefore) {
        throw new Error(`BILLING ABORT: USD dropped from $${usdBefore} to $${usdAfter} on ${cacheKey}!`);
      }

      const spentAfter = getConservativeLaneSpent();
      const note =
        usageList.length === 0
          ? ' [WARN: no usage field returned]'
          : Math.abs(deltaGens - usageGens) > 0.05
            ? ` [NOTE: deltaGens ${deltaGens} != usageGens ${usageGens}, possible concurrent Wave 1 call]`
            : '';
      console.log(
        `  [OK] ${cacheKey} (${endpoint}) -> ${meta.files?.length ?? 0} files, ` +
          `usage=${usageGens} gens, bal ${subBefore.toFixed(1)}->${subAfter.toFixed(1)} (delta=${deltaGens}), ` +
          `usd=$${usdAfter}, lane=${spentAfter.toFixed(1)}/${LANE_BUDGET}, ${durationMs}ms${note}`,
      );
      if (spentAfter > LANE_BUDGET) {
        throw new Error(`HARD CAP EXCEEDED after ${cacheKey}: ${spentAfter.toFixed(2)} > ${LANE_BUDGET}`);
      }
      return { meta, cached: false, logRow };
    } catch (err) {
      const status = err?.status;
      const isBilling = status === 402 || /quota|credit|billing/i.test(String(err?.message ?? ''));
      const isRetryable = !isBilling && (status === 429 || (status >= 500 && status < 600));
      if (isRetryable && attempt < MAX_RETRIES) {
        const delay = RETRY_DELAYS_MS[attempt];
        console.warn(`  [RETRY ${attempt + 1}/${MAX_RETRIES}] ${cacheKey}: ${err.message}; waiting ${delay}ms`);
        await sleep(delay);
        continue;
      }
      throw err;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Raster helpers & tiny 3x5 bitmap font
// ─────────────────────────────────────────────────────────────────────────────

function makeImg(w, h, rgba = [0, 0, 0, 0]) {
  const data = new Uint8Array(w * h * 4);
  if (rgba[0] || rgba[1] || rgba[2] || rgba[3]) {
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = rgba[0];
      data[i * 4 + 1] = rgba[1];
      data[i * 4 + 2] = rgba[2];
      data[i * 4 + 3] = rgba[3];
    }
  }
  return { width: w, height: h, data };
}

function cropImg(img, x, y, w, h) {
  const out = makeImg(w, h);
  for (let row = 0; row < h; row++) {
    const sy = y + row;
    if (sy < 0 || sy >= img.height) continue;
    for (let col = 0; col < w; col++) {
      const sx = x + col;
      if (sx < 0 || sx >= img.width) continue;
      const si = (sy * img.width + sx) * 4;
      const di = (row * w + col) * 4;
      out.data[di] = img.data[si];
      out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2];
      out.data[di + 3] = img.data[si + 3];
    }
  }
  return out;
}

function blitAlpha(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const si = (y * src.width + x) * 4;
      const a = src.data[si + 3];
      if (a === 0) continue;
      const di = (ty * dst.width + tx) * 4;
      if (a === 255) {
        dst.data[di] = src.data[si];
        dst.data[di + 1] = src.data[si + 1];
        dst.data[di + 2] = src.data[si + 2];
        dst.data[di + 3] = 255;
      } else {
        const af = a / 255;
        dst.data[di] = Math.round(src.data[si] * af + dst.data[di] * (1 - af));
        dst.data[di + 1] = Math.round(src.data[si + 1] * af + dst.data[di + 1] * (1 - af));
        dst.data[di + 2] = Math.round(src.data[si + 2] * af + dst.data[di + 2] * (1 - af));
        dst.data[di + 3] = 255;
      }
    }
  }
}

function fillRect(dst, x, y, w, h, rgba) {
  for (let r = Math.max(0, y); r < Math.min(dst.height, y + h); r++) {
    for (let c = Math.max(0, x); c < Math.min(dst.width, x + w); c++) {
      const i = (r * dst.width + c) * 4;
      dst.data[i] = rgba[0];
      dst.data[i + 1] = rgba[1];
      dst.data[i + 2] = rgba[2];
      dst.data[i + 3] = rgba[3];
    }
  }
}

function centerOnCanvas(img, w, h) {
  const out = makeImg(w, h);
  const ox = Math.floor((w - img.width) / 2);
  const oy = Math.floor((h - img.height) / 2);
  for (let y = 0; y < img.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= h) continue;
    for (let x = 0; x < img.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= w) continue;
      const si = (y * img.width + x) * 4;
      const di = (dy * w + dx) * 4;
      out.data[di] = img.data[si];
      out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2];
      out.data[di + 3] = img.data[si + 3];
    }
  }
  return out;
}

function fitTrimmedToCanvas(raw, canvasW, canvasH, maxW, maxH) {
  const trimmed = trimAlpha(raw);
  let fitted = trimmed;
  if (trimmed.width > maxW || trimmed.height > maxH) {
    const s = Math.min(maxW / trimmed.width, maxH / trimmed.height);
    const nw = Math.max(1, Math.round(trimmed.width * s));
    const nh = Math.max(1, Math.round(trimmed.height * s));
    fitted = makeImg(nw, nh);
    for (let y = 0; y < nh; y++) {
      const sy = Math.min(trimmed.height - 1, Math.floor((y + 0.5) / s));
      for (let x = 0; x < nw; x++) {
        const sx = Math.min(trimmed.width - 1, Math.floor((x + 0.5) / s));
        const si = (sy * trimmed.width + sx) * 4;
        const di = (y * nw + x) * 4;
        fitted.data.set(trimmed.data.subarray(si, si + 4), di);
      }
    }
  }
  return centerOnCanvas(fitted, canvasW, canvasH);
}

/** Resize preserving center (no trimming!) so wobble measurements reflect true generator stability. */
function cropCenterToCanvas(raw, canvasW, canvasH) {
  return centerOnCanvas(raw, canvasW, canvasH);
}

const FONT_3X5 = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '010'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '101', '101', '101'],
  N: ['110', '101', '101', '101', '101'],
  O: ['010', '101', '101', '101', '010'],
  P: ['110', '101', '110', '100', '100'],
  Q: ['010', '101', '101', '111', '011'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '101', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['110', '001', '010', '100', '111'],
  3: ['110', '001', '010', '001', '110'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '110', '001', '110'],
  6: ['011', '100', '111', '101', '111'],
  7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '110'],
  '-': ['000', '000', '111', '000', '000'],
  '_': ['000', '000', '000', '000', '111'],
  '/': ['001', '001', '010', '100', '100'],
  ':': ['000', '010', '000', '010', '000'],
  '.': ['000', '000', '000', '000', '010'],
  '+': ['000', '010', '111', '010', '000'],
  '(': ['010', '100', '100', '100', '010'],
  ')': ['010', '001', '001', '001', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

function drawText(dst, text, x, y, rgba = [235, 240, 248, 255], scale = 1) {
  const s = String(text).toUpperCase();
  let cx = x;
  for (const ch of s) {
    const g = FONT_3X5[ch] ?? FONT_3X5[' '];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (g[r][c] === '1') {
          fillRect(dst, cx + c * scale, y + r * scale, scale, scale, rgba);
        }
      }
    }
    cx += 4 * scale;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Candidate contact sheet & cleaning
// ─────────────────────────────────────────────────────────────────────────────

function buildCandidateSheet(cacheKey, outName, bg = [58, 78, 102, 255], scale = 4, cols = 8) {
  const metaPath = join(RAW_DIR, cacheKey, 'meta.json');
  if (!existsSync(metaPath)) return null;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const files = meta.files ?? [];
  if (!files.length) return null;
  const imgs = files.map((f) => readPng(f));
  const cw = Math.max(...imgs.map((i) => i.width)) + 6;
  const ch = Math.max(...imgs.map((i) => i.height)) + 6;
  const labelH = 12;
  const pad = 4;
  const rows = Math.ceil(imgs.length / cols);
  const cellW = cw * scale;
  const cellH = ch * scale + labelH;
  const W = pad + cols * (cellW + pad);
  const H = pad + 14 + rows * (cellH + pad);
  const out = makeImg(W, H, [18, 20, 28, 255]);
  drawText(out, `${cacheKey} (${imgs.length} CANDS, ${imgs[0].width}X${imgs[0].height})`, pad, pad + 1, [250, 215, 110, 255], 2);

  imgs.forEach((im, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const bx = pad + c * (cellW + pad);
    const by = pad + 14 + r * (cellH + pad);
    fillRect(out, bx, by, cellW, ch * scale, bg);
    const up = scaleNearest(im, scale);
    blitAlpha(out, up, bx + Math.floor((cellW - up.width) / 2), by + Math.floor((ch * scale - up.height) / 2));
    const t = trimAlpha(im);
    drawText(out, `${idx} ${t.width}X${t.height}`, bx + 2, by + ch * scale + 2, [220, 228, 240, 255], 1);
  });

  const outPath = join(SHEETS_DIR, outName);
  writePng(outPath, out);
  return { outPath, count: imgs.length, size: [imgs[0].width, imgs[0].height] };
}

function cleanUnitFrame(raw, palette, { shadowThreshold = 0.08, orphanPasses = 2 } = {}) {
  return cleanImage(raw, {
    autoUnscale: false,
    paletteEntries: palette,
    maxColors: 16,
    orphanPasses,
    removeStraySpecks: true,
    selectiveOutline: true,
    outlineHex: '#0b0d1a',
    shadowThreshold,
  });
}

function prepareBaseRefs() {
  const refs = {};
  for (const [key, cfg] of [
    ['aegis', { canvas: 28, maxW: 28, maxH: 28, rotSize: 32, pal: AEGIS_PAL }],
    ['tank', { canvas: 42, maxW: 30, maxH: 34, rotSize: 64, pal: TANK_PAL }],
  ]) {
    const pick = PICKS[key];
    const p = join(RAW_DIR, pick.cacheKey, pick.file);
    if (!existsSync(p)) continue;
    const raw = readPng(p);
    const fitted = fitTrimmedToCanvas(raw, cfg.canvas, cfg.canvas, cfg.maxW, cfg.maxH);
    const cleaned = cleanUnitFrame(fitted, cfg.pal).image;
    const baseCleanPath = join(CLEAN_DIR, `${key}_base_clean_${cfg.canvas}.png`);
    const baseRawPath = join(CLEAN_DIR, `${key}_base_raw_${cfg.canvas}.png`);
    const rotCleanPath = join(CLEAN_DIR, `${key}_base_clean_${cfg.rotSize}.png`);
    const rotRawPath = join(CLEAN_DIR, `${key}_base_raw_${cfg.rotSize}.png`);
    writePng(baseCleanPath, cleaned);
    writePng(baseRawPath, fitted);
    writePng(rotCleanPath, centerOnCanvas(cleaned, cfg.rotSize, cfg.rotSize));
    writePng(rotRawPath, centerOnCanvas(fitted, cfg.rotSize, cfg.rotSize));
    refs[key] = {
      raw,
      fitted,
      cleaned,
      baseCleanPath,
      baseRawPath,
      rotCleanPath,
      rotRawPath,
    };
  }
  return refs;
}

// ─────────────────────────────────────────────────────────────────────────────
// Metrics (exact artBible.test.ts & s2GroundPack.test.ts definitions + clean.mjs)
// ─────────────────────────────────────────────────────────────────────────────

function frameStats(img) {
  const { width: w, height: h, data } = img;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return [0, 0, 0, 0];
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const colours = new Set();
  let opaque = 0, semi = 0, forbidden = 0, offPalette = 0;
  let orphans8 = 0, edge = 0, darkEdge30 = 0;
  let litN = 0, litV = 0, shN = 0, shV = 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  let sumX = 0, sumY = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      if (a === 0) continue;
      if (a !== 255) semi++;
      opaque++;
      sumX += x;
      sumY += y;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
      const hx = rgbToHex(r, g, b);
      colours.add(hx);
      if (!ALL_UNITS_HEX.has(hx)) offPalette++;
      const { h: hh, s, v } = rgbToHsv(r, g, b);
      if (hh >= 280 && hh <= 340 && s > 0.55 && v > 0.55) forbidden++;
      let same8 = false;
      for (let oy = -1; oy <= 1 && !same8; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const q = px(x + ox, y + oy);
          if (q[3] && q[0] === r && q[1] === g && q[2] === b) {
            same8 = true;
            break;
          }
        }
      }
      if (!same8) orphans8++;
      const open = (dx, dy) => px(x + dx, y + dy)[3] === 0;
      const lit = open(-1, 0) || open(0, -1);
      const shadow = open(1, 0) || open(0, 1);
      if (lit || shadow) {
        edge++;
        if (v < 0.3) darkEdge30++;
      }
      if (lit && !shadow) {
        litN++;
        litV += v;
      }
      if (shadow && !lit) {
        shN++;
        shV += v;
      }
    }
  }
  const bw = x1 >= x0 ? x1 - x0 + 1 : 0;
  const bh = y1 >= y0 ? y1 - y0 + 1 : 0;
  const litMean = litN ? litV / litN : 0;
  const shadowMean = shN ? shV / shN : 0;
  return {
    bbox: [bw, bh],
    bboxArea: bw * bh,
    bboxCenter: x1 >= x0 ? [Number(((x0 + x1) / 2).toFixed(2)), Number(((y0 + y1) / 2).toFixed(2))] : [0, 0],
    maxDim: Math.max(bw, bh),
    opaque,
    centroid: opaque ? [Number((sumX / opaque).toFixed(2)), Number((sumY / opaque).toFixed(2))] : [0, 0],
    colors: colours.size,
    offPalette,
    semi,
    forbidden,
    orphans8,
    orphans4: countOrphanPixels(img),
    darkEdgeFrac30: edge ? Number((darkEdge30 / edge).toFixed(3)) : 0,
    darkEdgeFrac22: measureDarkEdgeFraction(img, 0.22),
    litMean: Number(litMean.toFixed(3)),
    shadowMean: Number(shadowMean.toFixed(3)),
    litBias: Number((litMean - shadowMean).toFixed(3)),
  };
}

function meanStdCv(vals) {
  if (!vals.length) return { mean: 0, std: 0, cvPct: 0, min: 0, max: 0, spreadPct: 0 };
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
  const std = Math.sqrt(variance);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return {
    mean: Number(mean.toFixed(2)),
    std: Number(std.toFixed(2)),
    cvPct: mean ? Number(((std / mean) * 100).toFixed(2)) : 0,
    min: Number(min.toFixed(3)),
    max: Number(max.toFixed(3)),
    spreadPct: mean ? Number((((max - min) / mean) * 100).toFixed(2)) : 0,
  };
}

function summarizeSet(name, frames) {
  const valid = frames.filter(Boolean);
  if (!valid.length) return null;
  const perFrame = frames.map((f, i) => (f ? { idx: i, ...frameStats(f) } : null));
  const ok = perFrame.filter(Boolean);
  const cx = ok.map((s) => s.centroid[0]);
  const cy = ok.map((s) => s.centroid[1]);
  const meanCx = cx.reduce((a, b) => a + b, 0) / cx.length;
  const meanCy = cy.reduce((a, b) => a + b, 0) / cy.length;
  const maxCentroidDrift = Math.max(...ok.map((s) => Math.hypot(s.centroid[0] - meanCx, s.centroid[1] - meanCy)));

  const bcx = ok.map((s) => s.bboxCenter[0]);
  const bcy = ok.map((s) => s.bboxCenter[1]);
  const meanBcx = bcx.reduce((a, b) => a + b, 0) / bcx.length;
  const meanBcy = bcy.reduce((a, b) => a + b, 0) / bcy.length;
  const maxBboxCenterDrift = Math.max(...ok.map((s) => Math.hypot(s.bboxCenter[0] - meanBcx, s.bboxCenter[1] - meanBcy)));

  return {
    name,
    count: ok.length,
    bboxArea: meanStdCv(ok.map((s) => s.bboxArea)),
    opaquePixels: meanStdCv(ok.map((s) => s.opaque)),
    maxDim: meanStdCv(ok.map((s) => s.maxDim)),
    maxCentroidDriftPx: Number(maxCentroidDrift.toFixed(2)),
    maxBboxCenterDriftPx: Number(maxBboxCenterDrift.toFixed(2)),
    litBias: meanStdCv(ok.map((s) => s.litBias)),
    litPassGt0: `${ok.filter((s) => s.litBias > 0).length}/${ok.length}`,
    litPassGt008: `${ok.filter((s) => s.litBias > 0.08).length}/${ok.length}`,
    darkEdge30: meanStdCv(ok.map((s) => s.darkEdgeFrac30)),
    darkEdge22: meanStdCv(ok.map((s) => s.darkEdgeFrac22)),
    orphans8Total: ok.reduce((a, s) => a + s.orphans8, 0),
    orphans8Max: Math.max(...ok.map((s) => s.orphans8)),
    orphans4Total: ok.reduce((a, s) => a + s.orphans4, 0),
    colorsMax: Math.max(...ok.map((s) => s.colors)),
    offPaletteTotal: ok.reduce((a, s) => a + s.offPalette, 0),
    semiTotal: ok.reduce((a, s) => a + s.semi, 0),
    forbiddenTotal: ok.reduce((a, s) => a + s.forbidden, 0),
    perFrame,
  };
}

function loadShippedDirSet(pack, base) {
  const m = JSON.parse(readFileSync(join(REPO_ROOT, `assets/sprites/${pack}/manifest.json`), 'utf8'));
  const sheet = readPng(join(REPO_ROOT, `assets/sprites/${pack}/${m.image}`));
  const frames = [];
  for (let i = 0; i < 16; i++) {
    const id = `${base}_d${String(i).padStart(2, '0')}`;
    const e = m.sprites.find((s) => s.id === id);
    if (!e) throw new Error(`Missing shipped sprite ${pack}/${id}`);
    frames.push(cropImg(sheet, e.x, e.y, e.w, e.h));
  }
  return frames;
}

// ─────────────────────────────────────────────────────────────────────────────
// Comparison 4x sheet builder
// ─────────────────────────────────────────────────────────────────────────────

function buildComparisonSheet(rows, outPath, scale = 4) {
  const pad = 6;
  const headerH = 18;
  const subLabelH = 10;
  const cellW = Math.max(...rows.map((r) => r.cellW));
  const maxCols = Math.max(...rows.map((r) => r.frames.length));
  const cellPxW = cellW * scale;
  const W = pad + maxCols * (cellPxW + pad);
  const H =
    pad +
    rows.reduce((sum, r) => sum + headerH + r.cellH * scale + subLabelH + pad, 0);
  const out = makeImg(W, H, [18, 20, 28, 255]);

  let cy = pad;
  for (const row of rows) {
    drawText(out, row.title, pad, cy + 2, row.titleColor ?? [245, 215, 120, 255], 2);
    cy += headerH;
    const cellPxH = row.cellH * scale;
    for (let i = 0; i < row.frames.length; i++) {
      const bx = pad + i * (cellPxW + pad);
      fillRect(out, bx, cy, cellPxW, cellPxH, row.bg);
      // subtle 1px center crosshair at 1x resolution to expose anchor drift
      const cx = bx + Math.floor(cellPxW / 2);
      const midY = cy + Math.floor(cellPxH / 2);
      fillRect(out, cx - 2, midY, 5, 1, [255, 255, 255, 255]);
      fillRect(out, cx, midY - 2, 1, 5, [255, 255, 255, 255]);
      const im = row.frames[i];
      if (im) {
        const up = scaleNearest(im, scale);
        blitAlpha(out, up, bx + Math.floor((cellPxW - up.width) / 2), cy + Math.floor((cellPxH - up.height) / 2));
      } else {
        drawText(out, 'N/A', bx + 6, midY - 4, [180, 120, 120, 255], 2);
      }
      const lbl = row.labels?.[i] ?? String(i).padStart(2, '0');
      drawText(out, lbl, bx + 2, cy + cellPxH + 2, [215, 224, 236, 255], 1);
    }
    cy += cellPxH + subLabelH + pad;
  }
  writePng(outPath, out);
  return outPath;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pipeline: --generate stages
// ─────────────────────────────────────────────────────────────────────────────

async function generateStage(stage) {
  const b0 = await getBalance();
  console.log(
    `[W1E generate:${stage}] start balance: ${b0.subscription.generations.toFixed(2)} gens, ` +
      `USD: $${b0.credits.usd}, lane spent: ${getConservativeLaneSpent().toFixed(2)}/${LANE_BUDGET}`,
  );

  if (stage === 'bases' || stage === 'all') {
    await runBudgetedCall({
      cacheKey: 'w1e_aegis_base_v1',
      endpoint: '/generate-image-v2',
      mode: 'async-image',
      estCost: 10,
      body: {
        description: AEGIS_BASE_PROMPT,
        image_size: { width: 32, height: 32 },
        no_background: true,
        target_palette: { colors: AEGIS_PAL_HEX, max_colors: 16 },
        seed: 9101,
      },
    });
    await runBudgetedCall({
      cacheKey: 'w1e_tank_base_v1',
      endpoint: '/generate-image-v2',
      mode: 'async-image',
      estCost: 15, // 34x38 (> 32x32) costs 15 gens (36 candidates)
      body: {
        description: TANK_BASE_PROMPT,
        image_size: { width: 34, height: 38 },
        no_background: true,
        target_palette: { colors: TANK_PAL_HEX, max_colors: 16 },
        seed: 9102,
      },
    });
    const s1 = buildCandidateSheet('w1e_aegis_base_v1', 'aegis_base_v1_4x.png');
    const s2 = buildCandidateSheet('w1e_tank_base_v1', 'tank_base_v1_4x.png', [166, 138, 92, 255]);
    console.log('  sheets:', s1?.outPath, s2?.outPath);
  }

  if (stage === 'aegis-reroll') {
    await runBudgetedCall({
      cacheKey: 'w1e_aegis_base_v2',
      endpoint: '/generate-image-v2',
      mode: 'async-image',
      estCost: 10,
      body: {
        description: AEGIS_REROLL_PROMPT,
        image_size: { width: 32, height: 32 },
        no_background: true,
        target_palette: { colors: AEGIS_PAL_HEX, max_colors: 16 },
        seed: 9201,
      },
    });
    const s = buildCandidateSheet('w1e_aegis_base_v2', 'aegis_base_v2_4x.png');
    console.log('  sheet:', s?.outPath);
  }

  if (stage === 'tank-reroll' || stage === 'all') {
    await runBudgetedCall({
      cacheKey: 'w1e_tank_base_v2',
      endpoint: '/generate-image-v2',
      mode: 'async-image',
      estCost: 15, // 38x34 (same area as 34x38) -> 15 gens
      body: {
        description: TANK_REROLL_PROMPT,
        image_size: { width: 38, height: 34 },
        no_background: true,
        target_palette: { colors: TANK_PAL_HEX, max_colors: 16 },
        seed: 9202,
      },
    });
    const s = buildCandidateSheet('w1e_tank_base_v2', 'tank_base_v2_4x.png', [166, 138, 92, 255]);
    console.log('  sheet:', s?.outPath);
  }

  const refs = prepareBaseRefs();

  if (stage === 'aegis-8dir' || stage === 'all') {
    if (!refs.aegis) throw new Error('Run --stage bases first (and verify PICKS.aegis).');
    await runBudgetedCall({
      cacheKey: 'w1e_aegis_8dir_v1',
      endpoint: '/create-8-direction-object',
      mode: 'object-8dir',
      estCost: 25, // OpenAPI says 10-25 gens depending on size; conservative pre-check
      body: {
        description:
          'orthographic top-down 90-degree overhead slate-blue and brass-gold shield-wing elite interceptor fighter jet with cyan cockpit canopy and twin brass rear thrusters, rotating flat in 8 horizontal directions, fixed top-left 45-degree sunlight',
        view: 'high top-down',
        reference_image: pngFileToApiImage(refs.aegis.baseCleanPath),
        target_palette: { colors: AEGIS_PAL_HEX, max_colors: 16 },
      },
    });
  }

  if (stage === 'aegis-rot-probe' || stage === 'all') {
    if (!refs.aegis) throw new Error('Run --stage bases first.');
    await runBudgetedCall({
      cacheKey: 'w1e_aegis_rot_north-east',
      endpoint: '/rotate',
      mode: 'sync-image',
      estCost: 10, // conservative single probe before scaling
      body: {
        image_size: { width: 32, height: 32 },
        from_view: 'high top-down',
        to_view: 'high top-down',
        from_direction: 'north',
        to_direction: 'north-east',
        from_image: pngFileToApiImage(refs.aegis.rotCleanPath),
        image_guidance_scale: 4,
        seed: 9301,
      },
    });
  }

  if (stage === 'aegis-rot-rest' || stage === 'all') {
    if (!refs.aegis) throw new Error('Run --stage bases first.');
    const unitCost = lastMeasuredEndpointCost('/rotate', 2);
    if (unitCost > 5) throw new Error(`Aborting aegis-rot-rest: measured /rotate cost ${unitCost} gens > 5`);
    for (const dir of DIRS_8.slice(2)) {
      await runBudgetedCall({
        cacheKey: `w1e_aegis_rot_${dir}`,
        endpoint: '/rotate',
        mode: 'sync-image',
        estCost: unitCost,
        body: {
          image_size: { width: 32, height: 32 },
          from_view: 'high top-down',
          to_view: 'high top-down',
          from_direction: 'north',
          to_direction: dir,
          from_image: pngFileToApiImage(refs.aegis.rotCleanPath),
          image_guidance_scale: 4,
          seed: 9301,
        },
      });
    }
  }

  if (stage === 'aegis-rot-16') {
    if (!refs.aegis) throw new Error('Run --stage bases first.');
    const unitCost = lastMeasuredEndpointCost('/rotate', 2);
    if (unitCost > 3) throw new Error(`Aborting aegis-rot-16: measured /rotate cost ${unitCost} gens > 3`);
    for (const { idx, deg } of ODD_16_ANGLES) {
      await runBudgetedCall({
        cacheKey: `w1e_aegis_rot_d${String(idx).padStart(2, '0')}`,
        endpoint: '/rotate',
        mode: 'sync-image',
        estCost: unitCost,
        body: {
          image_size: { width: 32, height: 32 },
          from_view: 'high top-down',
          to_view: 'high top-down',
          direction_change: deg,
          from_image: pngFileToApiImage(refs.aegis.rotCleanPath),
          image_guidance_scale: 4,
          seed: 9301,
        },
      });
    }
  }

  if (stage === 'tank-rot-probe' || stage === 'all') {
    if (!refs.tank) throw new Error('Run --stage bases first.');
    const unitCost = Math.max(5, lastMeasuredEndpointCost('/rotate', 2));
    await runBudgetedCall({
      cacheKey: 'w1e_tank_rot_north-east',
      endpoint: '/rotate',
      mode: 'sync-image',
      estCost: unitCost,
      body: {
        image_size: { width: 64, height: 64 },
        from_view: 'high top-down',
        to_view: 'high top-down',
        from_direction: 'north',
        to_direction: 'north-east',
        from_image: pngFileToApiImage(refs.tank.rotCleanPath),
        image_guidance_scale: 4,
        seed: 9401,
      },
    });
  }

  if (stage === 'tank-rot-rest' || stage === 'all') {
    if (!refs.tank) throw new Error('Run --stage bases first.');
    const probeCost = getEndpointCost('w1e_tank_rot_north-east');
    const unitCost = probeCost ?? lastMeasuredEndpointCost('/rotate', 2);
    if (unitCost > 5) throw new Error(`Aborting tank-rot-rest: measured /rotate(64) cost ${unitCost} gens > 5`);
    for (const dir of DIRS_8.slice(2)) {
      await runBudgetedCall({
        cacheKey: `w1e_tank_rot_${dir}`,
        endpoint: '/rotate',
        mode: 'sync-image',
        estCost: unitCost,
        body: {
          image_size: { width: 64, height: 64 },
          from_view: 'high top-down',
          to_view: 'high top-down',
          from_direction: 'north',
          to_direction: dir,
          from_image: pngFileToApiImage(refs.tank.rotCleanPath),
          image_guidance_scale: 4,
          seed: 9401,
        },
      });
    }
  }

  if (stage === 'tank-8dir' || stage === 'all') {
    if (!refs.tank) throw new Error('Run --stage bases first.');
    await runBudgetedCall({
      cacheKey: 'w1e_tank_8dir_v1',
      endpoint: '/create-8-direction-object',
      mode: 'object-8dir',
      estCost: 25,
      body: {
        description:
          'orthographic top-down 90-degree overhead olive-khaki armored light tank hull with NO turret and NO cannon, dark circular turret ring opening, dark steel treads on left and right sides, yellow front headlights, rear engine grille, rotating flat in 8 horizontal directions, fixed top-left 45-degree sunlight',
        view: 'high top-down',
        reference_image: pngFileToApiImage(refs.tank.baseCleanPath),
        target_palette: { colors: TANK_PAL_HEX, max_colors: 16 },
      },
    });
  }

  if (stage === 'tank-rot-16') {
    if (!refs.tank) throw new Error('Run --stage bases first.');
    const probeCost = getEndpointCost('w1e_tank_rot_north-east');
    const unitCost = probeCost ?? lastMeasuredEndpointCost('/rotate', 2);
    if (unitCost > 3) throw new Error(`Aborting tank-rot-16: measured /rotate(64) cost ${unitCost} gens > 3`);
    for (const { idx, deg } of ODD_16_ANGLES) {
      await runBudgetedCall({
        cacheKey: `w1e_tank_rot_d${String(idx).padStart(2, '0')}`,
        endpoint: '/rotate',
        mode: 'sync-image',
        estCost: unitCost,
        body: {
          image_size: { width: 64, height: 64 },
          from_view: 'high top-down',
          to_view: 'high top-down',
          direction_change: deg,
          from_image: pngFileToApiImage(refs.tank.rotCleanPath),
          image_guidance_scale: 4,
          seed: 9401,
        },
      });
    }
  }

  const b1 = await getBalance();
  console.log(
    `[W1E generate:${stage}] end balance: ${b1.subscription.generations.toFixed(2)} gens, ` +
      `USD: $${b1.credits.usd}, lane spent: ${getConservativeLaneSpent().toFixed(2)}/${LANE_BUDGET}`,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Pipeline: offline --build (read-only on assets/, writes only under agents/)
// ─────────────────────────────────────────────────────────────────────────────

function load8DirCleaned(cacheKey, canvas, palette, outPrefix) {
  const metaPath = join(RAW_DIR, cacheKey, 'meta.json');
  if (!existsSync(metaPath)) return null;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const rawFrames = [];
  const cleanFrames = [];
  for (const dir of DIRS_8) {
    const f = meta.rotations?.[dir] ?? join(RAW_DIR, cacheKey, `dir_${dir}.png`);
    if (!existsSync(f)) {
      rawFrames.push(null);
      cleanFrames.push(null);
      continue;
    }
    const raw = cropCenterToCanvas(readPng(f), canvas, canvas);
    const cleaned = cleanUnitFrame(raw, palette).image;
    writePng(join(CLEAN_DIR, `${outPrefix}_8dir_${dir}.png`), cleaned);
    rawFrames.push(raw);
    cleanFrames.push(cleaned);
  }
  return { rawFrames, cleanFrames, meta };
}

function loadRotateCleaned(prefix, baseClean, canvas, palette) {
  if (!baseClean) return null;
  const raw8 = [baseClean];
  const clean8 = [baseClean];
  let foundAny = false;
  for (const dir of DIRS_8.slice(1)) {
    const p = join(RAW_DIR, `${prefix}_${dir}`, 'raw.png');
    if (!existsSync(p)) {
      raw8.push(null);
      clean8.push(null);
      continue;
    }
    foundAny = true;
    const raw = cropCenterToCanvas(readPng(p), canvas, canvas);
    const cleaned = cleanUnitFrame(raw, palette).image;
    writePng(join(CLEAN_DIR, `${prefix}_${dir}.png`), cleaned);
    raw8.push(raw);
    clean8.push(cleaned);
  }
  if (!foundAny) return null;

  const clean16 = new Array(16).fill(null);
  for (let i = 0; i < 8; i++) clean16[i * 2] = clean8[i];
  let hasOdd = false;
  for (const { idx } of ODD_16_ANGLES) {
    const p = join(RAW_DIR, `${prefix}_d${String(idx).padStart(2, '0')}`, 'raw.png');
    if (!existsSync(p)) continue;
    hasOdd = true;
    const raw = cropCenterToCanvas(readPng(p), canvas, canvas);
    const cleaned = cleanUnitFrame(raw, palette).image;
    writePng(join(CLEAN_DIR, `${prefix}_d${String(idx).padStart(2, '0')}.png`), cleaned);
    clean16[idx] = cleaned;
  }
  return { raw8, clean8, clean16: hasOdd ? clean16 : null };
}

function runBuild() {
  mkdirSync(RAW_DIR, { recursive: true });
  mkdirSync(SHEETS_DIR, { recursive: true });
  mkdirSync(CLEAN_DIR, { recursive: true });

  // Regenerate candidate sheets for any cached base batches
  for (const [k, name, bg] of [
    ['w1e_aegis_base_v1', 'aegis_base_v1_4x.png', [58, 78, 102, 255]],
    ['w1e_aegis_base_v2', 'aegis_base_v2_4x.png', [58, 78, 102, 255]],
    ['w1e_tank_base_v1', 'tank_base_v1_4x.png', [166, 138, 92, 255]],
    ['w1e_tank_base_v2', 'tank_base_v2_4x.png', [166, 138, 92, 255]],
  ]) {
    buildCandidateSheet(k, name, bg);
  }

  const shippedAegis16 = loadShippedDirSet('c-small', 'v8s_aegis_ace');
  const shippedTank16 = loadShippedDirSet('s2-ground', 'v8l_light_tank_hull');
  const shippedAegis8 = [0, 2, 4, 6, 8, 10, 12, 14].map((i) => shippedAegis16[i]);
  const shippedTank8 = [0, 2, 4, 6, 8, 10, 12, 14].map((i) => shippedTank16[i]);

  const refs = prepareBaseRefs();
  const aegis8dir = load8DirCleaned('w1e_aegis_8dir_v1', 28, AEGIS_PAL, 'aegis');
  const aegisRot = loadRotateCleaned('w1e_aegis_rot', refs.aegis?.cleaned, 28, AEGIS_PAL);
  const tank8dir = load8DirCleaned('w1e_tank_8dir_v1', 42, TANK_PAL, 'tank');
  const tankRot = loadRotateCleaned('w1e_tank_rot', refs.tank?.cleaned, 42, TANK_PAL);

  const metrics = {
    generatedAt: new Date().toISOString(),
    picks: PICKS,
    ledgerTotalGens: getLedgerSummary().totalGens,
    ledgerByEndpoint: Object.fromEntries(getLedgerSummary().byEndpoint),
    sets: {},
  };
  const addSet = (k, arr) => {
    if (!arr) return;
    const s = summarizeSet(k, arr);
    if (s) metrics.sets[k] = s;
  };
  addSet('shipped_aegis_8', shippedAegis8);
  addSet('shipped_aegis_16', shippedAegis16);
  addSet('pl_aegis_8dir_raw', aegis8dir?.rawFrames);
  addSet('pl_aegis_8dir_clean', aegis8dir?.cleanFrames);
  addSet('pl_aegis_rot_raw8', aegisRot?.raw8);
  addSet('pl_aegis_rot_clean8', aegisRot?.clean8);
  addSet('pl_aegis_rot_clean16', aegisRot?.clean16);

  addSet('shipped_tank_8', shippedTank8);
  addSet('shipped_tank_16', shippedTank16);
  addSet('pl_tank_8dir_raw', tank8dir?.rawFrames);
  addSet('pl_tank_8dir_clean', tank8dir?.cleanFrames);
  addSet('pl_tank_rot_raw8', tankRot?.raw8);
  addSet('pl_tank_rot_clean8', tankRot?.clean8);
  addSet('pl_tank_rot_clean16', tankRot?.clean16);

  writeFileSync(join(RAW_DIR, 'metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`);

  const SEA_BG = [54, 78, 108, 255];
  const SAND_BG = [170, 142, 94, 255];
  const rows8 = [
    {
      title: 'R1 SHIPPED V8S_AEGIS_ACE (8-DIR EVEN, 28X28)',
      frames: shippedAegis8,
      labels: DIR8_LABELS,
      cellW: 44,
      cellH: 30,
      bg: SEA_BG,
    },
    ...(aegis8dir
      ? [
          {
            title: 'R2A PIXELLAB AEGIS /CREATE-8-DIRECTION-OBJECT (CLEAN)',
            frames: aegis8dir.cleanFrames,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 30,
            bg: SEA_BG,
          },
          {
            title: 'R2A-RAW PIXELLAB AEGIS /CREATE-8-DIRECTION-OBJECT (RAW)',
            frames: aegis8dir.rawFrames,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 30,
            bg: SEA_BG,
            titleColor: [170, 200, 235, 255],
          },
        ]
      : []),
    ...(aegisRot
      ? [
          {
            title: 'R2B PIXELLAB AEGIS /ROTATE 32X32 (CLEAN)',
            frames: aegisRot.clean8,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 30,
            bg: SEA_BG,
          },
          {
            title: 'R2B-RAW PIXELLAB AEGIS /ROTATE 32X32 (RAW)',
            frames: aegisRot.raw8,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 30,
            bg: SEA_BG,
            titleColor: [170, 200, 235, 255],
          },
        ]
      : []),
    {
      title: 'R3 SHIPPED V8L_LIGHT_TANK_HULL (8-DIR EVEN, 42X42)',
      frames: shippedTank8,
      labels: DIR8_LABELS,
      cellW: 44,
      cellH: 44,
      bg: SAND_BG,
    },
    ...(tank8dir
      ? [
          {
            title: 'R4A PIXELLAB TANK /CREATE-8-DIRECTION-OBJECT (CLEAN)',
            frames: tank8dir.cleanFrames,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 44,
            bg: SAND_BG,
          },
          {
            title: 'R4A-RAW PIXELLAB TANK /CREATE-8-DIRECTION-OBJECT (RAW)',
            frames: tank8dir.rawFrames,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 44,
            bg: SAND_BG,
            titleColor: [170, 200, 235, 255],
          },
        ]
      : []),
    ...(tankRot
      ? [
          {
            title: 'R4B PIXELLAB TANK /ROTATE 64X64 (CLEAN)',
            frames: tankRot.clean8,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 44,
            bg: SAND_BG,
          },
          {
            title: 'R4B-RAW PIXELLAB TANK /ROTATE 64X64 (RAW)',
            frames: tankRot.raw8,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 44,
            bg: SAND_BG,
            titleColor: [170, 200, 235, 255],
          },
        ]
      : []),
  ];

  // Compact 4-row sheet + full raw/clean sheet
  const compactRows = [
    rows8[0],
    aegisRot
      ? {
          title: 'R2 PIXELLAB AEGIS (TOP: 8DIR / BOT: ROTATE)',
          frames: aegisRot.clean8,
          labels: DIR8_LABELS,
          cellW: 44,
          cellH: 30,
          bg: SEA_BG,
        }
      : {
          title: 'R2 PIXELLAB AEGIS (NOT YET GENERATED)',
          frames: new Array(8).fill(refs.aegis?.cleaned ?? null),
          labels: DIR8_LABELS,
          cellW: 44,
          cellH: 30,
          bg: SEA_BG,
        },
    {
      title: 'R3 SHIPPED V8L_LIGHT_TANK_HULL (8-DIR EVEN, 42X42)',
      frames: shippedTank8,
      labels: DIR8_LABELS,
      cellW: 44,
      cellH: 44,
      bg: SAND_BG,
    },
    tankRot
      ? {
          title: 'R4 PIXELLAB TANK /ROTATE (CLEAN)',
          frames: tankRot.clean8,
          labels: DIR8_LABELS,
          cellW: 44,
          cellH: 44,
          bg: SAND_BG,
        }
      : tank8dir
        ? {
            title: 'R4 PIXELLAB TANK /CREATE-8DIR (CLEAN)',
            frames: tank8dir.cleanFrames,
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 44,
            bg: SAND_BG,
          }
        : {
            title: 'R4 PIXELLAB TANK (BASE ONLY / NOT YET GENERATED)',
            frames: [refs.tank?.cleaned ?? null, ...new Array(7).fill(null)],
            labels: DIR8_LABELS,
            cellW: 44,
            cellH: 44,
            bg: SAND_BG,
          },
  ];
  // Prefer writing the complete multi-row sheet directly to comparison_4x.png so BOTH 8dir and /rotate appear!
  const mainSheetRows = rows8.length >= 4 ? rows8 : compactRows;
  buildComparisonSheet(mainSheetRows, join(RAW_DIR, 'comparison_4x.png'), 4);

  // Also emit 16-dir comparison if odd frames exist
  const labels16 = Array.from({ length: 16 }, (_, i) => `D${String(i).padStart(2, '0')}`);
  const rows16 = [];
  if (aegisRot?.clean16) {
    rows16.push(
      { title: 'SHIPPED AEGIS 16-DIR', frames: shippedAegis16, labels: labels16, cellW: 30, cellH: 30, bg: SEA_BG },
      { title: 'PIXELLAB AEGIS /ROTATE 16-DIR (CLEAN)', frames: aegisRot.clean16, labels: labels16, cellW: 30, cellH: 30, bg: SEA_BG },
    );
  }
  if (tankRot?.clean16) {
    rows16.push(
      { title: 'SHIPPED TANK 16-DIR', frames: shippedTank16, labels: labels16, cellW: 44, cellH: 44, bg: SAND_BG },
      { title: 'PIXELLAB TANK /ROTATE 16-DIR (CLEAN)', frames: tankRot.clean16, labels: labels16, cellW: 44, cellH: 44, bg: SAND_BG },
    );
  }
  if (rows16.length) {
    buildComparisonSheet(rows16, join(RAW_DIR, 'comparison_16dir_4x.png'), 4);
  }

  // Console summary
  console.log(`\n[W1E build] ledger total = ${metrics.ledgerTotalGens} gens (hard cap ${LANE_BUDGET})`);
  for (const [k, s] of Object.entries(metrics.sets)) {
    console.log(
      `  ${k.padEnd(22)} n=${String(s.count).padStart(2)} ` +
        `bboxArea=${s.bboxArea.mean} (cv=${s.bboxArea.cvPct}%, spread=${s.bboxArea.spreadPct}%) ` +
        `opaque=${s.opaquePixels.mean} (cv=${s.opaquePixels.cvPct}%, spread=${s.opaquePixels.spreadPct}%) ` +
        `drift=${s.maxCentroidDriftPx}px ` +
        `lit>0:${s.litPassGt0} lit>.08:${s.litPassGt008} (min=${s.litBias.min}) ` +
        `dark30=${s.darkEdge30.mean} [${s.darkEdge30.min}..${s.darkEdge30.max}] ` +
        `orph8=${s.orphans8Total}(max ${s.orphans8Max}) orph4=${s.orphans4Total} ` +
        `cols<=${s.colorsMax} off=${s.offPaletteTotal} semi=${s.semiTotal} mag=${s.forbiddenTotal}`,
    );
  }
  console.log(`  comparison sheet -> ${join(RAW_DIR, 'comparison_4x.png')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
if (isMain(import.meta.url, { flags: ['--balance', '--generate'], values: ['--stage'] })) {
  // CLI
  // ─────────────────────────────────────────────────────────────────────────────

  const args = process.argv.slice(2);
  const has = (f) => args.includes(f);
  const getArg = (f, def = null) => {
    const i = args.indexOf(f);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
  };

  if (has('--balance')) {
    const bal = await getBalance();
    console.log(JSON.stringify(bal, null, 2));
  } else if (has('--generate')) {
    const stage = getArg('--stage', 'all');
    await generateStage(stage);
    runBuild();
  } else {
    runBuild();
  }
}
