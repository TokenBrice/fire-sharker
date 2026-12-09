# Usage: python3 -I sum_bench.py data/bench/*.jsonl  -> criterion-1 table (bare tier, gap 120: dx 0/40/80; ratio vs pre09)
# Raw files are committed gzipped: run `gunzip -k data/bench/*.gz` first.
import json, sys
runs = {}
for p in sys.argv[1:]:
    for l in open(p):
        r = json.loads(l)
        if r['mask'] != 'bare': continue
        runs.setdefault(r['tree'], {})[(r['level'], r['scen'])] = r['deliveredTotal']
pre = runs['pre09']
print('| variant | Lv | S120 dx0 / 40 / 80 | ×pre at 40 / 80 | S200 dx0 / 40 / 80 | S60 dx0 / 40 / 80 | MOVT |')
print('|---|---|---|---|---|---|---|')
for t, R in runs.items():
    for L in range(1, 7):
        g = lambda s: R.get((L, s), float('nan'))
        p = lambda s: pre.get((L, s), float('nan'))
        r40 = g('S_120_40') / p('S_120_40') if p('S_120_40') else float('inf')
        r80 = g('S_120_80') / p('S_120_80') if p('S_120_80') else float('inf')
        print(f"| {t} | {L} | {g('S_120_0'):.0f} / {g('S_120_40'):.1f} / {g('S_120_80'):.1f} | {r40:.2f} / {r80:.2f} | {g('S_200_0'):.0f} / {g('S_200_40'):.1f} / {g('S_200_80'):.1f} | {g('S_60_0'):.0f} / {g('S_60_40'):.1f} / {g('S_60_80'):.1f} | {g('MOVT'):.1f} |")
