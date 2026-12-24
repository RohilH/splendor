"""Turns a 2-player checkpoint into a starting point for 3/4 players: weights that read the
single opponent are shared out over all opponents. python warm.py in.pt out.pt <players>"""
import sys, torch
from model import NG, DC, NPOOL
src, dst, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
d = torch.load(src); s = d.get("ema", d["net"]); k = n - 1
def share(w, cols):  # w: [out, in]; cols: input index lists of opponents 1..3
    first = w[:, cols[0]].clone()
    for i, c in enumerate(cols): w[:, c] = first / k if i < k else 0
t = s["t1.weight"]; t[:, 9] = 0
share(t, [list(range(47 + 51 * r, 47 + 51 * (r + 1))) for r in (1, 2, 3)])
share(t, [list(range(NG + (3 + r) * DC, NG + (4 + r) * DC)) for r in (1, 2, 3)])
share(s["c1.weight"], [[33 + r] for r in (1, 2, 3)]); share(s["c1.weight"], [[36 + r] for r in (1, 2, 3)])
share(s["n1.weight"], [[11 + r] for r in (1, 2, 3)])
for x in ("v2.weight", "v2.bias"):
    for r in (2, 3): s[x][r] = s[x][1]
torch.save(dict(net=s, h=d["h"]), dst)
