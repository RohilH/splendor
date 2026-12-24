import { DurableObject } from "cloudflare:workers";
import type { AiAgent } from "../shared/ai";
import { toPublicGameState } from "../shared/game/engine";
import type { BotDifficulty, RoomSettings } from "../shared/onlineTypes";
import {
  CLOSE,
  MAX_MESSAGE_LENGTH,
  parseRoomMessage,
  PING,
  PONG,
  type RoomClientMessage,
  type RoomServerMessage,
} from "../shared/protocol/messages";
import {
  AUTOPLAY_DIFFICULTY,
  chooseBotAction,
  FALLBACK_DIFFICULTY,
  loadBotAgent,
} from "./bots";
import { loadConfig, type Config } from "./config";
import { getLobby, type Env } from "./env";
import * as logic from "./roomLogic";
import {
  acceptSocket,
  close,
  isOpen,
  lastSeen,
  readContext,
  refuseSocket,
  send,
  socketInfo,
} from "./sockets";

const STORAGE_KEY = "room";

/**
 * One game table. Authoritative: clients only send intentions. The whole room
 * is one stored row, written on every change, so the object can be evicted or
 * restarted at any moment. All waiting is done with alarms.
 */
export class Room extends DurableObject<Env> {
  private readonly config: Config;
  private room: logic.StoredRoom | null;
  private readonly budgets = new WeakMap<WebSocket, { tokens: number; at: number }>();
  /** One agent per bot seat; rebuilt after hibernation. */
  private readonly agents = new Map<string, AiAgent>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.config = loadConfig(env.TUNING);
    this.room = ctx.storage.kv.get<logic.StoredRoom>(STORAGE_KEY) ?? null;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  /** RPC from the Worker. False when the code is already in use. */
  async create(
    code: string,
    host: { id: string; username: string },
    settings: RoomSettings
  ): Promise<boolean> {
    if (this.room) return false;
    this.room = logic.createRoom(code, host, settings, Date.now());
    await this.commit({ game: false });
    return true;
  }

  /** WebSocket upgrades, already authenticated by the Worker. */
  async fetch(request: Request): Promise<Response> {
    const { user, ipKey, intent } = readContext(request);
    const now = Date.now();
    if (!this.room || !user) {
      return refuseSocket(CLOSE.notFound, "That room does not exist or has expired.");
    }
    if (this.ctx.getWebSockets().length >= this.config.maxSocketsPerRoom) {
      return refuseSocket(CLOSE.rateLimited, "Too many connections to this room.");
    }
    try {
      logic.joinRoom(this.room, user, intent, now);
    } catch (error) {
      if (error instanceof logic.RoomError) {
        return refuseSocket(CLOSE.forbidden, error.message);
      }
      throw error;
    }

    const mine = this.ctx.getWebSockets(user.id).filter(isOpen);
    for (const old of mine.slice(0, Math.max(0, mine.length + 1 - this.config.maxSocketsPerUser))) {
      close(old, CLOSE.replaced, "Opened in too many tabs.");
    }

    const { response, socket } = acceptSocket(this.ctx, {
      userId: user.id,
      ipKey,
      connectedAt: now,
    });
    logic.updatePresence(this.room, this.connectedUsers(now), now, this.config);
    this.sendSync(socket, user.id, now, true);
    await this.commit({ game: false, except: socket });
    return response;
  }

  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const userId = socketInfo(socket)?.userId;
    if (!userId || !this.room) {
      close(socket, CLOSE.notFound, "That room does not exist or has expired.");
      return;
    }
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_LENGTH) {
      close(socket, 1009, "Message too large.");
      return;
    }
    const budget = this.spendBudget(socket);
    if (budget !== "ok") {
      if (budget === "abuse") close(socket, CLOSE.rateLimited, "Too many messages.");
      else this.reply(socket, { type: "error", message: "Slow down a little." });
      return;
    }

    const message = parseRoomMessage(raw);
    if (!message) {
      this.reply(socket, { type: "error", message: "That request was not understood." });
      return;
    }
    try {
      await this.handle(socket, userId, message);
    } catch (error) {
      let text = "Something went wrong. Please try again.";
      if (error instanceof logic.RoomError) text = error.message;
      else console.error(`Room ${this.room?.code}: ${message.type} failed`, error);
      this.reply(
        socket,
        message.type === "action"
          ? { type: "result", id: message.id, ok: false, message: text }
          : { type: "error", message: text }
      );
    }
  }

  async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    // Completes the closing handshake; codes below 1000 or reserved are invalid here.
    close(socket, code === 1000 || (code >= 3000 && code < 5000) ? code : 1000, "");
    await this.presenceChanged(socket);
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.presenceChanged(socket);
  }

  async alarm(info?: AlarmInvocationInfo): Promise<void> {
    if (!this.room) return;
    try {
      // A retry means the last attempt died, most likely because a bot ran out
      // of CPU time, so this one uses the cheap agent.
      await this.wake(Boolean(info?.isRetry));
    } catch (error) {
      console.error(`Room ${this.room?.code}: alarm failed`, error);
      await this.ctx.storage.setAlarm(Date.now() + 15_000);
    }
  }

  private async handle(
    socket: WebSocket,
    userId: string,
    message: RoomClientMessage
  ): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    switch (message.type) {
      case "action": {
        const outcome = logic.playAction(room, userId, message, now, this.config);
        this.reply(socket, { type: "result", id: message.id, ok: true });
        if (outcome === "applied") await this.commit({ game: true });
        else this.sendSync(socket, userId, now, true);
        return;
      }
      case "settings":
        logic.updateSettings(room, userId, message.settings);
        break;
      case "addBot":
        logic.addBot(room, userId, message.difficulty);
        break;
      case "setBot":
        logic.setBotDifficulty(room, userId, message.userId, message.difficulty);
        break;
      case "removePlayer":
        logic.removePlayer(room, userId, message.userId);
        this.closeUser(message.userId, CLOSE.forbidden, "The host removed you from this room.");
        break;
      case "start":
        logic.startGame(room, userId, now, this.config);
        this.agents.clear();
        await this.commit({ game: true });
        return;
      case "resume":
        logic.resumeControl(room, userId, now, this.config);
        break;
      case "leave":
        logic.leaveRoom(room, userId, now, this.config);
        this.closeUser(userId, CLOSE.left, "You left the room.");
        if (logic.isAbandoned(room)) {
          await this.destroy();
          return;
        }
        break;
    }
    await this.commit({ game: false });
  }

  /** Handles whatever is due: timeouts, clean-up and at most one bot turn. */
  private async wake(cheapBot: boolean): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    for (const socket of this.ctx.getWebSockets()) {
      if (isOpen(socket) && now - lastSeen(this.ctx, socket) > this.config.socketStale) {
        close(socket, CLOSE.stale, "Connection timed out.");
      }
    }
    const presence = logic.updatePresence(room, this.connectedUsers(now), now, this.config);
    const due = logic.runDueWork(room, now, this.config);
    if (due.destroy) {
      await this.destroy();
      return;
    }
    const moved = due.botMove && (await this.playBotTurn(cheapBot));
    if (this.room !== room) return;
    await this.commit({ game: moved, silent: !moved && !presence && !due.changed });
  }

  /** One turn for the bot (or absent human) whose turn it is. */
  private async playBotTurn(cheap: boolean): Promise<boolean> {
    const room = this.room;
    const seat = room && logic.currentSeat(room);
    if (!room?.game || !seat) return false;
    const { stateVersion, currentPlayer, players } = room.game;

    if (cheap && seat.bot) seat.strikes = (seat.strikes ?? 0) + 1;
    const isTooSlow = (seat.strikes ?? 0) >= logic.MAX_BOT_STRIKES;
    const own: BotDifficulty | null =
      cheap || isTooSlow ? null : (seat.bot ?? AUTOPLAY_DIFFICULTY);
    const agents: AiAgent[] = [];
    for (const difficulty of new Set([own, FALLBACK_DIFFICULTY])) {
      if (!difficulty) continue;
      try {
        agents.push(await this.agentFor(seat.userId, difficulty, players.length));
      } catch (error) {
        console.error(`Could not load the ${difficulty} agent`, error);
      }
    }
    // Loading yields, so somebody else may have moved the game on.
    if (this.room !== room || room.game.stateVersion !== stateVersion) return false;

    const startedAt = Date.now();
    // A turn is one move, plus the choice between nobles it may lead to.
    for (let step = 0; step < 3; step += 1) {
      const action = chooseBotAction(agents, room.game, currentPlayer);
      if (!logic.applyBotAction(room, action, Date.now(), this.config)) break;
      if (!room.game.pendingNobleSelectionPlayerId) break;
    }
    if (own && seat.bot) this.ctx.waitUntil(this.checkBotSpeed(seat, startedAt));
    return true;
  }

  /** Clocks stand still while code runs here, so measure after some I/O. */
  private async checkBotSpeed(seat: logic.Seat, startedAt: number): Promise<void> {
    await this.ctx.storage.sync();
    const elapsed = Date.now() - startedAt;
    if (elapsed > this.config.botMaxMoveMs) {
      console.warn(`A ${seat.bot} bot took ${elapsed} ms to move.`);
      seat.strikes = (seat.strikes ?? 0) + 1; // stored with the next change
    }
  }

  private async agentFor(
    userId: string,
    difficulty: BotDifficulty,
    playerCount: number
  ): Promise<AiAgent> {
    const key = `${userId}:${difficulty}`;
    const known = this.agents.get(key);
    if (known) return known;
    const agent = await loadBotAgent(difficulty, playerCount, this.config.expertIterations);
    this.agents.set(key, agent);
    return agent;
  }

  private async presenceChanged(closed: WebSocket): Promise<void> {
    if (!this.room) return;
    const now = Date.now();
    const connected = this.connectedUsers(now, closed);
    if (logic.updatePresence(this.room, connected, now, this.config)) {
      await this.commit({ game: false });
    }
  }

  /** Store, tell everyone, and schedule the next wake-up. */
  private async commit(options: {
    game: boolean;
    except?: WebSocket;
    silent?: boolean;
  }): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const listing = logic.listingToPublish(room, now, this.config);
    if (!options.silent || listing !== undefined) {
      this.ctx.storage.kv.put(STORAGE_KEY, room);
    }
    if (!options.silent) {
      for (const socket of this.ctx.getWebSockets()) {
        const userId = socketInfo(socket)?.userId;
        if (userId && socket !== options.except && isOpen(socket)) {
          this.sendSync(socket, userId, now, options.game);
        }
      }
    }
    if (listing !== undefined) {
      this.ctx.waitUntil(
        getLobby(this.env)
          .update(room.code, listing)
          .catch((error: unknown) => {
            console.error("Lobby update failed", error);
            room.published = null; // retried on the next change
          })
      );
    }
    await this.scheduleWake(logic.nextWakeAt(room, now, this.config));
  }

  /**
   * Every setAlarm is a billed write, so an earlier alarm is left alone: it
   * fires, finds nothing due and reschedules itself.
   */
  private async scheduleWake(at: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    const isOverdue = current !== null && current < Date.now() - 5_000;
    if (current === null || isOverdue || at < current) {
      await this.ctx.storage.setAlarm(at);
    }
  }

  private async destroy(): Promise<void> {
    const code = this.room?.code;
    this.room = null;
    this.agents.clear();
    for (const socket of this.ctx.getWebSockets()) {
      close(socket, CLOSE.notFound, "This room has closed.");
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (code) await getLobby(this.env).remove(code);
  }

  private connectedUsers(now: number, except?: WebSocket): Set<string> {
    const users = new Set<string>();
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except || !isOpen(socket)) continue;
      if (now - lastSeen(this.ctx, socket) > this.config.socketStale) continue;
      const userId = socketInfo(socket)?.userId;
      if (userId) users.add(userId);
    }
    return users;
  }

  private closeUser(userId: string, code: number, reason: string): void {
    for (const socket of this.ctx.getWebSockets(userId)) close(socket, code, reason);
  }

  private sendSync(socket: WebSocket, userId: string, now: number, game: boolean): void {
    if (!this.room) return;
    this.reply(socket, {
      type: "sync",
      room: logic.toRoomState(this.room, now, this.config),
      // The only place game state leaves the server: redacted per viewer.
      ...(game ? { game: this.room.game && toPublicGameState(this.room.game, userId) } : {}),
    });
  }

  private reply(socket: WebSocket, message: RoomServerMessage): void {
    send(socket, JSON.stringify(message));
  }

  private spendBudget(socket: WebSocket): "ok" | "slow" | "abuse" {
    const now = Date.now();
    const { messageBurst, messageRate } = this.config;
    const budget = this.budgets.get(socket) ?? { tokens: messageBurst, at: now };
    budget.tokens = Math.min(
      messageBurst,
      budget.tokens + ((now - budget.at) / 1000) * messageRate
    );
    budget.at = now;
    budget.tokens -= 1;
    this.budgets.set(socket, budget);
    if (budget.tokens >= 0) return "ok";
    return budget.tokens < -messageBurst ? "abuse" : "slow";
  }
}
