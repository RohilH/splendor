import type { OnlineGameAction } from "./game/actions";
import type { Card, GemType, Gems, Noble } from "./types/game";

export type { Card, GemType, Gems, Noble };

export interface OnlinePlayer {
  id: number;
  userId: string;
  name: string;
  gems: Gems;
  reservedCards: Card[];
  purchasedCards: Card[];
  nobles: Noble[];
}

/** One completed action, for the activity feed and board animations. */
export interface GameLogEntry {
  /** Increases by one per entry for the life of the game. */
  seq: number;
  playerIndex: number;
  type: OnlineGameAction["type"] | "noble";
  gems?: Partial<Gems>;
  discard?: Partial<Gems>;
  /** Omitted for blind reserves, which are secret. */
  card?: Card;
  level?: 1 | 2 | 3;
  cardIndex?: number;
  gainedGold?: boolean;
  noble?: Noble;
}

export interface GamePublicState {
  stateVersion: number;
  players: OnlinePlayer[];
  currentPlayer: number;
  gems: Gems;
  nobles: Noble[];
  visibleCards: {
    level1: Card[];
    level2: Card[];
    level3: Card[];
  };
  deckCounts: {
    level1: number;
    level2: number;
    level3: number;
  };
  isGameOver: boolean;
  winner: number | null;
  /** Everyone sharing the win; more than one only on an unbreakable tie. */
  winners: number[];
  /** The game ended because nobody could ever move again. */
  stalemate?: boolean;
  /** Every move of the game, oldest first. */
  log: GameLogEntry[];
  availableNobles: Noble[];
  showNobleSelection: boolean;
  pendingNobleSelectionPlayerId: string | null;
}

export type BotDifficulty = "easy" | "medium" | "hard" | "expert";

export type RoomVisibility = "public" | "private";

export type RoomStatus = "waiting" | "playing" | "finished";

export interface RoomSettings {
  /** Public rooms are listed in the lobby; private ones need the link/code. */
  visibility: RoomVisibility;
  maxPlayers: 2 | 3 | 4;
  /** Seconds per turn before a bot moves for the player; 0 disables it. */
  turnSeconds: 0 | 60 | 120;
}

export interface RoomPlayer {
  userId: string;
  username: string;
  connected: boolean;
  /** Set for bot seats. */
  bot?: BotDifficulty;
  /** A human who left mid-game or keeps timing out; a bot plays their turns. */
  autoplay?: boolean;
}

export interface RoomState {
  code: string;
  hostUserId: string;
  players: RoomPlayer[];
  settings: RoomSettings;
  status: RoomStatus;
  /** True once a game exists (status is "playing" or "finished"). */
  started: boolean;
  /** Epoch ms when the current turn expires, by the server's clock. */
  turnDeadline: number | null;
  /** Server clock when this was sent, to correct for client clock skew. */
  serverNow: number;
}

/** One row of the public lobby list. */
export interface PublicRoomState {
  code: string;
  hostName: string;
  playerNames: string[];
  playerCount: number;
  maxPlayers: number;
  turnSeconds: number;
  status: RoomStatus;
  updatedAt: number;
}

export type { OnlineGameAction } from "./game/actions";
