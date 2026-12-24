import { describe, expect, it } from "vitest";
import type { Card, GamePublicState, Gems, OnlinePlayer } from "../../../shared/onlineTypes";
import { nobles } from "../../data/gameData";
import { patronOf } from "../../art/patrons";
import { parsePath } from "../../lib/router";
import { describeCard, describeEntry } from "../describe";
import { canDoAnything, excessAfter, finalRound, quote, standings, whyNotStage } from "../rules";

const gems = (over: Partial<Gems> = {}): Gems => ({ diamond: 0, sapphire: 0, emerald: 0, ruby: 0, onyx: 0, gold: 0, ...over });
const card = (over: Partial<Card> = {}): Card => ({ level: 1, points: 0, gem: "ruby", cost: { onyx: 3 }, ...over });
const player = (over: Partial<OnlinePlayer> = {}): OnlinePlayer => ({
  id: 0, userId: "a", name: "Ana", gems: gems(), reservedCards: [], purchasedCards: [], nobles: [], ...over,
});
const game = (players: OnlinePlayer[], over: Partial<GamePublicState> = {}): GamePublicState => ({
  stateVersion: 1, players, currentPlayer: 0, gems: gems(), nobles: [], visibleCards: { level1: [], level2: [], level3: [] },
  deckCounts: { level1: 0, level2: 0, level3: 0 }, isGameOver: false, winner: null, winners: [], log: [],
  availableNobles: [], showNobleSelection: false, pendingNobleSelectionPlayerId: null, ...over,
});

describe("staging tokens", () => {
  const bank = gems({ diamond: 4, sapphire: 3, emerald: 1, ruby: 4, onyx: 0, gold: 5 });
  it.each([
    [{}, "diamond", null],
    [{ diamond: 1 }, "diamond", null],
    [{ sapphire: 1 }, "sapphire", /needs 4/],
    [{ diamond: 1, ruby: 1 }, "diamond", /only thing/],
    [{ diamond: 2 }, "ruby", /whole turn/],
    [{ diamond: 1, ruby: 1, sapphire: 1 }, "emerald", /Three tokens/],
    [{}, "onyx", /out of onyx/],
    [{}, "gold", /reserve/],
  ] as const)("%j then %s", (staged, gem, reason) => {
    const got = whyNotStage(bank, staged, gem);
    if (reason === null) expect(got).toBeNull();
    else expect(got).toMatch(reason);
  });

  it("counts how many tokens must go back", () => {
    expect(excessAfter(player({ gems: gems({ ruby: 9 }) }), 3)).toBe(2);
    expect(excessAfter(player(), 3)).toBe(0);
  });
});

describe("quote", () => {
  it("applies bonuses, then tokens, then gold, and reports the rest", () => {
    const buyer = player({ gems: gems({ onyx: 1, gold: 1 }), purchasedCards: [card({ gem: "onyx" })] });
    const price = quote(buyer, card({ cost: { onyx: 4, ruby: 1 } }));
    expect(price.lines.find((line) => line.gem === "onyx")).toMatchObject({ cost: 4, bonus: 1, net: 3, pay: 1, short: 2 });
    expect(price).toMatchObject({ goldPaid: 1, missing: 2, affordable: false });
  });
});

describe("end of game", () => {
  const rich = player({ purchasedCards: [card({ points: 15 })] });
  it("announces the final round only while the game is running", () => {
    expect(finalRound(game([rich, player()]))?.leader).toBe(rich);
    expect(finalRound(game([rich, player()], { isGameOver: true }))).toBeNull();
    expect(finalRound(game([player(), player()]))).toBeNull();
  });
  it("ranks shared winners together", () => {
    const rows = standings(game([player(), rich, rich], { isGameOver: true, winner: 1, winners: [1, 2] }));
    expect(rows.map((row) => [row.index, row.rank, row.won])).toEqual([[1, 1, true], [2, 1, true], [0, 3, false]]);
  });
  it("spots a player with no legal move", () => {
    expect(canDoAnything(game([player()]), player())).toBe(false);
    expect(canDoAnything(game([player()], { gems: gems({ ruby: 1 }) }), player())).toBe(true);
  });
});

describe("text", () => {
  it("describes cards and hides face-down ones", () => {
    expect(describeCard(card({ level: 2, points: 2 }))).toBe("Level 2, ruby bonus, 2 points, costs 3 onyx");
    expect(describeCard(card({ hidden: true, faceDown: true }))).toBe("Level 1 card, face down");
  });
  it("describes a take with a return", () => {
    expect(describeEntry({ seq: 1, playerIndex: 0, type: "take_gems", gems: { ruby: 1, onyx: 1 }, discard: { gold: 1 } })).toBe(
      "took 1 ruby and 1 onyx, returned 1 gold",
    );
  });
  it("gives every noble its own person", () => {
    expect(new Set(nobles.map((noble) => patronOf(noble.id).name)).size).toBe(nobles.length);
  });
  it("reads invite links", () => {
    expect(parsePath("/r/ab12")).toEqual({ name: "online", code: "AB12" });
    expect(parsePath("/")).toEqual({ name: "home" });
  });
});
