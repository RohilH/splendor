"""Rust forward pass must match PyTorch: compares logp/values from a rollout."""
import ctypes, numpy as np, torch, torch.nn.functional as F, sys
from model import *
torch.manual_seed(0)
net = Net(320)
for m in (net.flat, net.qo, net.ro, net.v2): torch.nn.init.normal_(m.weight, std=0.3)
for n in (2, 3, 4):
    cap = 40000; P = lambda x: x.ctypes.data_as(ctypes.c_void_p)
    B = [np.empty((cap, OBS), np.int8), np.empty((cap, NA), np.uint8), np.empty(cap, np.int32), np.empty(cap, np.float32), np.empty(cap, np.float32), np.empty((cap, 4), np.float32), np.empty(cap, np.float32)]
    fp = net.flat_params(); st = np.zeros(6); f = ctypes.c_float; i = ctypes.c_int64
    k = LIB.sp_rollout(i(n), i(100), i(320), P(fp), i(len(fp)), b"", f(0), f(0.5), f(0.95), ctypes.c_uint64(5), i(1), i(cap), *[P(x) for x in B], P(st), b"", f(0), None)
    with torch.no_grad(): lg, v = net(torch.from_numpy(B[0][:k]))
    lp = F.log_softmax(lg.masked_fill(torch.from_numpy(B[1][:k]) == 0, -1e9), 1)
    a = torch.from_numpy(B[2][:k]); ok = a >= 0
    d1 = (lp.gather(1, a.clamp(min=0).long()[:, None])[:, 0] - torch.from_numpy(B[3][:k]))[ok].abs().max().item()
    d2 = (F.softmax(v[:, :n], 1)[:, 0] - torch.from_numpy(B[6][:k])).abs().max().item()
    print(n, k, st, "max diff", d1, d2); assert d1 < 1e-3 and d2 < 1e-4
