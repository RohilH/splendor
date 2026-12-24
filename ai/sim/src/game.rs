//! Exact Splendor rules, mirroring shared/game/engine.ts.
//!
//! Token returns are modelled as sequential single-token sub-decisions
//! (`Phase::Discard`), and noble choice as `Phase::Noble`; everything else is
//! one atomic action. Reserving with 10 tokens always picks up the gold and
//! then returns one token; returning that gold equals declining it in the
//! TypeScript engine.
use crate::cards::{CARDS, NOBLES};
use crate::rng::Rng;
use std::sync::OnceLock;

pub const NONE: u8 = 255;
pub const N_ACTIONS: usize = 72;
pub const A_TAKE3: usize = 0; // 10
pub const A_DOUBLE: usize = 10; // 5
pub const A_TAKE2: usize = 15; // 10
pub const A_TAKE1: usize = 25; // 5
pub const A_BUY: usize = 30; // 12 (level*4+slot)
pub const A_BUYRES: usize = 42; // 3
pub const A_RES: usize = 45; // 12
pub const A_RESDECK: usize = 57; // 3
pub const A_PASS: usize = 60;
pub const A_DISCARD: usize = 61; // 6
pub const A_NOBLE: usize = 67; // 5 (board index)

pub const TAKE3: [[usize; 3]; 10] = [
    [0, 1, 2], [0, 1, 3], [0, 1, 4], [0, 2, 3], [0, 2, 4],
    [0, 3, 4], [1, 2, 3], [1, 2, 4], [1, 3, 4], [2, 3, 4],
];
pub const TAKE2: [[usize; 2]; 10] = [
    [0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4],
];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Card {
    pub level: u8,
    pub pts: u8,
    pub gem: u8,
    pub cost: [i8; 5],
}

pub struct Tables {
    pub cards: Vec<[Card; 90]>, // indexed by colour permutation (0 = identity)
    pub nobles: Vec<[[i8; 5]; 10]>,
    pub perms: Vec<[usize; 5]>,
}

pub fn tables() -> &'static Tables {
    static T: OnceLock<Tables> = OnceLock::new();
    T.get_or_init(|| {
        let mut perms = vec![];
        for a in 0..5 { for b in 0..5 { for c in 0..5 { for d in 0..5 { for e in 0..5 {
            let p = [a, b, c, d, e];
            let mut seen = [false; 5];
            p.iter().for_each(|&x| seen[x] = true);
            if seen.iter().all(|&s| s) { perms.push(p); }
        }}}}}
        let mut cards = vec![];
        let mut nobles = vec![];
        for p in &perms {
            let mut cs = [Card { level: 0, pts: 0, gem: 0, cost: [0; 5] }; 90];
            for (i, &(l, pt, g, cost)) in CARDS.iter().enumerate() {
                let mut c = [0i8; 5];
                for k in 0..5 { c[p[k]] = cost[k] as i8; }
                cs[i] = Card { level: l - 1, pts: pt, gem: p[g as usize] as u8, cost: c };
            }
            cards.push(cs);
            let mut ns = [[0i8; 5]; 10];
            for (i, r) in NOBLES.iter().enumerate() {
                for k in 0..5 { ns[i][p[k]] = r[k] as i8; }
            }
            nobles.push(ns);
        }
        Tables { cards, nobles, perms }
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase { Main, Discard, Noble }

#[derive(Clone, Copy, Debug)]
pub struct Player {
    pub tok: [i8; 6],
    pub bonus: [i8; 5],
    pub pts: i8,
    pub ncards: i8,
    pub nnobles: i8,
    pub nres: u8,
    pub res: [u8; 3],
    pub hid: [bool; 3],
}

impl Player {
    pub fn total(&self) -> i8 { self.tok.iter().sum() }
}

#[derive(Clone)]
pub struct Game {
    pub n: usize,
    pub cur: usize,
    pub phase: Phase,
    pub over: bool,
    pub winners: u8,
    pub round: u16,
    pub perm: u8,
    pub bank: [i8; 6],
    pub p: [Player; 4],
    pub vis: [[u8; 4]; 3],
    pub nvis: [u8; 3],
    pub deck: [[u8; 40]; 3],
    pub dpos: [u8; 3],
    pub dlen: [u8; 3],
    pub nobles: [u8; 5],
    pub nnob: u8,
    /// The player to act just reserved blind and must return a token before
    /// looking at the card (the TypeScript engine takes both in one action).
    pub blind: bool,
    /// Board slot (level*4+index) refilled this turn, equally unseen until the turn ends.
    pub fresh: u8,
}

pub const LV_START: [usize; 4] = [0, 40, 70, 90];

impl Game {
    pub fn new(n: usize, rng: &mut Rng, perm: u8) -> Game {
        let mut decks = [[NONE; 40]; 3];
        for l in 0..3 {
            let len = LV_START[l + 1] - LV_START[l];
            for i in 0..len { decks[l][i] = (LV_START[l] + i) as u8; }
            rng.shuffle(&mut decks[l][..len]);
        }
        let mut nob: [u8; 10] = std::array::from_fn(|i| i as u8);
        rng.shuffle(&mut nob);
        Game::from_order(n, decks, &nob[..n + 1], perm)
    }

    pub fn from_order(n: usize, deck: [[u8; 40]; 3], nob: &[u8], perm: u8) -> Game {
        let c = [4i8, 5, 7][n - 2];
        let mut g = Game {
            n, cur: 0, phase: Phase::Main, over: false, winners: 0, round: 0, perm,
            bank: [c, c, c, c, c, 5],
            p: [Player { tok: [0; 6], bonus: [0; 5], pts: 0, ncards: 0, nnobles: 0, nres: 0, res: [NONE; 3], hid: [false; 3] }; 4],
            vis: [[NONE; 4]; 3], nvis: [4; 3], deck, dpos: [4; 3], dlen: [40, 30, 20],
            nobles: [NONE; 5], nnob: nob.len() as u8, blind: false, fresh: NONE,
        };
        for l in 0..3 { for i in 0..4 { g.vis[l][i] = deck[l][i]; } }
        g.nobles[..nob.len()].copy_from_slice(nob);
        g
    }

    #[inline] pub fn card(&self, id: u8) -> &'static Card { &tables().cards[self.perm as usize][id as usize] }
    #[inline] pub fn noble(&self, id: u8) -> &'static [i8; 5] { &tables().nobles[self.perm as usize][id as usize] }
    #[inline] pub fn deck_left(&self, l: usize) -> u8 { self.dlen[l] - self.dpos[l] }

    /// Tokens missing after bonuses and coloured tokens (i.e. gold required).
    #[inline]
    pub fn gold_needed(&self, p: usize, c: &Card) -> i8 {
        let pl = &self.p[p];
        let mut s = 0;
        for k in 0..5 { s += (c.cost[k] - pl.bonus[k] - pl.tok[k]).max(0); }
        s
    }
    #[inline]
    pub fn affordable(&self, p: usize, c: &Card) -> bool { self.gold_needed(p, c) <= self.p[p].tok[5] }

    pub fn noble_ok(&self, p: usize, id: u8) -> bool {
        let r = self.noble(id);
        (0..5).all(|k| self.p[p].bonus[k] >= r[k])
    }

    /// Every action the engine accepts. `prune` drops options that are weakly
    /// dominated (taking fewer tokens than possible, passing voluntarily).
    pub fn legal(&self, mask: &mut [bool; N_ACTIONS], prune: bool) -> usize {
        *mask = [false; N_ACTIONS];
        if self.over { return 0; }
        let me = &self.p[self.cur];
        match self.phase {
            Phase::Discard => {
                for k in 0..6 { mask[A_DISCARD + k] = me.tok[k] > 0; }
            }
            Phase::Noble => {
                for j in 0..self.nnob as usize { mask[A_NOBLE + j] = self.noble_ok(self.cur, self.nobles[j]); }
            }
            Phase::Main => {
                let av = (0..5).filter(|&k| self.bank[k] > 0).count();
                for (i, t) in TAKE3.iter().enumerate() { mask[A_TAKE3 + i] = t.iter().all(|&k| self.bank[k] > 0); }
                for k in 0..5 { mask[A_DOUBLE + k] = self.bank[k] >= 4; }
                if !prune || av == 2 {
                    for (i, t) in TAKE2.iter().enumerate() { mask[A_TAKE2 + i] = t.iter().all(|&k| self.bank[k] > 0); }
                }
                if !prune || av == 1 {
                    for k in 0..5 { mask[A_TAKE1 + k] = self.bank[k] > 0; }
                }
                for l in 0..3 { for i in 0..self.nvis[l] as usize {
                    mask[A_BUY + l * 4 + i] = self.affordable(self.cur, self.card(self.vis[l][i]));
                    mask[A_RES + l * 4 + i] = me.nres < 3;
                }
                mask[A_RESDECK + l] = me.nres < 3 && self.deck_left(l) > 0; }
                for i in 0..me.nres as usize { mask[A_BUYRES + i] = self.affordable(self.cur, self.card(me.res[i])); }
                if !prune || !mask.iter().any(|&b| b) { mask[A_PASS] = true; }
            }
        }
        mask.iter().filter(|&&b| b).count()
    }

    fn take(&mut self, k: usize, c: i8) { self.p[self.cur].tok[k] += c; self.bank[k] -= c; }

    fn pay(&mut self, id: u8) {
        let c = self.card(id);
        let pl = &mut self.p[self.cur];
        let mut gold = 0;
        for k in 0..5 {
            let need = (c.cost[k] - pl.bonus[k]).max(0);
            let use_ = need.min(pl.tok[k]);
            gold += need - use_;
            pl.tok[k] -= use_;
            self.bank[k] += use_;
        }
        debug_assert!(gold <= pl.tok[5]);
        pl.tok[5] -= gold;
        self.bank[5] += gold;
        pl.bonus[c.gem as usize] += 1;
        pl.pts += c.pts as i8;
        pl.ncards += 1;
    }

    fn refill(&mut self, l: usize, i: usize) {
        if self.dpos[l] < self.dlen[l] {
            self.vis[l][i] = self.deck[l][self.dpos[l] as usize];
            self.dpos[l] += 1;
        } else {
            for j in i..3 { self.vis[l][j] = self.vis[l][j + 1]; }
            self.vis[l][3] = NONE;
            self.nvis[l] -= 1;
        }
    }

    fn after_tokens(&mut self) {
        if self.p[self.cur].total() > 10 { self.phase = Phase::Discard; } else { self.resolve(); }
    }

    pub fn step(&mut self, a: usize) {
        debug_assert!(!self.over);
        match a {
            0..=9 => { for &k in &TAKE3[a] { self.take(k, 1); } self.after_tokens(); }
            10..=14 => { self.take(a - A_DOUBLE, 2); self.after_tokens(); }
            15..=24 => { for &k in &TAKE2[a - A_TAKE2] { self.take(k, 1); } self.after_tokens(); }
            25..=29 => { self.take(a - A_TAKE1, 1); self.after_tokens(); }
            30..=41 => {
                let (l, i) = ((a - A_BUY) / 4, (a - A_BUY) % 4);
                self.pay(self.vis[l][i]);
                self.refill(l, i);
                self.resolve();
            }
            42..=44 => {
                let i = a - A_BUYRES;
                let c = self.p[self.cur].res[i];
                self.pay(c);
                let pl = &mut self.p[self.cur];
                for j in i..2 { pl.res[j] = pl.res[j + 1]; pl.hid[j] = pl.hid[j + 1]; }
                pl.res[2] = NONE; pl.hid[2] = false;
                pl.nres -= 1;
                self.resolve();
            }
            45..=59 => {
                let (card, hid);
                if a < A_RESDECK {
                    let (l, i) = ((a - A_RES) / 4, (a - A_RES) % 4);
                    card = self.vis[l][i]; hid = false;
                    if self.dpos[l] < self.dlen[l] { self.fresh = (l * 4 + i) as u8; }
                    self.refill(l, i);
                } else {
                    let l = a - A_RESDECK;
                    card = self.deck[l][self.dpos[l] as usize]; hid = true; self.blind = true;
                    self.dpos[l] += 1;
                }
                let pl = &mut self.p[self.cur];
                let i = pl.nres as usize;
                pl.res[i] = card; pl.hid[i] = hid; pl.nres += 1;
                if self.bank[5] > 0 { self.take(5, 1); }
                self.after_tokens();
            }
            A_PASS => self.resolve(),
            61..=66 => { self.take(a - A_DISCARD, -1); self.after_tokens(); }
            _ => { self.claim(a - A_NOBLE); self.end_turn(); }
        }
    }

    fn claim(&mut self, j: usize) {
        let pl = &mut self.p[self.cur];
        pl.pts += 3; pl.nnobles += 1;
        for i in j..4 { self.nobles[i] = self.nobles[i + 1]; }
        self.nobles[4] = NONE;
        self.nnob -= 1;
    }

    fn resolve(&mut self) {
        let mut cnt = 0; let mut idx = 0;
        for j in 0..self.nnob as usize {
            if self.noble_ok(self.cur, self.nobles[j]) { cnt += 1; idx = j; }
        }
        match cnt {
            0 => self.end_turn(),
            1 => { self.claim(idx); self.end_turn(); }
            _ => self.phase = Phase::Noble,
        }
    }

    fn end_turn(&mut self) {
        self.phase = Phase::Main;
        self.blind = false;
        self.fresh = NONE;
        self.cur = (self.cur + 1) % self.n;
        if self.cur == 0 {
            self.round += 1;
            let hi = (0..self.n).map(|i| self.p[i].pts).max().unwrap();
            if hi >= 15 {
                let few = (0..self.n).filter(|&i| self.p[i].pts == hi).map(|i| self.p[i].ncards).min().unwrap();
                self.over = true;
                self.winners = (0..self.n).filter(|&i| self.p[i].pts == hi && self.p[i].ncards == few).fold(0, |m, i| m | 1 << i);
            }
        }
    }

    /// Winner shares per absolute seat (all equal when the game was cut off).
    pub fn outcome(&self) -> [f32; 4] {
        let mut o = [0f32; 4];
        if self.winners == 0 { for i in 0..self.n { o[i] = 1.0 / self.n as f32; } return o; }
        let c = self.winners.count_ones() as f32;
        for i in 0..self.n { if self.winners >> i & 1 == 1 { o[i] = 1.0 / c; } }
        o
    }

    /// Is reserve `i` of `q` a card its owner has not looked at yet?
    pub fn unseen_own(&self, q: usize, i: usize) -> bool { self.blind && q == self.cur && i + 1 == self.p[q].nres as usize }

    /// Re-sample everything `viewer` cannot see: deck orders and opponents'
    /// face-down reserves, uniformly over the unseen cards of each level.
    pub fn determinize(&mut self, viewer: usize, rng: &mut Rng) {
        for l in 0..3 {
            let mut slots: [(usize, usize); 9] = [(0, 0); 9]; let mut ns = 0;
            let mut pool = [NONE; 60]; let mut np = 0;
            for i in self.dpos[l]..self.dlen[l] { pool[np] = self.deck[l][i as usize]; np += 1; }
            for q in 0..self.n { for i in 0..self.p[q].nres as usize {
                if q == viewer && !self.unseen_own(q, i) { continue; }
                let c = self.p[q].res[i];
                if self.p[q].hid[i] && (LV_START[l]..LV_START[l + 1]).contains(&(c as usize)) {
                    pool[np] = c; np += 1; slots[ns] = (q, i); ns += 1;
                }
            } }
            let fresh = self.fresh != NONE && self.fresh as usize / 4 == l;
            if fresh { pool[np] = self.vis[l][self.fresh as usize % 4]; np += 1; }
            rng.shuffle(&mut pool[..np]);
            if fresh { np -= 1; self.vis[l][self.fresh as usize % 4] = pool[np]; }
            for s in 0..ns { np -= 1; self.p[slots[s].0].res[slots[s].1] = pool[np]; }
            for (j, i) in (self.dpos[l]..self.dlen[l]).enumerate() { self.deck[l][i as usize] = pool[j]; }
        }
    }

    /// Compact text form used by the differential tests.
    pub fn dump(&self) -> String {
        use std::fmt::Write;
        let mut s = String::new();
        let _ = write!(s, "{}|{}|{:?}|{}|", self.cur, self.phase as u8, self.over, self.winners);
        for b in self.bank { let _ = write!(s, "{},", b); }
        for i in 0..self.n {
            let p = &self.p[i];
            let _ = write!(s, "|");
            for t in p.tok { let _ = write!(s, "{},", t); }
            for t in p.bonus { let _ = write!(s, "{},", t); }
            let _ = write!(s, "{},{},{};", p.pts, p.ncards, p.nnobles);
            for j in 0..p.nres as usize { let _ = write!(s, "{}{},", p.res[j], if p.hid[j] { "h" } else { "" }); }
        }
        for l in 0..3 {
            let _ = write!(s, "|");
            for i in 0..self.nvis[l] as usize { let _ = write!(s, "{},", self.vis[l][i]); }
            let _ = write!(s, ";");
            for i in self.dpos[l]..self.dlen[l] { let _ = write!(s, "{},", self.deck[l][i as usize]); }
        }
        let _ = write!(s, "|");
        for j in 0..self.nnob as usize { let _ = write!(s, "{},", self.nobles[j]); }
        s
    }
}

/// Handicaps for counterfactual experiments ("how much does it cost never to reserve?").
pub const BAN_RESERVE: u32 = 1;
pub const BAN_BLIND: u32 = 2;
pub const BAN_DOUBLE: u32 = 4;
pub const BAN_BUY1: u32 = 8;
pub const BAN_BUY2: u32 = 16;
pub const BAN_BUY3: u32 = 32;
pub const BAN_NOBLES: u32 = 64; // plays as if no nobles were on the board
pub const BAN_RESERVE_LOW: u32 = 128; // only level-3 cards may be reserved
pub const BAN_RESERVE_TOP: u32 = 256; // no level-3 reserves
/// Cross-play: show the network a table of 2 or 3, the player and the leading opponent(s).
pub const PROJECT2: u32 = 512;
pub const PROJECT3: u32 = 1024;
impl Game {
    pub fn project(&self, k: usize) -> Game {
        let mut g = self.clone();
        if self.n <= k { return g; }
        let mut opp: Vec<usize> = (0..self.n).filter(|&q| q != self.cur).collect();
        opp.sort_by_key(|&q| -(self.p[q].pts as i32 * 100 + self.p[q].ncards as i32));
        opp.truncate(k - 1);
        opp.sort_by_key(|&q| (q + self.n - self.cur) % self.n);
        // keep the seat order relative to the round
        let me = opp.iter().filter(|&&q| q < self.cur).count();
        g.n = k; g.cur = me;
        g.p[me] = self.p[self.cur];
        for (i, &q) in opp.iter().enumerate() { g.p[(me + 1 + i) % k] = self.p[q]; }
        g
    }
}
/// Removes banned actions unless nothing else is legal.
pub fn restrict(m: &mut [bool; N_ACTIONS], ban: u32) {
    if ban & (BAN_NOBLES - 1) == 0 && ban & (BAN_RESERVE_LOW | BAN_RESERVE_TOP) == 0 { return; }
    let old = *m;
    let mut off = |f: u32, r: std::ops::Range<usize>| if ban & f != 0 { m[r].fill(false); };
    off(BAN_RESERVE, 45..60);
    off(BAN_BLIND, 57..60);
    off(BAN_DOUBLE, 10..15);
    off(BAN_BUY1, 30..34); off(BAN_BUY2, 34..38); off(BAN_BUY3, 38..42);
    off(BAN_RESERVE_LOW, 45..53); off(BAN_RESERVE_LOW, 57..59);
    off(BAN_RESERVE_TOP, 53..57); off(BAN_RESERVE_TOP, 59..60);
    if !m.iter().any(|&b| b) { *m = old; }
}
