# Throwaway: per-spawn opening table (first WIN s) for one weapon, both bots: kill %, hit->death, visible-intangible.
import gzip as _gz
def _open(p): return _gz.open(p, "rt") if p.endswith(".gz") else open(p)
# Usage: python3 events.py out/main.jsonl [weapon] [WIN]
import json, sys, statistics as st
from collections import defaultdict
f = sys.argv[1]; W = sys.argv[2] if len(sys.argv) > 2 else 'wpn_flamer'; WIN = int(sys.argv[3]) if len(sys.argv) > 3 else 20
rows = defaultdict(lambda: defaultdict(list))
for l in _open(f):
    r = json.loads(l)
    if r['weapon'] != W: continue
    seen = defaultdict(int)
    for e in r['enemies']:
        if e['spawnTick'] >= WIN * 60 or e['visTick'] < 0: continue
        key = (r['stage'], e['id'], e['spawnTick'] // 30 * 30)
        rows[key][r['bot']].append(e)
for k in sorted(rows, key=lambda k: (k[0], k[2])):
    d = rows[k]; allv = d['track'] + d['centre']
    def kp(es): return f"{100*sum(e['killed'] for e in es)/len(es):.0f}%" if es else '-'
    def hd(es):
        xs = [(e['endTick'] - e['hitTick']) / 60 for e in es if e['killed'] and e['hitTick'] >= 0]
        return f"{st.mean(xs):.2f}" if xs else '-'
    print(f"| {k[0][:9]} | {k[2]/60:.1f} | {k[1][6:]} | {st.mean(e['maxHp'] for e in allv)/100:.0f} | {st.median(e['xHit'] for e in allv)} | {kp(d['track'])} | {hd(d['track'])} | {kp(d['centre'])} | {hd(d['centre'])} | {st.mean(e['visIntangible'] for e in allv):.0f} |")
