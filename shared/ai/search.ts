/**
 * Expert's tree search: network priors and win probabilities, max-n backups.
 * Mirrors ai/sim/src/mcts.rs. The amount of work is a fixed number of
 * iterations; a clock may only stop it earlier (clocks stand still inside
 * Cloudflare Workers, so time must never be the only limit).
 *
 * Unknown cards are guessed at random before the search and again whenever a
 * card is revealed inside the tree, so no hidden information is used.
 */
import type { Evaluation, Network } from "./net";
import { N_ACTIONS, type Rng, type Sim } from "./sim";

export interface SearchOptions {
  /** Hard cap on search iterations (each runs the network at most once). */
  maxIterations: number;
  /** Optional extra early stop in milliseconds. */
  timeLimitMs?: number;
  /** Moves considered at the root before halving. */
  candidates: number;
  /** Exploration constant. */
  explore: number;
  /** How much worse than its parent an untried move is assumed to be. */
  fpu: number;
  /** Weight of search values against the network's own preference at the root. */
  valueScale: number;
  /** Chance outcomes per move: 1 + widen * sqrt(visits). */
  widen: number;
}

interface Edge { a: number; p: number; l: number; n: number; w: number; kids: Node[] }
interface Node { s: Sim; e: Edge[]; v: number[]; n: number }

const expand = (s: Sim, ev: Evaluation): Node => {
  const legal = s.legal();
  let top = -Infinity;
  for (const a of legal) top = Math.max(top, ev.logits[a]);
  let sum = 0;
  const e: Edge[] = legal.map((a) => {
    const p = Math.exp(ev.logits[a] - top);
    sum += p;
    return { a, p, l: ev.logits[a], n: 0, w: 0, kids: [] };
  });
  for (const x of e) x.p /= sum;
  return { s, e, v: ev.value, n: 0 };
};

export interface SearchResult { action: number; iterations: number; value: number }

export const search = (root: Sim, net: Network, opt: SearchOptions, rng: Rng): SearchResult => {
  const me = root.cur;
  const legal = root.legal();
  if (legal.length === 1) return { action: legal[0], iterations: 0, value: NaN };
  const start = root.clone();
  start.determinize(me, rng);
  const top = expand(start, net.evaluate(start));
  const deadline = opt.timeLimitMs === undefined ? Infinity : performance.now() + opt.timeLimitMs;

  let cand = [...top.e].sort((x, y) => y.l - x.l).slice(0, opt.candidates);
  const phases = Math.ceil(Math.log2(Math.max(2, Math.min(opt.candidates, top.e.length))));
  const budget = (): number => Math.max(1, Math.floor(opt.maxIterations / (phases * cand.length))) * cand.length;
  const score = (x: Edge): number => {
    let most = 0;
    for (const e of top.e) most = Math.max(most, e.n);
    return x.l + (opt.valueScale * (1 + most / 50) * x.w) / Math.max(1, x.n);
  };
  let left = budget();
  let iterations = 0;
  const path: [Node, Edge][] = [];

  while (iterations < opt.maxIterations) {
    if (deadline !== Infinity && (iterations & 7) === 7 && performance.now() >= deadline) break;
    iterations++;
    if (left === 0 && cand.length > 2) {
      cand = cand.map((x) => ({ x, s: score(x) })).sort((a, b) => b.s - a.s).slice(0, Math.ceil(cand.length / 2)).map((c) => c.x);
      left = budget();
    }
    if (left > 0) left--;
    let edge = cand[0];
    for (const x of cand) if (x.n < edge.n) edge = x;

    path.length = 0;
    let node = top;
    let value: number[];
    for (;;) {
      path.push([node, edge]);
      const k = edge.kids.length;
      const chance = node.s.reveals(edge.a);
      if (k === 0 || (chance && k < 1 + opt.widen * Math.sqrt(edge.n))) {
        const s = node.s.clone();
        if (chance && k > 0) s.determinize(me, rng);
        s.step(edge.a);
        // Skip forced moves (bounded: a stalemate where everyone must pass exists).
        for (let i = 0; i < 8 && !s.over; i++) {
          const only = s.legal();
          if (only.length !== 1) break;
          s.step(only[0]);
        }
        const child: Node = s.over ? { s, e: [], v: s.outcome, n: 0 } : expand(s, net.evaluate(s));
        edge.kids.push(child);
        value = child.v;
        break;
      }
      node = edge.kids[k === 1 ? 0 : Math.floor(rng() * k)];
      if (node.s.over) { value = node.v; break; }
      const base = node.v[node.s.cur] - opt.fpu;
      const u = opt.explore * Math.sqrt(node.n + 1);
      let best = -Infinity;
      for (const x of node.e) {
        const q = (x.n > 0 ? x.w / x.n : base) + (u * x.p) / (1 + x.n);
        if (q > best) { best = q; edge = x; }
      }
    }
    for (const [n, e] of path) {
      n.n += 1;
      e.n += 1;
      e.w += value[n.s.cur];
    }
  }
  let best = cand[0];
  let bestScore = -Infinity;
  for (const x of cand) {
    const s = x.n > 0 ? score(x) : -Infinity;
    if (s > bestScore) { bestScore = s; best = x; }
  }
  return { action: best.a, iterations, value: best.n > 0 ? best.w / best.n : top.v[me] };
};

/** Highest-scoring legal action of the raw network. */
export const greedy = (s: Sim, net: Network): number => {
  const legal = s.legal();
  if (legal.length === 1) return legal[0];
  const { logits } = net.evaluate(s);
  let best = legal[0];
  for (const a of legal) if (logits[a] > logits[best]) best = a;
  return best;
};

/** Samples a legal action from the softmax of the network at a temperature. */
export const sample = (s: Sim, net: Network, temperature: number, rng: Rng): number => {
  const legal = s.legal();
  if (legal.length === 1) return legal[0];
  const { logits } = net.evaluate(s);
  let top = -Infinity;
  for (const a of legal) top = Math.max(top, logits[a]);
  const p = new Float64Array(N_ACTIONS);
  let sum = 0;
  for (const a of legal) sum += p[a] = Math.exp((logits[a] - top) / temperature);
  let u = rng() * sum;
  for (const a of legal) { u -= p[a]; if (u <= 0) return a; }
  return legal[legal.length - 1];
};
