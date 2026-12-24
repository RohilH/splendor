import type { GameServerState } from "../../shared/game/engine";
import type { BotDifficulty, OnlineGameAction } from "../../shared/onlineTypes";
import { createAgent } from "../../shared/ai";

export interface BotAgent {
  pickAction(state: GameServerState, playerIndex: number): OnlineGameAction;
}

/**
 * TEMPORARY SHIM until shared/ai exports loadAgent. To wire the real thing,
 * replace this whole file with:
 *   export { loadAgent } from "../../shared/ai";
 */
export const loadAgent = async (
  difficulty: BotDifficulty,
  playerCount: number,
  options: { timeLimitMs?: number } = {},
): Promise<BotAgent> => {
  void playerCount;
  void options;
  const agent = createAgent(difficulty === "expert" ? "hard" : difficulty);
  return {
    pickAction: (state, playerIndex) =>
      state.pendingNobleSelectionPlayerId
        ? { type: "select_noble", nobleIndex: 0 }
        : agent.pickAction(state, playerIndex),
  };
};
