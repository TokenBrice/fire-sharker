# f2 throwaway: tile sprites of a pack matching a regex, scaled, over a ground colour, labelled by index.
# python3 ids.py <packdir> <regex> <out.png> [scale] [bg]
import json, re, sys
from PIL import Image
d, rx, out = sys.argv[1], sys.argv[2], sys.argv[3]
sc = int(sys.argv[4]) if len(sys.argv) > 4 else 3
bg = sys.argv[5] if len(sys.argv) > 5 else '#d6a764'
m = json.load(open(f'{d}/manifest.json'))
im = Image.open(f'{d}/{m["image"]}').convert('RGBA')
ss = [s for s in m['sprites'] if re.search(rx, s['id'])]
cw = max(s['w'] for s in ss) + 2; ch = max(s['h'] for s in ss) + 2
cols = min(len(ss), 8); rows = (len(ss) + cols - 1) // cols
o = Image.new('RGBA', (cw * cols, ch * rows), bg)
for i, s in enumerate(ss):
    c = im.crop((s['x'], s['y'], s['x'] + s['w'], s['y'] + s['h']))
    o.alpha_composite(c, ((i % cols) * cw + 1, (i // cols) * ch + 1))
o.resize((o.width * sc, o.height * sc), Image.NEAREST).save(out)
print('\n'.join(f"{i} {s['id']} {s['w']}x{s['h']}" for i, s in enumerate(ss)))
