// SHA-256 pins for UI art no other suite covers. After an intentional change, review the image and paste the new digest.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../tools/gfx/png.mjs';

const UI = new URL('../../assets/ui/', import.meta.url);
const read = (file: string): Buffer => readFileSync(new URL(file, UI));
const sha = (file: string): string => createHash('sha256').update(read(file)).digest('hex');

/** Cabinet chrome and HUD icons (tools/uiart/build_ui_art.mjs). */
const CHROME: Record<string, string> = {
  'bezel-plate.png': '03b4284f3fc3e52dc96a612cc641ccab73afbb36b15da56f4eacfa945e074625',
  'bomb.png': '40bac5b5b6ac2638064394937a971cca58ae5d113854ca69e562108fed1fc6ef',
  'bomb-off.png': '79633ca7b74704ebba442fe48cbf35f698a00f90c3be374c13b976afe3a37e2d',
  'glyph-fullscreen.png': '77692c850ade6e0f645abe48ff685a7061d2bca30906e0f9d5600241affb4e1f',
  'glyph-pause.png': 'f1531cbc2907dc1d7a0cd0ee051e1564f2ba6c9188e0ac74026d00fbc7fded58',
  'glyph-play.png': '176b6b82095cf87df0c142e16a716e9dff9ed29200e3f6386e47b4df9a062114',
  'hazard.png': '2e4c6aa758d60e947acb7a6ed2212378ec1f1cb2c09d5e51956780cff2bdd2f5',
  'icon-1up.png': 'c85eed7d84231c808862f617ff1a261edecbaf93c6ce53cbadf05dc9a8737ebe',
  'icon-1up-off.png': 'fd053104ea7bfd765bc9b8c5cf3715a0e629423fc29c8f33eae562a064a9aca9',
  'icon-medal.png': 'efe7d40a6c20ee8160c79a9d72954500fffc4dd1a4da340cf7c6682c23aa6d0c',
  'icon-module.png': '1d3080ca161858be32455f684226b0c72d4751e96e0c35ac47c4c5cdb68ac9b5',
  'icon-overhaul.png': '20a781977a5d6b80c52b79e340188f9e80a69c7a27b0c2fafd4a2c4e813214cd',
  'icon-power.png': 'bc4736909ccdb8cee4d376d41e406811c4d3dacaeac5256c864e5c330871d9f8',
  'life-off.png': '09067f171b8cb102f3bb16b0fb41ef662034b831f165e24edb915289f6e72b02',
  'life-p1.png': 'eb8147e73b6b5e4d2b4e9168af3052090763a317b7fade98e65a610553e82830',
  'life-p2.png': '0b972a0a0997fcceb653c255dcf07c07e5dd1dd5cb5a02686926a1e77c02263a',
  'panel-frame.png': '8f47f5ab8b45b99d1401457a3731b0d2b2d39993b94723b4b50f2e03ebfb2950',
  'plate-frame.png': '3c6d0e4b9d091d6e9823018c4711d2e914a1ad2f206a9deebef8904a04f9a5c6',
  'rivet.png': '9d58af40c285e9d6afcd2a7548941abccb2ced26277facd559a410c064b5071a',
  'shield-off.png': 'acf3641feb8c7cc359f0bf1fe581929d617b516c524c4becea5107916fec8704',
  'shield-on.png': 'fbb1d96c833be9453928e89179ec3ae8c76ab4226ba8da4d256651bafd7b70ae',
  'wing-avionics.png': '92555ed61aec78c23ff1057a6d935c09ed2f757ce6f9ba05e63fe483bee00fc2',
  'wing-speaker.png': '4145a70cd7631af4e5957919cee3978a250cbfc24d2b6a79342b6fdc2df74ecd',
};
/** tools/uiart/build_pixel_font.py */
const FONTS: Record<string, string> = {
  'fonts/SharkerPixel-Compact.woff2': '1791854f53312816ce71018050b5c4a04bbd3dc0213cfe0133a8cf088662cd50',
  'fonts/SharkerPixel-Heavy.woff2': '51d200728bda4e1f5884dcfed8b125813eb425b976a16eacde3cebe4d8c1d0a8',
  'fonts/SharkerPixel-Regular.woff2': 'b3d7a0014c5f24e12685b09f6df08804ceb5853ab7fa3787eaacc3e4a2a628eb',
};
/** tools/uiart/build_trophy_icons.mjs */
const TROPHIES: Record<string, string> = {
  'refit/trophy_gatekeeper.png': 'e83326a4e88543e411d6cc22d4f16c97db37ae18c9babbc2c8a0eb4042e31153',
  'refit/trophy_iron_grit.png': 'a989c6d0477bed77ce498b70d6bad19d32cab08dc169beba27f095c53b6d3fb4',
  'refit/trophy_kiln_heart.png': '3a2525017783ed7b725818e5866629f1b2e0e0d258691fdeefeffcd560ddad51',
  'refit/trophy_rail_feast.png': '4a2fc57f83c74c219cf735f50df403c69c304f98b322abdd096d1fbcf0783e1e',
  'refit/trophy_sky_reef.png': '79cc5c9bdb007c32b25253e26dc4d73f2e8d8664393ae88712ba69b532394919',
  'refit/trophy_sovereign.png': '9c10f2447da27c61fe9b2e5dec60629254e9ff919ef7c4de0ba1d74e9fedc4f4',
};
const TROPHY_MANIFEST = '0c6698cb81ca71cb9888cadbbd4d3f85a645a4ef9475acbe1dc50992c5d1ce30';

describe('UI asset pins', () => {
  it('pins every root chrome PNG, font and trophy on disk', () => {
    const list = (dir: string, keep: RegExp) => readdirSync(new URL(dir, UI)).filter((f) => keep.test(f)).map((f) => dir + f).sort();
    // wing-plaque-*.png are covered by their own manifest (build_wing_plaques.mjs).
    expect(Object.keys(CHROME).sort()).toEqual(list('', /^(?!wing-plaque-).*\.png$/));
    expect(Object.keys(FONTS).sort()).toEqual(list('fonts/', /\.woff2$/));
    expect(Object.keys(TROPHIES).sort()).toEqual(list('refit/', /^trophy_.*\.png$/));
    expect([CHROME, FONTS, TROPHIES].map((pins) => Object.keys(pins).length)).toEqual([23, 3, 6]);
  });

  it.each(Object.entries({ ...CHROME, ...TROPHIES }))('%s is a valid PNG with its pinned digest', (file, digest) => {
    expect(() => decodePng(read(file), { strict: true })).not.toThrow();
    expect(sha(file)).toBe(digest);
  });

  it.each(Object.entries(FONTS))('%s is a WOFF2 font with its pinned digest', (file, digest) => {
    const font = read(file);
    expect(font.toString('latin1', 0, 4)).toBe('wOF2');
    expect(font.readUInt32BE(8), 'header length').toBe(font.length);
    expect(sha(file)).toBe(digest);
  });

  it('trophies.manifest.json is pinned and records the digest of each PNG', () => {
    expect(sha('refit/trophies.manifest.json')).toBe(TROPHY_MANIFEST);
    const { icons } = JSON.parse(read('refit/trophies.manifest.json').toString('utf8')) as { icons: { output: string; outputSha256: string }[] };
    expect(Object.fromEntries(icons.map((icon) => [icon.output.replace('assets/ui/', ''), icon.outputSha256]))).toEqual(TROPHIES);
  });
});
