/**
 * Compact, fast copy of the game rules for the bots. Mirrors
 * ai/sim/src/game.rs, which is differentially tested against
 * shared/game/engine.ts.
 *
 * `fromState` is the only bridge from real game state. It never reads deck
 * contents or the identity of opponents' face-down reserves: those stay
 * `HIDDEN` until `determinize` fills them with a random guess drawn from the
 * cards the viewer has not seen.
 */
import { level1Cards, level2Cards, level3Cards, nobles } from "../../src/data/gameData";
import type { GameServerState } from "../game/engine";
import type { OnlineGameAction } from "../game/actions";
import type { Card, GemType, Gems } from "../types/game";

export type Rng = () => number;

export const GEMS: GemType[] = ["diamond", "sapphire", "emerald", "ruby", "onyx", "gold"];

// Atomic actions. Token returns are separate single-token decisions.
export const N_ACTIONS = 72;
export const A_TAKE3 = 0;
export const A_DOUBLE = 10;
export const A_TAKE2 = 15;
export const A_TAKE1 = 25;
export const A_BUY = 30; // level * 4 + slot
export const A_BUYRES = 42;
export const A_RES = 45; // level * 4 + slot
export const A_RESDECK = 57;
export const A_PASS = 60;
export const A_DISCARD = 61;
export const A_NOBLE = 67; // index among the nobles on the board

/** Gem indices taken by actions 0-29. */
export const TAKES: number[][] = [
  [0, 1, 2], [0, 1, 3], [0, 1, 4], [0, 2, 3], [0, 2, 4],
  [0, 3, 4], [1, 2, 3], [1, 2, 4], [1, 3, 4], [2, 3, 4],
  [0, 0], [1, 1], [2, 2], [3, 3], [4, 4],
  [0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4],
  [0], [1], [2], [3], [4],
];

export const PHASE_MAIN = 0;
export const PHASE_DISCARD = 1;
export const PHASE_NOBLE = 2;

/** A face-down card whose identity the viewer does not know. */
export const HIDDEN = -1;

export interface SimCard {
  level: number; // 0-2
  pts: number;
  gem: number;
  cost: number[];
}

const cardKey = (c: Card): string =>
  `${c.level}${c.gem}${c.points}:${GEMS.slice(0, 5).map((g) => c.cost[g as "ruby"] ?? 0).join()}`;

const toSimCard = (c: Card): SimCard => ({
  level: c.level - 1,
  pts: c.points,
  gem: GEMS.indexOf(c.gem),
  cost: GEMS.slice(0, 5).map((g) => c.cost[g as "ruby"] ?? 0),
});

const OFFICIAL = [...level1Cards, ...level2Cards, ...level3Cards];
const LEVEL_START = [0, level1Cards.length, level1Cards.length + level2Cards.length, OFFICIAL.length];
export const CARDS: SimCard[] = OFFICIAL.map(toSimCard);
const CARD_IDS = new Map(OFFICIAL.map((c, i) => [cardKey(c), i]));
const NOBLE_REQS: number[][] = nobles.map((n) =>
  GEMS.slice(0, 5).map((g) => n.requirements[g as "ruby"] ?? 0),
);
const NOBLE_IDS = new Map(nobles.map((n, i) => [n.id, i]));

const cardId = (c: Card): number => {
  const key = cardKey(c);
  let id = CARD_IDS.get(key);
  if (id === undefined) {
    // Not an official card (custom or test data): still playable.
    id = CARDS.push(toSimCard(c)) - 1;
    CARD_IDS.set(key, id);
  }
  return id;
};

const nobleId = (n: GameServerState["nobles"][number]): number => {
  let id = NOBLE_IDS.get(n.id);
  if (id === undefined) {
    id = NOBLE_REQS.push(GEMS.slice(0, 5).map((g) => n.requirements[g as "ruby"] ?? 0)) - 1;
    NOBLE_IDS.set(n.id, id);
  }
  return id;
};

export const nobleReq = (id: number): number[] => NOBLE_REQS[id];

export interface SimPlayer {
  tok: number[]; // 5 colours + gold
  bonus: number[];
  pts: number;
  ncards: number;
  res: number[];
  /** Reserved face down (identity secret from opponents). */
  hid: boolean[];
}

export const tokenTotal = (p: SimPlayer): number =>
  p.tok[0] + p.tok[1] + p.tok[2] + p.tok[3] + p.tok[4] + p.tok[5];

export class Sim {
  n = 0;
  cur = 0;
  phase = PHASE_MAIN;
  over = false;
  /** Win share per seat once the game is over. */
  outcome: number[] = [];
  bank: number[] = [];
  p: SimPlayer[] = [];
  vis: number[][] = [];
  /** Undrawn cards, next one last. HIDDEN until determinized. */
  deck: number[][] = [];
  nobles: number[] = [];
  /** The player to act reserved blind and has not looked at the card yet. */
  blind = false;
  /** Board slot (level * 4 + index) refilled this turn, equally unseen until the turn ends. */
  fresh = -1;

  static fromState(state: GameServerState, viewer: number): Sim {
    const s = new Sim();
    s.n = state.players.length;
    s.cur = state.currentPlayer;
    s.phase = state.showNobleSelection ? PHASE_NOBLE : PHASE_MAIN;
    s.over = state.isGameOver;
    s.bank = GEMS.map((g) => state.gems[g]);
    s.p = state.players.map((pl, seat) => {
      const bonus = [0, 0, 0, 0, 0];
      let pts = 0;
      for (const c of pl.purchasedCards) {
        bonus[GEMS.indexOf(c.gem)] += 1;
        pts += c.points;
      }
      for (const nb of pl.nobles) pts += nb.points;
      return {
        tok: GEMS.map((g) => pl.gems[g]),
        bonus,
        pts,
        ncards: pl.purchasedCards.length,
        // For opponents' secret cards only the level (visible on the back) is used.
        res: pl.reservedCards.map((c) =>
          seat !== viewer && c.faceDown ? HIDDEN - (c.level - 1) : cardId(c),
        ),
        hid: pl.reservedCards.map((c) => Boolean(c.faceDown)),
      };
    });
    const levels = [1, 2, 3] as const;
    s.vis = levels.map((l) => state.visibleCards[`level${l}`].map(cardId));
    s.deck = levels.map((l) => new Array<number>(state.cards[`level${l}`].length).fill(HIDDEN - (l - 1)));
    s.nobles = state.nobles.map(nobleId);
    // Everything not in view could be in a deck or face down; bought cards are public.
    const seen = new Set<number>([...s.vis.flat(), ...s.p.flatMap((pl) => pl.res)]);
    for (const pl of state.players) for (const c of pl.purchasedCards) seen.add(cardId(c));
    s.unseen = [0, 1, 2].map((l) => {
      const out: number[] = [];
      for (let i = LEVEL_START[l]; i < LEVEL_START[l + 1]; i++) if (!seen.has(i)) out.push(i);
      return out;
    });
    return s;
  }

  /** Cards the viewer has not seen, per level (set by fromState only). */
  private unseen: number[][] = [];

  clone(): Sim {
    const s = new Sim();
    s.n = this.n;
    s.cur = this.cur;
    s.phase = this.phase;
    s.over = this.over;
    s.outcome = this.outcome;
    s.bank = this.bank.slice();
    s.p = this.p.map((q) => ({
      tok: q.tok.slice(), bonus: q.bonus.slice(), pts: q.pts, ncards: q.ncards, res: q.res.slice(), hid: q.hid.slice(),
    }));
    s.vis = [this.vis[0].slice(), this.vis[1].slice(), this.vis[2].slice()];
    s.deck = [this.deck[0].slice(), this.deck[1].slice(), this.deck[2].slice()];
    s.nobles = this.nobles.slice();
    s.blind = this.blind;
    s.fresh = this.fresh;
    s.unseen = this.unseen;
    return s;
  }

  /** Replace everything `viewer` cannot see with a uniformly random guess. */
  determinize(viewer: number, rng: Rng): void {
    // The first call fills in unknown cards; later ones reshuffle the guesses.
    const first = [...this.deck, ...this.vis, ...this.p.map((q) => q.res)].some((ids) => ids.some((c) => c < 0));
    for (let l = 0; l < 3; l++) {
      const deck = this.deck[l];
      const secrets: [number[], number][] = [];
      this.p.forEach((q, seat) => {
        q.res.forEach((c, i) => {
          if (first ? c === HIDDEN - l : seat !== viewer && q.hid[i] && CARDS[c].level === l) secrets.push([q.res, i]);
        });
      });
      if (this.fresh >> 2 === l) secrets.push([this.vis[l], this.fresh & 3]);
      const pool = first ? this.unseen[l].slice() : [...deck, ...secrets.map(([ids, i]) => ids[i])];
      // Only possible with unofficial decks: pad with repeats.
      for (let i = 0; pool.length < deck.length + secrets.length; i++) pool.push(pool[i] ?? LEVEL_START[l] + i);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
      }
      for (const [ids, i] of secrets) ids[i] = pool.pop()!;
      for (let i = 0; i < deck.length; i++) deck[i] = pool[i];
    }
  }

  /** Coloured tokens missing for a card after bonuses, i.e. gold required. */
  goldNeeded(seat: number, c: SimCard): number {
    const q = this.p[seat];
    let s = 0;
    for (let k = 0; k < 5; k++) {
      const d = c.cost[k] - q.bonus[k] - q.tok[k];
      if (d > 0) s += d;
    }
    return s;
  }

  affordable(seat: number, id: number): boolean {
    return this.goldNeeded(seat, CARDS[id]) <= this.p[seat].tok[5];
  }

  nobleReady(seat: number, id: number): boolean {
    const r = NOBLE_REQS[id];
    const b = this.p[seat].bonus;
    return b[0] >= r[0] && b[1] >= r[1] && b[2] >= r[2] && b[3] >= r[3] && b[4] >= r[4];
  }

  /**
   * Legal atomic actions, minus weakly dominated ones: taking fewer tokens than
   * possible (taking more and returning some covers it) and voluntary passes.
   */
  legal(): number[] {
    const out: number[] = [];
    if (this.over) return out;
    const me = this.p[this.cur];
    if (this.phase === PHASE_DISCARD) {
      for (let k = 0; k < 6; k++) if (me.tok[k] > 0) out.push(A_DISCARD + k);
      return out;
    }
    if (this.phase === PHASE_NOBLE) {
      this.nobles.forEach((id, j) => { if (this.nobleReady(this.cur, id)) out.push(A_NOBLE + j); });
      return out;
    }
    let colours = 0;
    for (let k = 0; k < 5; k++) if (this.bank[k] > 0) colours++;
    const from = colours >= 3 ? A_TAKE3 : colours === 2 ? A_TAKE2 : A_TAKE1;
    const to = colours >= 3 ? A_DOUBLE : colours === 2 ? A_TAKE1 : A_BUY;
    for (let a = from; a < to; a++) if (TAKES[a].every((k) => this.bank[k] > 0)) out.push(a);
    for (let k = 0; k < 5; k++) if (this.bank[k] >= 4) out.push(A_DOUBLE + k);
    const canReserve = me.res.length < 3;
    for (let l = 0; l < 3; l++) {
      for (let i = 0; i < this.vis[l].length; i++) {
        if (this.affordable(this.cur, this.vis[l][i])) out.push(A_BUY + l * 4 + i);
        if (canReserve) out.push(A_RES + l * 4 + i);
      }
      if (canReserve && this.deck[l].length > 0) out.push(A_RESDECK + l);
    }
    for (let i = 0; i < me.res.length; i++) if (this.affordable(this.cur, me.res[i])) out.push(A_BUYRES + i);
    if (out.length === 0) out.push(A_PASS);
    return out;
  }

  /** Does this action turn over a card nobody (or not everybody) knew? */
  reveals(a: number): boolean {
    if (a >= A_BUY && a < A_BUYRES) return this.deck[(a - A_BUY) >> 2].length > 0;
    if (a >= A_RES && a < A_RESDECK) return this.deck[(a - A_RES) >> 2].length > 0;
    return a >= A_RESDECK && a < A_PASS;
  }

  step(a: number): void {
    const me = this.p[this.cur];
    if (a < A_BUY) {
      for (const k of TAKES[a]) { me.tok[k] += 1; this.bank[k] -= 1; }
      this.afterTokens();
    } else if (a < A_BUYRES) {
      const l = (a - A_BUY) >> 2;
      const i = (a - A_BUY) & 3;
      this.pay(this.vis[l][i]);
      this.refill(l, i);
      this.resolve();
    } else if (a < A_RES) {
      const i = a - A_BUYRES;
      this.pay(me.res[i]);
      me.res.splice(i, 1);
      me.hid.splice(i, 1);
      this.resolve();
    } else if (a < A_PASS) {
      if (a < A_RESDECK) {
        const l = (a - A_RES) >> 2;
        const i = (a - A_RES) & 3;
        me.res.push(this.vis[l][i]);
        me.hid.push(false);
        if (this.deck[l].length > 0) this.fresh = l * 4 + i;
        this.refill(l, i);
      } else {
        me.res.push(this.deck[a - A_RESDECK].pop()!);
        me.hid.push(true);
        this.blind = true;
      }
      if (this.bank[5] > 0) { me.tok[5] += 1; this.bank[5] -= 1; }
      this.afterTokens();
    } else if (a === A_PASS) {
      this.resolve();
    } else if (a < A_NOBLE) {
      me.tok[a - A_DISCARD] -= 1;
      this.bank[a - A_DISCARD] += 1;
      this.afterTokens();
    } else {
      this.claim(a - A_NOBLE);
      this.endTurn();
    }
  }

  private pay(id: number): void {
    const c = CARDS[id];
    const me = this.p[this.cur];
    let gold = 0;
    for (let k = 0; k < 5; k++) {
      const need = Math.max(0, c.cost[k] - me.bonus[k]);
      const use = Math.min(need, me.tok[k]);
      gold += need - use;
      me.tok[k] -= use;
      this.bank[k] += use;
    }
    me.tok[5] -= gold;
    this.bank[5] += gold;
    me.bonus[c.gem] += 1;
    me.pts += c.pts;
    me.ncards += 1;
  }

  private refill(l: number, i: number): void {
    if (this.deck[l].length > 0) this.vis[l][i] = this.deck[l].pop()!;
    else this.vis[l].splice(i, 1);
  }

  private afterTokens(): void {
    if (tokenTotal(this.p[this.cur]) > 10) this.phase = PHASE_DISCARD;
    else this.resolve();
  }

  private claim(j: number): void {
    this.p[this.cur].pts += 3;
    this.nobles.splice(j, 1);
  }

  private resolve(): void {
    let count = 0;
    let at = 0;
    for (let j = 0; j < this.nobles.length; j++) {
      if (this.nobleReady(this.cur, this.nobles[j])) { count++; at = j; }
    }
    if (count > 1) { this.phase = PHASE_NOBLE; return; }
    if (count === 1) this.claim(at);
    this.endTurn();
  }

  private endTurn(): void {
    this.phase = PHASE_MAIN;
    this.blind = false;
    this.fresh = -1;
    this.cur = (this.cur + 1) % this.n;
    if (this.cur !== 0) return;
    let high = 0;
    for (const q of this.p) high = Math.max(high, q.pts);
    if (high < 15) return;
    const leaders = this.p.filter((q) => q.pts === high);
    const fewest = Math.min(...leaders.map((q) => q.ncards));
    const won = this.p.map((q) => q.pts === high && q.ncards === fewest);
    const share = 1 / won.filter(Boolean).length;
    this.over = true;
    this.outcome = won.map((w) => (w ? share : 0));
  }
}

/**
 * Turns a choice of atomic actions into one engine action. `choose` is asked
 * once for the main move and once per token that must be returned.
 */
export const composeAction = (
  state: GameServerState,
  viewer: number,
  choose: (sim: Sim) => number,
): OnlineGameAction => {
  const sim = Sim.fromState(state, viewer);
  const a = choose(sim);
  if (a >= A_NOBLE) {
    const noble = state.nobles[a - A_NOBLE];
    return { type: "select_noble", nobleIndex: state.availableNobles.findIndex((n) => n.id === noble.id) };
  }
  if (a === A_PASS) return { type: "end_turn" };
  if (a >= A_BUYRES && a < A_RES) return { type: "purchase_reserved_card", cardIndex: a - A_BUYRES };
  if (a >= A_BUY && a < A_BUYRES) {
    return { type: "purchase_card", level: (((a - A_BUY) >> 2) + 1) as 1 | 2 | 3, cardIndex: (a - A_BUY) & 3 };
  }
  const discard: Partial<Gems> = {};
  let returned = 0;
  sim.step(a);
  while (sim.phase === PHASE_DISCARD) {
    const d = choose(sim);
    const gem = GEMS[d - A_DISCARD];
    discard[gem] = (discard[gem] ?? 0) + 1;
    returned++;
    sim.step(d);
  }
  const extra = returned > 0 ? { discard } : {};
  if (a < A_BUY) {
    const gems: Partial<Gems> = {};
    for (const k of TAKES[a]) gems[GEMS[k]] = (gems[GEMS[k]] ?? 0) + 1;
    return { type: "take_gems", gems, ...extra };
  }
  if (a < A_RESDECK) {
    return { type: "reserve_card", level: (((a - A_RES) >> 2) + 1) as 1 | 2 | 3, cardIndex: (a - A_RES) & 3, ...extra };
  }
  return { type: "reserve_deck", level: (a - A_RESDECK + 1) as 1 | 2 | 3, ...extra };
};
