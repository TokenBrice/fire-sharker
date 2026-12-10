// Fire Sharker — Refit Bay card text limits (fast guard, no browser).
//
// Every Overhaul (`WEAPON_UPGRADES`) and every Module (`SYSTEM_MODULES`) must show its full text in the Refit Bay at
// 1280×720 in BOTH solo and 2P: no "…", no clamped summary line, nothing pushed under the card edge. The cabinet font
// is a pixel font, so the limits are pixel widths: `refitCardTextFit.ts` sums the committed glyph advances and wraps
// summaries the way Chromium does, against slot sizes measured by tests/e2e/refitTextFit.spec.ts, keeping about one
// glyph (8 px) free on every line. Limits and character budgets: docs/plans/overhauls-v3.md §3 "Card text limits".
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WEAPON_UPGRADES, WEAPON_UPGRADE_WEAPON_ORDER, type WeaponUpgradeId } from '@content/weaponUpgrades';
import { SYSTEM_MODULE_ORDER, SYSTEM_MODULES, isActiveModule, type SystemModuleId } from '@content/systemModules';
import {
  MODULE_CATEGORY_LABEL,
  moduleCardView,
  overhaulCardView,
  previewPilotStats,
  type RefitPilotInput,
} from '@ui/overlays/refitModel';
import {
  COMPACT_ADVANCE_FONT_PX,
  FIT_MARGIN_PX,
  REFIT_TEXT_SLOTS as SLOTS,
  REPLACES_TEXT,
  SUBTITLE_TEXT,
  fitsLines,
  missingGlyphs,
  overhaulTopRowPx,
  textWidthPx,
  wrapText,
  type BlockSlot,
  type TextStyle,
} from './refitCardTextFit';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function lineIssue(label: string, widthPx: number, slotPx: number): string | null {
  return widthPx + FIT_MARGIN_PX <= slotPx ? null : `${label}: ${widthPx.toFixed(1)} px + ${FIT_MARGIN_PX} px margin > ${slotPx} px`;
}

function blockIssue(label: string, text: string, slot: BlockSlot, style?: TextStyle): string | null {
  if (fitsLines(text, slot.px, slot.lines, style)) return null;
  const r = wrapText(text, slot.px - FIT_MARGIN_PX, style);
  return `${label}: ${r.lines.length} lines > ${slot.lines} at ${slot.px} px (wraps as ${JSON.stringify(r.lines)})`;
}

function glyphIssue(id: string, texts: readonly string[]): string | null {
  const missing = [...new Set(texts.flatMap(missingGlyphs))];
  return missing.length === 0 ? null : `${id}: no Sharker Pixel Compact glyph for ${missing.map((c) => JSON.stringify(c)).join(' ')}`;
}

/** Fresh pilot (no Modules) per plane: the largest stat-row set a Module card can show. */
function freshPilot(weaponId: (typeof WEAPON_UPGRADE_WEAPON_ORDER)[number]): RefitPilotInput {
  return {
    weaponId,
    upgradeMask: 0,
    modules: [],
    moduleMask: 0,
    moduleRerollsRemaining: 0,
    status: 'Alive',
    combatStats: previewPilotStats(weaponId, []),
  };
}

/** A 2P Module card narrows its title and summary when the 200 px stat column shows (any plane). */
function hasStatColumn(id: SystemModuleId): boolean {
  return WEAPON_UPGRADE_WEAPON_ORDER.some((w) => moduleCardView(id, freshPilot(w)).stats.length > 0);
}

describe('Refit Bay card text fits its slots at 1280×720 (solo and 2P)', () => {
  it('glyph advance table matches the Compact font source (tools/uiart/build_pixel_font.py)', () => {
    const src = readFileSync(path.join(ROOT, 'tools/uiart/build_pixel_font.py'), 'utf8');
    const body = src.slice(src.indexOf('COMPACT_4X5 = {'), src.indexOf('\n}', src.indexOf('COMPACT_4X5 = {')));
    const fromSource: Record<string, number> = { ' ': 2 };
    for (const m of body.matchAll(/^\s*(?:'((?:\\u[0-9a-fA-F]{4})|\\\\|.)'|"(.)")\s*:\s*'([.#|]+)'/gm)) {
      const raw = m[1] ?? m[2]!;
      const ch = raw.startsWith('\\u') ? String.fromCharCode(parseInt(raw.slice(2), 16)) : raw === '\\\\' ? '\\' : raw;
      // Proportional advance: widest row + 1 px of spacing (build_font(proportional=True)).
      fromSource[ch] = Math.max(...m[3]!.split('|').map((row) => row.length)) + 1;
    }
    expect(Object.keys(fromSource).length).toBeGreaterThan(90);
    const table = Object.fromEntries(Object.entries(COMPACT_ADVANCE_FONT_PX).filter(([ch]) => ch !== ' '));
    expect(table).toEqual(fromSource);
  });

  it('every Overhaul card: title line, summary and top row', () => {
    const issues: string[] = [];
    for (const id of Object.keys(WEAPON_UPGRADES) as WeaponUpgradeId[]) {
      const card = overhaulCardView(id);
      const glyphs = glyphIssue(id, [card.title, card.subtitle, card.summary, card.familyBadge]);
      if (glyphs !== null) {
        issues.push(glyphs);
        continue;
      }
      const titlePx = textWidthPx(card.title) + textWidthPx(` · ${card.subtitle}`, SUBTITLE_TEXT);
      issues.push(
        ...[
          lineIssue(`${id} solo title "${card.title} · ${card.subtitle}"`, titlePx, SLOTS.solo.titlePx),
          lineIssue(`${id} 2P title "${card.title} · ${card.subtitle}"`, titlePx, SLOTS.coop.titlePx),
          blockIssue(`${id} solo summary`, card.summary, SLOTS.solo.summary),
          blockIssue(`${id} 2P summary`, card.summary, SLOTS.coop.summary),
          lineIssue(`${id} solo top row (family "${card.familyBadge}")`, overhaulTopRowPx('solo', card), SLOTS.solo.topPx),
          lineIssue(`${id} 2P top row (family "${card.familyBadge}")`, overhaulTopRowPx('coop', card), SLOTS.coop.topPx),
        ].filter((x): x is string => x !== null),
      );
    }
    expect(issues, 'Overhaul card text that the Refit Bay would cut — shorten it (limits: docs/plans/overhauls-v3.md §3)').toEqual([]);
  });

  it('every Module card: name, summary, REPLACES line and SWAP drawer names', () => {
    const issues: string[] = [];
    for (const id of SYSTEM_MODULE_ORDER) {
      const def = SYSTEM_MODULES[id];
      const glyphs = glyphIssue(id, [def.name, def.summary]);
      if (glyphs !== null) {
        issues.push(glyphs);
        continue;
      }
      const stats = hasStatColumn(id);
      const namePx = textWidthPx(def.name);
      const badge = MODULE_CATEGORY_LABEL[def.category];
      const swapSlot: BlockSlot = { px: SLOTS.coop.swapIncomingBasePx - textWidthPx(badge), lines: SLOTS.coop.swapIncomingLines };
      issues.push(
        ...[
          lineIssue(`${id} solo name "${def.name}"`, namePx, SLOTS.solo.titlePx),
          lineIssue(`${id} 2P name "${def.name}"`, namePx, stats ? SLOTS.coop.titleWithStatsPx : SLOTS.coop.titlePx),
          blockIssue(`${id} solo summary`, def.summary, SLOTS.solo.summary),
          blockIssue(`${id} 2P summary${stats ? ' (beside stat column)' : ''}`, def.summary, stats ? SLOTS.coop.summaryWithStats : SLOTS.coop.summary),
          blockIssue(`${id} solo SWAP header name`, def.name, SLOTS.solo.swapIncoming),
          blockIssue(`${id} 2P SWAP header name (${badge} badge)`, def.name, swapSlot),
          blockIssue(`${id} solo SWAP bay name`, def.name, SLOTS.solo.bayName),
          blockIssue(`${id} 2P SWAP bay name`, def.name, SLOTS.coop.bayName),
          // An Active card names the Active it replaces: this Module's name shows on every other Active card.
          ...(isActiveModule(id)
            ? [
                lineIssue(`${id} solo REPLACES line`, textWidthPx(`REPLACES ${def.name.toUpperCase()}`, REPLACES_TEXT), SLOTS.solo.replacesPx),
                lineIssue(`${id} 2P REPLACES line`, textWidthPx(`REPLACES ${def.name.toUpperCase()}`, REPLACES_TEXT), SLOTS.coop.replacesPx),
              ]
            : []),
        ].filter((x): x is string => x !== null),
      );
    }
    expect(issues, 'Module text that the Refit Bay would cut — shorten it (limits: docs/plans/overhauls-v3.md §3)').toEqual([]);
  });

  it('the model never under-measures: wrapping only at spaces, unknown glyphs rejected', () => {
    // One 224 px solo summary line holds 27 "E" (8 px each) = 216 px; the 28th wraps.
    expect(wrapText('E'.repeat(27), 216).lines).toHaveLength(1);
    expect(wrapText(`${'E'.repeat(13)} ${'E'.repeat(13)}`, 211).lines).toHaveLength(2);
    // A "/" or "," never starts a line (UAX #14 LB13) and "(" never ends one (LB14).
    expect(wrapText('AAAA / BBBB', 40).lines).toEqual(['AAAA /', 'BBBB']);
    expect(wrapText('AAAA ( BBBB', 40).lines).toEqual(['AAAA', '( BBBB']);
    expect(missingGlyphs('Grazes pay 2× — ≤ 200 HP · 3 s → 2 s')).toEqual([]);
    expect(missingGlyphs('ü')).toEqual(['ü']);
    expect(() => textWidthPx('ü')).toThrow(/no glyph/);
  });
});
