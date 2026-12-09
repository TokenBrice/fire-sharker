# Usage: python3 -I botfix_table.py -> Core `average` 72-seed clear with BOTFIX=1 (core_botfix k=1..24 + core48_botfix
# k=25..72), plus Lancer + coreRp2L13 / coreR13 under BOTFIX (cand_core72_botfix_*).
import json, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')
L = lambda p: [json.loads(l) for l in open(os.path.join(D, p))]
def mean(x): return sum(x) / len(x) if x else float('nan')
rows = L('core_botfix.jsonl') + L('core48_botfix.jsonl')
groups = [(n, [r for r in rows if r['weapon'] == w]) for w, n in [('wpn_beam', 'Prism Lancer'), ('wpn_flame', 'Torch Bulwark'), ('wpn_spread', 'Cyan Shrike'), ('wpn_seeker', 'Volt Wasp')]]
groups.append(('Lancer + coreRp2L13', L('cand_core72_botfix_coreRp2L13.jsonl')))
groups.append(('Lancer + coreR13', L('cand_core72_botfix_coreR13.jsonl')))
print('| BOTFIX=1 | Core clear | S1 hits/min | S2 hits/min | lives @S2 | boss mean s |')
print('|---|---:|---:|---:|---:|---:|')
for n, c in groups:
    v = sum(r['outcome'] == 'Victory' for r in c)
    S = lambda i: sum(r['stageHitsPerMin'][i] * r['stageTicks'][i] for r in c if len(r['stageTicks']) > i) / sum(r['stageTicks'][i] for r in c if len(r['stageTicks']) > i)
    boss = [mean([r['bossFightTicks'][i] / 60 for r in c if len(r['bossFightTicks']) > i and r['bossId'][i] and (r['bossDefeated'][i] or r['bossTimedOut'][i])]) for i in range(6)]
    print(f"| {n} | {v}/{len(c)} ({100*v/len(c):.0f}%) | {S(0):.2f} | {S(1):.2f} | {mean([r['arrLives'][1] for r in c if len(r['arrLives']) > 1]):.2f} | {mean(boss):.1f} |")
