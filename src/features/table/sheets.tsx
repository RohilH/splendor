import { memo, useState, type ReactNode } from "react";
import { Gem, GEM_LABEL, Pip } from "../../art/gems";
import { Icon } from "../../art/icons";
import { patronOf } from "../../art/patrons";
import type { Card, GamePublicState, Noble, OnlinePlayer } from "../../../shared/onlineTypes";
import { describeCard, plural } from "../../game/describe";
import { TOKENS, SUITS, bonusesOf, pointsOf, quote, total, type TokenMap } from "../../game/rules";
import { Sheet } from "../../ui/Sheet";
import { CardBack, CardFace } from "./CardFace";
import { Holdings } from "./Holdings";
import { NobleTile, nobleLabel } from "./NobleTile";
import { MoveLine } from "./MoveLine";

export type CardSpot =
  | { from: "board"; level: 1 | 2 | 3; index: number; card: Card }
  | { from: "deck"; level: 1 | 2 | 3 }
  | { from: "reserve"; index: number; card: Card };

interface CardSheetProps {
  spot: CardSpot;
  player: OnlinePlayer;
  /** Why the viewer cannot act at all right now, e.g. not their turn. */
  blocked: string | null;
  reserveBlocked: string | null;
  bankGold: number;
  deckCount: number;
  onBuy: () => void;
  onReserve: () => void;
  onClose: () => void;
}

export const CardSheet = ({
  spot,
  player,
  blocked,
  reserveBlocked,
  bankGold,
  deckCount,
  onBuy,
  onReserve,
  onClose,
}: CardSheetProps) => {
  const reserveButton = (
    <button
      type="button"
      className={`button ${spot.from === "deck" ? "button-primary" : ""}`}
      disabled={!!(blocked ?? reserveBlocked)}
      onClick={onReserve}
    >
      Reserve
      <span className="button-note">
        {bankGold > 0 ? (
          <>
            +<Pip gem="gold" value={1} />
          </>
        ) : (
          "no gold left"
        )}
      </span>
    </button>
  );

  if (spot.from === "deck") {
    return (
      <Sheet title={`Level ${spot.level} deck`} size="small" onClose={onClose} footer={reserveButton}>
        <div className="card-detail">
          <div className="card-detail-art">
            <CardBack level={spot.level} count={deckCount} />
          </div>
          <div className="card-detail-text">
            <p>
              {plural(deckCount, "card")} left. Reserve the top one unseen: only you find out what it is, and it is
              yours to buy later.
            </p>
            {(blocked ?? reserveBlocked) && <p className="notice">{blocked ?? reserveBlocked}</p>}
          </div>
        </div>
      </Sheet>
    );
  }

  const { card } = spot;
  const price = quote(player, card);
  const free = price.lines.every((line) => line.net === 0);
  const shorts = price.lines.filter((line) => line.short > 0);
  const notice = blocked ?? (spot.from === "board" ? reserveBlocked : null);
  return (
    <Sheet
      title={`Level ${card.level} ${GEM_LABEL[card.gem].toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          {spot.from === "board" && reserveButton}
          <button
            type="button"
            className="button button-primary"
            disabled={!!blocked || !price.affordable}
            onClick={onBuy}
          >
            Buy
            {price.affordable && (
              <span className="button-note">
                {free
                  ? "free"
                  : price.lines
                      .filter((line) => line.pay > 0)
                      .map((line) => <Pip key={line.gem} gem={line.gem} value={line.pay} />)}
                {price.goldPaid > 0 && <Pip gem="gold" value={price.goldPaid} />}
              </span>
            )}
          </button>
        </>
      }
    >
      <div className="card-detail">
        <div className="card-detail-art" role="img" aria-label={describeCard(card)}>
          <CardFace card={card} />
        </div>
        <div className="card-detail-text">
          <p className="card-gives">
            Gives <Gem gem={card.gem} />{" "}
            <b>
              1 {card.gem} bonus{card.points > 0 ? ` and ${plural(card.points, "point")}` : ""}
            </b>
          </p>
          <table className="price">
            <thead>
              <tr>
                <th scope="col">Cost</th>
                <th scope="col">Bonus</th>
                <th scope="col">You have</th>
                <th scope="col">Short</th>
              </tr>
            </thead>
            <tbody>
              {price.lines.map((line) => (
                <tr key={line.gem}>
                  <th scope="row">
                    <Gem gem={line.gem} />
                    {line.cost} <span className="price-name">{line.gem}</span>
                  </th>
                  <td>{line.bonus > 0 ? `−${line.bonus}` : "–"}</td>
                  <td>{line.net === 0 ? "–" : `${player.gems[line.gem]} of ${line.net}`}</td>
                  <td className={line.short > 0 ? "is-short" : "is-fine"}>{line.short > 0 ? line.short : "✓"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`verdict ${price.affordable ? "is-good" : ""}`}>
            {price.affordable
              ? price.goldPaid > 0
                ? `You can buy this with ${price.goldPaid} gold filling the gap.`
                : "You can buy this now."
              : `${plural(price.missing, "token")} short: you lack ${shorts
                  .map((line) => `${line.short} ${line.gem}`)
                  .join(", ")}${price.goldPaid > 0 ? ` and your ${price.goldPaid} gold covers only part` : ""}.`}
          </p>
          {notice && <p className="notice">{notice}</p>}
        </div>
      </div>
    </Sheet>
  );
};

interface DiscardSheetProps {
  /** Holdings after the gain, i.e. everything that could go back. */
  pool: TokenMap;
  gained: TokenMap;
  count: number;
  /** Offered when reserving at the limit: keep all ten and forgo the gold. */
  onSkipGold?: () => void;
  onConfirm: (discard: TokenMap) => void;
  onClose: () => void;
}

export const DiscardSheet = ({ pool, gained, count, onSkipGold, onConfirm, onClose }: DiscardSheetProps) => {
  const [picked, setPicked] = useState<TokenMap>({});
  const left = count - total(picked);
  const change = (gem: keyof TokenMap, by: number) =>
    setPicked((now) => ({ ...now, [gem]: (now[gem] ?? 0) + by }));
  return (
    <Sheet
      title={`Return ${plural(count, "token")}`}
      className="discard"
      onClose={onClose}
      footer={
        <>
          {onSkipGold && (
            <button type="button" className="button" onClick={onSkipGold}>
              Skip the gold
            </button>
          )}
          <button type="button" className="button button-primary" disabled={left !== 0} onClick={() => onConfirm(picked)}>
            {left > 0 ? `Pick ${left} more` : "Return and finish"}
          </button>
        </>
      }
    >
      <p>Ten tokens is the limit. Tap what you want to give back.</p>
      <ul className="discard-grid">
        {TOKENS.filter((gem) => (pool[gem] ?? 0) > 0).map((gem) => {
          const giving = picked[gem] ?? 0;
          const keeping = (pool[gem] ?? 0) - giving;
          return (
            <li key={gem} className={giving > 0 ? "is-picked" : ""}>
              <button
                type="button"
                className="discard-token"
                disabled={left === 0 || keeping === 0}
                aria-label={`Return a ${gem}. Keeping ${keeping}, returning ${giving}.`}
                onClick={() => change(gem, 1)}
              >
                <Gem gem={gem} />
                <b>{keeping}</b>
                {(gained[gem] ?? 0) > 0 && <small>new</small>}
              </button>
              {giving > 0 && (
                <button
                  type="button"
                  className="discard-back"
                  aria-label={`Keep a ${gem} after all`}
                  onClick={() => change(gem, -1)}
                >
                  <Icon name="undo" />
                  {giving}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
};

export const NobleChoice = ({ nobles, onPick }: { nobles: Noble[]; onPick: (index: number) => void }) => (
  <Sheet title={`${nobles.length === 2 ? "Two" : "Several"} nobles want to visit`} className="noble-choice">
    <p>Only one can come this turn. Anyone left stays on the board and may visit later.</p>
    <div className="noble-choice-row">
      {nobles.map((noble, index) => (
        <button
          key={noble.id}
          type="button"
          className="noble-choice-button"
          aria-label={`Choose ${nobleLabel(noble)}`}
          onClick={() => onPick(index)}
        >
          <NobleTile noble={noble} />
          <b>{patronOf(noble.id).name}</b>
          <small>{patronOf(noble.id).title}</small>
        </button>
      ))}
    </div>
  </Sheet>
);

export const NobleSheet = ({ noble, player, onClose }: { noble: Noble; player: OnlinePlayer; onClose: () => void }) => {
  const bonuses = bonusesOf(player);
  const needs = SUITS.map((gem) => ({ gem, need: noble.requirements[gem] ?? 0 })).filter(({ need }) => need > 0);
  const missing = needs.filter(({ gem, need }) => bonuses[gem] < need);
  return (
    <Sheet title={patronOf(noble.id).name} size="small" onClose={onClose}>
      <div className="card-detail">
        <div className="card-detail-art is-noble">
          <NobleTile noble={noble} bonuses={bonuses} />
        </div>
        <div className="card-detail-text">
          <p>
            <b>{patronOf(noble.id).title}.</b> Brings {plural(noble.points, "point")} to the first player with these
            card bonuses. The visit is automatic and costs nothing.
          </p>
          <ul className="noble-progress">
            {needs.map(({ gem, need }) => (
              <li key={gem}>
                <Gem gem={gem} /> {Math.min(bonuses[gem], need)} of {need} {gem}
              </li>
            ))}
          </ul>
          <p className="verdict">
            {missing.length === 0
              ? "You qualify."
              : `Still needed: ${missing.map(({ gem, need }) => `${need - bonuses[gem]} ${gem}`).join(", ")}.`}
          </p>
        </div>
      </div>
    </Sheet>
  );
};

export const PlayerSheet = ({ player, note, onClose }: { player: OnlinePlayer; note?: ReactNode; onClose: () => void }) => {
  const cards = SUITS.flatMap((gem) =>
    player.purchasedCards.filter((card) => card.gem === gem).sort((a, b) => b.points - a.points),
  );
  return (
    <Sheet title={player.name} size="large" onClose={onClose}>
      <div className="player-sheet">
        <p className="player-facts">
          <b>{plural(pointsOf(player), "point")}</b>
          <span>{total(player.gems)} of 10 tokens</span>
          <span>{plural(cards.length, "card")}</span>
          {note}
        </p>
        <Holdings player={player} />
        <h3>Reserved ({player.reservedCards.length} of 3)</h3>
        {player.reservedCards.length === 0 ? (
          <p className="muted">Nothing reserved.</p>
        ) : (
          <ul className="mini-cards">
            {player.reservedCards.map((card, i) => (
              <li key={i} role="img" aria-label={card.faceDown ? `Level ${card.level} card, face down` : describeCard(card)}>
                {card.hidden || card.faceDown ? <CardBack level={card.level} /> : <CardFace card={card} />}
              </li>
            ))}
          </ul>
        )}
        {player.nobles.length > 0 && (
          <>
            <h3>Nobles</h3>
            <ul className="mini-cards">
              {player.nobles.map((noble) => (
                <li key={noble.id} className="is-noble" role="img" aria-label={nobleLabel(noble)}>
                  <NobleTile noble={noble} />
                </li>
              ))}
            </ul>
          </>
        )}
        <h3>Cards bought</h3>
        {cards.length === 0 ? (
          <p className="muted">None yet.</p>
        ) : (
          <ul className="mini-cards">
            {cards.map((card, i) => (
              <li key={i} role="img" aria-label={describeCard(card)}>
                <CardFace card={card} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
};

/** Every move so far, newest first. */
export const LogList = memo(({ game }: { game: GamePublicState }) => {
  const entries = [...game.log].reverse();
  return entries.length === 0 ? (
    <p className="muted">Moves will show up here.</p>
  ) : (
    <ol className="log-list">
      {entries.map((entry) => (
        <li key={entry.seq}>
          <MoveLine entry={entry} name={game.players[entry.playerIndex]?.name ?? "Someone"} />
        </li>
      ))}
    </ol>
  );
});
LogList.displayName = "LogList";
