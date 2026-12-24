# Handoff: deploying online play

Written 24 December 2026. Delete this file once online play works on the live site.

## Where things stand

- https://splendor.rohil.org (Vercel, deploys `main` automatically) has the new design, games against the computer,
  pass and play, and the trained opponents.
- **Online play is built but not deployed.** The site has no working game server yet, so "Play online" says it can't
  reach one. The old Railway server is gone and nothing should point to it.
- The server is one Cloudflare Worker named `splendor`. It has only run locally so far.
- `wrangler.jsonc` already allows requests from `https://splendor.rohil.org`.

## 1. Deploy the server

Needs Node 22.19 or newer, on an up-to-date `main`:

```bash
git checkout main && git pull
npm install
npx wrangler whoami      # should show your Cloudflare account; if not: npx wrangler login
openssl rand -base64 48 | npx wrangler secret put SESSION_SECRET
npm run deploy
```

- `secret put` may ask to create a Worker named "splendor": say yes. Run it once only. Changing the secret later signs
  everybody out.
- `npm run deploy` may ask you to choose a `workers.dev` subdomain. It then prints an address like
  `https://splendor.<your-subdomain>.workers.dev`.
- Never paste the secret into a chat, a file or a commit.

## 2. Check the server

```bash
npm run test:deployed -- https://splendor.<your-subdomain>.workers.dev
```

It plays a whole private game in about a minute and ends with "All good." The full game also runs at the `workers.dev`
address, so you can try online play there before touching the live site. A brand-new address can take a few minutes to work.

## 3. Connect the live site

Pick one.

**A. Keep Vercel (suggested).** Pushing to `main` keeps updating the site.

1. In Vercel, open the `splendor` project's environment variables.
2. Set `VITE_API_BASE_URL` to the `workers.dev` address, without a slash at the end, for Production.
3. Remove `VITE_WS_BASE_URL` if it is there. Nothing uses it now.
4. Redeploy the latest production deployment. The value is built into the site, so it has no effect until then.

Changes to `worker/` or `shared/` also need `npm run deploy`; Vercel only updates the site. Vercel preview links can't
play online, because only the live address is on the allowed list.

**B. Serve everything from Cloudflare.** The DNS for `rohil.org` is already on Cloudflare, so this works if that is the
account you logged in to. Follow "The domain's DNS is on Cloudflare" in the [README](../README.md#your-own-domain). The
site is offline between deleting the old DNS record and the deploy finishing, and every later update needs `npm run deploy`.

## 4. Try it for real

1. Open the live site on a phone and a computer.
2. Create a public room on one, and find it in the room list on the other.
3. Create a private room and join it from its invite link.
4. Add an Expert computer and play a few rounds with `npx wrangler tail` running.
5. Lock the phone mid-game, unlock it, and check that the game carries on.

## If something goes wrong

| What you see | Likely cause |
| --- | --- |
| Deploy says `SESSION_SECRET` is missing | Run the `secret put` line in step 1 |
| "Can't reach the game server" on the live site | `VITE_API_BASE_URL` is missing or wrong, or the site wasn't redeployed after setting it |
| Works on `workers.dev` but not the live site | The site's address isn't in `ALLOWED_ORIGINS` in `wrangler.jsonc`; fix it and run `npm run deploy` |
| CPU limit errors in `wrangler tail` when Expert moves | Lower `expertIterations` in `worker/config.ts` (now 400) and deploy |
| A bad deploy | `npx wrangler rollback` |

## Not tested yet

- A real Cloudflare deploy, including whether the free plan gives Expert enough CPU time.
- Physical phones, Safari and Firefox.
- The computer opponents against people.

## Open decisions

- **Name.** The site says "Fivestone". Change it in `src/brand.ts`, and redraw `public/icons/share.png`, which has the
  name in the picture.
- **Reserving from the top of a deck.** It is an official rule and stays for now. Removing it means changing the engine,
  the interface and the computer opponents.
- **Games nobody can continue.** They now end and the highest score wins. This is a house rule.

## Good to know

- Costs and free-plan limits are in the [README](../README.md#cost).
- [Strategy guide](strategy-guide.md); how the opponents were trained and tested: [`ai/README.md`](../ai/README.md).
- The trained networks the game uses are in `shared/ai/models/`. The training checkpoints and raw logs were on a
  temporary machine and are not in the repo.
- History: pull requests #17 (rules), #18 (server), #19 (design), #20 (opponents), #21 (printed costs), #22 (all moves).
