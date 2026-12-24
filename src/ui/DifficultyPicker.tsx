import type { BotDifficulty } from "../../shared/onlineTypes";
import { BOT_INFO, DIFFICULTIES } from "../game/bots";
import { Segmented } from "./Segmented";

export const DifficultyPicker = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: BotDifficulty;
  onChange: (value: BotDifficulty) => void;
}) => (
  <div className="difficulty">
    <Segmented
      label={label}
      value={value}
      onChange={onChange}
      options={DIFFICULTIES.map((level) => ({ value: level, label: BOT_INFO[level].label }))}
    />
    <p className="muted">{BOT_INFO[value].blurb}</p>
  </div>
);
