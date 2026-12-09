#!/usr/bin/env python3
"""g1 before/after summary of campaign.exp.ts JSONL.
Usage: summarize.py <before.jsonl> <after.jsonl> [--md]
Per campaign x preset x threat x plane: clears / n, death-stage histogram, mean boss seconds (defeated fights),
mean lives left (all runs), mean Modules held on arrival per stage, final Modules.
"""
import json, sys
from collections import defaultdict

PLANES = ['wpn_flamer', 'wpn_beam', 'wpn_spread', 'wpn_seeker', 'wpn_flame']
NAME = {'wpn_flamer': 'Fire Shark', 'wpn_beam': 'Prism Lancer', 'wpn_spread': 'Cyan Shrike', 'wpn_seeker': 'Volt Wasp', 'wpn_flame': 'Torch Bulwark'}

def load(p):
    d = defaultdict(list)
    for line in open(p):
        r = json.loads(line)
        d[(r['campaign'], r['preset'], r['threat'], r['weapon'])].append(r)
    return d

def stats(rs):
    n = len(rs)
    clears = sum(r['outcome'] == 'Victory' for r in rs)
    nst = max(len(r['bossFightTicks']) for r in rs)
    hist = defaultdict(int)
    for r in rs:
        if r['deathStage'] is not None: hist[r['deathStage']] += 1
    boss = []
    nb = len(rs[0]['bossFightTicks']) if rs else 0
    allb = []
    for i in range(10):
        v = [r['bossFightTicks'][i] / 60 for r in rs if i < len(r['bossFightTicks']) and r['bossDefeated'][i] and r['bossFightTicks'][i] > 0]
        boss.append(sum(v) / len(v) if v else None)
        allb += v
    lives = sum(r['livesLeft'] for r in rs) / n
    vic = [r for r in rs if r['outcome'] == 'Victory']
    lives_v = sum(r['livesLeft'] for r in vic) / len(vic) if vic else float('nan')
    arr = []
    for i in range(10):
        v = [r['arrMod'][i] for r in rs if i < len(r['arrMod'])]
        arr.append(sum(v) / len(v) if v else None)
    fm = sum(r['finalModules'] for r in vic) / len(vic) if vic else float('nan')
    to = sum(any(r['bossTimedOut']) for r in rs)
    return dict(n=n, clears=clears, hist=dict(hist), boss=boss, bossAll=(sum(allb) / len(allb) if allb else None), lives=lives, livesV=lives_v, arr=arr, finalMod=fm, timeouts=to)

def fmt_boss(b):
    return ' '.join('—' if x is None else f'{x:.1f}' for x in b if x is not None or True).replace(' —', '').strip()

def main():
    before, after = load(sys.argv[1]), load(sys.argv[2])
    keys = sorted(set(before) | set(after), key=lambda k: (k[0], k[1], k[2], PLANES.index(k[3])))
    groups = defaultdict(list)
    for k in keys: groups[k[:3]].append(k)
    for g, ks in groups.items():
        camp, preset, threat = g
        nb = 9 if camp == 'classic' else 6
        off = 1 if camp == 'classic' else 0  # Classic C1 has no boss
        print(f'\n### {camp} · {preset} · Threat {threat}\n')
        print('| plane | clear before → after | Δ pts | deaths by stage before → after | mean boss s (all bosses) before → after | lives left (clears) before → after | Modules on arrival per stage, after | final Modules (clears) before → after |')
        print('|---|---|---:|---|---|---|---|---|')
        tb = ta = nn = 0
        for k in ks:
            b, a = stats(before.get(k, [])) if k in before else None, stats(after.get(k, [])) if k in after else None
            if not b or not a: continue
            tb += b['clears']; ta += a['clears']; nn += b['n']
            dp = 100 * (a['clears'] / a['n'] - b['clears'] / b['n'])
            h = lambda s: ' '.join(f"{st}:{c}" for st, c in sorted(s['hist'].items())) or '—'
            arr = ' '.join('' if x is None else f'{x:.1f}' for x in a['arr']).strip()
            print(f"| {NAME[k[3]]} | {b['clears']}/{b['n']} → {a['clears']}/{a['n']} | {dp:+.0f} | {h(b)} → {h(a)} | {b['bossAll']:.1f} → {a['bossAll']:.1f} | {b['livesV']:.2f} → {a['livesV']:.2f} | {arr} | {b['finalMod']:.2f} → {a['finalMod']:.2f} |")
        print(f"| **5-plane** | **{tb}/{nn} ({100*tb/nn:.1f}%) → {ta}/{nn} ({100*ta/nn:.1f}%)** | **{100*(ta-tb)/nn:+.1f}** | | | | | |")
        print('\nPer-boss mean seconds (defeated fights), before → after:\n')
        for k in ks:
            b, a = stats(before[k]), stats(after[k])
            s = []
            for i in range(off, off + nb):
                x, y = b['boss'][i], a['boss'][i]
                s.append(f"{'—' if x is None else f'{x:.0f}'}→{'—' if y is None else f'{y:.0f}'}")
            print(f"- {NAME[k[3]]}: " + ' · '.join(s))

if __name__ == '__main__':
    main()
