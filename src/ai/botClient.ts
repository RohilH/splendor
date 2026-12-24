import type { GameServerState } from "../../shared/game/engine";
import type { BotDifficulty, OnlineGameAction } from "../../shared/onlineTypes";
import type { BotReply, BotRequest } from "./botWorker";

/** Bots think in a worker so even a slow search never blocks an animation. */
let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (a: OnlineGameAction) => void; reject: (e: Error) => void }>();

const failAll = (message: string) => {
  waiting.forEach(({ reject }) => reject(new Error(message)));
  waiting.clear();
  worker?.terminate();
  worker = null;
};

const getWorker = (): Worker => {
  if (!worker) {
    worker = new Worker(new URL("./botWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<BotReply>) => {
      const entry = waiting.get(data.id);
      waiting.delete(data.id);
      if ("action" in data) entry?.resolve(data.action);
      else entry?.reject(new Error(data.error));
    };
    worker.onerror = () => failAll("The bot worker stopped.");
  }
  return worker;
};

const inPage = async (state: GameServerState, playerIndex: number, difficulty: BotDifficulty) => {
  const { loadAgent } = await import("./loadAgent");
  // Short: this blocks the page, and only runs where workers do not.
  return (await loadAgent(difficulty, state.players.length, { timeLimitMs: 150 })).pickAction(state, playerIndex);
};

/** Generous, because the first move may still be downloading its model. */
const TIMEOUT_MS = 15_000;

export const pickBotAction = async (
  state: GameServerState,
  playerIndex: number,
  difficulty: BotDifficulty,
): Promise<OnlineGameAction> => {
  try {
    return await new Promise<OnlineGameAction>((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => failAll("The bot took too long."), TIMEOUT_MS);
      waiting.set(id, {
        resolve: (action) => (clearTimeout(timer), resolve(action)),
        reject: (error) => (clearTimeout(timer), reject(error)),
      });
      const request: BotRequest = { id, state, playerIndex, difficulty };
      getWorker().postMessage(request);
    });
  } catch {
    return inPage(state, playerIndex, difficulty);
  }
};

/** Start loading the worker early so the first bot move is not late. */
export const warmUpBots = (): void => {
  try {
    getWorker();
  } catch {
    // pickBotAction falls back to the main thread.
  }
};
