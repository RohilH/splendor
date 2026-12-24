import { Gem } from "../../art/gems";
import { patronOf } from "../../art/patrons";
import type { GameLogEntry } from "../../../shared/onlineTypes";
import { describeEntry } from "../../game/describe";
import { TOKENS, type TokenMap } from "../../game/rules";

const Tokens = ({ tokens }: { tokens: TokenMap }) => (
  <span className="move-gems">
    {TOKENS.flatMap((gem) =>
      Array.from({ length: tokens[gem] ?? 0 }, (_, i) => <Gem key={`${gem}${i}`} gem={gem} />),
    )}
  </span>
);

/** A move as a short picture sentence; screen readers get the full text. */
export const MoveLine = ({ entry, name }: { entry: GameLogEntry; name: string }) => {
  const card = entry.card && (
    <span className={`move-card suit-${entry.card.gem}`}>
      <Gem gem={entry.card.gem} />
      {entry.card.points > 0 && <b>{entry.card.points}</b>}
    </span>
  );
  return (
    <span className="move">
      <span className="sr-only">{`${name} ${describeEntry(entry)}`}</span>
      <span className="move-visual" aria-hidden="true">
        <b className="move-name">{name}</b>
        {entry.type === "take_gems" && (
          <>
            took <Tokens tokens={entry.gems ?? {}} />
          </>
        )}
        {(entry.type === "purchase_card" || entry.type === "purchase_reserved_card") && <>bought {card}</>}
        {entry.type === "reserve_card" && <>reserved {card}</>}
        {entry.type === "reserve_deck" && <>drew from deck {"I".repeat(entry.level ?? 1)}</>}
        {entry.gainedGold && <Tokens tokens={{ gold: 1 }} />}
        {entry.discard && (
          <>
            returned <Tokens tokens={entry.discard} />
          </>
        )}
        {entry.type === "end_turn" && "passed"}
        {(entry.type === "noble" || entry.type === "select_noble") && (
          <>won over {entry.noble ? patronOf(entry.noble.id).name : "a noble"}</>
        )}
      </span>
    </span>
  );
};
