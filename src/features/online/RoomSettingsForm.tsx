import type { RoomSettings } from "../../../shared/onlineTypes";
import { Icon } from "../../art/icons";
import { Segmented } from "../../ui/Segmented";

export const RoomSettingsForm = ({
  value,
  onChange,
  minPlayers = 2,
}: {
  value: RoomSettings;
  onChange: (value: RoomSettings) => void;
  /** Seats already taken; fewer cannot be chosen. */
  minPlayers?: number;
}) => (
  <div className="settings">
    <div>
      <h3>Who can join</h3>
      <Segmented
        label="Who can join"
        value={value.visibility}
        onChange={(visibility) => onChange({ ...value, visibility })}
        options={[
          {
            value: "public",
            label: (
              <>
                <Icon name="globe" /> Anyone
              </>
            ),
          },
          {
            value: "private",
            label: (
              <>
                <Icon name="lock" /> Link only
              </>
            ),
          },
        ]}
      />
    </div>
    <div>
      <h3>Seats</h3>
      <Segmented
        label="Seats"
        value={value.maxPlayers}
        onChange={(maxPlayers) => onChange({ ...value, maxPlayers })}
        options={([2, 3, 4] as const).filter((seats) => seats >= minPlayers).map((seats) => ({ value: seats, label: seats }))}
      />
    </div>
    <div>
      <h3>Time per turn</h3>
      <Segmented
        label="Time per turn"
        value={value.turnSeconds}
        onChange={(turnSeconds) => onChange({ ...value, turnSeconds })}
        options={[
          { value: 60, label: "1 min" },
          { value: 120, label: "2 min" },
          { value: 0, label: "No limit" },
        ]}
      />
    </div>
  </div>
);
