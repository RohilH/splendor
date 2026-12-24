import type { OnlineGameAction } from "../game/actions";
import type {
  BotDifficulty,
  GamePublicState,
  PublicRoomState,
  RoomSettings,
  RoomState,
} from "../onlineTypes";
import type { GemType } from "../types/game";

/** Offered as a WebSocket subprotocol, next to `auth.<token>`. */
export const PROTOCOL = "splendor.v1";
export const AUTH_PROTOCOL_PREFIX = "auth.";

/** Answered by the runtime itself, so heartbeats never wake a sleeping room. */
export const PING = "ping";
export const PONG = "pong";

export const MAX_MESSAGE_LENGTH = 2048;
export const MAX_NAME_LENGTH = 20;
export const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  visibility: "public",
  maxPlayers: 4,
  turnSeconds: 0,
};

/** Close codes. The close reason is always safe to show to the player. */
export const CLOSE = {
  /** You left, in this tab or another. */
  left: 4000,
  /** Session missing, invalid or expired. */
  unauthorized: 4401,
  /** Room full, already started, or the host removed you. */
  forbidden: 4403,
  /** Unknown or expired room. */
  notFound: 4404,
  /** No heartbeat for a while; reconnect. */
  stale: 4408,
  /** Too many tabs open for this player. */
  replaced: 4409,
  /** Too many messages or connections; reconnect later. */
  rateLimited: 4429,
  /** Server misconfigured. */
  unavailable: 4503,
} as const;

/** After these there is no point in reconnecting. */
export const isFinalClose = (code: number): boolean =>
  code === CLOSE.left ||
  code === CLOSE.unauthorized ||
  code === CLOSE.forbidden ||
  code === CLOSE.notFound ||
  code === CLOSE.replaced;

export type RoomIntent = "join" | "resume";

export type RoomClientMessage =
  | {
      type: "action";
      /** Unique per move; resending the same id never plays it twice. */
      id: string;
      /** `stateVersion` the player was looking at. */
      version: number;
      action: OnlineGameAction;
    }
  | { type: "settings"; settings: RoomSettings }
  | { type: "addBot"; difficulty: BotDifficulty }
  | { type: "setBot"; userId: string; difficulty: BotDifficulty }
  | { type: "removePlayer"; userId: string }
  | { type: "start" }
  | { type: "resume" }
  | { type: "leave" };

export type RoomServerMessage =
  /** `game` is omitted when only room details changed. */
  | { type: "sync"; room: RoomState; game?: GamePublicState | null }
  | { type: "result"; id: string; ok: boolean; message?: string }
  | { type: "error"; message: string };

export type LobbyServerMessage = { type: "rooms"; rooms: PublicRoomState[] };

export interface SessionResponse {
  token: string;
  user: { id: string; username: string };
  expiresAt: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const GEMS: readonly string[] = [
  "diamond",
  "sapphire",
  "emerald",
  "ruby",
  "onyx",
  "gold",
];
const DIFFICULTIES: readonly unknown[] = ["easy", "medium", "hard", "expert"];

const parseDifficulty = (value: unknown): BotDifficulty | null =>
  DIFFICULTIES.includes(value) ? (value as BotDifficulty) : null;

const parseGems = (value: unknown): Partial<Record<GemType, number>> | null => {
  if (!isObject(value)) return null;
  const gems: Partial<Record<GemType, number>> = {};
  for (const [gem, count] of Object.entries(value)) {
    if (!GEMS.includes(gem)) return null;
    if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > 10) {
      return null;
    }
    if (count !== 0) gems[gem as GemType] = count as number;
  }
  return gems;
};

const isIndex = (value: unknown, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;

const isLevel = (value: unknown): value is 1 | 2 | 3 =>
  value === 1 || value === 2 || value === 3;

/** Rebuilds the action from known fields only; null when anything is off. */
export const parseGameAction = (value: unknown): OnlineGameAction | null => {
  if (!isObject(value)) return null;

  let discard: Partial<Record<GemType, number>> | undefined;
  if (value.discard !== undefined) {
    const parsed = parseGems(value.discard);
    if (!parsed) return null;
    discard = parsed;
  }
  const withDiscard = discard ? { discard } : {};

  switch (value.type) {
    case "take_gems": {
      const gems = parseGems(value.gems);
      return gems && { type: "take_gems", gems, ...withDiscard };
    }
    case "purchase_card":
      return isLevel(value.level) && isIndex(value.cardIndex, 3)
        ? { type: "purchase_card", level: value.level, cardIndex: value.cardIndex }
        : null;
    case "reserve_card":
      return isLevel(value.level) && isIndex(value.cardIndex, 3)
        ? {
            type: "reserve_card",
            level: value.level,
            cardIndex: value.cardIndex,
            ...withDiscard,
          }
        : null;
    case "reserve_deck":
      return isLevel(value.level)
        ? { type: "reserve_deck", level: value.level, ...withDiscard }
        : null;
    case "purchase_reserved_card":
      return isIndex(value.cardIndex, 2)
        ? { type: "purchase_reserved_card", cardIndex: value.cardIndex }
        : null;
    case "select_noble":
      return isIndex(value.nobleIndex, 4)
        ? { type: "select_noble", nobleIndex: value.nobleIndex }
        : null;
    case "end_turn":
      return { type: "end_turn" };
    default:
      return null;
  }
};

export const parseRoomSettings = (value: unknown): RoomSettings | null => {
  if (!isObject(value)) return null;
  const { visibility, maxPlayers, turnSeconds } = value;
  if (visibility !== "public" && visibility !== "private") return null;
  if (maxPlayers !== 2 && maxPlayers !== 3 && maxPlayers !== 4) return null;
  if (turnSeconds !== 0 && turnSeconds !== 60 && turnSeconds !== 120) return null;
  return { visibility, maxPlayers, turnSeconds };
};

const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[\w-]{1,64}$/.test(value);

export const parseRoomMessage = (raw: string): RoomClientMessage | null => {
  if (raw.length > MAX_MESSAGE_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;

  switch (value.type) {
    case "action": {
      const action = parseGameAction(value.action);
      return action && isId(value.id) && Number.isSafeInteger(value.version)
        ? { type: "action", id: value.id, version: value.version as number, action }
        : null;
    }
    case "settings": {
      const settings = parseRoomSettings(value.settings);
      return settings && { type: "settings", settings };
    }
    case "addBot": {
      const difficulty = parseDifficulty(value.difficulty);
      return difficulty && { type: "addBot", difficulty };
    }
    case "setBot": {
      const difficulty = parseDifficulty(value.difficulty);
      return difficulty && isId(value.userId)
        ? { type: "setBot", userId: value.userId, difficulty }
        : null;
    }
    case "removePlayer":
      return isId(value.userId) ? { type: "removePlayer", userId: value.userId } : null;
    case "start":
    case "resume":
    case "leave":
      return { type: value.type };
    default:
      return null;
  }
};

/**
 * A display name safe to show to strangers: no control, bidi or zero-width
 * characters, no stacks of combining marks, at most 20 characters. Null when
 * nothing usable is left.
 */
export const sanitizeName = (value: unknown): string | null => {
  if (typeof value !== "string" || value.length > 200) return null;
  const cleaned = value
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .replace(/\p{C}/gu, "")
    .replace(/(\p{M}{2})\p{M}+/gu, "$1")
    .trim();
  const name = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join("").trim();
  return /[\p{L}\p{N}\p{S}\p{P}]/u.test(name) ? name : null;
};

export const normalizeRoomCode = (value: string): string | null => {
  const code = value.trim().toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
};
