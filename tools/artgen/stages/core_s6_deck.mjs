// Core Sector 6 ("Sky Citadel Otakebi", task g6) coded exact-geometry flying fortress architecture.
// Painted in `landPass` onto the Sky Citadel deck overlay chunks (`deck_prow`, `deck_outer`,
// `deck_superstructure`, `deck_command`, `deck_stern`):
//   - Exact analytic deck width x in [28, 242] (S6_DECK_MIN_X..S6_DECK_MAX_X)
//   - Long hard cast shadow (CODE.DEEP_SH, 20 px SE) falling onto the clouds/sky below
//   - Armoured gunmetal plating with crisp bevels & corner rivets (zero noise, zero soft gradients)
//   - Sunlit gilded brass gunwales, buttress piers, arches, antenna spires & catwalks
//   - Regal crimson heraldic panels & central runway chevrons harmonising with Otakebi
//   - Dedicated armoured flank plazas alternating with recessed hangars / engine nacelles / barbettes
//     so decorative landmarks (`command_spire`, `citadel_keep`, `cargo_crane`, `wind_turbine`, `signal_beacon`)
//     sit cleanly on solid pads with zero overlap.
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

/** Paint a 3x5 pixel numeral ("0" or "6") for the prow runway marking. */
function isRunwayNumeral06(lx, relY) {
  const y0 = 15; // bottom of numeral
  const dy = relY - y0; // 0..6 (north = 6)
  if (dy < 0 || dy > 6) return false;
  // Digit "0" at lx 127..131, Digit "6" at lx 138..142
  const G0 = ['11111', '10001', '10001', '10001', '10001', '10001', '11111'];
  const G6 = ['11111', '10000', '10000', '11111', '10001', '10001', '11111'];
  const row = 6 - dy;
  if (lx >= 127 && lx <= 131) return G0[row][lx - 127] === '1';
  if (lx >= 139 && lx <= 143) return G6[row][lx - 139] === '1';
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

  const deckMinLocalY = isProw ? 20 : -9999;
  const deckMaxLocalY = isStern ? 12 : 99999;

  const SHADOW_DX = 22;
  const SHADOW_DY = 20;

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

    for (let px = 0; px < W; px++) {
      const lx = px + ORIGIN_X;

      // ── 1. Outside analytic deck: transparent cloud pass-through OR long hard cast shadow onto clouds ──
      if (!inDeckAt(lx, localWy)) {
        let inShadow = false;
        const buttressMod = mod(Math.floor(localWy + 18), 64);
        const reach = buttressMod >= 16 && buttressMod <= 40 ? SHADOW_DX + 2 : SHADOW_DX - 1;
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

      // ── 2. Stern Breakaway Bulkhead (Seg 5, localWy in [0..12]) ────────────────────────────────────────
      if (isStern) {
        const dN = deckMaxLocalY - localWy;
        const dW = lx - S6_DECK_MIN_X;
        const dE = S6_DECK_MAX_X - lx;
        const ac = Math.abs(lx - 135);
        if (dN === 0 || dW === 0) {
          put(px, rowR, M5);
        } else if (dE <= 1) {
          put(px, rowR, dE === 0 ? K : M0);
        } else if (dN === 1) {
          put(px, rowR, M4);
        } else if (dN >= 2 && dN <= 4) {
          const nearEngine =
            Math.abs(lx - 65) <= 11 ||
            Math.abs(lx - 104) <= 8 ||
            Math.abs(lx - 166) <= 8 ||
            Math.abs(lx - 205) <= 11;
          const engineCore =
            Math.abs(lx - 65) <= 6 ||
            Math.abs(lx - 104) <= 4 ||
            Math.abs(lx - 166) <= 4 ||
            Math.abs(lx - 205) <= 6;
          if (engineCore && dN <= 3) put(px, rowR, dN === 2 ? A1 : A0);
          else if (nearEngine) put(px, rowR, dN === 4 ? B0 : B3);
          else put(px, rowR, dN === 4 ? B0 : B2);
        } else if (dN === 5) {
          put(px, rowR, K);
        } else if (dW < 12 || dE < 12) {
          // Seamless gunwale match with Seg 4 Command Deck
          const onW = lx < 135;
          const dw = Math.min(dW, dE);
          if (dw <= 4) put(px, rowR, onW ? M2 : M1);
          else if (dw <= 7) put(px, rowR, dw === 5 ? (onW ? B4 : B3) : dw === 6 ? B2 : (onW ? B1 : B0));
          else if (dw <= 10) put(px, rowR, onW ? (dw === 8 ? K : M0) : (dw === 8 ? M5 : M4));
          else put(px, rowR, M2);
        } else if (ac <= 15) {
          // Seamless central runway spine match
          if (ac === 15) put(px, rowR, lx < 135 ? K : M4);
          else if (ac === 14) put(px, rowR, lx < 135 ? B4 : B1);
          else if (ac === 13) put(px, rowR, K);
          else if (ac >= 9 && ac <= 11) put(px, rowR, ac === 10 ? R2 : R1);
          else put(px, rowR, M0);
        } else if ((lx >= 91 && lx <= 119) || (lx >= 151 && lx <= 179)) {
          // Seamless sunken inner catapult trough match right up to the stern bulkhead!
          const dCat = Math.min(Math.abs(lx - 98), Math.abs(lx - 172));
          if (dCat === 0) put(px, rowR, K);
          else if (dCat === 1) put(px, rowR, M5);
          else if (dCat === 2) put(px, rowR, M3);
          else if (lx <= 93 || (lx >= 151 && lx <= 155)) put(px, rowR, lx === 91 || lx === 151 ? K : M0);
          else if (lx >= 178) put(px, rowR, lx === 179 ? M5 : M4);
          else put(px, rowR, M1);
        } else if (lx === 90) {
          put(px, rowR, B2);
        } else if (lx === 180) {
          put(px, rowR, B4);
        } else {
          // Seamless raised sunlit outer terrace match (with 1 px stern bulkhead shadow at dN === 6)
          put(px, rowR, dN === 6 ? M1 : M3);
        }
        continue;
      }

      // ── 3. Prow Bulkhead & Monumental Ram Nose (Seg 2, deck_prow relY in [0..42]) ──────────────────────
      if (isProw && relY <= 42) {
        const dW = lx - S6_DECK_MIN_X;
        const dE = S6_DECK_MAX_X - lx;
        const ac = Math.abs(lx - 135);
        // Tall shadowed south-facing prow hull drop wall (relY 0..7)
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
          // Sunlit gilded brass prow bumper + crimson centre ram crest
          if (ac <= 18) put(px, rowR, relY === 11 ? R3 : relY >= 9 ? R2 : R0);
          else put(px, rowR, relY === 11 ? B4 : relY >= 9 ? B3 : B1);
        } else if (relY === 12) {
          put(px, rowR, M5);
        } else if (relY <= 34) {
          if (dW <= 1) put(px, rowR, M5);
          else if (dE <= 1) put(px, rowR, K);
          else if (dW < 12) put(px, rowR, dW >= 6 && dW <= 8 ? B3 : dW < 6 ? M3 : M0);
          else if (dE < 12) put(px, rowR, dE >= 6 && dE <= 8 ? B2 : dE < 6 ? M1 : M3);
          else if (ac <= 15) {
            // Approach threshold runway with "06" numeral & zebra stripes
            const zebra = mod(lx - 121, 5) < 2 && relY >= 25 && relY <= 32;
            const num = isRunwayNumeral06(lx, relY);
            put(px, rowR, ac === 15 ? M0 : ac === 14 ? B3 : (zebra || num) ? M5 : M1);
          } else if (ac >= 28 && ac <= 50 && relY >= 17 && relY <= 29) {
            // Grand crimson-and-brass heraldic prow banner plaques
            const border = ac <= 29 || ac >= 49 || relY <= 18 || relY >= 28;
            const inner = ac >= 35 && ac <= 43 && relY >= 21 && relY <= 25;
            put(px, rowR, border ? B3 : inner ? B4 : R2);
          } else {
            put(px, rowR, relY === 34 ? M0 : mod(lx, 24) === 0 ? M1 : M2);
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

      // ── 4. Shared Citadel Structural Coordinates ───────────────────────────────────────────────────────
      const dW = lx - S6_DECK_MIN_X;
      const dE = S6_DECK_MAX_X - lx;
      const distWall = Math.min(dW, dE);
      const onWest = lx < 135;
      const ac = Math.abs(lx - 135);

      const ribMod = mod(relY, 64);
      const buttressMod = mod(relY, 64);
      const inButtress = buttressMod >= 16 && buttressMod <= 40;
      const catMod = mod(relY, 64);
      const bayIdx = mod(Math.floor(relY / 128), 3); // 0, 1, 2 across 384 px chunk
      const bayMod = mod(relY, 128);

      // ── 5. Beveled Armoured Wing-Root Sponsons, Brass Gunwales & Buttress Piers (distWall < 12) ───────
      if (distWall < 12) {
        if (distWall === 0) {
          put(px, rowR, onWest ? M5 : K);
        } else if (distWall === 1) {
          put(px, rowR, onWest ? M4 : M0);
        } else if (distWall <= 4) {
          if (inButtress) {
            const bTop = buttressMod === 40;
            const bBot = buttressMod === 16;
            const bCrimson = buttressMod >= 24 && buttressMod <= 32 && distWall >= 2 && distWall <= 3;
            if (bTop) put(px, rowR, onWest ? M5 : M3);
            else if (bBot) put(px, rowR, K);
            else if (bCrimson) put(px, rowR, onWest ? R3 : R1);
            else put(px, rowR, onWest ? M3 : M1);
          } else {
            const pierSh = buttressMod >= 12 && buttressMod < 16;
            put(px, rowR, pierSh ? M0 : onWest ? M2 : M1);
          }
        } else if (distWall <= 7) {
          const post = mod(relY, 16) < 3;
          if (distWall === 5) put(px, rowR, onWest ? B4 : B3);
          else if (distWall === 6) put(px, rowR, post ? B4 : B2);
          else put(px, rowR, onWest ? B1 : B0);
        } else if (distWall <= 10) {
          if (onWest) put(px, rowR, distWall === 8 ? K : M0);
          else put(px, rowR, distWall === 8 ? M5 : M4);
        } else {
          put(px, rowR, M2);
        }
        continue;
      }

      // ── 6. Central Gilded Flight Runway Spine (x in [120..150], ac <= 15) ──────────────────────────────
      if (ac <= 15) {
        const isDash = mod(relY, 24) < 12;
        const lightMod = mod(relY, 16);
        const isLight = lightMod >= 5 && lightMod <= 9;
        const isChevron = mod(relY, 64) >= 28 && mod(relY, 64) <= 35;

        if (ac === 15) {
          put(px, rowR, lx < 135 ? K : M4);
        } else if (ac === 14) {
          put(px, rowR, lx < 135 ? B4 : B1);
        } else if (ac === 13) {
          put(px, rowR, K);
        } else if (ac >= 9 && ac <= 11) {
          if (isCommand && !isLight) put(px, rowR, ac === 10 ? R2 : R1);
          else if (isLight) put(px, rowR, lightMod === 8 || lightMod === 7 ? A1 : A0);
          else put(px, rowR, M0);
        } else if (ac === 12 || ac === 8) {
          put(px, rowR, M0);
        } else if (ac < 1 && isDash) {
          put(px, rowR, isCommand ? B4 : M5);
        } else if (isChevron && ac >= 2 && ac <= 6) {
          const chY = mod(relY, 64) - 28;
          const hit = Math.abs(chY - (6 - ac)) <= 1;
          put(px, rowR, hit ? (isCommand ? R3 : M5) : M0);
        } else {
          // Deep dark armoured tarmac/steel flight trough (huge macro contrast against bright outer wing decks!)
          const seam = mod(relY, 48) === 0;
          put(px, rowR, seam ? K : M0);
        }
        continue;
      }

      // ── 6B. Sunken Inner Hull Troughs flanking central spine (x in [91..119] & [151..179]) ─────────────
      // Outer raised sunlit wing terraces (x in [40..90] & [180..230] = 51 px wide!) cast bold 5 px hard
      // shadows down into the recessed dark catapult & central runway trenches!
      const inPortTrough = lx >= 91 && lx <= 119;
      const inStbdTrough = lx >= 151 && lx <= 179;

      // ── 7. Twin Carrier Launch Catapult Tracks (x = 98 & x = 172, ±5 px) ──────────────────────────────
      const dCatL = Math.abs(lx - 98);
      const dCatR = Math.abs(lx - 172);
      const dCat = Math.min(dCatL, dCatR);
      if (dCat <= 5) {
        const inDeflector = catMod >= 10 && catMod <= 22;
        if (inDeflector && dCat <= 4) {
          if (catMod === 10) put(px, rowR, K);
          else if (catMod === 22) put(px, rowR, M5);
          else if (dCat === 4) put(px, rowR, B3);
          else put(px, rowR, (catMod & 1) === 0 ? M4 : M1);
        } else if (catMod >= 7 && catMod < 10 && dCat <= 4) {
          put(px, rowR, K);
        } else if (dCat === 0) {
          put(px, rowR, K);
        } else if (dCat === 1) {
          put(px, rowR, mod(relY, 8) < 2 ? B4 : M5);
        } else if (dCat === 2) {
          put(px, rowR, M3);
        } else if (dCat === 5) {
          put(px, rowR, lx < (dCatL < dCatR ? 98 : 172) ? K : M3);
        } else {
          put(px, rowR, M0);
        }
        continue;
      }

      if (inPortTrough || inStbdTrough) {
        if ((inPortTrough && lx <= 93) || (inStbdTrough && lx <= 155)) {
          put(px, rowR, lx === 91 || lx === 151 ? K : M0);
          continue;
        }
        if (inStbdTrough && lx >= 178) {
          put(px, rowR, lx === 179 ? M5 : M4);
          continue;
        }
        if (ribMod <= 4) {
          put(px, rowR, ribMod === 4 ? M3 : ribMod === 0 ? K : M0);
        } else {
          put(px, rowR, mod(relY, 64) === 32 ? M0 : M1);
        }
        continue;
      }

      // ── 8. Act-specific Set-Pieces on Outer Flanks (alternating with clean landmark plazas!) ───────────
      const inLeftFlank = lx >= 44 && lx <= 84;
      const inRightFlank = lx >= 186 && lx <= 226;

      // 8A. Seg 2 (Outer Deck & Prow): Recessed Hangar Elevator Bays alternating with landmark plazas
      if ((isOuter || isProw) && (inLeftFlank || inRightFlank)) {
        // On deck_outer, alternate hangar sides so the opposite flank is a clean armoured plaza for cranes/beacons!
        const hangarActive = isProw || (inLeftFlank ? bayIdx !== 1 : bayIdx === 1);
        const hMinX = inLeftFlank ? 48 : 194;
        const hMaxX = inLeftFlank ? 76 : 222;
        const hCx = (hMinX + hMaxX) * 0.5;
        const inBayX = lx >= hMinX && lx <= hMaxX;
        const inBayY = hangarActive && bayMod >= 22 && bayMod <= 78;
        if (inBayX && inBayY) {
          const isCoam = lx <= hMinX + 2 || lx >= hMaxX - 2 || bayMod <= 24 || bayMod >= 76;
          if (isCoam) {
            const stripe = mod(lx + relY, 8) < 4;
            put(px, rowR, stripe ? B3 : R1);
            continue;
          }
          if (lx <= hMinX + 5 || bayMod >= 72) {
            put(px, rowR, lx <= hMinX + 3 || bayMod >= 74 ? K : M0);
            continue;
          }
          if (lx === hMaxX - 3 || bayMod === 25) {
            put(px, rowR, M4);
            continue;
          }
          const fHit = dockedFighterPixel(lx - hCx, bayMod - 50);
          if (fHit === 3) put(px, rowR, A1);
          else if (fHit === 4) put(px, rowR, R3);
          else if (fHit === 2) put(px, rowR, M4);
          else if (fHit === 1) put(px, rowR, M2);
          else {
            const fSh = dockedFighterPixel(lx - 3 - hCx, bayMod + 3 - 50);
            if (fSh) put(px, rowR, K);
            else {
              const grid = mod(lx, 8) === 0 || mod(bayMod, 8) === 0;
              put(px, rowR, grid ? M0 : M1);
            }
          }
          continue;
        }
        if (hangarActive && bayMod >= 98 && bayMod <= 106) {
          if (bayMod === 106) put(px, rowR, B4);
          else if (bayMod === 98) put(px, rowR, B0);
          else if (bayMod === 105 || bayMod === 99) put(px, rowR, B2);
          else put(px, rowR, mod(lx, 4) < 2 ? M4 : M2);
          continue;
        }
        if (hangarActive && bayMod >= 94 && bayMod <= 97) {
          put(px, rowR, bayMod === 97 ? K : M0);
          continue;
        }
      }

      // 8B. Seg 3 (Superstructure): Massive Armoured Engine Nacelles alternating with cathedral landmark plazas!
      if (isSuper && (inLeftFlank || inRightFlank)) {
        // Leave bayIdx 0 left & bayIdx 1 right & bayIdx 2 left as clean armoured plazas for cathedral spires/turbines!
        const nacelleActive = inLeftFlank ? bayIdx === 1 : bayIdx !== 1;
        if (nacelleActive) {
          const nCx = inLeftFlank ? 64 : 206;
          const dxN = lx - nCx;
          const adxN = Math.abs(dxN);
          const inNacelle = adxN <= 13 && bayMod >= 34 && bayMod <= 94;
          const inNacShadow = !inNacelle && dxN >= -9 && dxN <= 18 && bayMod >= 29 && bayMod <= 89;
          if (inNacelle) {
            const isTop = bayMod === 94;
            const isBot = bayMod === 34;
            if (isBot || dxN === 13) put(px, rowR, K);
            else if (isTop || dxN === -13) put(px, rowR, M5);
            else if (bayMod >= 35 && bayMod <= 42 && adxN <= 9) {
              const core = adxN <= 5 && bayMod >= 37 && bayMod <= 40;
              const ring = adxN <= 7 && bayMod >= 36 && bayMod <= 41;
              put(px, rowR, core ? A1 : ring ? A0 : B1);
            } else if (bayMod >= 76 && bayMod <= 84 && adxN <= 10) {
              put(px, rowR, bayMod === 84 ? B4 : bayMod === 76 ? B0 : dxN < 0 ? R3 : R1);
            } else {
              const louver = mod(bayMod, 6) < 2 && adxN <= 8;
              if (louver) put(px, rowR, M0);
              else if (dxN <= -8) put(px, rowR, M4);
              else if (dxN <= 0) put(px, rowR, M3);
              else if (dxN <= 8) put(px, rowR, M2);
              else put(px, rowR, M1);
            }
            continue;
          }
          if (inNacShadow) {
            put(px, rowR, M0);
            continue;
          }
          const dTurb = Math.hypot(dxN, bayMod - 112);
          if (dTurb <= 10) {
            if (dTurb > 8.2) put(px, rowR, dxN < 0 || bayMod > 112 ? B4 : B0);
            else if (dTurb < 2.8) put(px, rowR, B3);
            else {
              const ang = Math.atan2(bayMod - 112, dxN);
              const blade = Math.sin(ang * 6) > 0.2;
              put(px, rowR, blade ? M0 : dTurb < 5.8 ? A1 : A0);
            }
            continue;
          }
        }
      }

      // 8C. Seg 4 (Command Deck): Ceremonial Buttress Arches & Octagonal Skylight Barbettes alternating with plazas
      if (isCommand && (inLeftFlank || inRightFlank)) {
        const cupolaActive = inLeftFlank ? bayIdx !== 1 : bayIdx === 1;
        if (cupolaActive) {
          const cCx = inLeftFlank ? 64 : 206;
          const dxC = lx - cCx;
          const adxC = Math.abs(dxC);
          const octD = Math.max(adxC, Math.abs(bayMod - 64), (adxC + Math.abs(bayMod - 64)) * 0.72);
          const octSh = Math.max(
            Math.abs(dxC - 5),
            Math.abs(bayMod + 5 - 64),
            (Math.abs(dxC - 5) + Math.abs(bayMod + 5 - 64)) * 0.72,
          );
          if (octD <= 13) {
            if (octD > 11.5) put(px, rowR, dxC < 0 || bayMod > 64 ? B4 : K);
            else if (octD > 9.5) put(px, rowR, dxC < 0 ? B3 : B1);
            else if (octD > 6.5) put(px, rowR, dxC < 0 ? R3 : R1);
            else if (octD > 4.5) put(px, rowR, B2);
            else put(px, rowR, octD < 2.5 ? A1 : A0);
            continue;
          }
          if (octSh <= 13) {
            put(px, rowR, M0);
            continue;
          }
          if (bayMod >= 108 && bayMod <= 118) {
            if (bayMod === 118) put(px, rowR, M5);
            else if (bayMod === 108) put(px, rowR, K);
            else if (bayMod === 117 || bayMod === 109) put(px, rowR, B3);
            else if (bayMod >= 112 && bayMod <= 114) put(px, rowR, mod(lx, 8) < 4 ? R2 : B2);
            else put(px, rowR, M3);
            continue;
          }
          if (bayMod >= 103 && bayMod <= 107) {
            put(px, rowR, bayMod === 107 ? K : M0);
            continue;
          }
        }
      }

      // ── 9. Armoured Transverse Citadel Hull Ribs (every 64 px) + Cast Shadow ─────────────────────────
      // Crisp brass terrace curb on inner edge of raised outer terraces (lx === 90 port, lx === 180 starboard)
      if (lx === 90) {
        put(px, rowR, B2);
        continue;
      }
      if (lx === 180) {
        put(px, rowR, B4);
        continue;
      }
      if (ribMod <= 4) {
        if (ribMod === 4) put(px, rowR, M5);
        else if (ribMod === 3) put(px, rowR, mod(lx, 14) < 5 ? B3 : M4);
        else if (ribMod === 2) put(px, rowR, M3);
        else if (ribMod === 1) put(px, rowR, M1);
        else put(px, rowR, M0);
        continue;
      }
      if (ribMod >= 62) {
        put(px, rowR, M2);
        continue;
      }

      // ── 10. Clean Raised Sunlit Gunmetal Armoured Wing Terraces (calm 50x64 sunlit slabs, strong macro mass!) ──
      const pmy = mod(relY, 64);
      const pmx = onWest ? lx - 40 : lx - 180;
      if (pmx === 25) {
        put(px, rowR, M2);
        continue;
      }
      if (pmx === 26 || pmy === 61) {
        put(px, rowR, M4);
        continue;
      }
      // Subtle sunlit upper-left terrace sheen (M4) grading cleanly to calm M3 plate body (huge macro contrast vs dark trench!)
      const isLitPanel = pmx <= 24 && pmy >= 34;
      put(px, rowR, isLitPanel ? M4 : M3);
    }
  }

  return { painted };
}
