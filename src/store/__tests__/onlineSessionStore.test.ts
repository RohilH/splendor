import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GamePublicState, RoomState } from "../../../shared/onlineTypes";
import { reconnectDelay } from "../../network/reconnectingSocket";

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number; reason: string }) => void;

  constructor(readonly url: string, readonly protocols: string[]) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    if (data !== "ping") this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(message: unknown) {
    this.onmessage?.({ data: typeof message === "string" ? message : JSON.stringify(message) });
  }
  drop(code = 1006, reason = "") {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

const last = () => FakeSocket.all[FakeSocket.all.length - 1];
const roomState = (code: string) => ({ code, players: [], status: "playing" }) as unknown as RoomState;
const game = (stateVersion: number) => ({ stateVersion }) as GamePublicState;
const SESSION = { token: "tok.sig", user: { id: "u1", username: "Ann" }, expiresAt: Date.now() + 25 * 86_400_000 };

let items: Record<"localStorage" | "sessionStorage", Map<string, string>>;
let listeners: Map<string, () => void>;

const loadStore = async () => {
  vi.resetModules();
  return (await import("../onlineSessionStore")).useOnlineSessionStore;
};

const signedIn = async () => {
  items.localStorage.set("splendor-session", JSON.stringify(SESSION));
  const store = await loadStore();
  await store.getState().initialize();
  return store;
};

const seated = async (code = "ABC234") => {
  const store = await signedIn();
  const joining = store.getState().joinRoom(code);
  last().open();
  last().receive({ type: "sync", room: roomState(code), game: game(3) });
  expect(await joining).toBe(true);
  return store;
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  items = { localStorage: new Map(), sessionStorage: new Map() };
  listeners = new Map();
  const fakeStorage = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  });
  const target = {
    addEventListener: (name: string, listener: () => void) => void listeners.set(name, listener),
    removeEventListener: (name: string) => void listeners.delete(name),
  };
  vi.stubGlobal("window", {
    ...target,
    location: { href: "https://game.example/" },
    localStorage: fakeStorage(items.localStorage),
    sessionStorage: fakeStorage(items.sessionStorage),
  });
  vi.stubGlobal("document", { ...target, visibilityState: "visible" });
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sessions", () => {
  it("creates, stores and forgets a guest session", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(SESSION)));
    const store = await loadStore();
    expect(await store.getState().setName("Ann")).toBe(true);
    expect(store.getState().user).toEqual(SESSION.user);
    expect(items.localStorage.has("splendor-session")).toBe(true);
    store.getState().logout();
    expect(store.getState().user).toBeNull();
    expect(items.localStorage.size).toBe(0);
  });

  it("explains a server that cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("network"))));
    const store = await loadStore();
    expect(await store.getState().setName("Ann")).toBe(false);
    expect(store.getState().error).toContain("Can't reach");
  });

  it("ends when the server rejects the token", async () => {
    const store = await seated();
    last().drop(4401, "Your session has expired.");
    expect(store.getState()).toMatchObject({ user: null, room: null, error: "Your session has expired." });
  });
});

describe("rooms", () => {
  it("sends the token as a subprotocol, not in the URL", async () => {
    await seated();
    expect(last().protocols).toEqual(["splendor.v1", "auth.tok.sig"]);
    expect(last().url).toBe("wss://game.example/api/rooms/ABC234/ws?intent=join");
  });

  it("reports a refused join", async () => {
    const store = await signedIn();
    const joining = store.getState().joinRoom("ABC234");
    last().open();
    last().drop(4403, "That room is full.");
    expect(await joining).toBe(false);
    expect(store.getState()).toMatchObject({ room: null, error: "That room is full.", status: "disconnected" });
    expect(await store.getState().joinRoom("??")).toBe(false);
  });

  it("joins once when asked twice at the same time", async () => {
    const store = await signedIn();
    const both = [store.getState().joinRoom("ABC234"), store.getState().joinRoom("abc234")];
    expect(FakeSocket.all).toHaveLength(1);
    last().open();
    last().receive({ type: "sync", room: roomState("ABC234"), game: null });
    expect(await Promise.all(both)).toEqual([true, true]);
  });

  it("keeps the current room when joining another fails, and leaves it when that works", async () => {
    const store = await seated("AAAAAA");
    const first = last();
    const failing = store.getState().joinRoom("BBBBBB");
    last().open();
    last().drop(4404, "Gone.");
    expect(await failing).toBe(false);
    expect(store.getState().room?.code).toBe("AAAAAA");

    const working = store.getState().joinRoom("CCCCCC");
    last().open();
    last().receive({ type: "sync", room: roomState("CCCCCC"), game: null });
    expect(await working).toBe(true);
    expect(first.sent).toContainEqual({ type: "leave" });
    expect(store.getState()).toMatchObject({ room: { code: "CCCCCC" }, gameState: null, status: "connected" });
    expect(items.localStorage.get("splendor-room")).toBe("CCCCCC");
  });

  it("restores the room after a reload, quietly dropping one that expired", async () => {
    await seated();
    const reloaded = await loadStore();
    const restoring = reloaded.getState().initialize();
    expect(last().url).toContain("intent=resume");
    last().open();
    last().drop(4404, "Expired.");
    await restoring;
    expect(reloaded.getState()).toMatchObject({ room: null, error: null });
    expect(items.localStorage.has("splendor-room")).toBe(false);
  });

  it("does not hold up initialize while the server is down", async () => {
    await seated();
    const reloaded = await loadStore();
    const restoring = reloaded.getState().initialize();
    last().drop();
    await restoring;
    await vi.advanceTimersByTimeAsync(2_000);
    last().open();
    last().receive({ type: "sync", room: roomState("ABC234"), game: game(3) });
    expect(reloaded.getState()).toMatchObject({ room: { code: "ABC234" }, status: "connected" });
  });

  it("leaves when the server confirms, or anyway when offline", async () => {
    const store = await seated();
    const leaving = store.getState().leaveRoom();
    expect(last().sent).toContainEqual({ type: "leave" });
    last().drop(4000, "You left the room.");
    await vi.advanceTimersByTimeAsync(50);
    await leaving;
    expect(store.getState()).toMatchObject({ room: null, error: null });
  });
});

describe("playing", () => {
  it("ignores older game states but keeps room updates", async () => {
    const store = await seated();
    last().receive({ type: "sync", room: { ...roomState("ABC234"), status: "finished" }, game: game(2) });
    expect(store.getState().gameState?.stateVersion).toBe(3);
    expect(store.getState().room?.status).toBe("finished");
    last().receive({ type: "sync", room: roomState("ABC234") });
    expect(store.getState().gameState?.stateVersion).toBe(3);
  });

  it("tracks one pending action and surfaces a rejection", async () => {
    const store = await seated();
    store.getState().sendGameAction({ type: "end_turn" });
    store.getState().sendGameAction({ type: "end_turn" });
    expect(store.getState().pendingAction).toBe(true);
    expect(last().sent).toHaveLength(1);
    expect(last().sent[0]).toMatchObject({ type: "action", version: 3 });
    last().receive({ type: "result", id: "other", ok: true });
    expect(store.getState().pendingAction).toBe(true);
    last().receive({ type: "result", id: last().sent[0].id, ok: false, message: "It is not your turn." });
    expect(store.getState()).toMatchObject({ pendingAction: false, error: "It is not your turn." });
  });

  it("resends an unanswered action with the same id after reconnecting", async () => {
    const store = await seated();
    store.getState().sendGameAction({ type: "end_turn" });
    const [action] = last().sent;
    last().drop();
    expect(store.getState().status).toBe("disconnected");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(FakeSocket.all).toHaveLength(2);
    expect(last().url).toContain("intent=resume");
    last().open();
    last().receive({ type: "sync", room: roomState("ABC234"), game: game(4) });
    expect(last().sent).toEqual([action]);
    last().receive({ type: "result", id: action.id, ok: true });
    last().receive({ type: "sync", room: roomState("ABC234"), game: game(4) });
    expect(last().sent).toHaveLength(1);
    expect(store.getState().pendingAction).toBe(false);
  });
});

describe("connection", () => {
  it("backs off with jitter up to a limit", () => {
    expect(reconnectDelay(1, 0)).toBe(500);
    expect(reconnectDelay(1, 1)).toBe(1_000);
    expect(reconnectDelay(4, 0)).toBe(4_000);
    expect(reconnectDelay(50, 1)).toBe(20_000);
  });

  it("reconnects at once when the device comes back online", async () => {
    await seated();
    last().drop();
    listeners.get("online")?.();
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("notices a silently dead connection when the tab is shown again", async () => {
    await seated();
    listeners.get("visibilitychange")?.();
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("mentions trouble only after several failures, and clears it again", async () => {
    const store = await seated();
    for (let i = 0; i < 4; i += 1) {
      expect(store.getState().error).toBeNull();
      last().drop();
      await vi.advanceTimersByTimeAsync(11_000);
    }
    expect(store.getState().error).toContain("Still trying");
    last().open();
    last().receive({ type: "sync", room: roomState("ABC234"), game: game(3) });
    expect(store.getState().error).toBeNull();
  });
});

it("shares one lobby connection between watchers", async () => {
  const store = await loadStore();
  const stops = [store.getState().watchLobby(), store.getState().watchLobby()];
  expect(FakeSocket.all).toHaveLength(1);
  last().open();
  last().receive({ type: "rooms", rooms: [{ code: "ABC234" }] });
  expect(store.getState()).toMatchObject({ publicRooms: [{ code: "ABC234" }], status: "connected" });
  stops[0]();
  stops[0]();
  expect(last().readyState).toBe(1);
  stops[1]();
  expect(last().readyState).toBe(3);
  expect(store.getState()).toMatchObject({ publicRooms: [], status: "disconnected" });
});
