#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/c1/run_waves.sh <label> "<cf1> <cf2> ..."  (m2 waves harness, Fire Shark)
# One process per CF x stage. Output: agents/graphics-review/v09/c1/data/waves_<label>.jsonl (field `cf` = CF, '' = cur).
set -u
label=$1; cfs=$2; out=agents/graphics-review/v09/c1/data/waves_$label.jsonl; tmp=$(mktemp -d); i=0
stages=${STAGES:-sec_1_emerald_foothills sec_2_azure_armada sec_4_scorched_dune classic_s1 classic_s4 classic_s8}
for cf in $cfs; do for st in $stages; do i=$((i+1)); c=$cf; [ "$c" = cur ] && c=
  ( CF=$c TREE="$cf" STAGES=$st EXP_M2=1 EXP_FILE=waves WEAPONS=wpn_flamer BOTS=${BOTS:-human} SEEDS=${SEEDS:-1,2,3} EXP_OUT=$tmp/$i.jsonl \
    pnpm exec vitest run -c agents/graphics-review/v09/c1/vitest.c1.config.ts >/dev/null 2>&1 ) &
done; done; wait; cat $tmp/*.jsonl > "$out"; rm -rf "$tmp"; wc -l "$out"
