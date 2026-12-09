#!/usr/bin/env bash
# Usage (from the repo root of the tree to measure): <g1>/run_camp.sh <out.jsonl> <campaign> "<presets>" "<weapons>" "<threats>" [shards-per-cell]
# Seeds (default 24: 101…2424) are split into N shards per cell (default 2); cells run in parallel, PAR at a time.
set -u
out=$1; camp=$2; presets=$3; weapons=$4; threats=$5; shards=${6:-2}; par=${PAR:-14}
: > "$out"
all=${SEEDS:-101,202,303,404,505,606,707,808,909,1010,1111,1212,1313,1414,1515,1616,1717,1818,1919,2020,2121,2222,2323,2424}
IFS=, read -ra S <<< "$all"
for t in $threats; do for p in $presets; do for w in $weapons; do for ((k=0; k<shards; k++)); do
  sub=(); for ((i=k; i<${#S[@]}; i+=shards)); do sub+=("${S[i]}"); done
  ss=$(IFS=,; echo "${sub[*]}")
  while (( $(jobs -rp | wc -l) >= par )); do wait -n; done
  EXP_FILE=campaign CAMPAIGN=$camp PRESET=$p WEAPON=$w THREAT=$t SEEDS=$ss EXP_OUT=$out \
    pnpm exec vitest run -c agents/graphics-review/v09/g1/vitest.g1.config.ts >/dev/null 2>&1 &
done; done; done; done; wait; wc -l "$out"
