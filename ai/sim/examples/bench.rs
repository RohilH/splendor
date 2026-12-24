use splendor_sim::{game::*, net::*, obs::*, rng::Rng};
use std::time::Instant;
fn main() {
    let net = Net::load(&std::env::args().nth(1).unwrap()).unwrap();
    let mut rng = Rng::new(1); let mut b = Buf::default();
    let mut gs = vec![];
    while gs.len() < 256 { let mut g = Game::new(2, &mut rng, 0); for _ in 0..rng.below(60) { let mut m = [false; N_ACTIONS]; g.legal(&mut m, true); let a = splendor_sim::agents::random_action(&m, &mut rng); g.step(a); if g.over { break; } } if !g.over { gs.push(g); } }
    let mut o = vec![0i8; 256 * OBS]; let (mut l, mut v) = (vec![0f32; 256 * N_ACTIONS], vec![0f32; 1024]);
    let t = Instant::now(); for _ in 0..200 { for (i, g) in gs.iter().enumerate() { encode(g, g.cur, &mut o[i * OBS..(i + 1) * OBS]); } } println!("encode us {:.2}", t.elapsed().as_secs_f64() * 1e6 / 51200.0);
    let t = Instant::now(); let mut c = 0; for _ in 0..200 { for g in &gs { let mut h = g.clone(); h.determinize(0, &mut rng); let mut m = [false; N_ACTIONS]; c += h.legal(&mut m, true); } } println!("clone+det+legal us {:.2} {c}", t.elapsed().as_secs_f64() * 1e6 / 51200.0);
    for n in [16, 64, 128, 256] { let r = 51200 / n; let t = Instant::now(); for _ in 0..r { net.forward(&o, n, &mut b, &mut l, &mut v); } println!("fwd batch {n} us {:.2}", t.elapsed().as_secs_f64() * 1e6 / 51200.0); }
}
