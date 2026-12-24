//! fixture <players> <weights.bin> <seed>: positions with network outputs, used by
//! the TypeScript tests to prove both implementations agree. JSON on stdout.
use splendor_sim::{game::*, net::*, obs::*, rng::Rng};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let n: usize = a[1].parse().unwrap();
    let net = Net::load(&a[2]).unwrap();
    let mut rng = Rng::new(a[3].parse().unwrap());
    let mut buf = Buf::default();
    let mut games = vec![];
    for _ in 0..3 {
        let mut g = Game::new(n, &mut rng, 0);
        let decks: Vec<String> = (0..3).map(|l| format!("{:?}", &g.deck[l][..g.dlen[l] as usize])).collect();
        let nobles = format!("{:?}", &g.nobles[..g.nnob as usize]);
        let (mut acts, mut checks) = (vec![], vec![]);
        while !g.over && acts.len() < 400 {
            let mut m = [false; N_ACTIONS];
            let c = g.legal(&mut m, true);
            let (mut o, mut l, mut v) = (vec![0i8; OBS], vec![0f32; N_ACTIONS], vec![0f32; 4]);
            encode(&g, g.cur, &mut o);
            net.forward(&o, 1, &mut buf, &mut l, &mut v);
            if acts.len() % 9 == 0 || g.phase != Phase::Main && rng.below(4) == 0 {
                let lg: Vec<String> = (0..N_ACTIONS).filter(|&i| m[i]).map(|i| format!("[{i},{:.3}]", l[i])).collect();
                let va: Vec<String> = value_abs(&v, n, g.cur)[..n].iter().map(|x| format!("{x:.4}")).collect();
                checks.push(format!("{{\"at\":{},\"logits\":[{}],\"value\":[{}]}}", acts.len(), lg.join(","), va.join(",")));
            }
            // mostly sensible play with some random moves for coverage
            let pick = if rng.f32() < 0.25 { let k = rng.below(c); (0..N_ACTIONS).filter(|&i| m[i]).nth(k).unwrap() }
                else { (0..N_ACTIONS).filter(|&i| m[i]).max_by(|&x, &y| l[x].total_cmp(&l[y])).unwrap() };
            acts.push(pick);
            g.step(pick);
        }
        games.push(format!("{{\"decks\":[{}],\"nobles\":{},\"actions\":{:?},\"winners\":{},\"checks\":[\n{}]}}", decks.join(","), nobles, acts, g.winners, checks.join(",\n")));
    }
    println!("{}", format!("{{\"players\":{n},\"games\":[{}]}}", games.join(",")).replace(", ", ","));
}
