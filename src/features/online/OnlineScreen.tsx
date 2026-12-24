import { useEffect, useRef, useState } from "react";
import { navigate } from "../../lib/router";
import { Page } from "../../ui/Page";
import { Confirm } from "../../ui/Sheet";
import { Lobby } from "./Lobby";
import { NameForm } from "./NameForm";
import { online, useOnline } from "./onlineStore";
import { OnlineTable } from "./OnlineTable";
import { WaitingRoom } from "./WaitingRoom";

export const OnlineScreen = ({ code }: { code: string | null }) => {
  const user = useOnline((state) => state.user);
  const room = useOnline((state) => state.room);
  const hasGame = useOnline((state) => state.gameState !== null);
  const [ready, setReady] = useState(false);
  const [joining, setJoining] = useState(false);
  const [switchTo, setSwitchTo] = useState<string | null>(null);
  /** The invite already acted on, so leaving a room does not rejoin it. */
  const handled = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    void online()
      .initialize()
      .catch(() => undefined)
      .then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  const join = async (target: string) => {
    setJoining(true);
    const joined = await online().joinRoom(target);
    setJoining(false);
    // A failed switch leaves you where you were.
    const seat = online().room?.code;
    if (!joined) navigate(seat ? `/r/${seat}` : "/online", true);
  };

  useEffect(() => {
    if (!ready || !user || !code || handled.current === code) return;
    handled.current = code;
    const current = online().room;
    if (current?.code === code) return;
    if (current) setSwitchTo(code);
    else void join(code);
  }, [ready, user, code]);

  // Keep the address bar shareable: it always names the room you are in.
  const roomCode = room?.code ?? null;
  const lastRoom = useRef<string | null>(null);
  useEffect(() => {
    if (roomCode) {
      handled.current = roomCode;
      if (!switchTo) navigate(`/r/${roomCode}`, true);
    } else if (lastRoom.current) navigate("/online", true);
    lastRoom.current = roomCode;
  }, [roomCode, switchTo]);

  if (!ready || joining) {
    return (
      <Page title="Play online" onBack={() => navigate("/")}>
        <p className="loading" role="status">
          {joining ? `Joining room ${code ?? ""}…` : "Connecting…"}
        </p>
      </Page>
    );
  }
  if (!user) return <NameForm code={code} />;
  return (
    <>
      {!room ? <Lobby onJoin={join} /> : room.status !== "waiting" && hasGame ? <OnlineTable /> : <WaitingRoom />}
      {switchTo && room && (
        <Confirm
          title={`Switch to room ${switchTo}?`}
          confirm="Switch rooms"
          cancel={`Stay in ${room.code}`}
          onClose={() => setSwitchTo(null)}
          onConfirm={() => {
            const target = switchTo;
            setSwitchTo(null);
            // The store gives up the old seat only once the new one is certain.
            void join(target);
          }}
        >
          You are still in room {room.code}. Switching leaves it{room.status === "playing" ? ", and a bot takes over your seat" : ""}.
        </Confirm>
      )}
    </>
  );
};
