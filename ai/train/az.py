"""Policy improvement from search (Gumbel AlphaZero style), warm started from a PPO checkpoint.

A fraction of self-play decisions is made by tree search; the network learns the
search policy there, and TD(lambda) outcome targets everywhere.
Resumable: python az.py --n 2 --out DIR --init ppo/latest.pt"""
import argparse, copy, ctypes, glob, json, os, random, signal, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np, torch, torch.nn.functional as F
from model import LIB, NA, OBS, Net

ap = argparse.ArgumentParser()
ap.add_argument("--n", type=int, required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--init", required=True)
ap.add_argument("--games", type=int, default=512)
ap.add_argument("--hours", type=float, default=1.0)
ap.add_argument("--threads", type=int, default=1)
ap.add_argument("--lr", type=float, default=3e-4)
ap.add_argument("--lr-end", type=float, default=5e-5)
ap.add_argument("--search", default="s=32;m=8;g=1")
ap.add_argument("--frac", type=float, default=0.25)
ap.add_argument("--window", type=int, default=6, help="iterations kept in the replay buffer")
ap.add_argument("--passes", type=float, default=2.0, help="average uses of each sample")
ap.add_argument("--mb", type=int, default=2048)
ap.add_argument("--lam", type=float, default=0.97)
ap.add_argument("--pool", type=float, default=0.15)
ap.add_argument("--seed", type=int, default=1)
a = ap.parse_args()

torch.set_num_threads(1)  # parallelism comes from one model replica per thread, which scales better
os.makedirs(a.out, exist_ok=True)
ck = f"{a.out}/latest.pt"
d = torch.load(ck if os.path.exists(ck) else a.init)
net = Net(d["h"]); net.load_state_dict(d["net"])
opt = torch.optim.AdamW(net.parameters(), lr=a.lr, eps=1e-5, weight_decay=1e-4)
it = samples = games = 0; used = 0.0
if os.path.exists(ck): opt.load_state_dict(d["opt"]); it, samples, games, used = d["it"], d["samples"], d["games"], d["used"]
rnd = random.Random(a.seed * 1000 + it)
cap = a.games * 60 * a.n; n = a.n
P = lambda x: x.ctypes.data_as(ctypes.c_void_p)
F32, I = ctypes.c_float, ctypes.c_int64
B = dict(obs=np.empty((cap, OBS), np.int8), mask=np.empty((cap, NA), np.uint8), act=np.empty(cap, np.int32), logp=np.empty(cap, np.float32),
         adv=np.empty(cap, np.float32), ret=np.empty((cap, 4), np.float32), val=np.empty(cap, np.float32))
pi = np.empty((cap, NA), np.float32); st = np.zeros(6)
replay = []; last = time.time(); next_save = 0
ema = {k: v.clone() for k, v in net.state_dict().items()}
if os.path.exists(ck) and "ema" in d: ema = d["ema"]
def snap(path):
    e = Net(net.h); e.load_state_dict(ema); e.save_bin(path)
def save():
    torch.save(dict(net=net.state_dict(), ema=ema, opt=opt.state_dict(), it=it, samples=samples, games=games, used=used, h=net.h), ck + ".tmp"); os.replace(ck + ".tmp", ck)
replicas = [copy.deepcopy(net) for _ in range(a.threads - 1)]
pool_ = ThreadPoolExecutor(a.threads)
def partial_step(m, ix, D):
    lg, v = m(D[0][ix]); s = D[2][ix] > 0
    vl = -(D[3][ix, :n] * F.log_softmax(v[:, :n], 1)).sum(1).mean()
    lp = F.log_softmax(lg[s].masked_fill(D[1][ix][s] == 0, -1e9), 1); t = D[4][ix][s]
    pl = -(t * lp).sum(1).mean(); hs = -(t * t.clamp(min=1e-12).log()).sum(1).mean()
    ((pl + vl) / a.threads).backward()
    return pl.item() - hs.item(), vl.item(), hs.item()
stop = False
def on_term(*_):
    global stop; stop = True
signal.signal(signal.SIGTERM, on_term)  # finish the iteration, save, exit
while used < a.hours * 3600 and not stop:
    fr = used / (a.hours * 3600); lr = a.lr + (a.lr_end - a.lr) * fr
    for g in opt.param_groups: g["lr"] = lr
    snaps = sorted(glob.glob(f"{a.out}/snap_*.bin"))
    pool = [f"net:{s}:1" for s in rnd.sample(snaps[-20:], min(3, len(snaps)))]
    fp = net.flat_params(); t0 = time.time()
    k = LIB.sp_rollout(I(n), I(a.games), I(net.h), P(fp), I(len(fp)), ",".join(pool).encode(), F32(a.pool if pool else 0), F32(0), F32(a.lam),
                       ctypes.c_uint64(a.seed * 2000003 + it), I(a.threads), I(cap), *[P(B[x]) for x in ("obs", "mask", "act", "logp", "adv", "ret", "val")], P(st),
                       a.search.encode(), F32(a.frac), P(pi))
    t1 = time.time()
    replay.append([torch.from_numpy(x[:k].copy()) for x in (B["obs"], B["mask"], B["act"], B["ret"], pi)]); replay = replay[-a.window:]
    D = [torch.cat(x) for x in zip(*replay)]
    N = len(D[0]); steps = max(1, int(k * a.passes / a.mb)); logs = []
    for _ in range(steps):
        ix = torch.randint(0, N, (a.mb,))
        for r in replicas: r.load_state_dict(net.state_dict())
        logs.append(np.mean(list(pool_.map(partial_step, [net] + replicas, ix.chunk(a.threads), [D] * a.threads)), 0))
        for r in replicas:
            for p, q in zip(net.parameters(), r.parameters()): p.grad.add_(q.grad); q.grad = None
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step(); opt.zero_grad()
        with torch.no_grad():
            for kk, vv in net.state_dict().items(): ema[kk].lerp_(vv, 0.005)
    it += 1; samples += k; games += int(st[0]); now = time.time(); used += now - last; last = now
    m = np.mean(logs, 0)
    open(f"{a.out}/log.jsonl", "a").write(json.dumps(dict(it=it, h=round(used / 3600, 4), samples=samples, games=games, plies=round(st[1] / st[0], 1), rounds=round(st[2] / st[0], 2),
        pool_win=round(st[5] / max(st[4], 1), 3), kl=round(m[0], 4), vloss=round(m[1], 4), pi_ent=round(m[2], 3), t_roll=round(t1 - t0, 1), t_learn=round(now - t1, 1), lr=round(lr, 6))) + "\n")
    if used >= next_save: save(); snap(f"{a.out}/snap_{int(used):06d}.bin"); next_save = used + 300
save()
if not stop: snap(f"{a.out}/final.bin")
