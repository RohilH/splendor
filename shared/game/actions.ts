import type { GemType } from "../types/game";

export type OnlineGameAction =
  | {
      type: "take_gems";
      gems: Partial<Record<GemType, number>>;
      /** Tokens returned to get back to 10. Must be exactly the excess. */
      discard?: Partial<Record<GemType, number>>;
    }
  | {
      type: "purchase_card";
      level: 1 | 2 | 3;
      cardIndex: number;
    }
  | {
      type: "reserve_card";
      level: 1 | 2 | 3;
      cardIndex: number;
      /**
       * At 10 tokens, return exactly one to receive the gold token. Omit it to
       * reserve without taking gold.
       */
      discard?: Partial<Record<GemType, number>>;
    }
  | {
      /** Reserve the unseen top card of a deck. */
      type: "reserve_deck";
      level: 1 | 2 | 3;
      discard?: Partial<Record<GemType, number>>;
    }
  | {
      type: "purchase_reserved_card";
      cardIndex: number;
    }
  | {
      type: "end_turn";
    }
  | {
      type: "select_noble";
      nobleIndex: number;
    };
