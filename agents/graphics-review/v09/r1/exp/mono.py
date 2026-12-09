# r1: delivered-DPS monotonicity Lv1->6 per (weapon, gap, dx), bare tier, main vs HEAD (m2 bench, 600 t window).
import json,sys
from collections import defaultdict
def load(p):
    t=defaultdict(dict)
    for l in open(p):
        r=json.loads(l)
        if r['mask']!='bare': continue
        t[(r['weapon'],r['gap'],r['dx'])][r['level']]=r['deliveredTotal']
    return t
m=load('bench_main.jsonl'); h=load('bench_r1.jsonl')
def bad(v):
    s=[v.get(l,0) for l in range(1,7)]
    return s,[f'Lv{l+1}<Lv{l}' for l in range(1,6) if s[l] < s[l-1]-0.05]
for k in sorted(h):
    sh,bh=bad(h[k]); sm,bm=bad(m[k])
    new=[b for b in bh if b not in bm]
    if new:
        print(f'NEW {k}: head {" ".join(f"{x:.0f}" for x in sh)} | main {" ".join(f"{x:.0f}" for x in sm)} -> {",".join(new)}')
print('--- pre-existing (also on main):')
for k in sorted(h):
    sh,bh=bad(h[k]); sm,bm=bad(m[k])
    old=[b for b in bh if b in bm]
    if old: print(f'OLD {k}: {",".join(old)}')
