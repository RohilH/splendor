import type { BotDifficulty } from "../../shared/onlineTypes";

export const DIFFICULTIES: BotDifficulty[] = ["easy", "medium", "hard", "expert"];

export const BOT_INFO: Record<BotDifficulty, { label: string; blurb: string }> = {
  easy: { label: "Easy", blurb: "Wanders about. Good for learning the ropes." },
  medium: { label: "Medium", blurb: "Buys sensibly but rarely plans ahead." },
  hard: { label: "Hard", blurb: "Builds an engine and punishes slow starts." },
  expert: { label: "Expert", blurb: "Looks ahead and blocks you. Expect to lose." },
};

const BOT_NAMES = ["Pilar", "Bram", "Noor", "Casimir", "Juniper", "Osei"];

/** A bot name nobody at the table is using. */
export const botName = (taken: string[]): string => BOT_NAMES.find((name) => !taken.includes(name)) ?? "Bot";
