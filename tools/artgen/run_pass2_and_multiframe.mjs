// Phase 1C Pass 2 Quality Re-rolls (compensating for ~15% transparent margin)
// + Full Multi-Frame Consistency Trial (8-dir object, /rotate, animate-with-text-v3).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../gfx/png.mjs';
import { generateCached, getBalance, pngFileToApiImage, REPO_ROOT, DEFAULT_RAW_DIR } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const units = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const s2 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));
const uniq = (arr) => [...new Set(arr)];

const FIGHTER_PAL = uniq([
  units.shared.outline, ...units.livery_red, ...units.steel, ...units.glass, ...units.marking_yellow.slice(0, 2),
]);
const TANK_PAL = uniq([
  units.shared.outline, ...units.olive, ...units.dark_metal, ...units.steel.slice(1, 4), units.marking_yellow[1],
]);
const GUNBOAT_PAL = uniq([
  units.shared.outline, ...units.navy_hull, ...units.steel, ...units.dark_metal, ...units.glass.slice(1, 4),
  units.livery_red[2], units.marking_yellow[1],
]);
const HANGAR_PAL = uniq([
  s2.shared.black, ...s2.ground.slice(6), ...units.steel, ...units.dark_metal,
  ...units.olive.slice(1, 5), ...units.marking_yellow, units.glass[2],
]);

function padToSquare(inPath, outPath, size) {
  const src = readPng(inPath);
  const data = new Uint8Array(size * size * 4);
  const ox = Math.floor((size - src.width) / 2);
  const oy = Math.floor((size - src.height) / 2);
  for (let y = 0; y < src.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= size) continue;
    for (let x = 0; x < src.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= size) continue;
      data.set(src.data.subarray((y * src.width + x) * 4, (y * src.width + x) * 4 + 4), (dy * size + dx) * 4);
    }
  }
  writePng(outPath, { width: size, height: size, data });
  return outPath;
}

async function main() {
  const b0 = await getBalance();
  console.log(`Starting Pass 2 + Multi-frame balance: ${b0.subscription.generations.toFixed(1)} gens (USD: $${b0.credits.usd})`);
  if (b0.subscription.generations < 220) {
    throw new Error('Safety stop: subscription generations below 220');
  }

  // ── A. Margin-compensated quality re-rolls ─────────────────────────────────
  console.log('[1/8] Re-rolling player fighter at 42x40 (target opaque ~34px wide)...');
  const f3 = await generateCached({
    cacheKey: 'sprite_player_fighter_v3',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art crimson red WWII prop fighter biplane flying straight north, bold chunky silhouette, broad wings spanning full width, bright sunlit coral-orange highlight on top-left wing leading edge and fuselage, deep crimson shadow on lower-right, silver steel nose cowling and twin spinning propeller blades, bright cyan glass cockpit canopy, clean pixel clusters, no dither, transparent background',
      image_size: { width: 42, height: 40 },
      no_background: true,
      target_palette: { colors: FIGHTER_PAL, max_colors: 16 },
      seed: 2301,
    },
  });
  console.log('  -> fighter v3:', f3.files?.length, 'usage:', JSON.stringify(f3.usage));

  console.log('[2/8] Re-rolling light tank hull at 34x36 (target opaque ~26x30)...');
  const th2 = await generateCached({
    cacheKey: 'sprite_tank_light_hull_v2',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art wide chunky olive-green armored light tank hull facing straight north, NO turret and NO cannon, large dark circular recessed turret ring opening in center, heavy dark charcoal caterpillar treads on left and right sides, steel engine grille on rear deck, crisp sunlit top-left olive bevel highlight, dark shadow on lower-right, clean pixel clusters, transparent background',
      image_size: { width: 34, height: 36 },
      no_background: true,
      target_palette: { colors: TANK_PAL, max_colors: 16 },
      seed: 2302,
    },
  });
  console.log('  -> tank hull v2:', th2.files?.length, 'usage:', JSON.stringify(th2.usage));

  console.log('[3/8] Re-rolling gunboat hull at 32x52 (target opaque ~22x44, bright deck contrast)...');
  const gb2 = await generateCached({
    cacheKey: 'sprite_gunboat_hull_v2',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art armored naval patrol gunboat hull facing straight north, bright sunlit light-steel grey upper deck with crisp dark navy-blue armored gunwale rim so it stands out sharply over dark blue sea, pointed prow with small deck turret mount, midship steel bridge with cyan glass windows and red deck marking, clean pixel clusters, no water, transparent background',
      image_size: { width: 32, height: 52 },
      no_background: true,
      target_palette: { colors: GUNBOAT_PAL, max_colors: 16 },
      seed: 2303,
    },
  });
  console.log('  -> gunboat v2:', gb2.files?.length, 'usage:', JSON.stringify(gb2.usage));

  console.log('[4/8] Re-rolling wide hangar with parked aircraft at 72x52...');
  const hg2 = await generateCached({
    cacheKey: 'lm_hangar_v2',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art wide rectangular military airfield aircraft hangar building oriented horizontally, curved corrugated silver-steel roof on top half, wide concrete apron with yellow hazard stripes on bottom half and a small olive-green parked fighter plane sitting outside the wide open bay door, sunlit top-left lighting, clean 16-bit pixel clusters, transparent background',
      image_size: { width: 72, height: 52 },
      no_background: true,
      target_palette: { colors: HANGAR_PAL, max_colors: 16 },
      seed: 2304,
    },
  });
  console.log('  -> hangar v2:', hg2.files?.length, 'usage:', JSON.stringify(hg2.usage));

  // ── B. Multi-Frame Consistency Trials ──────────────────────────────────────
  const turretBase = join(DEFAULT_RAW_DIR, 'sprite_tank_light_turret_v1/raw_32.png');
  const turret24 = padToSquare(turretBase, join(DEFAULT_RAW_DIR, 'turret_ref_24.png'), 24);
  const turret32 = padToSquare(turretBase, join(DEFAULT_RAW_DIR, 'turret_ref_32.png'), 32);

  console.log('[5/8] Testing create-8-direction-object on tank turret (24x24, high top-down)...');
  const turret8dir = await generateCached({
    cacheKey: 'mf_turret_8dir_v1',
    endpoint: '/create-8-direction-object',
    mode: 'object-8dir',
    body: {
      description: 'top-down olive-green armored tank turret with single dark steel cannon barrel, rotating in 8 directions, fixed top-left 45-degree sunlight',
      view: 'high top-down',
      reference_image: pngFileToApiImage(turret24),
      target_palette: { colors: TANK_PAL, max_colors: 14 },
    },
  });
  console.log('  -> turret 8dir rotations:', Object.keys(turret8dir.rotations || {}), 'usage:', JSON.stringify(turret8dir.usage));

  console.log('[6/8] Testing /rotate on tank turret (32x32, 7 directions from north)...');
  const targetDirs = ['north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  for (const dir of targetDirs) {
    const r = await generateCached({
      cacheKey: `mf_turret_rotate_${dir}`,
      endpoint: '/rotate',
      mode: 'sync-image',
      body: {
        image_size: { width: 32, height: 32 },
        from_view: 'high top-down',
        to_view: 'high top-down',
        from_direction: 'north',
        to_direction: dir,
        from_image: pngFileToApiImage(turret32),
        image_guidance_scale: 4,
        seed: 2401,
      },
    });
    console.log(`    rotate -> ${dir}: usage ${JSON.stringify(r.usage)}`);
  }

  const fighterBase = join(DEFAULT_RAW_DIR, 'probe_v2_player_fighter/raw_1.png');
  const fighter64 = padToSquare(fighterBase, join(DEFAULT_RAW_DIR, 'fighter_ref_64.png'), 64);

  console.log('[7/8] Testing player fighter bank frames via animate-with-text-v3 (left & right)...');
  const bankL = await generateCached({
    cacheKey: 'mf_fighter_bank_left_v1',
    endpoint: '/animate-with-text-v3',
    mode: 'async-image',
    body: {
      first_frame: pngFileToApiImage(fighterBase),
      action: 'top-down red WWII biplane fighter smoothly banking and rolling sharply to the left while flying straight north, left wing dips down and narrows in foreshortening, right wing tilts up catching bright sunlight, consistent pixel art proportions',
      frame_count: 4,
      no_background: true,
      seed: 2501,
    },
  });
  console.log('  -> fighter bank left frames:', bankL.files?.length, 'usage:', JSON.stringify(bankL.usage));

  const bankR = await generateCached({
    cacheKey: 'mf_fighter_bank_right_v1',
    endpoint: '/animate-with-text-v3',
    mode: 'async-image',
    body: {
      first_frame: pngFileToApiImage(fighterBase),
      action: 'top-down red WWII biplane fighter smoothly banking and rolling sharply to the right while flying straight north, right wing dips down and narrows in foreshortening, left wing tilts up catching bright sunlight, consistent pixel art proportions',
      frame_count: 4,
      no_background: true,
      seed: 2502,
    },
  });
  console.log('  -> fighter bank right frames:', bankR.files?.length, 'usage:', JSON.stringify(bankR.usage));

  console.log('[8/8] Testing player fighter bank/tilt via /rotate (64x64, direction_change +/-20, +/-40)...');
  for (const deg of [-35, -18, 18, 35]) {
    const r = await generateCached({
      cacheKey: `mf_fighter_rotate_${deg < 0 ? 'm' : 'p'}${Math.abs(deg)}`,
      endpoint: '/rotate',
      mode: 'sync-image',
      body: {
        image_size: { width: 64, height: 64 },
        from_view: 'high top-down',
        to_view: 'high top-down',
        direction_change: deg,
        from_image: pngFileToApiImage(fighter64),
        image_guidance_scale: 4,
        seed: 2601,
      },
    });
    console.log(`    fighter rotate ${deg}deg: usage ${JSON.stringify(r.usage)}`);
  }

  const b1 = await getBalance();
  console.log(`Finished Pass 2 + Multi-frame. Balance: ${b1.subscription.generations.toFixed(1)} gens (spent ${(b0.subscription.generations - b1.subscription.generations).toFixed(1)} gens, USD: $${b1.credits.usd})`);
}

if (isMain(import.meta.url, {})) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
