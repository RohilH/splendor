/** Prints one readable game: tsx replay.ts <seed> <level[:iterations]> <level> ... (one per seat) */
import { applyGameAction, createInitialGameState } from "../../shared/game/engine";
import { calculatePlayerPoints } from "../../shared/game/selectors";
import { loadAgent, type AiDifficulty } from "../../shared/ai";
import type { Card, Gems } from "../../shared/types/game";
let s = Number(process.argv[2]);
const rng = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const L: Record<string, string> = { diamond: "W", sapphire: "U", emerald: "G", ruby: "R", onyx: "K", gold: "*" };
const gems = (g: Partial<Gems> = {}) => Object.entries(g).map(([k, v]) => L[k].repeat(v ?? 0)).join("") || "-";
const card = (c?: Card) => (c ? `L${c.level}${L[c.gem]}${c.points}(${gems(c.cost)})` : "?");
const specs = process.argv.slice(3);
const bots = await Promise.all(specs.map((x) => { const [d, i] = x.split(":"); return loadAgent(d as AiDifficulty, specs.length, { rng, maxIterations: i ? Number(i) : undefined }); }));
let st = createInitialGameState(specs.map((_, i) => ({ userId: `u${i}`, name: `${i}` })), false, rng);
console.log("nobles", st.nobles.map((n) => gems(n.requirements)).join(" "));
for (let r = 1; !st.isGameOver && r < 60; r++) {
  if (r % 5 === 1) console.log("board", Object.values(st.visibleCards).map((v) => v.map(card).join(" ")).join(" | "));
  let line = `${r}`.padStart(2);
  do {
    const i = st.currentPlayer, seq = st.log.at(-1)?.seq ?? 0;
    st = applyGameAction(st, `u${i}`, bots[i].pickAction(st, i)).state;
    for (const e of st.log.filter((x) => x.seq > seq)) {
      const what = e.type === "take_gems" ? `take ${gems(e.gems)}${e.discard ? ` return ${gems(e.discard)}` : ""}` : e.type === "noble" ? "NOBLE" : `${e.type.replace("_card", "").replace("purchase", "BUY")} ${e.type === "reserve_deck" ? `L${e.level}` : card(e.card)}`;
      line += `  | P${i + 1} ${what} [${calculatePlayerPoints(st.players[i])}p ${gems(st.players[i].gems)}]`;
    }
  } while (st.currentPlayer !== 0 && !st.isGameOver || st.showNobleSelection);
  console.log(line);
}
console.log("winners", st.winners.map((w) => w + 1));
