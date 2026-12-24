import { createInitialGameState, type GameServerState } from "../../game/engine";

/** Small seeded generator (mulberry32). */
export const seeded = (seed: number): (() => number) => {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const newGame = (players: number, rng: () => number): GameServerState =>
  createInitialGameState(
    Array.from({ length: players }, (_, i) => ({ userId: `u${i}`, name: `P${i}` })),
    false,
    rng,
  );
