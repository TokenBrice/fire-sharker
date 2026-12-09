#!/usr/bin/env python3
# Mean boss fight ticks per (stage, level) x plane, plus Wasp / mean(other four). Usage: sumboss.py a.jsonl [b.jsonl ...]
import json, sys
from collections import defaultdict
P = ['wpn_flamer', 'wpn_beam', 'wpn_spread', 'wpn_flame', 'wpn_seeker']
for f in sys.argv[1:]:
    d = defaultdict(list)
    for l in open(f):
        r = json.loads(l)
        if not r['defeated']: print('NOT DEFEATED', r['stage'], r['weapon'], r['seed'])
        d[(r['stage'], r['level'], r['weapon'])].append(r['bossTicks'])
    print(f'## {f.split("/")[-1]}')
    print('| boss, level par | Fire Shark | Lancer | Shrike | Torch | Wasp | Wasp / mean(4) |')
    print('|---|---|---|---|---|---|---|')
    for cell in sorted({(k[0], k[1]) for k in d}, key=lambda c: c[1]):
        m = {w: sum(d[cell + (w,)]) / len(d[cell + (w,)]) for w in P}
        o = sum(m[w] for w in P[:4]) / 4
        print(f'| {cell[0]} Lv{cell[1]} | ' + ' | '.join(f'{m[w]:.0f}' for w in P) + f' | {m["wpn_seeker"] / o:.2f} |')
