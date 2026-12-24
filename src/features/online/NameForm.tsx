import { useState } from "react";
import { navigate } from "../../lib/router";
import { load, save } from "../../lib/storage";
import { Page } from "../../ui/Page";
import { ErrorNotice } from "./ErrorNotice";
import { online } from "./onlineStore";

const KEY = "fivestone.name";

export const NameForm = ({ code }: { code: string | null }) => {
  const [name, setName] = useState(() => load(KEY, ""));
  const [sending, setSending] = useState(false);
  const clean = name.trim();
  return (
    <Page title={code ? `Join room ${code}` : "Play online"} onBack={() => navigate("/")}>
      <form
        className="panel name-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!clean || sending) return;
          setSending(true);
          void online()
            .setName(clean)
            .then((ok) => ok && save(KEY, clean))
            .finally(() => setSending(false));
        }}
      >
        <label htmlFor="player-name">What should we call you?</label>
        <input
          id="player-name"
          className="field"
          value={name}
          maxLength={16}
          autoComplete="nickname"
          enterKeyHint="go"
          placeholder="Your name"
          onChange={(event) => setName(event.target.value)}
        />
        <p className="muted">Other players see this. No account needed.</p>
        <ErrorNotice />
        <button type="submit" className="button button-primary button-wide" disabled={!clean || sending}>
          {sending ? "One moment…" : code ? "Join the room" : "Continue"}
        </button>
      </form>
    </Page>
  );
};
