#!/usr/bin/env bash
# Boss grid for e1 step 2: 4 boss cells x WEAPONS (default all 5) x SEEDS (default 1,2,3), par builds, m2 boss harness. Usage: boss_grid.sh <out.jsonl> [EXP_ROOT]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../../.." && pwd); out=$1; : > "$out"
for cell in ${CELLS:-classic_s2:4 sec_2_azure_armada:6 classic_s3:5 sec_1_emerald_foothills:3}; do
  tmp=$(mktemp)
  (cd "$repo" && EXP_ROOT=${2:-$repo} EXP_FILE=m2/boss EXP_OUT=$tmp STAGES=${cell%%:*} LEVELS=${cell##*:} MASKS=par SEEDS=${SEEDS:-1,2,3} WEAPONS=${WEAPONS:-wpn_flamer,wpn_beam,wpn_spread,wpn_seeker,wpn_flame} \
    pnpm exec vitest run -c "$here/vitest.e1.config.ts" >/dev/null)
  cat "$tmp" >> "$out"; rm -f "$tmp"
done
