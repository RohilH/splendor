import { Icon } from "../../art/icons";
import { online, useOnline } from "./onlineStore";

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

export const ConnectionNotice = () => {
  const status = useOnline((state) => state.status);
  if (status === "connected") return null;
  return (
    <div className="reconnecting" role="status">
      <Icon name="wifiOff" /> {status === "connecting" ? "Reconnecting…" : "You are offline. Trying again…"}
    </div>
  );
};
