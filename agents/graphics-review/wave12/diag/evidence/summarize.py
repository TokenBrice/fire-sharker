# Throwaway summariser for opening.exp.ts jsonl output. Usage: python3 summarize.py out/main.jsonl out/v07.jsonl ... [--win SECONDS]
import gzip as _gz
def _open(p): return _gz.open(p, "rt") if p.endswith(".gz") else open(p)
import json, sys, statistics as st
from collections import defaultdict
args = [a for a in sys.argv[1:] if ('.jsonl' in a)]
WIN = 30
for i, a in enumerate(sys.argv):
    if a == '--win': WIN = int(sys.argv[i + 1])
WT = WIN * 60
def m(xs): return st.mean(xs) if xs else float('nan')
runs = []
for f in args:
    for l in _open(f):
        r = json.loads(l); r['file'] = f.split('/')[-1].replace('.jsonl', '').replace('.gz', ''); runs.append(r)
SN = {'sec_1_emerald_foothills': 'CoreS1', 'classic_s1': 'ClassicS1'}
print(f'## Per run group (enemies spawned in first {WIN}s; kills/min over that window)')
print('| tree | stage | weapon | bot | spawned | killed% | leaked | kills/min | vis->death s | hit->death s | dmg HP/s | 1st LvUp s | 2nd LvUp s |')
print('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
g = defaultdict(list)
for r in runs: g[(r['file'], r['stage'], r['weapon'], r['bot'])].append(r)
for k, rs in g.items():
    sp = kl = lk = 0; vd = []; hd = []; dmg = 0; lv1 = []; lv2 = []
    for r in rs:
        for e in r['enemies']:
            if e['spawnTick'] >= WT or e['visTick'] < 0: continue
            sp += 1
            if e['killed']:
                kl += 1; vd.append((e['endTick'] - e['visTick']) / 60)
                if e['hitTick'] >= 0: hd.append((e['endTick'] - e['hitTick']) / 60)
            elif e['endTick'] >= 0: lk += 1
            dmg += e['dmg'] / 100
        lv1.append(r['levelUps'][0] / 60 if len(r['levelUps']) > 0 else 99)
        lv2.append(r['levelUps'][1] / 60 if len(r['levelUps']) > 1 else 99)
    n = len(rs)
    print(f'| {k[0]} | {SN[k[1]]} | {k[2][4:]} | {k[3]} | {sp/n:.1f} | {100*kl/max(1,sp):.0f} | {lk/n:.1f} | {kl/n/(WIN/60):.1f} | {m(vd):.2f} | {m(hd):.2f} | {dmg/n/WIN:.0f} | {st.median(lv1):.1f} | {st.median(lv2):.1f} |')
print()
print(f'## Per enemy type (all weapons x both bots x seeds; spawned in first {WIN}s)')
print('| tree | stage | enemy | n | HP | killed% | vis->death s | hit->death s | vis-intangible t | shots thru intangible | shots box-not-circle | vis-closed t |')
print('|---|---|---|---|---|---|---|---|---|---|---|---|')
g2 = defaultdict(list)
for r in runs:
    for e in r['enemies']:
        if e['spawnTick'] >= WT or e['visTick'] < 0: continue
        g2[(r['file'], r['stage'], e['id'])].append(e)
for k in sorted(g2):
    es = g2[k]; kd = [e for e in es if e['killed']]
    print(f"| {k[0]} | {SN[k[1]]} | {k[2][6:]} | {len(es)} | {m([e['maxHp']/100 for e in es]):.0f} | {100*len(kd)/len(es):.0f} | {m([(e['endTick']-e['visTick'])/60 for e in kd]):.2f} | {m([(e['endTick']-e['hitTick'])/60 for e in kd if e['hitTick']>=0]):.2f} | {m([e['visIntangible'] for e in es]):.1f} | {m([e['shotsIntangible'] for e in es]):.2f} | {m([e['shotsBoxOnly'] for e in es]):.2f} | {m([e['visClosed'] for e in es]):.1f} |")
