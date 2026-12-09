#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/d1/run.sh <label> <exp: diag|campaign> "<weapons>" [shards-per-weapon]
#   env passed through: CAMPAIGN (campaign exp: core|classic), PRESET, CF, PLANE_OVERRIDE, BOT, MAXSEC, SEEDS.
#   SEEDS default: 101*k, k = 1..24. Output: agents/graphics-review/v09/d1/data/<label>.jsonl
set -u
label=$1; exp=$2; weapons=$3; shards=${4:-4}
out=$PWD/agents/graphics-review/v09/d1/data/$label.jsonl; : > "$out"
all=${SEEDS:-$(python3 -c "print(','.join(str(101*k) for k in range(1,25)))")}
IFS=, read -ra S <<< "$all"
for w in $weapons; do for ((k=0; k<shards; k++)); do
  sub=(); for ((i=k; i<${#S[@]}; i+=shards)); do sub+=("${S[i]}"); done
  ss=$(IFS=,; echo "${sub[*]}")
  WEAPON=$w TAG=$label SEEDS=$ss EXP_OUT=$out EXP_FILE=$exp \
    pnpm exec vitest run -c agents/graphics-review/v09/d1/vitest.d1.config.ts >"${LOGDIR:-/tmp}/d1_${label}_${w}_${k}.log" 2>&1 &
done; done; wait; wc -l "$out"
