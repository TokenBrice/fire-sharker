# f2 throwaway: before/after packed-sprite preview (runtime-style silhouette shadow) on stage-kit ground colours.
# python3 pv.py out.png "unit;unit" [beforeRoot]   unit syntax as wave3/q1/preview.py: pack:id[+pack:id@dx,dy][!sx,sy,a]
import os, subprocess, sys
from PIL import Image, ImageDraw
here = os.path.dirname(os.path.abspath(__file__))
q1 = os.path.join(here, '../../wave3/q1/preview.py')
out, units = sys.argv[1], sys.argv[2]
broot = sys.argv[3] if len(sys.argv) > 3 else os.environ.get('F2_BEFORE', '/var/tmp/ahirice-dev/claude-1000/-home-ahirice--local-share-hobotnica-worktrees-child-ca797e22b7835f31/4aaa5733-fe5b-409d-94e7-e1c164a3951a/scratchpad/beforeroot')
tmp = out[:-4] + '_tmp'
ims = []
for label, root in (('before', broot), ('after', os.path.abspath(os.path.join(here, '../../../..')))):
    subprocess.run(['python3', q1, tmp + '.png', units], check=True, env={**os.environ, 'PACK_ROOT': root})
    im = Image.open(tmp + '-3x.png').convert('RGB')
    c = Image.new('RGB', (im.width, im.height + 16), (16, 16, 20)); c.paste(im, (0, 16))
    ImageDraw.Draw(c).text((4, 2), label + '  (grounds: s1 sand, s6 sand, s9 snow, s9 concrete, s9 steel, legacy dark)', fill=(255, 230, 120))
    ims.append(c)
o = Image.new('RGB', (ims[0].width, ims[0].height * 2 + 6), (0, 0, 0))
o.paste(ims[0], (0, 0)); o.paste(ims[1], (0, ims[0].height + 6)); o.save(out)
for f in (tmp + '.png', tmp + '-3x.png'): os.remove(f)
