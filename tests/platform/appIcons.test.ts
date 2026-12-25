import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const abs = (rel: string): string => path.join(repoRoot, rel);

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngHeader(rel: string): { width: number; height: number; colorType: number } {
  const buf = readFileSync(abs(rel));
  expect(buf.subarray(0, 8).equals(PNG_SIG), `${rel} valid PNG signature`).toBe(true);
  expect(buf.toString('ascii', 12, 16), `${rel} IHDR chunk`).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25]!,
  };
}

function readIcoSizes(rel: string): number[] {
  const buf = readFileSync(abs(rel));
  expect(buf.readUInt16LE(0), `${rel} ICO reserved=0`).toBe(0);
  expect(buf.readUInt16LE(2), `${rel} ICO type=1`).toBe(1);
  const count = buf.readUInt16LE(4);
  expect(count, `${rel} ICO count > 0`).toBeGreaterThan(0);
  const sizes: number[] = [];
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16;
    const w = buf[off]! === 0 ? 256 : buf[off]!;
    const h = buf[off + 1]! === 0 ? 256 : buf[off + 1]!;
    const byteLen = buf.readUInt32LE(off + 8);
    const dataOff = buf.readUInt32LE(off + 12);
    expect(w, `${rel} entry ${i} square`).toBe(h);
    expect(dataOff + byteLen, `${rel} entry ${i} bounds`).toBeLessThanOrEqual(buf.length);
    expect(buf.subarray(dataOff, dataOff + 8).equals(PNG_SIG), `${rel} entry ${i} PNG payload`).toBe(true);
    sizes.push(w);
  }
  return sizes;
}

function readIcnsTags(rel: string): string[] {
  const buf = readFileSync(abs(rel));
  expect(buf.toString('ascii', 0, 4), `${rel} ICNS magic`).toBe('icns');
  expect(buf.readUInt32BE(4), `${rel} ICNS total length`).toBe(buf.length);
  const tags: string[] = [];
  let off = 8;
  while (off < buf.length) {
    const tag = buf.toString('ascii', off, off + 4);
    const len = buf.readUInt32BE(off + 4);
    expect(len, `${rel} chunk ${tag} length`).toBeGreaterThan(8);
    expect(buf.subarray(off + 8, off + 16).equals(PNG_SIG), `${rel} chunk ${tag} PNG payload`).toBe(true);
    tags.push(tag);
    off += len;
  }
  expect(off, `${rel} exact ICNS EOF`).toBe(buf.length);
  return tags;
}

describe('Fire Sharker app icons & favicons contract', () => {
  it('commits valid master icon sources under assets/ui/icon/', () => {
    expect(readPngHeader('assets/ui/icon/icon-1024.png')).toEqual({ width: 1024, height: 1024, colorType: 6 });
    expect(readPngHeader('assets/ui/icon/icon-maskable-1024.png')).toEqual({ width: 1024, height: 1024, colorType: 2 });

    const svg = readFileSync(abs('assets/ui/icon/icon.svg'), 'utf8');
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"');
    expect(svg).not.toContain('data:image/');
    expect(svg).not.toMatch(/href="https?:\/\//);
  });

  it('ships complete web, PWA, and workspace-discovery favicons in public/', () => {
    const masterSvg = readFileSync(abs('assets/ui/icon/icon.svg'), 'utf8');
    expect(readFileSync(abs('public/favicon.svg'), 'utf8')).toBe(masterSvg);

    expect(readPngHeader('public/favicon-16x16.png')).toEqual({ width: 16, height: 16, colorType: 6 });
    expect(readPngHeader('public/favicon-32x32.png')).toEqual({ width: 32, height: 32, colorType: 6 });
    expect(readPngHeader('public/favicon.png')).toEqual({ width: 256, height: 256, colorType: 6 });
    expect(readPngHeader('public/icon-192.png')).toEqual({ width: 192, height: 192, colorType: 6 });
    expect(readPngHeader('public/icon-512.png')).toEqual({ width: 512, height: 512, colorType: 6 });
    // Apple touch icon and maskable icon stay opaque (colorType 2 = RGB) so OS masks never show black corners.
    expect(readPngHeader('public/apple-touch-icon.png')).toEqual({ width: 180, height: 180, colorType: 2 });
    expect(readPngHeader('public/icon-512-maskable.png')).toEqual({ width: 512, height: 512, colorType: 2 });

    expect(readIcoSizes('public/favicon.ico')).toEqual([16, 32, 48]);
  });

  it('links every icon and the web manifest in index.html using GitHub-Pages-safe relative paths', () => {
    const html = readFileSync(abs('index.html'), 'utf8');
    const hrefs = [...html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]!);
    expect(hrefs).toEqual(
      expect.arrayContaining([
        './favicon.svg',
        './favicon.ico',
        './favicon-32x32.png',
        './favicon-16x16.png',
        './apple-touch-icon.png',
        './site.webmanifest',
      ]),
    );
    for (const href of hrefs) {
      expect(href.startsWith('./'), `index.html link ${href} must be relative for base './'`).toBe(true);
      expect(existsSync(abs(path.join('public', href.slice(2)))), `public/${href.slice(2)} exists`).toBe(true);
    }
    expect(html).toContain('<meta name="theme-color" content="#060a0f" />');
    expect(html).toContain('<meta name="referrer" content="strict-origin-when-cross-origin" />');
    expect(html).toContain('<link rel="icon" href="./favicon.ico" sizes="16x16 32x32 48x48" />');
    expect(html).toContain('<meta property="og:url" content="https://tokenbrice.github.io/fire-sharker/" />');
    expect(html).toContain('<meta name="twitter:title" content="Fire Sharker" />');
    expect(html).toContain('<meta\n      name="twitter:description"');
  });

  it('provides a valid public/site.webmanifest whose icon entries all exist', () => {
    const manifest = JSON.parse(readFileSync(abs('public/site.webmanifest'), 'utf8')) as {
      readonly id?: string;
      readonly name: string;
      readonly short_name: string;
      readonly start_url: string;
      readonly scope: string;
      readonly background_color: string;
      readonly theme_color: string;
      readonly icons: readonly { readonly src: string; readonly sizes: string; readonly type: string; readonly purpose?: string }[];
    };
    // Omit `id` so W3C App Manifest ID resolution retains `start_url`'s resolved path
    // (`/fire-sharker/` on GitHub Pages, `/` on localhost) instead of collapsing to origin root.
    expect(manifest.id).toBeUndefined();
    const manifestUrl = 'https://tokenbrice.github.io/fire-sharker/site.webmanifest';
    const resolvedStartUrl = new URL(manifest.start_url, manifestUrl);
    const resolvedId = manifest.id ? new URL(manifest.id, resolvedStartUrl.origin).href : resolvedStartUrl.href;
    expect(resolvedId).toBe('https://tokenbrice.github.io/fire-sharker/');
    expect(manifest.name).toBe('Fire Sharker');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.background_color).toBe('#060a0f');
    expect(manifest.theme_color).toBe('#060a0f');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(4);
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('./'), `manifest icon ${icon.src} must be relative`).toBe(true);
      expect(existsSync(abs(path.join('public', icon.src.slice(2)))), `manifest target ${icon.src} exists`).toBe(true);
    }
  });

  it('ships complete Tauri v2 desktop icons matching src-tauri/tauri.conf.json', () => {
    const conf = JSON.parse(readFileSync(abs('src-tauri/tauri.conf.json'), 'utf8')) as {
      readonly bundle: { readonly icon: readonly string[] };
    };
    expect(conf.bundle.icon).toEqual([
      'icons/32x32.png',
      'icons/64x64.png',
      'icons/128x128.png',
      'icons/128x128@2x.png',
      'icons/icon.png',
      'icons/icon.icns',
      'icons/icon.ico',
    ]);
    for (const rel of conf.bundle.icon) {
      expect(existsSync(abs(path.join('src-tauri', rel))), `src-tauri/${rel} exists`).toBe(true);
    }
    expect(readPngHeader('src-tauri/icons/32x32.png')).toEqual({ width: 32, height: 32, colorType: 6 });
    expect(readPngHeader('src-tauri/icons/64x64.png')).toEqual({ width: 64, height: 64, colorType: 6 });
    expect(readPngHeader('src-tauri/icons/128x128.png')).toEqual({ width: 128, height: 128, colorType: 6 });
    expect(readPngHeader('src-tauri/icons/128x128@2x.png')).toEqual({ width: 256, height: 256, colorType: 6 });
    expect(readPngHeader('src-tauri/icons/icon.png')).toEqual({ width: 512, height: 512, colorType: 6 });
    expect(readIcoSizes('src-tauri/icons/icon.ico')).toEqual([16, 24, 32, 48, 64, 128, 256]);
    expect(readIcnsTags('src-tauri/icons/icon.icns')).toEqual(['icp4', 'icp5', 'icp6', 'ic07', 'ic08', 'ic09', 'ic10']);
  });
});
