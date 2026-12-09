# Usage: python3 -I sum_waves.py data/waves_<label>.jsonl [ref=pre09]
# HP-weighted kill % (hpKillPct) per tree and level (mean over stages x seeds), ratio vs ref; plus killPct and leaks.
import json, sys, collections
rs = [json.loads(l) for l in open(sys.argv[1])]
ref = sys.argv[2] if len(sys.argv) > 2 else 'pre09'
g = collections.defaultdict(list)
for r in rs: g[(r['tree'], r['level'])].append(r)
trees = list(dict.fromkeys(r['tree'] for r in rs))
m = lambda x: sum(x) / len(x)
print('| tree | ' + ' | '.join(f'Lv{L}' for L in range(1, 7)) + ' | mean Lv1-6 | ×ref |')
print('|---|' + '---:|' * 8)
refm = m([m([r['hpKillPct'] for r in g[(ref, L)]]) for L in range(1, 7)])
for t in trees:
    cells = [m([r['hpKillPct'] for r in g[(t, L)]]) for L in range(1, 7)]
    rr = [c / m([r['hpKillPct'] for r in g[(ref, L)]]) for L, c in zip(range(1, 7), cells)]
    print(f'| {t} | ' + ' | '.join(f'{c:.1f} (×{x:.2f})' for c, x in zip(cells, rr)) + f' | {m(cells):.1f} | ×{m(cells)/refm:.3f} |')
print('\nper stage (mean over Lv1-6, seeds): hpKill% / kill% / leaked')
st = list(dict.fromkeys(r['stage'] for r in rs))
print('| tree | ' + ' | '.join(st) + ' |'); print('|---|' + '---:|' * len(st))
for t in trees:
    row = []
    for s in st:
        x = [r for r in rs if r['tree'] == t and r['stage'] == s]
        row.append(f"{m([r['hpKillPct'] for r in x]):.1f} / {m([r['killPct'] for r in x]):.1f} / {m([r['leaked'] for r in x]):.0f}")
    print(f'| {t} | ' + ' | '.join(row) + ' |')
