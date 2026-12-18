// Crimson Sovereign. Deep stratosphere dusk cumulus under four asymmetric segment-anchored deck spans.
// Cast shadows travel with the flagship without flattening the clouds.
import {
  Sector10ApexField, S10_DECK_MIN_X, S10_DECK_MAX_X, S10_PROW_LENGTH, prowInset,
} from '../../../../src/render/terrain/sector10Apex.ts';
import { hash } from '../lattice.mjs';
import { loadNb3BiomeTexture } from '../nb3_biome_tiles.mjs';
import { W3B } from '../../../artgen/pixellab_w3b_terrain_polish.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { bays, hardCoast, mod, textureOf } from './core_s7.mjs';

export const mode = 'core';
export const stage = 'core_s10';
export const sectorId = 'sec_10_apex_overlord';
export const materials = ['STRATOSPHERE', 'HULL'];
export const palette = { file: 'assets/palettes/core_s10.json', order: ['sky', 'hull', 'brass'] };

function sampler(segment) {
  const field = new Sector10ApexField();
  field.observeTimeline(sectorId, segment, 0);
  return (x, y) => field.sampleSurfaceAtWorld(Math.floor(x), y) === 'deck' ? 2 : 0;
}

const SKY_ROWS = 54;
const SKY_H = SKY_ROWS * 16;
const flight = sampler(3);
const openSky = sampler(0);

// A long, broken diagonal wall of dusk cumulus. Each bank carries a row of distant
// lobes, a middle body and forward curls. Higher layers reveal a cool-dusk mauve-gold rim.
function buildBanks() {
  const puffs = [];
  for (const [cx, cy, size, depth] of [
    [56, 105, 94, 0], [248, 185, 86, 0], [174, 215, 52, 0], [117, 490, 95, 0],
    [270, 604, 109, 0], [42, 730, 92, 0], [212, 798, 72, 0],
    [-12, 22, 110, 1], [140, 158, 64, 1], [270, 295, 128, 1],
    [21, 392, 104, 1], [158, 570, 92, 1], [224, 651, 94, 1], [45, 786, 83, 1],
    [258, 46, 86, 2], [15, 170, 102, 2], [42, 311, 49, 2], [235, 435, 106, 2],
    [121, 386, 64, 2], [11, 586, 113, 2], [267, 713, 115, 2], [113, 746, 63, 2],
  ]) {
    for (let i = 0; i < 18; i++) {
      const t = i < 9 ? (i - 4) / 5 : (i - 13) / 5;
      const x = Math.round(cx + size * t);
      const y = Math.round(cy + (hash(i, cx, 58) - 0.5) * size * 0.36 - t * size * 0.22 - (i >= 9 ? size * 0.21 : 0));
      const rx = Math.round(size * (0.23 + hash(i, cy, 39) * 0.25) * (i >= 9 ? 0.48 : 1));
      const ry = Math.round(rx * (0.56 + hash(i, cx, 62) * 0.33));
      puffs.push({ x, y, rx, ry, depth });
    }
  }
  return Array.from({ length: SKY_H }, (_, y) => puffs.filter(p => Math.abs(mod(y - p.y + SKY_H / 2, SKY_H) - SKY_H / 2) <= p.ry + 3));
}

export function define({ P, root }) {
  const { K, ramps: { sky: S, hull: H, brass: G } } = P;
  const clouds = textureOf(root, P, 's10_clouds', S.slice(3, 12));
  // w3b: PixelLab seamless 64x64 blackened hull deck, reactor-trench floor and crimson bulkhead plates replace the
  // NB3 core_s6_hull / s10_reactor_trench textures (both NB3 sources stay untouched on disk).
  const plTex = (rel, codes) => loadNb3BiomeTexture(root, rel, P, codes, { mode: 'auto' });
  const steel = plTex(W3B.s10.hull, [K, H[0], H[1], H[2], H[3], H[4], H[5]]);
  const trenchDeck = plTex(W3B.s10.trench, [K, H[0], H[1], H[2], H[3], H[4], H[9], H[10], G[2]]);
  const bulkhead = plTex(W3B.s10.bulkhead, [K, H[0], H[1], H[2], H[3], H[9], H[10], H[11], G[2], G[3]]);
  const cloudRows = buildBanks();

  function sky(x, y) {
    const tuft = clouds.sampleRank(x, y) - 4;
    // Distant dark-indigo stratosphere cloud strata & subtle curved limb haze (zero star scatter behind clouds!).
    const dxCenter = (x - 135) / 135;
    const limbCurve = dxCenter * dxCenter * 34;
    const strata = Math.sin((y + limbCurve) * Math.PI / 144) + 0.55 * Math.sin((y - limbCurve * 0.5) * Math.PI / 72 + x / 88);
    const wisp = Math.sin(y * Math.PI / 216 + x / 66) + 0.5 * Math.cos(y * Math.PI / 108 - x / 54);
    const baseCloud = clouds.sampleRank(x, y);
    let tone = strata + wisp * 0.5 > 1.05 ? 4 : strata > 0.35 ? 3 : strata > -0.35 ? 2 : strata > -1.05 ? 1 : 0;
    tone = Math.max(0, Math.min(5, tone + (baseCloud > 6 ? 1 : baseCloud < 2 ? -1 : 0)));

    let layer = -1;
    for (const p of cloudRows[y]) {
      if (Math.abs(x - p.x) > p.rx + 2) continue;
      const dx = (x - p.x) / p.rx;
      const dy = (mod(y - p.y + SKY_H / 2, SKY_H) - SKY_H / 2) / p.ry;
      const r2 = dx * dx + dy * dy + tuft * 0.022 + 0.08 * Math.sin(9 * dx + 5 * dy);
      if (r2 > 1) continue;
      const light = 0.58 * Math.sqrt(1 - r2) + 0.46 * dy - 0.28 * dx + tuft * 0.022;
      // Reserve S[13..14] strictly for crisp sunlit cloud rims so full-frame bright(>0.65) stays <= 11%.
      const q = light > 0.88 ? 8 : light > 0.76 ? 7 : light > 0.56 ? 6 : light > 0.34 ? 4 : light > 0.08 ? 2 : 0;
      const shade = p.depth === 0 ? 3 + Math.floor(q / 3) : p.depth === 1 ? 5 + Math.floor(q / 1.55) : 6 + q;
      // Faces coalesce within a bank. Only the near bank eclipses a far one.
      tone = layer === p.depth ? Math.max(shade, tone) : shade;
      layer = p.depth;
      if (p.depth === 2 && r2 > 0.88 && dy - dx > 0.58) tone = 14;
    }
    return S[tone];
  }

  function turbines(x, y, dx, phaseShift = 0, maxRadius = 17) {
    // Three inset compressor fans in a split crimson nacelle with gold hoops.
    const slot = mod(y + phaseShift, 192);
    if (slot < 28 || slot > 160) return null;
    const radius = Math.min(maxRadius, 4 + Math.floor(Math.min(slot - 28, 160 - slot) / 2));
    const u = Math.abs(dx);
    if (u > radius) return null;
    if (u > radius - 3) return [H[12], H[10], K][u - radius + 2];
    const t = slot - 94;
    if (Math.abs(t) >= 58) return t < 0 ? G[14] : G[5];
    const v = mod(t + 20, 40) - 20;
    if (Math.abs(v) > 16) return [G[3], G[4], G[6], G[2]][Math.abs(v) - 17];
    const d = Math.hypot(dx, v);
    if (d < 4) return d < 2 ? G[5] : G[2];
    if (d < 11) return [H[0], G[8], G[9], G[10], H[4], H[1]][mod(Math.floor(Math.atan2(v, dx) * 24 / Math.PI - d / 2), 6)];
    if (d < 13) return d > 12 ? H[5] : K;
    return x < 135 ? H[11] : H[10];
  }

  function throne(x, y) {
    // Cantilevered command bridge, a glazed observation band and gilded wings.
    const u = Math.abs(x - 135);
    const v = mod(y, 384) - 192;
    const sweep = Math.floor(Math.max(0, u - 22) * 0.46);
    const h = Math.abs(v + sweep);
    if (u > 89 || h > 52 - sweep) return null;
    const rim = Math.min(89 - u, 52 - sweep - h);
    if (rim < 6) return [K, H[1], H[2], G[2], G[5], G[6]][rim];
    if (v + sweep < 0 && rim < 16) return x % 8 < 2 ? H[1] : rim > 13 ? G[11] : rim < 9 ? G[8] : G[9];
    if (u >= 31) {
      if (rim === 18 || rim === 19) return G[5];
      return x % 14 < 2 ? H[9] : v + sweep > 4 ? H[12] : H[11];
    }
    if (u > 25) return [H[9], G[4], G[6], G[3], K][u - 26];
    const diamond = u + Math.abs(v);
    if (diamond < 25) return diamond < 16 ? H[10] : diamond < 20 ? G[5] : H[12];
    return H[3];
  }

  // Asymmetric 48-row (768 px) aft catapult bay:
  //  - Port (x < 135): recessed fighter launch well, angled blast deflectors & armored deck ribs
  //  - Starboard (x > 135): staggered twin turbine nacelle deck & gilded cooling gangways
  //  - Stern 96 px (y >= 672): tapered armored stern bulkhead chevron & hot thruster exhaust wash wells
  function aftCatapultBay(x, y, edge) {
    const u = Math.abs(x - 135);
    const joint = mod(y, 192);

    // Tapered 96 px stern section (y in [672..767]) painted onto the solid hull deck
    if (y >= 672) {
      const sy = y - 672; // 0..95
      const sternInset = Math.floor(sy * 0.55);
      const innerEdge = edge - sternInset;
      if (innerEdge < 0) {
        // Hot dark thruster exhaust wash & blackened aft stabilizer fins outside the tapered stern hull
        const plume = mod(x * 3 + y, 11);
        const core = Math.abs(innerEdge);
        if (core < 6) return sy % 4 < 2 ? G[13] : G[12];
        if (core < 14 && (x % 7 < 4)) return plume < 3 ? G[12] : H[9];
        return (x + y) % 8 < 2 ? H[1] : H[0];
      }
      if (innerEdge < 7) return [K, H[2], G[3], G[5], G[6], H[12], K][innerEdge];
      if (sy % 16 < 3 && u < 62) return sy % 16 === 0 ? K : G[4];
      if (u < 20 && sy > 24 && sy < 78) {
        // Recessed aft stern reactor vent grill
        return sy % 6 < 2 ? G[13] : H[1];
      }
      return steel.sampleAt(x, y);
    }

    if (joint < 12) {
      if (joint > 3 && joint < 9 && x % 16 < 3) return H[6];
      return [K, H[0], H[1], G[2], H[4], H[3], H[3], H[2], H[4], G[4], G[6], K][joint];
    }

    // Port side (x < 135): recessed fighter launch well & staggered blast deflectors
    if (x < 135) {
      if (x >= 44 && x <= 106) {
        const wellX = x - 44; // 0..62
        const bayY = mod(y, 224);
        if (wellX < 3 || wellX > 59) return wellX === 0 || wellX === 62 ? K : G[4];
        if (wellX === 3 || wellX === 59) return H[5];
        // Recessed launch rail track down the center of the port well
        if (Math.abs(wellX - 31) <= 6) {
          const rw = Math.abs(wellX - 31);
          if (rw === 6) return G[5];
          if (rw === 5) return K;
          if (rw <= 2) return y % 8 < 2 ? H[0] : H[2];
          return y % 24 < 10 ? H[7] : H[1];
        }
        // Angled armored jet-blast deflectors at bayY in [42..68] & [154..180]
        if ((bayY >= 42 && bayY <= 68) || (bayY >= 154 && bayY <= 180)) {
          const localB = bayY >= 154 ? bayY - 154 : bayY - 42;
          if (localB < 3 || localB > 23) return K;
          if (localB < 6) return G[5];
          return localB % 4 === 0 ? H[12] : H[10];
        }
        // Heavy armored transverse deck ribs across the launch bay floor
        if (bayY % 28 < 4) return [K, H[2], H[4], H[1]][bayY % 28];
        return H[1];
      }
      // Port outer structural armor ribs (x in [28..43])
      if (y % 32 < 6) return [K, H[3], G[4], H[5], H[2], K][y % 32];
      return steel.sampleAt(x, y);
    }

    // Starboard side (x > 135): staggered twin turbine nacelle deck + maintenance gangways
    if (x >= 166) {
      // Each 33 px cowling stays in its own lane (166..198, 201..233).
      // Stagger within the bay so the transverse joint never cuts through a fan.
      const cowling = x < 200 ? turbines(x, y, x - 182, 12, 16) : turbines(x, y, x - 217, -20, 16);
      if (cowling !== null) return cowling;
      // Armored deck ribs & gilded cooling louvers between staggered nacelles
      if (y % 24 < 5) return [K, H[1], H[4], G[4], H[2]][y % 24];
      if (x >= 196 && x <= 203 && y % 12 < 6) return G[9];
      return steel.sampleAt(x, y);
    }

    // Asymmetric offset central armored spine (x in [107..165])
    if (u < 22) {
      if (u > 17) return [H[10], G[5], G[3], H[1], K][u - 18];
      if (y % 48 < 8) return [K, H[2], G[4], G[6], H[11], H[10], H[2], K][y % 48];
      if (u === 14 && y % 16 < 8) return H[13];
      return u > 12 ? H[10] : H[3];
    }
    if (y % 36 === 0) return H[1];
    return steel.sampleAt(x, y);
  }

  // Reactor Trench (Act 3b): armored crimson/obsidian trench walls framing a deep NB3 reactor floor
  // with staggered plasma exhaust vents, gilded power conduits, and glowing thermal radiator grating.
  function reactorTrenchPixel(x, y, wallHalfW) {
    const u = Math.abs(x - 135);
    const side = x < 135 ? -1 : 1;
    const bay = mod(y, 128);
    // Raised armored reactor bulkhead walls flanking the trench canyon (u >= wallHalfW)
    if (u >= wallHalfW) {
      const wallDepth = u - wallHalfW;
      // Inner canyon lip with hot crimson/amber plasma containment rail & sharp 2px shadow drop
      if (wallDepth < 6) {
        if (wallDepth === 0) return K;
        if (wallDepth === 1) return side < 0 ? G[5] : H[1];
        if (wallDepth === 2) return side < 0 ? G[6] : H[10];
        if (wallDepth === 3) return bay % 16 < 8 ? H[12] : H[10];
        if (wallDepth === 4) return bay % 32 < 6 ? G[14] : H[9];
        return K;
      }
      // Alternating side plasma exhaust vents recessed into the armored reactor wall
      const ventShift = side < 0 ? 0 : 64;
      const vy = mod(y + ventShift, 128);
      if (wallDepth >= 8 && wallDepth <= 26 && vy >= 28 && vy <= 76) {
        const vx = wallDepth - 8;
        const lv = vy - 28;
        if (vx === 0 || vx === 18 || lv === 0 || lv === 48) return K;
        if (vx === 1 || lv === 1) return G[4];
        if (lv % 8 < 3) return vx < 6 ? G[14] : vx < 12 ? G[13] : G[12]; // glowing plasma louver slits
        if (lv % 8 === 3) return H[12];
        return H[0];
      }
      // Heavy riveted crimson/obsidian structural bulkhead ribs along the raised outer deck
      if (bay < 10) {
        if (bay === 0 || bay === 9) return K;
        if (bay === 1 || bay === 2) return G[4];
        return bay % 3 === 0 ? H[11] : H[10];
      }
      if (wallDepth % 16 < 2) return H[0];
      if (wallDepth >= 30 && wallDepth <= 36) return y % 12 < 6 ? H[11] : H[9];
      return bulkhead.sampleAt(x, y);
    }

    // Deep recessed trench floor (u < wallHalfW): NB3 reactor plating + twin glowing plasma coolant channels
    const distFromWall = wallHalfW - u;
    if (distFromWall <= 4) {
      // Cast wall shadow falling into the trench floor from the port (west) bulkhead
      if (side < 0) return distFromWall <= 2 ? K : H[0];
      return distFromWall === 1 ? H[1] : trenchDeck.sampleAt(x, y);
    }
    // Central high-energy armored reactor spine & recessed amber/crimson thermal vent grates
    if (u <= 12) {
      if (u === 12) return K;
      if (u === 11) return G[4];
      if (u === 10) return H[10];
      if (bay >= 20 && bay <= 104 && u <= 7) {
        if (bay % 12 < 3) return u <= 3 ? G[14] : G[13];
        if (bay % 12 === 3) return H[12];
        return H[0];
      }
      return u % 4 === 0 ? H[2] : H[1];
    }
    // Transverse conduit bridges crossing the trench floor every 128 px
    if (bay < 10) {
      if (bay === 0 || bay === 9) return K;
      if (bay === 2 || bay === 7) return G[3];
      return H[2];
    }
    return trenchDeck.sampleAt(x, y);
  }

  // Seam chunk `reactor_breach` (16 rows = 256 px): gilded hull deck fracturing into glowing crimson/amber trench walls.
  function reactorBreach(x, y, edge) {
    const hPx = 256;
    const t = Math.max(0, Math.min(1, y / hPx)); // 0 (south: gilded deck) -> 1 (north: inner_reactor_trench)
    const u = Math.abs(x - 135);
    // Fracture opens symmetrically from a narrow molten crack at south into full 62 px trench half-width at north
    const breachHalfW = Math.round(12 + 50 * t);
    const jag = Math.round(Math.sin(y * 0.25) * 3 + Math.cos(x * 0.19) * 2);
    if (t < 0.14) {
      // South entry rim: cracked gilded deck plates with glowing fracture line down centerline
      if (u <= 4 + Math.abs(jag)) return u <= 2 ? G[14] : G[12];
      return deck(x, y, 'golden_bridge', edge);
    }
    if (u <= breachHalfW + jag) {
      // Torn glowing crimson/amber armor lip right along the fracture boundary
      const rimDist = Math.abs((breachHalfW + jag) - u);
      if (rimDist <= 2) return rimDist === 0 ? K : G[14];
      if (rimDist <= 5) return rimDist === 3 ? H[13] : G[12];
      return reactorTrenchPixel(x, y, 62);
    }
    // Outer fracturing deck plating transitioning into raised reactor bulkhead
    if (t > 0.65) return reactorTrenchPixel(x, y, 62);
    if (y % 24 < 3) return K;
    return bulkhead.sampleAt(x, y);
  }

  function deck(x, y, id, edge) {
    const u = Math.abs(x - 135);
    if (edge < 9) {
      if (edge === 4 && y % 16 === 3) return G[6];
      return [K, H[2], G[3], G[5], G[6], H[12], H[11], H[10], K][edge];
    }
    if (id === 'reactor_breach') return reactorBreach(x, y, edge);
    if (id === 'inner_reactor_trench') return reactorTrenchPixel(x, y, 62);
    if (id === 'aft_catapult_bay') return aftCatapultBay(x, y, edge);
    if (id === 'golden_bridge') {
      const bridge = throne(x, y);
      if (bridge !== null) return bridge;
    }
    if (id === 'prow') {
      const chevron = y - Math.floor(u * 0.45);
      if (chevron < 9 || chevron === 19) return G[5];
      if (chevron < 18 || u < 8) return H[12];
      return steel.sampleAt(x, y);
    }
    const joint = mod(y, 192);
    if (joint < 12) {
      if (joint > 3 && joint < 9 && x % 16 < 3) return H[6];
      return [K, H[0], H[1], G[2], H[4], H[3], H[3], H[2], H[4], G[4], G[6], K][joint];
    }
    if (u >= 61) {
      if (id === 'flight_line' && (x > 135) === (Math.floor(y / 192) % 2 === 0)) {
        const cowling = turbines(x, y, u - 79);
        if (cowling !== null) return cowling;
      }
      if (u > 94 || u < 64) return H[10];
      if (joint === 27 || joint === 170) return G[3];
      if (id === 'aft_vanes' && joint > 126 && joint < 164) return [K, H[2], H[3], H[5], G[4], G[2]][y % 6];
    }
    // Twin catapult launch rails with recessed shoes and ivory hold lines.
    if (u >= 39 && u <= 60) {
      const a = u - 39;
      if (a === 0 || a === 21) return G[4];
      if (a === 2 || a === 19) return y % 48 < 20 ? H[8] : H[2];
      if (a >= 7 && a <= 14) return [H[5], H[1], K, y % 6 ? H[2] : H[0], H[1], K, H[4], H[1]][a - 7];
      if (joint < 28) return y % 4 === 0 ? H[5] : H[1];
      return H[2];
    }
    // Heraldic central spine. A double swept wing flanks the gold lozenge.
    if (u < 23) {
      if (u > 17) return [H[10], G[5], G[3], H[1], K][u - 18];
      const v = joint - 100;
      const d = Math.abs(v) * 0.55 + u;
      if (d < 13) return d > 8 ? G[6] : d > 5 ? G[3] : H[9];
      if (Math.abs(Math.abs(v) - 40 - u) < 3) return G[5];
      if (u === 15 && y % 12 < 6) return H[13];
      return u > 13 ? H[10] : H[11];
    }
    if (u === 34 && y % 32 < 10) return G[14];
    if (y % 48 === 0 || u === 30) return H[1];
    return steel.sampleAt(x, y);
  }

  function pixel(x, y, ch, solid) {
    if (ch.id === 'sunrise') return sky(x, mod(y, SKY_H));
    const inset = ch.id === 'prow' ? prowInset(y) : 0;
    const edge = Math.min(x - S10_DECK_MIN_X, S10_DECK_MAX_X - x) - inset;
    if (solid) return deck(x, mod(y, ch.rows * 16), ch.id, edge);
    // The hull is lit from port. Its shadow extends southeast, including
    // below the swept shoulders during the approach.
    const reach = ch.id === 'prow' ? Math.min(19, Math.max(0, y)) : 19;
    const shadowInset = ch.id === 'prow' ? prowInset(y + reach) : 0;
    if (x >= S10_DECK_MIN_X + reach + shadowInset && x <= S10_DECK_MAX_X + reach - shadowInset) return CODE.DEEP_SH;
    return CODE.DEEP;
  }

  const body = (id, props, left = 62, right = 208) => ({
    id, rows: 48, loop: true, sample: flight, landmarks: bays(props, 144, left, right, 24),
  });
  const chunks = [
    { id: 'sunrise', rows: SKY_ROWS, loop: true, sample: openSky, landmarks: null },
    { id: 'prow', rows: S10_PROW_LENGTH / 16 + 1, sample: sampler(2), southSeam: openSky, northSeam: flight, landmarks: null },
    body('flight_line', ['catapult_tower', 'crimson_banner_bay', 'thruster_cowling', 'solar_vane', 'launch_deflector']),
    body('aft_catapult_bay', ['launch_deflector', 'thruster_cowling', 'aegis_pylon', 'catapult_tower', 'reactor_skylight'], 74, 135),
    {
      id: 'golden_bridge', rows: 48, loop: true, sample: flight,
      landmarks: {
        start: 40, window: 168,
        rules: {
          aegis_pylon: { on: [1], y: [40, 148] },
          command_spire: { on: [1], y: [188, 280] },
          reactor_skylight: { on: [1], y: [368, 456] },
          crimson_banner_bay: { on: [1], y: [560, 680] },
        },
        xScore: (cx, type) => Math.abs(cx - (
          type === 'command_spire' ? 140
            : type === 'reactor_skylight' ? 64
              : type === 'aegis_pylon' ? 68
                : 206
        )),
      },
    },
    {
      id: 'reactor_breach', rows: 16, loop: false, sample: flight, southSeam: flight, northSeam: flight, landmarks: null,
    },
    // W2C: the trench's repeat bays carry the PixelLab reactor-trench set-pieces (coolant_conduit, telemetry_spire)
    body('inner_reactor_trench', ['aegis_pylon', 'coolant_conduit', 'thruster_cowling', 'telemetry_spire', 'reactor_skylight'], 56, 214),
  ];
  const segments = [null, null, 'flight_line', 'aft_catapult_bay', 'golden_bridge', 'inner_reactor_trench', null, null].map(body => ({
    filler: 'sunrise', fillerMode: 'world',
    ...(body ? { body, bodyMode: 'overlay', overlayLoop: true } : {}),
    ...(body === 'flight_line' ? { overlaySeam: 'prow' } : {}),
    ...(body === 'inner_reactor_trench' ? { overlaySeam: 'reactor_breach' } : {}),
  }));
  return hardCoast({
    texture: steel, water: { roles: rolesFromRamp(S), weave: 'nb3_ocean', waterCodes: [S[0], S[14]] },
    overlayShadow: { code: CODE.DEEP_SH, remap: Object.fromEntries(S.map((code, i) => [code, S[Math.floor(i * 0.43)]])) },
    landmarks: { pack: 'assets/sprites/core_s10-landmarks', spritePrefix: 'v8p_lm_cs10_' },
    chunks, segments, pixel,
  });
}
