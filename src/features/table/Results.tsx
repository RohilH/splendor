import type { ReactNode } from "react";
import { Gem } from "../../art/gems";
import { Icon } from "../../art/icons";
import type { GamePublicState } from "../../../shared/onlineTypes";
import { plural } from "../../game/describe";
import { SUITS, standings } from "../../game/rules";
import { Sheet } from "../../ui/Sheet";

const Shower = () => (
  <div className="shower" aria-hidden="true">
    {Array.from({ length: 22 }, (_, i) => (
      <span
        key={i}
        style={{
          left: `${(i * 37) % 100}%`,
          animationDelay: `${(i % 11) * 0.17}s`,
          animationDuration: `${2.2 + (i % 5) * 0.35}s`,
        }}
      >
        <Gem gem={i % 6 === 0 ? "gold" : SUITS[i % 5]} />
      </span>
    ))}
  </div>
);

interface ResultsProps {
  game: GamePublicState;
  /** Seat to call "You", when this screen belongs to one person. */
  me: number | null;
  badges: ReactNode[];
  actions: ReactNode;
  onClose: () => void;
}

export const Results = ({ game, me, badges, actions, onClose }: ResultsProps) => {
  const rows = standings(game);
  const winners = rows.filter((row) => row.won);
  const names = winners.map((row) => (row.index === me ? "You" : game.players[row.index].name));
  const title =
    winners.length > 1
      ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} share the win`
      : names[0] === "You"
        ? "You win"
        : `${names[0] ?? "Nobody"} wins`;
  const runnerUp = rows[winners.length];
  const byCards = winners.length === 1 && runnerUp?.points === winners[0].points;
  return (
    <Sheet title={title} className="results" onClose={onClose} footer={actions}>
      <Shower />
      <p>
        {game.stalemate && "Nobody could make another move, so the highest score wins. "}
        {byCards
          ? `Level on points, so the smaller collection wins: ${plural(winners[0].cards, "card")} against ${runnerUp.cards}.`
          : winners.length > 1
            ? "Level on points and on cards bought, so the win is shared."
            : `${plural(winners[0]?.points ?? 0, "point")} from ${plural(winners[0]?.cards ?? 0, "card")}.`}
      </p>
      <table className="scores">
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">From cards</th>
            <th scope="col">From nobles</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.index} className={row.won ? "is-winner" : ""}>
              <th scope="row">
                <span className="score-player">
                  <span className="rank">{row.won ? <Icon name="crown" /> : row.rank}</span>
                  <span className="score-name">
                    {game.players[row.index].name}
                    <small>
                      {badges[row.index]} {plural(row.cards, "card")}
                    </small>
                  </span>
                </span>
              </th>
              <td>{row.cardPoints}</td>
              <td>{row.noblePoints}</td>
              <td className="score-total">{row.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Sheet>
  );
};
