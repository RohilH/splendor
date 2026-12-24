import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Gem, GEM_LABEL } from "../../art/gems";
import { Icon } from "../../art/icons";
import type { BotDifficulty, Card, GamePublicState, GemType, OnlineGameAction } from "../../../shared/onlineTypes";
import { BOT_INFO } from "../../game/bots";
import { describeCard, describeEntry, plural } from "../../game/describe";
import {
  MAX_RESERVED,
  MAX_TOKENS,
  SUITS,
  TOKENS,
  bonusesOf,
  canDoAnything,
  excessAfter,
  finalRound,
  pointsOf,
  quote,
  total,
  whyNotReserve,
  whyNotStage,
  type TokenMap,
} from "../../game/rules";
import { useSettings } from "../../lib/settings";
import { play } from "../../lib/sound";
import { DifficultyBadge } from "../../ui/DifficultyBadge";
import { Confirm, Sheet } from "../../ui/Sheet";
import { HowToPlay } from "../home/HowToPlay";
import { CardBack, CardFace } from "./CardFace";
import { useFlights } from "./flights";
import { useGameKey } from "./useGameKey";
import { BonusStrip, Holdings } from "./Holdings";
import { MoveLine } from "./MoveLine";
import { NobleTile, nobleLabel } from "./NobleTile";
import { Results } from "./Results";
import { CardSheet, DiscardSheet, LogList, NobleChoice, NobleSheet, PlayerSheet, type CardSpot } from "./sheets";

const LEVELS = [3, 2, 1] as const;

export interface SeatInfo {
  bot?: BotDifficulty;
  /** Short state worth showing next to the name, such as "Away". */
  note?: string;
}

export interface TableProps {
  game: GamePublicState;
  /** Whose holdings sit at the bottom, and who acts from this screen. */
  viewer: number;
  /** This screen belongs to one person ("You"), not to whoever holds it. */
  personal: boolean;
  seats: SeatInfo[];
  /** A move is on its way; taps wait for it. */
  busy?: boolean;
  onAction: (action: OnlineGameAction) => string | undefined;
  secondsLeft?: number | null;
  /** Set when a computer is playing for the viewer; hands the seat back. */
  onResume?: () => void;
  banner?: ReactNode;
  menuItems: ReactNode;
  resultActions: ReactNode;
}

type Open =
  | { sheet: "card"; spot: CardSpot }
  | { sheet: "discard"; action: OnlineGameAction; gained: TokenMap; count: number; optional: boolean }
  | { sheet: "player"; index: number }
  | { sheet: "noble"; id: string }
  | { sheet: "menu" | "log" | "help" | "pass" };

const cardKey = (card: Card) =>
  `${card.level}${card.gem}${card.points}${SUITS.map((gem) => card.cost[gem] ?? 0).join("")}`;

const SeatBadge = ({ seat }: { seat: SeatInfo }) => (
  <>
    {seat.bot && <DifficultyBadge level={seat.bot} />}
    {seat.note && <span className="seat-note">{seat.note}</span>}
  </>
);

/** Every game gets a fresh table: no leftover choices, dialogs or animations. */
export const Table = (props: TableProps) => <GameTable key={useGameKey(props.game)} {...props} />;

const GameTable = ({
  game,
  viewer,
  personal,
  seats,
  busy,
  onAction,
  secondsLeft,
  onResume,
  banner,
  menuItems,
  resultActions,
}: TableProps) => {
  const [staged, setStaged] = useState<TokenMap>({});
  const [open, setOpen] = useState<Open | null>(null);
  const [message, setMessage] = useState<{ text: string; id: number } | null>(null);
  const [showResults, setShowResults] = useState(false);
  const { root, layer } = useFlights(game, viewer);
  const { sound, toggleSound } = useSettings();

  const me = game.players[viewer];
  const active = game.players[game.currentPlayer];
  const activeIsBot = !!seats[game.currentPlayer]?.bot;
  const choosing = game.showNobleSelection && game.pendingNobleSelectionPlayerId === me.userId;
  const myTurn = !game.isGameOver && game.currentPlayer === viewer && !game.showNobleSelection;
  const canAct = myTurn && !busy;
  const bonuses = bonusesOf(me);
  const stagedCount = total(staged);
  const ending = finalRound(game);
  const last = game.log[game.log.length - 1];
  const stuck = myTurn && !canDoAnything(game, me);
  const close = () => setOpen(null);

  const say = useCallback((text: string) => setMessage({ text, id: Date.now() }), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 3600);
    return () => clearTimeout(timer);
  }, [message]);

  // Anything half-chosen belongs to the turn it was chosen in.
  const turnKey = `${game.stateVersion}:${viewer}`;
  const [seenTurn, setSeenTurn] = useState(turnKey);
  if (seenTurn !== turnKey) {
    setSeenTurn(turnKey);
    if (stagedCount > 0) setStaged({});
    if (open?.sheet === "discard" || open?.sheet === "pass" || open?.sheet === "card") setOpen(null);
  }

  const wasMyTurn = useRef(false);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current && game.log.length > 0) play("turn");
    wasMyTurn.current = myTurn;
  }, [myTurn, game.log.length]);

  useEffect(() => {
    if (!game.isGameOver) {
      setShowResults(false);
      return;
    }
    const timer = setTimeout(() => {
      setOpen(null);
      setShowResults(true);
      play("win");
    }, 1300);
    return () => clearTimeout(timer);
  }, [game.isGameOver]);

  const refuse = (problem: string) => {
    play("error");
    say(problem);
  };

  const act = (action: OnlineGameAction) => {
    const problem = onAction(action);
    if (problem) {
      refuse(problem);
      return;
    }
    setStaged({});
    setOpen(null);
  };

  const stage = (gem: GemType) => {
    const problem = game.isGameOver
      ? "The game is over."
      : !myTurn
        ? `Wait for ${active.name} to finish.`
        : busy
          ? "One moment, sending your move."
          : whyNotStage(game.gems, staged, gem);
    if (problem) {
      refuse(problem);
      return;
    }
    play("tap");
    setMessage(null);
    setStaged((now) => ({ ...now, [gem]: (now[gem] ?? 0) + 1 }));
  };

  const unstage = (gem: GemType) => {
    play("tap");
    setStaged((now) => ({ ...now, [gem]: Math.max(0, (now[gem] ?? 0) - 1) }));
  };

  const takeStaged = () => {
    const gems = Object.fromEntries(Object.entries(staged).filter(([, count]) => count > 0)) as TokenMap;
    const action: OnlineGameAction = { type: "take_gems", gems };
    const count = excessAfter(me, stagedCount);
    if (count > 0) setOpen({ sheet: "discard", action, gained: gems, count, optional: false });
    else act(action);
  };

  const reserve = (spot: CardSpot) => {
    if (spot.from === "reserve") return;
    const action: OnlineGameAction =
      spot.from === "deck"
        ? { type: "reserve_deck", level: spot.level }
        : { type: "reserve_card", level: spot.level, cardIndex: spot.index };
    const count = game.gems.gold > 0 ? excessAfter(me, 1) : 0;
    if (count > 0) setOpen({ sheet: "discard", action, gained: { gold: 1 }, count, optional: true });
    else act(action);
  };

  const buy = (spot: CardSpot) => {
    if (spot.from === "board") act({ type: "purchase_card", level: spot.level, cardIndex: spot.index });
    if (spot.from === "reserve") act({ type: "purchase_reserved_card", cardIndex: spot.index });
  };

  const blocked = game.isGameOver
    ? "The game is over."
    : !myTurn
      ? `Wait for ${active.name} to finish their turn.`
      : busy
        ? "Sending your last move."
        : null;

  const doing = game.showNobleSelection ? "is choosing a noble" : activeIsBot ? "is thinking" : "is playing";
  const status = game.isGameOver
    ? "Game over"
    : myTurn || choosing
      ? personal
        ? "Your turn"
        : `${me.name}'s turn`
      : `${active.name} ${doing}`;

  const timed = typeof secondsLeft === "number" && !game.isGameOver;
  const nobleShown = open?.sheet === "noble" ? game.nobles.find((noble) => noble.id === open.id) : undefined;

  return (
    <div ref={root} className={`table players-${game.players.length} ${myTurn ? "is-my-turn" : ""}`}>
      <h1 className="sr-only">Game table</h1>
      <button type="button" className="icon-button area-menu" aria-label="Menu" onClick={() => setOpen({ sheet: "menu" })}>
        <Icon name="menu" />
      </button>

      <div className="area-status status" key={`${game.currentPlayer}-${game.isGameOver}`}>
        <p className="status-turn">
          <span className="status-text">{timed && !myTurn && !choosing ? active.name : status}</span>
          {(activeIsBot || (timed && !myTurn && !choosing)) && !game.isGameOver && (
            <span className="thinking" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          )}
          {timed && (
            <span className={`timer ${secondsLeft <= 10 ? "is-low" : ""}`} role="timer" aria-label={`${secondsLeft} seconds left`}>
              {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
            </span>
          )}
        </p>
        <p className="status-line">
          {ending ? (
            <b className="status-final">
              Final round: {ending.leader === me && personal ? "you have" : `${ending.leader.name} has`} {pointsOf(ending.leader)}
            </b>
          ) : last ? (
            <MoveLine
              entry={last}
              name={personal && last.playerIndex === viewer ? "You" : game.players[last.playerIndex].name}
            />
          ) : (
            "First to 15 points"
          )}
        </p>
      </div>

      <button type="button" className="icon-button area-log" aria-label="All moves" onClick={() => setOpen({ sheet: "log" })}>
        <Icon name="log" />
      </button>

      <ul className="area-rivals rivals" aria-label="Other players">
        {game.players.map((player, index) => {
          if (index === viewer) return null;
          const tokens = total(player.gems);
          const seat = seats[index] ?? {};
          const notes = [seat.bot && `${BOT_INFO[seat.bot].label} computer`, seat.note].filter(Boolean).join(", ");
          return (
            <li key={player.userId}>
              <button
                type="button"
                className={`rival ${index === game.currentPlayer && !game.isGameOver ? "is-active" : ""}`}
                data-anchor={`seat:${index}`}
                aria-label={`${player.name}${notes ? `, ${notes}` : ""}: ${plural(pointsOf(player), "point")}, ${plural(tokens, "token")}, ${player.reservedCards.length} reserved. Show holdings.`}
                onClick={() => setOpen({ sheet: "player", index })}
              >
                <b className="rival-name">{player.name}</b>
                <span className="points" key={pointsOf(player)}>
                  {pointsOf(player)}
                </span>
                <BonusStrip player={player} />
                <span className="rival-counts" aria-hidden="true">
                  <SeatBadge seat={seat} />
                  <span className={tokens >= MAX_TOKENS ? "is-full" : ""}>
                    <i className="dot" />
                    {tokens}
                  </span>
                  <span>
                    <Icon name="bookmark" />
                    {player.reservedCards.length}
                  </span>
                  {player.nobles.length > 0 && (
                    <span>
                      <Icon name="crown" />
                      {player.nobles.length}
                    </span>
                  )}
                </span>
                <span className="rival-holdings" aria-hidden="true">
                  <Holdings player={player} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <ul className="area-nobles nobles" aria-label="Nobles">
        {game.nobles.map((noble) => (
          <li key={noble.id}>
            <button
              type="button"
              data-anchor={`noble:${noble.id}`}
              aria-label={nobleLabel(noble)}
              onClick={() => setOpen({ sheet: "noble", id: noble.id })}
            >
              <NobleTile noble={noble} bonuses={bonuses} />
            </button>
          </li>
        ))}
        {game.nobles.length === 0 && <li className="nobles-empty">All nobles won</li>}
      </ul>

      <div className="area-board board">
        <div className="board-grid" role="group" aria-label="Cards for sale">
          {LEVELS.map((level) => {
            const cards = game.visibleCards[`level${level}`];
            const count = game.deckCounts[`level${level}`];
            return [
              <button
                key={`deck${level}`}
                type="button"
                className={`slot slot-deck ${count === 0 ? "is-empty" : ""}`}
                data-anchor={`deck:${level}`}
                disabled={count === 0}
                aria-label={count === 0 ? `Level ${level} deck, empty` : `Level ${level} deck, ${count} left. Reserve the top card.`}
                onClick={() => setOpen({ sheet: "card", spot: { from: "deck", level } })}
              >
                {count > 0 ? <CardBack level={level} count={count} /> : <span className="slot-empty">Empty</span>}
              </button>,
              ...[0, 1, 2, 3].map((index) => {
                const card = cards[index];
                const anchor = `slot:${level}:${index}`;
                if (!card) return <span key={anchor} className="slot is-empty" data-anchor={anchor} />;
                const affordable = !game.isGameOver && quote(me, card).affordable;
                return (
                  <span key={anchor} className="slot" data-anchor={anchor}>
                    <button
                      key={cardKey(card)}
                      type="button"
                      className="slot-card"
                      style={{ animationDelay: game.log.length === 0 ? `${(3 - level) * 90 + index * 45}ms` : "260ms" }}
                      aria-label={`${describeCard(card)}${affordable ? ". You can afford it" : ""}`}
                      onClick={() => setOpen({ sheet: "card", spot: { from: "board", level, index, card } })}
                    >
                      <CardFace card={card} affordable={affordable} />
                    </button>
                  </span>
                );
              }),
            ];
          })}
        </div>
      </div>

      <div className="area-bank bank" role="group" aria-label="Token bank">
        {TOKENS.map((gem) => {
          const taken = staged[gem] ?? 0;
          const left = game.gems[gem] - taken;
          const allowed = canAct && !whyNotStage(game.gems, staged, gem);
          return (
            <button
              key={gem}
              type="button"
              className={`bank-token suit-${gem} ${taken > 0 ? "is-staged" : ""} ${allowed ? "is-open" : ""} ${left === 0 ? "is-out" : ""}`}
              data-anchor={`bank:${gem}`}
              aria-disabled={!allowed}
              aria-label={`${GEM_LABEL[gem]}, ${left} in the bank${taken > 0 ? `, ${taken} chosen` : ""}`}
              onClick={() => stage(gem)}
            >
              <span className="chip">
                <Gem gem={gem} />
              </span>
              <span className="bank-count" key={left}>
                {left}
              </span>
              {taken > 0 && <span className="bank-staged">+{taken}</span>}
            </button>
          );
        })}
      </div>

      <section className="area-me me" aria-label={personal ? "Your holdings" : `${me.name}'s holdings`}>
        <button
          type="button"
          className="me-score"
          data-anchor="me:nobles"
          aria-label={`${me.name}: ${plural(pointsOf(me), "point")}, ${total(me.gems)} of 10 tokens. Show all holdings.`}
          onClick={() => setOpen({ sheet: "player", index: viewer })}
        >
          <span className="points" key={pointsOf(me)}>
            {pointsOf(me)}
          </span>
          <span className="me-name">{personal ? "You" : me.name}</span>
          <span className={`me-tokens ${total(me.gems) + stagedCount > MAX_TOKENS ? "is-over" : ""}`}>
            {total(me.gems) + stagedCount}/{MAX_TOKENS}
          </span>
        </button>
        <Holdings player={me} staged={staged} anchors />
      </section>

      <div className="dock">
      <ul className="area-reserve reserve" aria-label="Reserved cards" data-anchor="me:reserve">
        {Array.from({ length: MAX_RESERVED }, (_, index) => {
          const card = me.reservedCards[index];
          if (!card) {
            return (
              <li key={index} className="reserve-empty">
                <Icon name="bookmark" />
              </li>
            );
          }
          const affordable = !card.hidden && !game.isGameOver && quote(me, card).affordable;
          // On a shared screen a blind reserve stays face down until its owner opens it.
          const concealed = card.hidden || (card.faceDown && !personal);
          return (
            <li key={index}>
              <button
                type="button"
                className="slot-card"
                disabled={card.hidden}
                aria-label={
                  concealed
                    ? `Reserved level ${card.level} card, face down. Look at it.`
                    : `Reserved: ${describeCard(card)}${affordable ? ". You can afford it" : ""}`
                }
                onClick={() => setOpen({ sheet: "card", spot: { from: "reserve", index, card } })}
              >
                {concealed ? (
                  <CardBack level={card.level} />
                ) : (
                  <CardFace card={card} affordable={affordable} />
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="area-actions actions">
        {game.isGameOver ? (
          <button type="button" className="button button-primary" onClick={() => setShowResults(true)}>
            <Icon name="crown" /> Results
          </button>
        ) : onResume ? (
          <button type="button" className="button button-primary resume" onClick={onResume}>
            <span>
              Take back control
              <small>A computer is playing for you</small>
            </span>
          </button>
        ) : message ? (
          <p className="hint hint-message" key={message.id} role="status">
            {message.text}
          </p>
        ) : stagedCount > 0 ? null : stuck ? (
          <button type="button" className="button button-primary" onClick={() => setOpen({ sheet: "pass" })}>
            No moves: pass
          </button>
        ) : (
          <p className="hint">
            {!myTurn
              ? `Waiting for ${active.name}…`
              : busy
                ? "Sending your move…"
                : "Take tokens, or tap a card to buy or reserve."}
          </p>
        )}
        {stagedCount > 0 && !message && !onResume && !game.isGameOver && (
          <div className="staging">
            <span className="staged-gems">
              {TOKENS.flatMap((gem) =>
                Array.from({ length: staged[gem] ?? 0 }, (_, i) => (
                  <button key={`${gem}${i}`} type="button" aria-label={`Put back the ${gem}`} onClick={() => unstage(gem)}>
                    <Gem gem={gem} />
                  </button>
                )),
              )}
            </span>
            <button type="button" className="icon-button" aria-label="Undo token choice" onClick={() => setStaged({})}>
              <Icon name="undo" />
            </button>
            <button type="button" className="button button-primary" disabled={!canAct} onClick={takeStaged}>
              Take {stagedCount}
            </button>
          </div>
        )}
      </div>

      </div>

      <aside className="area-feed feed" aria-label="All moves">
        <h2>All moves</h2>
        <div className="feed-scroll" tabIndex={0} role="group" aria-label="List of moves, newest first">
          <LogList game={game} />
        </div>
      </aside>

      {banner && <div className="table-banner">{banner}</div>}
      {layer}
      <p className="sr-only" aria-live="polite">
        {last && last.playerIndex !== viewer ? `${game.players[last.playerIndex].name} ${describeEntry(last)}. ` : ""}
        {status}.{ending ? ` Final round, ends after ${ending.lastPlayer.name}.` : ""}
      </p>
      {!personal && myTurn && (
        <div key={game.currentPlayer} className="turn-splash" aria-hidden="true">
          <span>{active.name}</span>
        </div>
      )}

      {choosing && (
        <NobleChoice nobles={game.availableNobles} onPick={(nobleIndex) => act({ type: "select_noble", nobleIndex })} />
      )}
      {open?.sheet === "card" && (
        <CardSheet
          spot={open.spot}
          player={me}
          blocked={blocked}
          reserveBlocked={whyNotReserve(me)}
          bankGold={game.gems.gold}
          deckCount={open.spot.from === "deck" ? game.deckCounts[`level${open.spot.level}`] : 0}
          onBuy={() => buy(open.spot)}
          onReserve={() => reserve(open.spot)}
          onClose={close}
        />
      )}
      {open?.sheet === "discard" && (
        <DiscardSheet
          pool={Object.fromEntries(TOKENS.map((gem) => [gem, me.gems[gem] + (open.gained[gem] ?? 0)]))}
          gained={open.gained}
          count={open.count}
          onSkipGold={open.optional ? () => act(open.action) : undefined}
          onConfirm={(discard) => act({ ...open.action, discard } as OnlineGameAction)}
          onClose={close}
        />
      )}
      {open?.sheet === "player" && (
        <PlayerSheet player={game.players[open.index]} note={<SeatBadge seat={seats[open.index] ?? {}} />} onClose={close} />
      )}
      {nobleShown && <NobleSheet noble={nobleShown} player={me} onClose={close} />}
      {open?.sheet === "log" && (
        <Sheet title="All moves" onClose={close}>
          <LogList game={game} />
        </Sheet>
      )}
      {open?.sheet === "help" && <HowToPlay onClose={close} />}
      {open?.sheet === "menu" && (
        <Sheet title="Menu" size="small" onClose={close}>
          <div className="menu-list">
            <button type="button" className="menu-item" role="switch" aria-checked={sound} onClick={toggleSound}>
              <Icon name={sound ? "soundOn" : "soundOff"} /> Sound and vibration <b>{sound ? "On" : "Off"}</b>
            </button>
            <button type="button" className="menu-item" onClick={() => setOpen({ sheet: "help" })}>
              <Icon name="help" /> How to play
            </button>
            <button type="button" className="menu-item" disabled={!canAct} onClick={() => setOpen({ sheet: "pass" })}>
              <Icon name="skip" /> Pass this turn
            </button>
            {menuItems}
          </div>
        </Sheet>
      )}
      {open?.sheet === "pass" && (
        <Confirm
          title="Pass this turn?"
          confirm="Pass"
          cancel="Keep playing"
          onClose={close}
          onConfirm={() => act({ type: "end_turn" })}
        >
          You take nothing and play moves on.{" "}
          {stuck ? "There is nothing else you can do right now." : "You still have other moves."}
        </Confirm>
      )}
      {showResults && game.isGameOver && (
        <Results
          game={game}
          me={personal ? viewer : null}
          badges={seats.map((seat, i) => (
            <SeatBadge key={i} seat={{ bot: seat.bot }} />
          ))}
          actions={resultActions}
          onClose={() => setShowResults(false)}
        />
      )}
    </div>
  );
};
