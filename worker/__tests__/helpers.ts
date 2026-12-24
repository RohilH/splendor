import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import type { GamePublicState, RoomSettings, RoomState } from "../../shared/onlineTypes";
import type { LobbyServerMessage, RoomClientMessage, RoomServerMessage, SessionResponse } from "../../shared/protocol/messages";
import type { Env } from "../env";
import type { Room } from "../room";
import type { StoredRoom } from "../roomLogic";

export const ORIGIN = "https://splendor.example";
export const testEnv = env as unknown as Env;
const worker = (exports as unknown as { default: Fetcher }).default;

let nextIp = 1;
/** Rate limits count per IP, so tests that do not care get a fresh one. */
export const freshIp = (): string => {
  nextIp += 1;
  return `10.${Math.floor(Math.random() * 250)}.${nextIp >> 8}.${nextIp & 255}`;
};

export const request = (path: string, init: RequestInit = {}, ip = freshIp()): Promise<Response> => {
  const headers = new Headers(init.headers);
  headers.set("CF-Connecting-IP", ip);
  return worker.fetch(new Request(ORIGIN + path, { ...init, headers }));
};

export const post = (path: string, body: unknown, headers: Record<string, string> = {}, ip?: string) =>
  request(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    ip
  );

export const signIn = async (name: string): Promise<SessionResponse> => {
  const response = await post("/api/session", { name });
  expect(response.status).toBe(200);
  return response.json();
};

export const SETTINGS: RoomSettings = { visibility: "public", maxPlayers: 4, turnSeconds: 0 };

export const createRoom = async (
  session: SessionResponse,
  settings: Partial<RoomSettings> = {}
): Promise<string> => {
  const response = await post(
    "/api/rooms",
    { settings: { ...SETTINGS, ...settings } },
    { Authorization: `Bearer ${session.token}` }
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { code: string }).code;
};

export const waitFor = async <T>(
  check: () => T | undefined | null | false | Promise<T | undefined | null | false>,
  what = "condition",
  timeout = 10_000
): Promise<T> => {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

/** A raw protocol client that remembers everything it was told. */
export class TestClient {
  room: RoomState | null = null;
  game: GamePublicState | null = null;
  rooms: LobbyServerMessage["rooms"] | null = null;
  readonly messages: Array<RoomServerMessage | LobbyServerMessage> = [];
  readonly raw: string[] = [];
  closed: { code: number; reason: string } | null = null;
  private actions = 0;

  constructor(
    readonly socket: WebSocket,
    readonly userId = ""
  ) {
    socket.addEventListener("message", (event) => {
      const data = event.data as string;
      this.raw.push(data);
      if (data === "pong") return;
      const message = JSON.parse(data) as RoomServerMessage | LobbyServerMessage;
      this.messages.push(message);
      if (message.type === "rooms") this.rooms = message.rooms;
      if (message.type === "sync") {
        this.room = message.room;
        if (message.game !== undefined) this.game = message.game;
      }
    });
    socket.addEventListener("close", (event) => {
      this.closed = { code: event.code, reason: event.reason };
    });
    socket.accept();
  }

  send(message: RoomClientMessage | string): void {
    this.socket.send(typeof message === "string" ? message : JSON.stringify(message));
  }

  /** Sends an action and resolves with the server's verdict. */
  async act(
    action: Extract<RoomClientMessage, { type: "action" }>["action"],
    overrides: { id?: string; version?: number } = {}
  ): Promise<{ ok: boolean; message?: string }> {
    this.actions += 1;
    const id = overrides.id ?? `a${this.actions}`;
    const seen = this.messages.length;
    this.send({ type: "action", id, version: overrides.version ?? this.game?.stateVersion ?? 0, action });
    return waitFor(
      () =>
        this.messages
          .slice(seen)
          .find((m): m is Extract<RoomServerMessage, { type: "result" }> => m.type === "result" && m.id === id),
      `result of ${action.type}`
    );
  }

  async nextError(send: () => void): Promise<string> {
    const seen = this.messages.length;
    send();
    const error = await waitFor(
      () => this.messages.slice(seen).find((m) => m.type === "error"),
      "an error"
    );
    return error.type === "error" ? error.message : "";
  }
}

export const connect = async (
  path: string,
  protocols: string,
  options: { origin?: string; ip?: string; userId?: string } = {}
): Promise<TestClient> => {
  const response = await request(
    path,
    {
      headers: {
        Upgrade: "websocket",
        Origin: options.origin ?? ORIGIN,
        "Sec-WebSocket-Protocol": protocols,
      },
    },
    options.ip
  );
  if (!response.webSocket) throw new Error(`No WebSocket: ${response.status}`);
  return new TestClient(response.webSocket, options.userId);
};

export const joinRoom = (
  session: SessionResponse,
  code: string,
  intent: "join" | "resume" = "join"
): Promise<TestClient> =>
  connect(`/api/rooms/${code}/ws?intent=${intent}`, `splendor.v1, auth.${session.token}`, {
    userId: session.user.id,
  });

export const roomStub = (code: string): DurableObjectStub<Room> =>
  testEnv.ROOMS.getByName(code);

/** A room with this many connected humans, host first. */
export const seatPlayers = async (
  count: number,
  settings: Partial<RoomSettings> = {}
): Promise<{ code: string; sessions: SessionResponse[]; clients: TestClient[] }> => {
  const sessions: SessionResponse[] = [];
  for (let i = 0; i < count; i += 1) sessions.push(await signIn(`Player ${i + 1}`));
  const code = await createRoom(sessions[0], settings);
  const clients: TestClient[] = [];
  for (const session of sessions) {
    const client = await joinRoom(session, code);
    await waitFor(() => client.room, "first sync");
    clients.push(client);
  }
  await waitFor(() => clients[0].room?.players.length === count, "everyone seated");
  return { code, sessions, clients };
};

export const startGame = async (clients: TestClient[]): Promise<void> => {
  clients[0].send({ type: "start" });
  for (const client of clients) await waitFor(() => client.game, "the game");
};

export const activeClient = (clients: TestClient[]): TestClient => {
  const game = clients[0].game!;
  const userId = game.players[game.currentPlayer].userId;
  return clients.find((client) => client.userId === userId)!;
};

/** Pretend this much time passed for the room, then run its alarm. */
export const passTime = async (code: string, ms: number): Promise<void> => {
  const stub = roomStub(code);
  await runInDurableObject(stub, async (instance: Room, state) => {
    const { room } = instance as unknown as { room: StoredRoom | null };
    if (!room) return;
    room.activityAt -= ms;
    room.turnStartedAt -= ms;
    if (room.botMoveAt !== null) room.botMoveAt -= ms;
    if (room.emptySince !== null) room.emptySince -= ms;
    for (const seat of room.seats) if (seat.disconnectedAt !== null) seat.disconnectedAt -= ms;
    state.storage.kv.put("room", room);
    await state.storage.setAlarm(Date.now() + 3_600_000);
  });
  await runDurableObjectAlarm(stub);
};

export const storedRoom = (code: string): Promise<StoredRoom | null> =>
  runInDurableObject(roomStub(code), (_instance: Room, state) =>
    state.storage.kv.get<StoredRoom>("room") ?? null
  );
