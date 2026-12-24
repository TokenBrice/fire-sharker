// Fire Sharker — Refit Bay Iron Bastion (`wpn_flame`) card copy & slot fit regression tests.
import { describe, expect, it } from 'vitest';
import { WEAPON_UPGRADES_BY_WEAPON } from '@content/weaponUpgrades';
import { overhaulCardView } from '@ui/overlays/refitModel';
import {
  FIT_MARGIN_PX,
  REFIT_TEXT_SLOTS as SLOTS,
  SUBTITLE_TEXT,
  fitsLines,
  missingGlyphs,
  overhaulTopRowPx,
  textWidthPx,
  wrapText,
} from '../content/refitCardTextFit';

const FLAME_CARDS = WEAPON_UPGRADES_BY_WEAPON.wpn_flame;
const STALE_TORCH_WORDS = /\b(?:reach|heat|slag|thermal|fireballs?|ignites?)\b/i;

describe('Refit Bay Iron Bastion (wpn_flame) card copy & 4-line solo budget', () => {
  it('fits every wpn_flame Overhaul card inside solo (4-line) and 2P Refit slots with committed glyphs', () => {
    const issues: string[] = [];
    for (const id of FLAME_CARDS) {
      const card = overhaulCardView(id);
      const texts = [card.title, card.subtitle, card.summary, card.familyBadge, ...(card.nextRank ? [card.nextRank] : [])];
      const missing = [...new Set(texts.flatMap(missingGlyphs))];
      if (missing.length > 0) {
        issues.push(`${id}: missing glyphs ${missing.join(' ')}`);
        continue;
      }
      const titlePx = textWidthPx(card.title) + textWidthPx(` · ${card.subtitle}`, SUBTITLE_TEXT);
      if (titlePx + FIT_MARGIN_PX > SLOTS.solo.titlePx) {
        issues.push(`${id} solo title overflow: ${titlePx.toFixed(1)} px`);
      }
      if (titlePx + FIT_MARGIN_PX > SLOTS.coop.titlePx) {
        issues.push(`${id} 2P title overflow: ${titlePx.toFixed(1)} px`);
      }
      if (!fitsLines(card.summary, SLOTS.solo.summary.px, SLOTS.solo.summary.lines)) {
        const w = wrapText(card.summary, SLOTS.solo.summary.px - FIT_MARGIN_PX);
        issues.push(`${id} solo summary: ${w.lines.length} lines > ${SLOTS.solo.summary.lines} (${JSON.stringify(w.lines)})`);
      }
      if (!fitsLines(card.summary, SLOTS.coop.summary.px, SLOTS.coop.summary.lines)) {
        const w = wrapText(card.summary, SLOTS.coop.summary.px - FIT_MARGIN_PX);
        issues.push(`${id} 2P summary: ${w.lines.length} lines > ${SLOTS.coop.summary.lines} (${JSON.stringify(w.lines)})`);
      }
      if (overhaulTopRowPx('solo', card) + FIT_MARGIN_PX > SLOTS.solo.topPx) {
        issues.push(`${id} solo top row overflow`);
      }
      if (overhaulTopRowPx('coop', card) + FIT_MARGIN_PX > SLOTS.coop.topPx) {
        issues.push(`${id} 2P top row overflow`);
      }
    }
    expect(FLAME_CARDS).toHaveLength(9);
    expect(issues).toEqual([]);
  });

  it('rejects stale Torch terminology (reach, heat, slag, thermal, fireball, ignite) in all 9 wu_flame_* Refit card views', () => {
    const violations: string[] = [];
    for (const id of FLAME_CARDS) {
      const card = overhaulCardView(id);
      const fields: readonly (readonly [string, string | null])[] = [
        ['title', card.title],
        ['subtitle', card.subtitle],
        ['summary', card.summary],
        ['nextRank', card.nextRank],
      ];
      for (const [field, value] of fields) {
        if (value === null) continue;
        const match = value.match(STALE_TORCH_WORDS);
        if (match !== null) {
          violations.push(`${id}.${field} contains stale word "${match[0]}" in "${value}"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
