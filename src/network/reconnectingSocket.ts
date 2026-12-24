import { isFinalClose, PING, PONG } from "../../shared/protocol/messages";

const PING_INTERVAL_MS = 30_000;
const PONG_TIMEOUT_MS = 10_000;
/** A connection attempt that takes longer than this is abandoned. */
const CONNECT_TIMEOUT_MS = 12_000;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 20_000;
/** A connection that lasted this long resets the backoff. */
const STABLE_AFTER_MS = 10_000;

export interface SocketHandlers<T> {
  /** Evaluated for every attempt, so tokens and intent can change. */
  target: () => { url: string; protocols: string[] };
  onMessage: (message: T) => void;
  onStatus: (status: "connecting" | "connected" | "disconnected", failures: number) => void;
  /** The server said reconnecting is pointless; the socket is finished. */
  onFinal: (code: number, reason: string) => void;
}

/** Exponential backoff with jitter: half fixed, half random. */
export const reconnectDelay = (failures: number, random = Math.random()): number => {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.min(failures, 10));
  return ceiling / 2 + (ceiling / 2) * random;
};

/**
 * A WebSocket that keeps itself alive: heartbeats catch silently dead
 * connections, and it reconnects right away when the device wakes up or comes
 * back online.
 */
export class ReconnectingSocket<T> {
  private socket: WebSocket | null = null;
  private failures = 0;
  private stopped = false;
  private openedAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private connectTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly handlers: SocketHandlers<T>) {
    window.addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    this.connect();
  }

  send(message: unknown): boolean {
    if (this.socket?.readyState !== 1) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    clearTimeout(this.retryTimer);
    this.detach()?.close(1000);
  }

  private readonly wake = (): void => {
    if (this.stopped || document.visibilityState === "hidden") return;
    if (this.socket?.readyState === 1) {
      this.ping();
    } else if (!this.socket) {
      this.failures = 0;
      this.connect();
    }
  };

  private connect(): void {
    clearTimeout(this.retryTimer);
    this.handlers.onStatus("connecting", this.failures);

    const { url, protocols } = this.handlers.target();
    const socket = new WebSocket(url, protocols);
    this.socket = socket;
    this.connectTimer = setTimeout(() => this.lost(socket), CONNECT_TIMEOUT_MS);

    socket.onopen = () => {
      if (socket !== this.socket) return;
      clearTimeout(this.connectTimer);
      this.openedAt = Date.now();
      this.pingTimer = setInterval(() => this.ping(), PING_INTERVAL_MS);
    };
    socket.onmessage = (event: MessageEvent) => {
      if (socket !== this.socket || typeof event.data !== "string") return;
      clearTimeout(this.pongTimer);
      this.pongTimer = undefined;
      if (event.data === PONG) return;
      let message: T;
      try {
        message = JSON.parse(event.data) as T;
      } catch {
        return;
      }
      // Refusals also open the socket first, so "connected" needs real data.
      this.handlers.onStatus("connected", 0);
      this.handlers.onMessage(message);
    };
    socket.onclose = (event: CloseEvent) => {
      if (socket !== this.socket) return;
      if (isFinalClose(event.code)) {
        this.stop();
        this.handlers.onStatus("disconnected", 0);
        this.handlers.onFinal(event.code, event.reason);
      } else {
        this.lost(socket);
      }
    };
  }

  private ping(): void {
    if (this.socket?.readyState !== 1 || this.pongTimer !== undefined) return;
    const socket = this.socket;
    socket.send(PING);
    this.pongTimer = setTimeout(() => this.lost(socket), PONG_TIMEOUT_MS);
  }

  private lost(socket: WebSocket): void {
    if (socket !== this.socket || this.stopped) return;
    const wasStable = this.openedAt > 0 && Date.now() - this.openedAt > STABLE_AFTER_MS;
    this.failures = wasStable ? 0 : this.failures + 1;
    this.detach()?.close();
    this.handlers.onStatus("disconnected", this.failures);
    this.retryTimer = setTimeout(() => this.connect(), reconnectDelay(this.failures));
  }

  /** Forget the current socket so none of its later events count. */
  private detach(): WebSocket | null {
    const { socket } = this;
    this.socket = null;
    this.openedAt = 0;
    clearTimeout(this.connectTimer);
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
    this.pongTimer = undefined;
    return socket;
  }
}
