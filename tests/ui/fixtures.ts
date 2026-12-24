import { applyGameAction, createInitialGameState, type GameServerState } from "../../shared/game/engine";
import type { BotDifficulty, Card, Gems, GemType, OnlineGameAction } from "../../shared/onlineTypes";
import { countGemBonuses } from "../../shared/game/selectors";

/** Deterministic saved games for the browser tests, played out by a simple greedy policy. */
export const seededRng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const SUITS = ["diamond", "sapphire", "emerald", "ruby", "onyx"] as const;
const LEVELS = [3, 2, 1] as const;
const total = (gems: Partial<Gems>) => Object.values(gems).reduce((sum, n) => sum + (n ?? 0), 0);

/** The next move of a simple greedy player; always legal. */
export const chooseAction = (state: GameServerState, rng: () => number): OnlineGameAction => {
  const player = state.players[state.currentPlayer];
  const run = (action: OnlineGameAction) => (applyGameAction(state, player.userId, action).error ? null : action);
  if (state.showNobleSelection) return { type: "select_noble", nobleIndex: 0 };
  for (let i = 0; i < player.reservedCards.length; i += 1) {
    const next = run({ type: "purchase_reserved_card", cardIndex: i });
    if (next) return next;
  }
  for (const level of LEVELS) {
    if (level === 1 && player.purchasedCards.filter((card) => card.level === 1).length > 5) continue;
    for (let i = 0; i < 4; i += 1) {
      const next = run({ type: "purchase_card", level, cardIndex: i });
      if (next) return next;
    }
  }
  if (player.reservedCards.length < 3 && rng() < 0.18) {
    const next = run({ type: "reserve_card", level: 2, cardIndex: Math.floor(rng() * 4) });
    if (next) return next;
  }
  const bonuses = countGemBonuses(player);
  const want = [...SUITS].sort((a, b) => player.gems[a] + bonuses[a] - player.gems[b] - bonuses[b] || rng() - 0.5);
  const room = Math.min(3, 10 - total(player.gems));
  const take = want.filter((gem) => state.gems[gem] > 0).slice(0, room);
  if (take.length > 0) {
    const next = run({ type: "take_gems", gems: Object.fromEntries(take.map((gem) => [gem, 1])) });
    if (next) return next;
  }
  return { type: "end_turn" };
};

const step = (state: GameServerState, rng: () => number): GameServerState =>
  applyGameAction(state, state.players[state.currentPlayer].userId, chooseAction(state, rng)).state;

export const NAMES = ["Marguerite", "Bram", "Noor", "Casimir"];

export const playOut = (players: number, seed: number, stop: (state: GameServerState, moves: number) => boolean) => {
  const rng = seededRng(seed);
  let state = createInitialGameState(
    NAMES.slice(0, players).map((name, i) => ({ userId: `local-${i}`, name })),
    false,
    rng,
  );
  for (let moves = 0; moves < 600 && !state.isGameOver && !stop(state, moves); moves += 1) state = step(state, rng);
  return state;
};

/** Fill a seat to the limits: three reserved cards (one face down) and ten tokens. */
export const crowd = (state: GameServerState): GameServerState => {
  const next = structuredClone(state);
  next.players.forEach((player, i) => {
    while (player.reservedCards.length < 3) {
      const level = (player.reservedCards.length % 2 === 0 ? "level2" : "level3") as "level2" | "level3";
      const card = next.cards[level].shift();
      if (!card) break;
      player.reservedCards.push(player.reservedCards.length === 1 ? { ...card, faceDown: true } : card);
    }
    // Everyone but the viewer and one rival sits lower, so the bank has stock.
    for (const gem of i > 1 ? SUITS : []) {
      const back = Math.max(0, player.gems[gem] - 1);
      player.gems[gem] -= back;
      next.gems[gem] += back;
    }
    const order: GemType[] = [...SUITS.slice(i), ...SUITS.slice(0, i), "gold"];
    for (let guard = 0; total(player.gems) < (i < 2 ? 10 : 5) && guard < 60; guard += 1) {
      const gem = order[guard % order.length];
      if (next.gems[gem] > 0) {
        next.gems[gem] -= 1;
        player.gems[gem] += 1;
      }
    }
  });
  return next;
};

export const saved = (gameState: GameServerState, seats: Array<BotDifficulty | null>) =>
  JSON.stringify({ version: 1, seats, gameState });

export const cheap = (gem: Card["gem"], cost: Card["cost"], points = 1): Card => ({ level: 1, gem, points, cost });

export const scenes = () => {
  const me: Array<BotDifficulty | null> = [null, "hard", "expert", "easy"];
  const turnOf = (index: number) => (state: GameServerState) => state.currentPlayer === index;
  const early = playOut(2, 11, (s, m) => m >= 4 && turnOf(0)(s));
  const mid = playOut(3, 21, (s, m) => m >= 45 && turnOf(0)(s));
  const late = crowd(
    playOut(4, 5, (s) => turnOf(0)(s) && s.players.some((p) => p.purchasedCards.reduce((n, c) => n + c.points, 0) >= 8)),
  );
  const choice = structuredClone(mid);
  const own = (gem: Card["gem"]) => Array.from({ length: 4 }, () => cheap(gem, { onyx: 1 }, 0));
  choice.players[0].purchasedCards = [...own("ruby"), ...own("emerald"), ...own("onyx")];
  choice.nobles = [
    { id: "noble-suleiman", points: 3, requirements: { onyx: 4, ruby: 4 } },
    { id: "noble-mary", points: 3, requirements: { emerald: 4, ruby: 4 } },
  ] as typeof choice.nobles;
  choice.availableNobles = choice.nobles;
  choice.showNobleSelection = true;
  choice.pendingNobleSelectionPlayerId = choice.players[0].userId;
  const over = playOut(4, 5, () => false);
  return {
    start: saved(playOut(4, 3, () => true), me),
    early: saved(early, me.slice(0, 2)),
    mid: saved(mid, me.slice(0, 3)),
    late: saved(late, me),
    choice: saved(choice, me.slice(0, 3)),
    over: saved(over, me),
    pass: saved(late, [null, null, "hard", "expert"]),
  };
};
