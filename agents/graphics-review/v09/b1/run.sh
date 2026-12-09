#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/b1/run.sh <label> <campaign> "<presets>" "<weapons>" [shards-per-cell]
#   extra env (BOSS_MULT, TIMEOUT, SEEDS) is passed through to campaign.exp.ts.
# Output: agents/graphics-review/v09/b1/data/<label>.jsonl. Seeds are split into N shards per cell (default 3).
set -u
label=$1; camp=$2; presets=$3; weapons=$4; shards=${5:-3}
out=agents/graphics-review/v09/b1/data/$label.jsonl; : > "$out"
all=${SEEDS:-101,202,303,404,505,606,707,808,909,1010,1111,1212}
IFS=, read -ra S <<< "$all"
for p in $presets; do for w in $weapons; do for ((k=0; k<shards; k++)); do
  sub=(); for ((i=k; i<${#S[@]}; i+=shards)); do sub+=("${S[i]}"); done
  ss=$(IFS=,; echo "${sub[*]}")
  CAMPAIGN=$camp PRESET=$p WEAPON=$w TAG=$label SEEDS=$ss EXP_OUT=$out \
    pnpm exec vitest run -c agents/graphics-review/v09/b1/vitest.b1.config.ts agents/graphics-review/v09/b1/campaign.exp.ts >/dev/null 2>&1 &
done; done; done; wait; wc -l "$out"
