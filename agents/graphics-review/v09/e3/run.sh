#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/e3/run.sh <label>  -> data/<label>.jsonl (8 parallel shards)
set -u
label=$1; out=agents/graphics-review/v09/e3/data/$label.jsonl; : > "$out"
for p in average skilled; do for w in wpn_flamer wpn_beam wpn_spread wpn_flame; do
  PRESET=$p WEAPON=$w EXP_OUT=$out pnpm exec vitest run -c agents/graphics-review/v09/e3/vitest.e3.config.ts agents/graphics-review/v09/e3/coreClear.exp.ts >/dev/null 2>&1 &
done; done; wait; wc -l "$out"
