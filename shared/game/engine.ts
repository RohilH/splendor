import { level1Cards, level2Cards, level3Cards, nobles } from "../../src/data/gameData";
import { calculatePlayerPoints } from "./selectors";
import type {
  GameLogEntry,
  OnlineGameAction,
  OnlinePlayer,
  GamePublicState,
} from "../onlineTypes";
import type { Card, GemType, Gems, Noble } from "../types/game";

interface GameServerState {
  stateVersion: number;
  players: OnlinePlayer[];
  currentPlayer: number;
  gems: Gems;
  nobles: Noble[];
  cards: {
    level1: Card[];
    level2: Card[];
    level3: Card[];
  };
  visibleCards: {
    level1: Card[];
    level2: Card[];
    level3: Card[];
  };
  isGameOver: boolean;
  winner: number | null;
  winners: number[];
  /** Set when the game ended because nobody could ever move again. */
  stalemate?: boolean;
  log: GameLogEntry[];
  availableNobles: Noble[];
  showNobleSelection: boolean;
  pendingNobleSelectionPlayerId: string | null;
  debugMode: boolean;
}

const INITIAL_GEMS_BY_PLAYER_COUNT: Record<number, Gems> = {
  2: {
    diamond: 4,
    sapphire: 4,
    emerald: 4,
    ruby: 4,
    onyx: 4,
    gold: 5,
  },
  3: {
    diamond: 5,
    sapphire: 5,
    emerald: 5,
    ruby: 5,
    onyx: 5,
    gold: 5,
  },
  4: {
    diamond: 7,
    sapphire: 7,
    emerald: 7,
    ruby: 7,
    onyx: 7,
    gold: 5,
  },
};

const GEM_TYPES: GemType[] = [
  "diamond",
  "sapphire",
  "emerald",
  "ruby",
  "onyx",
  "gold",
];

const MAX_GEMS_PER_PLAYER = 10;
const MAX_RESERVED_CARDS = 3;
const WINNING_POINTS = 15;
const MAX_LOG_ENTRIES = 40;

const shuffleArray = <T>(array: T[], rng: () => number): T[] => {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

const cloneState = (state: GameServerState): GameServerState =>
  JSON.parse(JSON.stringify(state)) as GameServerState;

const finalizeActionState = (
  state: GameServerState
): { state: GameServerState } => {
  state.stateVersion += 1;
  return { state };
};

const countTokens = (gems: Partial<Record<GemType, number>>): number =>
  Object.values(gems).reduce((sum, count) => sum + (count || 0), 0);

const appendLog = (
  state: GameServerState,
  entry: Omit<GameLogEntry, "seq">
): void => {
  const log = state.log ?? [];
  const seq = (log[log.length - 1]?.seq ?? 0) + 1;
  state.log = [...log, { ...entry, seq }].slice(-MAX_LOG_ENTRIES);
};

/** Client input is untrusted JSON: only known gems and whole, positive counts. */
const isValidTokenMap = (value: unknown): value is Partial<Gems> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.entries(value).every(
    ([gem, count]) =>
      GEM_TYPES.includes(gem as GemType) &&
      Number.isInteger(count) &&
      (count as number) >= 0
  );

/**
 * Return tokens to the bank after a take. The player must own them and must
 * return exactly `excess`, so discarding can never be used to dump tokens.
 */
const discardTokens = (
  state: GameServerState,
  player: OnlinePlayer,
  discard: Partial<Gems>,
  excess: number
): string | undefined => {
  if (countTokens(discard) !== excess) {
    return excess > 0
      ? `Return exactly ${excess} token${excess === 1 ? "" : "s"} to get back to 10.`
      : "You can only return tokens when you hold more than 10.";
  }
  for (const [gem, count] of Object.entries(discard)) {
    const gemType = gem as GemType;
    if ((count || 0) > player.gems[gemType]) {
      return `You do not have that many ${gemType} tokens to return.`;
    }
    player.gems[gemType] -= count || 0;
    state.gems[gemType] += count || 0;
  }
  return undefined;
};

const getLevelKey = (level: 1 | 2 | 3): "level1" | "level2" | "level3" =>
  `level${level}` as "level1" | "level2" | "level3";

const checkNoblesForPlayer = (
  player: OnlinePlayer,
  pool: Noble[]
): Noble[] =>
  pool.filter((noble) =>
    Object.entries(noble.requirements).every(([gem, required]) => {
      const bonusCount = player.purchasedCards.filter((card) => card.gem === gem)
        .length;
      return bonusCount >= (required || 0);
    })
  );

/**
 * Permanently move a noble from the board to the player who earned it. Matching
 * is by id because `state.availableNobles` and `state.nobles` are separate
 * copies after the state is cloned, so reference equality would silently leave
 * a claimed noble on the board for someone else to claim again.
 */
const claimNoble = (
  state: GameServerState,
  player: OnlinePlayer,
  noble: Noble
): void => {
  player.nobles.push(noble);
  state.nobles = state.nobles.filter((poolNoble) => poolNoble.id !== noble.id);
  appendLog(state, {
    playerIndex: state.players.indexOf(player),
    type: "noble",
    noble,
  });
};

/** Ties go to whoever bought the fewest cards; if that ties too, the win is shared. */
const finishGame = (state: GameServerState): void => {
  const table = state.players.map((player, index) => ({
    index,
    points: calculatePlayerPoints(player),
    cards: player.purchasedCards.length,
  }));
  const highest = Math.max(...table.map((entry) => entry.points));
  const leaders = table.filter((entry) => entry.points === highest);
  const fewestCards = Math.min(...leaders.map((entry) => entry.cards));
  state.winners = leaders
    .filter((entry) => entry.cards === fewestCards)
    .map((entry) => entry.index);
  state.winner = state.winners[0];
  state.isGameOver = true;
};

const goldNeededFor = (player: OnlinePlayer, card: Card): number =>
  Object.entries(card.cost).reduce((gold, [gem, required]) => {
    const bonuses = player.purchasedCards.filter((c) => c.gem === gem).length;
    return gold + Math.max(0, (required || 0) - bonuses - player.gems[gem as GemType]);
  }, 0);

/**
 * True when no player can take, reserve or buy anything. Passing changes
 * nothing, so the position is permanent and the game would never end.
 */
const isStalemate = (state: GameServerState): boolean => {
  if (GEM_TYPES.some((gem) => gem !== "gold" && state.gems[gem] > 0)) return false;
  const visible = Object.values(state.visibleCards).flat();
  const cardsLeft =
    visible.length + Object.values(state.cards).flat().length > 0;
  return state.players.every(
    (player) =>
      !(cardsLeft && player.reservedCards.length < MAX_RESERVED_CARDS) &&
      ![...visible, ...player.reservedCards].some(
        (card) => state.debugMode || goldNeededFor(player, card) <= player.gems.gold
      )
  );
};

const completeEndTurn = (state: GameServerState): void => {
  const nextPlayer = (state.currentPlayer + 1) % state.players.length;
  state.availableNobles = [];
  state.showNobleSelection = false;
  state.pendingNobleSelectionPlayerId = null;
  state.currentPlayer = nextPlayer;

  const goalReached = state.players.some(
    (player) => calculatePlayerPoints(player) >= WINNING_POINTS
  );
  if (nextPlayer === 0 && goalReached) {
    finishGame(state);
  } else if (isStalemate(state)) {
    state.stalemate = true;
    finishGame(state);
  }
};

const resolveNoblesAndTurn = (state: GameServerState, playerIndex: number): void => {
  const player = state.players[playerIndex];
  const qualifiedNobles = checkNoblesForPlayer(player, state.nobles);

  if (qualifiedNobles.length === 0) {
    completeEndTurn(state);
    return;
  }

  if (qualifiedNobles.length === 1) {
    claimNoble(state, player, qualifiedNobles[0]);
    completeEndTurn(state);
    return;
  }

  state.availableNobles = qualifiedNobles;
  state.showNobleSelection = true;
  state.pendingNobleSelectionPlayerId = player.userId;
};

const handleCardPurchase = (
  state: GameServerState,
  player: OnlinePlayer,
  card: Card
): boolean => {
  if (!state.debugMode) {
    const gemsToSpend: Record<GemType, number> = {
      diamond: 0,
      sapphire: 0,
      emerald: 0,
      ruby: 0,
      onyx: 0,
      gold: 0,
    };

    let goldNeeded = 0;
    for (const [gem, required] of Object.entries(card.cost)) {
      const gemType = gem as GemType;
      const bonusCount = player.purchasedCards.filter((c) => c.gem === gemType).length;
      const remainingCost = Math.max(0, (required || 0) - bonusCount);

      if (remainingCost > player.gems[gemType]) {
        goldNeeded += remainingCost - player.gems[gemType];
        gemsToSpend[gemType] = player.gems[gemType];
      } else {
        gemsToSpend[gemType] = remainingCost;
      }
    }

    if (goldNeeded > player.gems.gold) {
      return false;
    }

    gemsToSpend.gold = goldNeeded;

    for (const [gem, count] of Object.entries(gemsToSpend)) {
      const gemType = gem as GemType;
      if (count > 0) {
        player.gems[gemType] -= count;
        state.gems[gemType] += count;
      }
    }
  }

  const revealed = { ...card };
  delete revealed.faceDown;
  player.purchasedCards.push(revealed);
  return true;
};

/** Shared by both reserve actions once the card itself has been validated. */
const reserveCard = (
  state: GameServerState,
  player: OnlinePlayer,
  card: Card,
  discard: Partial<Gems> | undefined
): { error?: string; gainedGold: boolean } => {
  const held = countTokens(player.gems);
  const wantsDiscard = discard !== undefined && countTokens(discard) > 0;
  const gainedGold =
    state.gems.gold > 0 && (held < MAX_GEMS_PER_PLAYER || wantsDiscard);

  if (gainedGold) {
    player.gems.gold += 1;
    state.gems.gold -= 1;
  }
  if (wantsDiscard) {
    const excess = Math.max(0, countTokens(player.gems) - MAX_GEMS_PER_PLAYER);
    const error = discardTokens(state, player, discard, excess);
    if (error) return { error, gainedGold };
  }

  player.reservedCards.push(card);
  return { gainedGold };
};

export const createInitialGameState = (
  players: Array<{ userId: string; name: string }>,
  debugMode = false,
  rng: () => number = Math.random
): GameServerState => {
  const shuffledLevel1 = shuffleArray(level1Cards as Card[], rng);
  const shuffledLevel2 = shuffleArray(level2Cards as Card[], rng);
  const shuffledLevel3 = shuffleArray(level3Cards as Card[], rng);
  const shuffledNobles = shuffleArray(nobles as Noble[], rng).slice(0, players.length + 1);

  const gamePlayers: OnlinePlayer[] = players.map((player, index) => ({
    id: index,
    userId: player.userId,
    name: player.name,
    gems: {
      diamond: 0,
      sapphire: 0,
      emerald: 0,
      ruby: 0,
      onyx: 0,
      gold: 0,
    },
    reservedCards: [],
    purchasedCards: [],
    nobles: [],
  }));

  return {
    stateVersion: 0,
    players: gamePlayers,
    currentPlayer: 0,
    gems: { ...INITIAL_GEMS_BY_PLAYER_COUNT[players.length] },
    nobles: shuffledNobles,
    cards: {
      level1: shuffledLevel1.slice(4),
      level2: shuffledLevel2.slice(4),
      level3: shuffledLevel3.slice(4),
    },
    visibleCards: {
      level1: shuffledLevel1.slice(0, 4),
      level2: shuffledLevel2.slice(0, 4),
      level3: shuffledLevel3.slice(0, 4),
    },
    isGameOver: false,
    winner: null,
    winners: [],
    log: [],
    availableNobles: [],
    showNobleSelection: false,
    pendingNobleSelectionPlayerId: null,
    debugMode,
  };
};

export const applyGameAction = (
  currentState: GameServerState,
  actorUserId: string,
  action: OnlineGameAction
): { state: GameServerState; error?: string } => {
  const state = cloneState(currentState);
  const actorPlayerIndex = state.players.findIndex(
    (player) => player.userId === actorUserId
  );

  if (actorPlayerIndex < 0) {
    return { state: currentState, error: "You are not part of this game." };
  }

  if (state.isGameOver) {
    return { state: currentState, error: "Game is already over." };
  }

  if (state.pendingNobleSelectionPlayerId) {
    if (action.type !== "select_noble") {
      return {
        state: currentState,
        error: "A noble selection is pending before the turn can continue.",
      };
    }

    if (state.pendingNobleSelectionPlayerId !== actorUserId) {
      return {
        state: currentState,
        error: "Only the active player can select a noble right now.",
      };
    }

    if (
      !Number.isInteger(action.nobleIndex) ||
      action.nobleIndex < 0 ||
      action.nobleIndex >= state.availableNobles.length
    ) {
      return { state: currentState, error: "Invalid noble selection." };
    }

    const selectedNoble = state.availableNobles[action.nobleIndex];
    claimNoble(state, state.players[actorPlayerIndex], selectedNoble);
    completeEndTurn(state);

    return finalizeActionState(state);
  }

  if (state.currentPlayer !== actorPlayerIndex) {
    return { state: currentState, error: "It is not your turn." };
  }

  const player = state.players[actorPlayerIndex];

  switch (action.type) {
    case "take_gems": {
      if (
        !isValidTokenMap(action.gems) ||
        (action.discard !== undefined && !isValidTokenMap(action.discard))
      ) {
        return { state: currentState, error: "Invalid token selection." };
      }

      const selectedGemCount = Object.values(action.gems).reduce(
        (sum, count) => sum + (count || 0),
        0
      );
      const uniqueGemsSelected = Object.values(action.gems).filter(
        (count) => (count || 0) > 0
      ).length;
      const totalPlayerGems = Object.values(player.gems).reduce(
        (sum, count) => sum + count,
        0
      );

      if (selectedGemCount <= 0) {
        return { state: currentState, error: "Select at least one gem." };
      }

      const excess = Math.max(
        0,
        totalPlayerGems + selectedGemCount - MAX_GEMS_PER_PLAYER
      );
      if (excess > 0 && !action.discard) {
        return { state: currentState, error: "You cannot hold more than 10 gems." };
      }

      if (selectedGemCount === 2 && uniqueGemsSelected === 1) {
        const selectedGem = Object.entries(action.gems).find(
          ([, count]) => count === 2
        )?.[0] as GemType | undefined;
        if (!selectedGem || state.gems[selectedGem] < 4) {
          return {
            state: currentState,
            error: "You can only take two of a gem when bank has at least 4.",
          };
        }
      } else if (selectedGemCount > 3 || selectedGemCount !== uniqueGemsSelected) {
        return {
          state: currentState,
          error: "Take up to three different gems or two of the same gem.",
        };
      }

      for (const [gem, count] of Object.entries(action.gems)) {
        const gemType = gem as GemType;
        const amount = count || 0;
        if (amount > 0) {
          if (gemType === "gold") {
            return { state: currentState, error: "Gold cannot be taken this way." };
          }

          if (state.gems[gemType] < amount) {
            return { state: currentState, error: `Not enough ${gemType} gems.` };
          }
        }
      }

      for (const [gem, count] of Object.entries(action.gems)) {
        const amount = count || 0;
        if (amount > 0) {
          const gemType = gem as GemType;
          player.gems[gemType] += amount;
          state.gems[gemType] -= amount;
        }
      }

      const discardError = discardTokens(
        state,
        player,
        action.discard ?? {},
        excess
      );
      if (discardError) {
        return { state: currentState, error: discardError };
      }

      appendLog(state, {
        playerIndex: actorPlayerIndex,
        type: "take_gems",
        gems: action.gems,
        ...(excess > 0 ? { discard: action.discard } : {}),
      });
      resolveNoblesAndTurn(state, actorPlayerIndex);
      return finalizeActionState(state);
    }

    case "purchase_card": {
      const levelKey = getLevelKey(action.level);
      const card = state.visibleCards[levelKey]?.[action.cardIndex];
      if (!card) {
        return { state: currentState, error: "Card does not exist." };
      }

      const didPurchase = handleCardPurchase(state, player, card);
      if (!didPurchase) {
        return { state: currentState, error: "You cannot afford that card." };
      }

      const replacementCard = state.cards[levelKey].shift();
      if (replacementCard) {
        state.visibleCards[levelKey][action.cardIndex] = replacementCard;
      } else {
        state.visibleCards[levelKey].splice(action.cardIndex, 1);
      }

      appendLog(state, {
        playerIndex: actorPlayerIndex,
        type: "purchase_card",
        card,
        level: action.level,
        cardIndex: action.cardIndex,
      });
      resolveNoblesAndTurn(state, actorPlayerIndex);
      return finalizeActionState(state);
    }

    case "reserve_card":
    case "reserve_deck": {
      const levelKey = getLevelKey(action.level);
      const deck = state.cards[levelKey];
      const fromDeck = action.type === "reserve_deck";
      const card = fromDeck
        ? deck?.[0]
        : state.visibleCards[levelKey]?.[action.cardIndex];
      if (!card) {
        return {
          state: currentState,
          error: fromDeck ? "That deck is empty." : "Card does not exist.",
        };
      }

      if (player.reservedCards.length >= MAX_RESERVED_CARDS) {
        return {
          state: currentState,
          error: "You cannot reserve more than 3 cards.",
        };
      }

      if (action.discard !== undefined && !isValidTokenMap(action.discard)) {
        return { state: currentState, error: "Invalid token selection." };
      }

      const { error, gainedGold } = reserveCard(
        state,
        player,
        fromDeck ? { ...card, faceDown: true } : card,
        action.discard
      );
      if (error) {
        return { state: currentState, error };
      }

      const nextFromDeck = deck.shift();
      if (!fromDeck) {
        if (nextFromDeck) {
          state.visibleCards[levelKey][action.cardIndex] = nextFromDeck;
        } else {
          state.visibleCards[levelKey].splice(action.cardIndex, 1);
        }
      }

      appendLog(state, {
        playerIndex: actorPlayerIndex,
        type: action.type,
        level: action.level,
        gainedGold,
        ...(fromDeck ? {} : { card, cardIndex: action.cardIndex }),
        ...(action.discard && countTokens(action.discard) > 0
          ? { discard: action.discard }
          : {}),
      });
      resolveNoblesAndTurn(state, actorPlayerIndex);
      return finalizeActionState(state);
    }

    case "purchase_reserved_card": {
      const card = player.reservedCards[action.cardIndex];
      if (!card) {
        return { state: currentState, error: "Reserved card does not exist." };
      }

      const didPurchase = handleCardPurchase(state, player, card);
      if (!didPurchase) {
        return {
          state: currentState,
          error: "You cannot afford that reserved card.",
        };
      }

      player.reservedCards.splice(action.cardIndex, 1);
      appendLog(state, {
        playerIndex: actorPlayerIndex,
        type: "purchase_reserved_card",
        card: player.purchasedCards[player.purchasedCards.length - 1],
        level: card.level,
      });
      resolveNoblesAndTurn(state, actorPlayerIndex);
      return finalizeActionState(state);
    }

    case "end_turn": {
      appendLog(state, { playerIndex: actorPlayerIndex, type: "end_turn" });
      resolveNoblesAndTurn(state, actorPlayerIndex);
      return finalizeActionState(state);
    }

    case "select_noble":
      return {
        state: currentState,
        error: "Noble selection is not active right now.",
      };

    default:
      return { state: currentState, error: "Unsupported action." };
  }
};

const redactCard = (card: Card): Card => ({
  level: card.level,
  points: 0,
  gem: "diamond",
  cost: {},
  faceDown: true,
  hidden: true,
});

/**
 * What one viewer may see. Deck order is never included, and face-down
 * reserves are redacted for everyone but their owner (or for everyone when no
 * viewer is given).
 */
export const toPublicGameState = (
  state: GameServerState,
  viewerUserId?: string
): GamePublicState => ({
  stateVersion: state.stateVersion,
  players: state.players.map((player) =>
    player.userId === viewerUserId
      ? player
      : {
          ...player,
          reservedCards: player.reservedCards.map((card) =>
            card.faceDown ? redactCard(card) : card
          ),
        }
  ),
  currentPlayer: state.currentPlayer,
  gems: state.gems,
  nobles: state.nobles,
  visibleCards: state.visibleCards,
  deckCounts: {
    level1: state.cards.level1.length,
    level2: state.cards.level2.length,
    level3: state.cards.level3.length,
  },
  isGameOver: state.isGameOver,
  winner: state.winner,
  winners: state.winners,
  stalemate: state.stalemate,
  log: state.log,
  availableNobles: state.availableNobles,
  showNobleSelection: state.showNobleSelection,
  pendingNobleSelectionPlayerId: state.pendingNobleSelectionPlayerId,
});

export type { GameServerState };
