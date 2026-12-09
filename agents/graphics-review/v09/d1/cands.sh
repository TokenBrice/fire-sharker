#!/usr/bin/env bash
# Usage (repo root): agents/graphics-review/v09/d1/cands.sh "<label>|<CF>" ...
# For each Lancer candidate: Core `average` campaign on 24 seeds (cand_core_<label>), Classic `average` on 12 seeds
# (cand_classic_<label>), and the S1..S2 diag runner on 24 seeds (cand_diag_<label>). Extra env (BOTFIX, BOT) passes through.
set -u
R=agents/graphics-review/v09/d1/run.sh
S12=101,202,303,404,505,606,707,808,909,1010,1111,1212
for c in "$@"; do
  l=${c%%|*}; cf=${c#*|}
  CF="$cf" CAMPAIGN=core PRESET=average $R cand_core_$l campaign wpn_beam 6 &
  CF="$cf" CAMPAIGN=classic PRESET=average SEEDS=$S12 $R cand_classic_$l campaign wpn_beam 3 &
  CF="$cf" $R cand_diag_$l diag wpn_beam 2 &
done; wait
