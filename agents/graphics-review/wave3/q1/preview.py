# q1 throwaway: composite built pack sprites the way the runtime does (black silhouette shadow at the rig offset, alpha
# 0.62*a; air shadow 22,26) over new-style stage-kit ground colours + a legacy-dark tone. 1x and 3x.
# python3 preview.py out.png "unit;unit;..."   unit = pack:id[+pack:id@dx,dy]...[!sx,sy,a] ('air' for air shadow)
import json, sys
from PIL import Image
import os
ROOT = os.environ.get('PACK_ROOT') or __file__.rsplit('/agents/', 1)[0]
packs = {}
def spr(pack, sid):
    if pack not in packs:
        m = json.load(open(f'{ROOT}/assets/sprites/{pack}/manifest.json'))
        packs[pack] = (Image.open(f'{ROOT}/assets/sprites/{pack}/{m["image"]}').convert('RGBA'), {s['id']: s for s in m['sprites']})
    im, by = packs[pack]; e = by[sid]
    return im.crop((e['x'], e['y'], e['x'] + e['w'], e['y'] + e['h'])), e['anchorX'], e['anchorY']
GROUNDS = [('s1 sand', '#d6a764', '#bf8e52'), ('s6 sand', '#e4bc76', '#d8a866'), ('s9 snow', '#dde2dc', '#c9d7de'),
           ('s9 concrete', '#7d7d79', '#a29f96'), ('s9 steel', '#38475a', '#2e3a4a'), ('legacy dark', '#4a4038', '#3c342e')]
units = [u for u in sys.argv[2].split(';') if u]
CW, CH = 84, 84
def ground(c1, c2):
    g = Image.new('RGBA', (CW, CH), c1)
    for y in range(CH):
        for x in range(CW):
            if ((x // 12) + (y // 12)) % 2: g.putpixel((x, y), Image.new('RGBA', (1, 1), c2).getpixel((0, 0)))
    return g
out = Image.new('RGBA', (CW * len(GROUNDS), CH * len(units)), '#000')
for r, u in enumerate(units):
    sh = (4, 5, 0.85)
    if '!' in u: u, s = u.split('!'); sh = tuple(float(v) for v in s.split(','))
    air = u.startswith('air:'); u = u[4:] if air else u
    parts = []
    for p in u.split('+'):
        off = (0, 0)
        if '@' in p: p, o = p.split('@'); off = tuple(int(v) for v in o.split(','))
        pack, sid = p.split(':'); parts.append((spr(pack, sid), off))
    for c, (name, c1, c2) in enumerate(GROUNDS):
        g = ground(c1, c2)
        cx, cy = CW // 2 - (8 if air else 0), CH // 2 - (6 if air else 0)
        for (im, ax, ay), (dx, dy) in parts:
            a = im.split()[3].point(lambda v: int(255 * 0.62 * (1 if air else sh[2])) if v else 0)
            blk = Image.new('RGBA', im.size, (0, 0, 0, 255)); blk.putalpha(a)
            sx, sy = ((22, 26) if air else (int(sh[0]), int(sh[1])))
            g.alpha_composite(blk, (cx + dx - ax + sx, cy + dy - ay + sy)) if 0 <= cx + dx - ax + sx < CW else None
        for (im, ax, ay), (dx, dy) in parts:
            g.alpha_composite(im, (cx + dx - ax, cy + dy - ay))
        out.paste(g, (c * CW, r * CH))
out.save(sys.argv[1])
out.resize((out.width * 3, out.height * 3), Image.NEAREST).save(sys.argv[1].replace('.png', '-3x.png'))
