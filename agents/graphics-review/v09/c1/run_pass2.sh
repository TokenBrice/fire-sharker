#!/usr/bin/env bash
# c1 pass 2: every measurement re-run on the corrected human bot (bdc69c2). Output: data/camp_bf_*, waves_bf, boss_bf.
set -u
R=agents/graphics-review/v09/c1/run_camp.sh
S96=$(seq -s, 101 101 9696); S48=$(seq -s, 101 101 4848); S24=$(seq -s, 101 101 2424)
B1M=7840,14500,8000,15500,19400,20500,24200,12400,10700; B1T=5400,8100,5400,5400,6000,6000,6000,6000,7200
# wave A: sizing + clears on the final tree
SEEDS=$S96 $R bf_cl_fs96 classic average wpn_flamer 6 &
SEEDS=$S24 $R bf_cl_avg24 classic average "wpn_beam wpn_spread wpn_seeker wpn_flame" 3 &
SEEDS=$S48 $R bf_core_avg48 core average "wpn_flamer wpn_beam wpn_spread" 6 &
SEEDS=$S24 $R bf_core_avg24 core average "wpn_seeker wpn_flame" 3 &
wait; echo WAVE_A_DONE
# wave B: skilled, criteria 2-5 references, waves, boss proxy
$R bf_cl_sk12 classic skilled "wpn_flamer wpn_beam wpn_spread wpn_seeker wpn_flame" 2 &
$R bf_core_sk12 core skilled "wpn_flamer wpn_beam wpn_spread wpn_seeker wpn_flame" 2 &
CF=pre09 SEEDS=$S96 BOSS_MULT=$B1M TIMEOUT=$B1T $R bf_cl96_pre09_b1hp classic average wpn_flamer 4 &
SEEDS=$S96 BOSS_MULT=$B1M TIMEOUT=$B1T $R bf_cl96_c1_b1hp classic average wpn_flamer 4 &
CF=pre09 SEEDS=$S48 $R bf_core48_pre09 core average wpn_flamer 6 &
agents/graphics-review/v09/c1/run_waves.sh bf "pre09 cur" &
agents/graphics-review/v09/c1/run_boss.sh bf "pre09 cur" &
wait; echo ALLDONE
