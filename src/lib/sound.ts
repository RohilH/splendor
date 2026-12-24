import { useSettings } from "./settings";

/** All sounds are synthesised, so there are no audio files to load. */
export type Sound = "tap" | "token" | "card" | "buy" | "reserve" | "noble" | "turn" | "error" | "win";

let context: AudioContext | null = null;

const audio = (): AudioContext | null => {
  if (typeof AudioContext === "undefined") return null;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume().catch(() => undefined);
  return context;
};

// Browsers only allow audio after a gesture; creating the context on the first
// one avoids an autoplay warning and a silent first sound.
if (typeof window !== "undefined") {
  const unlock = () => {
    if (useSettings.getState().sound) audio();
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
}

const note = (ctx: AudioContext, freq: number, at: number, length: number, gain: number, type: OscillatorType = "sine") => {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  const start = ctx.currentTime + at;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  amp.gain.setValueAtTime(0, start);
  amp.gain.linearRampToValueAtTime(gain, start + 0.006);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(amp).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + length + 0.02);
};

const swish = (ctx: AudioContext, at: number, length: number, gain: number, freq: number) => {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / data.length);
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.value = freq;
  amp.gain.value = gain;
  source.connect(filter).connect(amp).connect(ctx.destination);
  source.start(ctx.currentTime + at);
};

const chime = (ctx: AudioContext, freqs: number[], step: number, gain: number) =>
  freqs.forEach((freq, i) => {
    note(ctx, freq, i * step, 0.5, gain, "triangle");
    note(ctx, freq * 2.01, i * step, 0.25, gain * 0.3);
  });

const PLAYERS: Record<Sound, (ctx: AudioContext) => void> = {
  tap: (ctx) => note(ctx, 520, 0, 0.05, 0.05, "triangle"),
  token: (ctx) => {
    note(ctx, 2100, 0, 0.09, 0.05);
    note(ctx, 3170, 0.012, 0.12, 0.03);
  },
  card: (ctx) => swish(ctx, 0, 0.16, 0.16, 1800),
  reserve: (ctx) => {
    swish(ctx, 0, 0.2, 0.16, 1100);
    note(ctx, 392, 0.09, 0.22, 0.06, "triangle");
  },
  buy: (ctx) => {
    swish(ctx, 0, 0.14, 0.1, 2200);
    chime(ctx, [523.25, 783.99], 0.07, 0.08);
  },
  noble: (ctx) => chime(ctx, [392, 523.25, 659.25, 783.99], 0.09, 0.08),
  turn: (ctx) => chime(ctx, [659.25, 880], 0.1, 0.06),
  error: (ctx) => {
    note(ctx, 180, 0, 0.12, 0.09, "triangle");
    note(ctx, 150, 0.08, 0.14, 0.08, "triangle");
  },
  win: (ctx) => chime(ctx, [392, 493.88, 587.33, 783.99, 987.77, 1174.66], 0.12, 0.09),
};

const BUZZ: Partial<Record<Sound, number | number[]>> = {
  token: 8,
  buy: 18,
  reserve: 14,
  noble: [14, 40, 22],
  turn: 24,
  error: [12, 30, 12],
  win: [24, 60, 24, 60, 50],
};

export const play = (sound: Sound): void => {
  if (!useSettings.getState().sound) return;
  if (typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive) {
    const buzz = BUZZ[sound];
    if (buzz) navigator.vibrate?.(buzz);
  } else return;
  const ctx = audio();
  if (ctx) PLAYERS[sound](ctx);
};
