import { describe, expect, it } from "vitest";
import {
  applyGameAction,
  createInitialGameState,
  toPublicGameState,
  type GameServerState,
} from "../engine";
import type { Card } from "../../types/game";

const PLAYERS = [
  { userId: "a", name: "A" },
  { userId: "b", name: "B" },
  { userId: "c", name: "C" },
];

const newGame = (count = 2): GameServerState =>
  createInitialGameState(PLAYERS.slice(0, count));

const pointCard = (points: number): Card => ({
  level: 1,
  gem: "ruby",
  points,
  cost: {},
});

describe("returning tokens above 10", () => {
  const nearlyFull = (): GameServerState => {
    const state = newGame();
    state.players[0].gems = {
      diamond: 3, sapphire: 3, emerald: 3, ruby: 0, onyx: 0, gold: 0,
    };
    return state;
  };
  const gems = { diamond: 1, ruby: 1, onyx: 1 };

  it("allows a take that exceeds 10 when the excess is returned", () => {
    const { state, error } = applyGameAction(nearlyFull(), "a", {
      type: "take_gems",
      gems,
      discard: { sapphire: 1, diamond: 1 },
    });
    expect(error).toBeUndefined();
    expect(state.players[0].gems).toEqual({
      diamond: 3, sapphire: 2, emerald: 3, ruby: 1, onyx: 1, gold: 0,
    });
    expect(state.gems.sapphire).toBe(5);
    expect(state.currentPlayer).toBe(1);
  });

  it.each([
    [undefined],
    [{ sapphire: 1 }],
    [{ sapphire: 3 }],
    [{ gold: 2 }],
    [{ sapphire: 3, emerald: -1 }],
    [{ sapphire: 1.5, emerald: 0.5 }],
  ])("rejects a wrong return: %j", (discard) => {
    const before = nearlyFull();
    const result = applyGameAction(before, "a", { type: "take_gems", gems, discard });
    expect(result.error).toBeTruthy();
    expect(result.state).toBe(before);
  });

  it("does not let a player dump tokens below 10", () => {
    const state = newGame();
    state.players[0].gems.gold = 1;
    expect(
      applyGameAction(state, "a", {
        type: "take_gems",
        gems: { ruby: 1 },
        discard: { gold: 1 },
      }).error,
    ).toBeTruthy();
  });

  it("rejects negative or fractional takes", () => {
    for (const bad of [{ ruby: 3, onyx: -1 }, { ruby: 0.5, onyx: 0.5 }]) {
      expect(
        applyGameAction(newGame(), "a", { type: "take_gems", gems: bad }).error,
      ).toBeTruthy();
    }
  });
});

describe("reserving", () => {
  it("swaps a token for gold at 10 when one is returned", () => {
    const state = newGame();
    state.players[0].gems.ruby = 10;
    const result = applyGameAction(state, "a", {
      type: "reserve_card", level: 1, cardIndex: 0, discard: { ruby: 1 },
    });
    expect(result.error).toBeUndefined();
    expect(result.state.players[0].gems).toMatchObject({ ruby: 9, gold: 1 });
  });

  it("takes the top deck card face down and leaves the row alone", () => {
    const state = newGame();
    const top = state.cards.level3[0];
    const row = state.visibleCards.level3;
    const result = applyGameAction(state, "a", { type: "reserve_deck", level: 3 });
    expect(result.error).toBeUndefined();
    expect(result.state.players[0].reservedCards).toEqual([{ ...top, faceDown: true }]);
    expect(result.state.players[0].gems.gold).toBe(1);
    expect(result.state.visibleCards.level3).toEqual(row);
    expect(result.state.cards.level3).toHaveLength(15);
  });

  it("only shows a blind reserve to its owner", () => {
    const { state } = applyGameAction(newGame(), "a", { type: "reserve_deck", level: 2 });
    const secret = state.players[0].reservedCards[0];
    expect(toPublicGameState(state, "a").players[0].reservedCards[0]).toEqual(secret);
    for (const viewer of ["b", undefined]) {
      const view = toPublicGameState(state, viewer);
      expect(view.players[0].reservedCards[0]).toMatchObject({ hidden: true, level: 2, cost: {} });
      expect(view.log[view.log.length - 1].card).toBeUndefined();
      expect(view).not.toHaveProperty("cards");
    }
  });

  it("rejects an empty deck", () => {
    const state = newGame();
    state.cards.level1 = [];
    expect(applyGameAction(state, "a", { type: "reserve_deck", level: 1 }).error).toBeTruthy();
  });
});

describe("tie-breaks", () => {
  const finish = (cards: Card[][]): GameServerState => {
    const state = newGame(cards.length);
    cards.forEach((owned, index) => {
      state.players[index].purchasedCards = owned;
    });
    state.nobles = [];
    state.currentPlayer = cards.length - 1;
    return applyGameAction(state, PLAYERS[cards.length - 1].userId, { type: "end_turn" }).state;
  };

  it("gives a points tie to the player with fewer cards", () => {
    const state = finish([[pointCard(5), pointCard(5), pointCard(5)], [pointCard(10), pointCard(5)]]);
    expect(state.winner).toBe(1);
    expect(state.winners).toEqual([1]);
  });

  it("shares the win when cards tie too", () => {
    const state = finish([[pointCard(15)], [pointCard(3)], [pointCard(15)]]);
    expect(state.winners).toEqual([0, 2]);
  });
});

it("a new game never shares its bank with another game", () => {
  const state = newGame();
  state.gems.ruby = 0;
  expect(newGame().gems.ruby).toBe(4);
});
