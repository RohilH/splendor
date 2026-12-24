import { memo } from "react";
import { Pip } from "../../art/gems";
import { Portrait, patronOf } from "../../art/patrons";
import type { Noble } from "../../../shared/onlineTypes";
import { SUITS, type Suit } from "../../game/rules";

export const nobleLabel = (noble: Noble): string =>
  `${patronOf(noble.id).name}, ${noble.points} points, visits whoever has ${SUITS.filter((gem) => noble.requirements[gem])
    .map((gem) => `${noble.requirements[gem]} ${gem}`)
    .join(", ")} bonuses`;

/** Requirements the viewer already meets are ticked. */
export const NobleTile = memo(({ noble, bonuses }: { noble: Noble; bonuses?: Record<Suit, number> }) => (
  <span className="noble">
    <Portrait id={noble.id} className="noble-portrait" />
    <span className="noble-points">{noble.points}</span>
    <span className="noble-needs">
      {SUITS.filter((gem) => (noble.requirements[gem] ?? 0) > 0).map((gem) => {
        const need = noble.requirements[gem] ?? 0;
        const met = (bonuses?.[gem] ?? 0) >= need;
        return <Pip key={gem} gem={gem} value={met ? "✓" : need} className={met ? "is-met" : ""} />;
      })}
    </span>
  </span>
));
NobleTile.displayName = "NobleTile";
