//! Batched self-play for PPO, and seat-balanced matches between agents.
use crate::agents::*;
use crate::game::*;
use crate::net::*;
use crate::obs::*;
use crate::rng::Rng;
use std::sync::Arc;

pub const MAX_ROUNDS: u16 = 70;

#[derive(Clone)]
pub enum Agent {
    Random,
    Heuristic,
    Planner([f32; NW]),
    /// Softmax temperature; 0 = greedy.
    Net(Arc<Net>, f32, u32),
    Search(Arc<Net>, crate::mcts::Params),
}

impl Agent {
    pub fn parse(s: &str) -> Agent {
        let f: Vec<&str> = s.split(':').collect();
        match f[0] {
            "random" => Agent::Random,
            "heuristic" => Agent::Heuristic,
            "planner" => Agent::Planner(PLANNER),
            "net" => Agent::Net(Arc::new(Net::load(f[1]).expect(f[1])), f.get(2).map_or(0.0, |x| x.parse().unwrap()), f.get(3).map_or(0, |x| x.parse().unwrap())),
            // mcts:<weights>:s=64;c=1.0;...
            "mcts" => Agent::Search(Arc::new(Net::load(f[1]).expect(f[1])), crate::mcts::Params::parse(f.get(2).unwrap_or(&""))),
            _ => panic!("unknown agent {s}"),
        }
    }
}

/// Points decide a game stopped by the round cap (only happens to weak agents).
pub fn final_outcome(g: &Game) -> [f32; 4] {
    if g.over { return g.outcome(); }
    let hi = (0..g.n).map(|i| g.p[i].pts).max().unwrap();
    let c = (0..g.n).filter(|&i| g.p[i].pts == hi).count() as f32;
    std::array::from_fn(|i| if i < g.n && g.p[i].pts == hi { 1.0 / c } else { 0.0 })
}

pub fn pick(l: &mut [f32], m: &[bool], temp: f32, rng: &mut Rng) -> (usize, f32) {
    if temp == 0.0 {
        let mut b = 0; let mut bv = f32::NEG_INFINITY;
        for (i, &x) in l.iter().enumerate() { if m[i] && x > bv { bv = x; b = i; } }
        return (b, 0.0);
    }
    if temp != 1.0 { for x in l.iter_mut() { *x /= temp; } }
    softmax_masked(l, m);
    let mut u = rng.f32();
    let mut last = 0;
    for (i, &p) in l.iter().enumerate() { if m[i] && p > 0.0 { last = i; u -= p; if u <= 0.0 { break; } } }
    (last, l[last].max(1e-30).ln())
}

pub struct Samples { pub obs: Vec<i8>, pub mask: Vec<u8>, pub act: Vec<i32>, pub logp: Vec<f32>, pub adv: Vec<f32>, pub ret: Vec<f32>, pub val: Vec<f32>, pub pi: Vec<f32> }
#[derive(Default, Clone, Copy)]
pub struct Stats { pub games: f64, pub plies: f64, pub rounds: f64, pub capped: f64, pub pool_games: f64, pub pool_wins: f64 }

struct Rec { p: u8, v: [f32; 4], at: usize }

/// agents[0] is the learner. Records learner decisions only. With `srch`, a
/// random fraction of its decisions is made by tree search instead of the raw
/// policy; those carry the search policy as a target (`pi`, zero otherwise).
pub fn rollout(n: usize, games: usize, agents: &[Agent], pool_frac: f32, perm_frac: f32, lambda: f32, seed: u64, srch: Option<(crate::mcts::Params, f32)>) -> (Samples, Stats) {
    let mut rng = Rng::new(seed);
    let mut out = Samples { obs: vec![], mask: vec![], act: vec![], logp: vec![], adv: vec![], ret: vec![], val: vec![], pi: vec![] };
    let mut st = Stats::default();
    let mut gs: Vec<(Game, [usize; 4], Vec<Rec>)> = (0..games).map(|_| {
        let perm = if rng.f32() < perm_frac { rng.below(120) as u8 } else { 0 };
        let g = Game::new(n, &mut rng, perm);
        let mut seats = [0; 4];
        if agents.len() > 1 && rng.f32() < pool_frac {
            let me = rng.below(n);
            for s in 0..n { if s != me { seats[s] = 1 + rng.below(agents.len() - 1); } }
        }
        (g, seats, Vec::with_capacity(64))
    }).collect();
    let mut live: Vec<usize> = (0..games).collect();
    let mut buf = Buf::default();
    let (mut obs, mut lg, mut vl): (Vec<i8>, Vec<f32>, Vec<f32>) = (vec![], vec![], vec![]);
    while !live.is_empty() {
        for (ai, ag) in agents.iter().enumerate() {
            let who: Vec<usize> = live.iter().cloned().filter(|&i| gs[i].1[gs[i].0.cur] == ai).collect();
            if who.is_empty() { continue; }
            if let Agent::Net(net, temp, _) = ag {
                for chunk in who.chunks(256) {
                    let k = chunk.len();
                    obs.resize(k * OBS, 0); lg.resize(k * N_ACTIONS, 0.0); vl.resize(k * 4, 0.0);
                    for (j, &i) in chunk.iter().enumerate() { let g = &gs[i].0; encode(g, g.cur, &mut obs[j * OBS..(j + 1) * OBS]); }
                    net.forward(&obs, k, &mut buf, &mut lg, &mut vl);
                    let mut found: Vec<Option<crate::mcts::Outcome>> = vec![];
                    if let (0, Some((p, frac))) = (ai, &srch) {
                        found.resize_with(k, || None);
                        let sel: Vec<usize> = (0..k).filter(|&j| {
                            let mut m = [false; N_ACTIONS];
                            gs[chunk[j]].0.legal(&mut m, true) > 1 && rng.f32() < *frac
                        }).collect();
                        if !sel.is_empty() {
                            let r = { let v: Vec<&Game> = sel.iter().map(|&j| &gs[chunk[j]].0).collect(); crate::mcts::search(&v, net, p, &mut buf, &mut rng) };
                            for (j, o) in sel.into_iter().zip(r) { found[j] = Some(o); }
                        }
                    }
                    for (j, &i) in chunk.iter().enumerate() {
                        let (g, _, rec) = &mut gs[i];
                        let mut m = [false; N_ACTIONS];
                        let c = g.legal(&mut m, true);
                        if srch.is_some() && ai == 0 {
                            let o = found[j].take();
                            let v = o.as_ref().map_or_else(|| value_abs(&vl[j * 4..j * 4 + 4], n, g.cur), |o| o.v);
                            rec.push(Rec { p: g.cur as u8, v, at: out.act.len() });
                            out.obs.extend_from_slice(&obs[j * OBS..(j + 1) * OBS]);
                            out.mask.extend(m.iter().map(|&b| b as u8));
                            out.act.push(if o.is_some() { 1 } else { -1 });
                            out.logp.push(0.0);
                            let a = if let Some(o) = o { out.pi.extend_from_slice(&o.pi); o.action }
                                else { out.pi.resize(out.pi.len() + N_ACTIONS, 0.0); pick(&mut lg[j * N_ACTIONS..(j + 1) * N_ACTIONS], &m, *temp, &mut rng).0 };
                            g.step(a);
                            continue;
                        }
                        let (a, lp) = pick(&mut lg[j * N_ACTIONS..(j + 1) * N_ACTIONS], &m, *temp, &mut rng);
                        if ai == 0 {
                            // Forced moves still contribute a value target but no policy gradient.
                            rec.push(Rec { p: g.cur as u8, v: value_abs(&vl[j * 4..j * 4 + 4], n, g.cur), at: out.act.len() });
                            out.obs.extend_from_slice(&obs[j * OBS..(j + 1) * OBS]);
                            out.mask.extend(m.iter().map(|&b| b as u8));
                            out.act.push(if c == 1 { -1 } else { a as i32 });
                            out.logp.push(lp);
                        }
                        g.step(a);
                    }
                }
            } else {
                for &i in &who {
                    let g = &mut gs[i].0;
                    let a = scripted(g, ag, &mut rng);
                    g.step(a);
                }
            }
        }
        live.retain(|&i| {
            let (g, seats, rec) = &mut gs[i];
            if !g.over && g.round < MAX_ROUNDS { return true; }
            let o = final_outcome(g);
            st.games += 1.0; st.plies += rec.len() as f64; st.rounds += g.round as f64; if !g.over { st.capped += 1.0; }
            if seats[..n].iter().any(|&s| s != 0) { st.pool_games += 1.0; for s in 0..n { if seats[s] == 0 { st.pool_wins += o[s] as f64; } } }
            let need = out.act.len();
            out.adv.resize(need, 0.0); out.ret.resize(need * 4, 0.0); out.val.resize(need, 0.0);
            let mut ret = o; let mut next = o;
            for r in rec.iter().rev() {
                for s in 0..n { ret[s] = lambda * ret[s] + (1.0 - lambda) * next[s]; }
                let p = r.p as usize;
                out.adv[r.at] = ret[p] - r.v[p];
                out.val[r.at] = r.v[p];
                for d in 0..n { out.ret[r.at * 4 + d] = ret[(p + d) % n]; }
                next = r.v;
            }
            rec.clear(); rec.shrink_to_fit();
            false
        });
    }
    (out, st)
}

pub fn scripted(g: &Game, ag: &Agent, rng: &mut Rng) -> usize {
    match ag {
        Agent::Random => { let mut m = [false; N_ACTIONS]; g.legal(&mut m, true); random_action(&m, rng) }
        Agent::Heuristic => heuristic_action(g, rng),
        Agent::Planner(w) => planner_action(g, w, rng),
        _ => unreachable!(),
    }
}

/// Agent `a` takes one seat (rotating evenly), `b` all others.
/// Returns (win share of a, standard error, mean rounds). Each deal is replayed
/// once per seat; the error is computed over deals, so it accounts for pairing.
pub fn arena(n: usize, deals: usize, a: &Agent, b: &Agent, seed: u64, threads: usize) -> (f64, f64, f64) {
    let per = deals.div_ceil(threads);
    let res: Vec<(f64, f64)> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..threads).map(|t| s.spawn(move || {
            let mut rng = Rng::new(seed.wrapping_mul(1000003) + t as u64);
            let mut gs: Vec<(Game, usize)> = vec![];
            for _ in 0..per { let g = Game::new(n, &mut rng, 0); for s in 0..n { gs.push((g.clone(), s)); } }
            play_all(&mut gs, a, b, &mut rng);
            gs.chunks(n).map(|c| (c.iter().map(|(g, s)| final_outcome(g)[*s] as f64).sum::<f64>() / n as f64,
                c.iter().map(|(g, _)| g.round as f64).sum::<f64>() / n as f64)).collect::<Vec<_>>()
        })).collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let k = res.len() as f64;
    let m = res.iter().map(|r| r.0).sum::<f64>() / k;
    let v = res.iter().map(|r| (r.0 - m).powi(2)).sum::<f64>() / (k - 1.0);
    (m, (v / k).sqrt(), res.iter().map(|r| r.1).sum::<f64>() / k)
}

/// Actions of one agent for a batch of positions.
pub fn decide(ag: &Agent, gs: &[&Game], buf: &mut Buf, rng: &mut Rng) -> Vec<usize> {
    let ban = match ag { Agent::Net(_, _, b) => *b, Agent::Search(_, p) => p.ban, _ => 0 };
    let blinded: Vec<Game>;
    let mut view: Vec<&Game> = gs.to_vec();
    if ban & (BAN_NOBLES | PROJECT2 | PROJECT3) != 0 {
        // A pending noble choice still needs the real board.
        blinded = gs.iter().map(|g| { 
            let mut h = if ban & PROJECT2 != 0 { g.project(2) } else if ban & PROJECT3 != 0 { g.project(3) } else { (*g).clone() };
            if ban & BAN_NOBLES != 0 && h.phase != Phase::Noble { h.nnob = 0; }
            h
        }).collect();
        view = blinded.iter().collect();
    }
    match ag {
        Agent::Net(net, temp, ban) => {
            let mut out = vec![];
            for c in view.chunks(256) {
                let k = c.len();
                let (mut obs, mut lg, mut vl) = (vec![0i8; k * OBS], vec![0f32; k * N_ACTIONS], vec![0f32; k * 4]);
                for (j, g) in c.iter().enumerate() { encode(g, g.cur, &mut obs[j * OBS..(j + 1) * OBS]); }
                net.forward(&obs, k, buf, &mut lg, &mut vl);
                for (j, g) in c.iter().enumerate() {
                    let mut m = [false; N_ACTIONS];
                    g.legal(&mut m, true);
                    restrict(&mut m, *ban);
                    out.push(pick(&mut lg[j * N_ACTIONS..(j + 1) * N_ACTIONS], &m, *temp, rng).0);
                }
            }
            out
        }
        Agent::Search(net, p) => {
            // forced moves need no search
            let mut out: Vec<Option<usize>> = view.iter().map(|g| {
                let mut m = [false; N_ACTIONS];
                if g.legal(&mut m, true) == 1 { m.iter().position(|&b| b) } else { None }
            }).collect();
            let todo: Vec<usize> = (0..view.len()).filter(|&i| out[i].is_none()).collect();
            for c in todo.chunks(128) {
                let v: Vec<&Game> = c.iter().map(|&i| view[i]).collect();
                for (&i, o) in c.iter().zip(crate::mcts::search(&v, net, p, buf, rng)) { out[i] = Some(o.action); }
            }
            out.into_iter().map(|x| x.unwrap()).collect()
        }
        _ => view.iter().map(|g| scripted(g, ag, rng)).collect(),
    }
}

fn play_all(gs: &mut [(Game, usize)], a: &Agent, b: &Agent, rng: &mut Rng) {
    let mut buf = Buf::default();
    loop {
        let live: Vec<usize> = (0..gs.len()).filter(|&i| !gs[i].0.over && gs[i].0.round < MAX_ROUNDS).collect();
        if live.is_empty() { return; }
        for (ai, ag) in [a, b].iter().enumerate() {
            let who: Vec<usize> = live.iter().cloned().filter(|&i| !gs[i].0.over && (gs[i].0.cur == gs[i].1) == (ai == 0)).collect();
            if who.is_empty() { continue; }
            let acts = { let v: Vec<&Game> = who.iter().map(|&i| &gs[i].0).collect(); decide(ag, &v, &mut buf, rng) };
            for (i, x) in who.into_iter().zip(acts) { gs[i].0.step(x); }
        }
    }
}
