import { create } from "zustand";
import { applyGameAction, createInitialGameState } from "../../shared/game/engine";
import type { GameServerState } from "../../shared/game/engine";
import type { BotDifficulty, OnlineGameAction } from "../../shared/onlineTypes";
import { load, save } from "../lib/storage";

export const localUserId = (index: number): string => `local-${index}`;

/** Difficulty of the bot in each seat, or null for a person on this device. */
export type LocalSeats = Array<BotDifficulty | null>;

export const SAVE_KEY = "fivestone.local-game";
const SAVE_VERSION = 1;

interface SavedGame {
  version: number;
  seats: LocalSeats;
  gameState: GameServerState;
}

interface LocalGameStore {
  gameState: GameServerState | null;
  seats: LocalSeats;
  initializeGame: (numPlayers: number, playerNames: string[], debugMode?: boolean, seats?: LocalSeats) => void;
  /** Applies an action for whoever's turn it is; returns why it was refused. */
  dispatch: (action: OnlineGameAction) => string | undefined;
  /** Same names and seats, fresh deal; the first player moves on by one. */
  rematch: () => void;
  reset: () => void;
}

const readSave = (): Pick<LocalGameStore, "gameState" | "seats"> => {
  const saved = load<SavedGame | null>(SAVE_KEY, null);
  const usable =
    saved?.version === SAVE_VERSION &&
    Array.isArray(saved.seats) &&
    saved.gameState?.players?.length === saved.seats.length;
  return usable ? { gameState: saved.gameState, seats: saved.seats } : { gameState: null, seats: [] };
};

const persist = (gameState: GameServerState, seats: LocalSeats): void =>
  save(SAVE_KEY, { version: SAVE_VERSION, seats, gameState } satisfies SavedGame);

export const useGameStore = create<LocalGameStore>((set, get) => ({
  ...readSave(),

  initializeGame: (numPlayers, playerNames, debugMode = false, seats) => {
    const players = playerNames.slice(0, numPlayers).map((name, index) => ({ userId: localUserId(index), name }));
    const gameState = createInitialGameState(players, debugMode);
    const allSeats = seats ?? players.map(() => null);
    persist(gameState, allSeats);
    set({ gameState, seats: allSeats });
  },

  dispatch: (action) => {
    const { gameState, seats } = get();
    if (!gameState) return "No active game.";
    const result = applyGameAction(gameState, localUserId(gameState.currentPlayer), action);
    if (result.error) return result.error;
    persist(result.state, seats);
    set({ gameState: result.state });
    return undefined;
  },

  rematch: () => {
    const { gameState, seats, initializeGame } = get();
    if (!gameState) return;
    const names = gameState.players.map((player) => player.name);
    const rotate = <T,>(items: T[]): T[] => [...items.slice(1), items[0]];
    initializeGame(names.length, rotate(names), gameState.debugMode, rotate(seats));
  },

  reset: () => {
    save(SAVE_KEY, null);
    set({ gameState: null, seats: [] });
  },
}));
