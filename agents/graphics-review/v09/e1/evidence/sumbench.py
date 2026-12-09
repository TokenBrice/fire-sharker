#!/usr/bin/env python3
# Shrike bench summary: delivered/emitted at gap 120 dx 0, and the dx profile at gaps 60/120/200. Usage: sumbench.py a.jsonl ...
import json, sys
for f in sys.argv[1:]:
    rows = [json.loads(l) for l in open(f)]
    print(f'## {f.split("/")[-1]}')
    print('| Lv | emitted | deliv@120 (%) | gap 60 dx0..120 | gap 120 dx0..120 | gap 200 dx0..120 |')
    print('|---|---|---|---|---|---|')
    for lv in range(1, 7):
        g = {gap: [round(r['deliveredTotal']) for r in sorted((r for r in rows if r['level'] == lv and r['gap'] == gap), key=lambda r: r['dx'])] for gap in (60, 120, 200)}
        em = next(r['emittedTotal'] for r in rows if r['level'] == lv)
        print(f'| {lv} | {em} | {g[120][0]} ({100 * g[120][0] / em:.0f}%) | {g[60]} | {g[120]} | {g[200]} |')
