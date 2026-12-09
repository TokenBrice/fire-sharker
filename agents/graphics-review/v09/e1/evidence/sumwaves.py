#!/usr/bin/env python3
# Mean human-bot HP-weighted kill % (and leaks) per stage x level x mask, one column per file. Usage: sumwaves.py a.jsonl b.jsonl ...
import json, sys
from collections import defaultdict
cols = []
for f in sys.argv[1:]:
    d = defaultdict(list)
    for l in open(f):
        r = json.loads(l)
        d[(r['stage'][:9], r['level'], r['mask'])].append((r['hpKillPct'], r['leaked']))
    cols.append(d)
keys = sorted(set().union(*cols), key=lambda k: (k[0], k[1], k[2] != 'bare'))
print('| stage | Lv | mask | ' + ' | '.join(f.split('/')[-1].replace('.jsonl', '') + ' kill% (leaks)' for f in sys.argv[1:]) + ' |')
print('|---|---|---|' + '---|' * len(cols))
for k in keys:
    cells = []
    for d in cols:
        v = d.get(k, [])
        cells.append(f'{sum(x[0] for x in v) / len(v):.1f} ({sum(x[1] for x in v) / len(v):.0f})' if v else '-')
    print(f'| {k[0]} | {k[1]} | {k[2]} | ' + ' | '.join(cells) + ' |')
