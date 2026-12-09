#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/c1/run_boss.sh <label> "<cf1> <cf2> ..." [weapons]
# Runs the human-bot boss proxy (bossHuman.exp.ts) for each CF in parallel (one process per CF x seed shard).
# Output: agents/graphics-review/v09/c1/data/boss_<label>.jsonl. Env: PAIRS, SEEDS (default 1,2,3,4), PRESET, MASKS.
set -u
label=$1; cfs=$2; weapons=${3:-wpn_flamer}
out=agents/graphics-review/v09/c1/data/boss_$label.jsonl; : > "$out"
pairs=${PAIRS:-classic_s2:4,classic_s3:4,classic_s3:5,classic_s4:5,classic_s5:6,classic_s6:6,classic_s7:6,classic_s8:6,classic_s9:6,classic_s10:6,sec_1_emerald_foothills:3,sec_2_azure_armada:4,sec_3_foundry_rail:5,sec_4_scorched_dune:6,sec_5_frostbound_perimeter:6,sec_6_sky_citadel:6}
for cf in $cfs; do for s in ${SEEDS:-1 2 3 4}; do
  c=$cf; [ "$c" = cur ] && c=
  CF=$c TAG=$cf PAIRS=$pairs SEEDS=$s WEAPONS=$weapons EXP_FILE=bossHuman EXP_OUT=$out \
    pnpm exec vitest run -c agents/graphics-review/v09/c1/vitest.c1.config.ts >/dev/null 2>&1 &
done; done; wait; wc -l "$out"
