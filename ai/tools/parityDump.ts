/**
 * Differential test, TypeScript side: plays games with random (engine-legal)
 * actions and prints initial decks, atomic actions, legality sets and the full
 * state after each action. `ai/sim/src/bin/parity.rs` replays and compares.
 * Usage: tsx parityDump.ts <games> <seed> | cargo run --release --bin parity
 */
import { applyGameAction, createInitialGameState, type GameServerState } from "../../shared/game/engine";
import type { OnlineGameAction } from "../../shared/game/actions";
import { level1Cards, level2Cards, level3Cards, nobles } from "../../src/data/gameData";
import type { Card, GemType, Gems } from "../../shared/types/game";
import { calculatePlayerPoints, countGemBonuses } from "../../shared/game/selectors";
import { HeuristicAgent } from "../../shared/ai/heuristicAgent";

const G: GemType[] = ["diamond", "sapphire", "emerald", "ruby", "onyx", "gold"];
const all = [...level1Cards, ...level2Cards, ...level3Cards];
const key = (c: Card) => `${c.level}${c.gem}${c.points}${G.map((g) => (c.cost as Partial<Gems>)[g] ?? 0).join("")}`;
const ids = new Map(all.map((c, i) => [key(c), i]));
const id = (c: Card) => ids.get(key(c))!;
const [games, seed] = process.argv.slice(2).map(Number);
let s = seed >>> 0;
const rng = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const T3 = [[0,1,2],[0,1,3],[0,1,4],[0,2,3],[0,2,4],[0,3,4],[1,2,3],[1,2,4],[1,3,4],[2,3,4]];
const T2 = [[0,1],[0,2],[0,3],[0,4],[1,2],[1,3],[1,4],[2,3],[2,4],[3,4]];
const LV = ["level1", "level2", "level3"] as const;
const dump = (st: GameServerState) => {
  const w = st.winners.reduce((m, i) => m | (1 << i), 0);
  let o = `${st.currentPlayer}|${st.showNobleSelection ? 2 : 0}|${st.isGameOver}|${w}|` + G.map((g) => st.gems[g] + ",").join("");
  for (const p of st.players) {
    const b = countGemBonuses(p);
    o += "|" + G.map((g) => p.gems[g] + ",").join("") + G.slice(0, 5).map((g) => b[g as "ruby"] + ",").join("");
    o += `${calculatePlayerPoints(p)},${p.purchasedCards.length},${p.nobles.length};`;
    o += p.reservedCards.map((c) => `${id(c)}${c.faceDown ? "h" : ""},`).join("");
  }
  for (const l of LV) o += "|" + st.visibleCards[l].map((c) => id(c) + ",").join("") + ";" + st.cards[l].map((c) => id(c) + ",").join("");
  return o + "|" + st.nobles.map((n) => nobles.findIndex((x) => x.id === n.id) + ",").join("");
};
/** All atomic main actions (token returns filled in later). */
const base = (st: GameServerState): [number, OnlineGameAction][] => {
  const r: [number, OnlineGameAction][] = [];
  if (st.showNobleSelection) {
    st.availableNobles.forEach((n, i) => r.push([67 + st.nobles.findIndex((x) => x.id === n.id), { type: "select_noble", nobleIndex: i }]));
    return r;
  }
  T3.forEach((t, i) => r.push([i, { type: "take_gems", gems: Object.fromEntries(t.map((k) => [G[k], 1])) }]));
  for (let k = 0; k < 5; k++) r.push([10 + k, { type: "take_gems", gems: { [G[k]]: 2 } }]);
  T2.forEach((t, i) => r.push([15 + i, { type: "take_gems", gems: Object.fromEntries(t.map((k) => [G[k], 1])) }]));
  for (let k = 0; k < 5; k++) r.push([25 + k, { type: "take_gems", gems: { [G[k]]: 1 } }]);
  for (let l = 0; l < 3; l++) for (let i = 0; i < 4; i++) {
    r.push([30 + l * 4 + i, { type: "purchase_card", level: (l + 1) as 1, cardIndex: i }]);
    r.push([45 + l * 4 + i, { type: "reserve_card", level: (l + 1) as 1, cardIndex: i }]);
  }
  for (let i = 0; i < 3; i++) r.push([42 + i, { type: "purchase_reserved_card", cardIndex: i }]);
  for (let l = 0; l < 3; l++) r.push([57 + l, { type: "reserve_deck", level: (l + 1) as 1 }]);
  r.push([60, { type: "end_turn" }]);
  return r;
};
const out: string[] = [];
for (let g = 0; g < games; g++) {
  const n = 2 + (g % 3);
  let st = createInitialGameState(Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, name: `${i}` })), false, rng);
  out.push(`N ${n} ${LV.map((l) => [...st.visibleCards[l], ...st.cards[l]].map(id).join(",")).join(" ")} ${st.nobles.map((x) => nobles.findIndex((y) => y.id === x.id)).join(",")}`);
  const h = new HeuristicAgent();
  const style = g % 4; // vary how greedy the random policy is so games reach every phase
  for (let ply = 0; ply < 400 && !st.isGameOver; ply++) {
    const pi = st.currentPlayer, u = `u${pi}`, me = st.players[pi];
    const legal: [number, OnlineGameAction, GameServerState, number[]][] = [];
    for (const [a, act] of base(st)) {
      let full = act; const ds: number[] = [];
      const held = G.reduce((x, k) => x + me.gems[k], 0);
      let gain = 0; const after = G.map((k) => me.gems[k]);
      if (act.type === "take_gems") for (const [k, c] of Object.entries(act.gems)) { gain += c!; after[G.indexOf(k as GemType)] += c!; }
      if ((act.type === "reserve_card" || act.type === "reserve_deck") && st.gems.gold > 0) { gain = 1; after[5]++; }
      const ex = Math.max(0, held + gain - 10);
      if (ex > 0) {
        const d: Partial<Gems> = {};
        for (let e = 0; e < ex; e++) {
          const c = after.map((v, i) => [v, i]).filter(([v]) => v > 0);
          const k = c[Math.floor(rng() * c.length)][1];
          after[k]--; ds.push(k); d[G[k]] = (d[G[k]] ?? 0) + 1;
        }
        // Declining the gold (no discard) must equal taking it and returning it.
        full = (act.type !== "take_gems" && ds[0] === 5 && rng() < 0.5) ? act : ({ ...act, discard: d } as OnlineGameAction);
      }
      const res = applyGameAction(st, u, full);
      if (!res.error) legal.push([a, full, res.state, ds]);
    }
    let pick = legal[Math.floor(rng() * legal.length)];
    const buys = legal.filter(([a]) => a >= 30 && a < 45);
    if (style > 0 && buys.length && rng() < 0.9) pick = buys[Math.floor(rng() * buys.length)];
    if (style === 3 && !st.showNobleSelection && rng() < 0.8) {
      const ha = JSON.stringify(h.pickAction(st, pi));
      pick = legal.find(([, a]) => JSON.stringify(a) === ha) ?? pick;
    }
    st = pick[2];
    out.push(`A ${pick[0]} ${pick[3].join(",") || "-"} ${legal.map((l) => l[0]).sort((a, b) => a - b).join(",")} ${dump(st)}`);
  }
  if (out.length > 5000) process.stdout.write(out.splice(0).join("\n") + "\n");
}
process.stdout.write(out.join("\n") + "\n");
