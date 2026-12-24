#!/bin/bash
# jobs.sh <n>: prints the final evaluation and strategy-study jobs for one player count, one per line.
# Run them in a directory with final<n>.bin, history checkpoints in hist/, an out/ folder and copies
# of the arena and study binaries: ./jobs.sh 2 | xargs -d "\n" -P 4 -I{} bash -c "{}"
n=$1; A=./arena_f; F=final$n.bin; E="mcts:$F"
d15=$((n==2?120:n==3?80:60)); d4=$((n==2?300:n==3?200:150)); db=$((n==2?250:n==3?150:110))
for b in random heuristic planner net:hist/ppo$n.bin net:hist/q$n.bin net:hist/h$n.bin; do echo "$A $n $((n==2?6000:n==3?4000:3000)) net:$F $b 9001 1 > out/hard_$n.${b//[:\/]/_}"; done
echo "$A $n 4000 planner heuristic 9002 1 > out/medium_$n"
for s in 1500 400; do d=$((s==1500?d15:d4)); for b in net:$F planner; do echo "$A $n $d '$E:s=$s' $b 9004 1 > out/expert${s}_$n.${b//[:\/]/_}"; done; done
# a second batch with new deals, pooled with the first in the README
echo "$A $n $((n==2?200:n==3?100:80)) '$E:s=1500' net:$F 9006 1 > out/expert1500b_$n.net_final$n.bin"
echo "$A $n $((d15*2/3)) '$E:s=1500' '$E:s=400' 9005 1 > out/deep_$n"
for b in 1 2 4 8 16 32 64 128 256; do echo "$A $n $db '$E:s=100;ban=$b' '$E:s=100' 9100 1 > out/ban${b}_$n"; done
echo "./study_f $n $((n==2?2400:n==3?1500:1000)) '$E:s=100' 9200 1 > out/search_$n.jsonl"
echo "./study_f $n 20000 net:$F:0.25 9201 1 > out/raw_$n.jsonl"
for h in bonus0 bonus1 bonus2 bonus3 bonus4 gold1 point1 point3 first0 first1 first3 first4 first5 first6 first7 first8; do echo "./study_f $n 12000 net:$F:0.25 9300 1 $h > out/h_${h}_$n.jsonl"; done
