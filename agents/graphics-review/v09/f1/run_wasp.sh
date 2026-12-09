#!/usr/bin/env bash
# f1 Wasp boss-multiplier sweep (run from a tree root whose SEEKER_BOSS_PART_DAMAGE_BPS is the value under test).
# Usage: agents/graphics-review/v09/f1/run_wasp.sh <label> [preset] [seeds]   -> data/camp_<label>_{cl,core}.jsonl
set -u
label=$1; preset=${2:-average}; S=${3:-$(seq -s, 101 101 2424)}
SEEDS=$S agents/graphics-review/v09/f1/run_camp.sh ${label}_cl classic $preset wpn_seeker 4 &
SEEDS=$S agents/graphics-review/v09/f1/run_camp.sh ${label}_core core $preset wpn_seeker 4 &
wait
