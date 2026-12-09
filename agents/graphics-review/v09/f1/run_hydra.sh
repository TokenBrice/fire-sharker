#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/f1/run_hydra.sh <label>
# Hydra Sweep vs bare vs the other first-tier Fire Shark overhauls (Nova I, Dragon I) at Lv1/3/6.
#  waves: m2 waves harness, `human` bot (mastered policy + aim error + reaction delay), god mode, seeds 1-3, 6 stages.
#  boss : f1/bossHuman.exp.ts (`average` human bot, boss practice, timeout lifted), seeds 1-4, 6 bosses.
# Output: agents/graphics-review/v09/f1/data/{waves,boss}_hydra_<label>.jsonl
set -u
label=$1; D=agents/graphics-review/v09/f1/data; C=agents/graphics-review/v09/f1/vitest.f1.config.ts; tmp=$(mktemp -d); i=0
masks=${MASKS:-bare fam0r1 fam1r1 fam2r1}
for ms in $masks; do for st in sec_1_emerald_foothills sec_2_azure_armada sec_4_scorched_dune classic_s1 classic_s4 classic_s8; do i=$((i+1))
  ( TREE=$label STAGES=$st LEVELS=1,3,6 MASKS=$ms EXP_M2=1 EXP_FILE=waves WEAPONS=wpn_flamer BOTS=human SEEDS=1,2,3 EXP_OUT=$tmp/w$i.jsonl \
    pnpm exec vitest run -c $C >/dev/null 2>&1 ) &
done; done
pairs=""; for lv in 1 3 6; do for st in classic_s2 classic_s4 classic_s8 sec_1_emerald_foothills sec_3_foundry_rail sec_5_frostbound_perimeter; do pairs="$pairs,$st:$lv"; done; done; pairs=${pairs#,}
for ms in $masks; do for s in 1 2 3 4; do i=$((i+1))
  ( TAG=$label PAIRS=$pairs SEEDS=$s MASKS=$ms WEAPONS=wpn_flamer EXP_FILE=bossHuman EXP_OUT=$tmp/b$i.jsonl \
    pnpm exec vitest run -c $C >/dev/null 2>&1 ) &
done; done
wait; cat $tmp/w*.jsonl > $D/waves_hydra_$label.jsonl; cat $tmp/b*.jsonl > $D/boss_hydra_$label.jsonl; rm -rf $tmp
wc -l $D/waves_hydra_$label.jsonl $D/boss_hydra_$label.jsonl
