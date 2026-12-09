# Throwaway: opaque extents (half-W, nose, tail) of each player plane's p1 frames relative to the anchor, max over bank frames.
import json, re
from PIL import Image
for pack in ['v7-planes-jets','v7-planes-props']:
    m=json.load(open(f'assets/sprites/{pack}/manifest.json')); sheet=Image.open(f'assets/sprites/{pack}/sheet.png').convert('RGBA')
    groups={}
    for s in m['sprites']:
        g=re.match(r'(v8s_\w+?_p1)_b',s['id'])
        if not g: continue
        a=sheet.crop((s['x'],s['y'],s['x']+s['w'],s['y']+s['h'])).getchannel('A').point(lambda v:255 if v>0 else 0).getbbox()
        if a is None: continue
        L=s['anchorX']-a[0]; R=a[2]-1-s['anchorX']; U=s['anchorY']-a[1]; D=a[3]-1-s['anchorY']
        groups.setdefault(g.group(1),[]).append((s['id'],L,R,U,D))
    for k,v in groups.items():
        b0=[x for x in v if x[0].endswith('_b0')]
        print(pack,k,'b0 L/R/U/D',b0[0][1:] if b0 else None,'max halfW',max(max(x[1],x[2]) for x in v),'max nose',max(x[3] for x in v),'max tail',max(x[4] for x in v),'frames',len(v))
