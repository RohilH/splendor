/** Every timing and cap in one place. `TUNING` (JSON) overrides any of them. */
export const DEFAULT_CONFIG = {
  /** A bot "thinks" for a random time in this range, ms. */
  botDelayMin: 900,
  botDelayMax: 1900,
  /**
   * A bot that takes longer than this twice drops to a cheaper agent for the
   * rest of the game. Expert needs roughly 150 ms at its cap below. Cloudflare stops
   * a move at 30 s of CPU time; the alarm is then retried with the cheap agent.
   */
  botMaxMoveMs: 5_000,
  /**
   * How far the expert bot searches per move: about 0.3 ms of CPU each. Kept
   * well below the browser's cap because the CPU limit for Durable Objects on
   * the free plan is not confirmed. Raising it makes online experts stronger.
   */
  expertIterations: 400,

  /** How long a turn waits for a player who is not connected. */
  disconnectGrace: 45_000,
  /** Missed turns in a row before a bot takes over the seat. */
  missedTurnsBeforeAutoplay: 2,
  /** A disconnected host keeps the role this long. */
  hostGrace: 30_000,
  /** Before the game starts, a disconnected player keeps their seat this long. */
  waitingSeatGrace: 300_000,

  /** With nobody connected: hidden from the lobby, then deleted. */
  emptyDelist: 30_000,
  emptyWaitingTtl: 900_000,
  emptyPlayingTtl: 1_800_000,
  emptyFinishedTtl: 300_000,
  /** Deleted even with a forgotten tab still open. */
  inactiveTtl: 21_600_000,

  /** How often a room with players checks for dead connections. */
  presenceCheck: 120_000,
  /** Clients ping every 30 s; browsers slow that to 60 s in background tabs. */
  socketStale: 150_000,

  maxSocketsPerRoom: 40,
  maxSocketsPerUser: 6,
  maxRooms: 500,
  maxRoomsPerIp: 12,
  maxLobbySockets: 2_000,
  maxLobbySocketsPerIp: 40,

  /** Per connection: burst, then messages per second. */
  messageBurst: 20,
  messageRate: 5,
};

export type Config = typeof DEFAULT_CONFIG;

export const loadConfig = (tuning: string | undefined): Config => {
  if (!tuning) return DEFAULT_CONFIG;
  const config: Config = { ...DEFAULT_CONFIG };
  try {
    const overrides = JSON.parse(tuning) as Record<string, unknown>;
    for (const key of Object.keys(config) as Array<keyof Config>) {
      const value = overrides[key];
      if (typeof value === "number" && Number.isFinite(value)) config[key] = value;
    }
  } catch {
    console.error("TUNING is not valid JSON; using the defaults.");
  }
  return config;
};
