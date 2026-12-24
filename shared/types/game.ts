export type GemType =
  | "diamond"
  | "sapphire"
  | "emerald"
  | "ruby"
  | "onyx"
  | "gold";

export type Gems = Record<GemType, number>;

export interface Card {
  level: 1 | 2 | 3;
  points: number;
  gem: Exclude<GemType, "gold">;
  cost: Partial<Record<Exclude<GemType, "gold">, number>>;
  /** Set on a card reserved blind from a deck; only its owner may see it. */
  faceDown?: boolean;
  /**
   * Set when this is a redacted placeholder for an opponent's face-down
   * reserve. Only `level` is meaningful; the other fields are dummies.
   */
  hidden?: boolean;
}

export interface Noble {
  /**
   * Stable identity for a noble tile. Game state is deep-cloned (and sent over
   * the wire) between actions, so nobles must be matched by id rather than by
   * object reference when they are claimed and removed from the board.
   */
  id: string;
  points: number;
  requirements: Partial<Record<Exclude<GemType, "gold">, number>>;
}
