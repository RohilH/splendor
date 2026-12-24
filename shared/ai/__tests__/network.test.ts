import { describe, expect, it } from "vitest";
import { level1Cards, level2Cards, level3Cards, nobles } from "../../../src/data/gameData";
import { Network, type PackedModel } from "../net";
import { Sim } from "../sim";
import players2 from "../models/players2";
import players3 from "../models/players3";
import players4 from "../models/players4";
import fixture2 from "./fixtures/network2.json";
import fixture3 from "./fixtures/network3.json";
import fixture4 from "./fixtures/network4.json";
import { newGame } from "./helpers";

interface Fixture {
  players: number;
  games: {
    decks: number[][];
    nobles: number[];
    actions: number[];
    winners: number;
    checks: { at: number; logits: number[][]; value: number[] }[];
  }[];
}

const ALL = [...level1Cards, ...level2Cards, ...level3Cards];
const CASES: [Fixture, PackedModel][] = [
  [fixture2, players2],
  [fixture3, players3],
  [fixture4, players4],
];

describe("TypeScript network and rules match the Rust trainer", () => {
  it.each(CASES)("reproduces recorded games and outputs (%#)", (fixture, model) => {
    const net = new Network(model);
    let checked = 0;
    for (const game of fixture.games) {
      const state = newGame(fixture.players, Math.random);
      (["level1", "level2", "level3"] as const).forEach((level, l) => {
        const cards = game.decks[l].map((id) => ALL[id]);
        state.visibleCards[level] = cards.slice(0, 4);
        state.cards[level] = cards.slice(4);
      });
      state.nobles = game.nobles.map((id) => nobles[id]);
      const sim = Sim.fromState(state, 0);
      sim.deck = game.decks.map((ids) => ids.slice(4).reverse());
      const checks = new Map(game.checks.map((c) => [c.at, c]));
      game.actions.forEach((action, at) => {
        const legal = sim.legal();
        expect(legal).toContain(action);
        const check = checks.get(at);
        if (check) {
          expect([...legal].sort((a, b) => a - b)).toEqual(check.logits.map(([a]) => a));
          const { logits, value } = net.evaluate(sim);
          for (const [a, expected] of check.logits) expect(Math.abs(logits[a] - expected)).toBeLessThan(2e-3);
          value.forEach((v, seat) => expect(Math.abs(v - check.value[seat])).toBeLessThan(5e-4));
          checked++;
        }
        sim.step(action);
      });
      expect(sim.over).toBe(game.winners > 0);
      if (sim.over) expect(sim.outcome.reduce((m, w, i) => (w > 0 ? m | (1 << i) : m), 0)).toBe(game.winners);
    }
    expect(checked).toBeGreaterThan(20);
  });
});
