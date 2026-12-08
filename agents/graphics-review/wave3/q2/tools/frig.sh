#!/bin/sh
# q2: frigate hull + 3 turrets (aiming down) on the S10 ground and the S3 sea, 3x
cd "$(dirname "$0")/../../../../.." && S=${1:-/tmp}
F="v8l_sky_frigate_hull+v8l_sky_frigate_turret_d08@0,31+v8l_sky_frigate_turret_d07@-10,-27+v8l_sky_frigate_turret_d09@10,-27"
node agents/graphics-review/wave3/q2/tools/extract.mjs c-seaair --bg '#3a3328' --out $S/frigA.png --scale 3 --cols 2 $F v8l_missile_corvette_hull+v8l_missile_corvette_turret_d08@0,11 >/dev/null
node agents/graphics-review/wave3/q2/tools/extract.mjs c-seaair --bg '#043556' --out $S/frigB.png --scale 3 --cols 2 $F v8l_slag_minelayer >/dev/null
node agents/graphics-review/wave3/q2/tools/montage.mjs --out $S/frig.png --cols 2 $S/frigA.png $S/frigB.png
