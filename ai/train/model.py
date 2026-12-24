"""Policy/value network. Mirrors ai/sim/src/net.rs and shared/ai/net.ts."""
import ctypes, os
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F

LIB = ctypes.CDLL(os.environ.get("SPLENDOR_LIB") or os.path.join(os.path.dirname(__file__), "../sim/target/release/libsplendor_sim.so"))
_d = (ctypes.c_int64 * 7)()
LIB.sp_dims(_d)
NG, NC, EC, NN, EN, OBS, NA = list(_d)
_s = np.zeros(OBS, np.float32)
LIB.sp_scales(_s.ctypes.data_as(ctypes.c_void_p))
DC, DN, NFLAT, NPOOL, DV = 64, 32, 40, 7, 64
POOL_OF = torch.tensor([e // 4 if e < 12 else 3 + (e - 12) // 3 for e in range(EC)])
ORDER = ["c1", "c2", "n1", "t1", "t2", "flat", "qh", "qc", "qo", "rh", "rn", "ro", "v1", "v2"]


class Net(nn.Module):
    def __init__(self, h=320):
        super().__init__()
        self.h = h
        L = nn.Linear
        self.c1, self.c2, self.n1 = L(NC, DC), L(DC, DC), L(NN, DN)
        self.t1, self.t2 = L(NG + NPOOL * DC + DN, h), L(h, h)
        self.flat = L(h, NFLAT)
        self.qh, self.qc, self.qo = L(h, DC), L(DC, DC), L(DC, 2)
        self.rh, self.rn, self.ro = L(h, DN), L(DN, DN), L(DN, 1)
        self.v1, self.v2 = L(h, DV), L(DV, 4)
        for m in (self.flat, self.qo, self.ro, self.v2):
            nn.init.normal_(m.weight, std=0.01); nn.init.zeros_(m.bias)
        self.register_buffer("scale", torch.from_numpy(_s.copy()), persistent=False)

    def forward(self, obs):  # obs int8 [B, OBS]
        B = obs.shape[0]
        cards = obs[:, NG:NG + EC * NC].reshape(B * EC, NC)
        idx = cards[:, 0].nonzero().squeeze(1)
        r, e = idx // EC, idx % EC
        x = cards[idx].float() * self.scale[NG:NG + NC]
        emb = F.relu(self.c2(F.relu(self.c1(x))))
        pools = torch.zeros(B * NPOOL, DC).index_add(0, r * NPOOL + POOL_OF[e], emb).view(B, NPOOL * DC)
        nob = obs[:, NG + EC * NC:].reshape(B, EN, NN).float() * self.scale[NG + EC * NC:NG + EC * NC + NN]
        ne = F.relu(self.n1(nob))
        t = torch.cat([obs[:, :NG].float() * self.scale[:NG], pools, (ne * nob[:, :, :1]).sum(1)], 1)
        h1 = F.relu(self.t1(t))
        h2 = F.relu(self.t2(h1)) + h1
        v = self.v2(F.relu(self.v1(h2)))
        fl = self.flat(h2)
        s = (e < 15).nonzero().squeeze(1)
        rs, es = r[s], e[s]
        q = self.qo(F.relu(self.qc(emb[s]) + self.qh(h2)[rs]))
        card = torch.zeros(B * 15, 2).index_put((rs * 15 + es,), q).view(B, 15, 2)
        nl = self.ro(F.relu(self.rn(ne) + self.rh(h2)[:, None])).squeeze(2)
        # action order: takes 0-29, buy 30-41, buy reserved 42-44, reserve 45-56, deck 57-59, pass 60, discard 61-66, noble 67-71
        logits = torch.cat([fl[:, :30], card[:, :, 0], card[:, :12, 1], fl[:, 31:34], fl[:, 30:31], fl[:, 34:40], nl], 1)
        return logits, v

    def flat_params(self):
        return np.concatenate([np.concatenate([getattr(self, k).weight.detach().numpy().ravel(), getattr(self, k).bias.detach().numpy()]) for k in ORDER]).astype(np.float32)

    def save_bin(self, path):
        np.concatenate([[np.float32(self.h)], self.flat_params()]).astype(np.float32).tofile(path)
