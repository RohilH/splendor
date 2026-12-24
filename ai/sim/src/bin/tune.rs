//! Hill-climbs the planner's weights in self-play. tune <players> <seconds> <seed>
use splendor_sim::{agents::*, play::*, rng::Rng};
fn main() {
    let a: Vec<usize> = std::env::args().skip(1).map(|x| x.parse().unwrap()).collect();
    let mut rng = Rng::new(a[2] as u64);
    let mut w = PLANNER;
    let t = std::time::Instant::now();
    let mut acc = 0; let mut it = 0;
    while t.elapsed().as_secs() < a[1] as u64 {
        let mut c = w;
        for k in 0..NW { if rng.f32() < 0.35 { c[k] *= (0.5 * (rng.f32() + rng.f32() + rng.f32() - 1.5)).exp(); } }
        for k in [4, 7] { c[k] = c[k].min(0.98); }
        it += 1;
        let base = 1.0 / a[0] as f64;
        let (m, _, _) = arena(a[0], 150, &Agent::Planner(c), &Agent::Planner(w), it, 1);
        if m < base + 0.02 { continue; }
        let (m, se, _) = arena(a[0], 1500, &Agent::Planner(c), &Agent::Planner(w), it + 1000000, 1);
        if m > base + 2.0 * se { w = c; acc += 1; }
    }
    let (h, _, r) = arena(a[0], 1000, &Agent::Planner(w), &Agent::Heuristic, 77, 1);
    let (p, _, _) = arena(a[0], 1000, &Agent::Planner(w), &Agent::Planner(PLANNER), 78, 1);
    println!("tries {it} accepted {acc} vs heuristic {h:.3} vs start {p:.3} rounds {r:.1}\n{w:?}");
}
