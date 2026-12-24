// Checks a deployed game: node worker/e2e/smoke.mjs https://your-address
// Two scripted players and a bot play a private game to the end (~1 minute).
import { assert, checkFinished, Server, startTable } from "./lib.mjs";

const address = process.argv[2];
if (!address) {
  console.error("Usage: node worker/e2e/smoke.mjs https://your-address");
  process.exit(1);
}
const server = new Server(address);

const health = await fetch(`${server.url}/api/health`);
console.log(`health: ${health.status} ${await health.text()}`);
assert(health.ok, "the server is healthy");

const page = await fetch(`${server.url}/r/ABC234`);
assert(page.ok && (await page.text()).includes('id="root"'), "invite links serve the site");
console.log("site: ok");

const { code, players } = await startTable(server, 2, ["easy"], { visibility: "private" });
console.log(`room ${code}: started, playing...`);
// Slow enough for the server's message limit.
await Promise.all(players.map((player) => player.play(() => false, 200)));
await checkFinished(players);
console.log(`game: finished after ${players[0].game.stateVersion} turns`);
for (const player of players) player.send({ type: "leave" });
console.log("All good.");
