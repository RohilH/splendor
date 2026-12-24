import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiAgent } from "../../shared/ai";
import { applyGameAction, createInitialGameState } from "../../shared/game/engine";
import * as bots from "../bots";
import { DEFAULT_CONFIG } from "../config";
import type { Room } from "../room";
import type { StoredRoom } from "../roomLogic";
import {
  activeClient,
  connect,
  createRoom,
  joinRoom,
  passTime,
  roomStub,
  seatPlayers,
  signIn,
  startGame,
  storedRoom,
  waitFor,
  type TestClient,
} from "./helpers";

const TAKE = { type: "take_gems", gems: { ruby: 1, onyx: 1, emerald: 1 } } as const;
const PASS = { type: "end_turn" } as const;

const started = async (count: number, settings = {}) => {
  const table = await seatPlayers(count, settings);
  await startGame(table.clients);
  return table;
};

const seatOf = (viewer: TestClient, userId: string) =>
  viewer.room!.players.find((player) => player.userId === userId)!;

const setAgent = (code: string, difficulty: string, agent: AiAgent): Promise<void> =>
  runInDurableObject(roomStub(code), (instance: Room) => {
    const internals = instance as unknown as { agents: Map<string, AiAgent>; room: { seats: Array<{ userId: string; bot?: string }> } };
    for (const seat of internals.room.seats) {
      if (seat.bot === difficulty) internals.agents.set(`${seat.userId}:${difficulty}`, agent);
    }
  });

afterEach(() => vi.restoreAllMocks());

describe("eviction and reconnecting", () => {
  it("survives hibernation with sockets attached", async () => {
    const { code, clients } = await started(2);
    await activeClient(clients).act(TAKE);
    await waitFor(() => clients.every((client) => client.game?.stateVersion === 1));
    await evictDurableObject(roomStub(code));
    expect(await activeClient(clients).act(TAKE)).toMatchObject({ ok: true });
    await waitFor(() => clients.every((client) => client.game?.stateVersion === 2));
  });

  it("survives a restart that drops every connection", async () => {
    const { code, sessions, clients } = await started(3);
    await activeClient(clients).act(TAKE);
    await evictDurableObject(roomStub(code), { webSockets: "close" });
    const back: TestClient[] = [];
    for (const session of sessions) {
      const client = await joinRoom(session, code, "resume");
      await waitFor(() => client.game);
      back.push(client);
    }
    expect(back[0].game?.stateVersion).toBe(1);
    expect(await activeClient(back).act(TAKE)).toMatchObject({ ok: true });
  });

  it("remembers applied actions across a restart", async () => {
    const { code, sessions, clients } = await started(2);
    const active = activeClient(clients);
    await active.act(TAKE, { id: "once" });
    await evictDurableObject(roomStub(code), { webSockets: "close" });
    const again = await joinRoom(sessions.find((s) => s.user.id === active.userId)!, code, "resume");
    await waitFor(() => again.game);
    expect(await again.act(TAKE, { id: "once", version: 0 })).toMatchObject({ ok: true });
    expect((await storedRoom(code))?.game?.stateVersion).toBe(1);
  });

  it("does not resume a seat you never had", async () => {
    const { code } = await seatPlayers(1);
    const stranger = await joinRoom(await signIn("Eve"), code, "resume");
    expect((await waitFor(() => stranger.closed)).code).toBe(4403);
  });
});

describe("absent players", () => {
  it("waits, then plays for a disconnected player, then takes over until they return", async () => {
    const { code, sessions, clients } = await started(2);
    const gone = activeClient(clients);
    const other = clients.find((client) => client !== gone)!;
    gone.socket.close(1000);
    await waitFor(() => !seatOf(other, gone.userId).connected);
    expect(other.room?.turnDeadline).toBeGreaterThan(Date.now());

    await passTime(code, 20_000);
    expect(other.game?.stateVersion).toBe(0);
    await passTime(code, 30_000);
    await waitFor(() => other.game?.stateVersion === 1);
    expect(seatOf(other, gone.userId).autoplay).toBeUndefined();

    await other.act(PASS);
    await passTime(code, 50_000);
    await waitFor(() => other.game?.stateVersion === 3);
    expect(seatOf(other, gone.userId).autoplay).toBe(true);

    const back = await joinRoom(sessions.find((s) => s.user.id === gone.userId)!, code, "resume");
    await waitFor(() => back.game);
    await other.act(PASS);
    await waitFor(() => back.game?.stateVersion === 4);
    expect(await back.act(PASS)).toMatchObject({ ok: false, message: expect.stringContaining("Take back control") });
    back.send({ type: "resume" });
    await waitFor(() => !seatOf(back, back.userId).autoplay);
    // Long after the bot would have moved, it is still their turn.
    await passTime(code, 10_000);
    expect(back.game?.stateVersion).toBe(4);
    expect(await back.act(PASS)).toMatchObject({ ok: true });
  });

  it("enforces the turn timer on connected players", async () => {
    const { code, clients } = await started(2, { turnSeconds: 60 });
    const deadline = clients[0].room!.turnDeadline!;
    const remaining = deadline - clients[0].room!.serverNow;
    expect(remaining).toBeGreaterThan(59_000);
    expect(remaining).toBeLessThanOrEqual(60_000);
    await passTime(code, 61_000);
    await waitFor(() => clients[0].game?.stateVersion === 1);
  });

  it("without a timer, waits for connected players", async () => {
    const { code, clients } = await started(2);
    expect(clients[0].room?.turnDeadline).toBeNull();
    await passTime(code, 3_600_000);
    expect(clients[0].game?.stateVersion).toBe(0);
  });

  it("plays on for someone who leaves mid-game, and lets them come back", async () => {
    const { code, sessions, clients } = await started(3);
    const leaver = activeClient(clients);
    const other = clients.find((client) => client !== leaver)!;
    leaver.send({ type: "leave" });
    await waitFor(() => leaver.closed);
    await waitFor(() => seatOf(other, leaver.userId).autoplay);
    await passTime(code, 5_000);
    await waitFor(() => other.game?.stateVersion === 1);
    expect(other.room?.hostUserId).not.toBe(leaver.userId);

    const session = sessions.find((s) => s.user.id === leaver.userId)!;
    const resumed = await joinRoom(session, code, "resume");
    expect((await waitFor(() => resumed.closed)).code).toBe(4403);
    const back = await joinRoom(session, code, "join");
    await waitFor(() => back.game);
    back.send({ type: "resume" });
    await waitFor(() => !seatOf(back, back.userId).autoplay);
  });

  it("moves the host role on when the host stays away", async () => {
    const { code, clients } = await seatPlayers(2);
    clients[0].socket.close(1000);
    await waitFor(() => !seatOf(clients[1], clients[0].userId).connected);
    await passTime(code, 20_000);
    expect(clients[1].room?.hostUserId).toBe(clients[0].userId);
    await passTime(code, 15_000);
    await waitFor(() => clients[1].room?.hostUserId === clients[1].userId);
    await passTime(code, 300_000);
    await waitFor(() => clients[1].room?.players.length === 1);
  });

  it("drops connections that stopped sending heartbeats", async () => {
    const { code, clients } = await started(2);
    const quiet = clients[0];
    await runInDurableObject(roomStub(code), (_: Room, state) => {
      for (const socket of state.getWebSockets(quiet.userId)) {
        socket.serializeAttachment({ ...(socket.deserializeAttachment() as object), connectedAt: Date.now() - 200_000 });
      }
    });
    await passTime(code, 1);
    expect((await waitFor(() => quiet.closed)).code).toBe(4408);
    await waitFor(() => !seatOf(clients[1], quiet.userId).connected);
  });
});

describe("empty rooms", () => {
  it("pause, leave the lobby, then disappear", async () => {
    const viewer = await connect("/api/lobby/ws", "splendor.v1");
    const { code, sessions, clients } = await started(2, { turnSeconds: 60 });
    await waitFor(() => viewer.rooms?.some((room) => room.code === code && room.status === "playing"));
    for (const client of clients) client.socket.close(1000);
    await waitFor(async () => (await storedRoom(code))?.emptySince);
    await passTime(code, 200_000);
    await waitFor(() => !viewer.rooms?.some((room) => room.code === code));
    expect((await storedRoom(code))?.game?.stateVersion).toBe(0);

    // Coming back continues the game, with a fresh clock.
    const back = await joinRoom(sessions[0], code, "resume");
    await waitFor(() => back.game);
    await waitFor(() => viewer.rooms?.some((room) => room.code === code));
    back.socket.close(1000);
    await waitFor(async () => (await storedRoom(code))?.emptySince);
    await passTime(code, 1_900_000);
    expect(await storedRoom(code)).toBeNull();
    const late = await joinRoom(sessions[0], code, "resume");
    expect((await waitFor(() => late.closed)).code).toBe(4404);
  });

  it("are deleted at once when the last human leaves", async () => {
    const ann = await signIn("Ann");
    const code = await createRoom(ann);
    const client = await joinRoom(ann, code);
    client.send({ type: "addBot", difficulty: "easy" });
    await waitFor(() => client.room?.players.length === 2);
    client.send({ type: "leave" });
    await waitFor(() => client.closed);
    await waitFor(async () => (await storedRoom(code)) === null);
    await runInDurableObject(roomStub(code), async (_: Room, state) => {
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});

describe("bots", () => {
  const withBots = async (...difficulties: Array<"easy" | "medium" | "hard" | "expert">) => {
    const table = await seatPlayers(1);
    for (const difficulty of difficulties) table.clients[0].send({ type: "addBot", difficulty });
    await waitFor(() => table.clients[0].room?.players.length === difficulties.length + 1);
    table.clients[0].send({ type: "start" });
    await waitFor(() => table.clients[0].game);
    return { code: table.code, human: table.clients[0] };
  };
  const isHumansTurn = (human: TestClient) =>
    human.game!.players[human.game!.currentPlayer].userId === human.userId;

  it("move one at a time, after a pause", async () => {
    const { code, human } = await withBots("easy", "medium", "hard");
    if (isHumansTurn(human)) await human.act(TAKE);
    const before = (await waitFor(() => human.game))!.stateVersion;
    await passTime(code, 5_000);
    await waitFor(() => human.game!.stateVersion > before);
    expect(human.game!.stateVersion).toBe(before + 1);
  });

  it.each([
    ["throws", () => { throw new Error("boom"); }],
    ["cheats", () => ({ type: "take_gems", gems: { ruby: 9 } }) as const],
    ["returns junk", () => undefined as never],
  ])("still make a legal move when the agent %s", async (_name, pickAction) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { code, human } = await withBots("expert");
    await setAgent(code, "expert", { pickAction });
    if (isHumansTurn(human)) await human.act(TAKE);
    const before = human.game!.stateVersion;
    await passTime(code, 5_000);
    await waitFor(() => human.game!.stateVersion > before);
    expect(isHumansTurn(human)).toBe(true);
  });

  it("always find a legal move, even with no agents", async () => {
    const { code, human } = await withBots("easy");
    const room = await storedRoom(code);
    const action = bots.chooseBotAction([], room!.game!, 0);
    expect(action.type).toBe("take_gems");
    expect(human.closed).toBeNull();
  });

  it("use a cheaper agent after running out of time twice", async () => {
    const { code, human } = await withBots("expert");
    let calls = 0;
    await setAgent(code, "expert", {
      pickAction: () => {
        calls += 1;
        return PASS;
      },
    });
    await runInDurableObject(roomStub(code), (instance: Room) => {
      // What the runtime does after a move was stopped for using too much CPU.
      const alarm = instance.alarm.bind(instance);
      instance.alarm = () => alarm({ isRetry: true, retryCount: 1, scheduledTime: Date.now() });
    });
    for (let turn = 0; turn < 3; turn += 1) {
      if (isHumansTurn(human)) await human.act(PASS);
      const before = human.game!.stateVersion;
      await passTime(code, 5_000);
      await waitFor(() => human.game!.stateVersion > before);
    }
    expect(calls).toBe(0);
    const bot = (await storedRoom(code))!.seats.find((seat) => seat.bot)!;
    expect(bot.strikes).toBe(3);
  });

  // Deployed Workers freeze the clock while code runs, so a search that stops
  // "after 500 ms" would never stop. wrangler dev does not show this.
  it.each(["easy", "medium", "hard", "expert"] as const)(
    "%s decides without relying on the clock",
    async (difficulty) => {
      for (const count of [2, 3, 4]) {
        const agent = await bots.loadBotAgent(difficulty, count, DEFAULT_CONFIG.expertIterations);
        const state = createInitialGameState(
          Array.from({ length: count }, (_, i) => ({ userId: `p${i}`, name: `P${i}` }))
        );
        const now = Date.now();
        let reads = 0;
        const frozen = (value: number) => () => {
          reads += 1;
          if (reads > 1_000_000) throw new Error("waits for a clock that never moves");
          return value;
        };
        vi.spyOn(Date, "now").mockImplementation(frozen(now));
        vi.spyOn(performance, "now").mockImplementation(frozen(0));
        const action = agent.pickAction(state, 0);
        vi.restoreAllMocks();
        expect(applyGameAction(state, "p0", action).error).toBeUndefined();
      }
    }
  );

  it("play a whole four-player game with few storage writes", async () => {
    const { code, human } = await withBots("medium", "medium", "medium");
    const writes = await runInDurableObject(roomStub(code), async (instance: Room, state) => {
      const { storage } = state;
      let count = 0;
      const counted = new Proxy(storage, {
        get(target, key) {
          if (key === "setAlarm" || key === "deleteAlarm") {
            return (at: number) => {
              count += 1;
              return key === "setAlarm" ? target.setAlarm(at) : target.deleteAlarm();
            };
          }
          if (key === "kv") {
            return { put: (name: string, value: unknown) => { count += 1; target.kv.put(name, value); } };
          }
          const value = Reflect.get(target, key) as unknown;
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const internals = instance as unknown as { ctx: DurableObjectState; room: StoredRoom };
      const original = internals.ctx;
      internals.ctx = new Proxy(original, {
        get(target, key) {
          if (key === "storage") return counted;
          const value = Reflect.get(target, key) as unknown;
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const seat = internals.room.seats.find((candidate) => !candidate.bot)!;
      seat.autoplay = true; // four bots, but with somebody watching
      for (let i = 0; i < 2_000 && internals.room.status === "playing"; i += 1) {
        internals.room.botMoveAt = Date.now() - 1;
        await clearFiredAlarm(storage);
        await instance.alarm();
      }
      internals.ctx = original;
      return count;
    });
    await waitFor(() => human.room?.status === "finished");
    const turns = human.game!.stateVersion;
    console.info(`${turns} turns, ${writes} writes`);
    expect(writes / turns).toBeLessThan(2.2);
  });
});

/** A fired alarm is gone by the time its handler runs. */
const clearFiredAlarm = (storage: DurableObjectStorage) => storage.deleteAlarm();
