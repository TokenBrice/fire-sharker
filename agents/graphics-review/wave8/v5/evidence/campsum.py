# Throwaway: summarize campaign runs (v0.7 / R1 / R2) by campaign x style.
import sys, re, statistics as st, collections
def load(p):
    rows=[]
    for l in open(p):
        f=l.split(); d=dict(kv.split('=',1) for kv in f[4:])
        rows.append(dict(camp=f[0],style=f[1],w=f[2],seed=f[3],phase=d['phase'],sectors=int(d['sectors']),clear=int(d['clear']),hs=int(d['hs']),live=int(d['live']),deaths=int(d['deaths']),bombs=int(d['bombs']),to=int(d['timeouts']),boss=[int(x) for x in d['bossLive'].split('/') if x]))
    return rows
D={c:load(f'{sys.argv[1]}/camp_{c}.txt') for c in ['v07','before','head']}
for camp in ['core','classic']:
  for style in ['baseline','mastered']:
    print(f'## {camp} {style}')
    base=None
    for c in ['v07','before','head']:
        r=[x for x in D[c] if x['camp']==camp and x['style']==style]
        live=st.mean(x['live'] for x in r); boss=st.mean(sum(x['boss']) for x in r); stage=live-boss
        deaths=sum(x['deaths'] for x in r); bombs=sum(x['bombs'] for x in r); fails=sum(x['phase']!='Victory' for x in r); to=sum(x['to'] for x in r)
        if base is None: base=(live,boss,stage)
        print(f"  {c:6s} n={len(r)} live={live:8.0f} ({100*(live/base[0]-1):+5.1f}%) boss={boss:7.0f} ({100*(boss/base[1]-1):+5.1f}%) stage={stage:7.0f} ({100*(stage/base[2]-1):+5.1f}%) hs={st.mean(x['hs'] for x in r):5.0f} deaths={deaths} bombs={bombs} notVictory={fails} timeouts={to}")
    # per weapon live
    for w in ['wpn_spread','wpn_flame','wpn_beam','wpn_seeker','wpn_flamer']:
        v=[st.mean(x['live'] for x in D[c] if x['camp']==camp and x['style']==style and x['w']==w) for c in ['v07','before','head']]
        dd=[sum(x['deaths'] for x in D[c] if x['camp']==camp and x['style']==style and x['w']==w) for c in ['v07','before','head']]
        print(f"     {w:11s} live v07={v[0]:.0f} R1={v[1]:.0f} R2={v[2]:.0f} (R2 vs v07 {100*(v[2]/v[0]-1):+.1f}%) deaths {dd}")
