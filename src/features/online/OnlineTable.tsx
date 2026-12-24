import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../art/icons";
import { Confirm } from "../../ui/Sheet";
import { Table } from "../table/Table";
import { ConnectionNotice, ErrorNotice } from "./ErrorNotice";
import { online, useOnline } from "./onlineStore";

/** Seconds until the deadline by the server's clock, ticking locally. */
const useCountdown = (deadline: number | null, serverNow: number): number | null => {
  // Measured once per server message, so a wrong device clock cancels out.
  const skew = useMemo(() => serverNow - Date.now(), [serverNow]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [deadline]);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - (now + skew)) / 1000));
};

export const OnlineTable = () => {
  const user = useOnline((state) => state.user);
  const room = useOnline((state) => state.room);
  const game = useOnline((state) => state.gameState);
  const busy = useOnline((state) => state.pendingAction);
  const error = useOnline((state) => state.error);
  const connected = useOnline((state) => state.status === "connected");
  const [leaving, setLeaving] = useState(false);
  const secondsLeft = useCountdown(game?.isGameOver ? null : (room?.turnDeadline ?? null), room?.serverNow ?? 0);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => online().clearError(), 5000);
    return () => clearTimeout(timer);
  }, [error]);

  if (!room || !game || !user) return null;
  const viewer = game.players.findIndex((player) => player.userId === user.id);
  if (viewer < 0) {
    return (
      <div className="crash" role="alert">
        <h1>This game started without you</h1>
        <button type="button" className="button button-primary" onClick={() => void online().leaveRoom()}>
          Back to the lobby
        </button>
      </div>
    );
  }

  const seated = game.players.map((player) => room.players.find((other) => other.userId === player.userId));
  const isHost = room.hostUserId === user.id;
  const away = seated[viewer]?.autoplay && !game.isGameOver;

  return (
    <>
      <Table
        game={game}
        viewer={viewer}
        personal
        seats={seated.map((player) => ({
          bot: player?.bot,
          note: !player || player.autoplay ? "Autoplay" : player.connected ? undefined : "Away",
        }))}
        busy={busy || !connected || away}
        onAction={(action) => {
          online().sendGameAction(action);
          return undefined;
        }}
        secondsLeft={secondsLeft}
        banner={
          !connected ? (
            <ConnectionNotice />
          ) : error ? (
            <ErrorNotice />
          ) : away ? (
            <div className="autoplay" role="status">
              <span>A computer is playing your turns.</span>
              <button type="button" className="button button-primary" onClick={() => online().resumeControl()}>
                Take back control
              </button>
            </div>
          ) : undefined
        }
        menuItems={
          <button type="button" className="menu-item" onClick={() => setLeaving(true)}>
            <Icon name="leave" /> Leave game
          </button>
        }
        resultActions={
          <>
            <button type="button" className="button" onClick={() => void online().leaveRoom()}>
              Leave
            </button>
            {isHost ? (
              <button type="button" className="button button-primary" onClick={() => online().startGame()}>
                Rematch
              </button>
            ) : (
              <p className="muted">The host can start a rematch.</p>
            )}
          </>
        }
      />
      {leaving && (
        <Confirm title="Leave the game?" confirm="Leave" cancel="Keep playing" onClose={() => setLeaving(false)} onConfirm={() => void online().leaveRoom()}>
          {game.isGameOver ? "You will go back to the lobby." : "A computer will finish the game in your seat."}
        </Confirm>
      )}
    </>
  );
};
