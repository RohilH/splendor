import { useState, type ReactNode } from "react";
import type { BotDifficulty, RoomPlayer } from "../../../shared/onlineTypes";
import { Icon } from "../../art/icons";
import { BRAND } from "../../brand";
import { load, save } from "../../lib/storage";
import { DifficultyBadge } from "../../ui/DifficultyBadge";
import { DifficultyPicker } from "../../ui/DifficultyPicker";
import { Page } from "../../ui/Page";
import { Confirm, Sheet } from "../../ui/Sheet";
import { ConnectionNotice, ErrorNotice } from "./ErrorNotice";
import { online, useOnline } from "./onlineStore";
import { RoomSettingsForm } from "./RoomSettingsForm";

const BOT_KEY = "fivestone.room-bot";

const copy = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const Invite = ({ code }: { code: string }) => {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const url = `${window.location.origin}/r/${code}`;
  return (
    <section className="panel invite" aria-label="Invite">
      <div>
        <small>Room code</small>
        <p className="room-code">{code}</p>
      </div>
      <div className="invite-buttons">
        <button
          type="button"
          className="button"
          onClick={() =>
            void copy(url).then((ok) => {
              setCopied(ok ? "yes" : "no");
              setTimeout(() => setCopied(null), 2500);
            })
          }
        >
          <Icon name={copied === "yes" ? "check" : "link"} /> {copied === "yes" ? "Copied" : "Copy link"}
        </button>
        {typeof navigator.share === "function" && (
          <button
            type="button"
            className="button"
            onClick={() => void navigator.share({ title: BRAND, text: `Join my ${BRAND} table`, url }).catch(() => undefined)}
          >
            <Icon name="share" /> Share
          </button>
        )}
      </div>
      {copied === "no" && <input className="field" readOnly aria-label="Invite link" value={url} onFocus={(event) => event.target.select()} />}
    </section>
  );
};

type Dialog = { kind: "add" } | { kind: "edit"; bot: RoomPlayer } | { kind: "settings" } | { kind: "leave" } | null;

/** Shows a choice at once instead of after the trip to the server and back. */
const Draft = <T,>({
  initial,
  onChange,
  children,
}: {
  initial: T;
  onChange: (value: T) => void;
  children: (value: T, change: (value: T) => void) => ReactNode;
}) => {
  const [value, setValue] = useState(initial);
  return children(value, (next) => {
    setValue(next);
    onChange(next);
  });
};

export const WaitingRoom = () => {
  const user = useOnline((state) => state.user);
  const room = useOnline((state) => state.room);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [difficulty, setDifficulty] = useState<BotDifficulty>(() => load<BotDifficulty>(BOT_KEY, "medium"));
  if (!room || !user) return null;

  const isHost = room.hostUserId === user.id;
  const { players, settings } = room;
  const full = players.length >= settings.maxPlayers;
  const hostName = players.find((player) => player.userId === room.hostUserId)?.username ?? "the host";
  const leave = () => (players.filter((player) => !player.bot).length > 1 ? setDialog({ kind: "leave" }) : void online().leaveRoom());

  return (
    <Page
      title="Waiting room"
      backLabel="Leave room"
      onBack={leave}
      footer={
        isHost ? (
          <button type="button" className="button button-primary button-wide" disabled={players.length < 2} onClick={() => online().startGame()}>
            {players.length < 2 ? "Waiting for a second player" : `Start with ${players.length} players`}
          </button>
        ) : (
          <p className="waiting-line" role="status">
            Waiting for {hostName} to start
            <span className="thinking" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </p>
        )
      }
    >
      <ConnectionNotice />
      <ErrorNotice />
      <Invite code={room.code} />
      <h2>
        Players <span className="muted">{players.length} of {settings.maxPlayers}</span>
      </h2>
      <ul className="rooms">
        {players.map((player) => (
          <li key={player.userId} className="room">
            <span className="avatar" aria-hidden="true">
              <Icon name={player.bot ? "bot" : "person"} />
            </span>
            <span className="room-text">
              <b>
                {player.username}
                {player.userId === user.id && " (you)"}
              </b>
              <small>
                {player.bot ? (
                  <DifficultyBadge level={player.bot} />
                ) : player.userId === room.hostUserId ? (
                  "Host"
                ) : player.connected ? (
                  "Ready"
                ) : (
                  "Disconnected"
                )}
              </small>
            </span>
            {isHost && player.bot && (
              <button type="button" className="button" aria-label={`Change ${player.username}'s level`} onClick={() => setDialog({ kind: "edit", bot: player })}>
                Level
              </button>
            )}
            {isHost && player.userId !== user.id && (
              <button type="button" className="icon-button" aria-label={`Remove ${player.username}`} onClick={() => online().removePlayer(player.userId)}>
                <Icon name="close" />
              </button>
            )}
          </li>
        ))}
        {Array.from({ length: settings.maxPlayers - players.length }, (_, i) => (
          <li key={`open${i}`} className="room room-open">
            <span className="avatar" aria-hidden="true">
              <Icon name="plus" />
            </span>
            <span className="room-text">
              <b>Open seat</b>
            </span>
            {isHost && !full && i === 0 && (
              <button type="button" className="button" onClick={() => setDialog({ kind: "add" })}>
                <Icon name="bot" /> Add computer
              </button>
            )}
          </li>
        ))}
      </ul>
      <section className="panel room-settings" aria-label="Room settings">
        <p>
          <Icon name={settings.visibility === "public" ? "globe" : "lock"} /> {settings.visibility === "public" ? "Listed in the lobby" : "Link only"}
        </p>
        <p>
          <Icon name="clock" /> {settings.turnSeconds ? `${settings.turnSeconds / 60} min per turn` : "No time limit"}
        </p>
        {isHost && (
          <button type="button" className="button" onClick={() => setDialog({ kind: "settings" })}>
            Change
          </button>
        )}
      </section>

      {dialog?.kind === "add" && (
        <Sheet
          title="Add a computer player"
          onClose={() => setDialog(null)}
          footer={
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                save(BOT_KEY, difficulty);
                online().addBot(difficulty);
                setDialog(null);
              }}
            >
              Add to the table
            </button>
          }
        >
          <DifficultyPicker label="Difficulty" value={difficulty} onChange={setDifficulty} />
        </Sheet>
      )}
      {dialog?.kind === "edit" && (
        <Sheet
          title={`${dialog.bot.username}'s level`}
          onClose={() => setDialog(null)}
          footer={
            <button type="button" className="button button-primary" onClick={() => setDialog(null)}>
              Done
            </button>
          }
        >
          <Draft initial={dialog.bot.bot ?? "medium"} onChange={(level) => online().setBotDifficulty(dialog.bot.userId, level)}>
            {(value, change) => <DifficultyPicker label="Difficulty" value={value} onChange={change} />}
          </Draft>
        </Sheet>
      )}
      {dialog?.kind === "settings" && (
        <Sheet
          title="Room settings"
          onClose={() => setDialog(null)}
          footer={
            <button type="button" className="button button-primary" onClick={() => setDialog(null)}>
              Done
            </button>
          }
        >
          <Draft initial={settings} onChange={(next) => online().updateSettings(next)}>
            {(value, change) => <RoomSettingsForm value={value} minPlayers={players.length} onChange={change} />}
          </Draft>
        </Sheet>
      )}
      {dialog?.kind === "leave" && (
        <Confirm title="Leave this room?" confirm="Leave" cancel="Stay" onClose={() => setDialog(null)} onConfirm={() => void online().leaveRoom()}>
          {isHost ? "Somebody else becomes the host." : "Your seat opens up for another player."}
        </Confirm>
      )}
    </Page>
  );
};
