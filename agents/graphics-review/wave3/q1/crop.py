# q1 throwaway: crop a 3x in-game canvas (810x1080) around logical (x, y). python3 crop.py in.png x y halfW halfH out.png [scale]
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
x, y, hw, hh = (int(float(v)) for v in sys.argv[2:6])
k = im.width // 270
box = (max(0, (x - hw) * k), max(0, (y - hh) * k), min(im.width, (x + hw) * k), min(im.height, (y + hh) * k))
c = im.crop(box)
scale = int(sys.argv[7]) if len(sys.argv) > 7 else 3
if scale != k:
    c = c.resize((c.width // k, c.height // k), Image.NEAREST).resize((c.width // k * scale, c.height // k * scale), Image.NEAREST)
c.save(sys.argv[6])
