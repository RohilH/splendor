// The built site in a real browser against a real Worker: Content-Security-
// Policy, invite links, the lobby, a whole game and a rematch by clicking.
import { createRequire } from "node:module";
import { button, dialog, perform, pick } from "../../tests/ui/clicks.mjs";
import { assert, checkFinished, chooseMove, LocalWorker, Player, runSuite, waitFor } from "./lib.mjs";

// Playwright is not a dependency; use a global install.
const require = createRequire(import.meta.url);
const { chromium } = (() => {
  for (const name of [process.env.PLAYWRIGHT, "playwright", "/opt/node22/lib/node_modules/playwright"]) {
    try {
      if (name) return require(name);
    } catch {
      // Try the next location.
    }
  }
  throw new Error("Playwright not found. Install it or set PLAYWRIGHT to its path.");
})();

const PORT = Number(process.env.BROWSER_E2E_PORT ?? 8730);
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };
const server = new LocalWorker(PORT);
const problems = [];
let browser;

const openPage = async (path = "/", options = {}) => {
  const context = await browser.newContext({ viewport: PHONE, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto(server.url + path);
  return page;
};

const enterName = async (page, name) => {
  await page.getByLabel("What should we call you?").fill(name);
  await page.locator('.name-form [type="submit"]').click();
};

const createRoom = async (page, name, seats) => {
  await button(page, /Play online/).click();
  await enterName(page, name);
  await button(page, "Create a room").click();
  await pick(page, "Seats", String(seats));
  await button(page, "Create room").click();
  return page.locator(".room-code").innerText();
};

/** A second connection for the same person, to know what is on their table. */
const shadow = async (page, code) => {
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem("splendor-session")));
  const player = new Player(server, session);
  await player.connect(code, "resume");
  return player;
};

const playByClicking = async (page, eyes) => {
  let version = -1;
  while (!eyes.game?.isGameOver) {
    await waitFor(() => eyes.game?.isGameOver || (eyes.isMyTurn() && eyes.game.stateVersion > version), "the next turn");
    if (eyes.game.isGameOver) return;
    version = eyes.game.stateVersion;
    const action = chooseMove(eyes.game, eyes.id);
    await perform(page, action);
    await waitFor(() => eyes.game.stateVersion > version, `the server to accept ${JSON.stringify(action)}`);
  }
};

await runSuite("browser", server, {
  "an invite link asks for a name, then seats you": async () => {
    browser = await chromium.launch();
    const ann = await openPage();
    const code = await createRoom(ann, "Ann", 3);
    const bea = await openPage(`/r/${code.toLowerCase()}`, { viewport: DESKTOP });
    await bea.getByRole("heading", { name: `Join room ${code}` }).waitFor();
    await enterName(bea, "Bea");
    await bea.getByText("Waiting for Ann to start").waitFor();
    await ann.getByText("Bea").waitFor();
    assert(new URL(bea.url()).pathname === `/r/${code}`, "the address names the room");

    // A stranger finds it in the lobby, looks in and leaves again.
    const cal = await openPage("/online", { viewport: DESKTOP });
    await enterName(cal, "Cal");
    await cal.getByRole("button", { name: "Join Ann's room" }).click();
    await ann.getByText("3 of 3").waitFor();
    await button(cal, "Leave room").click();
    await dialog(cal, "Leave this room?").getByRole("button", { name: "Leave", exact: true }).click();
    await cal.getByRole("heading", { name: "Open rooms" }).waitFor();
    await ann.getByText("2 of 3").waitFor();
    // A code that does not exist, and a malformed one.
    await cal.getByLabel("Room code").fill("ZZZZZ9");
    await cal.locator('.join-code [type="submit"]').click();
    await cal.getByRole("alert").waitFor();
    await cal.getByLabel("Room code").fill("abc");
    await cal.locator('.join-code [type="submit"]').click();
    await cal.getByText("Room codes are 6 letters or numbers.").waitFor();

    // The host mixes in a computer and changes its mind about the level.
    await button(ann, "Add computer").click();
    await pick(ann, "Difficulty", "Hard");
    await button(ann, "Add to the table").click();
    await ann.locator(".rooms .level-badge").waitFor();
    await button(ann, /^Change .* level$/).click();
    await pick(ann, "Difficulty", "Easy");
    await button(ann, "Done").click();
    await bea.locator(".rooms .level-badge", { hasText: "Easy" }).waitFor();
    await button(ann, "Start with 3 players").click();

    for (const page of [ann, bea]) await page.locator(".table").waitFor();
    const eyes = { ann: await shadow(ann, code), bea: await shadow(bea, code) };
    const stop = eyes.ann.game.stateVersion + 7;
    const until = (page, mine) => (async () => {
      let done = -1;
      while (mine.game.stateVersion < stop) {
        if (mine.isMyTurn() && mine.game.stateVersion > done) {
          done = mine.game.stateVersion;
          await perform(page, chooseMove(mine.game, mine.id));
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    })();
    await Promise.all([until(ann, eyes.ann), until(bea, eyes.bea)]);
    assert((await bea.locator(".rival .level-badge").innerText()) === "Easy", "the table shows the computer's level");

    for (const player of Object.values(eyes)) player.socket.close();

    // A lost connection, then a reload, both lead back to the same table.
    const before = problems.length;
    await server.kill();
    await bea.getByText("Reconnecting…").waitFor();
    await server.start();
    await bea.getByText("Reconnecting…").waitFor({ state: "detached", timeout: 40_000 });
    // The browser reports every refused connection; that is what we did to it.
    problems.splice(before, Infinity, ...problems.slice(before).filter((text) => !/WebSocket connection/.test(text)));
    await bea.reload();
    await bea.locator(".table").waitFor();
    await button(bea, "Menu").click();
    await button(bea, "Leave game").click();
    await dialog(bea, "Leave the game?").getByRole("button", { name: "Leave", exact: true }).click();
    await bea.getByRole("heading", { name: "Open rooms" }).waitFor();
    await ann.locator(".rival .seat-note", { hasText: "Auto" }).waitFor();
    for (const page of [ann, bea, cal]) await page.context().close();
  },

  "a whole game by clicking, then a rematch": async () => {
    const ann = await openPage("/", { reducedMotion: "reduce" });
    const code = await createRoom(ann, "Ann", 2);
    const bo = await Player.create(server, "Bo");
    await bo.connect(code);
    await button(ann, "Start with 2 players").click();
    await ann.locator(".table").waitFor();
    const eyes = await shadow(ann, code);
    await waitFor(() => bo.game && eyes.game, "the game");
    await Promise.all([bo.play(), playByClicking(ann, eyes)]);
    await checkFinished([bo, eyes]);
    await ann.locator("dialog.results").waitFor();
    assert((await ann.locator(".results tbody tr").count()) === 2, "results list both players");
    await button(ann, "Rematch").click();
    await ann.locator("dialog.results").waitFor({ state: "detached" });
    await waitFor(() => !eyes.game.isGameOver, "the rematch");
    assert((await ann.locator(".me .points, .me-points").first().innerText()).trim() === "0", "scores start again");
    if (bo.isMyTurn()) bo.move();
    await waitFor(() => eyes.isMyTurn(), "Ann's turn");
    const version = eyes.game.stateVersion;
    await perform(ann, chooseMove(eyes.game, eyes.id));
    await waitFor(() => eyes.game.stateVersion > version, "Ann's first move of the rematch");
    await ann.context().close();
  },

  "computers think in a worker under the site's policy": async () => {
    const page = await openPage("/new/computer", { viewport: DESKTOP });
    const workers = [];
    page.on("worker", (worker) => workers.push(worker.url()));
    await button(page, "Deal the cards").click();
    await page.locator(".table").waitFor();
    await waitFor(() => workers.length > 0, "the bot worker");
    await waitFor(async () => {
      // The start is shuffled, so either side may have moved first.
      const { seats, log } = await page.evaluate(() => {
        const { seats, gameState } = JSON.parse(localStorage.getItem("fivestone.local-game"));
        return { seats, log: gameState.log };
      });
      if (log.some((entry) => seats[entry.playerIndex])) return true;
      if (log.length === 0 && (await page.locator(".is-my-turn").count())) {
        await perform(page, { type: "take_gems", gems: { ruby: 1, onyx: 1, diamond: 1 } });
      }
      return false;
    }, "a computer's move");
    const fonts = await page.evaluate(() => document.fonts.ready.then((all) => [...all].filter((font) => font.status === "loaded").length));
    assert(fonts >= 2, "both typefaces load");
    await page.context().close();
  },

  "no console errors or blocked resources": async () => {
    assert(problems.length === 0, `browser reported: ${problems.join("\n")}`);
  },
});
await browser?.close();
