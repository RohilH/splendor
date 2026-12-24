//! arena <players> <deals> <agent A> <agent B> [seed] [threads]
use splendor_sim::play::*;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let n: usize = a[1].parse().unwrap();
    let t0 = std::time::Instant::now();
    let (w, se, r) = arena(n, a[2].parse().unwrap(), &Agent::parse(&a[3]), &Agent::parse(&a[4]),
        a.get(5).map_or(1, |x| x.parse().unwrap()), a.get(6).map_or(3, |x| x.parse().unwrap()));
    println!("{n}p {} vs {}: {:.2}% +- {:.2} (95%) base {:.1}% rounds {:.1} [{:.1}s]", a[3], a[4], w * 100.0, se * 196.0, 100.0 / n as f64, r, t0.elapsed().as_secs_f64());
}
