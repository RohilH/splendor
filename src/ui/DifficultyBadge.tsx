import type { BotDifficulty } from "../../shared/onlineTypes";
import { BOT_INFO, DIFFICULTIES } from "../game/bots";

/** Label plus one to four bars, so strength reads at a glance without colour. */
export const DifficultyBadge = ({ level }: { level: BotDifficulty }) => (
  <span className="level-badge">
    <span className="level-bars" aria-hidden="true">
      {DIFFICULTIES.map((item, i) => (
        <i key={item} className={i <= DIFFICULTIES.indexOf(level) ? "on" : ""} />
      ))}
    </span>
    {BOT_INFO[level].label}
  </span>
);
