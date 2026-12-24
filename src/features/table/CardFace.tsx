import { memo } from "react";
import { CardBackArt, CardScene } from "../../art/CardScene";
import { Gem, Pip } from "../../art/gems";
import { Icon } from "../../art/icons";
import type { Card } from "../../../shared/onlineTypes";
import { SUITS, type Suit } from "../../game/rules";

const NO_BONUSES: Record<Suit, number> = { diamond: 0, sapphire: 0, emerald: 0, ruby: 0, onyx: 0 };

/** Printed face. With `bonuses`, costs already covered by them are ticked off. */
export const CardFace = memo(
  ({ card, bonuses = NO_BONUSES, affordable }: { card: Card; bonuses?: Record<Suit, number>; affordable?: boolean }) => {
    const costs = SUITS.filter((gem) => (card.cost[gem] ?? 0) > 0);
    return (
    <span className={`face suit-${card.gem} ${affordable ? "is-affordable" : ""}`}>
      <span className="face-art">
        <CardScene card={card} compact={costs.length === 4} />
        {card.points > 0 && <span className="face-points">{card.points}</span>}
        <span className="face-gem">
          <Gem gem={card.gem} />
        </span>
        {affordable && (
          <span className="face-tick">
            <Icon name="check" />
          </span>
        )}
      </span>
      <span className="face-cost">
        {costs.map((gem) => {
          const net = Math.max(0, (card.cost[gem] ?? 0) - bonuses[gem]);
          return <Pip key={gem} gem={gem} value={net > 0 ? net : "✓"} className={net > 0 ? "" : "is-covered"} />;
        })}
      </span>
    </span>
    );
  },
);
CardFace.displayName = "CardFace";

const ROMAN = { 1: "I", 2: "II", 3: "III" } as const;

export const CardBack = memo(({ level, count }: { level: 1 | 2 | 3; count?: number }) => (
  <span className="face face-back">
    <CardBackArt level={level} className="face-back-art" />
    <span className="face-back-level">{ROMAN[level]}</span>
    {count !== undefined && <span className="face-back-count">{count}</span>}
  </span>
));
CardBack.displayName = "CardBack";
