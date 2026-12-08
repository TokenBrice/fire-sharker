# q1 throwaway: strip of 3x in-game crops with captions. python3 ba.py out.png "dir/file:x:y:hw:hh[:label]" ...
import sys
from PIL import Image, ImageDraw
tiles = []
for spec in sys.argv[2:]:
    parts = spec.split(':')
    f, x, y, hw, hh = parts[0], *(int(float(v)) for v in parts[1:5])
    label = parts[5] if len(parts) > 5 else f.rsplit('/', 1)[-1]
    im = Image.open(f + '-canvas.png').convert('RGB'); k = im.width // 270
    c = Image.new('RGB', (2 * hw * k, 2 * hh * k + 14), (16, 16, 20))
    c.paste(im.crop(((x - hw) * k, (y - hh) * k, (x + hw) * k, (y + hh) * k)), (0, 14))
    ImageDraw.Draw(c).text((3, 1), label, fill=(255, 230, 120))
    tiles.append(c)
W = sum(t.width for t in tiles) + 6 * (len(tiles) - 1)
out = Image.new('RGB', (W, max(t.height for t in tiles)), (0, 0, 0))
x = 0
for t in tiles: out.paste(t, (x, 0)); x += t.width + 6
out.save(sys.argv[1]); print(out.size)
