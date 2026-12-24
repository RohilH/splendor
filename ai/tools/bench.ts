/**
 * Seat-balanced matches through the real engine.
 * tsx bench.ts <players> <deals> <A> <B> [seed]
 * agents: random easy medium hard expert[:iterations], and with LEGACY=<checkout of
 * commit e6d6452> also the retired legacy-heuristic and legacy-q (Q-table "hard").
 */
import { applyGameAction, createInitialGameState } from "../../shared/game/engine";
import { loadAgent } from "../../shared/ai";
import { composeAction } from "../../shared/ai/sim";
import type { AiAgent, AiDifficulty } from "../../shared/ai/types";
const [n, deals] = process.argv.slice(2, 4).map(Number);
const [specA, specB] = process.argv.slice(4, 6);
let s = Number(process.argv[6] ?? 1);
const rng = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const make = async (spec: string): Promise<AiAgent> => {
  const [d, it] = spec.split(":");
  if (d === "random") return { pickAction: (st, i) => composeAction(st, i, (x) => { const l = x.legal(); return l[Math.floor(rng() * l.length)]; }) };
  if (d.startsWith("legacy-")) {
    const old = await import(`${process.env.LEGACY}/shared/ai/index.ts`);
    return old.createAgent(d === "legacy-q" ? "hard" : "medium");
  }
  return loadAgent(d as AiDifficulty, n, { rng, maxIterations: it ? Number(it) : undefined });
};
const [A, B] = [await make(specA), await make(specB)];
const shares: number[] = []; let rounds = 0; const ms = [0, 0], moves = [0, 0]; let worst = 0;
for (let d = 0; d < deals; d++) {
  const deal = createInitialGameState(Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, name: `${i}` })), false, rng);
  let share = 0;
  for (let seat = 0; seat < n; seat++) {
    let st = deal;
    for (let k = 0; k < 90 * n && !st.isGameOver; k++) {
      const i = st.currentPlayer, w = i === seat ? 0 : 1;
      const t = performance.now(); const who = w ? B : A;
      // The legacy agents never learned to choose nobles.
      const act = st.showNobleSelection && (w ? specB : specA).startsWith("legacy") ? { type: "select_noble" as const, nobleIndex: 0 } : who.pickAction(st, i); const dt = performance.now() - t;
      ms[w] += dt; moves[w]++; if (!w) worst = Math.max(worst, dt);
      const r = applyGameAction(st, `u${i}`, act);
      if (r.error) throw new Error(`${r.error} ${JSON.stringify(act)}`);
      st = r.state;
    }
    if (st.isGameOver) share += st.winners.includes(seat) ? 1 / st.winners.length : 0; else share += 1 / n;
    rounds += st.stateVersion / n;
  }
  shares.push(share / n);
}
const m = shares.reduce((a, b) => a + b, 0) / deals;
const sd = Math.sqrt(shares.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, deals - 1) / deals);
console.log(`${n}p ${specA} vs ${specB}: ${(100 * m).toFixed(1)}% +- ${(196 * sd).toFixed(1)} (base ${(100 / n).toFixed(1)}%) turns ${(rounds / deals / n).toFixed(1)} ms/move A ${(ms[0] / moves[0]).toFixed(2)} (max ${worst.toFixed(0)}) B ${(ms[1] / moves[1]).toFixed(2)}`);
