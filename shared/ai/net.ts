/**
 * Policy/value network in plain TypeScript. Mirrors ai/sim/src/{obs,net}.rs:
 * the same features, the same layers, checked numerically in the tests.
 */
import {
  A_BUY, A_BUYRES, A_DISCARD, A_NOBLE, A_PASS, A_RES, A_RESDECK, CARDS, HIDDEN, N_ACTIONS,
  PHASE_DISCARD, PHASE_MAIN, PHASE_NOBLE, nobleReq, tokenTotal, type Sim,
} from "./sim";

const NG = 251; // global features
const NC = 40; // per card
const EC = 24; // 12 on the board, 3 own reserved, 3 x 3 opponents' reserved
const NN = 16; // per noble
const EN = 5;
export const OBS = NG + EC * NC + EN * NN;
const DC = 64;
const DN = 32;
const NFLAT = 40;
const NPOOL = 7;
const DV = 64;
const TRUNK_IN = NG + NPOOL * DC + DN;

const T = 1 / 3;
const rep = (v: number, n: number): number[] => new Array<number>(n).fill(v);
const G_SCALE = [
  1, 1, 1, 0.33, ...rep(1, 4), 1, 1 / 30, 1 / 36, 1 / 26, 1 / 16, ...rep(0.2, 6), ...rep(1, 20), ...rep(0.2, 4),
];
while (G_SCALE.length < 47) G_SCALE.push(1);
for (let i = 0; i < 4; i++) {
  G_SCALE.push(1, ...rep(T, 6), 0.1, ...rep(T, 5), 1 / 8, 1 / 10, 0.5, ...rep(1, 35));
}
const C_SCALE = [
  1, 1, 1, 1, 1, T, ...rep(1, 5), ...rep(T, 15), 0.2, 0.25, 1, 0.2, 1, 1, 0.33, 1, 0.25, 0.25, 0.25, 1, 1, 1,
];
const N_SCALE = [1, ...rep(0.33, 10), ...rep(0.2, 4), 1];

const encodeCard = (
  s: Sim, o: Float32Array, at: number, id: number, owner: number, me: number, reserved: boolean, secret: boolean,
): void => {
  o[at] = 1;
  const c = id < 0 ? null : CARDS[id];
  o[at + 1 + (c ? c.level : HIDDEN - id)] = 1;
  if (secret || !c) {
    o[at + 4] = 1;
    o[at + 30] = 1;
    return;
  }
  const q = s.p[owner];
  o[at + 5] = c.pts;
  o[at + 6 + c.gem] = 1;
  let needSum = 0;
  let shortSum = 0;
  for (let k = 0; k < 5; k++) {
    const need = Math.max(0, c.cost[k] - q.bonus[k]);
    const short = Math.max(0, need - q.tok[k]);
    o[at + 11 + k] = c.cost[k];
    o[at + 16 + k] = need;
    o[at + 21 + k] = short;
    needSum += need;
    shortSum += short;
  }
  o[at + 26] = shortSum;
  o[at + 27] = Math.max(0, shortSum - q.tok[5]);
  o[at + 28] = shortSum <= q.tok[5] ? 1 : 0;
  o[at + 29] = needSum;
  o[at + 30] = reserved ? 1 : 0;
  o[at + 31] = q.pts + c.pts >= 15 ? 1 : 0;
  for (const nb of s.nobles) {
    const r = nobleReq(nb);
    if (r[c.gem] <= q.bonus[c.gem]) continue;
    o[at + 32] += 1;
    let left = 0;
    for (let k = 0; k < 5; k++) left += Math.max(0, r[k] - q.bonus[k]);
    if (left === 1) o[at + 33] = 1;
  }
  if (owner !== me) return;
  for (let r = 1; r < s.n; r++) {
    const other = (me + r) % s.n;
    const left = Math.max(0, s.goldNeeded(other, c) - s.p[other].tok[5]);
    o[at + 33 + r] = left;
    o[at + 36 + r] = left === 0 ? 1 : 0;
  }
};

/** Position features from the viewpoint of `me`, before scaling. */
export const encode = (s: Sim, me: number, o: Float32Array): void => {
  o.fill(0);
  const mine = s.p[me];
  o[0] = s.phase === PHASE_MAIN ? 1 : 0;
  o[1] = s.phase === PHASE_DISCARD ? 1 : 0;
  o[2] = s.phase === PHASE_NOBLE ? 1 : 0;
  o[3] = Math.max(0, tokenTotal(s.p[s.cur]) - 10);
  o[4 + me] = 1;
  let bestOpp = 0;
  for (let i = 0; i < s.n; i++) {
    if (s.p[i].pts >= 15) o[8] = 1;
    if (i !== me) bestOpp = Math.max(bestOpp, s.p[i].pts);
  }
  for (let l = 0; l < 3; l++) o[10 + l] = s.deck[l].length;
  for (let k = 0; k < 6; k++) o[13 + k] = s.bank[k];
  for (let k = 0; k < 5; k++) for (let t = 0; t < 4; t++) o[19 + k * 4 + t] = s.bank[k] > t ? 1 : 0;
  o[39] = s.nobles.length;
  o[40] = mine.pts - bestOpp;
  o[41] = Math.max(0, 15 - mine.pts);
  o[42] = Math.max(0, 15 - bestOpp);
  for (let r = 0; r < s.n; r++) {
    const q = s.p[(me + r) % s.n];
    const b = 47 + r * 51;
    o[b] = 1;
    for (let k = 0; k < 6; k++) o[b + 1 + k] = q.tok[k];
    o[b + 7] = tokenTotal(q);
    for (let k = 0; k < 5; k++) o[b + 8 + k] = q.bonus[k];
    o[b + 13] = q.pts;
    o[b + 14] = q.ncards;
    o[b + 15] = q.res.length;
    for (let k = 0; k < 5; k++) {
      for (let t = 0; t < 3; t++) o[b + 16 + k * 3 + t] = q.tok[k] > t ? 1 : 0;
      for (let t = 0; t < 4; t++) o[b + 31 + k * 4 + t] = q.bonus[k] > t ? 1 : 0;
    }
  }
  for (let l = 0; l < 3; l++) {
    for (let i = 0; i < s.vis[l].length; i++) {
      encodeCard(s, o, NG + (l * 4 + i) * NC, s.vis[l][i], me, me, false, s.fresh === l * 4 + i);
    }
  }
  for (let r = 0; r < s.n; r++) {
    const seat = (me + r) % s.n;
    const q = s.p[seat];
    for (let i = 0; i < q.res.length; i++) {
      const unread = s.blind && seat === s.cur && i === q.res.length - 1;
      encodeCard(s, o, NG + (12 + r * 3 + i) * NC, q.res[i], seat, me, true, (r > 0 && q.hid[i]) || unread);
    }
  }
  for (let j = 0; j < s.nobles.length; j++) {
    const at = NG + EC * NC + j * NN;
    const r = nobleReq(s.nobles[j]);
    o[at] = 1;
    for (let k = 0; k < 5; k++) {
      o[at + 1 + k] = r[k];
      o[at + 6 + k] = Math.max(0, r[k] - mine.bonus[k]);
    }
    for (let d = 0; d < s.n; d++) {
      const q = s.p[(me + d) % s.n];
      let left = 0;
      for (let k = 0; k < 5; k++) left += Math.max(0, r[k] - q.bonus[k]);
      o[at + 11 + d] = left;
    }
    o[at + 15] = s.phase === PHASE_NOBLE && o[at + 11] === 0 ? 1 : 0;
  }
};

/** Weights are stored input-major so zero inputs can be skipped. */
interface Layer { i: number; o: number; w: Float32Array; b: Float32Array }

/** y[yo..] (+)= bias + W x[xo..], skipping zero inputs. */
const apply = (l: Layer, x: Float32Array, xo: number, y: Float32Array, yo: number, add = false): void => {
  const { i: ni, o: no, w, b } = l;
  if (add) for (let k = 0; k < no; k++) y[yo + k] += b[k];
  else for (let k = 0; k < no; k++) y[yo + k] = b[k];
  // Fuse up to eight active inputs per pass: far fewer loads and stores on y.
  let c = 0;
  for (let j = 0; j < ni; j++) {
    const v = x[xo + j];
    if (v === 0) continue;
    rows[c] = j * no;
    vals[c++] = v;
    if (c < 8) continue;
    c = 0;
    const r0 = rows[0], r1 = rows[1], r2 = rows[2], r3 = rows[3], r4 = rows[4], r5 = rows[5], r6 = rows[6], r7 = rows[7];
    const x0 = vals[0], x1 = vals[1], x2 = vals[2], x3 = vals[3], x4 = vals[4], x5 = vals[5], x6 = vals[6], x7 = vals[7];
    for (let k = 0; k < no; k++) {
      y[yo + k] += w[r0 + k] * x0 + w[r1 + k] * x1 + w[r2 + k] * x2 + w[r3 + k] * x3 +
        w[r4 + k] * x4 + w[r5 + k] * x5 + w[r6 + k] * x6 + w[r7 + k] * x7;
    }
  }
  for (let t = 0; t < c; t++) {
    const r = rows[t], v = vals[t];
    for (let k = 0; k < no; k++) y[yo + k] += w[r + k] * v;
  }
};
const rows = new Int32Array(8);
const vals = new Float64Array(8);

const relu = (x: Float32Array, n: number): void => {
  for (let i = 0; i < n; i++) if (x[i] < 0) x[i] = 0;
};

export interface Evaluation {
  /** Raw score per atomic action; only legal ones are meaningful. */
  logits: Float32Array;
  /** Win probability per absolute seat. */
  value: number[];
}

/** Hidden layer width plus base64 int8 weights with one scale per output. */
export interface PackedModel { hidden: number; data: string }

const fromBase64 = (text: string): Uint8Array => {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

export class Network {
  private readonly layers: Record<string, Layer> = {};
  private readonly hidden: number;
  private readonly x = new Float32Array(OBS);
  private readonly a = new Float32Array(Math.max(DC, DN, DV, NFLAT));
  private readonly emb = new Float32Array(EC * DC);
  private readonly nob = new Float32Array(EN * DN);
  private readonly trunk = new Float32Array(TRUNK_IN);
  private readonly h1: Float32Array;
  private readonly h2: Float32Array;
  private readonly q = new Float32Array(Math.max(DC, DN));
  private readonly out = new Float32Array(4);

  constructor(model: PackedModel) {
    const h = (this.hidden = model.hidden);
    this.h1 = new Float32Array(h);
    this.h2 = new Float32Array(h);
    const bytes = fromBase64(model.data);
    const view = new DataView(bytes.buffer);
    let at = 0;
    const shapes: [string, number, number][] = [
      ["c1", NC, DC], ["c2", DC, DC], ["n1", NN, DN], ["t1", TRUNK_IN, h], ["t2", h, h], ["flat", h, NFLAT],
      ["qh", h, DC], ["qc", DC, DC], ["qo", DC, 2], ["rh", h, DN], ["rn", DN, DN], ["ro", DN, 1], ["v1", h, DV], ["v2", DV, 4],
    ];
    for (const [name, i, o] of shapes) {
      const w = new Float32Array(i * o);
      const b = new Float32Array(o);
      for (let k = 0; k < o; k++, at += 4) b[k] = view.getFloat32(at, true);
      for (let k = 0; k < o; k++) {
        const scale = view.getFloat32(at, true);
        at += 4;
        for (let j = 0; j < i; j++) w[j * o + k] = view.getInt8(at++) * scale;
      }
      this.layers[name] = { i, o, w, b };
    }
  }

  /** Not re-entrant, but holds no state between calls. */
  evaluate(s: Sim): Evaluation {
    const me = s.cur;
    const { x, a, emb, nob, trunk, h1, h2, q, layers: L } = this;
    const h = this.hidden;
    encode(s, me, x);
    trunk.fill(0);
    for (let i = 0; i < NG; i++) trunk[i] = x[i] * G_SCALE[i];
    for (let e = 0; e < EC; e++) {
      const at = NG + e * NC;
      if (x[at] === 0) continue;
      for (let i = 0; i < NC; i++) x[at + i] *= C_SCALE[i];
      apply(L.c1, x, at, a, 0);
      relu(a, DC);
      apply(L.c2, a, 0, emb, e * DC);
      const pool = NG + (e < 12 ? e >> 2 : 3 + Math.floor((e - 12) / 3)) * DC;
      for (let k = 0; k < DC; k++) {
        const v = Math.max(0, emb[e * DC + k]);
        emb[e * DC + k] = v;
        trunk[pool + k] += v;
      }
    }
    for (let e = 0; e < EN; e++) {
      const at = NG + EC * NC + e * NN;
      if (x[at] === 0) continue;
      for (let i = 0; i < NN; i++) x[at + i] *= N_SCALE[i];
      apply(L.n1, x, at, nob, e * DN);
      for (let k = 0; k < DN; k++) {
        const v = Math.max(0, nob[e * DN + k]);
        nob[e * DN + k] = v;
        trunk[NG + NPOOL * DC + k] += v;
      }
    }
    apply(L.t1, trunk, 0, h1, 0);
    relu(h1, h);
    apply(L.t2, h1, 0, h2, 0);
    for (let i = 0; i < h; i++) h2[i] = Math.max(0, h2[i]) + h1[i];

    const logits = new Float32Array(N_ACTIONS);
    apply(L.flat, h2, 0, a, 0);
    for (let i = 0; i < 30; i++) logits[i] = a[i];
    logits[A_PASS] = a[30];
    for (let i = 0; i < 3; i++) logits[A_RESDECK + i] = a[31 + i];
    for (let i = 0; i < 6; i++) logits[A_DISCARD + i] = a[34 + i];
    apply(L.qh, h2, 0, q, 0);
    for (let e = 0; e < 15; e++) {
      if (x[NG + e * NC] === 0) continue;
      a.set(q.subarray(0, DC));
      apply(L.qc, emb, e * DC, a, 0, true);
      relu(a, DC);
      apply(L.qo, a, 0, this.out, 0);
      if (e < 12) {
        logits[A_BUY + e] = this.out[0];
        logits[A_RES + e] = this.out[1];
      } else logits[A_BUYRES + e - 12] = this.out[0];
    }
    if (s.phase === PHASE_NOBLE) {
      apply(L.rh, h2, 0, q, 0);
      for (let e = 0; e < s.nobles.length; e++) {
        a.set(q.subarray(0, DN));
        apply(L.rn, nob, e * DN, a, 0, true);
        relu(a, DN);
        apply(L.ro, a, 0, this.out, 0);
        logits[A_NOBLE + e] = this.out[0];
      }
    }
    apply(L.v1, h2, 0, a, 0);
    relu(a, DV);
    apply(L.v2, a, 0, this.out, 0);
    let top = -Infinity;
    for (let r = 0; r < s.n; r++) top = Math.max(top, this.out[r]);
    let sum = 0;
    const value = new Array<number>(s.n);
    for (let r = 0; r < s.n; r++) sum += value[(me + r) % s.n] = Math.exp(this.out[r] - top);
    for (let r = 0; r < s.n; r++) value[r] /= sum;
    return { logits, value };
  }
}
