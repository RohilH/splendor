/** Hand-written move scoring behind the easy level. */
import {
  A_BUY, A_BUYRES, A_DISCARD, A_NOBLE, A_PASS, A_RES, A_RESDECK, CARDS, PHASE_DISCARD, PHASE_NOBLE, TAKES,
  nobleReq, tokenTotal, type Rng, type Sim, type SimCard,
} from "./sim";

const missing = (s: Sim, c: SimCard): number[] => {
  const me = s.p[s.cur];
  return c.cost.map((v, k) => Math.max(0, v - me.bonus[k]));
};

/** Cards the player could be working towards, with what each still costs. */
const targets = (s: Sim): { c: SimCard; need: number[] }[] =>
  [...s.vis.flat(), ...s.p[s.cur].res].filter((id) => id >= 0).map((id) => ({ c: CARDS[id], need: missing(s, CARDS[id]) }));

/** How much one more bonus of this colour helps towards the closest noble (0-1). */
const nobleGain = (s: Sim, gem: number): number => {
  let best = 0;
  for (const id of s.nobles) {
    const r = nobleReq(id);
    if (r[gem] > s.p[s.cur].bonus[gem]) best = Math.max(best, 1 / r.reduce((x, y) => x + y, 0));
  }
  return best;
};

const buyScore = (s: Sim, c: SimCard, all: ReturnType<typeof targets>): number => {
  const me = s.p[s.cur];
  let score = c.pts * 12 + nobleGain(s, c.gem) * 8 + Math.max(0, 5 - missing(s, c).reduce((x, y) => x + y, 0));
  for (const t of all) if (t.need[c.gem] > 0) score += 2 + t.c.pts;
  return me.pts + c.pts >= 15 ? score + 50 : score;
};

const takeScore = (s: Sim, gems: number[], all: ReturnType<typeof targets>): number => {
  const me = s.p[s.cur];
  let score = 0;
  for (const t of all) {
    let help = 0;
    for (let k = 0; k < 5; k++) {
      let count = 0;
      for (const g of gems) if (g === k) count++;
      if (count > 0) help += Math.max(0, Math.min(count, t.need[k] - me.tok[k]));
    }
    score += help * (t.c.pts * 3 + 2);
  }
  score += gems.length * 0.5;
  // Every token over ten has to go straight back.
  const over = Math.max(0, tokenTotal(me) + gems.length - 10);
  return over === 0 ? score : (score * (gems.length - over)) / gems.length - over;
};

const reserveScore = (s: Sim, c: SimCard): number => {
  const me = s.p[s.cur];
  const roomForGold = s.bank[5] > 0 && tokenTotal(me) < 10;
  const left = missing(s, c).reduce((x, y) => x + y, 0);
  return c.pts * 4 + Math.max(0, 8 - left) * 2 + nobleGain(s, c.gem) * 3 + (roomForGold ? 2 : -4);
};

/** Least useful token to give back: gold last, colours nothing needs first. */
const returnScore = (s: Sim, k: number, all: ReturnType<typeof targets>): number => {
  if (k === 5) return -1000;
  const have = s.p[s.cur].tok[k];
  let useful = 0;
  for (const t of all) if (t.need[k] >= have) useful += t.c.pts + 1;
  return have - useful;
};

/** `noise` blurs the scores, which run from about 0 to 60, to cause mistakes. */
export const scriptedAction = (s: Sim, rng: Rng, noise: number): number => {
  const legal = s.legal();
  if (legal.length === 1) return legal[0];
  if (s.phase === PHASE_NOBLE) return legal[Math.floor(rng() * legal.length)];
  const all = targets(s);
  let best = legal[0];
  let bestScore = -Infinity;
  for (const a of legal) {
    let score: number;
    if (s.phase === PHASE_DISCARD) score = returnScore(s, a - A_DISCARD, all);
    else if (a < A_BUY) score = takeScore(s, TAKES[a], all);
    else if (a < A_BUYRES) score = buyScore(s, CARDS[s.vis[(a - A_BUY) >> 2][(a - A_BUY) & 3]], all);
    else if (a < A_RES) score = buyScore(s, CARDS[s.p[s.cur].res[a - A_BUYRES]], all) + 2;
    else if (a < A_RESDECK) score = reserveScore(s, CARDS[s.vis[(a - A_RES) >> 2][(a - A_RES) & 3]]);
    else if (a < A_PASS || a >= A_NOBLE) score = 0;
    else score = -100;
    score += rng() * (noise + 1e-3);
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
};
