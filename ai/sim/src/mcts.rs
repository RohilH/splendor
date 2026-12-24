//! Tree search with policy priors and a max-n value vector.
//!
//! Hidden information is never read: before searching, everything the root
//! player cannot see is re-sampled, and each time a card is revealed inside the
//! tree a new outcome is drawn uniformly from the unseen cards (chance children
//! with progressive widening). The root uses Gumbel sequential halving (or plain
//! PUCT), inner nodes PUCT. shared/ai/search.ts mirrors this file.
use crate::game::*;
use crate::net::*;
use crate::obs::*;
use crate::rng::Rng;

#[derive(Clone, Copy, Debug)]
pub struct Params {
    pub sims: u32,
    pub m: usize,     // root candidates
    pub c: f32,       // PUCT constant
    pub fpu: f32,     // first-play value reduction
    pub gumbel: f32,  // root noise scale (1 in training, 0 when playing for strength)
    pub cv: f32,      // scale of the Q term at the root
    pub widen: f32,   // chance outcomes per edge: 1 + widen * sqrt(visits)
    pub puct_root: bool,
    pub eps: f32,     // share of uniform exploration when picking root candidates
    pub ban: u32,     // see game::restrict; applies to the searching player only
}
impl Default for Params {
    fn default() -> Self { Params { sims: 64, m: 12, c: 1.0, fpu: 0.05, gumbel: 0.0, cv: 50.0, widen: 1.0, puct_root: false, eps: 0.0, ban: 0 } }
}
impl Params {
    /// "key=value;key=value" overrides, for experiments.
    pub fn parse(s: &str) -> Params {
        let mut p = Params::default();
        for kv in s.split(';').filter(|x| !x.is_empty()) {
            let (k, v) = kv.split_once('=').unwrap();
            let f: f32 = v.parse().unwrap();
            match k { "s" => p.sims = f as u32, "m" => p.m = f as usize, "c" => p.c = f, "fpu" => p.fpu = f, "g" => p.gumbel = f, "cv" => p.cv = f, "w" => p.widen = f, "e" => p.eps = f, "ban" => p.ban = f as u32, "puct" => p.puct_root = f > 0.0, _ => panic!("{k}") }
        }
        p
    }
}

struct Edge { a: u8, p: f32, l: f32, n: u32, w: f32, kids: Vec<u32> }
struct Node { g: Game, e: Vec<Edge>, v: [f32; 4], n: u32, ready: bool }

pub struct Tree {
    nodes: Vec<Node>,
    path: Vec<(u32, u32)>,
    leaf: usize,
    pub sims: u32,
    cand: Vec<(usize, f32)>, // root edge, gumbel noise
    left: u32,
    me: usize,
}

pub struct Outcome { pub action: usize, pub pi: [f32; N_ACTIONS], pub v: [f32; 4] }

pub fn reveals(g: &Game, a: usize) -> bool {
    match a { 30..=41 => g.deck_left((a - 30) / 4) > 0, 45..=56 => g.deck_left((a - 45) / 4) > 0, 57..=59 => true, _ => false }
}

impl Tree {
    pub fn new(g: &Game, rng: &mut Rng) -> Tree {
        let mut r = g.clone();
        r.determinize(g.cur, rng);
        Tree { me: g.cur, nodes: vec![Node { g: r, e: vec![], v: [0.0; 4], n: 0, ready: false }], path: vec![], leaf: 0, sims: 0, cand: vec![], left: 0 }
    }
    pub fn leaf_game(&self) -> &Game { &self.nodes[self.leaf].g }

    /// Select until a position needs a network evaluation; false when finished.
    pub fn advance(&mut self, p: &Params, rng: &mut Rng) -> bool {
        if !self.nodes[0].ready { self.leaf = 0; self.path.clear(); return true; }
        loop {
            if self.sims >= p.sims || self.nodes[0].e.len() < 2 { return false; }
            self.sims += 1;
            self.path.clear();
            let mut at = 0usize;
            loop {
                let ei = if at == 0 && !p.puct_root { self.root_edge(p) } else { self.puct(at, p) };
                self.path.push((at as u32, ei as u32));
                let (a, n, k) = { let e = &self.nodes[at].e[ei]; (e.a as usize, e.n, e.kids.len()) };
                let chance = reveals(&self.nodes[at].g, a);
                let grow = k == 0 || (chance && (k as f32) < 1.0 + p.widen * (n as f32).sqrt());
                if grow {
                    let mut g = self.nodes[at].g.clone();
                    if chance && k > 0 { g.determinize(self.me, rng); }
                    g.step(a);
                    let mut m = [false; N_ACTIONS];
                    // Skip forced moves (bounded: a stalemate where everyone must pass exists).
                    for _ in 0..8 { if g.over || g.legal(&mut m, true) != 1 { break; } g.step(m.iter().position(|&b| b).unwrap()); }
                    let id = self.nodes.len();
                    let over = g.over;
                    let v = if over { g.outcome() } else { [0.0; 4] };
                    self.nodes.push(Node { g, e: vec![], v, n: 0, ready: over });
                    self.nodes[at].e[ei].kids.push(id as u32);
                    if over { self.backup(v); break; }
                    self.leaf = id;
                    return true;
                }
                let e = &self.nodes[at].e[ei];
                at = e.kids[if k == 1 { 0 } else { rng.below(k) }] as usize;
                if self.nodes[at].g.over { let v = self.nodes[at].v; self.backup(v); break; }
            }
        }
    }

    fn backup(&mut self, v: [f32; 4]) {
        for &(n, e) in &self.path {
            let nd = &mut self.nodes[n as usize];
            nd.n += 1;
            let c = nd.g.cur;
            let ed = &mut nd.e[e as usize];
            ed.n += 1; ed.w += v[c];
        }
    }

    pub fn supply(&mut self, lg: &mut [f32], val: &[f32], p: &Params, rng: &mut Rng) {
        let nd = &mut self.nodes[self.leaf];
        let mut m = [false; N_ACTIONS];
        nd.g.legal(&mut m, true);
        if nd.g.cur == self.me { restrict(&mut m, p.ban); }
        let raw: Vec<(usize, f32)> = (0..N_ACTIONS).filter(|&i| m[i]).map(|i| (i, lg[i])).collect();
        softmax_masked(lg, &m);
        nd.e = raw.iter().map(|&(a, l)| Edge { a: a as u8, p: lg[a], l, n: 0, w: 0.0, kids: vec![] }).collect();
        nd.v = value_abs(val, nd.g.n, nd.g.cur);
        nd.ready = true;
        let v = nd.v;
        if self.leaf == 0 {
            let mut c: Vec<(usize, f32)> = self.nodes[0].e.iter().enumerate().map(|(i, x)| {
                let noise = if p.gumbel > 0.0 { -(-(rng.f32().max(1e-9)).ln()).ln() * p.gumbel } else { 0.0 };
                let mixed = (1.0 - p.eps) * x.p + p.eps / self.nodes[0].e.len() as f32;
                (i, noise + if p.eps > 0.0 { (mixed / x.p.max(1e-12)).ln() } else { 0.0 })
            }).collect();
            let e = &self.nodes[0].e;
            c.sort_by(|x, y| (e[y.0].l + y.1).total_cmp(&(e[x.0].l + x.1)));
            c.truncate(p.m);
            self.cand = c;
            self.left = self.budget(p);
        } else { self.backup(v); }
    }

    fn budget(&self, p: &Params) -> u32 {
        let k = self.cand.len() as u32;
        let phases = (p.m.min(self.nodes[0].e.len()).max(2) as f32).log2().ceil() as u32;
        (p.sims / (phases * k)).max(1) * k
    }

    fn sigma(&self, p: &Params) -> f32 {
        let mx = self.nodes[0].e.iter().map(|e| e.n).max().unwrap_or(0) as f32;
        p.cv * (1.0 + mx / 50.0)
    }

    fn root_edge(&mut self, p: &Params) -> usize {
        if self.left == 0 && self.cand.len() > 2 {
            let sg = self.sigma(p);
            let e = &self.nodes[0].e;
            let sc = |c: &(usize, f32)| { let x = &e[c.0]; x.l + c.1 + sg * x.w / x.n.max(1) as f32 };
            self.cand.sort_by(|a, b| sc(b).total_cmp(&sc(a)));
            let k = self.cand.len().div_ceil(2);
            self.cand.truncate(k);
            self.left = self.budget(p);
        }
        self.left = self.left.saturating_sub(1);
        let e = &self.nodes[0].e;
        self.cand.iter().min_by_key(|c| e[c.0].n).unwrap().0
    }

    fn puct(&self, at: usize, p: &Params) -> usize {
        let nd = &self.nodes[at];
        let base = nd.v[nd.g.cur] - p.fpu;
        let s = p.c * ((nd.n + 1) as f32).sqrt();
        let (mut b, mut bi) = (f32::NEG_INFINITY, 0);
        for (i, e) in nd.e.iter().enumerate() {
            let q = if e.n > 0 { e.w / e.n as f32 } else { base };
            let x = q + s * e.p / (1 + e.n) as f32;
            if x > b { b = x; bi = i; }
        }
        bi
    }

    pub fn result(&self, p: &Params) -> Outcome {
        let nd = &self.nodes[0];
        let c = nd.g.cur;
        let sg = self.sigma(p);
        // completed Q values: unvisited actions get the prior-weighted mix
        let (mut pq, mut pp, mut tn, mut vv) = (0.0, 0.0, 0.0, nd.v[c]);
        for e in &nd.e { if e.n > 0 { pq += e.p * e.w / e.n as f32; pp += e.p; tn += e.n as f32; } }
        if tn > 0.0 { vv = (nd.v[c] + tn * pq / pp.max(1e-9)) / (1.0 + tn); }
        let mut lg = [0f32; N_ACTIONS]; let mut m = [false; N_ACTIONS];
        for e in &nd.e { m[e.a as usize] = true; lg[e.a as usize] = e.l + sg * if e.n > 0 { e.w / e.n as f32 } else { vv }; }
        softmax_masked(&mut lg, &m);
        let mx = nd.e.iter().map(|e| e.n).max().unwrap();
        let action = if p.puct_root || self.cand.is_empty() {
            nd.e.iter().max_by(|a, b| (a.n as f32 + a.p).total_cmp(&(b.n as f32 + b.p))).unwrap().a
        } else {
            let sc = |c: &(usize, f32)| { let x = &nd.e[c.0]; x.l + c.1 + sg * x.w / x.n.max(1) as f32 };
            let best = self.cand.iter().filter(|c| nd.e[c.0].n >= mx.min(1)).max_by(|a, b| sc(a).total_cmp(&sc(b))).unwrap();
            nd.e[best.0].a
        } as usize;
        // Search value of the root for the acting player, others rescaled.
        let mut v = nd.v;
        if tn > 0.0 {
            let k = (1.0 - vv).max(0.0) / (1.0 - v[c]).max(1e-6);
            for s in 0..nd.g.n { v[s] = if s == c { vv } else { v[s] * k }; }
        }
        Outcome { action, pi: lg, v }
    }
}

/// Runs one search per game in lockstep so evaluations are batched.
pub fn search(games: &[&Game], net: &Net, p: &Params, buf: &mut Buf, rng: &mut Rng) -> Vec<Outcome> {
    let mut trees: Vec<Tree> = games.iter().map(|g| Tree::new(g, rng)).collect();
    let mut live: Vec<usize> = (0..trees.len()).collect();
    let (mut obs, mut lg, mut vl) = (vec![0i8; games.len() * OBS], vec![0f32; games.len() * N_ACTIONS], vec![0f32; games.len() * 4]);
    loop {
        live.retain(|&i| trees[i].advance(p, rng));
        if live.is_empty() { break; }
        for (j, &i) in live.iter().enumerate() { let g = trees[i].leaf_game(); encode(g, g.cur, &mut obs[j * OBS..(j + 1) * OBS]); }
        net.forward(&obs, live.len(), buf, &mut lg, &mut vl);
        for (j, &i) in live.iter().enumerate() { trees[i].supply(&mut lg[j * N_ACTIONS..(j + 1) * N_ACTIONS], &vl[j * 4..j * 4 + 4], p, rng); }
    }
    trees.iter().map(|t| t.result(p)).collect()
}
