# Splendor

The board game Splendor in the browser: against computer opponents, passing one
device around, or online with friends and strangers (2-4 players, any mix of
people and bots).

React, TypeScript, Chakra UI and Zustand on the front; one Cloudflare Worker
with Durable Objects behind it.

## Develop

Needs Node 22.19 or newer.

```bash
npm install
npm run dev        # site on http://localhost:5173, Worker on :8787
```

No Cloudflare account is needed. The first run creates `.dev.vars` with a random
local secret. Open two browsers (or a private window) to play against yourself.

| Command | What it does |
| --- | --- |
| `npm run preview:worker` | Builds, then serves everything from the Worker on http://localhost:8787, as in production |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm test` | Rules, AI, client store and protocol |
| `npm run test:worker` | Worker and Durable Objects inside workerd, the production runtime |
| `npm run build && npm run test:online:e2e` | Full games, reconnects, a killed server and a browser against `wrangler dev` |
| `npm run deploy:check` | Builds and validates the deployment without uploading |

The online end-to-end run starts its own servers on ports 8710-8731. Run one part
with `node online.e2e.test.mjs games` (or `resilience`, `browser`). The browser
part needs Playwright with Chromium installed globally.

## Deploy

Everything runs on Cloudflare's free plan; no card is required.

```bash
npx wrangler login                                                # 1
openssl rand -base64 48 | npx wrangler secret put SESSION_SECRET  # 2
npm run deploy                                                    # 3
```

1. Opens the browser to connect your (free) Cloudflare account.
2. Creates the key that signs player sessions, and an empty Worker named
   "splendor" to hold it if there is none yet. Without this secret deploying
   fails, and the server refuses to hand out sessions. Changing it later signs
   everybody out.
3. Builds and uploads. On a new account, Wrangler asks you to choose a
   `workers.dev` subdomain. It then prints the address, like
   `https://splendor.<your-subdomain>.workers.dev`.

### Check it

```bash
npm run test:deployed -- https://splendor.<your-subdomain>.workers.dev
```

This checks `/api/health` and invite links, then plays a whole private game with
two scripted players and a bot. After that, open the site on a phone and a
computer and play one round by hand. `npx wrangler tail` shows live server logs.

### Your own domain

**The domain's DNS is on Cloudflare.** Delete any existing DNS record for the
exact name (for example the CNAME pointing to Vercel), uncomment `routes` in
`wrangler.jsonc`, put in the name, and run `npm run deploy`. Cloudflare creates
the DNS record and certificate
([docs](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).

**The DNS is somewhere else.** Custom domains need the zone on Cloudflare; a
CNAME from another provider
[needs a Business plan](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
Either

- use the `workers.dev` address; or
- add the domain to Cloudflare for free and switch its nameservers at your
  registrar (copy all other DNS records first), then follow the steps above; or
- keep the site on Vercel at your domain and use the Worker for `/api` only:
  1. In `wrangler.jsonc` set `"ALLOWED_ORIGINS": "https://splendor.example.com"`
     and run `npm run deploy`.
  2. In Vercel set `VITE_API_BASE_URL=https://splendor.<your-subdomain>.workers.dev`
     and redeploy. `vercel.json` makes invite links work there. Remove the old
     `VITE_WS_BASE_URL`.

### Roll back

```bash
npx wrangler deployments list
npx wrangler rollback            # to the previous version, or pass a version id
```

Rooms are kept. A deploy or rollback drops connections for a moment; clients
reconnect and games continue. You cannot roll back past a change to the Durable
Object classes ([docs](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)).

## Cost

$0 on the free plan. Limits reset daily at 00:00 UTC; when one is used up, online
play fails until then and nothing is charged. The site itself and games against
the computer keep working, because
[static files are free and unlimited](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/).

| Free per day | Limit | A four-player game uses about | Games per day |
| --- | --- | --- | --- |
| [Rows written](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 100,000 | 300 (2 per turn, measured) | **330** |
| [Durable Object requests](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 100,000 | 130 (bot turns, plus messages at 20 to 1) | 750 |
| [Durable Object duration](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 13,000 GB-s | 20 with three expert bots, far less otherwise | 650 |
| [Worker requests](https://developers.cloudflare.com/workers/platform/limits/) | 100,000 | 10-20, more with bad connections | 5,000+ |

These are estimates for games of about 135 turns. The duration figure assumes an
expert bot thinks for 1.5 s: 102 bot turns x 1.5 s x 0.125 GB = 19 GB-s. The row
limit is reached first either way, so expert bots do not reduce capacity.

If it gets popular, the [paid plan](https://developers.cloudflare.com/workers/platform/pricing/)
is $5 a month and includes 50 million rows written, roughly 165,000 games.

## How online play works

```
browser ── static files ───────────────> Cloudflare (free, no code runs)
   │
   ├── POST /api/session, /api/rooms ──> Worker ──> Lobby (one Durable Object)
   ├── WS /api/lobby/ws ───────────────> Worker ──> Lobby
   └── WS /api/rooms/CODE/ws ──────────> Worker ──> Room (one Durable Object each)
```

- `worker/index.ts` checks origins, sessions and rate limits, then routes.
- `worker/room.ts` is one table. It is the only authority: it validates every
  message, applies moves with `shared/game`, stores the room after each change and
  sends every player their own redacted view. `worker/roomLogic.ts` has the rules
  about seats, turns and time, without I/O.
- `worker/lobby.ts` keeps the public room list and the caps on open rooms.
- `worker/bots.ts` chooses bot moves; an agent that fails is replaced by a simpler one.
- `shared/protocol/messages.ts` defines and validates all messages.
- `src/store/onlineSessionStore.ts` is the client side.

Rooms sleep between moves. Connections stay open, heartbeats are answered without
waking them, and everything timed uses alarms. Timings and caps are in
`worker/config.ts`:

- **Bots** move after 1-2 seconds, one move per wake-up. Each has its own difficulty.
- **Lost connection:** the turn waits 45 seconds, then a bot plays it. After two
  missed turns in a row the bot keeps the seat until the player takes it back.
- **Leaving mid-game** hands the seat to a bot at once. Rejoining is possible.
- **Turn timer** (optional, 60 or 120 seconds) works the same way.
- **Nobody connected:** the game pauses. It leaves the lobby after 30 seconds and is
  deleted after 30 minutes (15 before the game starts, 5 after it ends).
- **Host gone** for 30 seconds: someone else becomes host.

Players are guests: a signed token with a random id and a name, valid for 30 days
and kept in the browser. There are no accounts, passwords or stored personal data.
IP addresses are only used, hashed, for limits on open rooms and connections.

### Notes for contributors

- Deployed Workers [freeze the clock while code runs](https://developers.cloudflare.com/workers/runtime-apis/performance/),
  though `wrangler dev` does not. Bot searches must be limited by iterations, never
  by elapsed time. A test enforces this.
- `public/_headers` sets the Content-Security-Policy. Scripts, fonts and data must
  come from the site itself.

## License

MIT
