import { create } from "zustand";
import type {
  BotDifficulty,
  GamePublicState,
  OnlineGameAction,
  PublicRoomState,
  RoomSettings,
  RoomState,
} from "../../shared/onlineTypes";
import {
  AUTH_PROTOCOL_PREFIX,
  CLOSE,
  normalizeRoomCode,
  PROTOCOL,
  type LobbyServerMessage,
  type RoomClientMessage,
  type RoomIntent,
  type RoomServerMessage,
  type SessionResponse,
} from "../../shared/protocol/messages";
import { ApiError, postJson } from "../network/httpClient";
import { ReconnectingSocket } from "../network/reconnectingSocket";
import { getSocketUrl } from "../network/runtimeConfig";

type ConnectionStatus = "disconnected" | "connecting" | "connected";

interface OnlineSessionStore {
  user: { id: string; username: string } | null;
  status: ConnectionStatus;
  /** Live list of public rooms while watchLobby is active. */
  publicRooms: PublicRoomState[];
  room: RoomState | null;
  /** Already redacted for this viewer. */
  gameState: GamePublicState | null;
  error: string | null;
  /** An action was sent and the server has not answered yet. */
  pendingAction: boolean;
  /** Restores the session and the room you were in. */
  initialize: () => Promise<void>;
  setName: (name: string) => Promise<boolean>;
  logout: () => void;
  clearError: () => void;
  /** Subscribe to publicRooms; returns the unsubscribe function. */
  watchLobby: () => () => void;
  /** Resolves with the room code once you are seated, or null. */
  createRoom: (settings: RoomSettings) => Promise<string | null>;
  joinRoom: (code: string) => Promise<boolean>;
  leaveRoom: () => Promise<void>;
  updateSettings: (settings: RoomSettings) => void;
  addBot: (difficulty: BotDifficulty) => void;
  setBotDifficulty: (userId: string, difficulty: BotDifficulty) => void;
  /** Bot or human. */
  removePlayer: (userId: string) => void;
  startGame: () => void;
  resumeControl: () => void;
  sendGameAction: (action: OnlineGameAction) => void;
}

const SESSION_KEY = "splendor-session";
const ROOM_KEY = "splendor-room";
/** Renew the 30-day session when less than this is left. */
const RENEW_BEFORE_MS = 20 * 24 * 60 * 60 * 1000;
const JOIN_TIMEOUT_MS = 20_000;
const LEAVE_TIMEOUT_MS = 3_000;
/** Mention connection trouble only once it is clearly not a blip. */
const FAILURES_BEFORE_ERROR = 4;
const UNREACHABLE = "Can't reach the game server. Still trying…";

/** Storage can be blocked (private mode); the game works without it. */
const storage = (kind: "localStorage" | "sessionStorage") => ({
  get: (key: string): string | null => {
    try {
      return window[kind].getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null): void => {
    try {
      if (value === null) window[kind].removeItem(key);
      else window[kind].setItem(key, value);
    } catch {
      // Not remembered, that is all.
    }
  },
});
const shared = storage("localStorage");
const perTab = storage("sessionStorage");

/** This tab's room first, so tabs in different rooms do not mix. */
const rememberedRoom = (): string | null => perTab.get(ROOM_KEY) ?? shared.get(ROOM_KEY);

const rememberRoom = (code: string): void => {
  perTab.set(ROOM_KEY, code);
  shared.set(ROOM_KEY, code);
};

const forgetRoom = (code: string): void => {
  for (const store of [perTab, shared]) {
    if (store.get(ROOM_KEY) === code) store.set(ROOM_KEY, null);
  }
};

const loadSession = (): SessionResponse | null => {
  try {
    const session = JSON.parse(shared.get(SESSION_KEY) ?? "null") as SessionResponse | null;
    return session && session.token && session.user.id && session.expiresAt > Date.now()
      ? session
      : null;
  } catch {
    return null;
  }
};

/** Not randomUUID: that needs HTTPS, and people test on phones over a LAN. */
const createActionId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");

interface RoomConnection {
  code: string;
  socket: ReconnectingSocket<RoomServerMessage> | null;
  status: ConnectionStatus;
  /** First "join", then "resume", so a removed player is not re-added. */
  intent: RoomIntent;
  /** Seated at least once. */
  synced: boolean;
  /** No sync received yet since the last (re)connect. */
  fresh: boolean;
  /** Whether we got a seat; what createRoom and joinRoom wait for. */
  joined: Promise<boolean>;
  settle: (joined: boolean) => void;
}

export const useOnlineSessionStore = create<OnlineSessionStore>((set, get) => {
  let session: SessionResponse | null = null;
  let initializing: Promise<void> | null = null;
  let connection: RoomConnection | null = null;
  let lobby: ReconnectingSocket<LobbyServerMessage> | null = null;
  let lobbyStatus: ConnectionStatus = "disconnected";
  let lobbyWatchers = 0;
  let pending: Extract<RoomClientMessage, { type: "action" }> | null = null;

  /** The room's connection when there is one, otherwise the lobby's. */
  const showStatus = (failures = 0): void => {
    const status = connection?.status ?? (lobby ? lobbyStatus : "disconnected");
    const { error } = get();
    if (failures >= FAILURES_BEFORE_ERROR && !error) set({ error: UNREACHABLE });
    if (status === "connected" && error === UNREACHABLE) set({ error: null });
    if (status !== get().status) set({ status });
  };

  /** Forget the current room in this tab. Does not tell the server. */
  const closeRoom = (): void => {
    if (connection) {
      const { code, socket, settle } = connection;
      connection = null;
      socket?.stop();
      forgetRoom(code);
      settle(false);
    }
    pending = null;
    set({ room: null, gameState: null, pendingAction: false });
    showStatus();
  };

  const endSession = (): void => {
    session = null;
    shared.set(SESSION_KEY, null);
    closeRoom();
    set({ user: null });
  };

  const showError = (error: unknown): void => {
    const isKnown = error instanceof ApiError;
    if (isKnown && error.status === 401) endSession();
    set({ error: isKnown ? error.message : "Something went wrong. Please try again." });
  };

  const requestSession = async (name: string): Promise<void> => {
    session = await postJson<SessionResponse>("/api/session", {
      name,
      ...(session ? { token: session.token } : {}),
    });
    shared.set(SESSION_KEY, JSON.stringify(session));
    set({ user: session.user });
  };

  const handleSync = (
    from: RoomConnection,
    message: Extract<RoomServerMessage, { type: "sync" }>
  ): void => {
    if (connection !== from) {
      // Seated in the new room: only now give up the old one.
      connection?.socket?.send({ type: "leave" });
      closeRoom();
      connection = from;
      showStatus();
    }
    from.intent = "resume";
    from.synced = true;
    rememberRoom(from.code);

    const current = get().gameState;
    const next = message.game;
    const isStale = Boolean(next && current && next.stateVersion < current.stateVersion);
    set({
      room: message.room,
      ...(next !== undefined && !isStale ? { gameState: next } : {}),
    });
    from.settle(true);

    if (from.fresh) {
      from.fresh = false;
      // The connection dropped before the answer to this move arrived. The
      // server never plays the same id twice, so asking again is safe.
      if (pending) from.socket?.send(pending);
    }
  };

  const handleRoomMessage = (from: RoomConnection, message: RoomServerMessage): void => {
    if (message.type === "sync") {
      handleSync(from, message);
    } else if (connection !== from) {
      return;
    } else if (message.type === "error") {
      set({ error: message.message });
    } else if (message.id === pending?.id) {
      pending = null;
      set({
        pendingAction: false,
        ...(message.ok ? {} : { error: message.message ?? "That move was not accepted." }),
      });
    }
  };

  const openRoom = (code: string, intent: RoomIntent): Promise<boolean> => {
    let settle: (joined: boolean) => void = () => {};
    const joined = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    const mine: RoomConnection = {
      code,
      socket: null,
      status: "connecting",
      intent,
      synced: false,
      fresh: true,
      joined,
      settle,
    };
    // While seated elsewhere, keep that seat until this one is certain.
    connection ??= mine;

    const abandon = (): void => {
      if (connection === mine) closeRoom();
      mine.socket?.stop();
      settle(false);
    };

    mine.socket = new ReconnectingSocket<RoomServerMessage>({
      target: () => ({
        url: getSocketUrl(`/api/rooms/${code}/ws?intent=${mine.intent}`),
        protocols: [PROTOCOL, `${AUTH_PROTOCOL_PREFIX}${session?.token ?? ""}`],
      }),
      onStatus: (status, failures) => {
        mine.status = status;
        if (status === "connecting") mine.fresh = true;
        // Restoring goes on in the background; do not hold up the app for it.
        if (status === "disconnected" && intent === "resume") settle(false);
        if (connection === mine) showStatus(failures);
      },
      onMessage: (message) => handleRoomMessage(mine, message),
      onFinal: (closeCode, reason) => {
        abandon();
        forgetRoom(code);
        if (closeCode === CLOSE.unauthorized) endSession();
        // A room that ended while you were away is no news worth an error.
        const isExpected =
          closeCode === CLOSE.left || (intent === "resume" && !mine.synced);
        if (!isExpected || closeCode === CLOSE.unauthorized) {
          set({ error: reason || "You were disconnected from the room." });
        }
      },
    });

    if (intent === "join") {
      const timer = setTimeout(() => {
        abandon();
        set({ error: "Joining took too long. Please try again." });
      }, JOIN_TIMEOUT_MS);
      void joined.then(() => clearTimeout(timer));
    }
    return joined;
  };

  const send = (message: RoomClientMessage): void => {
    if (!connection?.socket?.send(message)) {
      set({ error: "You are offline. Try again once you are reconnected." });
    }
  };

  const restore = async (): Promise<void> => {
    session = loadSession();
    if (!session) return;
    set({ user: session.user });
    if (session.expiresAt - Date.now() < RENEW_BEFORE_MS) {
      // Not urgent: the current session still works.
      await requestSession(session.user.username).catch(() => {});
    }
    const code = rememberedRoom();
    if (code && !connection) await openRoom(code, "resume");
  };

  return {
    user: null,
    status: "disconnected",
    publicRooms: [],
    room: null,
    gameState: null,
    error: null,
    pendingAction: false,

    initialize: () => (initializing ??= restore()),

    setName: async (name) => {
      try {
        await requestSession(name);
        set({ error: null });
        return true;
      } catch (error) {
        showError(error);
        return false;
      }
    },

    logout: () => {
      connection?.socket?.send({ type: "leave" });
      endSession();
      set({ error: null });
    },

    clearError: () => set({ error: null }),

    watchLobby: () => {
      lobbyWatchers += 1;
      lobby ??= new ReconnectingSocket<LobbyServerMessage>({
        target: () => ({ url: getSocketUrl("/api/lobby/ws"), protocols: [PROTOCOL] }),
        onStatus: (status, failures) => {
          lobbyStatus = status;
          if (!connection) showStatus(failures);
        },
        onMessage: (message) => {
          if (message.type === "rooms") set({ publicRooms: message.rooms });
        },
        onFinal: () => {},
      });
      let isWatching = true;
      return () => {
        if (!isWatching) return;
        isWatching = false;
        lobbyWatchers -= 1;
        if (lobbyWatchers > 0) return;
        lobby?.stop();
        lobby = null;
        lobbyStatus = "disconnected";
        set({ publicRooms: [] });
        showStatus();
      };
    },

    createRoom: async (settings) => {
      try {
        const { code } = await postJson<{ code: string }>(
          "/api/rooms",
          { settings },
          session?.token
        );
        set({ error: null });
        return (await openRoom(code, "join")) ? code : null;
      } catch (error) {
        showError(error);
        return null;
      }
    },

    joinRoom: async (input) => {
      const code = normalizeRoomCode(input);
      if (!code) {
        set({ error: "Room codes are 6 letters or numbers." });
        return false;
      }
      set({ error: null });
      if (connection?.code === code) {
        if (get().room || connection.intent === "join") return connection.joined;
        // Still trying to restore this seat: start over as an explicit join.
        closeRoom();
      }
      return openRoom(code, "join");
    },

    leaveRoom: async () => {
      const leaving = connection;
      if (!leaving) return;
      if (leaving.socket?.send({ type: "leave" })) {
        // The server confirms by closing the connection.
        const deadline = Date.now() + LEAVE_TIMEOUT_MS;
        while (connection === leaving && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
      }
      if (connection === leaving) closeRoom();
    },

    updateSettings: (settings) => send({ type: "settings", settings }),
    addBot: (difficulty) => send({ type: "addBot", difficulty }),
    setBotDifficulty: (userId, difficulty) => send({ type: "setBot", userId, difficulty }),
    removePlayer: (userId) => send({ type: "removePlayer", userId }),
    startGame: () => send({ type: "start" }),
    resumeControl: () => send({ type: "resume" }),

    sendGameAction: (action) => {
      const { gameState } = get();
      if (!connection || !gameState || pending) return;
      pending = {
        type: "action",
        id: createActionId(),
        version: gameState.stateVersion,
        action,
      };
      set({ pendingAction: true, error: null });
      // Offline moves are sent on reconnect.
      connection.socket?.send(pending);
    },
  };
});
