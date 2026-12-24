"""Collects evaluation output (see ai/tools/jobs.sh) into docs/strategy-data.json.
python report.py <out dir> <strategy-data.json>"""
import glob, json, os, re, sys
import numpy as np
from analyse import analyse, G
D, dst = sys.argv[1], sys.argv[2]
def match(p):
    m = re.search(r"(\d)p .*?: ([\d.]+)% \+- ([\d.]+) .*base ([\d.]+)% rounds ([\d.]+)", open(p).read()) if os.path.exists(p) else None
    return dict(win_pct=float(m[2]), ci95=float(m[3]), baseline_pct=float(m[4]), rounds=float(m[5])) if m else None
def share(p):
    if not os.path.exists(p): return None
    w = [json.loads(l) for l in open(p)]; w = np.array([r["w"] for r in w if r["h"]])
    return [round(100 * w.mean(), 1), round(196 * w.std() / np.sqrt(len(w)), 1)] if len(w) else None
BANS = {1: "never reserves", 2: "never reserves face down", 4: "never takes two of a colour", 8: "never buys level 1 cards from the board", 16: "never buys level 2 cards from the board",
        32: "never buys level 3 cards from the board", 64: "ignores the nobles", 128: "reserves only level 3 cards", 256: "never reserves level 3 cards"}
FIRST = {0: "take three", 1: "take two of a colour", 3: "reserve level 1", 4: "reserve level 2", 5: "reserve level 3", 6: "blind level 1", 7: "blind level 2", 8: "blind level 3"}
out = dict(about="Self-play of the final networks. All +- values are 95% confidence intervals from sampling only. 'expert_self_play' uses 100 search iterations per decision, 'network_self_play' the raw network at temperature 0.25.", players={})
for n in (2, 3, 4):
    o = {}
    o["strength"] = {os.path.basename(p).split("_")[0] + " vs " + (os.path.basename(p).split(".", 1)[1] if "." in os.path.basename(p) else {"medium": "original heuristic", "deep": "expert at 400 iterations"}[os.path.basename(p).split("_")[0]]): match(p)
                     for k in ("hard", "medium", "expert1500", "expert1500b", "expert400", "deep") for p in sorted(glob.glob(f"{D}/{k}_{n}*")) if match(p)}
    o["handicaps_one_seat_vs_unrestricted"] = {BANS[b]: match(f"{D}/ban{b}_{n}") for b in BANS if match(f"{D}/ban{b}_{n}")}
    o["head_start_win_pct"] = {k: v for k, v in {**{f"one free {G[i]} bonus": share(f"{D}/h_bonus{i}_{n}.jsonl") for i in range(5)}, "one free gold": share(f"{D}/h_gold1_{n}.jsonl"), "one free point": share(f"{D}/h_point1_{n}.jsonl"), "three free points": share(f"{D}/h_point3_{n}.jsonl")}.items() if v}
    o["forced_first_move_win_pct"] = {FIRST[i]: v for i in FIRST if (v := share(f"{D}/h_first{i}_{n}.jsonl"))}
    for k, f in (("expert_self_play", "search"), ("network_self_play", "raw")):
        if os.path.exists(f"{D}/{f}_{n}.jsonl") and os.path.getsize(f"{D}/{f}_{n}.jsonl"): o[k] = analyse(f"{D}/{f}_{n}.jsonl")
    out["players"][str(n)] = o
json.dump(out, open(dst, "w"), indent=1)
