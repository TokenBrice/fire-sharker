// Fire Sharker — Refit Bay card text fit model (no browser).
//
// The Refit Bay renders card text in `Sharker Pixel Compact` (assets/ui/fonts/SharkerPixel-Compact.woff2, built by
// tools/uiart/build_pixel_font.py). It is a proportional pixel font: every glyph advance is a whole number of font
// pixels (125 units at UPM 1000), lowercase maps to the capitals and the font has no kerning. At the 1280×720 contract
// resolution (`--px` = 2) the cards use 16 px type, so one font pixel = 2 CSS px and widths are exact sums.
//
// `REFIT_TEXT_SLOTS` holds the slot geometry measured in Chromium by tests/e2e/refitTextFit.spec.ts (which also
// asserts the rendered result). `tests/content/refitCardText.test.ts` replays every card through this model.

// Practical character budgets at 1280×720. Check actual advances and wrapping with the model below.
// The stat column appears for SHIELD, BOMBS, SPEED, CAP RATE, GRAZE or MAGNET changes.
// | Slot | Solo | 2P | Practical budget |
// | --- | --- | --- | --- |
// | Overhaul title line: `title · subtitle`, one line | 288 px | 476 px | ≤ 34 characters in total |
// | Overhaul summary | 4 lines × 224 px | 2 lines × 476 px | ≤ 95 characters |
// | Overhaul family name (top-row badge) | 288 px row shared with pips, rank, CAPSTONE and primitive | 540 px | ≤ 9 capitals if a card uses ANCHOR, 10 with ORBIT, 12 with TUNE or FUSE |
// | Module name | 288 px | 476 px; 266 px beside the stat column | ≤ 32 characters |
// | Module summary | 4 lines × 224 px | 2 lines × 476 px; 2 × 266 px beside the stat column | ≤ 95 characters; ≤ 60 if the Module changes a listed stat |
// | Active Module name in the `REPLACES …` line (11 px text) | 224 px | 476 px | ≤ 24 characters |
// | Module name in the SWAP header | 480 px, one line | 2 lines × (192 px − category badge) = 128–160 px | ≤ 15 characters per line; no word wider than 128 px |
// | Module name on a SWAP bay tile | 2 lines × 292 px | 2 lines × 168 px | ≤ 20 characters per line |

/** Glyph advances in font pixels, read from the committed woff2 (`hmtx` / 125). Lowercase uses the capitals. */
export const COMPACT_ADVANCE_FONT_PX: Readonly<Record<string, number>> = {
  ' ': 2, ' ': 2, '!': 2, '"': 4, '#': 6, $: 4, '%': 4, '&': 6, "'": 2, '(': 3, ')': 3, '*': 4, '+': 4, ',': 3,
  '-': 4, '.': 2, '/': 4, '0': 4, '1': 4, '2': 4, '3': 4, '4': 4, '5': 4, '6': 4, '7': 4, '8': 4, '9': 4, ':': 2,
  ';': 3, '<': 4, '=': 4, '>': 4, '?': 4, '@': 5, A: 4, B: 4, C: 4, D: 4, E: 4, F: 4, G: 5, H: 4, I: 4, J: 4, K: 4,
  L: 4, M: 6, N: 5, O: 4, P: 4, Q: 6, R: 5, S: 4, T: 4, U: 4, V: 4, W: 6, X: 4, Y: 4, Z: 4, '[': 3, '\\': 4, ']': 3,
  '^': 4, _: 4, '{': 4, '|': 2, '}': 4, '~': 5, '°': 3, '±': 4, '·': 2, '×': 4, '–': 4, '—': 4, '‘': 3,
  '’': 3, '“': 4, '”': 4, '•': 3, '…': 6, '←': 5, '↑': 4, '→': 5, '↓': 4, '−': 4, '≤': 4, '≥': 4,
  '─': 4, '▲': 6, '▶': 4, '►': 4, '▼': 6, '◄': 4, '★': 6, '⚠': 6,
};

/** One font pixel in CSS px at the 16 px card size (`--px` = 2). */
export const CARD_FONT_PX = 2;

/** Safety margin: about one average glyph (4 font px) is kept free on every line. */
export const FIT_MARGIN_PX = 4 * CARD_FONT_PX;

export interface TextStyle {
  /** CSS px per font pixel (`font-size / 8`). */
  readonly px: number;
  /** CSS `letter-spacing` in px, added after every character. */
  readonly letterSpacing: number;
}

export const CARD_TEXT: TextStyle = { px: CARD_FONT_PX, letterSpacing: 0 };

/** Characters the Compact font lacks (they would fall back to another font with other metrics). */
export function missingGlyphs(text: string): string[] {
  return [...new Set([...text].filter((ch) => COMPACT_ADVANCE_FONT_PX[ch.toUpperCase()] === undefined))];
}

/** Rendered width in CSS px. */
export function textWidthPx(text: string, style: TextStyle = CARD_TEXT): number {
  let w = 0;
  for (const ch of text) {
    const adv = COMPACT_ADVANCE_FONT_PX[ch.toUpperCase()];
    if (adv === undefined) throw new Error(`Sharker Pixel Compact has no glyph for ${JSON.stringify(ch)} in ${JSON.stringify(text)}`);
    w += adv * style.px + style.letterSpacing;
  }
  return w;
}

// UAX #14: a space is no break opportunity before closing punctuation / infix separators (LB13) or after an opener
// (LB14). Chromium also breaks after hyphens and around dashes; this model never does, so it can only predict
// more lines than the browser, never fewer.
const NO_BREAK_BEFORE = new Set([...')]}!?,.:;/%']);
const NO_BREAK_AFTER = new Set([...'([{']);

export interface WrapResult {
  readonly lines: readonly string[];
  /** Widest single unbreakable run, in px (a run wider than the line overflows instead of wrapping). */
  readonly widestRunPx: number;
}

/** Greedy line breaking at spaces, as Chromium does for `white-space: normal` (trailing spaces hang). */
export function wrapText(text: string, lineWidthPx: number, style: TextStyle = CARD_TEXT): WrapResult {
  // Unbreakable runs: split at spaces that are real break opportunities.
  const words = text.split(' ');
  const runs: string[] = [];
  for (const word of words) {
    const prev = runs.length > 0 ? runs[runs.length - 1]! : null;
    const glue = prev !== null && (word === '' || NO_BREAK_BEFORE.has(word[0]!) || NO_BREAK_AFTER.has(prev[prev.length - 1]!));
    if (glue) runs[runs.length - 1] = `${prev} ${word}`;
    else runs.push(word);
  }
  const lines: string[] = [];
  let current = '';
  let widestRunPx = 0;
  for (const run of runs) {
    widestRunPx = Math.max(widestRunPx, textWidthPx(run, style));
    const candidate = current === '' ? run : `${current} ${run}`;
    if (current !== '' && textWidthPx(candidate, style) > lineWidthPx) {
      lines.push(current);
      current = run;
    } else {
      current = candidate;
    }
  }
  if (current !== '') lines.push(current);
  return { lines, widestRunPx };
}

/** True when `text` fits `maxLines` lines of `slotPx` with `FIT_MARGIN_PX` kept free on each line. */
export function fitsLines(text: string, slotPx: number, maxLines: number, style: TextStyle = CARD_TEXT): boolean {
  const width = slotPx - FIT_MARGIN_PX;
  const r = wrapText(text, width, style);
  return r.lines.length <= maxLines && r.widestRunPx <= width;
}

export interface BlockSlot {
  /** Content-box width (px). */
  readonly px: number;
  /** Visible lines (line-clamp, or the fixed-height card cutting earlier). */
  readonly lines: number;
}

/**
 * Slot geometry at 1280×720, `--px` = 2, measured in Chromium by tests/e2e/refitTextFit.spec.ts (3-card offers, the
 * narrowest layout; 2-card Threat 5 offers are wider). Update these numbers from that spec's `refit-text-slots-*.json`
 * attachment whenever the Refit Bay layout changes.
 */
export const REFIT_TEXT_SLOTS = {
  solo: {
    /** Overhaul / Module card title line (`title · subtitle` for Overhauls), single line. */
    titlePx: 288,
    /** Overhaul top row (family badge, pips, rank, CAPSTONE, primitive), single line. */
    topPx: 288,
    /** Overhaul and Module summary. */
    summary: { px: 224, lines: 4 } as BlockSlot,
    /** `REPLACES <ACTIVE>` line on an Active Module card. */
    replacesPx: 224,
    /** SWAP header incoming Module name (one line in solo). */
    swapIncoming: { px: 480, lines: 1 } as BlockSlot,
    /** SWAP bay tile Module name (16 px text in a 14 px line, 2 lines). */
    bayName: { px: 292, lines: 2 } as BlockSlot,
  },
  coop: {
    titlePx: 476,
    /** Module title beside the 200 px stat column (shown when the Module changes a listed stat). */
    titleWithStatsPx: 266,
    topPx: 540,
    summary: { px: 476, lines: 2 } as BlockSlot,
    summaryWithStats: { px: 266, lines: 2 } as BlockSlot,
    replacesPx: 476,
    /** SWAP header incoming name: `192 px − category badge text`, 2 lines. */
    swapIncomingBasePx: 192,
    swapIncomingLines: 2,
    bayName: { px: 168, lines: 2 } as BlockSlot,
  },
} as const;

/** Base `letter-spacing` the v8 cabinet keeps on the top-row rank (0.08em) and primitive (0.1em) labels. */
const RANK_TEXT: TextStyle = { px: CARD_FONT_PX, letterSpacing: 1.28 };
const PRIMITIVE_TEXT: TextStyle = { px: CARD_FONT_PX, letterSpacing: 1.6 };

/**
 * Natural width of an Overhaul card's top row: family badge (6 px padding each side), three 10 px pips 3 px apart,
 * `RANK <n>`, the CAPSTONE badge and the primitive label, separated by the row gap (6 px solo, 8 px 2P). Solo
 * Capstones hide `RANK III` (the pips and badge carry it). Matches Chromium to 0.1 px.
 */
export function overhaulTopRowPx(
  mode: 'solo' | 'coop',
  card: { readonly familyBadge: string; readonly rankNumeral: string; readonly isCapstone: boolean; readonly primitiveLabel: string },
): number {
  const items = [12 + textWidthPx(card.familyBadge), 36];
  if (!(mode === 'solo' && card.isCapstone)) items.push(textWidthPx(`RANK ${card.rankNumeral}`, RANK_TEXT));
  if (card.isCapstone) items.push(12 + textWidthPx('CAPSTONE'));
  items.push(textWidthPx(card.primitiveLabel, PRIMITIVE_TEXT));
  const gap = mode === 'solo' ? 6 : 8;
  return items.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
}

/**
 * `REPLACES <NAME>` renders in 11 px Compact with 0.08em letter-spacing. At 11 px Chromium snaps the 1.375 px font
 * pixel to whole-pixel advances, so the exact model below over-predicts by about 8 % (safe).
 */
export const REPLACES_TEXT: TextStyle = { px: 11 / 8, letterSpacing: 0.88 };

/** Overhaul subtitle (` · subtitle`) keeps the base 0.02em letter-spacing. */
export const SUBTITLE_TEXT: TextStyle = { px: CARD_FONT_PX, letterSpacing: 0.32 };
