import { useEffect, useState } from "react";
import type { StoreApi, UseBoundStore } from "zustand";
import type {
  BotDifficulty,
  GamePublicState,
  OnlineGameAction,
  PublicRoomState,
  RoomSettings,
  RoomState,
} from "../../../shared/onlineTypes";
import { useOnlineSessionStore } from "../../store/onlineSessionStore";

/** What the online screens need from the store; the mock store matches it. */
export interface OnlineSessionApi {
  user: { id: string; username: string } | null;
  status: "disconnected" | "connecting" | "connected";
  publicRooms: PublicRoomState[];
  room: RoomState | null;
  gameState: GamePublicState | null;
  error: string | null;
  pendingAction: boolean;
  initialize: () => Promise<void>;
  setName: (name: string) => Promise<boolean>;
  logout: () => void;
  clearError: () => void;
  watchLobby: () => () => void;
  createRoom: (settings: RoomSettings) => Promise<string | null>;
  joinRoom: (code: string) => Promise<boolean>;
  leaveRoom: () => Promise<void>;
  updateSettings: (settings: RoomSettings) => void;
  addBot: (difficulty: BotDifficulty) => void;
  setBotDifficulty: (userId: string, difficulty: BotDifficulty) => void;
  removePlayer: (userId: string) => void;
  startGame: () => void;
  resumeControl: () => void;
  sendGameAction: (action: OnlineGameAction) => void;
}

type OnlineStore = UseBoundStore<StoreApi<OnlineSessionApi>>;

let store: OnlineStore = useOnlineSessionStore;

/** Swapped for the mock in development (?mock=...); never in production. */
export const setOnlineStore = (next: OnlineStore): void => {
  store = next;
};

export const useOnline = <T,>(select: (state: OnlineSessionApi) => T): T => store(select);
export const online = (): OnlineSessionApi => store.getState();

/** True once a lost connection has lasted long enough to be worth mentioning. */
export const useOffline = (): boolean => {
  const connected = useOnline((state) => state.status === "connected");
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (connected) {
      setOffline(false);
      return;
    }
    const timer = setTimeout(() => setOffline(true), 900);
    return () => clearTimeout(timer);
  }, [connected]);
  return offline;
};
