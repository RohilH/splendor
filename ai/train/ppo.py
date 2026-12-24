"""Masked PPO self-play for one player count. Resumable: python ppo.py --n 2 --out DIR"""
import argparse, ctypes, glob, json, os, random, time
import numpy as np, torch, torch.nn.functional as F
from model import LIB, NA, OBS, Net

ap = argparse.ArgumentParser()
ap.add_argument("--n", type=int, required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--init", help="checkpoint .pt to warm start from")
ap.add_argument("--h", type=int, default=320)
ap.add_argument("--games", type=int, default=2048)
ap.add_argument("--hours", type=float, default=1.0)
ap.add_argument("--threads", type=int, default=1)
ap.add_argument("--lr", type=float, default=5e-4)
ap.add_argument("--lr-end", type=float, default=1e-4)
ap.add_argument("--ent", type=float, default=0.01)
ap.add_argument("--ent-end", type=float, default=0.002)
ap.add_argument("--epochs", type=int, default=2)
ap.add_argument("--mb", type=int, default=4096)
ap.add_argument("--lam", type=float, default=0.95)
ap.add_argument("--clip", type=float, default=0.2)
ap.add_argument("--pool", type=float, default=0.2)
ap.add_argument("--perm", type=float, default=0.0)
ap.add_argument("--seed", type=int, default=1)
a = ap.parse_args()

torch.set_num_threads(a.threads)
os.makedirs(a.out, exist_ok=True)
net = Net(a.h)
opt = torch.optim.Adam(net.parameters(), lr=a.lr, eps=1e-5)
it = samples = games = 0; used = 0.0
ck = f"{a.out}/latest.pt"
if os.path.exists(ck):
    d = torch.load(ck); net.load_state_dict(d["net"]); opt.load_state_dict(d["opt"])
    it, samples, games, used = d["it"], d["samples"], d["games"], d["used"]
elif a.init:
    net.load_state_dict(torch.load(a.init)["net"])
rnd = random.Random(a.seed * 1000 + it)
cap = a.games * 60 * a.n
B = dict(obs=np.empty((cap, OBS), np.int8), mask=np.empty((cap, NA), np.uint8), act=np.empty(cap, np.int32), logp=np.empty(cap, np.float32),
         adv=np.empty(cap, np.float32), ret=np.empty((cap, 4), np.float32), val=np.empty(cap, np.float32))
P = lambda x: x.ctypes.data_as(ctypes.c_void_p)
F32 = ctypes.c_float
st = np.zeros(6)
last = time.time(); next_save = 0; n = a.n
while used < a.hours * 3600:
    fr = used / (a.hours * 3600)
    lr = a.lr + (a.lr_end - a.lr) * fr; ent = a.ent + (a.ent_end - a.ent) * fr
    for g in opt.param_groups: g["lr"] = lr
    snaps = sorted(glob.glob(f"{a.out}/snap_*.bin"))
    pool = ["planner"]
    if snaps: pool += [f"net:{s}:1" for s in rnd.sample(snaps[-20:], min(3, len(snaps)))]
    fp = net.flat_params(); t0 = time.time()
    k = LIB.sp_rollout(ctypes.c_int64(n), ctypes.c_int64(a.games), ctypes.c_int64(a.h), P(fp), ctypes.c_int64(len(fp)), ",".join(pool).encode(), F32(a.pool), F32(a.perm), F32(a.lam),
                       ctypes.c_uint64(a.seed * 1000003 + it), ctypes.c_int64(a.threads), ctypes.c_int64(cap), *[P(B[x]) for x in ("obs", "mask", "act", "logp", "adv", "ret", "val")], P(st), b"", F32(0), None)
    t1 = time.time()
    T = {x: torch.from_numpy(v[:k]) for x, v in B.items()}
    pol = T["act"] >= 0
    ad = T["adv"][pol]; T["adv"][pol] = (ad - ad.mean()) / (ad.std() + 1e-8)
    ev = 1 - ((T["ret"][:, 0] - T["val"]).var() / T["ret"][:, 0].var()).item()
    logs = []
    for ep in range(a.epochs):
        for ix in torch.randperm(k).split(a.mb):
            if len(ix) < a.mb // 2: continue
            lg, v = net(T["obs"][ix])
            pm = pol[ix]
            vl = -(T["ret"][ix, :n] * F.log_softmax(v[:, :n], 1)).sum(1).mean()
            lp = F.log_softmax(lg.masked_fill(T["mask"][ix] == 0, -1e9), 1)
            H = -(lp.exp() * lp).sum(1)[pm].mean()
            nl = lp.gather(1, T["act"][ix].clamp(min=0).long()[:, None]).squeeze(1)[pm]
            lr_ = nl - T["logp"][ix][pm]; ra = lr_.exp(); A = T["adv"][ix][pm]
            pl = -torch.min(ra * A, ra.clamp(1 - a.clip, 1 + a.clip) * A).mean()
            loss = pl + vl - ent * H
            opt.zero_grad(); loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step()
            logs.append((pl.item(), vl.item(), H.item(), ((ra - 1) - lr_).mean().item()))
    it += 1; samples += k; games += int(st[0]); now = time.time(); used += now - last; last = now
    m = np.mean(logs, 0)
    row = dict(it=it, h=round(used / 3600, 4), samples=samples, games=games, plies=round(st[1] / st[0], 1), rounds=round(st[2] / st[0], 2), capped=int(st[3]),
               pool_win=round(st[5] / max(st[4], 1), 3), ploss=round(m[0], 4), vloss=round(m[1], 4), ent=round(m[2], 3), kl=round(m[3], 4), ev=round(ev, 3), t_roll=round(t1 - t0, 1), t_learn=round(now - t1, 1), lr=round(lr, 6))
    open(f"{a.out}/log.jsonl", "a").write(json.dumps(row) + "\n")
    if used >= next_save:
        torch.save(dict(net=net.state_dict(), opt=opt.state_dict(), it=it, samples=samples, games=games, used=used, h=a.h), ck + ".tmp"); os.replace(ck + ".tmp", ck)
        net.save_bin(f"{a.out}/snap_{int(used):06d}.bin"); next_save = used + 240
torch.save(dict(net=net.state_dict(), opt=opt.state_dict(), it=it, samples=samples, games=games, used=used, h=a.h), ck)
net.save_bin(f"{a.out}/final.bin")
