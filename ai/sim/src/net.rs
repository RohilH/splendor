//! Batched CPU inference for the policy/value network (see ai/train/model.py).
use crate::game::*;
use crate::obs::*;

pub const DC: usize = 64; // card embedding
pub const DN: usize = 32; // noble embedding
pub const NFLAT: usize = 40; // 30 takes, pass, 3 deck reserves, 6 discards
pub const NPOOL: usize = 7;
pub const DV: usize = 64;
pub const TRUNK_IN: usize = NG + NPOOL * DC + DN;

pub struct Lin { pub i: usize, pub o: usize, pub w: Vec<f32>, pub b: Vec<f32> } // w: o x i row major

impl Lin {
    /// y[b,o] = x[b,i] W^T + b  (accumulates when `add`)
    fn fwd(&self, x: &[f32], y: &mut [f32], n: usize, add: bool) {
        if n == 0 { return; }
        debug_assert!(x.len() >= n * self.i && y.len() >= n * self.o);
        if !add { for r in 0..n { y[r * self.o..(r + 1) * self.o].copy_from_slice(&self.b); } }
        else { for r in 0..n { for (a, b) in y[r * self.o..(r + 1) * self.o].iter_mut().zip(&self.b) { *a += b; } } }
        unsafe {
            gemm::gemm(n, self.o, self.i, y.as_mut_ptr(), 1, self.o as isize, true,
                x.as_ptr(), 1, self.i as isize, self.w.as_ptr(), self.i as isize, 1,
                1.0, 1.0, false, false, false, gemm::Parallelism::None);
        }
    }
}

fn relu(x: &mut [f32]) { for v in x { *v = v.max(0.0); } }

pub struct Net {
    pub h: usize,
    pub blind_opps: bool, // 2p net used at a bigger table: see `project`
    scale: Vec<f32>,
    c1: Lin, c2: Lin, n1: Lin, t1: Lin, t2: Lin,
    flat: Lin, qh: Lin, qc: Lin, qo: Lin, rh: Lin, rn: Lin, ro: Lin, v1: Lin, v2: Lin,
}

/// (name, in, out) for every layer, in serialisation order.
pub fn layout(h: usize) -> Vec<(&'static str, usize, usize)> {
    vec![("c1", NC, DC), ("c2", DC, DC), ("n1", NN, DN), ("t1", TRUNK_IN, h), ("t2", h, h),
        ("flat", h, NFLAT), ("qh", h, DC), ("qc", DC, DC), ("qo", DC, 2),
        ("rh", h, DN), ("rn", DN, DN), ("ro", DN, 1), ("v1", h, DV), ("v2", DV, 4)]
}

#[derive(Default)]
pub struct Buf { x: Vec<f32>, a: Vec<f32>, e: Vec<f32>, ti: Vec<f32>, h1: Vec<f32>, h2: Vec<f32>, q: Vec<f32>, q2: Vec<f32>, nx: Vec<f32>, en: Vec<f32>, idx: Vec<u32> }
fn rz(v: &mut Vec<f32>, n: usize) { if v.len() < n { v.resize(n, 0.0); } }

impl Net {
    pub fn from_flat(h: usize, p: &[f32]) -> Net {
        let mut off = 0;
        let mut ls: Vec<Lin> = layout(h).iter().map(|&(_, i, o)| {
            let w = p[off..off + i * o].to_vec(); off += i * o;
            let b = p[off..off + o].to_vec(); off += o;
            Lin { i, o, w, b }
        }).collect();
        assert_eq!(off, p.len());
        let mut nx = || ls.remove(0);
        Net { h, blind_opps: false, scale: scales(), c1: nx(), c2: nx(), n1: nx(), t1: nx(), t2: nx(), flat: nx(), qh: nx(), qc: nx(), qo: nx(), rh: nx(), rn: nx(), ro: nx(), v1: nx(), v2: nx() }
    }
    pub fn n_params(h: usize) -> usize { layout(h).iter().map(|&(_, i, o)| i * o + o).sum() }
    pub fn load(path: &str) -> std::io::Result<Net> {
        let d = std::fs::read(path)?;
        let f: Vec<f32> = d.chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect();
        Ok(Net::from_flat(f[0] as usize, &f[1..]))
    }

    /// obs: n x OBS. logits: n x N_ACTIONS (unmasked). value logits: n x 4 (seat relative).
    pub fn forward(&self, obs: &[i8], n: usize, u: &mut Buf, logits: &mut [f32], val: &mut [f32]) {
        if n == 0 { return; }
        // Compact the card entities that are actually present.
        u.idx.clear();
        for r in 0..n { for e in 0..EC { if obs[r * OBS + NG + e * NC] != 0 { u.idx.push((r * EC + e) as u32); } } }
        let m = u.idx.len();
        rz(&mut u.x, m * NC); rz(&mut u.a, m * DC); rz(&mut u.e, m * DC);
        let cs = &self.scale[NG..NG + NC];
        for (j, &id) in u.idx.iter().enumerate() {
            let (r, e) = (id as usize / EC, id as usize % EC);
            let src = &obs[r * OBS + NG + e * NC..][..NC];
            for ((d, s), c) in u.x[j * NC..(j + 1) * NC].iter_mut().zip(src).zip(cs) { *d = *s as f32 * c; }
        }
        self.c1.fwd(&u.x, &mut u.a, m, false); relu(&mut u.a[..m * DC]);
        self.c2.fwd(&u.a, &mut u.e, m, false); relu(&mut u.e[..m * DC]);
        // nobles
        rz(&mut u.nx, n * EN * NN); rz(&mut u.en, n * EN * DN);
        let ns = &self.scale[NG + EC * NC..NG + EC * NC + NN];
        for r in 0..n { for e in 0..EN {
            let src = &obs[r * OBS + NG + EC * NC + e * NN..][..NN];
            for ((d, s), c) in u.nx[(r * EN + e) * NN..][..NN].iter_mut().zip(src).zip(ns) { *d = *s as f32 * c; }
        } }
        self.n1.fwd(&u.nx, &mut u.en, n * EN, false); relu(&mut u.en[..n * EN * DN]);
        // trunk input
        rz(&mut u.ti, n * TRUNK_IN);
        u.ti[..n * TRUNK_IN].fill(0.0);
        for r in 0..n {
            let t = &mut u.ti[r * TRUNK_IN..(r + 1) * TRUNK_IN];
            for ((d, s), c) in t[..NG].iter_mut().zip(&obs[r * OBS..][..NG]).zip(&self.scale[..NG]) { *d = *s as f32 * c; }
            for e in 0..EN { if u.nx[(r * EN + e) * NN] != 0.0 {
                for (d, s) in t[NG + NPOOL * DC..].iter_mut().zip(&u.en[(r * EN + e) * DN..][..DN]) { *d += s; }
            } }
        }
        for (j, &id) in u.idx.iter().enumerate() {
            let (r, e) = (id as usize / EC, id as usize % EC);
            let pool = if e < 12 { e / 4 } else { 3 + (e - 12) / 3 };
            let t = &mut u.ti[r * TRUNK_IN + NG + pool * DC..][..DC];
            for (d, s) in t.iter_mut().zip(&u.e[j * DC..][..DC]) { *d += s; }
        }
        let h = self.h;
        rz(&mut u.h1, n * h); rz(&mut u.h2, n * h);
        self.t1.fwd(&u.ti, &mut u.h1, n, false); relu(&mut u.h1[..n * h]);
        self.t2.fwd(&u.h1, &mut u.h2, n, false); relu(&mut u.h2[..n * h]);
        for (a, b) in u.h2[..n * h].iter_mut().zip(&u.h1[..n * h]) { *a += b; }
        // value
        rz(&mut u.q, n * DC.max(DV)); rz(&mut u.a, n * DV);
        self.v1.fwd(&u.h2, &mut u.a, n, false); relu(&mut u.a[..n * DV]);
        self.v2.fwd(&u.a, val, n, false);
        // flat logits
        rz(&mut u.a, n * NFLAT);
        self.flat.fwd(&u.h2, &mut u.a, n, false);
        logits[..n * N_ACTIONS].fill(0.0);
        for r in 0..n {
            let (l, a) = (&mut logits[r * N_ACTIONS..][..N_ACTIONS], &u.a[r * NFLAT..][..NFLAT]);
            l[..30].copy_from_slice(&a[..30]);
            l[A_PASS] = a[30];
            l[A_RESDECK..A_RESDECK + 3].copy_from_slice(&a[31..34]);
            l[A_DISCARD..A_DISCARD + 6].copy_from_slice(&a[34..40]);
        }
        // card heads (visible and own reserved cards)
        self.qh.fwd(&u.h2, &mut u.q, n, false);
        rz(&mut u.a, m * DC);
        self.qc.fwd(&u.e, &mut u.a, m, false);
        for (j, &id) in u.idx.iter().enumerate() {
            let r = id as usize / EC;
            for (d, s) in u.a[j * DC..][..DC].iter_mut().zip(&u.q[r * DC..][..DC]) { *d = (*d + s).max(0.0); }
        }
        rz(&mut u.q2, m * 2);
        self.qo.fwd(&u.a, &mut u.q2, m, false);
        for (j, &id) in u.idx.iter().enumerate() {
            let (r, e) = (id as usize / EC, id as usize % EC);
            let l = &mut logits[r * N_ACTIONS..][..N_ACTIONS];
            if e < 12 { l[A_BUY + e] = u.q2[j * 2]; l[A_RES + e] = u.q2[j * 2 + 1]; }
            else if e < 15 { l[A_BUYRES + e - 12] = u.q2[j * 2]; }
        }
        // noble heads
        rz(&mut u.a, n * EN * DN); rz(&mut u.q, n * DN);
        self.rh.fwd(&u.h2, &mut u.q, n, false);
        self.rn.fwd(&u.en, &mut u.a, n * EN, false);
        for r in 0..n { for e in 0..EN {
            for (d, s) in u.a[(r * EN + e) * DN..][..DN].iter_mut().zip(&u.q[r * DN..][..DN]) { *d = (*d + s).max(0.0); }
        } }
        rz(&mut u.q2, n * EN);
        self.ro.fwd(&u.a, &mut u.q2, n * EN, false);
        for r in 0..n { for e in 0..EN { logits[r * N_ACTIONS + A_NOBLE + e] = u.q2[r * EN + e]; } }
    }
}

pub fn softmax_masked(l: &mut [f32], m: &[bool]) {
    let mx = l.iter().zip(m).filter(|(_, &b)| b).map(|(&x, _)| x).fold(f32::NEG_INFINITY, f32::max);
    let mut s = 0.0;
    for (x, &b) in l.iter_mut().zip(m) { *x = if b { (*x - mx).exp() } else { 0.0 }; s += *x; }
    for x in l.iter_mut() { *x /= s; }
}
/// Seat-relative value logits -> win probability per absolute seat.
pub fn value_abs(v: &[f32], n: usize, me: usize) -> [f32; 4] {
    let mx = v[..n].iter().cloned().fold(f32::NEG_INFINITY, f32::max);
    let e: Vec<f32> = v[..n].iter().map(|x| (x - mx).exp()).collect();
    let s: f32 = e.iter().sum();
    let mut o = [0.0; 4];
    for r in 0..n { o[(me + r) % n] = e[r] / s; }
    o
}
