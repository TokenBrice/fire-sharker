#!/usr/bin/env python3
"""C10 fight seconds per plane/preset from campaign.exp.ts JSONL (Classic; C10 = stage index 9).
Usage: sum_c10.py <file.jsonl> [...]  — mean / min / max / n of defeated C10 fights, clears, timeouts."""
import json, sys
from collections import defaultdict
NAME = {'wpn_flamer': 'Fire Shark', 'wpn_beam': 'Prism Lancer', 'wpn_spread': 'Cyan Shrike', 'wpn_seeker': 'Volt Wasp', 'wpn_flame': 'Torch Bulwark'}
d = defaultdict(list)
for p in sys.argv[1:]:
    for l in open(p):
        r = json.loads(l)
        if r['campaign'] == 'classic': d[(r['preset'], r['threat'], r['weapon'])].append(r)
fs = {}
for k in sorted(d, key=lambda k: (k[0], k[1], list(NAME).index(k[2]))):
    rs = d[k]
    v = [r['bossFightTicks'][9] / 60 for r in rs if len(r['bossFightTicks']) > 9 and r['bossDefeated'][9]]
    to = sum(1 for r in rs if len(r['bossTimedOut']) > 9 and r['bossTimedOut'][9])
    cl = sum(r['outcome'] == 'Victory' for r in rs)
    m = sum(v) / len(v) if v else float('nan')
    if k[2] == 'wpn_flamer': fs[k[:2]] = m
    ratio = m / fs[k[:2]] if k[:2] in fs else float('nan')
    print(f"{k[0]:8} T{k[1]} {NAME[k[2]]:14} C10 mean {m:6.1f} s  min {min(v) if v else 0:6.1f}  max {max(v) if v else 0:6.1f}  n={len(v):3}  ×FS {ratio:4.2f}  clears {cl}/{len(rs)}  C10 timeouts {to}")
