import { describe, expect, it } from "vitest";
import {
  activeClient,
  connect,
  createRoom,
  joinRoom,
  seatPlayers,
  SETTINGS,
  signIn,
  startGame,
  waitFor,
} from "./helpers";

const take = (...gems: string[]) =>
  ({ type: "take_gems", gems: Object.fromEntries(gems.map((gem) => [gem, 1])) }) as const;

describe("joining", () => {
  it("refuses unknown rooms, bad codes and bad tokens with a readable reason", async () => {
    const ann = await signIn("Ann");
    for (const code of ["ZZZZZZ", "nope"]) {
      const client = await joinRoom(ann, code);
      expect(await waitFor(() => client.closed)).toEqual({
        code: 4404,
        reason: "That room does not exist or has expired.",
      });
    }
    const code = await createRoom(ann);
    for (const protocols of ["splendor.v1", "splendor.v1, auth.abc.def"]) {
      const client = await connect(`/api/rooms/${code}/ws`, protocols);
      expect((await waitFor(() => client.closed)).code).toBe(4401);
    }
  });

  it("refuses a full room and accepts lowercase codes", async () => {
    const { code } = await seatPlayers(1, { maxPlayers: 2 });
    const bea = await joinRoom(await signIn("Bea"), code.toLowerCase());
    await waitFor(() => bea.room?.players.length === 2);
    const cat = await joinRoom(await signIn("Cat"), code);
    expect(await waitFor(() => cat.closed)).toEqual({ code: 4403, reason: "That room is full." });
  });

  it("refuses strangers once the game has started", async () => {
    const { code, clients } = await seatPlayers(2);
    await startGame(clients);
    const cat = await joinRoom(await signIn("Cat"), code);
    expect((await waitFor(() => cat.closed)).reason).toContain("already started");
  });

  it("keeps several tabs of one player in sync, up to a limit", async () => {
    const { code, sessions, clients } = await seatPlayers(2);
    await startGame(clients);
    const tab = await joinRoom(sessions[0], code, "resume");
    await waitFor(() => tab.game);
    const active = activeClient(clients);
    await active.act(take("ruby", "onyx", "emerald"));
    for (const client of [...clients, tab]) await waitFor(() => client.game?.stateVersion === 1);
    clients[0].socket.close(1000);
    for (let i = 0; i < 6; i += 1) {
      const another = await joinRoom(sessions[0], code);
      await waitFor(() => another.game);
    }
    expect((await waitFor(() => tab.closed)).code).toBe(4409);
    expect(clients[1].room?.players.every((player) => player.connected)).toBe(true);
  });
});

describe("the waiting room", () => {
  it("lets only the host change settings, bots and seats", async () => {
    const { clients } = await seatPlayers(2);
    const [host, guest] = clients;
    const denied = "Only the host can do that.";
    expect(await guest.nextError(() => guest.send({ type: "settings", settings: SETTINGS }))).toBe(denied);
    expect(await guest.nextError(() => guest.send({ type: "addBot", difficulty: "easy" }))).toBe(denied);
    expect(await guest.nextError(() => guest.send({ type: "removePlayer", userId: host.userId }))).toBe(denied);
    expect(await guest.nextError(() => guest.send({ type: "start" }))).toBe(denied);

    host.send({ type: "settings", settings: { visibility: "private", maxPlayers: 3, turnSeconds: 120 } });
    await waitFor(() => guest.room?.settings.maxPlayers === 3);
    expect(guest.room?.settings).toEqual({ visibility: "private", maxPlayers: 3, turnSeconds: 120 });
  });

  it("gives every bot its own difficulty", async () => {
    const { clients } = await seatPlayers(2);
    const [host, guest] = clients;
    host.send({ type: "addBot", difficulty: "easy" });
    host.send({ type: "addBot", difficulty: "expert" });
    await waitFor(() => host.room?.players.length === 4);
    const bots = () => host.room!.players.filter((player) => player.bot);
    expect(bots().map((bot) => bot.bot)).toEqual(["easy", "expert"]);

    const [first] = bots();
    expect(
      await guest.nextError(() => guest.send({ type: "setBot", userId: first.userId, difficulty: "hard" }))
    ).toBe("Only the host can do that.");
    host.send({ type: "setBot", userId: first.userId, difficulty: "hard" });
    await waitFor(() => bots()[0].bot === "hard");
    expect(bots()[1].bot).toBe("expert");
    expect(
      await host.nextError(() => host.send({ type: "setBot", userId: guest.userId, difficulty: "hard" }))
    ).toBe("That seat is not a bot.");

    expect(await host.nextError(() => host.send({ type: "addBot", difficulty: "easy" }))).toBe("The room is full.");
    expect(
      await host.nextError(() => host.send({ type: "settings", settings: { ...SETTINGS, maxPlayers: 2 } }))
    ).toContain("already 4 players");
    host.send({ type: "removePlayer", userId: first.userId });
    await waitFor(() => host.room?.players.length === 3);
  });

  it("removes a player for good", async () => {
    const { code, sessions, clients } = await seatPlayers(2);
    clients[0].send({ type: "removePlayer", userId: clients[1].userId });
    expect((await waitFor(() => clients[1].closed)).code).toBe(4403);
    const again = await joinRoom(sessions[1], code);
    expect((await waitFor(() => again.closed)).reason).toContain("removed you");
  });

  it("hands over the host role when the host leaves", async () => {
    const { clients } = await seatPlayers(3);
    clients[0].send({ type: "leave" });
    expect((await waitFor(() => clients[0].closed)).code).toBe(4000);
    await waitFor(() => clients[1].room?.players.length === 2);
    expect(clients[1].room?.hostUserId).toBe(clients[1].userId);
  });
});

describe("untrusted messages", () => {
  it.each([
    "",
    "nonsense",
    "[]",
    "null",
    '{"type":"launch"}',
    '{"type":"addBot","difficulty":"godlike"}',
    '{"type":"settings","settings":{"visibility":"public","maxPlayers":40,"turnSeconds":0}}',
    '{"type":"action","id":"a","version":0,"action":{"type":"take_gems","gems":{"__proto__":1,"ruby":-3}}}',
    '{"type":"action","id":"a","version":0,"action":{"type":"purchase_card","level":"1","cardIndex":0}}',
    '{"type":"action","id":"a b","version":0,"action":{"type":"end_turn"}}',
  ])("answers %j with an error and carries on", async (raw) => {
    const { clients } = await seatPlayers(1);
    expect(await clients[0].nextError(() => clients[0].send(raw))).toBe("That request was not understood.");
    clients[0].send({ type: "addBot", difficulty: "easy" });
    await waitFor(() => clients[0].room?.players.length === 2);
  });

  it("closes on oversized messages and floods", async () => {
    const { clients } = await seatPlayers(2);
    clients[0].send("x".repeat(3000));
    expect((await waitFor(() => clients[0].closed)).code).toBe(1009);
    for (let i = 0; i < 60; i += 1) clients[1].send("spam");
    expect((await waitFor(() => clients[1].closed)).code).toBe(4429);
  });
});

describe("playing", () => {
  it("enforces turns and rules, and plays a resent action only once", async () => {
    const { clients } = await seatPlayers(2);
    await startGame(clients);
    const active = activeClient(clients);
    const other = clients.find((client) => client !== active)!;

    expect(await other.act(take("ruby"))).toMatchObject({ ok: false, message: "It is not your turn." });
    expect(await active.act(take("gold"))).toMatchObject({ ok: false });
    expect(await active.act(take("ruby", "onyx", "emerald"), { id: "same" })).toMatchObject({ ok: true });
    expect(await active.act(take("ruby", "onyx", "emerald"), { id: "same", version: 0 })).toMatchObject({ ok: true });
    await waitFor(() => other.game?.stateVersion === 1);
    expect(other.game?.gems.ruby).toBe(3);

    // A move aimed at an older table is refused even on your turn.
    expect(await other.act(take("ruby"), { version: 0 })).toMatchObject({
      ok: false,
      message: expect.stringContaining("table changed"),
    });
  });

  it("never sends deck contents or an opponent's blind reserve", async () => {
    const { clients } = await seatPlayers(2);
    await startGame(clients);
    const active = activeClient(clients);
    const other = clients.find((client) => client !== active)!;
    await active.act({ type: "reserve_deck", level: 3 });
    await waitFor(() => active.game?.stateVersion === 1 && other.game?.stateVersion === 1);

    const reserve = (viewer: typeof active) =>
      viewer.game!.players.find((player) => player.userId === active.userId)!.reservedCards[0];
    expect(reserve(active)).toMatchObject({ level: 3, faceDown: true });
    expect(Object.keys(reserve(active).cost).length).toBeGreaterThan(0);
    expect(reserve(other)).toEqual({ level: 3, points: 0, gem: "diamond", cost: {}, faceDown: true, hidden: true });
    expect(other.game?.log.at(-1)).not.toHaveProperty("card");
    for (const text of [...active.raw, ...other.raw]) {
      expect(text).not.toContain('"cards":');
      expect(text).not.toContain("disconnectedAt");
    }
  });

  it("cannot be reset by starting again", async () => {
    const { clients } = await seatPlayers(2);
    await startGame(clients);
    await activeClient(clients).act(take("ruby", "onyx", "emerald"));
    expect(await clients[0].nextError(() => clients[0].send({ type: "start" }))).toContain("already in progress");
    expect(clients[0].game?.stateVersion).toBe(1);
  });

  it("needs two players to start", async () => {
    const { clients } = await seatPlayers(1);
    expect(await clients[0].nextError(() => clients[0].send({ type: "start" }))).toContain("at least two");
  });

  it("shuffles who goes first", async () => {
    const firsts = new Set<boolean>();
    for (let i = 0; i < 20 && firsts.size < 2; i += 1) {
      const { clients } = await seatPlayers(2);
      await startGame(clients);
      firsts.add(activeClient(clients) === clients[0]);
      expect(clients[0].room!.players.map((p) => p.userId)).toEqual(clients[0].game!.players.map((p) => p.userId));
    }
    expect(firsts.size).toBe(2);
  });
});
