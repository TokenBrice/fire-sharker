# Throwaway: campaign-level aggregate (all 5 weapons x 8 seeds) per tree/stage/bot for 20/30/90 s windows.
import gzip as _gz
def _open(p): return _gz.open(p, "rt") if p.endswith(".gz") else open(p)
import json, statistics as st
from collections import defaultdict
def agg(f, WIN, types=None):
  g=defaultdict(lambda: [0,0,0,[],[],0,0,0,[],[]])
  for l in _open(f):
    r=json.loads(l); k=(r['stage'][:7], r['bot']); G=g[k]; G[5]+=1
    lv=r['levelUps']; G[8].append(lv[0]/60 if lv else 99); G[9].append(lv[1]/60 if len(lv)>1 else 99)
    for e in r['enemies']:
      if e['spawnTick']>=WIN*60 or e['visTick']<0: continue
      if types and e['id'] not in types: continue
      G[0]+=1
      if e['killed']: G[1]+=1; G[3].append((e['endTick']-e['visTick'])/60); G[4].append((e['endTick']-e['hitTick'])/60)
      elif e['endTick']>=0: G[2]+=1
      G[6]+=e['visIntangible']; G[7]+=e['shotsIntangible']
  return g
FILES=['out/main.jsonl.gz','out/v07.jsonl.gz','out/main_hpswap.jsonl.gz','out/v07_hpswap.jsonl.gz']
for WIN in (20,30,90):
  print(f'\n### window {WIN}s (all 5 weapons x 8 seeds)')
  print('| tree | stage | bot | killed % | leaked/run | kills/min | vis->death s | hit->death s | vis-intangible t / enemy | shots thru intangible / run | median 1st / 2nd LvUp s |')
  print('|---|---|---|---|---|---|---|---|---|---|---|')
  for f in FILES:
    for k,G in sorted(agg(f,WIN).items()):
      print(f"| {f[4:].split('.')[0]} | {k[0]} | {k[1]} | {100*G[1]/G[0]:.0f} | {G[2]/G[5]:.1f} | {G[1]/G[5]/(WIN/60):.0f} | {st.mean(G[3]):.2f} | {st.mean(G[4]):.2f} | {G[6]/G[0]:.1f} | {G[7]/G[5]:.1f} | {st.median(G[8]):.1f} / {st.median(G[9]):.1f} |")
  print('\nground opening units only (infantry, light tank, aa turret, fuel depot):')
  for f in FILES:
    for k,G in sorted(agg(f,WIN,{'enemy_infantry_squad','enemy_light_tank','enemy_aa_turret','enemy_fuel_depot'}).items()):
      print(f"| {f[4:].split('.')[0]} | {k[0]} | {k[1]} | {100*G[1]/G[0]:.0f}% killed | {G[2]/G[5]:.1f} leaked/run | hit->death {st.mean(G[4]):.2f} |")
