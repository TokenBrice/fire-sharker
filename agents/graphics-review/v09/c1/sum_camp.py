#!/usr/bin/env python3
"""Summarise campaign jsonl: per (campaign, preset, weapon) clear rate, timeouts, mean/max boss fight seconds.
Usage: sum_camp.py file.jsonl [...] [--seeds N]  (N = keep the first N seeds per cell)"""
import json, sys, collections
args=[a for a in sys.argv[1:] if not a.startswith('--')]; N=None
if '--seeds' in sys.argv: N=int(sys.argv[sys.argv.index('--seeds')+1]); args=[a for a in args if a!=str(N)]
PL={'wpn_flamer':'FireShark','wpn_beam':'Lancer','wpn_spread':'Shrike','wpn_seeker':'Wasp','wpn_flame':'Torch'}
cells=collections.defaultdict(list)
for f in args:
  for l in open(f):
    r=json.loads(l); cells[(r['campaign'],r['preset'],r['weapon'])].append(r)
for k in sorted(cells):
  rs=sorted(cells[k],key=lambda r:r['seed'])
  if N: rs=rs[:N]
  n=len(rs); win=sum(r['outcome']=='Victory' for r in rs)
  nb=max(len(r['bossFightTicks']) for r in rs); to=sum(sum(r['bossTimedOut']) for r in rs)
  means=[];maxs=[]
  for i in range(nb):
    t=[r['bossFightTicks'][i]/60 for r in rs if i<len(r['bossDefeated']) and (r['bossDefeated'][i] or r['bossTimedOut'][i])]
    means.append(sum(t)/len(t) if t else 0); maxs.append(max(t) if t else 0)
  print(f"{k[0]:8} {k[1]:8} {PL[k[2]]:9} clear {win}/{n} ({100*win/n:.0f}%) TO {to} | mean s: "+" ".join(f"{m:.1f}" for m in means)+" | max s: "+" ".join(f"{m:.0f}" for m in maxs))
