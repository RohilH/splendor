import { describe, expect, it } from "vitest";
import worker from "../index";
import { createToken, verifyToken } from "../session";
import { connect, createRoom, ORIGIN, post, request, SETTINGS, signIn, testEnv, waitFor } from "./helpers";

const SECRET = testEnv.SESSION_SECRET!;

describe("configuration", () => {
  it("reports healthy when the secret is set", async () => {
    const response = await request("/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it.each([undefined, "too-short"])("fails closed with SESSION_SECRET=%s", async (secret) => {
    const env = { ...testEnv, SESSION_SECRET: secret };
    const call = (path: string, init?: RequestInit) =>
      worker.fetch(new Request(ORIGIN + path, init) as never, env);

    const health = await call("/api/health");
    expect(health.status).toBe(503);
    expect(await health.text()).toContain("wrangler secret put SESSION_SECRET");

    const session = await call("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Ann" }),
    });
    expect(session.status).toBe(503);
  });
});

describe("sessions", () => {
  it("cleans names and signs a session", async () => {
    const { user, token } = await signIn("  Ann\u202e\u0000   Lee\u200b ");
    expect(user.username).toBe("Ann Lee");
    expect(await verifyToken(token, SECRET, Date.now())).toEqual(user);
  });

  it("keeps the id when an existing session changes its name", async () => {
    const first = await signIn("Ann");
    const response = await post("/api/session", { name: "Bea", token: first.token });
    const second = (await response.json()) as typeof first;
    expect(second.user).toEqual({ id: first.user.id, username: "Bea" });
  });

  it.each([{}, { name: 7 }, { name: "   " }, { name: "\u200b" }, { name: "x".repeat(500) }, [], "nope"])(
    "rejects a bad body: %j",
    async (body) => {
      expect((await post("/api/session", body)).status).toBe(400);
    }
  );

  it("rejects oversized and non-JSON bodies", async () => {
    expect((await post("/api/session", { name: "a", pad: "x".repeat(9000) })).status).toBe(413);
    const text = await request("/api/session", { method: "POST", body: "name=a" });
    expect(text.status).toBe(415);
  });

  it("rejects tampered, foreign and expired tokens", async () => {
    const { token } = await signIn("Ann");
    const [payload, signature] = token.split(".");
    const forged = btoa(JSON.stringify({ i: "someone", n: "Eve", e: Date.now() + 1e9 }));
    expect(await verifyToken(`${forged}.${signature}`, SECRET, Date.now())).toBeNull();
    expect(await verifyToken(payload, SECRET, Date.now())).toBeNull();
    expect(await verifyToken(token, "another-secret-another-secret-another", Date.now())).toBeNull();
    const old = await createToken({ id: "a", username: "Ann" }, SECRET, Date.now() - 31 * 86_400_000);
    expect(await verifyToken(old.token, SECRET, Date.now())).toBeNull();
  });
});

describe("origins", () => {
  it("rejects other sites, over HTTP and WebSocket", async () => {
    const response = await post("/api/session", { name: "Ann" }, { Origin: "https://evil.example" });
    expect(response.status).toBe(403);
    await expect(
      connect("/api/lobby/ws", "splendor.v1", { origin: "https://evil.example" })
    ).rejects.toThrow("403");
  });

  it("answers CORS for an allowed frontend", async () => {
    const headers = { Origin: "https://friend.example" };
    const preflight = await request("/api/session", { method: "OPTIONS", headers });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("https://friend.example");
    const response = await post("/api/session", { name: "Ann" }, headers);
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://friend.example");
  });
});

describe("creating rooms", () => {
  it("needs a session and valid settings", async () => {
    expect((await post("/api/rooms", { settings: SETTINGS })).status).toBe(401);
    const { token } = await signIn("Ann");
    for (const settings of [undefined, { ...SETTINGS, maxPlayers: 9 }, { ...SETTINGS, turnSeconds: 1 }, { ...SETTINGS, visibility: "x" }]) {
      const response = await post("/api/rooms", { settings }, { Authorization: `Bearer ${token}` });
      expect(response.status).toBe(400);
    }
  });

  it("caps open rooms per visitor", async () => {
    const { token } = await signIn("Ann");
    const statuses: number[] = [];
    for (let i = 0; i < 13; i += 1) {
      const response = await post(
        "/api/rooms",
        { settings: SETTINGS },
        { Authorization: `Bearer ${token}` },
        "10.9.9.9"
      );
      statuses.push(response.status);
    }
    expect(statuses.filter((status) => status === 201)).toHaveLength(12);
    expect(statuses[12]).toBe(429);
  });

  it("rate limits per visitor, counting an IPv6 /64 as one", async () => {
    const statuses = new Set<number>();
    for (let i = 0; i < 70; i += 1) {
      statuses.add((await post("/api/session", { name: "Ann" }, {}, `2001:db8:1:2::${i.toString(16)}`)).status);
    }
    expect(statuses).toContain(429);
  });
});

describe("lobby", () => {
  it("pushes public rooms live and never private ones", async () => {
    const viewer = await connect("/api/lobby/ws", "splendor.v1");
    await waitFor(() => viewer.rooms);
    const ann = await signIn("Ann");
    const secret = await createRoom(ann, { visibility: "private" });
    const open = await createRoom(ann, { maxPlayers: 3, turnSeconds: 60 });
    const row = await waitFor(() => viewer.rooms?.find((room) => room.code === open));
    expect(row).toMatchObject({ hostName: "Ann", playerCount: 1, maxPlayers: 3, turnSeconds: 60, status: "waiting" });
    expect(viewer.raw.join()).not.toContain(secret);
    expect(viewer.raw.join()).not.toContain(ann.user.id);
  });

  it("answers heartbeats and drops chatty viewers", async () => {
    const viewer = await connect("/api/lobby/ws", "splendor.v1");
    viewer.send("ping");
    await waitFor(() => viewer.raw.includes("pong"));
    viewer.send("hello");
    expect((await waitFor(() => viewer.closed)).code).toBe(1008);
  });
});
