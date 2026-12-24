import type { Card, GameLogEntry } from "../../shared/onlineTypes";
import { patronOf } from "../art/patrons";
import { TOKENS, type TokenMap } from "./rules";

const list = (parts: string[]): string =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

export const describeTokens = (tokens: TokenMap): string =>
  list(TOKENS.filter((gem) => (tokens[gem] ?? 0) > 0).map((gem) => `${tokens[gem]} ${gem}`));

const pts = (points: number): string => `${points} point${points === 1 ? "" : "s"}`;

const cardName = (card: Card): string =>
  `a level ${card.level} ${card.gem} card${card.points > 0 ? ` worth ${pts(card.points)}` : ""}`;

export const describeCard = (card: Card): string =>
  card.hidden
    ? `Level ${card.level} card, face down`
    : `Level ${card.level}, ${card.gem} bonus, ${pts(card.points)}, costs ${describeTokens(card.cost as TokenMap)}`;

/** What happened, without the actor: "took 1 ruby and 1 onyx". */
export const describeEntry = (entry: GameLogEntry): string => {
  const back = entry.discard ? `, returned ${describeTokens(entry.discard)}` : "";
  const gold = entry.gainedGold ? " and gained a gold" : "";
  switch (entry.type) {
    case "take_gems":
      return `took ${describeTokens(entry.gems ?? {})}${back}`;
    case "purchase_card":
      return entry.card ? `bought ${cardName(entry.card)}` : "bought a card";
    case "purchase_reserved_card":
      return entry.card ? `bought ${cardName(entry.card)} from reserve` : "bought a reserved card";
    case "reserve_card":
      return `reserved ${entry.card ? cardName(entry.card) : "a card"}${gold}${back}`;
    case "reserve_deck":
      return `reserved the top of the level ${entry.level} deck${gold}${back}`;
    case "end_turn":
      return "passed";
    case "noble":
    case "select_noble":
      return entry.noble
        ? `won the patronage of ${patronOf(entry.noble.id).name}, ${pts(entry.noble.points)}`
        : "won a noble";
  }
};

export const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;
