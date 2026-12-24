//! C ABI used by ai/train via ctypes.
use crate::game::N_ACTIONS;
use crate::net::Net;
use crate::obs::*;
use crate::play::*;
use std::sync::Arc;

#[no_mangle]
pub extern "C" fn sp_dims(out: *mut i64) {
    let v = [NG, NC, EC, NN, EN, OBS, N_ACTIONS];
    for (i, x) in v.iter().enumerate() { unsafe { *out.add(i) = *x as i64; } }
}
#[no_mangle]
pub extern "C" fn sp_scales(out: *mut f32) { let s = scales(); unsafe { std::ptr::copy_nonoverlapping(s.as_ptr(), out, s.len()); } }

/// nets: null-separated agent specs (first = learner is given by params instead).
#[no_mangle]
pub unsafe extern "C" fn sp_rollout(n: i64, games: i64, h: i64, params: *const f32, np: i64, pool: *const std::ffi::c_char,
    pool_frac: f32, perm_frac: f32, lambda: f32, seed: u64, threads: i64, cap: i64,
    obs: *mut i8, mask: *mut u8, act: *mut i32, logp: *mut f32, adv: *mut f32, ret: *mut f32, val: *mut f32, stats: *mut f64,
    search: *const std::ffi::c_char, search_frac: f32, pi: *mut f32) -> i64 {
    let p = std::slice::from_raw_parts(params, np as usize);
    let mut agents = vec![Agent::Net(Arc::new(Net::from_flat(h as usize, p)), 1.0, 0)];
    for s in std::ffi::CStr::from_ptr(pool).to_str().unwrap().split(',').filter(|s| !s.is_empty()) { agents.push(Agent::parse(s)); }
    let sp = std::ffi::CStr::from_ptr(search).to_str().unwrap();
    let srch = if search_frac > 0.0 { Some((crate::mcts::Params::parse(sp), search_frac)) } else { None };
    let t = threads as usize;
    let ag = &agents;
    let parts: Vec<(Samples, Stats)> = std::thread::scope(|sc| {
        let hs: Vec<_> = (0..t).map(|i| sc.spawn(move || rollout(n as usize, games as usize / t, ag, pool_frac, perm_frac, lambda, seed.wrapping_mul(7919).wrapping_add(i as u64), srch))).collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let mut at = 0usize; let mut st = [0f64; 6];
    for (s, q) in &parts {
        let k = s.act.len().min(cap as usize - at);
        std::ptr::copy_nonoverlapping(s.obs.as_ptr(), obs.add(at * OBS), k * OBS);
        std::ptr::copy_nonoverlapping(s.mask.as_ptr(), mask.add(at * N_ACTIONS), k * N_ACTIONS);
        std::ptr::copy_nonoverlapping(s.act.as_ptr(), act.add(at), k);
        std::ptr::copy_nonoverlapping(s.logp.as_ptr(), logp.add(at), k);
        std::ptr::copy_nonoverlapping(s.adv.as_ptr(), adv.add(at), k);
        std::ptr::copy_nonoverlapping(s.val.as_ptr(), val.add(at), k);
        std::ptr::copy_nonoverlapping(s.ret.as_ptr(), ret.add(at * 4), k * 4);
        if srch.is_some() { std::ptr::copy_nonoverlapping(s.pi.as_ptr(), pi.add(at * N_ACTIONS), k * N_ACTIONS); }
        at += k;
        for (a, b) in st.iter_mut().zip([q.games, q.plies, q.rounds, q.capped, q.pool_games, q.pool_wins]) { *a += b; }
    }
    for i in 0..6 { *stats.add(i) = st[i]; }
    at as i64
}
