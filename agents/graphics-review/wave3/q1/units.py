# q1 throwaway: per-unit montage of 3x in-game crops. python3 units.py <capDir> <outDir> [half]
import json, os, sys, glob
from PIL import Image, ImageDraw
TARGETS = ['enemy_shutter_bunker', 'enemy_coastal_battery', 'enemy_citadel_flak_turret', 'enemy_turret_grid_node', 'enemy_radar_spire',
           'enemy_bomb_depot', 'enemy_destructible_bridge', 'enemy_rail_locomotive', 'enemy_rail_flak_car', 'enemy_rail_cannon_car',
           'enemy_citadel_rail_drone', 'enemy_heavy_crawler', 'enemy_supply_convoy_truck']
cap, out = sys.argv[1], sys.argv[2]
H = int(sys.argv[3]) if len(sys.argv) > 3 else 36
os.makedirs(out, exist_ok=True)
crops = {t: [] for t in TARGETS}
for js in sorted(glob.glob(os.path.join(cap, '*.json'))):
    info = json.load(open(js))
    png = js[:-5] + '-canvas.png'
    if not os.path.exists(png): continue
    im = Image.open(png).convert('RGB'); k = im.width // 270
    for e in info['enemies']:
        if e['id'] in crops and -10 < e['y'] < 370 and -10 < e['x'] < 280:
            x, y = round(e['x']), round(e['y'])
            c = Image.new('RGB', (2 * H * k, 2 * H * k + 14), (20, 20, 20))
            c.paste(im.crop(((x - H) * k, (y - H) * k, (x + H) * k, (y + H) * k)), (0, 14))
            ImageDraw.Draw(c).text((2, 1), os.path.basename(js)[:-5], fill=(255, 255, 0))
            crops[e['id']].append(c)
for t, cs in crops.items():
    if not cs: continue
    cs = cs[:8]
    w = sum(c.width for c in cs) + 4 * (len(cs) - 1)
    m = Image.new('RGB', (w, cs[0].height), (0, 0, 0)); x = 0
    for c in cs: m.paste(c, (x, 0)); x += c.width + 4
    m.save(os.path.join(out, t.replace('enemy_', '') + '.png'))
    print(t, len(cs))
