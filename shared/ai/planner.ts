/**
 * Hand-written one-ply planner behind the medium level: tries every move and
 * scores the position by points, engine, noble progress and how soon the best
 * cards become affordable, minus the same for the most dangerous opponent.
 * Mirrors `planner_action` in ai/sim/src/agents.rs; its weights were tuned by
 * self-play there.
 */
import { A_DISCARD, CARDS, PHASE_DISCARD, nobleReq, tokenTotal, type Rng, type Sim } from "./sim";

const W = {
  points: 0.695, engine: 1.333, token: 0.0566, bonus: 0.5, noble: 0.6, first: 0.357, second: 0.25, delay: 0.93,
  third: 0.12, demand: 0.0622, opponent: 0.285, nobleDemand: 0.399, reserved: 0.0512, pace: 2.6,
};

const evaluate = (s: Sim, seat: number): number => {
  const q = s.p[seat];
  let score = q.pts * W.points + (q.pts >= 15 ? 20 : 0);
  const worth = [W.bonus, W.bonus, W.bonus, W.bonus, W.bonus];
  for (const row of s.vis) {
    for (const id of row) {
      if (id < 0) continue; // a refill nobody has seen yet
      const c = CARDS[id];
      for (let k = 0; k < 5; k++) if (c.cost[k] > q.bonus[k]) worth[k] += W.demand * (c.pts * 0.5 + 0.5);
    }
  }
  for (const id of s.nobles) {
    const r = nobleReq(id);
    let left = 0;
    for (let k = 0; k < 5; k++) {
      if (r[k] <= q.bonus[k]) continue;
      left += r[k] - q.bonus[k];
      worth[k] += W.nobleDemand * 0.3;
    }
    score += 3 * W.noble ** (left + 1);
  }
  for (const b of q.bonus) score += W.engine * (b - 0.06 * b * b);
  const top = [0, 0, 0];
  const consider = (id: number, factor: number): void => {
    if (id < 0) return;
    const c = CARDS[id];
    let sum = 0;
    let max = 0;
    for (let k = 0; k < 5; k++) {
      const d = Math.max(0, c.cost[k] - q.bonus[k] - q.tok[k]);
      sum += d;
      max = Math.max(max, d);
    }
    const turns = Math.max(Math.max(0, sum - q.tok[5]) / W.pace, Math.max(0, max - q.tok[5]) / 1.5);
    top.push((c.pts * W.points + worth[c.gem]) * W.delay ** (turns * 0.5) * factor);
    top.sort((a, b) => b - a).pop();
  };
  for (const row of s.vis) for (const id of row) consider(id, 1);
  for (const id of q.res) consider(id, 1 + W.reserved);
  score += W.first * top[0] + W.second * top[1] + W.third * top[2];
  return score + W.token * (tokenTotal(q) + q.tok[5]) - 0.1 * q.res.length;
};

export const plannerAction = (s: Sim, rng: Rng): number => {
  const legal = s.legal();
  if (legal.length === 1) return legal[0];
  const me = s.cur;
  let best = legal[0];
  let bestScore = -Infinity;
  for (const a of legal) {
    const h = s.clone(); // decks hold no real cards here, so refills stay unknown
    h.step(a);
    while (h.phase === PHASE_DISCARD && h.cur === me && !h.over) {
      let give = 0;
      let giveScore = -Infinity;
      const tok = h.p[me].tok;
      for (let k = 0; k < 6; k++) {
        if (tok[k] === 0) continue;
        tok[k] -= 1;
        const v = evaluate(h, me);
        tok[k] += 1;
        if (v > giveScore) { giveScore = v; give = k; }
      }
      h.step(A_DISCARD + give);
    }
    let threat = -Infinity;
    for (let i = 0; i < h.n; i++) if (i !== me) threat = Math.max(threat, evaluate(h, i));
    let score = evaluate(h, me) - W.opponent * threat + rng() * 1e-3;
    if (h.over) score += h.outcome[me] > 0 ? 1000 : -1000;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
};
