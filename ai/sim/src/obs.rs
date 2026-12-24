//! Seat-relative observation encoding. Every feature is a small integer; the
//! networks multiply by the fixed scales below. Only public information and the
//! viewer's own hidden cards are read. shared/ai/encode.ts mirrors this file.
use crate::game::*;

pub const NG: usize = 251; // global features
pub const NC: usize = 40; // features per card entity
pub const EC: usize = 24; // 12 visible + 3 own reserved + 3x3 opponents' reserved
pub const NN: usize = 16; // features per noble
pub const EN: usize = 5;
pub const OBS: usize = NG + EC * NC + EN * NN;

pub fn scales() -> Vec<f32> {
    let mut s = vec![];
    s.extend([1., 1., 1., 0.33]); // phase, excess
    s.extend([1.; 4]); // my seat
    s.push(1.); // final round
    s.push(1. / 30.); // round
    s.extend([1. / 36., 1. / 26., 1. / 16.]); // decks
    s.extend([1. / 5.; 6]); // bank
    s.extend([1.; 20]); // bank thresholds
    s.extend([0.2; 4]); // nobles left, points lead etc.
    while s.len() < 47 { s.push(1.); }
    for _ in 0..4 {
        s.push(1.);
        s.extend([1. / 3.; 6]); s.push(0.1);
        s.extend([1. / 3.; 5]); s.push(1. / 8.); s.push(1. / 10.); s.push(0.5);
        s.extend([1.; 15]); s.extend([1.; 20]);
    }
    assert_eq!(s.len(), NG);
    for _ in 0..EC {
        s.extend([1., 1., 1., 1., 1., 1. / 3.]);
        s.extend([1.; 5]);
        s.extend([1. / 3.; 15]);
        s.extend([0.2, 0.25, 1., 0.2, 1., 1., 0.33, 1.]);
        s.extend([0.25, 0.25, 0.25, 1., 1., 1.]);
    }
    for _ in 0..EN { s.push(1.); s.extend([0.33; 10]); s.extend([0.2; 4]); s.push(1.); }
    assert_eq!(s.len(), OBS);
    s
}

#[inline]
fn put(o: &mut [i8], i: &mut usize, v: i32) { o[*i] = v.clamp(-127, 127) as i8; *i += 1; }

fn card_feats(g: &Game, o: &mut [i8], id: u8, owner: usize, me: usize, reserved: bool, hidden: bool) {
    // o is zeroed, length NC
    let c = g.card(id);
    o[0] = 1;
    o[1 + c.level as usize] = 1;
    if hidden { o[4] = 1; o[30] = 1; return; }
    let pl = &g.p[owner];
    o[5] = c.pts as i8;
    o[6 + c.gem as usize] = 1;
    let (mut need_s, mut short_s) = (0, 0);
    for k in 0..5 {
        let need = (c.cost[k] - pl.bonus[k]).max(0);
        let short = (need - pl.tok[k]).max(0);
        o[11 + k] = c.cost[k]; o[16 + k] = need; o[21 + k] = short;
        need_s += need; short_s += short;
    }
    o[26] = short_s;
    o[27] = (short_s - pl.tok[5]).max(0);
    o[28] = (short_s <= pl.tok[5]) as i8;
    o[29] = need_s;
    o[30] = reserved as i8;
    o[31] = (pl.pts + c.pts as i8 >= 15) as i8;
    let mut helped = 0;
    let mut close = 0;
    let gk = c.gem as usize;
    for j in 0..g.nnob as usize {
        let r = g.noble(g.nobles[j]);
        if r[gk] > pl.bonus[gk] {
            helped += 1;
            let d: i8 = (0..5).map(|k| (r[k] - pl.bonus[k]).max(0)).sum();
            if d == 1 { close = 1; }
        }
    }
    o[32] = helped; o[33] = close;
    if owner == me {
        for r in 1..g.n {
            let q = (me + r) % g.n;
            let s = (g.gold_needed(q, c) - g.p[q].tok[5]).max(0);
            o[33 + r] = s; o[36 + r] = (s == 0) as i8;
        }
    }
}

/// Encode the position from the viewpoint of `me` (normally the player to act).
pub fn encode(g: &Game, me: usize, o: &mut [i8]) {
    o.fill(0);
    let mut i = 0;
    let b = |x: bool| x as i32;
    put(o, &mut i, b(g.phase == Phase::Main));
    put(o, &mut i, b(g.phase == Phase::Discard));
    put(o, &mut i, b(g.phase == Phase::Noble));
    put(o, &mut i, (g.p[g.cur].total() as i32 - 10).max(0));
    for s in 0..4 { put(o, &mut i, b(s == me)); }
    put(o, &mut i, b((0..g.n).any(|q| g.p[q].pts >= 15)));
    put(o, &mut i, 0); // unused: the round number is not part of the public state
    for l in 0..3 { put(o, &mut i, g.deck_left(l) as i32); }
    for k in 0..6 { put(o, &mut i, g.bank[k] as i32); }
    for k in 0..5 { for t in 1..=4 { put(o, &mut i, b(g.bank[k] >= t)); } }
    put(o, &mut i, g.nnob as i32);
    let best_opp = (0..g.n).filter(|&q| q != me).map(|q| g.p[q].pts).max().unwrap() as i32;
    put(o, &mut i, g.p[me].pts as i32 - best_opp);
    put(o, &mut i, (15 - g.p[me].pts as i32).max(0));
    put(o, &mut i, (15 - best_opp).max(0));
    i = 47;
    for r in 0..4 {
        if r < g.n {
            let p = &g.p[(me + r) % g.n];
            put(o, &mut i, 1);
            for k in 0..6 { put(o, &mut i, p.tok[k] as i32); }
            put(o, &mut i, p.total() as i32);
            for k in 0..5 { put(o, &mut i, p.bonus[k] as i32); }
            put(o, &mut i, p.pts as i32); put(o, &mut i, p.ncards as i32); put(o, &mut i, p.nres as i32);
            for k in 0..5 { for t in 1..=3 { put(o, &mut i, b(p.tok[k] >= t)); } }
            for k in 0..5 { for t in 1..=4 { put(o, &mut i, b(p.bonus[k] >= t)); } }
        } else { i += 51; }
    }
    debug_assert_eq!(i, NG);
    for l in 0..3 { for s in 0..g.nvis[l] as usize {
        let a = NG + (l * 4 + s) * NC;
        card_feats(g, &mut o[a..a + NC], g.vis[l][s], me, me, false, g.fresh as usize == l * 4 + s);
    } }
    for r in 0..g.n {
        let q = (me + r) % g.n;
        for s in 0..g.p[q].nres as usize {
            let a = NG + (12 + r * 3 + s) * NC;
            card_feats(g, &mut o[a..a + NC], g.p[q].res[s], q, me, true, (r > 0 && g.p[q].hid[s]) || g.unseen_own(q, s));
        }
    }
    for j in 0..g.nnob as usize {
        let a = NG + EC * NC + j * NN;
        let o = &mut o[a..a + NN];
        let r = g.noble(g.nobles[j]);
        o[0] = 1;
        for k in 0..5 { o[1 + k] = r[k]; o[6 + k] = (r[k] - g.p[me].bonus[k]).max(0); }
        for d in 0..g.n {
            let q = (me + d) % g.n;
            o[11 + d] = (0..5).map(|k| (r[k] - g.p[q].bonus[k]).max(0)).sum();
        }
        o[15] = (g.phase == Phase::Noble && o[11] == 0) as i8;
    }
}
