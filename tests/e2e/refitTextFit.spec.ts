// Fire Sharker — Refit Bay card text fit (owner playtest: cards cut text with "…").
//
// Opens the real Refit Bay at the 1280×720 contract resolution (`--px` = 2) in solo and 2P, then feeds every
// Overhaul (`WEAPON_UPGRADES`) and every Module (`SYSTEM_MODULES`) through the live overlay by rewriting the
// paused world's `refitOffer` (the controller re-publishes the HUD snapshot on a rejected draft command). Each
// rendered text slot must fit without an ellipsis or a clamped / clipped line:
//   - single-line slots (card title line, card top row, REPLACES line, SWAP header row): text width <= slot width and
//     the line sits inside the fixed-height card
//   - wrapped slots (card summary, SWAP header name, SWAP bay tile name): rendered lines <= the lines the slot can show
//     (line-clamp, or the card edge if it cuts earlier), probed in place with a long string
// The measured slot geometry is attached as `refit-text-slots-<mode>.json` (`REFIT_TEXT_DUMP=<dir>` also writes it and
// bay screenshots there). The fast Vitest guard (`tests/content/refitCardText.test.ts`) replays every card against
// these limits with the pixel font's glyph advances (`REFIT_TEXT_SLOTS` in tests/content/refitCardTextFit.ts).
import { writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { WEAPON_UPGRADES, type WeaponUpgradeId } from '../../src/content/weaponUpgrades';
import { SYSTEM_MODULE_ORDER, MAX_SYSTEM_MODULES, type SystemModuleId } from '../../src/content/systemModules';

const VIEWPORT = { width: 1280, height: 720 } as const;
const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const S1_BOSS_SEGMENT_INDEX = 7;

type Mode = 'solo' | 'coop';

interface LineSlot {
  readonly slot: string;
  readonly id: string;
  /** Layout context (Module stat rows / REPLACES line, SWAP category badge). */
  readonly ctx: string;
  readonly text: string;
  /** Computed font (weight size/line-height family letter-spacing). */
  readonly font: string;
  /** Rendered text width (px, from a Range over the slot's contents). */
  readonly contentPx: number;
  readonly scrollPx: number;
  /** Slot width (px). */
  readonly slotPx: number;
  /** How far the slot's box reaches below its clipping ancestors' content box (> 0 = cut). */
  readonly belowPx: number;
}

interface BlockSlot {
  readonly slot: string;
  readonly id: string;
  readonly ctx: string;
  readonly text: string;
  readonly slotPx: number;
  readonly lines: number;
  /** Lines the slot can show: min(line-clamp, lines inside every clipping ancestor). */
  readonly maxLines: number;
  readonly clamped: boolean;
}

interface Measured {
  readonly lines: LineSlot[];
  readonly blocks: BlockSlot[];
}

/** Groups of `size`; the last group is topped up from the start so every offer renders the full-width layout. */
function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    const group = items.slice(i, i + size);
    for (const extra of items) if (group.length < size && !group.includes(extra)) group.push(extra);
    out.push(group);
  }
  return out;
}

async function openBay(page: Page, mode: Mode): Promise<void> {
  await page.setViewportSize(VIEWPORT);
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await expect(page.getByTestId('flight-deck')).toBeVisible();
  await page.evaluate(
    ({ m, seg }) => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: m,
        weapon: 'wpn_flame',
        ...(m === 'coop' ? { p2Weapon: 'wpn_beam' as const } : {}),
        startWeaponLevel: 3,
        seed: 0x7e47,
        segmentIndex: seg,
        maxSectorIndex: 1,
      });
    },
    { m: mode, seg: S1_BOSS_SEGMENT_INDEX },
  );
  await page.waitForSelector(COMBAT_CANVAS, { timeout: 15_000 });
  await page.waitForFunction(
    () => {
      const w = window.__FIRE_SHARKER__?.getWorld();
      return Boolean(w && w.boss.active && w.boss.bossId === 'boss_s1_colossus');
    },
    undefined,
    { timeout: 20_000 },
  );
  await page.evaluate(() => {
    const w = window.__FIRE_SHARKER__!.getWorld()!;
    for (const p of w.players) if (p.active) p.iFrames = 20_000;
    const cores = new Set<number>([w.boss.coreUid, ...w.boss.coreUids]);
    for (const slot of w.pools.enemies) if (slot.active && cores.has(slot.uid)) slot.hpSub = 0;
  });
  const bay = page.getByTestId('refit-bay');
  await expect(bay).toBeVisible({ timeout: 25_000 });
  await expect(bay).toHaveAttribute('data-mode', mode);
  await page.evaluate(() => document.fonts.ready);
  const font = await bay.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font, 'Refit Bay renders in the cabinet pixel font').toContain('Sharker Pixel Compact');
}

/** Rewrites every active pilot's offer and forces a HUD re-publish (a rejected draft command pushes a snapshot). */
async function inject(
  page: Page,
  spec: { readonly overhauls?: readonly string[]; readonly mods?: readonly string[]; readonly held?: readonly string[]; readonly swap?: string },
): Promise<void> {
  await page.evaluate((s) => {
    const api = window.__FIRE_SHARKER__!;
    const w = api.getWorld()!;
    w.players.forEach((p, i) => {
      if (!p.active) return;
      const st = w.refitOffer.pilots[i]!;
      st.slotQueue = [s.overhauls ? 'overhaul' : 'module'] as typeof st.slotQueue;
      st.slotIndex = 0;
      st.overhaulOptions = [...(s.overhauls ?? [])] as typeof st.overhaulOptions;
      st.moduleOptions = [...(s.mods ?? [])] as typeof st.moduleOptions;
      st.pendingSwapModuleId = (s.swap ?? null) as typeof st.pendingSwapModuleId;
      p.modules = [...(s.held ?? [])] as typeof p.modules;
      p.moduleRerollsRemaining = 0;
    });
    // Rejected on purpose: `swap_0` outside a SWAP / `reroll` inside one. Zero mutation, fresh snapshot.
    api.dispatchDraftAction(0, (s.swap ? 'reroll' : 'swap_0') as never);
  }, spec);
  const expected = spec.swap ? [spec.swap, ...(spec.held ?? [])] : [...(spec.overhauls ?? spec.mods ?? [])];
  await page.waitForFunction(
    (ids) => {
      const pane = document.querySelector('[data-testid="refit-pane-p1"]');
      if (!pane) return false;
      const got = [...pane.querySelectorAll<HTMLElement>('img[data-icon-id]')].map((el) => el.dataset.iconId);
      return got.length === ids.length && got.every((id, i) => id === ids[i]);
    },
    expected,
    { timeout: 5_000 },
  );
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/**
 * Measures every text slot inside P1's pane (2P panes are identical in width). Each slot's capacity is probed in
 * place: its text node is briefly swapped for a long probe string (same node, so React keeps ownership), which
 * stretches every shrink-wrapped ancestor to its real limit; the clamp and the nearest clipping ancestors then
 * give the visible lines / width. The original text is restored before the next frame.
 */
async function measure(page: Page, mode: Mode): Promise<Measured> {
  return page.evaluate((m) => {
    const PROBE = 'MMMM WWWW '.repeat(40);
    const lines: LineSlot[] = [];
    const blocks: BlockSlot[] = [];
    const pane = document.querySelector<HTMLElement>('[data-testid="refit-pane-p1"]')!;
    const textOf = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const withProbe = <T,>(el: HTMLElement, read: () => T): T => {
      const node = [...el.childNodes].find((n): n is Text => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (!node) return read();
      const before = node.data;
      node.data = PROBE;
      try {
        return read();
      } finally {
        node.data = before;
      }
    };
    const contentWidth = (el: HTMLElement): number => {
      if (getComputedStyle(el).display === 'flex') {
        // Flex row (card top row): natural width = visible items + gaps (the primitive label floats right).
        const items = [...el.children].filter((c) => getComputedStyle(c).display !== 'none');
        const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
        return items.reduce((sum, c) => sum + c.getBoundingClientRect().width, 0) + gap * Math.max(0, items.length - 1);
      }
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().width;
    };
    /** Bottom of the visible region: the slot's own box, cut by every clipping ancestor's content box up to `stop`. */
    const clipBottom = (el: HTMLElement, stop: HTMLElement, self = true): number => {
      let bottom = self ? el.getBoundingClientRect().top + el.clientHeight : Infinity;
      for (let a: HTMLElement | null = el.parentElement; a && a !== stop.parentElement; a = a.parentElement) {
        const acs = getComputedStyle(a);
        if (acs.overflowY === 'visible') continue;
        const r = a.getBoundingClientRect();
        bottom = Math.min(bottom, r.bottom - parseFloat(acs.borderBottomWidth) - parseFloat(acs.paddingBottom));
      }
      return bottom;
    };
    const visibleLines = (el: HTMLElement, stop: HTMLElement): number =>
      Math.floor((clipBottom(el, stop) - el.getBoundingClientRect().top + 0.5) / parseFloat(getComputedStyle(el).lineHeight));
    const line = (slot: string, id: string, el: HTMLElement | null, probe = false, ctx = ''): void => {
      if (!el) return;
      const contentPx = contentWidth(el);
      const slotPx = probe ? withProbe(el, () => el.clientWidth) : el.clientWidth;
      // Vertically clipped by a fixed-height ancestor (e.g. a REPLACES line pushed under the card edge)?
      const stop = el.closest<HTMLElement>('.fs-rb-card, .fs-rb-swap')!;
      const belowPx = el.getBoundingClientRect().bottom - clipBottom(el, stop, false);
      const cs = getComputedStyle(el);
      const font = `${cs.fontWeight} ${cs.fontSize}/${cs.lineHeight} ${cs.fontFamily.split(',')[0]} ls=${cs.letterSpacing}`;
      lines.push({ slot: `${m}.${slot}`, id, ctx, text: textOf(el), font, contentPx, scrollPx: el.scrollWidth, slotPx, belowPx });
    };
    const block = (slot: string, id: string, el: HTMLElement | null, stop: HTMLElement, ctx = ''): void => {
      if (!el) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
      const [slotPx, maxLines] = withProbe(el, () => [el.clientWidth, visibleLines(el, stop)] as const);
      blocks.push({
        slot: `${m}.${slot}`,
        id,
        ctx,
        text: textOf(el),
        slotPx,
        lines: tops.size,
        maxLines,
        clamped: el.scrollHeight > el.clientHeight + 1,
      });
    };
    for (const card of pane.querySelectorAll<HTMLElement>('.fs-rb-card')) {
      const id = card.querySelector<HTMLElement>('img[data-icon-id]')!.dataset.iconId!;
      const kind = card.classList.contains('is-overhaul') ? 'overhaul' : 'module';
      const stats = card.querySelectorAll('.fs-rb-stats .fs-statbar').length;
      const replaces = card.querySelector('.fs-rb-card-replaces') !== null;
      const ctx = kind === 'module' ? `stats=${stats} replaces=${replaces}` : '';
      line(`${kind}.top`, id, card.querySelector('.fs-rb-card-top'), false, ctx);
      line(`${kind}.title`, id, card.querySelector('.fs-rb-card-title'), false, ctx);
      line(`${kind}.replaces`, id, card.querySelector('.fs-rb-card-replaces'), false, ctx);
      block(`${kind}.summary`, id, card.querySelector('.fs-rb-card-sum'), card, ctx);
    }
    const swap = pane.querySelector<HTMLElement>('.fs-rb-swap');
    if (swap) {
      const inId = swap.querySelector<HTMLElement>('.fs-rb-swap-in img[data-icon-id]')!.dataset.iconId!;
      const cat = textOf(swap.querySelector('.fs-rb-swap-in .fs-rb-badge')!);
      line('swap.incoming', inId, swap.querySelector('.fs-rb-swap-name'), true, `badge=${cat}`);
      block('swap.incomingName', inId, swap.querySelector('.fs-rb-swap-name'), swap, `badge=${cat}`);
      line('swap.incomingRow', inId, swap.querySelector('.fs-rb-swap-in'));
      for (const bay of swap.querySelectorAll<HTMLElement>('.fs-rb-bay')) {
        const id = bay.querySelector<HTMLElement>('img[data-icon-id]')?.dataset.iconId ?? 'EMPTY';
        block('swap.bayName', id, bay.querySelector('.fs-rb-bay-name'), bay);
        line('swap.bayLoss', id, bay.querySelector('.fs-rb-bay-loss'));
      }
    }
    return { lines, blocks };
  }, mode);
}

const OVERHAUL_IDS = Object.keys(WEAPON_UPGRADES) as WeaponUpgradeId[];
const ACTIVE_IDS: readonly SystemModuleId[] = SYSTEM_MODULE_ORDER.filter((id) => id.startsWith('sys_active_'));

for (const mode of ['solo', 'coop'] as const) {
  test(`refit text fit (${mode}): every Overhaul and Module card fits its Refit Bay slots at 1280×720`, async ({ page }, info) => {
    test.setTimeout(180_000);
    await openBay(page, mode);
    const all: Measured = { lines: [], blocks: [] };
    const add = (r: Measured): void => {
      all.lines.push(...r.lines);
      all.blocks.push(...r.blocks);
    };
    const dump = process.env.REFIT_TEXT_DUMP;
    const snap = async (name: string): Promise<void> => {
      if (dump) await page.getByTestId('refit-bay').screenshot({ path: `${dump}/${name}.png` });
    };

    for (const ids of chunk(OVERHAUL_IDS, 3)) {
      await inject(page, { overhauls: ids });
      add(await measure(page, mode));
      await snap(`bay-${mode}-${ids[0]}`);
    }
    // Held Active → every Active card shows its REPLACES line (the tallest Module card).
    for (const ids of chunk(SYSTEM_MODULE_ORDER, 3)) {
      const held = [ACTIVE_IDS.find((id) => !ids.includes(id))!];
      await inject(page, { mods: ids, held });
      add(await measure(page, mode));
      await snap(`bay-${mode}-${ids[0]}`);
    }
    // SWAP drawer: every module in a full bay grid, then every module as the incoming card.
    for (const held of chunk(SYSTEM_MODULE_ORDER, MAX_SYSTEM_MODULES)) {
      const incoming = SYSTEM_MODULE_ORDER.find((id) => !held.includes(id))!;
      await inject(page, { mods: [incoming], held, swap: incoming });
      add(await measure(page, mode));
    }
    for (const id of SYSTEM_MODULE_ORDER) {
      const held = SYSTEM_MODULE_ORDER.filter((other) => other !== id).slice(0, MAX_SYSTEM_MODULES);
      await inject(page, { mods: [id], held, swap: id });
      add(await measure(page, mode));
      if (id === ACTIVE_IDS[0]) await snap(`swap-${mode}`);
    }

    const report = JSON.stringify(all, null, 2);
    await info.attach(`refit-text-slots-${mode}.json`, { body: report, contentType: 'application/json' });
    // Raw slot measurements: the calibration input for `REFIT_TEXT_SLOTS`.
    if (dump) writeFileSync(`${dump}/refit-text-slots-${mode}.json`, report);

    const overflowLines = all.lines
      .filter((l) => l.contentPx > l.slotPx + 0.5 || l.scrollPx > l.slotPx || l.belowPx > 0.5)
      .map((l) => `${l.slot} ${l.id}: ${l.belowPx > 0.5 ? `cut ${l.belowPx.toFixed(1)} px below the card` : `${l.contentPx.toFixed(1)} > ${l.slotPx} px`} "${l.text}"`);
    const overflowBlocks = all.blocks
      .filter((b) => b.clamped || b.lines > b.maxLines)
      .map((b) => `${b.slot} ${b.id}: ${b.lines} lines > ${b.maxLines} (${b.slotPx} px) "${b.text}"`);
    expect([...overflowLines, ...overflowBlocks], `${mode}: Refit Bay text cut by ellipsis / clamp / clip`).toEqual([]);
    // Coverage: every card id was rendered in a title and a summary slot.
    const seen = new Set(all.blocks.filter((b) => b.slot.endsWith('.summary')).map((b) => b.id));
    for (const id of [...OVERHAUL_IDS, ...SYSTEM_MODULE_ORDER]) expect(seen.has(id), `${mode}: ${id} rendered`).toBe(true);
  });
}
