import { useState } from "react";
import type { GamePublicState } from "../../../shared/onlineTypes";

/**
 * Changes whenever another game starts at the same table. Log numbers restart
 * with every game while stateVersion keeps rising online, so a log that got
 * shorter (or a game that is no longer over) means new cards were dealt.
 */
export const useGameKey = (game: GamePublicState): number => {
  const seq = game.log[game.log.length - 1]?.seq ?? 0;
  const [seen, setSeen] = useState({ key: 0, seq, over: game.isGameOver });
  if (seen.seq === seq && seen.over === game.isGameOver) return seen.key;
  const isNew = seq < seen.seq || (seen.over && !game.isGameOver);
  const next = { key: seen.key + (isNew ? 1 : 0), seq, over: game.isGameOver };
  setSeen(next);
  return next.key;
};
