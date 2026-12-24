//! study <players> <games> <agent> <seed> <threads> [handicap]: self-play of one agent,
//! one JSON line per player and game, for ai/train/analyse.py.
//! handicap (given to one random seat): bonus<k> | gold<k> | point<k> | first<category>
//! where category is a forced first move: take3 double res1 res2 res3 blind1 blind2 blind3.
use splendor_sim::{game::*, net::Buf, play::*, rng::Rng};
use std::io::Write;

#[derive(Default, Clone)]
struct Log {
    take3: u32, double: u32, fewer: u32, back: u32, resv: [u32; 3], blind: [u32; 3], pass: u32,
    gold_in: i32, gold_out: i32, first_res: i32, res_turns: Vec<u16>, buys: Vec<(u8, u16, bool)>, first: i32, turns: u32,
    nob_turns: Vec<u16>, deny: u32, pts10: i8, cards10: i8, pts15: i8, cards15: i8, tokens: i32,
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let (n, games): (usize, usize) = (a[1].parse().unwrap(), a[2].parse().unwrap());
    let ag = Agent::parse(&a[3]);
    let (seed, th): (u64, usize) = (a[4].parse().unwrap(), a[5].parse().unwrap());
    let hc = a.get(6).cloned().unwrap_or_default();
    std::thread::scope(|sc| for t in 0..th { let (ag, hc) = (&ag, &hc); sc.spawn(move || run(n, games / th, ag, seed * 1000 + t as u64, hc)); });
}

fn category(a: usize) -> i32 {
    match a { 0..=9 => 0, 10..=14 => 1, 15..=29 => 2, 45..=56 => 3 + (a as i32 - 45) / 4, 57..=59 => 6 + a as i32 - 57, 30..=44 => 9, _ => 10 }
}

fn run(n: usize, games: usize, ag: &Agent, seed: u64, hc: &str) {
    let mut rng = Rng::new(seed);
    let mut buf = Buf::default();
    let split = hc.find(|c: char| c.is_ascii_digit()).unwrap_or(hc.len());
    let (kind, num) = (&hc[..split], hc[split..].parse::<usize>().unwrap_or(0));
    let mut gs: Vec<(Game, Vec<Log>, usize)> = (0..games).map(|_| {
        let mut g = Game::new(n, &mut rng, 0);
        let h = rng.below(n);
        match kind { "bonus" => g.p[h].bonus[num] += 1, "gold" => { g.p[h].tok[5] += num as i8; g.bank[5] -= num as i8 }, "point" => g.p[h].pts += num as i8, _ => {} }
        (g, vec![Log { first_res: -1, first: -1, ..Default::default() }; n], h)
    }).collect();
    let mut live: Vec<usize> = (0..games).collect();
    while !live.is_empty() {
        let acts = { let v: Vec<&Game> = live.iter().map(|&i| &gs[i].0).collect(); decide(ag, &v, &mut buf, &mut rng) };
        for (&i, mut x) in live.iter().zip(acts) {
            let (g, logs, h) = &mut gs[i];
            let me = g.cur;
            if kind == "first" && me == *h && logs[me].turns == 0 && g.phase == Phase::Main {
                // best-prior action is unavailable here, so choose uniformly inside the category
                let mut m = [false; N_ACTIONS]; g.legal(&mut m, true);
                let c: Vec<usize> = (0..N_ACTIONS).filter(|&k| m[k] && category(k) == num as i32).collect();
                x = c[rng.below(c.len())];
            }
            let l = &mut logs[me];
            let t = g.round;
            if g.phase == Phase::Main { l.turns += 1; if l.first < 0 { l.first = category(x); } }
            match x {
                0..=9 => { l.take3 += 1; } 10..=14 => { l.double += 1; } 15..=29 => { l.fewer += 1; }
                30..=44 => {
                    let id = if x < 42 { g.vis[(x - 30) / 4][(x - 30) % 4] } else { g.p[me].res[x - 42] };
                    l.gold_out += (g.gold_needed(me, g.card(id))) as i32;
                    l.buys.push((id, t, x >= 42));
                }
                45..=59 => {
                    let lv = if x < 57 { (x - 45) / 4 } else { x - 57 };
                    if x < 57 {
                        l.resv[lv] += 1;
                        let c = g.card(g.vis[lv][(x - 45) % 4]);
                        // could an opponent have bought it right now?
                        if (0..n).any(|q| q != me && g.affordable(q, c)) { l.deny += 1; }
                    } else { l.blind[lv] += 1; }
                    if l.first_res < 0 { l.first_res = t as i32; }
                    l.res_turns.push(t);
                    if g.bank[5] > 0 { l.gold_in += 1; }
                }
                60 => l.pass += 1,
                61..=66 => { l.back += 1; if x == 66 { l.gold_in -= 1; } }
                _ => {}
            }
            let nob = g.p[me].nnobles;
            g.step(x);
            if g.p[me].nnobles > nob { l.nob_turns.push(t); }
            if g.cur != me || g.over {
                l.tokens += g.p[me].total() as i32;
                if t == 9 { l.pts10 = g.p[me].pts; l.cards10 = g.p[me].ncards; }
                if t == 14 { l.pts15 = g.p[me].pts; l.cards15 = g.p[me].ncards; }
            }
        }
        live.retain(|&i| !gs[i].0.over && gs[i].0.round < MAX_ROUNDS);
    }
    let mut out = String::new();
    for (i, (g, logs, h)) in gs.iter().enumerate() {
        let o = final_outcome(g);
        let start: Vec<Vec<u8>> = (0..3).map(|l| g.deck[l][..g.dpos[l] as usize].to_vec()).collect();
        for (s, l) in logs.iter().enumerate() {
            let p = &g.p[s];
            let mut lp = [0i32; 3]; let mut lc = [0i32; 3];
            for (c, _, _) in &l.buys { let c = g.card(*c); lp[c.level as usize] += c.pts as i32; lc[c.level as usize] += 1; }
            out += &format!("{{\"g\":\"{seed}-{i}\",\"s\":{s},\"h\":{},\"w\":{:.4},\"r\":{},\"pts\":{},\"cards\":{},\"nob\":{},\"lp\":{lp:?},\"lc\":{lc:?},\"bonus\":{:?},\"take3\":{},\"dbl\":{},\"few\":{},\"back\":{},\"res\":{:?},\"blind\":{:?},\"pass\":{},\"gin\":{},\"gout\":{},\"fres\":{},\"rt\":{:?},\"first\":{},\"nt\":{:?},\"deny\":{},\"p10\":{},\"c10\":{},\"p15\":{},\"c15\":{},\"tok\":{:.2},\"left\":{},\"buys\":[{}]{}}}\n",
                (s == *h) as u8, o[s], g.round, p.pts, p.ncards, p.nnobles, p.bonus, l.take3, l.double, l.fewer, l.back, l.resv, l.blind, l.pass, l.gold_in, l.gold_out, l.first_res, l.res_turns, l.first, l.nob_turns, l.deny, l.pts10, l.cards10, l.pts15, l.cards15,
                l.tokens as f32 / l.turns as f32, p.nres, l.buys.iter().map(|(c, t, r)| format!("[{c},{t},{}]", *r as u8)).collect::<Vec<_>>().join(","),
                if s == 0 { format!(",\"seen\":{start:?}") } else { String::new() });
        }
    }
    std::io::stdout().lock().write_all(out.replace(", ", ",").as_bytes()).unwrap();
}
