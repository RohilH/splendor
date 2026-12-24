import { afterEach, describe, expect, it, vi } from "vitest";
import { applyGameAction, type GameServerState } from "../../game/engine";
import { calculatePlayerPoints } from "../../game/selectors";
import type { Card } from "../../types/game";
import { DEFAULT_EXPERT_ITERATIONS, loadAgent, type AiAgent, type AiDifficulty } from "..";
import { composeAction } from "../sim";
import { newGame, seeded } from "./helpers";

vi.setConfig({ testTimeout: 60_000 });

const LEVELS: AiDifficulty[] = ["easy", "medium", "hard", "expert"];
const ITERATIONS = 24; // keeps expert fast in tests; strength is measured by ai/tools/bench.ts

const randomAgent = (rng: () => number): AiAgent => ({
  pickAction: (state, seat) =>
    composeAction(state, seat, (sim) => {
      const legal = sim.legal();
      return legal[Math.floor(rng() * legal.length)];
    }),
});

/** Plays a game through the real engine; throws on any illegal action. */
const play = (agents: AiAgent[], rng: () => number, visit?: (s: GameServerState) => void): GameServerState => {
  let state = newGame(agents.length, rng);
  for (let i = 0; i < 100 * agents.length && !state.isGameOver; i++) {
    visit?.(state);
    const seat = state.currentPlayer;
    const before = JSON.stringify(state);
    const action = agents[seat].pickAction(state, seat);
    expect(JSON.stringify(state)).toBe(before);
    const result = applyGameAction(state, `u${seat}`, action);
    if (result.error) throw new Error(`${result.error}: ${JSON.stringify(action)}`);
    state = result.state;
  }
  return state;
};

/** Swaps every card this seat cannot see for another equally possible one. */
const reshuffleHidden = (state: GameServerState, seat: number, rng: () => number): GameServerState => {
  const copy: GameServerState = structuredClone(state);
  for (const level of [1, 2, 3] as const) {
    const deck = copy.cards[`level${level}`];
    const slots: { read: () => Card; write: (c: Card) => void }[] = deck.map((_, i) => ({
      read: () => deck[i],
      write: (c) => { deck[i] = c; },
    }));
    copy.players.forEach((p, i) => {
      if (i === seat) return;
      p.reservedCards.forEach((card, j) => {
        if (!card.faceDown || card.level !== level) return;
        slots.push({
          read: () => { const plain = { ...p.reservedCards[j] }; delete plain.faceDown; return plain; },
          write: (c) => { p.reservedCards[j] = { ...c, faceDown: true }; },
        });
      });
    });
    const cards = slots.map((s) => s.read());
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    slots.forEach((s, i) => s.write(cards[i]));
  }
  return copy;
};

afterEach(() => vi.restoreAllMocks());

describe.each([2, 3, 4])("bots with %i players", (n) => {
  it("only makes legal moves, at a table of mixed levels", async () => {
    const rng = seeded(n);
    for (let game = 0; game < 4; game++) {
      const agents = await Promise.all(
        Array.from({ length: n }, (_, i) => loadAgent(LEVELS[(game + i) % 4], n, { rng, maxIterations: ITERATIONS })),
      );
      const end = play(agents, rng);
      expect(end.isGameOver).toBe(true);
    }
  });

  it("stays legal in the odd positions random opponents create", async () => {
    const rng = seeded(100 + n);
    for (const level of LEVELS) {
      for (let game = 0; game < (level === "expert" ? 1 : 6); game++) {
        const bot = await loadAgent(level, n, { rng, maxIterations: ITERATIONS });
        play([bot, ...Array.from({ length: n - 1 }, () => randomAgent(rng))], rng);
      }
    }
  });

  it("decides the same when the hidden cards are different", async () => {
    const rng = seeded(200 + n);
    const positions: GameServerState[] = [];
    // Random players reserve blind often, so secrets really are in play.
    play(Array.from({ length: n }, () => randomAgent(rng)), rng, (s) => positions.push(s));
    const secret = positions.filter((s) =>
      s.players.some((p, i) => i !== s.currentPlayer && p.reservedCards.some((c) => c.faceDown)));
    expect(secret.length).toBeGreaterThan(5);
    for (const state of [positions[0], ...secret.filter((_, i) => i % Math.ceil(secret.length / 8) === 0)]) {
      const seat = state.currentPlayer;
      const other = reshuffleHidden(state, seat, rng);
      expect(JSON.stringify(other)).not.toBe(JSON.stringify(state));
      for (const level of LEVELS) {
        const [a, b] = await Promise.all([1, 1].map((seed) => loadAgent(level, n, { rng: seeded(seed), maxIterations: 40 })));
        expect(b.pickAction(other, seat)).toEqual(a.pickAction(state, seat));
      }
    }
  });

  it("expert stops at its iteration cap when clocks stand still", async () => {
    vi.spyOn(Date, "now").mockReturnValue(0);
    vi.spyOn(performance, "now").mockReturnValue(0);
    const state = newGame(n, seeded(300 + n));
    for (const options of [{}, { timeLimitMs: 50 }, { maxIterations: 5 }]) {
      const bot = await loadAgent("expert", n, options);
      expect(applyGameAction(state, "u0", bot.pickAction(state, 0)).error).toBeUndefined();
    }
    expect(DEFAULT_EXPERT_ITERATIONS).toBeLessThanOrEqual(2000);
  });
});

describe("bot judgement", () => {
  it.each(["medium", "hard", "expert"] as const)("%s takes an immediate win", async (level) => {
    const state = newGame(2, seeded(5));
    const me = state.players[1];
    state.currentPlayer = 1; // last seat, so reaching 15 ends the game at once
    me.purchasedCards = [
      ...state.cards.level3.splice(0, 3),
      ...state.cards.level2.splice(0, 1),
    ].map((c, i) => ({ ...c, points: [5, 4, 3, 1][i] }));
    expect(calculatePlayerPoints(me)).toBe(13);
    state.nobles = [];
    state.visibleCards.level2[2] = { level: 2, gem: "ruby", points: 2, cost: { emerald: 5 } };
    me.gems = { diamond: 0, sapphire: 0, emerald: 5, ruby: 0, onyx: 0, gold: 0 };
    state.gems.emerald = 0;
    state.gems.sapphire = 4;
    const bot = await loadAgent(level, 2, { rng: seeded(1), maxIterations: 100 });
    const { state: end } = applyGameAction(state, "u1", bot.pickAction(state, 1));
    expect(end.winner).toBe(1);
  });
});
