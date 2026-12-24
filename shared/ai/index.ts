import type { Network } from "./net";
import { plannerAction } from "./planner";
import { scriptedAction } from "./scripted";
import type { SearchOptions } from "./search";
import { PHASE_DISCARD, composeAction, type Sim } from "./sim";
import type { AgentOptions, AiAgent, AiDifficulty } from "./types";

export type { AgentOptions, AiAgent, AiDifficulty };

/**
 * Cap on expert's search per move; roughly 0.3 ms each on a desktop and about
 * 1 ms on a mid-range phone. Slow devices should also pass `timeLimitMs`.
 */
export const DEFAULT_EXPERT_ITERATIONS = 1500;

/** Scores have a spread of roughly 0-60; this much noise makes frequent mistakes. */
const EASY_NOISE = 25;

const agent = (choose: (sim: Sim) => number): AiAgent => ({
  pickAction: (state, playerIndex) => composeAction(state, playerIndex, choose),
});

const networks = new Map<number, Promise<Network>>();

/** Each table size has its own separately trained network, loaded on first use. */
const loadNetwork = (playerCount: number): Promise<Network> => {
  const size = Math.min(4, Math.max(2, playerCount));
  let net = networks.get(size);
  if (!net) {
    const model =
      size === 2 ? import("./models/players2") : size === 3 ? import("./models/players3") : import("./models/players4");
    net = Promise.all([import("./net"), model]).then(([m, weights]) => new m.Network(weights.default));
    net.catch(() => networks.delete(size)); // allow a retry after a failed download
    networks.set(size, net);
  }
  return net;
};

/**
 * Creates one bot. Every seat gets its own agent, so a table can mix levels.
 * - easy: scripted, distracted
 * - medium: scripted, looks one move ahead
 * - hard: trained network, first instinct
 * - expert: trained network plus tree search
 */
export const loadAgent = async (
  difficulty: AiDifficulty,
  playerCount: number,
  options: AgentOptions = {},
): Promise<AiAgent> => {
  const rng = options.rng ?? Math.random;
  if (difficulty === "easy") return agent((s) => scriptedAction(s, rng, EASY_NOISE));
  if (difficulty === "medium") return agent((s) => plannerAction(s, rng));
  const [net, { greedy, search }] = await Promise.all([loadNetwork(playerCount), import("./search")]);
  if (difficulty === "hard") return agent((s) => greedy(s, net));
  const cap = options.maxIterations ?? DEFAULT_EXPERT_ITERATIONS;
  return agent((s) => {
    // Returning tokens is a follow-up decision (up to three per move): think less.
    const effort = s.phase === PHASE_DISCARD ? 0.25 : 1;
    const limits: SearchOptions = {
      maxIterations: Math.max(1, Math.round(cap * effort)),
      timeLimitMs: options.timeLimitMs === undefined ? undefined : options.timeLimitMs * effort,
      candidates: 12,
      explore: 1,
      fpu: 0.05,
      valueScale: 50,
      widen: 1,
    };
    return search(s, net, limits, rng).action;
  });
};
