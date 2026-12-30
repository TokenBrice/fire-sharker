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
import { expect, type Page } from '@playwright/test';
import { strictTest as test } from './helpers';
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

async function openBay(page: Page, mode: Mode, viewport: { width: number; height: number } = VIEWPORT): Promise<void> {
  await page.setViewportSize(viewport);
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await expect(page.getByTestId('flight-deck')).toBeVisible();
  await page.evaluate(
    ({ m, seg }) => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: m,
        weapon: 'wpn_spread',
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
    w.refitOffer.deferredCrateCount = 1;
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
      p.shieldCharges = p.modules.includes('sys_hull_heavy_plating') ? 2 : 1;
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
      line(`${kind}.next`, id, card.querySelector('.fs-rb-next'), false, ctx);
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

const TOUCH_SIZES = [
  { width: 344, height: 720 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 780, height: 360 },
  { width: 840, height: 740 },
] as const;

// Measure the actual content, including icons. Only the bay can scroll vertically. A tall
// summary inside a 2 px flex row can pass both a button visibility check and a line count.
async function checkTouchFit(page: Page) {
  const problems = await page.getByTestId('refit-bay').evaluate(async (bay) => {
    const issues: string[] = [];
    const rect = bay.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > innerHeight || rect.left < 0 || rect.right > innerWidth ||
        bay.scrollWidth > bay.clientWidth + 1 || document.documentElement.scrollHeight > innerHeight) {
      issues.push(`Bay ${rect.width}×${rect.height} at ${rect.x},${rect.y} with ${bay.scrollWidth - bay.clientWidth}px overflow`);
    }
    const icons = [...bay.querySelectorAll<HTMLImageElement>('img[data-icon-id]')];
    await Promise.all(icons.map((img) => img.decode()));
    const slots = bay.querySelectorAll<HTMLElement>([
      'img[data-icon-id]', '.fs-rb-card-title', '.fs-rb-card-sum', '.fs-rb-card-replaces', '.fs-rb-next',
      '.fs-rb-badge', '.fs-rb-pair-warning', '.fs-rb-swap-name', '.fs-rb-swap-hint', '.fs-rb-swap-warn',
      '.fs-rb-bay-name', '.fs-rb-bay-loss', '.fs-rb-bay-warn', '.fs-rb-swap-btn', '.fs-rb-reroll',
      '.fs-statbar-label', '.fs-statbar-value',
    ].join(','));
    for (const el of slots) {
      const r = el.getBoundingClientRect();
      const name = el.dataset.iconId ?? el.textContent;
      if (r.width < 1 || r.height < 1 || el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
        issues.push(`${name} missing or truncated in ${el.className}`);
      }
      if (r.left < rect.left || r.right > rect.right || r.top < rect.top - bay.scrollTop ||
          r.bottom > rect.top + bay.scrollHeight - bay.scrollTop + bay.clientTop) {
        issues.push(`${name} outside the scrollable area`);
      }
      for (let a = el.parentElement; a && a !== bay; a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.display === 'contents') continue; // No box to clip descendants.
        const bounds = a.getBoundingClientRect();
        const clippedX = style.overflowX !== 'visible' && (r.left < bounds.left - 1 || r.right > bounds.right + 1);
        const clippedY = style.overflowY !== 'visible' && (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1);
        if (clippedX || clippedY) issues.push(`${name} clipped by ${a.className}`);
      }
      const button = el.closest('button');
      if (button) {
        const b = button.getBoundingClientRect();
        if (r.top < b.top || r.bottom > b.bottom || r.left < b.left || r.right > b.right) issues.push(`${name} outside button`);
      }
    }
    if (icons.length !== bay.querySelectorAll('.fs-rb-card, .fs-rb-swap-in, .fs-rb-bay').length) issues.push('missing icon');
    return issues;
  });
  expect(problems, JSON.stringify(page.viewportSize())).toEqual([]);
}

async function pickFirstOffer(page: Page, touch: boolean) {
  const bay = page.getByTestId('refit-bay');
  const card = page.getByTestId('refit-card-p1-0');
  await expect(card).toContainText('Release for the full fan');
  const choose = async () => {
    await card.scrollIntoViewIfNeeded();
    expect(await card.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === el;
    })).toBe(true);
    if (touch) await card.tap();
    else await card.click();
  };
  await choose();
  await expect(page.getByTestId('refit-reroll-p1')).toBeVisible();
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].upgradeMask)).toBe(1);
  const moduleId = await card.locator('img').getAttribute('data-icon-id');
  await choose();
  await expect(bay).toHaveCount(0);
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].modules)).toEqual([moduleId]);
  await expect(page.locator('.fs-overlay-slot')).toHaveCSS('pointer-events', 'none');
}

test('desktop card centers accept a mouse click and install both picks', async ({ page }) => {
  await openBay(page, 'solo');
  await pickFirstOffer(page, false);
});

test.describe('touch Refit', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('one tap installs each pick', async ({ page }) => {
    await openBay(page, 'solo', TOUCH_SIZES[0]);
    await checkTouchFit(page);
    await pickFirstOffer(page, true);
  });

  test('all ranks, modules, replacements and full bays fit on phones and foldables', async ({ page }) => {
    test.setTimeout(180_000);
    await openBay(page, 'solo', TOUCH_SIZES[0]);
    const held = ['sys_active_afterburner', 'sys_tac_salvage_rig', 'sys_hull_heavy_plating',
      'sys_focus_strafe_rails', 'sys_focus_tractor', 'sys_tac_point_defense'];
    const incoming = 'sys_hull_graze_battery';
    const dump = process.env.REFIT_TEXT_DUMP;
    for (const size of TOUCH_SIZES) {
      await page.setViewportSize(size);
      if (dump) {
        await inject(page, { overhauls: ['wu_spread_buckshot_1', 'wu_spread_slipstream_1', 'wu_spread_flak_1'] });
        await page.getByTestId('refit-bay').screenshot({ path: `${dump}/touch-${size.width}.png` });
      }
      for (const ids of chunk(OVERHAUL_IDS, 3)) {
        await inject(page, { overhauls: ids });
        await checkTouchFit(page);
      }
      for (const mods of chunk(SYSTEM_MODULE_ORDER, 3)) {
        await inject(page, { mods, held: [ACTIVE_IDS.find((id) => !mods.includes(id))!] });
        await checkTouchFit(page);
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '24px'; });
      await inject(page, { overhauls: ['wu_spread_buckshot_1', 'wu_spread_slipstream_1', 'wu_spread_flak_1'] });
      await expect(page.locator('.fs-rb-card-sum').first()).toHaveCSS('font-size', '24px');
      await checkTouchFit(page);
      await inject(page, { mods: [incoming, 'sys_active_hijack', 'sys_warhead_split_charges'], held });
      await expect(page.locator('.fs-rb-pair-warning')).toBeVisible();
      await checkTouchFit(page);
      await page.getByTestId('refit-card-p1-0').tap();
      await expect(page.locator('.fs-rb-bay')).toHaveCount(MAX_SYSTEM_MODULES);
      await expect(page.getByTestId('refit-bay-p1-2')).toContainText('DROPS 1 HELD SHIELD');
      await checkTouchFit(page);
      await page.evaluate(() => { document.documentElement.style.removeProperty('font-size'); });
      await checkTouchFit(page);
      if (dump) await page.getByTestId('refit-bay').screenshot({ path: `${dump}/swap-${size.width}.png` });
    }
    await page.getByTestId('refit-bay-p1-1').tap();
    await expect(page.getByTestId('refit-bay')).toHaveCount(0);
    expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].modules[1])).toBe(incoming);
  });
});
