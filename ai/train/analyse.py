"""Turns study logs (ai/sim/src/bin/study.rs) into docs/strategy-data.json figures.
python analyse.py out.json label=path.jsonl ...   (label: 2p, 3p, 4p, or any)"""
import json, sys
from collections import defaultdict
import numpy as np

G = ["white", "blue", "green", "red", "black"]
import re, os
SRC = open(os.path.join(os.path.dirname(__file__), "../sim/src/cards.rs")).read()
CARDS = [tuple(int(x) for x in re.findall(r"\d+", l)) for l in re.findall(r"\((\d.*?)\),", SRC)]
NOBLES = [tuple(int(x) for x in re.findall(r"\d+", l)) for l in re.findall(r"^    \[(.*?)\]", SRC, re.M)]
name = lambda c: f"L{CARDS[c][0]} {G[CARDS[c][2]]} {CARDS[c][1]}pt cost " + "+".join(f"{v}{G[k]}" for k, v in enumerate(CARDS[c][3:]) if v)
r2 = lambda x: round(float(x), 3)
def ms(v):
    v = np.asarray(v, float); return [r2(v.mean()), r2(1.96 * v.std() / max(1, np.sqrt(len(v))))]

def analyse(path):
    R = [json.loads(l) for l in open(path)]
    n = max(r["s"] for r in R) + 1; base = 1 / n
    w = np.array([r["w"] for r in R]); W = w > 0.99; L = w < 0.01
    o = dict(players=n, games=len(R) // n, baseline=r2(base))
    o["win_by_seat"] = [ms([r["w"] for r in R if r["s"] == s]) for s in range(n)]
    rounds = np.array([r["r"] for r in R if r["s"] == 0]); o["rounds"] = dict(mean=ms(rounds), p10=int(np.percentile(rounds, 10)), p50=int(np.percentile(rounds, 50)), p90=int(np.percentile(rounds, 90)))
    f = {}
    def cmp(k, g):
        v = np.array([g(r) for r in R], float); f[k] = dict(winner=ms(v[W]), loser=ms(v[L]))
    cmp("points", lambda r: r["pts"]); cmp("cards", lambda r: r["cards"]); cmp("nobles", lambda r: r["nob"])
    for l in range(3): cmp(f"cards_L{l+1}", lambda r: r["lc"][l]); cmp(f"points_L{l+1}", lambda r: r["lp"][l])
    cmp("reserves", lambda r: sum(r["res"]) + sum(r["blind"])); cmp("blind_reserves", lambda r: sum(r["blind"]))
    for l in range(3): cmp(f"reserves_L{l+1}", lambda r: r["res"][l] + r["blind"][l])
    cmp("first_reserve_round", lambda r: r["fres"] + 1 if r["fres"] >= 0 else np.nan)
    v = np.array([r["fres"] + 1 if r["fres"] >= 0 else np.nan for r in R]); f["first_reserve_round"] = dict(winner=ms(v[W & ~np.isnan(v)]), loser=ms(v[L & ~np.isnan(v)]))
    cmp("gold_taken", lambda r: r["gin"]); cmp("gold_spent", lambda r: r["gout"]); cmp("take3", lambda r: r["take3"]); cmp("double", lambda r: r["dbl"])
    cmp("tokens_returned", lambda r: r["back"]); cmp("denying_reserves", lambda r: r["deny"]); cmp("avg_tokens_held", lambda r: r["tok"]); cmp("unbought_reserves", lambda r: r["left"])
    cmp("cards_after_round10", lambda r: r["c10"]); cmp("points_after_round10", lambda r: r["p10"]); cmp("cards_after_round15", lambda r: r["c15"]); cmp("points_after_round15", lambda r: r["p15"])
    cmp("colours_owned_evenness", lambda r: min(r["bonus"]))
    o["features"] = f
    pt = np.array([[*r["lp"], 3 * r["nob"]] for r in R], float); o["winner_point_share"] = dict(zip(["L1", "L2", "L3", "nobles"], [r2(x) for x in pt[W].sum(0) / pt[W].sum()]))
    o["winner_nobles_dist"] = {str(k): r2(np.mean([r["nob"] == k for r, x in zip(R, W) if x])) for k in range(4)}
    o["win_by_nobles"] = {str(k): dict(n=int(sum(r["nob"] == k for r in R)), win=ms([r["w"] for r in R if r["nob"] == k])) for k in range(4) if any(r["nob"] == k for r in R)}
    cats = ["take 3", "take 2 same", "take fewer", "reserve L1", "reserve L2", "reserve L3", "blind L1", "blind L2", "blind L3", "buy", "pass"]
    o["opening"] = {cats[k]: dict(share=r2(np.mean([r["first"] == k for r in R])), win=ms([r["w"] for r in R if r["first"] == k])) for k in range(11) if sum(r["first"] == k for r in R) > 30}
    o["reserve_count_win"] = {str(k): dict(share=r2(np.mean([min(6, sum(r["res"]) + sum(r["blind"])) == k for r in R])), win=ms([r["w"] for r in R if min(6, sum(r["res"]) + sum(r["blind"])) == k])) for k in range(7) if sum(min(6, sum(r["res"]) + sum(r["blind"])) == k for r in R) > 30}
    rt = np.concatenate([r["rt"] for r in R if r["rt"]]) if any(r["rt"] for r in R) else np.array([]); o["reserve_round_hist"] = np.histogram(rt, bins=[0, 5, 10, 15, 20, 25, 30, 100])[0].tolist()
    # pick rate per card: bought / shown, how soon, and win rate when bought in rounds 1-12
    shown = np.zeros(90); 
    for r in R:
        if "seen" in r:
            for l in r["seen"]:
                for c in l: shown[c] += 1
    bought = np.zeros(90); early = defaultdict(list); reserved = np.zeros(90)
    for r in R:
        for c, t, rs in r["buys"]:
            bought[c] += 1; reserved[c] += rs
            if t < 12: early[c].append(r["w"])
    X = np.zeros((len(R), 90)); 
    for i, r in enumerate(R):
        for c, t, _ in r["buys"]:
            if t < (12 if CARDS[c][0] == 1 else 20): X[i, c] = 1
    s1 = np.array([[r["s"] == k for k in range(1, n)] for r in R], float)
    A = np.hstack([X, s1, np.ones((len(R), 1))]); beta = np.linalg.solve(A.T @ A + 5 * np.eye(A.shape[1]), A.T @ w)
    res = w - A @ beta; se = np.sqrt(np.diag(np.linalg.inv(A.T @ A + 5 * np.eye(A.shape[1]))) * res.var())
    o["cards"] = sorted([dict(id=c, card=name(c), shown=int(shown[c]), bought_rate=r2(bought[c] / max(1, shown[c])), from_reserve=r2(reserved[c] / max(1, bought[c])), early_buys=int(X[:, c].sum()), regression=[r2(beta[c]), r2(1.96 * se[c])]) for c in range(90)], key=lambda d: -d["bought_rate"])
    o["bonus_colours_winner"] = dict(zip(G, [ms([r["bonus"][k] for r, x in zip(R, W) if x]) for k in range(5)])); o["bonus_colours_loser"] = dict(zip(G, [ms([r["bonus"][k] for r, x in zip(R, L) if x]) for k in range(5)]))
    # archetypes: k-means on standardised style features (no outcome used)
    S = np.array([[r["lc"][0], r["lp"][1], r["lp"][2], 3 * r["nob"], sum(r["res"]) + sum(r["blind"]), r["c10"]] for r in R], float)
    Z = (S - S.mean(0)) / S.std(0); rng = np.random.default_rng(0); best = None
    for _ in range(8):
        C = Z[rng.choice(len(Z), 4, replace=False)]
        for _ in range(60):
            a = ((Z[:, None] - C[None]) ** 2).sum(2).argmin(1); C = np.array([Z[a == k].mean(0) if (a == k).any() else C[k] for k in range(4)])
        e = ((Z - C[a]) ** 2).sum()
        if best is None or e < best[0]: best = (e, a)
    a = best[1]; cols = ["L1 cards", "L2 points", "L3 points", "noble points", "reserves", "cards by round 10"]
    o["clusters"] = [dict(share=r2((a == k).mean()), win=ms(w[a == k]), total_cards=r2(np.mean([R[i]["cards"] for i in np.where(a == k)[0]])), game_rounds=r2(np.mean([R[i]["r"] for i in np.where(a == k)[0]])), **{c: r2(S[a == k, j].mean()) for j, c in enumerate(cols)}) for k in range(4)]
    return o

if __name__ == "__main__":
    out = {}
    for x in sys.argv[2:]:
        k, p = x.split("=", 1); out[k] = analyse(p)
    json.dump(out, open(sys.argv[1], "w"), indent=1)
