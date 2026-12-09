# Usage: python3 -I cand_table.py <label> [...]  (reads data/cand_{core,core48,classic,diag}_<label>.jsonl)
# Core stats pool seeds k = 1..24 (cand_core_) and k = 25..72 (cand_core48_) when present.
# Core `average` 24 seeds: clear, S1/S2 stage hits/min (shatters + deaths per pre-boss minute, b1 definition),
# lives on S2 arrival, wave kill % S1..S6 mean, boss fight seconds S1..S6 (ended fights), Classic `average` 12-seed clear.
import json, sys, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')
def load(p):
    p = os.path.join(D, p)
    return [json.loads(l) for l in open(p)] if os.path.exists(p) else []
def mean(x): return sum(x) / len(x) if x else float('nan')
print('| candidate | Core clear (all seeds) | Core clear k=1..24 | S1 hits/min | S2 hits/min | lives @S2 | kill % S1/S2/all | boss s S1..S6 | boss mean | Classic clear | diag S1/S2 stage hits/min |')
print('|---|---:|---:|---:|---:|---:|---|---|---:|---:|---|')
for lab in sys.argv[1:]:
    c24 = load(f'cand_core_{lab}.jsonl'); c = c24 + load(f'cand_core48_{lab}.jsonl'); k = load(f'cand_classic_{lab}.jsonl'); d = load(f'cand_diag_{lab}.jsonl')
    if not c: continue
    clear = sum(r['outcome'] == 'Victory' for r in c)
    def stage_rate(i):
        num = sum(r['stageHitsPerMin'][i] * r['stageTicks'][i] for r in c if len(r['stageTicks']) > i)
        den = sum(r['stageTicks'][i] for r in c if len(r['stageTicks']) > i)
        return num / den if den else float('nan')
    lives2 = mean([r['arrLives'][1] for r in c if len(r['arrLives']) > 1])
    kp = lambda i: mean([r['killedPct'][i] for r in c if len(r['killedPct']) > i])
    kall = mean([x for r in c for x in r['killedPct']])
    boss = []
    for i in range(6):
        f = [r['bossFightTicks'][i] / 60 for r in c if len(r['bossFightTicks']) > i and r['bossId'][i] and (r['bossDefeated'][i] or r['bossTimedOut'][i])]
        boss.append(mean(f))
    kc = f"{sum(r['outcome'] == 'Victory' for r in k)}/{len(k)}" if k else '-'
    dd = '-'
    if d:
        out = []
        for sec in (1, 2):
            ss = [s for r in d for s in r['stages'] if s['sec'] == sec]
            T = sum(s['ticks'] for s in ss)
            out.append(f"{sum(s['hits'] for s in ss) / (T / 3600):.2f}" if T else '-')
        dd = '/'.join(out)
    c24c = sum(r['outcome'] == 'Victory' for r in c24)
    print(f"| {lab} | {clear}/{len(c)} ({100*clear/len(c):.0f}%) | {c24c}/{len(c24)} | {stage_rate(0):.2f} | {stage_rate(1):.2f} | {lives2:.2f} | {kp(0):.1f}/{kp(1):.1f}/{kall:.1f} | "
          + '/'.join(f'{b:.0f}' for b in boss) + f" | {mean(boss):.1f} | {kc} | {dd} |")
