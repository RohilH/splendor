import { afterEach, describe, expect, it } from "vitest";
import type WebSocket from "ws";
import type { ServerToClientMessage } from "../../../shared/protocol/wsMessages";
import { RoomManager } from "../roomManager";

const createMockSocket = (messages: ServerToClientMessage[]): WebSocket =>
  ({
    readyState: 1,
    send: (payload: string) => {
      messages.push(JSON.parse(payload) as ServerToClientMessage);
    },
  }) as unknown as WebSocket;

describe("room manager cleanup", () => {
  const managers: RoomManager[] = [];

  afterEach(() => {
    managers.forEach((manager) => manager.dispose());
    managers.splice(0, managers.length);
  });

  it("deletes idle empty rooms after TTL", () => {
    const manager = new RoomManager({
      cleanupIntervalMs: 60_000,
      idleRoomTtlMs: 1_000,
      reconnectGraceMs: 5_000,
    });
    managers.push(manager);

    const outboundMessages: ServerToClientMessage[] = [];
    const socket = createMockSocket(outboundMessages);
    const user = { id: "user-1", username: "PlayerOne" };

    manager.addConnection(user.id, socket);
    manager.createRoom(user);

    const roomMessage = outboundMessages.find(
      (message) => message.type === "room:update" && Boolean(message.room)
    ) as Extract<ServerToClientMessage, { type: "room:update" }> | undefined;
    expect(roomMessage?.room).toBeTruthy();
    const roomCode = roomMessage!.room!.code;

    manager.removeConnection(user.id, socket);
    manager.runCleanup(1_000);
    expect(manager.hasRoom(roomCode)).toBe(true);

    manager.runCleanup(2_001);
    expect(manager.hasRoom(roomCode)).toBe(false);
  });

  it("keeps active games during reconnect grace, then cleans them up", () => {
    const manager = new RoomManager({
      cleanupIntervalMs: 60_000,
      idleRoomTtlMs: 1_000,
      reconnectGraceMs: 5_000,
    });
    managers.push(manager);

    const outboundMessages: ServerToClientMessage[] = [];
    const socketA = createMockSocket(outboundMessages);
    const socketB = createMockSocket(outboundMessages);
    const userA = { id: "user-a", username: "PlayerA" };
    const userB = { id: "user-b", username: "PlayerB" };

    manager.addConnection(userA.id, socketA);
    manager.addConnection(userB.id, socketB);
    manager.createRoom(userA);

    const roomMessage = outboundMessages.find(
      (message) => message.type === "room:update" && Boolean(message.room)
    ) as Extract<ServerToClientMessage, { type: "room:update" }> | undefined;
    expect(roomMessage?.room).toBeTruthy();
    const roomCode = roomMessage!.room!.code;

    manager.joinRoom(userB, roomCode);
    manager.startGame(userA);

    manager.removeConnection(userA.id, socketA);
    manager.removeConnection(userB.id, socketB);

    manager.runCleanup(5_000);
    expect(manager.hasRoom(roomCode)).toBe(true);

    manager.runCleanup(10_001);
    expect(manager.hasRoom(roomCode)).toBe(false);
  });

  it("does not let the host restart a live game or leak face-down reserves", () => {
    const manager = new RoomManager({ cleanupIntervalMs: 60_000 });
    managers.push(manager);
    const messagesA: ServerToClientMessage[] = [];
    const messagesB: ServerToClientMessage[] = [];
    const userA = { id: "user-a", username: "PlayerA" };
    const userB = { id: "user-b", username: "PlayerB" };
    manager.addConnection(userA.id, createMockSocket(messagesA));
    manager.addConnection(userB.id, createMockSocket(messagesB));
    manager.createRoom(userA);
    const created = messagesA.find(
      (message) => message.type === "room:update" && Boolean(message.room)
    ) as Extract<ServerToClientMessage, { type: "room:update" }>;
    manager.joinRoom(userB, created.room!.code);
    manager.startGame(userA);
    manager.handleGameAction(userA, { type: "reserve_deck", level: 3 });

    const latestGame = (messages: ServerToClientMessage[]) =>
      messages.filter((message) => message.type === "game:state").pop() as Extract<
        ServerToClientMessage,
        { type: "game:state" }
      >;
    expect(latestGame(messagesA).gameState.players[0].reservedCards[0].hidden).toBeUndefined();
    expect(latestGame(messagesB).gameState.players[0].reservedCards[0].hidden).toBe(true);

    const statesBefore = messagesB.filter((message) => message.type === "game:state").length;
    manager.startGame(userA);
    expect(messagesA[messagesA.length - 1]).toMatchObject({ type: "error" });
    expect(messagesB.filter((message) => message.type === "game:state")).toHaveLength(statesBefore);
  });
});
