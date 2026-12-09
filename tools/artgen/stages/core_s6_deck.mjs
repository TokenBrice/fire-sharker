// Core Sector 6 ("Sky Citadel Otakebi", task g6 + wave8 q4) coded exact-geometry flying fortress architecture.
// Painted in `landPass` onto the Sky Citadel deck overlay chunks (`deck_prow`, `deck_outer`,
// `deck_superstructure`, `deck_command`, `deck_stern`):
//   - Exact analytic deck width x in [28, 242] (S6_DECK_MIN_X..S6_DECK_MAX_X)
//   - Deep 26 px lower-right hard cast shadow (CODE.DEEP_SH -> dark indigo remap) falling onto clouds below
//   - Broken left-right mirror symmetry:
//       * Port (x 28..109): sleek carrier flight-deck lip, wide open flight apron, single launch catapult (x=96)
//       * Off-centre main flight runway spine (x 110..140, centre x=125)
//       * Starboard sunken structural conduit trench (x 141..163) with exposed brass steam pipes & cross-braces
//       * Starboard raised Citadel Superstructure Island (x 164..229) + heavy buttressed fortress wall (x 230..242)
//   - Monumental East-West Transverse Bridge Deck every 512 px (~1.42 screens) spanning full width x=28..242
//     and casting a 12-14 px hard shadow south-east onto the flight runway & sunken trenches below
//   - Varied rectangular architectural deck modules (hangar bay, munitions hatch, radiator louvers, boiler manifold,
//     twin thruster housing, vaulted skylight atrium) with ZERO circular gear/fan gun-pad lookalikes!
//
// Coordinate note: R increases NORTH (up-screen), px increases EAST (right), lx = px + ORIGIN_X.
// Key light is TOP-LEFT (west -x, north +R); hard shadows fall LOWER-RIGHT (east +x, south -R).
import { ORIGIN_X } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { S6_DECK_MAX_X, S6_DECK_MIN_X } from '../../../src/render/terrain/sector6Sky.ts';

const mod = (a, n) => ((a % n) + n) % n;

/** Miniature docked interceptor silhouette inside a recessed hangar bay (dx, dy in logical px, dy north). */
function dockedFighterPixel(dx, dy) {
  const adx = Math.abs(dx);
  if (adx <= 1.5 && dy >= -10 && dy <= 11) {
    if (dy >= 2 && dy <= 6 && adx <= 0.9) return 3; // canopy glint
    return dx < 0 ? 2 : 1;
  }
  if (dy >= -5 && dy <= 3) {
    const span = 7.5 - Math.abs(dy + 1) * 1.1;
    if (adx <= span) {
      if (dy >= -2 && dy <= 0 && adx >= 3 && adx <= 5) return 4; // crimson wing stripe
      return dx < 0 ? 2 : 1;
    }
  }
  if (dy >= -10 && dy <= -7 && adx <= 4.2) return dx < 0 ? 2 : 1;
  return 0;
}

/** Paint a 5x7 pixel numeral ("0" or "6") for the prow runway marking (centred on off-centre runway x=125). */
function isRunwayNumeral06(lx, relY) {
  const y0 = 15;
  const dy = relY - y0;
  if (dy < 0 || dy > 6) return false;
  const G0 = ['11111', '10001', '10001', '10001', '10001', '10001', '11111'];
  const G6 = ['11111', '10000', '10000', '11111', '10001', '10001', '11111'];
  const row = 6 - dy;
  if (lx >= 117 && lx <= 121) return G0[row][lx - 117] === '1';
  if (lx >= 129 && lx <= 133) return G6[row][lx - 129] === '1';
  return false;
}

export function paintCitadelDeck(r, W, H, { chunk, codes, shadowCode, clearCode, wyOfR }) {
  const { K, M, B, R: CR, A } = codes;
  const [M0, M1, M2, M3, M4, M5] = M;
  const [B0, B1, B2, B3, B4] = B;
  const [R0, R1, R2, R3] = CR;
  const [A0, A1] = A;

  const isProw = chunk.id === 'deck_prow';
  const isOuter = chunk.id === 'deck_outer';
  const isSuper = chunk.id === 'deck_superstructure';
  const isCommand = chunk.id === 'deck_command';
  const isStern = chunk.id === 'deck_stern';

  // deck_prow has worldOriginY=12, rows=11 -> deck starts at worldY=40 (localWy=28), leaving 28 px below prow for shadow!
  const deckMinLocalY = isProw ? 28 : -9999;
  const deckMaxLocalY = isStern ? 12 : 99999;

  // Pull starboard deck shadow to 19 px so bright sunlit clouds peek out past the hard diagonal shadow edge
  // on every screen (selling the flying altitude dramatically!), while keeping 25 px prow shadow!
  const SHADOW_DX = 19;
  const SHADOW_DY = 25;

  // Align E-W transverse bridges cleanly to exact 16 px tile rows (4 tile rows = 64 px, + 1 tile row = 16 px shadow!)
  // for tight tileset deduplication well within the 2 MB decoded RAM cap!
  const bridgeMinY = 160;
  const bridgeMaxY = 223;
  const bridgeShadowH = 16;

  let painted = 0;

  const inDeckAt = (lx, localWy) =>
    lx >= S6_DECK_MIN_X && lx <= S6_DECK_MAX_X && localWy >= deckMinLocalY && localWy <= deckMaxLocalY;

  const put = (px, rowR, c) => {
    if (px < 0 || px >= W || rowR < 0 || rowR >= H) return;
    r[rowR * W + px] = c;
    painted++;
  };

  for (let rowR = 0; rowR < H; rowR++) {
    const localWy = wyOfR(rowR);
    const relY = isProw ? localWy - deckMinLocalY : localWy;
    const loopY = mod(relY, 512);

    for (let px = 0; px < W; px++) {
      const lx = px + ORIGIN_X;

      // ── 1. Outside analytic deck: transparent cloud pass-through OR long hard cast shadow onto clouds ──
      if (!inDeckAt(lx, localWy)) {
        let inShadow = false;
        const buttressMod = mod(Math.floor(localWy + 22), 64);
        const srcLoopY = mod(localWy + 22, 512);
        const fromBridge = !isProw && !isStern && srcLoopY >= bridgeMinY && srcLoopY <= bridgeMaxY;
        const reach = fromBridge
          ? SHADOW_DX + 2
          : buttressMod >= 16 && buttressMod <= 40
            ? SHADOW_DX + 1
            : SHADOW_DX - 2;
        if (lx > S6_DECK_MAX_X && lx <= S6_DECK_MAX_X + reach) {
          const d = lx - S6_DECK_MAX_X;
          if (inDeckAt(S6_DECK_MAX_X, localWy + d)) inShadow = true;
        }
        if (!inShadow && isProw && localWy < deckMinLocalY && localWy >= deckMinLocalY - SHADOW_DY) {
          const d = deckMinLocalY - localWy;
          const shMinX = S6_DECK_MIN_X + d;
          const shMaxX = S6_DECK_MAX_X + Math.min(d, SHADOW_DX);
          if (lx >= shMinX && lx <= shMaxX) inShadow = true;
        }
        put(px, rowR, inShadow ? shadowCode : clearCode);
        continue;
      }

      const dW = lx - S6_DECK_MIN_X;
      const dE = S6_DECK_MAX_X - lx;

      // ── 2. Stern Breakaway Bulkhead (Seg 5, localWy in [0..12]) — matches asymmetric cross-section! ─────
      if (isStern) {
        const dN = deckMaxLocalY - localWy;
        if (dN === 0 || dW === 0) {
          put(px, rowR, M5);
        } else if (dE <= 1) {
          put(px, rowR, dE === 0 ? K : M0);
        } else if (dN === 1) {
          put(px, rowR, M4);
        } else if (dN >= 2 && dN <= 4) {
          // Asymmetric stern thruster bank: twin big starboard reactor exhausts + smaller port verniers
          const nearEng =
            Math.abs(lx - 62) <= 9 ||
            Math.abs(lx - 125) <= 10 ||
            Math.abs(lx - 182) <= 12 ||
            Math.abs(lx - 214) <= 10;
          const coreEng =
            Math.abs(lx - 62) <= 5 ||
            Math.abs(lx - 125) <= 5 ||
            Math.abs(lx - 182) <= 7 ||
            Math.abs(lx - 214) <= 5;
          if (coreEng && dN <= 3) put(px, rowR, dN === 2 ? A1 : A0);
          else if (nearEng) put(px, rowR, dN === 4 ? B0 : B3);
          else put(px, rowR, dN === 4 ? B0 : B2);
        } else if (dN === 5) {
          put(px, rowR, K);
        } else if (dW < 9) {
          // Match port carrier gunwale
          if (dW <= 3) put(px, rowR, M3);
          else if (dW <= 6) put(px, rowR, dW === 4 ? B4 : dW === 5 ? B2 : B1);
          else put(px, rowR, dW === 7 ? K : M0);
        } else if (dE < 13) {
          // Match heavy starboard buttress wall
          if (dE <= 4) put(px, rowR, M1);
          else if (dE <= 8) put(px, rowR, dE === 5 ? B0 : dE === 8 ? B3 : B2);
          else if (dE <= 11) put(px, rowR, dE === 9 ? M5 : M4);
          else put(px, rowR, M2);
        } else if (lx >= 110 && lx <= 140) {
          const ac = Math.abs(lx - 125);
          if (ac === 15) put(px, rowR, lx < 125 ? K : M4);
          else if (ac === 14) put(px, rowR, lx < 125 ? B4 : B1);
          else if (ac === 13) put(px, rowR, K);
          else if (ac >= 9 && ac <= 11) put(px, rowR, ac === 10 ? R2 : R1);
          else put(px, rowR, M0);
        } else if (lx >= 87 && lx <= 109) {
          const dCat = Math.abs(lx - 96);
          if (dCat === 0) put(px, rowR, K);
          else if (dCat === 1) put(px, rowR, M5);
          else if (dCat === 2) put(px, rowR, M3);
          else if (lx <= 89) put(px, rowR, lx === 87 ? K : M0);
          else put(px, rowR, M1);
        } else if (lx >= 141 && lx <= 163) {
          if (lx <= 145) put(px, rowR, lx === 141 ? K : M0);
          else if (lx === 163) put(px, rowR, M5);
          else if (lx === 162) put(px, rowR, M4);
          else if (lx === 149 || lx === 156) put(px, rowR, B3);
          else if (lx === 150 || lx === 157) put(px, rowR, B1);
          else put(px, rowR, M0);
        } else if (lx === 86) {
          put(px, rowR, B2);
        } else if (lx === 164) {
          put(px, rowR, B4);
        } else {
          put(px, rowR, dN === 6 ? M1 : lx > 164 ? M3 : M2);
        }
        continue;
      }

      // ── 3. Asymmetric Prow Bulkhead & Ram Nose (Seg 2, deck_prow relY in [0..42]) ──────────────────────
      if (isProw && relY <= 42) {
        const acRunway = Math.abs(lx - 125);
        if (relY === 0) {
          put(px, rowR, K);
        } else if (relY <= 3) {
          put(px, rowR, dW < 5 ? M2 : M0);
        } else if (relY <= 6) {
          const rib = mod(lx, 12) < 3;
          put(px, rowR, rib ? M2 : M1);
        } else if (relY === 7) {
          put(px, rowR, K);
        } else if (relY <= 11) {
          // Asymmetric crimson prow crest over the off-centre runway + heavy brass starboard ram shield
          if (acRunway <= 16) put(px, rowR, relY === 11 ? R3 : relY >= 9 ? R2 : R0);
          else if (lx >= 164) put(px, rowR, relY === 11 ? B4 : relY >= 9 ? B3 : B1);
          else put(px, rowR, relY === 11 ? M5 : relY >= 9 ? M4 : M2);
        } else if (relY === 12) {
          put(px, rowR, M5);
        } else if (relY <= 34) {
          if (dW <= 1) put(px, rowR, M5);
          else if (dE <= 1) put(px, rowR, K);
          else if (dW < 9) put(px, rowR, dW >= 4 && dW <= 6 ? B3 : dW < 4 ? M3 : M0);
          else if (dE < 13) put(px, rowR, dE >= 5 && dE <= 8 ? B2 : dE < 5 ? M1 : M3);
          else if (lx >= 110 && lx <= 140) {
            const zebra = mod(lx - 112, 5) < 2 && relY >= 25 && relY <= 32;
            const num = isRunwayNumeral06(lx, relY);
            put(px, rowR, acRunway === 15 ? M0 : acRunway === 14 ? B3 : (zebra || num) ? M5 : M1);
          } else if (lx >= 170 && lx <= 220 && relY >= 16 && relY <= 30) {
            // Starboard monumental imperial crimson-and-brass prow crest plaque (asymmetric!)
            const border = lx <= 172 || lx >= 218 || relY <= 17 || relY >= 29;
            const inner = lx >= 186 && lx <= 204 && relY >= 21 && relY <= 25;
            put(px, rowR, border ? B3 : inner ? B4 : R2);
          } else if (lx >= 44 && lx <= 84 && relY >= 19 && relY <= 27) {
            // Port flight-deck warning chevron stripes
            const stripe = mod(lx + relY, 8) < 4;
            put(px, rowR, relY === 19 || relY === 27 ? M0 : stripe ? B3 : M2);
          } else {
            put(px, rowR, relY === 34 ? M0 : mod(lx, 24) === 0 ? M1 : lx > 164 ? M3 : M2);
          }
        } else {
          // Monumental transverse prow bulkhead rib (relY 35..42)
          if (relY === 35) put(px, rowR, K);
          else if (relY === 36) put(px, rowR, M0);
          else if (relY <= 38) put(px, rowR, mod(lx, 16) < 4 ? B3 : M2);
          else if (relY <= 40) put(px, rowR, M3);
          else if (relY === 41) put(px, rowR, M4);
          else put(px, rowR, M5);
        }
        continue;
      }

      // ── 4. Monumental East-West Transverse Bridge Deck (once per 512 px chunk = ~1.42 screens!) ───────
      // Spans FULL WIDTH x=28..242 across runway, catapult & conduit trench to destroy the vertical-lane look!
      if (!isProw && loopY >= bridgeMinY && loopY <= bridgeMaxY) {
        const by = loopY - bridgeMinY; // 0 (south edge) .. bh (north edge)
        const bh = bridgeMaxY - bridgeMinY;
        // South drop-wall (by 0..7) gives massive oblique height above the flight runway!
        if (by === 0) {
          put(px, rowR, K);
        } else if (by <= 6) {
          const archX = mod(lx - 28, 28);
          const isArch = archX >= 7 && archX <= 20 && by <= 4;
          if (isArch) {
            put(px, rowR, by === 4 ? B1 : K);
          } else if (by === 6) {
            put(px, rowR, isCommand ? R2 : B2);
          } else if (by === 5) {
            put(px, rowR, M1);
          } else {
            put(px, rowR, mod(lx, 14) < 3 ? M2 : M0);
          }
        } else if (by === 7) {
          put(px, rowR, K);
        } else if (by === bh || dW === 0) {
          put(px, rowR, M5); // bright sunlit north-west parapet lip
        } else if (dE <= 1) {
          put(px, rowR, dE === 0 ? K : M0);
        } else if (by === bh - 1) {
          put(px, rowR, M4);
        } else if (by === bh - 2 || by === 8) {
          // Brass bridge parapet coping rail
          const post = mod(lx, 16) < 4;
          put(px, rowR, by === bh - 2 ? (post ? B4 : B3) : (post ? B2 : B1));
        } else if (by === bh - 3 || by === 9) {
          put(px, rowR, by === bh - 3 ? M1 : M4);
        } else if (isOuter) {
          // Outer Deck: Heavy Transverse Gantry Overpass with twin steel crane tracks & asymmetric starboard trolley cab
          const onRail = by === 16 || by === 17 || by === bh - 10 || by === bh - 9;
          const onTie = mod(lx, 12) < 2 && by >= 14 && by <= bh - 8;
          const inCab = lx >= 176 && lx <= 212 && by >= 14 && by <= bh - 8;
          const inCabSh = !inCab && lx >= 180 && lx <= 217 && by >= 10 && by <= bh - 12;
          const inMidWalk = by >= 23 && by <= bh - 16;
          if (inCab) {
            const cx = lx - 176, cy = by - 14, ch = bh - 22;
            if (cx === 36 || cy === 0) put(px, rowR, K);
            else if (cx === 0 || cy === ch) put(px, rowR, M5);
            else if (cx <= 3 || cx >= 33 || cy <= 3 || cy >= ch - 3) put(px, rowR, (cx <= 3 || cy >= ch - 3) ? B4 : B1);
            else if (cx >= 12 && cx <= 24 && cy >= 8 && cy <= ch - 8) put(px, rowR, cx < 18 ? R3 : R2);
            else put(px, rowR, cy > ch / 2 ? M4 : M3);
          } else if (inCabSh) {
            put(px, rowR, M0);
          } else if (onRail) put(px, rowR, (by === 17 || by === bh - 9) ? M5 : K);
          else if (inMidWalk) {
            const rib = mod(lx, 24) === 0;
            const stripe = (by === 23 || by === bh - 16) && mod(lx, 16) < 8;
            put(px, rowR, stripe ? B3 : rib ? M2 : by > (bh / 2) ? M4 : M3);
          } else if (onTie) {
            put(px, rowR, M2);
          } else {
            put(px, rowR, M1);
          }
        } else if (isSuper) {
          // Superstructure: Transverse Flying-Buttress Aqueduct & Vaulted Brass Valve-House Keystone (over off-centre runway x=125!)
          const pipeA = Math.abs(by - 20);
          const pipeB = Math.abs(by - (bh - 16));
          const inKeystone = lx >= 101 && lx <= 149 && by >= 13 && by <= bh - 9;
          const inKeySh = !inKeystone && lx >= 105 && lx <= 154 && by >= 10 && by <= bh - 13;
          if (inKeystone) {
            const kx = lx - 101, ky = by - 13, kh = bh - 22; // 48 x 42
            const adx = Math.abs(kx - 24), ady = Math.abs(ky - kh / 2);
            if (kx === 48 || ky === 0) put(px, rowR, K);
            else if (kx === 0 || ky === kh) put(px, rowR, M5);
            else if (kx <= 2 || kx >= 46 || ky <= 2 || ky >= kh - 2) put(px, rowR, (kx <= 2 || ky >= kh - 2) ? B4 : B1);
            else if (kx <= 5 || kx >= 43 || ky <= 5 || ky >= kh - 5) put(px, rowR, (kx <= 5 || ky >= kh - 5) ? M4 : M1);
            else if ((adx <= 4 && ady <= 12) || (ady <= 4 && adx <= 14)) {
              // Stepped recessed brass-framed Imperial Cross Vault Rib
              const edge = adx === 4 || ady === 4 || adx === 14 || ady === 12;
              put(px, rowR, edge ? B3 : (kx < 24 || ky > kh / 2) ? R3 : R2);
            } else if (adx >= 12 && ady >= 9) {
              // Corner gilded finial bolts
              put(px, rowR, (kx < 24 && ky > kh / 2) ? B4 : B2);
            } else {
              put(px, rowR, (kx < 24) ? M3 : M2);
            }
          } else if (inKeySh) {
            put(px, rowR, K);
          } else if (pipeA <= 4 || pipeB <= 4) {
            const pd = Math.min(pipeA, pipeB);
            const collar = mod(lx, 20) < 3;
            if (collar) put(px, rowR, pd === 4 ? K : M5);
            else if (by === 24 || by === bh - 12) put(px, rowR, B4);
            else if (by === 16 || by === bh - 20) put(px, rowR, B0);
            else put(px, rowR, pd <= 1 ? B3 : B2);
          } else {
            const strut = mod(lx, 24) < 2;
            put(px, rowR, strut ? M3 : M1);
          }
        } else {
          // Command Deck: Asymmetric Grand Imperial Viaduct with Triumphal Archway over off-centre runway (x=125)
          const inArchGate = lx >= 104 && lx <= 146 && by >= 14 && by <= bh - 10;
          const inCarpet = by >= 20 && by <= bh - 16;
          const isTrim = by === 19 || by === bh - 15;
          if (inArchGate) {
            const ax = lx - 104, ay = by - 14, ah = bh - 24;
            if (ax === 42 || ay === 0) put(px, rowR, K);
            else if (ax === 0 || ay === ah) put(px, rowR, M5);
            else if (ax <= 3 || ax >= 39 || ay <= 3 || ay >= ah - 3) put(px, rowR, (ax <= 3 || ay >= ah - 3) ? B4 : B1);
            else if (Math.abs(ax - 21) <= 10 && Math.abs(ay - ah / 2) <= 7) {
              const inner = Math.abs(ax - 21) <= 4 && Math.abs(ay - ah / 2) <= 3;
              put(px, rowR, inner ? B4 : ax < 21 ? R2 : R1);
            } else {
              put(px, rowR, ay > ah / 2 ? M4 : M2);
            }
          } else if (isTrim) {
            put(px, rowR, by === bh - 15 ? B4 : B1);
          } else if (inCarpet) {
            if (by === 20 || by === bh - 16) put(px, rowR, K);
            else if (lx > 158 && mod(lx, 24) >= 4 && mod(lx, 24) <= 19) {
              // Starboard recessed armoured ventilation gallery (asymmetric vs port crimson bannerway!)
              put(px, rowR, mod(by, 4) === 0 ? K : M1);
            } else {
              const rib = mod(lx, 24) === 0;
              put(px, rowR, rib ? B2 : by > bh / 2 ? R2 : R1);
            }
          } else {
            const battlement = mod(lx, 16) < 8;
            put(px, rowR, battlement ? M4 : M3);
          }
        }
        continue;
      }

      // Hard 12-14 px cast shadow thrown SOUTH of the E-W Transverse Bridge Deck onto the deck/runway below!
      const inBridgeShadow = !isProw && loopY >= bridgeMinY - bridgeShadowH && loopY < bridgeMinY;

      // ── 5. Asymmetric Outer Hull Walls: Sleek Port Carrier Lip (dW < 9) vs Heavy Starboard Fortress Wall (dE < 13) ──
      const buttressMod = mod(relY, 64);
      const inButtress = buttressMod >= 16 && buttressMod <= 40;
      const ribMod = mod(relY, 64);
      const catMod = mod(relY, 64);
      const bayIdx = Math.floor(loopY / 128); // 0, 1 (bridge), 2, 3 across 512 px chunk
      const bayMod = mod(loopY, 128);

      if (dW < 9) {
        // Port gunwale: crisp carrier flight-deck edge with brass tie-down rail
        if (dW === 0) put(px, rowR, M5);
        else if (dW === 1) put(px, rowR, inBridgeShadow ? M2 : M4);
        else if (dW <= 3) {
          const cleat = mod(relY, 32) < 6;
          put(px, rowR, inBridgeShadow ? M0 : cleat ? M4 : M3);
        } else if (dW <= 6) {
          const post = mod(relY, 16) < 3;
          put(px, rowR, inBridgeShadow ? B0 : dW === 4 ? B4 : dW === 5 ? (post ? B4 : B2) : B1);
        } else {
          put(px, rowR, dW === 7 ? K : M0);
        }
        continue;
      }

      if (dE < 13) {
        // Starboard fortress wall: massive stepped citadel flank with heavy buttresses & crimson heraldry
        if (dE === 0) put(px, rowR, K);
        else if (dE === 1) put(px, rowR, M0);
        else if (dE <= 5) {
          if (inButtress) {
            const bTop = buttressMod === 40;
            const bBot = buttressMod === 16;
            const bCrim = buttressMod >= 24 && buttressMod <= 32 && dE >= 2 && dE <= 4;
            if (bTop) put(px, rowR, inBridgeShadow ? M1 : M3);
            else if (bBot) put(px, rowR, K);
            else if (bCrim) put(px, rowR, inBridgeShadow ? R0 : R1);
            else put(px, rowR, inBridgeShadow ? M0 : M1);
          } else {
            const pierSh = buttressMod >= 12 && buttressMod < 16;
            put(px, rowR, pierSh || inBridgeShadow ? M0 : M1);
          }
        } else if (dE <= 8) {
          const post = mod(relY, 16) < 3;
          put(px, rowR, inBridgeShadow ? B0 : dE === 8 ? B3 : dE === 7 ? (post ? B4 : B2) : B0);
        } else if (dE <= 11) {
          put(px, rowR, inBridgeShadow ? M1 : dE === 9 ? M5 : M4);
        } else {
          put(px, rowR, inBridgeShadow ? M0 : M2);
        }
        continue;
      }

      // ── 6. Off-Centre Main Gilded Flight Runway Spine (x in [110..140], centre x=125!) ─────────────────
      if (lx >= 110 && lx <= 140) {
        const ac = Math.abs(lx - 125);
        const isDash = mod(relY, 32) < 16;
        const lightMod = mod(relY, 16);
        const isLight = lightMod >= 5 && lightMod <= 9;
        const isChevron = mod(relY, 64) >= 28 && mod(relY, 64) <= 35;

        if (ac === 15) {
          put(px, rowR, lx < 125 ? K : inBridgeShadow ? M1 : M4);
        } else if (ac === 14) {
          put(px, rowR, inBridgeShadow ? B0 : lx < 125 ? B4 : B1);
        } else if (ac === 13) {
          put(px, rowR, K);
        } else if (ac >= 9 && ac <= 11) {
          if (inBridgeShadow) put(px, rowR, K);
          else if (isCommand && !isLight) put(px, rowR, ac === 10 ? R2 : R1);
          else if (isLight) put(px, rowR, lightMod === 8 || lightMod === 7 ? A1 : A0);
          else put(px, rowR, M0);
        } else if (ac === 12 || ac === 8) {
          put(px, rowR, K);
        } else if (ac < 1 && isDash) {
          put(px, rowR, inBridgeShadow ? M1 : isCommand ? B4 : M5);
        } else if (isChevron && ac >= 2 && ac <= 6) {
          const chY = mod(relY, 64) - 28;
          const hit = Math.abs(chY - (6 - ac)) <= 1;
          put(px, rowR, hit ? (inBridgeShadow ? M1 : isCommand ? R3 : M5) : inBridgeShadow ? K : M0);
        } else {
          const seam = mod(relY, 64) === 0;
          put(px, rowR, inBridgeShadow || seam ? K : M0);
        }
        continue;
      }

      // ── 7. Single Port Launch Catapult Trough (x in [87..109], rail at x=96 — asymmetric!) ────────────
      if (lx >= 87 && lx <= 109) {
        const dCat = Math.abs(lx - 96);
        if (dCat <= 5) {
          const inDeflector = catMod >= 10 && catMod <= 22;
          if (inDeflector && dCat <= 4) {
            if (catMod === 10) put(px, rowR, K);
            else if (catMod === 22) put(px, rowR, inBridgeShadow ? M2 : M5);
            else if (dCat === 4) put(px, rowR, inBridgeShadow ? B0 : B3);
            else put(px, rowR, inBridgeShadow ? M0 : (catMod & 1) === 0 ? M4 : M1);
          } else if (catMod >= 7 && catMod < 10 && dCat <= 4) {
            put(px, rowR, K);
          } else if (dCat === 0) {
            put(px, rowR, K);
          } else if (dCat === 1) {
            put(px, rowR, inBridgeShadow ? M1 : mod(relY, 8) < 2 ? B4 : M5);
          } else if (dCat === 2) {
            put(px, rowR, inBridgeShadow ? M0 : M3);
          } else if (dCat === 5) {
            put(px, rowR, lx < 96 ? K : inBridgeShadow ? M1 : M3);
          } else {
            put(px, rowR, M0);
          }
          continue;
        }
        if (lx <= 89) {
          put(px, rowR, lx === 87 ? K : M0);
        } else if (ribMod <= 4) {
          put(px, rowR, inBridgeShadow ? K : ribMod === 4 ? M3 : ribMod === 0 ? K : M0);
        } else {
          put(px, rowR, inBridgeShadow ? K : mod(relY, 64) === 32 ? M0 : M1);
        }
        continue;
      }

      // ── 8. Starboard Sunken Structural Conduit Trench (x in [141..163]) — asymmetric industrial chasm! ─
      if (lx >= 141 && lx <= 163) {
        if (lx <= 145) {
          put(px, rowR, lx === 141 ? K : M0); // deep shadow cast from off-centre spine kerb
        } else if (lx === 163) {
          put(px, rowR, inBridgeShadow ? M2 : M5); // sunlit inner cliff edge of starboard citadel island
        } else if (lx === 162) {
          put(px, rowR, inBridgeShadow ? M1 : M4);
        } else if (ribMod <= 5) {
          // Heavy transverse structural I-beam cross-braces spanning the dark conduit trench
          put(px, rowR, inBridgeShadow ? K : ribMod === 5 ? M4 : ribMod === 0 ? K : M2);
        } else if (lx === 149 || lx === 156) {
          const joint = mod(relY, 32) < 3;
          put(px, rowR, inBridgeShadow ? B0 : joint ? M5 : B3);
        } else if (lx === 150 || lx === 157) {
          put(px, rowR, inBridgeShadow ? K : B1);
        } else {
          const diag = mod(lx + relY, 32) < 2;
          put(px, rowR, inBridgeShadow ? K : diag ? M1 : M0);
        }
        continue;
      }

      // ── 9. Varied Asymmetric Flank Modules (NO circular gear discs! Alternating with clean landmark pads!) ──
      const inPortBay = lx >= 40 && lx <= 82;
      const inStbdBay = lx >= 170 && lx <= 224;

      // 9A. Port Side Recessed Fighter Hangar Bay (deck_prow, deck_outer bay 0, deck_command bay 3)
      if (inPortBay && (isProw || (isOuter && bayIdx === 0) || (isCommand && bayIdx === 3))) {
        const hMinX = 46, hMaxX = 76, hCx = 61;
        if (lx >= hMinX && lx <= hMaxX && bayMod >= 22 && bayMod <= 82) {
          const isCoam = lx <= hMinX + 2 || lx >= hMaxX - 2 || bayMod <= 24 || bayMod >= 80;
          if (isCoam) {
            const stripe = mod(lx + relY, 8) < 4;
            put(px, rowR, inBridgeShadow ? M0 : stripe ? B3 : R1);
            continue;
          }
          if (lx <= hMinX + 5 || bayMod >= 76) {
            put(px, rowR, lx <= hMinX + 3 || bayMod >= 78 ? K : M0);
            continue;
          }
          if (lx === hMaxX - 3 || bayMod === 25) {
            put(px, rowR, inBridgeShadow ? M1 : M4);
            continue;
          }
          const fHit = dockedFighterPixel(lx - hCx, bayMod - 52);
          if (fHit === 3) put(px, rowR, A1);
          else if (fHit === 4) put(px, rowR, R3);
          else if (fHit === 2) put(px, rowR, M4);
          else if (fHit === 1) put(px, rowR, M2);
          else {
            const fSh = dockedFighterPixel(lx - 3 - hCx, bayMod + 3 - 52);
            if (fSh) put(px, rowR, K);
            else put(px, rowR, mod(lx, 8) === 0 || mod(bayMod, 8) === 0 ? M0 : M1);
          }
          continue;
        }
      }

      // 9B. Port Side Recessed Munitions Blast Hatch (deck_outer bay 3)
      if (inPortBay && isOuter && bayIdx === 3 && lx >= 44 && lx <= 80 && bayMod >= 24 && bayMod <= 92) {
        const bx = lx - 44, by = bayMod - 24;
        const bw = 36, bh = 68;
        if (bx === 0 || by === bh) put(px, rowR, M0);
        else if (bx === bw || by === 0) put(px, rowR, M5);
        else if (bx <= 3 || by >= bh - 3) put(px, rowR, K);
        else if (bx === bw / 2 || by === bh / 2) put(px, rowR, K);
        else if (Math.abs(bx - bw / 2) === 1) put(px, rowR, bx < bw / 2 ? B1 : B4);
        else if (mod(by, 12) === 0) put(px, rowR, M1);
        else put(px, rowR, bx < bw / 2 ? M3 : M2);
        continue;
      }

      // 9C. Starboard Armored Louvered Radiator Array (deck_outer bay 2 — rectangular industrial vents, NO circles!)
      if (inStbdBay && isOuter && bayIdx === 2 && lx >= 174 && lx <= 220 && bayMod >= 20 && bayMod <= 104) {
        const bx = lx - 174, by = bayMod - 20;
        const bw = 46, bh = 84;
        if (bx === bw || by === 0) put(px, rowR, K);
        else if (bx === 0 || by === bh) put(px, rowR, M5);
        else if (bx <= 3 || bx >= bw - 3 || by <= 3 || by >= bh - 3) {
          put(px, rowR, (bx <= 3 || by >= bh - 3) ? B3 : B1);
        } else if (bx >= 21 && bx <= 25) {
          put(px, rowR, bx === 21 ? K : bx === 25 ? M4 : M2); // central steel divider rib
        } else {
          const louver = mod(by, 6);
          if (louver === 0) put(px, rowR, K);
          else if (louver === 1) put(px, rowR, M0);
          else if (louver === 5) put(px, rowR, M4);
          else put(px, rowR, M2);
        }
        continue;
      }

      // 9D. Port Stepped Boiler Pipe Manifold (deck_superstructure bay 0)
      if (inPortBay && isSuper && bayIdx === 0 && lx >= 44 && lx <= 80 && bayMod >= 20 && bayMod <= 100) {
        const bx = lx - 44, by = bayMod - 20;
        if (bx === 36 || by === 0) put(px, rowR, K);
        else if (bx === 0 || by === 80) put(px, rowR, M5);
        else if (by >= 6 && by <= 74 && (Math.abs(bx - 10) <= 3 || Math.abs(bx - 26) <= 3)) {
          const d = Math.min(Math.abs(bx - 10), Math.abs(bx - 26));
          const ring = mod(by, 16) < 3;
          put(px, rowR, ring ? M5 : d === 3 ? B0 : bx < 10 || (bx > 18 && bx < 26) ? B4 : B2);
        } else if (by >= 34 && by <= 46) {
          put(px, rowR, by === 46 ? M5 : by === 34 ? K : R2); // crimson cross-manifold clamp
        } else {
          put(px, rowR, M1);
        }
        continue;
      }

      // 9E. Starboard Asymmetric Heavy Reactor Nacelle + Recessed Maintenance Trench (deck_superstructure bay 2)
      if (inStbdBay && isSuper && bayIdx === 2) {
        const inMainNac = lx >= 198 && lx <= 222 && bayMod >= 22 && bayMod <= 102;
        const inNacSh = !inMainNac && lx >= 204 && lx <= 227 && bayMod >= 16 && bayMod <= 96;
        const inCatwalk = lx >= 174 && lx <= 192 && bayMod >= 34 && bayMod <= 90;
        if (inMainNac) {
          const dxN = lx - 210; // -12..12
          const adxN = Math.abs(dxN);
          if (bayMod === 22 || dxN === 12) put(px, rowR, K);
          else if (bayMod === 102 || dxN === -12) put(px, rowR, M5);
          else if (bayMod >= 23 && bayMod <= 33 && adxN <= 8) {
            const core = adxN <= 4 && bayMod >= 25 && bayMod <= 30;
            put(px, rowR, core ? A1 : A0); // aft glowing amber reactor exhaust
          } else if (bayMod >= 80 && bayMod <= 88 && adxN <= 9) {
            put(px, rowR, bayMod === 88 ? B4 : bayMod === 80 ? B0 : dxN < 0 ? R3 : R1);
          } else {
            const louver = mod(bayMod, 10) < 2 && adxN <= 7;
            if (louver) put(px, rowR, M0);
            else if (dxN <= -6) put(px, rowR, M4);
            else if (dxN <= 2) put(px, rowR, M3);
            else put(px, rowR, M1);
          }
          continue;
        }
        if (inNacSh) {
          put(px, rowR, M0);
          continue;
        }
        if (inCatwalk) {
          const cx = lx - 174, cy = bayMod - 34;
          if (cx === 0 || cy === 56) put(px, rowR, M0);
          else if (cx === 18 || cy === 0) put(px, rowR, M4);
          else if (cx <= 2 || cy >= 53) put(px, rowR, K);
          else if (cx >= 7 && cx <= 11 && mod(cy, 18) >= 6 && mod(cy, 18) <= 12) put(px, rowR, A0);
          else put(px, rowR, mod(cy, 18) === 0 ? M2 : M1);
          continue;
        }
      }

      // 9F. Port Recessed Armoured Skylight Well (deck_superstructure bay 3)
      if (inPortBay && isSuper && bayIdx === 3 && lx >= 44 && lx <= 78 && bayMod >= 28 && bayMod <= 96) {
        const bx = lx - 44, by = bayMod - 28;
        if (bx <= 2 || bx >= 32 || by <= 2 || by >= 66) {
          put(px, rowR, (bx <= 2 || by >= 66) ? B4 : B1);
        } else if (mod(bx, 10) === 0 || mod(by, 12) === 0) {
          put(px, rowR, M3); // skylight iron mullion frame
        } else if (bx <= 6 || by >= 62) {
          put(px, rowR, K);
        } else {
          put(px, rowR, M0);
        }
        continue;
      }

      // 9G. Port Imperial Crimson Banner Terrace (deck_command bay 0)
      if (inPortBay && isCommand && bayIdx === 0 && lx >= 44 && lx <= 80 && bayMod >= 20 && bayMod <= 102) {
        const bx = lx - 44, by = bayMod - 20;
        if (bx <= 2 || bx >= 34 || by <= 2 || by >= 80) {
          put(px, rowR, (bx <= 2 || by >= 80) ? B4 : B0);
        } else if (bx >= 8 && bx <= 28 && by >= 10 && by <= 72) {
          const band = mod(by, 20) < 3;
          put(px, rowR, band ? B3 : bx < 18 ? R3 : R2);
        } else {
          put(px, rowR, M2);
        }
        continue;
      }

      // 9H. Starboard Rectangular Vaulted Skylight Atrium (deck_command bay 2 — replaces octagonal turret-ring cupola!)
      if (inStbdBay && isCommand && bayIdx === 2 && lx >= 174 && lx <= 220 && bayMod >= 22 && bayMod <= 104) {
        const bx = lx - 174, by = bayMod - 22;
        const bw = 46, bh = 82;
        if (bx === bw || by === 0) put(px, rowR, K);
        else if (bx === 0 || by === bh) put(px, rowR, M5);
        else if (bx <= 4 || bx >= bw - 4 || by <= 4 || by >= bh - 4) {
          put(px, rowR, (bx <= 4 || by >= bh - 4) ? B4 : B1);
        } else if (bx >= 10 && bx <= bw - 10 && by >= 10 && by <= bh - 10) {
          const ribY = mod(by - 10, 14) < 2;
          const spineX = Math.abs(bx - 23) <= 1;
          if (spineX) put(px, rowR, bx === 22 ? B4 : B2);
          else if (ribY) put(px, rowR, B3);
          else put(px, rowR, bx < 23 ? R2 : R1); // vaulted crimson-and-brass cathedral atrium roof
        } else {
          put(px, rowR, M1);
        }
        continue;
      }

      // ── 10. Terrace Curbs, Transverse Hull Ribs & Asymmetric Deck Plating ─────────────────────────────
      if (lx === 86) {
        put(px, rowR, inBridgeShadow ? B0 : B2);
        continue;
      }
      if (lx === 164) {
        put(px, rowR, inBridgeShadow ? B0 : B4); // sunlit gilded west kerb of raised starboard island!
        continue;
      }
      if (lx === 165) {
        put(px, rowR, inBridgeShadow ? M2 : M5);
        continue;
      }
      if (ribMod <= 4) {
        if (inBridgeShadow) put(px, rowR, K);
        else if (ribMod === 4) put(px, rowR, M5);
        else if (ribMod === 3) put(px, rowR, mod(lx, 16) < 4 ? B3 : M4);
        else if (ribMod === 2) put(px, rowR, M3);
        else if (ribMod === 1) put(px, rowR, M1);
        else put(px, rowR, M0);
        continue;
      }
      if (ribMod >= 62) {
        put(px, rowR, inBridgeShadow ? K : M2);
        continue;
      }

      // Asymmetric macro deck tone: Port flight apron is medium-cool armoured steel (M2/M3);
      // Starboard elevated citadel island is sunlit bright steel slabs (M3/M4) for huge left-vs-right hierarchy!
      const pmy = mod(relY, 64);
      const isPort = lx < 86;
      const pmx = isPort ? lx - 37 : lx - 166;
      if (inBridgeShadow) {
        put(px, rowR, isPort ? M0 : M1);
        continue;
      }
      if (pmx === 32) {
        put(px, rowR, isPort ? M1 : M2);
        continue;
      }
      if (pmx === 33 || pmy === 61) {
        put(px, rowR, isPort ? M3 : M4);
        continue;
      }
      if (isPort) {
        put(px, rowR, pmx <= 22 && pmy >= 34 ? M3 : M2);
      } else {
        put(px, rowR, pmx <= 31 && pmy >= 34 ? M4 : M3);
      }
    }
  }

  return { painted };
}
