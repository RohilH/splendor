import {
  applyGameAction,
  createInitialGameState,
  type GameServerState,
} from "../shared/game/engine";
import type {
  BotDifficulty,
  OnlineGameAction,
  PublicRoomState,
  RoomSettings,
  RoomState,
  RoomStatus,
} from "../shared/onlineTypes";
import type { Config } from "./config";

/**
 * Room rules without any I/O: worker/room.ts feeds in the time and who is
 * connected, then stores and broadcasts the result.
 */

export interface Seat {
  userId: string;
  username: string;
  bot?: BotDifficulty;
  /** Moves on which this bot took far too long; see MAX_BOT_STRIKES. */
  strikes?: number;
  /** A bot plays this human's turns until they take the seat back. */
  autoplay?: boolean;
  /** Left mid-game on purpose; autoplay is set too. */
  left?: boolean;
  /** Turns missed in a row. */
  missed: number;
  disconnectedAt: number | null;
}

export interface StoredRoom {
  format: 1;
  code: string;
  hostUserId: string;
  createdAt: number;
  activityAt: number;
  settings: RoomSettings;
  status: RoomStatus;
  seats: Seat[];
  removedUserIds: string[];
  game: GameServerState | null;
  turnStartedAt: number;
  /** When the bot in the current seat moves; null on a human's turn. */
  botMoveAt: number | null;
  /** Since when no human is connected; the game is paused meanwhile. */
  emptySince: number | null;
  /** Recently applied action ids, to recognise resends. */
  appliedActions: string[];
  /** What the lobby was last told, and when. */
  published: string | null;
  publishedAt: number;
}

/** A refusal whose message is meant for the player. */
export class RoomError extends Error {}

/** After this many the bot uses a cheaper agent for the rest of the game. */
export const MAX_BOT_STRIKES = 2;
const MAX_APPLIED_ACTIONS = 24;
const HOUR = 3_600_000;

const BOT_NAMES = [
  "Amber", "Basil", "Cleo", "Dorian", "Esme", "Felix", "Greta", "Hugo",
  "Iris", "Jasper", "Livia", "Magnus", "Opal", "Pearl", "Rufus", "Sable",
];

/** Unbiased enough for a card game and impossible to predict. */
export const secureRandom = (): number =>
  crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const shuffled = <T>(items: T[]): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(secureRandom() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

export const createRoom = (
  code: string,
  host: { id: string; username: string },
  settings: RoomSettings,
  now: number
): StoredRoom => ({
  format: 1,
  code,
  hostUserId: host.id,
  createdAt: now,
  activityAt: now,
  settings,
  status: "waiting",
  seats: [
    { userId: host.id, username: host.username, missed: 0, disconnectedAt: now },
  ],
  removedUserIds: [],
  game: null,
  turnStartedAt: 0,
  botMoveAt: null,
  emptySince: now,
  appliedActions: [],
  published: null,
  publishedAt: 0,
});

const findSeat = (room: StoredRoom, userId: string): Seat | undefined =>
  room.seats.find((seat) => seat.userId === userId);

const isAutomated = (seat: Seat): boolean => Boolean(seat.bot || seat.autoplay);

const presentHumans = (room: StoredRoom): Seat[] =>
  room.seats.filter((seat) => !seat.bot && !seat.left);

const isConnected = (seat: Seat): boolean =>
  !seat.bot && !seat.left && seat.disconnectedAt === null;

export const currentSeat = (room: StoredRoom): Seat | undefined => {
  if (room.status !== "playing" || !room.game) return undefined;
  return findSeat(room, room.game.players[room.game.currentPlayer].userId);
};

const beginTurn = (room: StoredRoom, now: number, config: Config): void => {
  const seat = currentSeat(room);
  room.turnStartedAt = now;
  room.botMoveAt =
    seat && isAutomated(seat)
      ? now +
        config.botDelayMin +
        Math.floor(secureRandom() * Math.max(0, config.botDelayMax - config.botDelayMin))
      : null;
};

/** When the current human's turn runs out; null when it cannot. */
export const turnDeadline = (room: StoredRoom, config: Config): number | null => {
  const seat = currentSeat(room);
  if (!seat || isAutomated(seat) || room.emptySince !== null) return null;
  const limits: number[] = [];
  if (room.settings.turnSeconds > 0) {
    limits.push(room.turnStartedAt + room.settings.turnSeconds * 1000);
  }
  if (seat.disconnectedAt !== null) {
    limits.push(
      Math.max(seat.disconnectedAt, room.turnStartedAt) + config.disconnectGrace
    );
  }
  return limits.length > 0 ? Math.min(...limits) : null;
};

/**
 * Bring stored presence in line with the open sockets. True when something
 * other players can see has changed.
 */
export const updatePresence = (
  room: StoredRoom,
  connected: ReadonlySet<string>,
  now: number,
  config: Config
): boolean => {
  let changed = false;
  for (const seat of presentHumans(room)) {
    const isLive = connected.has(seat.userId);
    if (isLive && seat.disconnectedAt !== null) {
      seat.disconnectedAt = null;
      changed = true;
    } else if (!isLive && seat.disconnectedAt === null) {
      seat.disconnectedAt = now;
      changed = true;
    }
  }

  const anyone = room.seats.some(isConnected);
  if (!anyone && room.emptySince === null) {
    room.emptySince = now;
    changed = true;
  } else if (anyone && room.emptySince !== null) {
    room.emptySince = null;
    // The clock stood still while the table was empty.
    if (room.status === "playing") beginTurn(room, now, config);
    changed = true;
  }
  return changed;
};

const passHostIfNeeded = (room: StoredRoom, force: boolean): boolean => {
  const host = findSeat(room, room.hostUserId);
  if (host && !host.left && !force) return false;
  const others = presentHumans(room).filter((seat) => seat.userId !== room.hostUserId);
  const next = others.find(isConnected) ?? (force ? undefined : others[0]);
  if (!next) return false;
  room.hostUserId = next.userId;
  return true;
};

export const joinRoom = (
  room: StoredRoom,
  user: { id: string; username: string },
  intent: "join" | "resume",
  now: number
): void => {
  const seat = findSeat(room, user.id);
  if (seat) {
    if (seat.left && intent === "resume") {
      throw new RoomError("You left this game.");
    }
    delete seat.left;
    // Names are fixed once the game (and its log) refers to them.
    if (room.status === "waiting") seat.username = user.username;
    return;
  }
  if (room.removedUserIds.includes(user.id)) {
    throw new RoomError("The host removed you from this room.");
  }
  if (intent === "resume") throw new RoomError("You are no longer in this room.");
  if (room.status !== "waiting") {
    throw new RoomError("That game has already started.");
  }
  if (room.seats.length >= room.settings.maxPlayers) {
    throw new RoomError("That room is full.");
  }
  room.seats.push({
    userId: user.id,
    username: user.username,
    missed: 0,
    disconnectedAt: now,
  });
  room.activityAt = now;
};

/** Mid-game the seat stays and a bot plays on; otherwise it is freed. */
export const leaveRoom = (
  room: StoredRoom,
  userId: string,
  now: number,
  config: Config
): void => {
  const seat = findSeat(room, userId);
  if (!seat || seat.bot) return;
  if (room.status === "playing") {
    seat.left = true;
    seat.autoplay = true;
    seat.disconnectedAt = now;
    if (currentSeat(room) === seat) beginTurn(room, now, config);
  } else {
    room.seats = room.seats.filter((candidate) => candidate !== seat);
  }
  passHostIfNeeded(room, false);
};

export const isAbandoned = (room: StoredRoom): boolean =>
  presentHumans(room).length === 0;

const requireHost = (room: StoredRoom, userId: string): void => {
  if (room.hostUserId !== userId) throw new RoomError("Only the host can do that.");
};

const requireWaiting = (room: StoredRoom): void => {
  if (room.status !== "waiting") {
    throw new RoomError("The game has already started.");
  }
};

export const updateSettings = (
  room: StoredRoom,
  userId: string,
  settings: RoomSettings
): void => {
  requireHost(room, userId);
  requireWaiting(room);
  if (settings.maxPlayers < room.seats.length) {
    throw new RoomError(`There are already ${room.seats.length} players here.`);
  }
  room.settings = settings;
};

export const addBot = (
  room: StoredRoom,
  userId: string,
  difficulty: BotDifficulty
): void => {
  requireHost(room, userId);
  requireWaiting(room);
  if (room.seats.length >= room.settings.maxPlayers) {
    throw new RoomError("The room is full.");
  }
  const free = BOT_NAMES.filter(
    (name) => !room.seats.some((seat) => seat.username === name)
  );
  room.seats.push({
    userId: `bot-${crypto.randomUUID()}`,
    username: free[Math.floor(secureRandom() * free.length)],
    bot: difficulty,
    missed: 0,
    disconnectedAt: null,
  });
};

export const setBotDifficulty = (
  room: StoredRoom,
  userId: string,
  botUserId: string,
  difficulty: BotDifficulty
): void => {
  requireHost(room, userId);
  requireWaiting(room);
  const seat = findSeat(room, botUserId);
  if (!seat?.bot) throw new RoomError("That seat is not a bot.");
  seat.bot = difficulty;
};

export const removePlayer = (
  room: StoredRoom,
  userId: string,
  targetUserId: string
): void => {
  requireHost(room, userId);
  requireWaiting(room);
  if (targetUserId === userId) throw new RoomError("Use Leave to leave the room.");
  const seat = findSeat(room, targetUserId);
  if (!seat) throw new RoomError("That player is not in this room.");
  room.seats = room.seats.filter((candidate) => candidate !== seat);
  if (!seat.bot) {
    room.removedUserIds = [...room.removedUserIds, targetUserId].slice(-50);
  }
};

/** Also starts a rematch, but can never reset a game in progress. */
export const startGame = (
  room: StoredRoom,
  userId: string,
  now: number,
  config: Config
): void => {
  requireHost(room, userId);
  if (room.status === "playing") {
    throw new RoomError("The game is already in progress.");
  }
  const seats =
    room.status === "finished"
      ? room.seats.filter((seat) => seat.bot || isConnected(seat))
      : room.seats;
  if (seats.length < 2) throw new RoomError("You need at least two players.");

  room.seats = shuffled(
    seats.map(({ userId: id, username, bot, disconnectedAt }) => ({
      userId: id,
      username,
      ...(bot ? { bot } : {}),
      missed: 0,
      disconnectedAt,
    }))
  );
  const previousVersion = room.game?.stateVersion ?? -1;
  room.game = createInitialGameState(
    room.seats.map((seat) => ({ userId: seat.userId, name: seat.username })),
    false,
    secureRandom
  );
  // Versions keep rising across rematches so a late message from the last game
  // can never look newer than this one.
  room.game.stateVersion = previousVersion + 1;
  room.status = "playing";
  room.appliedActions = [];
  room.activityAt = now;
  beginTurn(room, now, config);
};

export const resumeControl = (
  room: StoredRoom,
  userId: string,
  now: number,
  config: Config
): void => {
  const seat = findSeat(room, userId);
  if (!seat || seat.bot) throw new RoomError("You are not in this game.");
  if (!seat.autoplay) return;
  delete seat.autoplay;
  seat.missed = 0;
  if (currentSeat(room) === seat) beginTurn(room, now, config);
};

const finishMove = (
  room: StoredRoom,
  state: GameServerState,
  now: number,
  config: Config
): void => {
  const turnPassed = state.currentPlayer !== room.game?.currentPlayer;
  room.game = state;
  room.activityAt = now;
  if (state.isGameOver) {
    room.status = "finished";
    room.botMoveAt = null;
  } else if (turnPassed) {
    beginTurn(room, now, config);
  }
};

/** Applies a player's move once; a resend of an applied move is a no-op. */
export const playAction = (
  room: StoredRoom,
  userId: string,
  move: { id: string; version: number; action: OnlineGameAction },
  now: number,
  config: Config
): "applied" | "duplicate" => {
  const key = `${userId}:${move.id}`;
  if (room.appliedActions.includes(key)) return "duplicate";
  const seat = findSeat(room, userId);
  if (!seat || !room.game) throw new RoomError("You are not in this game.");
  if (room.status !== "playing") throw new RoomError("The game is over.");
  if (seat.autoplay) {
    throw new RoomError("A bot is playing for you. Take back control first.");
  }
  if (move.version !== room.game.stateVersion) {
    throw new RoomError("The table changed before your move arrived. Try again.");
  }
  const { state, error } = applyGameAction(room.game, userId, move.action);
  if (error) throw new RoomError(error);
  seat.missed = 0;
  room.appliedActions = [...room.appliedActions, key].slice(-MAX_APPLIED_ACTIONS);
  finishMove(room, state, now, config);
  return "applied";
};

export interface DueWork {
  /** Delete the room. */
  destroy: boolean;
  /** A bot should move for the current seat now. */
  botMove: boolean;
  /** Something players can see changed. */
  changed: boolean;
}

/** Everything timed, evaluated at `now`. Call after updatePresence. */
export const runDueWork = (
  room: StoredRoom,
  now: number,
  config: Config
): DueWork => {
  const due: DueWork = { destroy: false, botMove: false, changed: false };

  if (isAbandoned(room) || now >= room.activityAt + config.inactiveTtl) {
    return { ...due, destroy: true };
  }
  if (room.emptySince !== null) {
    return { ...due, destroy: now >= room.emptySince + emptyTtl(room, config) };
  }

  if (room.status === "waiting") {
    const kept = room.seats.filter(
      (seat) =>
        seat.bot ||
        seat.disconnectedAt === null ||
        now < seat.disconnectedAt + config.waitingSeatGrace
    );
    if (kept.length !== room.seats.length) {
      room.seats = kept;
      due.changed = true;
    }
  }

  const host = findSeat(room, room.hostUserId);
  const hostIsGone =
    host && host.disconnectedAt !== null && now >= host.disconnectedAt + config.hostGrace;
  if (passHostIfNeeded(room, Boolean(hostIsGone))) due.changed = true;

  const seat = currentSeat(room);
  if (seat && isAutomated(seat)) {
    due.botMove = room.botMoveAt === null || now >= room.botMoveAt;
  } else if (seat) {
    const deadline = turnDeadline(room, config);
    if (deadline !== null && now >= deadline) {
      seat.missed += 1;
      if (seat.missed >= config.missedTurnsBeforeAutoplay) seat.autoplay = true;
      due.botMove = true;
      due.changed = true;
    }
  }
  return due;
};

const emptyTtl = (room: StoredRoom, config: Config): number =>
  room.status === "playing"
    ? config.emptyPlayingTtl
    : room.status === "finished"
      ? config.emptyFinishedTtl
      : config.emptyWaitingTtl;

/** When runDueWork next has something to do. */
export const nextWakeAt = (
  room: StoredRoom,
  now: number,
  config: Config
): number => {
  const times = [room.activityAt + config.inactiveTtl];
  if (room.emptySince !== null) {
    if (room.settings.visibility === "public" && toListing(room, now, config)) {
      times.push(room.emptySince + config.emptyDelist);
    }
    times.push(room.emptySince + emptyTtl(room, config));
    return Math.min(...times);
  }

  times.push(now + config.presenceCheck);
  if (room.status === "waiting") {
    for (const seat of room.seats) {
      if (!seat.bot && seat.disconnectedAt !== null) {
        times.push(seat.disconnectedAt + config.waitingSeatGrace);
      }
    }
  }
  const host = findSeat(room, room.hostUserId);
  if (host && host.disconnectedAt !== null) {
    const handover = host.disconnectedAt + config.hostGrace;
    if (handover > now) times.push(handover);
  }
  if (room.botMoveAt !== null) times.push(room.botMoveAt);
  const deadline = turnDeadline(room, config);
  if (deadline !== null) times.push(deadline);
  return Math.min(...times);
};

/** Applies a bot's chosen action for the current seat. False when illegal. */
export const applyBotAction = (
  room: StoredRoom,
  action: OnlineGameAction,
  now: number,
  config: Config
): boolean => {
  const seat = currentSeat(room);
  if (!seat || !room.game) return false;
  const { state, error } = applyGameAction(room.game, seat.userId, action);
  if (error) return false;
  finishMove(room, state, now, config);
  return true;
};

export const toRoomState = (
  room: StoredRoom,
  now: number,
  config: Config
): RoomState => ({
  code: room.code,
  hostUserId: room.hostUserId,
  players: room.seats.map((seat) => ({
    userId: seat.userId,
    username: seat.username,
    connected: seat.bot ? true : isConnected(seat),
    ...(seat.bot ? { bot: seat.bot } : {}),
    ...(seat.autoplay ? { autoplay: true } : {}),
  })),
  settings: room.settings,
  status: room.status,
  started: room.game !== null,
  turnDeadline: turnDeadline(room, config),
  serverNow: now,
});

/** The lobby row, or null while the room should not be listed. */
export const toListing = (
  room: StoredRoom,
  now: number,
  config: Config
): PublicRoomState | null => {
  if (room.settings.visibility !== "public" || room.status === "finished") return null;
  if (room.emptySince !== null && now >= room.emptySince + config.emptyDelist) return null;
  return {
    code: room.code,
    hostName: findSeat(room, room.hostUserId)?.username ?? "",
    playerNames: room.seats.map((seat) => seat.username),
    playerCount: room.seats.length,
    maxPlayers: room.settings.maxPlayers,
    turnSeconds: room.settings.turnSeconds,
    status: room.status,
    updatedAt: now,
  };
};

/** The listing to send to the lobby, or undefined when it is up to date. */
export const listingToPublish = (
  room: StoredRoom,
  now: number,
  config: Config
): PublicRoomState | null | undefined => {
  const listing = toListing(room, now, config);
  const signature = JSON.stringify(listing && { ...listing, updatedAt: 0 });
  if (signature === room.published && now < room.publishedAt + HOUR) return undefined;
  room.published = signature;
  room.publishedAt = now;
  return listing;
};
