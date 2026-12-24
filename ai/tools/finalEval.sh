#!/bin/bash
# finalEval.sh <dir with final2.bin final3.bin final4.bin and history checkpoints> <arena binary>
# Final benchmark on seeds never used while tuning. Prints one line per match.
cd "$1"; A=$2; EXP="s=${SIMS:-1200}"
for n in 2 3 4; do F=final$n.bin
  D=$((n==2?6000:n==3?4000:3000))
  for b in random heuristic planner net:hist/start$n.bin net:hist/ppo$n.bin net:hist/quarter$n.bin net:hist/half$n.bin; do $A $n $D net:$F $b 9001 3; done
  $A $n $((D/2)) planner heuristic 9002 3
done
for f in "3 2 512" "4 2 512" "3 2 0" "4 2 0" "4 3 1024" "4 3 0" "2 3 0" "2 4 0" "3 4 0"; do set -- $f
  $A $1 3000 net:final$2.bin:0:$3 net:final$1.bin 9003 3; done
