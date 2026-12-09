# Throwaway: crop each emitter unit's sprite from its pack, mark anchor (cyan) and muzzle sockets (red), 6x.
import json, sys
from PIL import Image, ImageDraw
UNITS = [
 ('s2-air','v8l_super_bomber_b0',[(0,34),(0,-1)]),
 ('s2-air','v8l_zeppelin_retrofit',[(-20,32),(20,32)]),
 ('s2-air','v8l_heavy_gunship_b0',[(0,-5),(-19,11),(19,11)]),
 ('c-seaair','v8l_glacier_gunship_b0',[(-13,5),(13,5)]),
 ('c-rail','v8l_rail_locomotive',[(0,34)]),
 ('s2-ground','v8l_heavy_landship_hull',[(-22,0),(22,0)]),
 ('s2-ground','v8l_heavy_cruiser_hull',[(0,27)]),
 ('core-a','v8s_boss_drone_0',[(0,3)]),
]
S=6; tiles=[]
for pack,sid,socks in UNITS:
    m=json.load(open(f'assets/sprites/{pack}/manifest.json'))
    sp=next((s for s in m['sprites'] if s['id']==sid),None)
    if sp is None: print('missing',pack,sid); continue
    sheet=Image.open(f'assets/sprites/{pack}/sheet.png').convert('RGBA')
    im=sheet.crop((sp['x'],sp['y'],sp['x']+sp['w'],sp['y']+sp['h']))
    a=im.getchannel('A'); bb=a.getbbox()
    ax,ay=sp['anchorX'],sp['anchorY']
    print(sid,'size',sp['w'],sp['h'],'anchor',ax,ay,'opaque bbox rel anchor',(bb[0]-ax,bb[1]-ay,bb[2]-1-ax,bb[3]-1-ay))
    for (x,y) in socks:
        px,py=ax+x,ay+y
        inside = 0<=px<sp['w'] and 0<=py<sp['h']
        al = a.getpixel((px,py)) if inside else -1
        rgb = im.getpixel((px,py))[:3] if inside else None
        print('   socket',(x,y),'alpha',al,'rgb',rgb)
    bg=Image.new('RGBA',im.size,(40,60,40,255)); bg.alpha_composite(im)
    big=bg.resize((sp['w']*S,sp['h']*S),Image.NEAREST); d=ImageDraw.Draw(big)
    d.rectangle([ax*S,ay*S,ax*S+S-1,ay*S+S-1],outline=(0,255,255))
    for (x,y) in socks:
        X,Y=(ax+x)*S,(ay+y)*S; d.rectangle([X-1,Y-1,X+S,Y+S],outline=(255,0,0),width=2)
    tiles.append(big)
W=sum(t.width for t in tiles)+10*len(tiles); H=max(t.height for t in tiles)
out=Image.new('RGBA',(W,H),(0,0,0,255)); x=0
for t in tiles: out.paste(t,(x,0)); x+=t.width+10
out.save(sys.argv[1])
