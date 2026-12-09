# f2 throwaway: cruiser hull + live turrets at sockets, before vs after, 3x. python3 ship.py out.png beforeSpritesDir
import json, sys
from PIL import Image
def comp(root, d1, d2, bg=(29, 58, 90)):
    m = json.load(open(f'{root}/s2-ground/manifest.json')); im = Image.open(f'{root}/s2-ground/sheet.png').convert('RGBA')
    by = {s['id']: s for s in m['sprites']}
    def get(i): e = by[i]; return im.crop((e['x'], e['y'], e['x'] + e['w'], e['y'] + e['h'])), e['anchorX'], e['anchorY']
    o = Image.new('RGBA', (90, 170), bg + (255,)); cx, cy = 45, 85
    h, ax, ay = get('v8l_heavy_cruiser_hull'); o.alpha_composite(h, (cx - ax, cy - ay))
    for (sx, sy), d in (((0, 41), d1), ((0, -47), d2)):
        t, tx, ty = get(f'v8l_heavy_cruiser_turret_d{d:02d}'); o.alpha_composite(t, (cx + sx - tx, cy + sy - ty))
    return o
out = Image.new('RGBA', (90 * 6, 170), (0, 0, 0, 255))
for i, (d1, d2) in enumerate([(8, 0), (6, 10), (2, 14)]):
    out.alpha_composite(comp(sys.argv[2], d1, d2), (i * 180, 0)); out.alpha_composite(comp('assets/sprites', d1, d2), (i * 180 + 90, 0))
out.resize((out.width * 3, out.height * 3), Image.NEAREST).save(sys.argv[1])
