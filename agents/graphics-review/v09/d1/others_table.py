# Usage: python3 -I others_table.py -> 72-seed Core `average` reference rows for the other planes (core_base k=1..24 +
# core48_others k=25..72) and Lancer (cand_core_base + cand_core48_base), same columns as cand_table.py.
import json, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')
L = lambda p: [json.loads(l) for l in open(os.path.join(D, p))]
def mean(x): return sum(x) / len(x) if x else float('nan')
rows = L('core_base.jsonl') + L('core48_others.jsonl')
lan = L('cand_core_base.jsonl') + L('cand_core48_base.jsonl')
print('| plane | Core clear 72 | S1 hits/min | S2 hits/min | lives @S2 | kill % all | boss s S1..S6 | boss mean |')
print('|---|---:|---:|---:|---:|---:|---|---:|')
for w, n in [('wpn_beam', 'Prism Lancer'), ('wpn_flame', 'Torch Bulwark'), ('wpn_spread', 'Cyan Shrike'), ('wpn_seeker', 'Volt Wasp')]:
    c = lan if w == 'wpn_beam' else [r for r in rows if r['weapon'] == w]
    v = sum(r['outcome'] == 'Victory' for r in c)
    S = lambda i: sum(r['stageHitsPerMin'][i] * r['stageTicks'][i] for r in c if len(r['stageTicks']) > i) / sum(r['stageTicks'][i] for r in c if len(r['stageTicks']) > i)
    boss = [mean([r['bossFightTicks'][i] / 60 for r in c if len(r['bossFightTicks']) > i and r['bossId'][i] and (r['bossDefeated'][i] or r['bossTimedOut'][i])]) for i in range(6)]
    print(f"| {n} | {v}/{len(c)} ({100*v/len(c):.0f}%) | {S(0):.2f} | {S(1):.2f} | {mean([r['arrLives'][1] for r in c if len(r['arrLives']) > 1]):.2f} | "
          f"{mean([x for r in c for x in r['killedPct']]):.1f} | {'/'.join(f'{b:.0f}' for b in boss)} | {mean(boss):.1f} |")
