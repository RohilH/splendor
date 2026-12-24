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
weights, 411 KiB as int8.

**Stage 1, PPO.** Masked actor-critic self-play from random weights, 2 players only.
Reward is the win share; there is no shaped reward. (A game stopped after 70 rounds goes
to the points leader; this practically never happens once the policy can finish games.)
A fifth of the games are against past versions and the scripted planner.

**Stage 2, learning from search.** A quarter of the self-play decisions are made by a
32-iteration search. The network learns to predict the search's improved policy, and
win probabilities from TD(0.97) returns. This was far more efficient than PPO here.

**Search.** Gumbel sequential halving over the 12 most promising root moves, PUCT below,
max-n backups of the win probabilities. Unknown cards are sampled before the search and
again at every reveal inside the tree. The work is capped by iterations, never by the
clock alone, because clocks stand still during computation in Cloudflare Workers.

