# f2 throwaway: in-game before|after 3x crops. python3 ba.py out.png capBefore capAfter "shot:x:y:hw:hh:label" ...
import sys
from PIL import Image, ImageDraw
out, cb, ca = sys.argv[1:4]
rows = []
for spec in sys.argv[4:]:
    shot, x, y, hw, hh, label = spec.split(':')
    x, y, hw, hh = int(x), int(y), int(hw), int(hh)
    tiles = []
    for tag, d in (('before', cb), ('after', ca)):
        im = Image.open(f'{d}/{shot}-canvas.png').convert('RGB'); k = im.width // 270
        box = (max(0, (x - hw) * k), max(0, (y - hh) * k), min(im.width, (x + hw) * k), min(im.height, (y + hh) * k))
        c = Image.new('RGB', (2 * hw * k, 2 * hh * k + 14), (16, 16, 20)); c.paste(im.crop(box), (0, 14))
        ImageDraw.Draw(c).text((3, 1), f'{label} {tag} ({shot})', fill=(255, 230, 120)); tiles.append(c)
    r = Image.new('RGB', (tiles[0].width * 2 + 6, tiles[0].height), (0, 0, 0)); r.paste(tiles[0], (0, 0)); r.paste(tiles[1], (tiles[0].width + 6, 0)); rows.append(r)
W = max(r.width for r in rows); H = sum(r.height + 6 for r in rows)
o = Image.new('RGB', (W, H), (0, 0, 0)); yy = 0
for r in rows: o.paste(r, (0, yy)); yy += r.height + 6
o.save(out, optimize=True); print(out, o.size)
