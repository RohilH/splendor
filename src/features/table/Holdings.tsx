import { Gem } from "../../art/gems";
import type { OnlinePlayer } from "../../../shared/onlineTypes";
import { SUITS, TOKENS, bonusesOf, type TokenMap } from "../../game/rules";

/**
 * One column per gem: the card on top is a permanent bonus, the gem below is
 * tokens in hand. Gold has no bonus card.
 */
export const Holdings = ({
  player,
  staged,
  anchors,
}: {
  player: OnlinePlayer;
  staged?: TokenMap;
  anchors?: boolean;
}) => {
  const bonuses = bonusesOf(player);
  return (
    <ul className="holdings" aria-label="Bonuses and tokens">
      {TOKENS.map((gem) => {
        const tokens = player.gems[gem];
        const bonus = gem === "gold" ? 0 : bonuses[gem];
        const extra = staged?.[gem] ?? 0;
        return (
          <li key={gem} className={`holding suit-${gem}`} data-anchor={anchors ? `me:${gem}` : undefined}>
            <span className="sr-only">
              {`${gem}: ${gem === "gold" ? "" : `${bonus} bonus, `}${tokens} token${tokens === 1 ? "" : "s"}`}
            </span>
            {gem !== "gold" && (
              <span key={`b${bonus}`} className={`bonus ${bonus === 0 ? "is-zero" : "pop"}`} aria-hidden="true">
                {bonus}
              </span>
            )}
            <span className={`tokens ${tokens + extra === 0 ? "is-zero" : ""}`} aria-hidden="true">
              <Gem gem={gem} />
              <b key={tokens + extra} className={`${tokens + extra > 0 ? "pop" : ""} ${extra > 0 ? "is-staged" : ""}`}>
                {tokens + extra}
              </b>
            </span>
          </li>
        );
      })}
    </ul>
  );
};

/** The five bonus counts on their own, for tight spaces. */
export const BonusStrip = ({ player }: { player: OnlinePlayer }) => {
  const bonuses = bonusesOf(player);
  return (
    <span className="bonus-strip" aria-hidden="true">
      {SUITS.map((gem) => (
        <span key={gem} className={`bonus suit-${gem} ${bonuses[gem] === 0 ? "is-zero" : ""}`}>
          {bonuses[gem]}
        </span>
      ))}
    </span>
  );
};
