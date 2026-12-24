import { HeuristicAgent, RandomAgent, type AiAgent } from "../shared/ai";
import { applyGameAction, type GameServerState } from "../shared/game/engine";
import type { BotDifficulty, OnlineGameAction } from "../shared/onlineTypes";
import type { Gems } from "../shared/types/game";

/**
 * Coordinator: once shared/ai exports loadAgent, replace the body with
 *   return loadAgent(difficulty, playerCount);
 */
export const loadBotAgent = async (
  difficulty: BotDifficulty,
  _playerCount: number
): Promise<AiAgent> =>
  difficulty === "easy" ? new RandomAgent() : new HeuristicAgent();

/** Plays for humans who left, timed out or lost their connection. */
export const AUTOPLAY_DIFFICULTY: BotDifficulty = "medium";
/** Takes over a seat whose own agent failed or was too slow. */
export const FALLBACK_DIFFICULTY: BotDifficulty = "medium";

const GEMS = ["diamond", "sapphire", "emerald", "ruby", "onyx"] as const;

/** Simple moves that are tried when an agent misbehaves; passing always works. */
function* plainMoves(state: GameServerState, playerIndex: number): Generator<OnlineGameAction> {
  if (state.pendingNobleSelectionPlayerId) {
    yield { type: "select_noble", nobleIndex: 0 };
    return;
  }
  for (const cardIndex of [0, 1, 2]) yield { type: "purchase_reserved_card", cardIndex };
  for (const level of [3, 2, 1] as const) {
    for (const cardIndex of [0, 1, 2, 3]) yield { type: "purchase_card", level, cardIndex };
  }
  const held = Object.values(state.players[playerIndex].gems).reduce((a, b) => a + b, 0);
  const available = GEMS.filter((gem) => state.gems[gem] > 0).slice(
    0,
    Math.max(0, Math.min(3, 10 - held))
  );
  if (available.length > 0) {
    const gems: Partial<Gems> = Object.fromEntries(available.map((gem) => [gem, 1]));
    yield { type: "take_gems", gems };
  }
  yield { type: "end_turn" };
}

/**
 * The agent's move if it is legal, otherwise a plain legal one. Agents get a
 * copy, so a buggy one cannot corrupt the game.
 */
export const chooseBotAction = (
  agents: AiAgent[],
  state: GameServerState,
  playerIndex: number
): OnlineGameAction => {
  const { userId } = state.players[playerIndex];
  for (const agent of agents) {
    try {
      const action = agent.pickAction(structuredClone(state), playerIndex);
      const { error } = applyGameAction(state, userId, action);
      if (!error) return action;
      console.error("Bot chose an illegal move:", action.type, error);
    } catch (error) {
      console.error("Bot failed to choose a move:", error);
    }
  }
  for (const action of plainMoves(state, playerIndex)) {
    if (!applyGameAction(state, userId, action).error) return action;
  }
  return { type: "end_turn" };
};
