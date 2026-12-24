// Helpers for end-to-end tests against a real `wrangler dev`.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const GEMS = ["diamond", "sapphire", "emerald", "ruby", "onyx"];

export const assert = (condition, message) => {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const waitFor = async (check, what, timeout = 30_000) => {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${typeof what === "function" ? what() : what}`);
    }
    await sleep(10);
  }
};

/** A running server, wherever it is. */
export class Server {
  constructor(url) {
    this.url = url.replace(/\/+$/, "");
  }

  socket(path, protocols) {
    return new WebSocket(this.url.replace(/^http/, "ws") + path, protocols);
  }

  async post(path, body, token) {
    const response = await fetch(this.url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert(response.ok, `POST ${path}: ${response.status} ${JSON.stringify(data)}`);
    return data;
  }
}

/** A local Worker with its own port and its own storage directory. */
export class LocalWorker extends Server {
  constructor(port, tuning = {}) {
    super(`http://localhost:${port}`);
    this.port = port;
    this.tuning = { messageBurst: 1000, messageRate: 1000, botDelayMin: 20, botDelayMax: 60, ...tuning };
    this.storage = mkdtempSync(join(tmpdir(), "splendor-e2e-"));
    this.output = "";
  }

  async start() {
    assert(existsSync(join(ROOT, "dist/index.html")), "dist is missing; run `npm run build` first");
    const args = [
      join(ROOT, "node_modules/wrangler/bin/wrangler.js"), "dev",
      "--port", String(this.port), "--inspector-port", String(this.port + 1),
      "--persist-to", this.storage,
      "--var", `TUNING:${JSON.stringify(this.tuning)}`,
    ];
    this.process = spawn(process.execPath, args, {
      cwd: ROOT,
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
      // Its own process group, so workerd dies with it.
      detached: true,
    });
    for (const stream of [this.process.stdout, this.process.stderr]) {
      stream.on("data", (chunk) => { this.output += chunk; });
    }
    await waitFor(async () => {
      if (this.process.exitCode !== null) throw new Error(`wrangler dev exited:\n${this.output}`);
      const response = await fetch(`${this.url}/api/health`).catch(() => null);
      return response?.ok;
    }, `wrangler dev on port ${this.port}`, 90_000);
  }

  /** SIGKILL: no chance to save anything on the way out. */
  async kill() {
    const { process: child } = this;
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    process.kill(-child.pid, "SIGKILL");
    await exited;
  }

  async dispose() {
    await this.kill();
    rmSync(this.storage, { recursive: true, force: true });
  }
}

/** One player speaking the raw protocol. */
export class Player {
  static async create(server, name) {
    const session = await server.post("/api/session", { name });
    return new Player(server, session);
  }

  constructor(server, session) {
    this.server = server;
    this.session = session;
    this.id = session.user.id;
    this.errors = [];
    this.actions = 0;
    this.moves = 0;
  }

  createRoom(settings = {}) {
    return this.server
      .post("/api/rooms", { settings: { visibility: "public", maxPlayers: 4, turnSeconds: 0, ...settings } }, this.session.token)
      .then(({ code }) => code);
  }

  async connect(code, intent = "join") {
    this.closed = null;
    this.room = null;
    this.game = null;
    const socket = this.server.socket(`/api/rooms/${code}/ws?intent=${intent}`, [
      "splendor.v1",
      `auth.${this.session.token}`,
    ]);
    this.socket = socket;
    socket.onmessage = ({ data }) => {
      if (socket !== this.socket) return;
      const message = JSON.parse(data);
      if (message.type === "sync") {
        this.room = message.room;
        if (message.game !== undefined) this.checkGame(message.game);
      } else if (message.type === "error" || message.ok === false) {
        this.errors.push(message.message);
      }
    };
    socket.onclose = ({ code: closeCode, reason }) => {
      if (socket === this.socket) this.closed = { code: closeCode, reason };
    };
    await waitFor(() => this.room || this.closed, "the first sync");
  }

  checkGame(game) {
    if (game) {
      assert(!("cards" in game), "deck contents must never be sent");
      for (const player of game.players) {
        for (const card of player.reservedCards) {
          assert(!card.faceDown || card.hidden || player.userId === this.id, "opponent's blind reserve leaked");
        }
      }
      assert(!this.game || game.stateVersion >= this.game.stateVersion, "game went back in time");
    }
    this.game = game;
  }

  send(message) {
    this.socket.send(JSON.stringify(message));
  }

  seat(userId = this.id) {
    return this.room.players.find((player) => player.userId === userId);
  }

  isMyTurn() {
    const { game } = this;
    return Boolean(game && !game.isGameOver && game.players[game.currentPlayer].userId === this.id);
  }

  /** Makes one legal move for the state it currently sees. */
  move() {
    this.actions += 1;
    this.moves += 1;
    this.send({
      type: "action",
      id: `${this.actions}`,
      version: this.game.stateVersion,
      action: chooseMove(this.game, this.id),
    });
  }

  /** Plays every turn until `until` says stop or the game ends. */
  async play(until = () => false, pause = 0) {
    let played = -1;
    await waitFor(() => {
      if (this.errors.length > 0) throw new Error(`Server refused: ${this.errors.join("; ")}`);
      if (this.closed) throw new Error(`Disconnected: ${JSON.stringify(this.closed)}`);
      if (until() || this.game?.isGameOver) return true;
      if (this.isMyTurn() && this.game.stateVersion > played) {
        played = this.game.stateVersion;
        setTimeout(() => this.move(), pause);
      }
      return false;
    }, () => `the game to finish (at version ${this.game?.stateVersion})`, 90_000);
  }
}

/** Buys the most valuable affordable card, else collects for the cheapest one. */
export const chooseMove = (game, userId) => {
  if (game.pendingNobleSelectionPlayerId) return { type: "select_noble", nobleIndex: 0 };
  const me = game.players.find((player) => player.userId === userId);
  const missing = (card) =>
    GEMS.map((gem) => {
      const bonus = me.purchasedCards.filter((owned) => owned.gem === gem).length;
      return [gem, Math.max(0, (card.cost[gem] ?? 0) - bonus - me.gems[gem])];
    });
  const shortfall = (card) => missing(card).reduce((sum, [, count]) => sum + count, 0);

  const options = [
    ...me.reservedCards.map((card, cardIndex) => ({ card, action: { type: "purchase_reserved_card", cardIndex } })),
    ...[1, 2, 3].flatMap((level) =>
      game.visibleCards[`level${level}`].map((card, cardIndex) => ({ card, action: { type: "purchase_card", level, cardIndex } }))
    ),
  ];
  const affordable = options
    .filter(({ card }) => shortfall(card) <= me.gems.gold)
    .sort((a, b) => b.card.points - a.card.points);
  if (affordable.length > 0) return affordable[0].action;

  const goal = options.sort((a, b) => shortfall(a.card) - shortfall(b.card))[0].card;
  const needed = Object.fromEntries(missing(goal));
  const gems = GEMS.filter((gem) => game.gems[gem] > 0)
    .sort((a, b) => needed[b] - needed[a])
    .slice(0, 3);
  // Nothing useful in the bank: get gold instead of waiting forever.
  if (!gems.some((gem) => needed[gem] > 0) && me.reservedCards.length < 3) {
    const level = [1, 2, 3].find((candidate) => game.deckCounts[`level${candidate}`] > 0);
    const total = Object.values(me.gems).reduce((sum, count) => sum + count, 0);
    if (level && total < 10) return { type: "reserve_deck", level };
  }
  if (gems.length === 0) return { type: "end_turn" };

  const after = { ...me.gems };
  for (const gem of gems) after[gem] += 1;
  const discard = {};
  while (Object.values(after).reduce((sum, count) => sum + count, 0) > 10) {
    // What the goal does not need goes first; unneeded piles before all else.
    const surplus = (gem) => after[gem] - me.gems[gem] - needed[gem] + (needed[gem] > 0 ? 0 : after[gem]);
    const [worst] = GEMS.filter((gem) => after[gem] > 0).sort((a, b) => surplus(b) - surplus(a));
    after[worst] -= 1;
    discard[worst] = (discard[worst] ?? 0) + 1;
  }
  return {
    type: "take_gems",
    gems: Object.fromEntries(gems.map((gem) => [gem, 1])),
    ...(Object.keys(discard).length > 0 ? { discard } : {}),
  };
};

/** Seats humans (host first) and bots, then starts. */
export const startTable = async (server, humanCount, bots = [], settings = {}) => {
  const players = [];
  for (let i = 0; i < humanCount; i += 1) players.push(await Player.create(server, `Player ${i + 1}`));
  const [host] = players;
  const code = await host.createRoom({ maxPlayers: humanCount + bots.length, ...settings });
  for (const player of players) await player.connect(code);
  for (const difficulty of bots) host.send({ type: "addBot", difficulty });
  await waitFor(() => host.room.players.length === humanCount + bots.length, "a full table");
  host.send({ type: "start" });
  await waitFor(() => players.every((player) => player.game), "the game to start");
  return { code, players, host };
};

export const checkFinished = async (players) => {
  await waitFor(() => players.every((player) => player.room.status === "finished"), "everyone to see the end");
  const [first] = players;
  assert(first.game.winners.length > 0, "there is a winner");
  const points = (seat) =>
    [...seat.purchasedCards, ...seat.nobles].reduce((sum, item) => sum + item.points, 0);
  assert(points(first.game.players[first.game.winner]) >= 15, "the winner has 15 points");
  for (const player of players) {
    assert(player.game.stateVersion === first.game.stateVersion, "everyone agrees on the final state");
  }
};

/** Runs named checks against one server and reports each. */
export const runSuite = async (name, server, checks) => {
  const startedAt = Date.now();
  try {
    await server.start();
    for (const [title, check] of Object.entries(checks)) {
      const from = Date.now();
      await check();
      console.log(`ok   ${name}: ${title} (${((Date.now() - from) / 1000).toFixed(1)}s)`);
    }
    console.log(`PASS ${name} (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`);
  } catch (error) {
    console.error(`FAIL ${name}:`, error);
    console.error(server.output.split("\n").slice(-25).join("\n"));
    process.exitCode = 1;
  } finally {
    await server.dispose();
  }
};
