import { Icon } from "../../art/icons";
import { online, useOffline, useOnline } from "./onlineStore";

export const ErrorNotice = () => {
  const error = useOnline((state) => state.error);
  if (!error) return null;
  return (
    <div className="error" role="alert">
      <span>{error}</span>
      <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => online().clearError()}>
        <Icon name="close" />
      </button>
    </div>
  );
};

export const ConnectionBanner = () => {
  const inRoom = useOnline((state) => state.room !== null);
  return (
    <div className="reconnecting" role="status">
      <Icon name="wifiOff" /> {inRoom ? "Reconnecting…" : "Connecting…"}
    </div>
  );
};

export const ConnectionNotice = () => (useOffline() ? <ConnectionBanner /> : null);
