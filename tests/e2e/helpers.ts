import { expect, test as base, type Page } from '@playwright/test';
import { decodePng } from '../../tools/gfx/png.mjs';

interface Collectors {
  readonly blockedExternal: string[];
  assertClean(): void;
}

export async function attachStrictCollectors(page: Page, { blockExternal = true } = {}): Promise<Collectors> {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const httpErrors: string[] = [];
  const blockedExternal: string[] = [];

  // D-066 keeps the latency project free of request interception.
  if (blockExternal) {
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const local =
        url.hostname === 'localhost' ||
        url.hostname === '127.0.0.1' ||
        url.protocol === 'data:' ||
        url.protocol === 'blob:';
      if (local) return route.continue();
      blockedExternal.push(route.request().url());
      return route.abort('blockedbyclient');
    });
  }

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
  });

  return {
    blockedExternal,
    assertClean(): void {
      expect(pageErrors, 'zero pageerror').toEqual([]);
      expect(consoleErrors, 'zero console.error').toEqual([]);
      expect(failedRequests, 'zero failed requests').toEqual([]);
      expect(httpErrors, 'zero HTTP >= 400').toEqual([]);
      expect(blockedExternal, 'zero external network fetches').toEqual([]);
    },
  };
}

// Wrap the page fixture so every test in the spec is monitored from before navigation through teardown.
export const strictTest = base.extend({
  page: async ({ page }, use) => {
    const collectors = await attachStrictCollectors(page);
    await use(page);
    collectors.assertClean();
  },
});

/** Verify a canvas PNG screenshot is non-blank with genuine multi-colour rendered content. */
export function assertNonBlankPng(pngBytes: Buffer, label: string): void {
  expect(pngBytes.byteLength, `${label} screenshot non-empty`).toBeGreaterThan(2_000);
  const img = decodePng(pngBytes);
  expect(img.width, `${label} width`).toBeGreaterThanOrEqual(270);
  expect(img.height, `${label} height`).toBeGreaterThanOrEqual(360);
  const colours = new Set<number>();
  let nonBlack = 0;
  const stride = Math.max(1, Math.floor((img.width * img.height) / 6_000));
  for (let p = 0; p < img.width * img.height; p += stride) {
    const i = p * 4;
    const r = img.data[i]!;
    const g = img.data[i + 1]!;
    const b = img.data[i + 2]!;
    const a = img.data[i + 3]!;
    if (a > 0 && (r > 12 || g > 12 || b > 12)) nonBlack++;
    colours.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  }
  expect(nonBlack, `${label} has visible non-black pixels`).toBeGreaterThan(200);
  expect(colours.size, `${label} has multi-colour scene content`).toBeGreaterThan(20);
}
