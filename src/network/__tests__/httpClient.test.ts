import { afterEach, describe, expect, it, vi } from "vitest";
import { parseApiResponse } from "../httpClient";
import { getApiUrl, getSocketUrl } from "../runtimeConfig";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("server addresses", () => {
  it("are same-origin by default", () => {
    vi.stubGlobal("window", { location: { href: "https://game.example/r/ABC123" } });
    expect(getApiUrl("/api/session")).toBe("/api/session");
    expect(getSocketUrl("/api/lobby/ws")).toBe("wss://game.example/api/lobby/ws");
  });

  it("follow VITE_API_BASE_URL", () => {
    vi.stubGlobal("window", { location: { href: "http://localhost:5173/" } });
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example/");
    expect(getApiUrl("/api/session")).toBe("https://api.example/api/session");
    expect(getSocketUrl("/api/rooms/A/ws?intent=join")).toBe("wss://api.example/api/rooms/A/ws?intent=join");
  });
});

describe("parseApiResponse", () => {
  it("returns the body", async () => {
    await expect(parseApiResponse(Response.json({ ok: true }))).resolves.toEqual({ ok: true });
  });

  it("passes on the server's message and status", async () => {
    await expect(
      parseApiResponse(Response.json({ message: "Slow down." }, { status: 429 }))
    ).rejects.toMatchObject({ message: "Slow down.", status: 429 });
  });

  it.each([
    new Response("<html>Bad gateway</html>", { status: 502 }),
    new Response("<html>index</html>", { status: 200 }),
  ])("hides anything that is not our API", async (response) => {
    await expect(parseApiResponse(response)).rejects.toThrow("not responding");
  });
});
