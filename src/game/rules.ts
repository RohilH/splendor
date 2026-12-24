import type { Card, GamePublicState, GemType, Gems, OnlinePlayer } from "../../shared/onlineTypes";
import { calculatePlayerPoints, countGemBonuses } from "../../shared/game/selectors";

export type Suit = Exclude<GemType, "gold">;
export type TokenMap = Partial<Record<GemType, number>>;

export const SUITS: Suit[] = ["diamond", "sapphire", "emerald", "ruby", "onyx"];
export const TOKENS: GemType[] = [...SUITS, "gold"];
export const MAX_TOKENS = 10;
export const MAX_RESERVED = 3;
export const GOAL = 15;

const NAMES: Record<GemType, string> = {
  diamond: "diamond",
  sapphire: "sapphire",
  emerald: "emerald",
  ruby: "ruby",
  onyx: "onyx",
  gold: "gold",
};

export const total = (tokens: TokenMap): number =>
  Object.values(tokens).reduce<number>((sum, count) => sum + (count ?? 0), 0);

export const bonusesOf = (player: Pick<OnlinePlayer, "purchasedCards" | "gems">): Record<Suit, number> =>
  countGemBonuses(player);

export const pointsOf = (player: OnlinePlayer): number => calculatePlayerPoints(player);

export interface Quote {
  /** Per suit: printed cost, bonus discount, tokens paid, and what is missing. */
  lines: Array<{ gem: Suit; cost: number; bonus: number; net: number; pay: number; short: number }>;
  goldPaid: number;
  /** Tokens still needed after spending every matching token and all gold. */
  missing: number;
  affordable: boolean;
}

export const quote = (player: OnlinePlayer, card: Card): Quote => {
  const bonuses = bonusesOf(player);
  const lines = SUITS.filter((gem) => (card.cost[gem] ?? 0) > 0).map((gem) => {
    const cost = card.cost[gem] ?? 0;
    const bonus = Math.min(cost, bonuses[gem]);
    const net = cost - bonus;
    const pay = Math.min(net, player.gems[gem]);
    return { gem, cost, bonus, net, pay, short: net - pay };
  });
  const short = lines.reduce((sum, line) => sum + line.short, 0);
  const goldPaid = Math.min(short, player.gems.gold);
  return { lines, goldPaid, missing: short - goldPaid, affordable: short <= player.gems.gold };
};

/** Why one more `gem` cannot be added to the staged tokens; null when it can. */
export const whyNotStage = (bank: Gems, staged: TokenMap, gem: GemType): string | null => {
  if (gem === "gold") return "Gold only comes with a reserve. Reserve a card to get one.";
  const count = total(staged);
  const already = staged[gem] ?? 0;
  const kinds = SUITS.filter((suit) => (staged[suit] ?? 0) > 0).length;
  if (bank[gem] === 0) return `The bank is out of ${NAMES[gem]}.`;
  if (count >= 3) return "Three tokens is the most you can take in a turn.";
  if (count === 2 && kinds === 1) return "A pair is a whole turn. Undo one to mix colours.";
  if (already === 1) {
    if (count > 1) return "A pair must be the only thing you take this turn.";
    if (bank[gem] < 4) return `A pair needs 4 in the bank; ${NAMES[gem]} has ${bank[gem]}.`;
  }
  return null;
};

/** Why a card (or deck top) cannot be reserved; null when it can. */
export const whyNotReserve = (player: OnlinePlayer): string | null =>
  player.reservedCards.length >= MAX_RESERVED
    ? "You already hold 3 reserved cards. Buy one to free a slot."
    : null;

/** How many tokens must go back if the player gains `gained` tokens. */
export const excessAfter = (player: OnlinePlayer, gained: number): number =>
  Math.max(0, total(player.gems) + gained - MAX_TOKENS);

export const canDoAnything = (game: GamePublicState, player: OnlinePlayer): boolean =>
  SUITS.some((gem) => game.gems[gem] > 0) ||
  (player.reservedCards.length < MAX_RESERVED &&
    ([1, 2, 3] as const).some((level) => game.visibleCards[`level${level}`].length + game.deckCounts[`level${level}`] > 0)) ||
  [...player.reservedCards, ...([1, 2, 3] as const).flatMap((level) => game.visibleCards[`level${level}`])].some(
    (card) => !card.hidden && quote(player, card).affordable,
  );

/** Set once somebody has 15: the round is finished so everyone gets equal turns. */
export const finalRound = (game: GamePublicState): { leader: OnlinePlayer; lastPlayer: OnlinePlayer } | null => {
  if (game.isGameOver) return null;
  const leader = game.players.find((player) => pointsOf(player) >= GOAL);
  return leader ? { leader, lastPlayer: game.players[game.players.length - 1] } : null;
};

export interface Standing {
  index: number;
  rank: number;
  won: boolean;
  points: number;
  cardPoints: number;
  noblePoints: number;
  cards: number;
}

export const standings = (game: GamePublicState): Standing[] => {
  const winners = game.winners?.length ? game.winners : game.winner === null ? [] : [game.winner];
  const rows = game.players.map((player, index) => ({
    index,
    rank: 0,
    won: winners.includes(index),
    points: pointsOf(player),
    cardPoints: player.purchasedCards.reduce((sum, card) => sum + card.points, 0),
    noblePoints: player.nobles.reduce((sum, noble) => sum + noble.points, 0),
    cards: player.purchasedCards.length,
  }));
  rows.sort((a, b) => Number(b.won) - Number(a.won) || b.points - a.points || a.cards - b.cards);
  rows.forEach((row, i) => {
    const above = rows[i - 1];
    row.rank = above && above.points === row.points && above.cards === row.cards ? above.rank : i + 1;
  });
  return rows;
};
