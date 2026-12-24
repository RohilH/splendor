/// <reference lib="webworker" />
import type { GameServerState } from "../../shared/game/engine";
import type { BotDifficulty, OnlineGameAction } from "../../shared/onlineTypes";
import { loadAgent } from "./loadAgent";

export interface BotRequest {
  id: number;
  state: GameServerState;
  playerIndex: number;
  difficulty: BotDifficulty;
}
export type BotReply = { id: number; action: OnlineGameAction } | { id: number; error: string };

self.onmessage = async ({ data }: MessageEvent<BotRequest>) => {
  try {
    const agent = await loadAgent(data.difficulty, data.state.players.length);
    const reply: BotReply = { id: data.id, action: agent.pickAction(data.state, data.playerIndex) };
    self.postMessage(reply);
  } catch (error) {
    const reply: BotReply = { id: data.id, error: String(error) };
    self.postMessage(reply);
  }
};
