//! Differential test, Rust side: see ai/tools/parityDump.ts.
use splendor_sim::game::*;
use std::io::BufRead;
fn main() {
    let (mut games, mut steps, mut over, mut disc, mut nob, mut shared) = (0, 0, 0, 0, 0, 0);
    let mut g: Option<Game> = None;
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        let f: Vec<&str> = line.split(' ').collect();
        let nums = |s: &str| -> Vec<usize> { if s == "-" { vec![] } else { s.split(',').map(|x| x.parse().unwrap()).collect() } };
        if f[0] == "N" {
            let mut d = [[NONE; 40]; 3];
            for l in 0..3 { for (i, c) in nums(f[2 + l]).iter().enumerate() { d[l][i] = *c as u8; } }
            let nb: Vec<u8> = nums(f[5]).iter().map(|&x| x as u8).collect();
            g = Some(Game::from_order(f[1].parse().unwrap(), d, &nb, 0));
            games += 1;
        } else if f[0] == "A" {
            let g = g.as_mut().unwrap();
            let mut m = [false; N_ACTIONS];
            g.legal(&mut m, false);
            let mine: Vec<usize> = (0..N_ACTIONS).filter(|&i| m[i]).collect();
            assert_eq!(mine, nums(f[3]), "legal mismatch in game {games}: {}", g.dump());
            g.step(f[1].parse().unwrap());
            for d in nums(f[2]) { assert!(g.phase == Phase::Discard); disc += 1; g.step(A_DISCARD + d); }
            assert!(g.phase != Phase::Discard);
            if g.phase == Phase::Noble { nob += 1; }
            assert_eq!(g.dump(), f[4], "state mismatch in game {games}");
            if g.over { over += 1; if g.winners.count_ones() > 1 { shared += 1; } }
            steps += 1;
        }
    }
    println!("OK games={games} steps={steps} finished={over} discards={disc} noble_choices={nob} shared_wins={shared}");
}
