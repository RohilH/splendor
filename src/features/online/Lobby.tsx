import { useEffect, useState } from "react";
import type { RoomSettings } from "../../../shared/onlineTypes";
import { Icon } from "../../art/icons";
import { navigate } from "../../lib/router";
import { load, save } from "../../lib/storage";
import { Page } from "../../ui/Page";
import { Sheet } from "../../ui/Sheet";
import { ConnectionNotice, ErrorNotice } from "./ErrorNotice";
import { online, useOnline } from "./onlineStore";
import { RoomSettingsForm } from "./RoomSettingsForm";

const KEY = "fivestone.room-settings";
const DEFAULT: RoomSettings = { visibility: "public", maxPlayers: 4, turnSeconds: 120 };

/** Accepts a bare code or a pasted invite link. */
const readCode = (text: string): string =>
  (/\/r\/([a-z0-9-]+)/i.exec(text)?.[1] ?? text).trim().toUpperCase();

export const Lobby = ({ onJoin }: { onJoin: (code: string) => Promise<void> }) => {
  const user = useOnline((state) => state.user);
  const rooms = useOnline((state) => state.publicRooms);
  const connected = useOnline((state) => state.status === "connected");
  const [code, setCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState<RoomSettings>(() => ({ ...DEFAULT, ...load<Partial<RoomSettings>>(KEY, {}) }));

  useEffect(() => online().watchLobby(), []);

  const open = rooms.filter((room) => room.status === "waiting" && room.playerCount < room.maxPlayers);
  const busyRooms = rooms.filter((room) => !open.includes(room));

  const create = async () => {
    setSending(true);
    save(KEY, settings);
    const made = await online().createRoom(settings);
    setSending(false);
    if (!made) setCreating(false);
  };

  return (
    <Page
      title="Play online"
      onBack={() => navigate("/")}
      side={
        <button type="button" className="button button-quiet" aria-label={`Playing as ${user?.username}. Change name`} onClick={() => online().logout()}>
          <Icon name="person" /> {user?.username}
        </button>
      }
    >
      <ConnectionNotice />
      <ErrorNotice />
      <div className="lobby-actions">
        <button type="button" className="button button-primary" disabled={!connected} onClick={() => setCreating(true)}>
          <Icon name="plus" /> Create a room
        </button>
        <form
          className="join-code"
          onSubmit={(event) => {
            event.preventDefault();
            const target = readCode(code);
            if (target) void onJoin(target);
          }}
        >
          <input
            className="field"
            aria-label="Room code"
            placeholder="Room code"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <button type="submit" className="button" disabled={!code.trim() || !connected}>
            Join
          </button>
        </form>
      </div>

      <h2>Open rooms</h2>
      {open.length === 0 ? (
        <div className="panel empty">
          <p>
            <b>No open rooms right now.</b>
          </p>
          <p className="muted">Create one and it shows up here for everybody. You can add computer players while you wait.</p>
        </div>
      ) : (
        <ul className="rooms">
          {open.map((room) => (
            <li key={room.code} className="room">
              <span className="room-seats" aria-hidden="true">
                {Array.from({ length: room.maxPlayers }, (_, i) => (
                  <i key={i} className={i < room.playerCount ? "on" : ""} />
                ))}
              </span>
              <span className="room-text">
                <b>{room.hostName}'s room</b>
                <small>
                  {room.playerCount} of {room.maxPlayers} seated · {room.turnSeconds ? `${room.turnSeconds / 60} min turns` : "no time limit"}
                </small>
              </span>
              <button type="button" className="button" disabled={!connected} aria-label={`Join ${room.hostName}'s room`} onClick={() => void onJoin(room.code)}>
                Join
              </button>
            </li>
          ))}
        </ul>
      )}
      {busyRooms.length > 0 && (
        <p className="muted">
          {busyRooms.length} more {busyRooms.length === 1 ? "room is" : "rooms are"} full or already playing.
        </p>
      )}

      {creating && (
        <Sheet
          title="Create a room"
          onClose={() => setCreating(false)}
          footer={
            <button type="button" className="button button-primary" disabled={sending} onClick={() => void create()}>
              {sending ? "Creating…" : "Create room"}
            </button>
          }
        >
          <RoomSettingsForm value={settings} onChange={setSettings} />
        </Sheet>
      )}
    </Page>
  );
};
