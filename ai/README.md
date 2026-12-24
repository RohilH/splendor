# How the bots were trained

Three networks (2, 3 and 4 players), trained by self-play on one 4-core machine
and shipped as plain TypeScript in `shared/ai`.

| Level | What it does |
| --- | --- |
| easy | Scores moves by hand-written rules plus a lot of noise (`shared/ai/scripted.ts`) |
| medium | One-move-ahead hand-written planner (`shared/ai/planner.ts`) |
| hard | The trained network's first choice, one evaluation per decision |
| expert | The same network guiding a tree search (`shared/ai/search.ts`) |

No level reads hidden information: `Sim.fromState` never looks at deck contents or
at opponents' face-down cards, and a test swaps those cards and checks that every
level still decides the same.

## Parts

- `sim/` Rust: rules (`game.rs`), observations (`obs.rs`), inference (`net.rs`),
  search (`mcts.rs`), scripted agents, batched self-play, matches, C ABI for Python.
- `train/` Python: model, PPO (`ppo.py`), search-based training (`az.py`),
  export to int8 TypeScript (`export.py`), study analysis (`analyse.py`).
- `tools/` card generator, differential test, engine-level benchmark, final evaluation.

`shared/game/engine.ts` stays the source of truth. `tools/parityDump.ts` plays random
games in TypeScript and `parity` replays them in Rust, comparing the set of legal
moves and the complete state after every action.

## Method

**Decisions.** 72 atomic actions with legality masks. Returning tokens is a sequence of
single-token decisions, and choosing a noble is its own decision. Two kinds of dominated
moves are never considered: taking fewer tokens than possible, and passing while
another move exists.

**Input.** 1,291 small integers seen from the player to act: tokens, bonuses, scores, bank,
and for each card and noble the remaining cost for every player.

**Network.** One encoder shared by all cards (40-64-64) and one for nobles (16-32), summed
per group, then two hidden layers of 320 with a residual connection. Outputs: a score per
action (cards are scored by a shared head) and a win probability per seat. About 414,000
weights, 411 KiB as int8. Rounding to int8 costs no measurable strength (49.7% +- 0.5 against
the float version, 2 players).

**Stage 1, PPO.** Masked actor-critic self-play from random weights, 2 players only.
Reward is the win share; there is no shaped reward. (A game stopped after 70 rounds goes
to the points leader; this practically never happens once the policy can finish games.)
A fifth of the games are against past versions and the scripted planner.

**Stage 2, learning from search.** Some of the self-play decisions are made by a search:
first a quarter of them with 32 iterations, in the last phase 12% with 96 iterations. The network learns to predict the search's improved policy, and
win probabilities from TD(0.97) returns. This was far more efficient than PPO here.

**Search.** Gumbel sequential halving over the 12 most promising root moves, PUCT below,
max-n backups of the win probabilities. Unknown cards are sampled before the search and
again at every reveal inside the tree. The work is capped by iterations, never by the
clock alone, because clocks stand still during computation in Cloudflare Workers.

At expert level the browser uses 1,500 iterations (or 1.5 s, whichever comes first) and
the server 400 (`expertIterations` in `worker/config.ts`).

## Training runs

One 4-core machine without a GPU. Wall hours are per run; the runs shared the four cores.

| Run | Start | Wall hours | Games | Decisions |
| --- | --- | --- | --- | --- |
| 2 players, PPO | random weights | 0.22 | 41,000 | |
| 2 players, search | PPO network | 3.90 | 681,000 | 37.3 M |
| 3 players, search | 2-player network after 1.7 h | 3.05 | 416,000 | 31.6 M |
| 4 players, search | short 4-player PPO from the first 2-player network | 4.30 | 498,000 | 51.9 M |

A first 3-player run (1.15 h, 117,000 games) was thrown away: it had started from a very
early 2-player network, and the later 2-player network beat it at its own table.

Settings: PPO with Adam 5e-4 to 1e-4, clip 0.2, 2 epochs, lambda 0.95, entropy 0.01 to 0.002,
2,048 games per iteration, 20% of games against others. Search stage with AdamW 3e-4 to 5e-5,
weight decay 1e-4, 300 to 512 games per iteration, replay of the last 6 iterations (8 in the
last phase), each sample used about twice, batches of 2,048, 15% of games against past
versions, averaged weights exported.

What did not help: PPO alone (it levelled off far below the search stage), training on
colour-swapped copies of positions (51.6% +- 1.3 for not doing it), and trusting the value estimate too
little in the search (`cv` 25 beat 12 in 70% of games; 50 is used).

## Results

One seat plays the first level, every other seat the second, and the seats rotate over the same
deals. The baseline is what a player of equal strength would score. Margins are 95%, by deal. These
deals were never used for tuning. Matches in the Rust simulator:

| Win share | 2 players (baseline 50%) | 3 players (33.3%) | 4 players (25%) |
| --- | --- | --- | --- |
| expert, 1,500 iterations, vs hard | 88.7 +- 2.6 | 62.6 +- 4.2 | 49.1 +- 4.1 |
| expert, 400 iterations (server), vs hard | 84.9 +- 2.8 | 53.9 +- 4.0 | 41.8 +- 3.6 |
| expert, 1,500 iterations, vs medium | 100.0 (240 games) | 96.3 +- 2.6 | 94.6 +- 2.6 |
| expert, 400 iterations, vs medium | 99.5 +- 0.6 | 96.0 +- 1.6 | 92.3 +- 2.3 |
| expert 1,500 vs expert 400 | 61.3 +- 7.0 | 35.5 +- 7.4 | 31.3 +- 6.5 |
| hard vs medium | 97.2 +- 0.3 | 88.9 +- 0.6 | 87.7 +- 0.7 |
| hard vs the network after PPO | 96.1 +- 0.4 | 85.1 +- 0.7 | 84.1 +- 0.8 |
| hard vs the network halfway through training | 59.4 +- 0.9 | 38.1 +- 0.9 | 39.5 +- 0.9 |

Matches in the real TypeScript engine, including the Q-table bot that used to be "hard"
(`LEGACY=<checkout of e6d6452>`, 120 to 200 deals; expert rows have fewer):

| Win share | 2 players | 3 players | 4 players |
| --- | --- | --- | --- |
| easy vs random | 89.9 +- 2.9 | 81.9 +- 4.2 | 85.8 +- 3.8 |
| medium vs easy | 79.5 +- 4.1 | 86.1 +- 3.8 | 89.1 +- 3.1 |
| hard vs medium | 97.8 +- 1.6 | 88.6 +- 3.1 | 89.7 +- 3.6 |
| easy vs old Q-table | 40.5 +- 5.2 | 17.8 +- 4.4 | 18.8 +- 4.1 |
| medium vs old Q-table | 82.8 +- 3.8 | 80.8 +- 4.3 | 81.4 +- 3.7 |
| hard vs old Q-table | 99.5 +- 0.6 | 98.3 +- 1.3 | 94.2 +- 2.5 |
| old Q-table vs random | 96.9 +- 1.7 | 95.6 +- 2.0 | 91.6 +- 3.3 |
| expert (400) vs old Q-table | 100.0 +- 0.0 | 100.0 +- 0.0 | 96.9 +- 6.1 |
| expert (400) vs hard | 80.0 +- 13.1 | 60.0 +- 16.3 | 43.8 +- 25.8 |

Reading the tables:

- The extra search counts for less as seats are added. At a table of four, one expert wins about half
  of the games against three hard bots, so it still loses the other half.
- Easy is weaker than the old Q-table bot, medium and hard are stronger.
- The bots have not been tested against people. Nothing here shows that they are unbeatable.
- Training had not fully levelled off: the last 2-player network still beat one from shortly
  before the end with 55.2% +- 1.1.
- Each network is needed for its own table size. In the seat of the matching network, the
  2-player network won 21.1% at three (baseline 33.3%) and 7.2% at four (25%); the 4-player network
  won 3.5% at two (50%).
- One expert move at 400 iterations took about 140 ms of CPU in the local Workers runtime (max 380 ms),
  measured while the machine was busy; 1,500 iterations took about 520 ms (max 1.6 s). Phones and
  Cloudflare itself were not measured.

## Reproduce

```bash
export CARGO_TARGET_DIR=/tmp/fivestone SPLENDOR_LIB=/tmp/fivestone/release/libsplendor_sim.so
(cd ai/sim && RUSTFLAGS="-C target-cpu=native" cargo build --release)

# The Rust rules must agree with shared/game/engine.ts
npx tsx ai/tools/parityDump.ts 1000 1 | $CARGO_TARGET_DIR/release/parity

# Python needs torch and numpy
cd ai/train
python ppo.py --n 2 --out runs/ppo2 --hours 0.25 --threads 4
python az.py --n 2 --out runs/az2 --init runs/ppo2/latest.pt --hours 4 --threads 4
python warm.py runs/az2/latest.pt runs/warm3.pt 3
python az.py --n 3 --out runs/az3 --init runs/warm3.pt --games 400 --hours 3 --threads 4
python check.py                                # Rust and PyTorch give the same numbers

cd ../..
ai/tools/ship.sh 2 ai/train/runs/az2/<snapshot>.bin   # writes shared/ai/models and the test fixture
npx vitest run shared/ai
npx tsx ai/tools/bench.ts 2 200 hard medium           # matches in the real engine
npx tsx ai/tools/replay.ts 5 expert expert            # one readable game
```

Runs resume from `latest.pt`. Training is not bit-for-bit repeatable, because iterations depend on timing.
`tools/jobs.sh` lists the evaluation and study jobs, and `train/report.py` turns their
output into `docs/strategy-data.json`.
