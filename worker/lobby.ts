import { DurableObject } from "cloudflare:workers";
import type { PublicRoomState } from "../shared/onlineTypes";
import { CLOSE, PING, PONG, type LobbyServerMessage } from "../shared/protocol/messages";
import { loadConfig, type Config } from "./config";
import type { Env } from "./env";
import { acceptSocket, close, isOpen, lastSeen, readContext, refuseSocket, send, socketInfo } from "./sockets";

interface LobbyEntry {
  /** Null for rooms that exist but are not listed. */
  listing: PublicRoomState | null;
  ipKey: string;
  touchedAt: number;
}

const PREFIX = "room:";
const HOUR = 3_600_000;
/** Rooms check in at least hourly, so silence this long means they are gone. */
const ENTRY_TTL = 8 * HOUR;
const MAX_LISTED = 100;
/** Several changes within this time go out as one update. */
const BROADCAST_DELAY = 150;

/** Knows every room, for the public list and for the caps on open rooms. */
export class Lobby extends DurableObject<Env> {
  private readonly config: Config;
  private readonly rooms = new Map<string, LobbyEntry>();
  private broadcastPending = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.config = loadConfig(env.TUNING);
    for (const [key, entry] of ctx.storage.kv.list<LobbyEntry>({ prefix: PREFIX })) {
      this.rooms.set(key.slice(PREFIX.length), entry);
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  /** Claims a code for a new room, or explains why not. */
  async reserve(
    code: string,
    ipKey: string
  ): Promise<{ ok: true } | { ok: false; taken: boolean; message: string }> {
    if (this.rooms.has(code)) {
      return { ok: false, taken: true, message: "That code is taken." };
    }
    if (this.rooms.size >= this.config.maxRooms) {
      return {
        ok: false,
        taken: false,
        message: "All tables are busy right now. Please try again in a few minutes.",
      };
    }
    let mine = 0;
    for (const entry of this.rooms.values()) if (entry.ipKey === ipKey) mine += 1;
    if (mine >= this.config.maxRoomsPerIp) {
      return {
        ok: false,
        taken: false,
        message: "You have too many open rooms. Leave one before creating another.",
      };
    }
    this.store(code, { listing: null, ipKey, touchedAt: Date.now() });
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + HOUR);
    }
    return { ok: true };
  }

  async update(code: string, listing: PublicRoomState | null): Promise<void> {
    const previous = this.rooms.get(code);
    this.store(code, {
      listing,
      ipKey: previous?.ipKey ?? "",
      touchedAt: Date.now(),
    });
    if (listing || previous?.listing) this.scheduleBroadcast();
  }

  async remove(code: string): Promise<void> {
    const previous = this.rooms.get(code);
    if (!previous) return;
    this.rooms.delete(code);
    this.ctx.storage.kv.delete(PREFIX + code);
    if (previous.listing) this.scheduleBroadcast();
  }

  /** WebSocket upgrades from anyone looking at the room list. */
  async fetch(request: Request): Promise<Response> {
    const { ipKey } = readContext(request);
    const sockets = this.ctx.getWebSockets().filter(isOpen);
    const mine = sockets.filter((socket) => socketInfo(socket)?.ipKey === ipKey);
    if (
      sockets.length >= this.config.maxLobbySockets ||
      mine.length >= this.config.maxLobbySocketsPerIp
    ) {
      return refuseSocket(CLOSE.rateLimited, "The lobby is very busy. Please try again soon.");
    }
    const { response, socket } = acceptSocket(this.ctx, {
      userId: "",
      ipKey,
      connectedAt: Date.now(),
    });
    send(socket, this.listMessage());
    return response;
  }

  async webSocketMessage(socket: WebSocket): Promise<void> {
    // Watching is read-only; "ping" never gets here.
    close(socket, 1008, "Unexpected message.");
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    close(socket, 1000, "");
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    for (const socket of this.ctx.getWebSockets()) {
      if (now - lastSeen(this.ctx, socket) > this.config.socketStale) {
        close(socket, CLOSE.stale, "Connection timed out.");
      }
    }
    for (const [code, entry] of this.rooms) {
      if (now - entry.touchedAt > ENTRY_TTL) await this.remove(code);
    }
    if (this.rooms.size > 0) await this.ctx.storage.setAlarm(now + HOUR);
  }

  private store(code: string, entry: LobbyEntry): void {
    this.rooms.set(code, entry);
    this.ctx.storage.kv.put(PREFIX + code, entry);
  }

  private listMessage(): string {
    const rooms = [...this.rooms.values()]
      .flatMap((entry) => (entry.listing ? [entry.listing] : []))
      .sort(
        (a, b) =>
          Number(b.status === "waiting") - Number(a.status === "waiting") ||
          b.updatedAt - a.updatedAt
      )
      .slice(0, MAX_LISTED);
    const message: LobbyServerMessage = { type: "rooms", rooms };
    return JSON.stringify(message);
  }

  private scheduleBroadcast(): void {
    if (this.broadcastPending) return;
    this.broadcastPending = true;
    setTimeout(() => {
      this.broadcastPending = false;
      const data = this.listMessage();
      for (const socket of this.ctx.getWebSockets()) send(socket, data);
    }, BROADCAST_DELAY);
  }
}
