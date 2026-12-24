import type { GameServerState } from "../game/engine";
import type { OnlineGameAction } from "../game/actions";
import type { BotDifficulty } from "../onlineTypes";

export type AiDifficulty = BotDifficulty;

export interface AiAgent {
  /**
   * Synchronous and always legal for the seat to act. Never looks at deck
   * contents or at opponents' face-down reserves.
   */
  pickAction(state: GameServerState, playerIndex: number): OnlineGameAction;
}

export interface AgentOptions {
  /** Expert only: hard cap on search iterations per decision. */
  maxIterations?: number;
  /**
   * Expert only: extra early stop. Never the only limit, because clocks do not
   * advance during computation in Cloudflare Workers.
   */
  timeLimitMs?: number;
  /** Source of randomness, for reproducible games. */
  rng?: () => number;
}
