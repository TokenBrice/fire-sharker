#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/c1/run_bench.sh <label> "<cf1> <cf2> ..."  (m2 bench, Fire Shark only)
# Output: agents/graphics-review/v09/c1/data/bench/<label>_<n>.jsonl (TREE = the CF string).
set -u
label=$1; cfs=$2; D=agents/graphics-review/v09/c1/data/bench; mkdir -p $D; i=0
for cf in $cfs; do i=$((i+1)); c=$cf; [ "$c" = cur ] && c=
  ( CF=$c TREE="$cf" EXP_M2=1 EXP_FILE=bench WEAPONS=wpn_flamer SETS=${SETS:-profile,single} EXP_OUT=$D/${label}_$i.jsonl \
    pnpm exec vitest run -c agents/graphics-review/v09/c1/vitest.c1.config.ts >/dev/null 2>&1 ) &
done; wait
