# Usage: python3 -I sum_hydra.py data/waves_hydra_fix60.jsonl data/boss_hydra_fix60.jsonl [data/*_pre100.jsonl ...]
# Waves: HP-weighted kill % (mean over 6 stages x 3 seeds) per level and mask, delta vs bare.
# Boss: mean fight seconds (6 bosses x 4 seeds) per level and mask, ratio vs bare (lower = faster).
import json, sys, collections
rows = [json.loads(l) for f in sys.argv[1:] for l in open(f)]
m = lambda x: sum(x) / len(x)
waves = [r for r in rows if 'hpKillPct' in r]; boss = [r for r in rows if 'bossSec' in r]
def wkey(r): return (r.get('tree'), r['mask'])
def bkey(r): return (r['tag'], r['ms'])
print('waves: HP-weighted kill % (delta vs bare, pp)')
g = collections.defaultdict(list)
for r in waves: g[(wkey(r), r['level'])].append(r['hpKillPct'])
keys = sorted({k for k, _ in g})
bare = next(k for k in keys if k[1] in ('bare', '-', '0', 0) or 'bare' in str(k[1]))
print('| tree / mask | Lv1 | Lv3 | Lv6 |'); print('|---|---:|---:|---:|')
for k in keys:
    print(f'| {k[0]} {k[1]} | ' + ' | '.join(f"{m(g[(k, L)]):.1f} ({m(g[(k, L)]) - m(g[(bare, L)]):+.1f})" for L in (1, 3, 6)) + ' |')
print('\nboss: mean fight s (x bare); all defeated?')
g = collections.defaultdict(list); dfe = collections.defaultdict(list)
for r in boss: g[(bkey(r), r['level'])].append(r['bossSec']); dfe[(bkey(r), r['level'])].append(r['defeated'])
keys = sorted({k for k, _ in g}); bare = next(k for k in keys if k[1] == 'bare')
print('| tag / mask | Lv1 | Lv3 | Lv6 |'); print('|---|---:|---:|---:|')
for k in keys:
    print(f'| {k[0]} {k[1]} | ' + ' | '.join(f"{m(g[(k, L)]):.1f} (×{m(g[(k, L)]) / m(g[(bare, L)]):.3f}){'' if all(dfe[(k, L)]) else ' !'}" for L in (1, 3, 6)) + ' |')
