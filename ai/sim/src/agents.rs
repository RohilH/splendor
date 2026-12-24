//! Scripted agents used as yardsticks and training opponents.
use crate::game::*;
use crate::rng::Rng;

pub fn random_action(m: &[bool; N_ACTIONS], rng: &mut Rng) -> usize {
    let c = m.iter().filter(|&&b| b).count();
    let mut k = rng.below(c);
    for (i, &b) in m.iter().enumerate() { if b { if k == 0 { return i; } k -= 1; } }
    unreachable!()
}

/// Port of the original HeuristicAgent (shared/ai/heuristicAgent.ts, before the
/// rules update): it never plans token returns, so it only takes what fits.
pub fn heuristic_action(g: &Game, rng: &mut Rng) -> usize {
    let me = g.cur;
    let pl = &g.p[me];
    match g.phase {
        Phase::Noble => { let mut m = [false; N_ACTIONS]; g.legal(&mut m, true); return random_action(&m, rng); }
        Phase::Discard => return A_DISCARD + 5, // declines the gold when reserving at 10
        _ => {}
    }
    let mut m = [false; N_ACTIONS];
    g.legal(&mut m, false);
    let room = 10 - pl.total();
    let mut cards: Vec<(&Card, [i8; 5])> = vec![];
    let ecost = |c: &Card| -> [i8; 5] { std::array::from_fn(|k| (c.cost[k] - pl.bonus[k]).max(0)) };
    for l in 0..3 { for i in 0..g.nvis[l] as usize { let c = g.card(g.vis[l][i]); cards.push((c, ecost(c))); } }
    for i in 0..pl.nres as usize { let c = g.card(pl.res[i]); cards.push((c, ecost(c))); }
    let noble_gain = |gem: usize| -> f32 {
        let mut b = 0f32;
        for j in 0..g.nnob as usize { let r = g.noble(g.nobles[j]); if r[gem] > pl.bonus[gem] { b = b.max(1.0 / r.iter().sum::<i8>() as f32); } }
        b
    };
    let buy = |c: &Card| -> f32 {
        let k = c.gem as usize;
        let mut s = c.pts as f32 * 12.0 + noble_gain(k) * 8.0;
        for (o, _) in &cards { if o.cost[k] > pl.bonus[k] { s += 2.0 * (1.0 + o.pts as f32 * 0.5); } }
        let tot: i8 = ecost(c).iter().sum();
        s += (5 - tot).max(0) as f32;
        if pl.pts + c.pts as i8 >= 15 { s += 50.0; }
        s
    };
    let gems = |t: [i8; 5]| -> f32 {
        let n: i8 = t.iter().sum();
        let mut s = 0.0;
        for (c, e) in &cards {
            let mut h = 0i32;
            for k in 0..5 { if t[k] > 0 && e[k] > 0 { h += t[k].min(e[k] - pl.tok[k]) as i32; } }
            if h > 0 { s += h as f32 * (c.pts as f32 * 3.0 + 2.0); }
        }
        s + n as f32 * 0.5 + if t.contains(&2) { 1.0 } else { 0.0 }
    };
    let (mut best, mut nb, mut pick) = (f32::NEG_INFINITY, 0usize, A_PASS);
    for a in 0..N_ACTIONS {
        if !m[a] || (A_RESDECK..A_PASS).contains(&a) { continue; }
        let mut t = [0i8; 5];
        let s = match a {
            0..=29 => {
                match a { 0..=9 => TAKE3[a].iter().for_each(|&k| t[k] = 1), 10..=14 => t[a - 10] = 2, 15..=24 => TAKE2[a - 15].iter().for_each(|&k| t[k] = 1), _ => t[a - 25] = 1 }
                if t.iter().sum::<i8>() > room { continue; }
                gems(t)
            }
            30..=41 => buy(g.card(g.vis[(a - 30) / 4][(a - 30) % 4])),
            42..=44 => buy(g.card(pl.res[a - 42])) + 2.0,
            45..=56 => {
                let c = g.card(g.vis[(a - 45) / 4][(a - 45) % 4]);
                let mut s = 0.0;
                if !g.affordable(me, c) { let tot: i8 = ecost(c).iter().sum(); s += c.pts as f32 * 4.0 + (8 - tot).max(0) as f32 * 2.0; }
                if room > 0 && g.bank[5] > 0 { s += 2.0; }
                s + noble_gain(c.gem as usize) * 3.0
            }
            _ => -100.0,
        };
        if s > best { best = s; nb = 1; pick = a; } else if s == best { nb += 1; if rng.below(nb) == 0 { pick = a; } }
    }
    pick
}

pub const NW: usize = 14;
/// Weights of the planner's position evaluation, tuned by self-play hill climbing (bin/tune).
pub const PLANNER: [f32; NW] = [0.695, 1.333, 0.0566, 0.5, 0.6, 0.357, 0.25, 0.93, 0.12, 0.0622, 0.285, 0.399, 0.0512, 2.6];

/// Stronger scripted agent: one-ply lookahead over every action with a
/// target-based evaluation (how soon can I buy which valuable cards, nobles,
/// engine, and the same for the most dangerous opponent). Unseen refills are
/// treated as empty slots, so it uses no hidden information.
pub fn planner_action(g: &Game, w: &[f32; NW], rng: &mut Rng) -> usize {
    let mut m = [false; N_ACTIONS];
    g.legal(&mut m, true);
    let me = g.cur;
    let (mut best, mut pick) = (f32::NEG_INFINITY, 0);
    for a in 0..N_ACTIONS {
        if !m[a] { continue; }
        let mut h = g.clone();
        apply_blind(&mut h, a);
        let mut s = 0.0;
        while h.phase == Phase::Discard && h.cur == me && !h.over {
            let (mut b, mut bk) = (f32::NEG_INFINITY, 0);
            for k in 0..6 { if h.p[me].tok[k] > 0 {
                h.p[me].tok[k] -= 1;
                let e = eval_player(&h, me, w);
                h.p[me].tok[k] += 1;
                if e > b { b = e; bk = k; }
            } }
            h.step(A_DISCARD + bk);
        }
        if h.over { s += if h.winners >> me & 1 == 1 { 1000.0 } else { -1000.0 }; }
        s += eval_player(&h, me, w);
        let mut opp = f32::NEG_INFINITY;
        for q in 0..g.n { if q != me { opp = opp.max(eval_player(&h, q, w)); } }
        s -= w[10] * opp;
        s += rng.f32() * 1e-3;
        if s > best { best = s; pick = a; }
    }
    pick
}

/// Step without revealing the card that refills an emptied slot / a blind reserve.
pub fn apply_blind(h: &mut Game, a: usize) {
    let l = match a { 30..=41 => (a - 30) / 4, 45..=56 => (a - 45) / 4, 57..=59 => a - 57, _ => { h.step(a); return; } };
    if h.dpos[l] < h.dlen[l] { let d = h.dpos[l] as usize; h.deck[l][d] = NONE; }
    h.step(a);
}

pub fn eval_player(g: &Game, p: usize, w: &[f32; NW]) -> f32 {
    let pl = &g.p[p];
    let mut s = pl.pts as f32 * w[0];
    if pl.pts >= 15 { s += 20.0; }
    // demand for each colour among point cards on the board
    let mut val = [w[3]; 5];
    for l in 0..3 { for i in 0..g.nvis[l] as usize { let id = g.vis[l][i]; if id != NONE {
        let c = g.card(id);
        for k in 0..5 { if c.cost[k] > pl.bonus[k] { val[k] += w[9] * (c.pts as f32 * 0.5 + 0.5); } }
    } } }
    for j in 0..g.nnob as usize {
        let r = g.noble(g.nobles[j]);
        let d: i8 = (0..5).map(|k| (r[k] - pl.bonus[k]).max(0)).sum();
        s += 3.0 * w[4].powi(d as i32 + 1);
        for k in 0..5 { if r[k] > pl.bonus[k] { val[k] += w[11] * 0.3; } }
    }
    for k in 0..5 { let b = pl.bonus[k] as f32; s += w[1] * (b - 0.06 * b * b); }
    let mut tops = [0f32; 3];
    let mut consider = |id: u8, mult: f32| {
        if id == NONE { return; }
        let c = g.card(id);
        let (mut sum, mut mx) = (0i8, 0i8);
        for k in 0..5 { let x = (c.cost[k] - pl.bonus[k] - pl.tok[k]).max(0); sum += x; mx = mx.max(x); }
        let left = (sum - pl.tok[5]).max(0) as f32;
        let t = (left / w[13]).max((mx - pl.tok[5]).max(0) as f32 / 1.5);
        let v = (c.pts as f32 * w[0] + val[c.gem as usize]) * w[7].powf(t * 0.5) * mult;
        if v > tops[0] { tops = [v, tops[0], tops[1]]; } else if v > tops[1] { tops = [tops[0], v, tops[1]]; } else if v > tops[2] { tops[2] = v; }
    };
    for l in 0..3 { for i in 0..g.nvis[l] as usize { consider(g.vis[l][i], 1.0); } }
    for i in 0..pl.nres as usize { consider(pl.res[i], 1.0 + w[12]); }
    s += w[5] * tops[0] + w[6] * tops[1] + w[8] * tops[2];
    s += w[2] * (pl.total() as f32 + pl.tok[5] as f32);
    s - 0.1 * pl.nres as f32
}
