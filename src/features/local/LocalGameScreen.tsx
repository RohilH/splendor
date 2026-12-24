import { useEffect, useMemo, useState } from "react";
import { toPublicGameState } from "../../../shared/game/engine";
import { pickBotAction, warmUpBots } from "../../ai/botClient";
import { Icon } from "../../art/icons";
import { navigate } from "../../lib/router";
import { localUserId, useGameStore } from "../../store/gameStore";
import { Confirm } from "../../ui/Sheet";
import { Table } from "../table/Table";

/** Long enough to see the previous move land before the next one starts. */
const BOT_PAUSE_MS = 1100;

export const LocalGameScreen = () => {
  const { gameState, seats, dispatch, rematch, reset } = useGameStore();
  const [leaving, setLeaving] = useState(false);

  const current = gameState?.currentPlayer ?? 0;
  const bot = gameState && !gameState.isGameOver ? seats[current] : null;

  useEffect(() => {
    if (seats.some(Boolean)) warmUpBots();
  }, [seats]);

  useEffect(() => {
    if (!gameState || !bot) return;
    let cancelled = false;
    const pause = new Promise((resolve) => setTimeout(resolve, BOT_PAUSE_MS));
    void Promise.all([pickBotAction(gameState, current, bot).catch(() => null), pause]).then(([action]) => {
      if (cancelled) return;
      // A bot that fails or errs still has to give up its turn legally.
      if (action && !dispatch(action)) return;
      dispatch(gameState.showNobleSelection ? { type: "select_noble", nobleIndex: 0 } : { type: "end_turn" });
    });
    return () => {
      cancelled = true;
    };
  }, [gameState, bot, current, dispatch]);

  // The screen shows whichever person is playing, or played last before the bots.
  const viewer = useMemo(() => {
    for (let back = 0; back < seats.length; back += 1) {
      const index = (current - back + seats.length) % seats.length;
      if (seats[index] === null) return index;
    }
    return 0;
  }, [current, seats]);

  const view = useMemo(() => (gameState ? toPublicGameState(gameState, localUserId(viewer)) : null), [gameState, viewer]);

  useEffect(() => {
    if (!gameState) navigate("/", true);
  }, [gameState]);
  if (!view || !gameState) return null;

  const personal = seats.filter((seat) => seat === null).length === 1;
  return (
    <>
      <Table
        key={gameState.players.map((player) => player.name).join()}
        game={view}
        viewer={viewer}
        personal={personal}
        seats={seats.map((seat) => ({ bot: seat ?? undefined }))}
        onAction={dispatch}
        menuItems={
          <>
            <button type="button" className="menu-item" onClick={() => navigate("/")}>
              <Icon name="back" /> Save and exit
            </button>
            <button type="button" className="menu-item" onClick={() => setLeaving(true)}>
              <Icon name="leave" /> Abandon this game
            </button>
          </>
        }
        resultActions={
          <>
            <button
              type="button"
              className="button"
              onClick={() => {
                reset();
                navigate("/");
              }}
            >
              Home
            </button>
            <button type="button" className="button button-primary" onClick={rematch}>
              Play again
            </button>
          </>
        }
      />
      {leaving && (
        <Confirm
          title="Abandon this game?"
          confirm="Abandon"
          cancel="Keep playing"
          onClose={() => setLeaving(false)}
          onConfirm={() => {
            reset();
            navigate("/");
          }}
        >
          The game will be deleted. To carry on later, choose Save and exit instead.
        </Confirm>
      )}
    </>
  );
};
