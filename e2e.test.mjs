/**
 * Plays the real UI by clicking it: npm run test:e2e
 * Starts its own dev server unless BASE_URL is set (then the mock online flow,
 * which exists only in development, is skipped).
 */
import assert from "node:assert/strict";
import { applyGameAction } from "./shared/game/engine";
import { chooseAction, cheap, crowd, playOut, saved, seededRng } from "./tests/ui/fixtures";
import { chromium, openPage, runJobs, withServer } from "./tests/ui/harness";

const KEY = "fivestone.local-game";
const SIZES = { phone: { width: 390, height: 844 }, side: { width: 844, height: 390 }, desktop: { width: 1280, height: 720 } };
const GEM = { diamond: "Diamond", sapphire: "Sapphire", emerald: "Emerald", ruby: "Ruby", onyx: "Onyx", gold: "Gold" };
const zero = { diamond: 0, sapphire: 0, emerald: 0, ruby: 0, onyx: 0, gold: 0 };

const read = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
const state = async (page) => (await read(page)).gameState;
const button = (page, name) => page.getByRole("button", { name });
const dialog = (page, name) => page.getByRole("dialog", { name });

const waitVersion = (page, version) =>
  page.waitForFunction(([key, v]) => JSON.parse(localStorage.getItem(key)).gameState.stateVersion >= v, [KEY, version]);

const openSave = async (page, base, save) => {
  await page.goto(`${base}/icons/icon.svg`);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, save]);
  await page.goto(`${base}/play`);
  await page.locator(".table").waitFor();
};

const returnTokens = async (page, discard) => {
  const sheet = dialog(page, /^Return/);
  for (const [gem, count] of Object.entries(discard)) {
    for (let i = 0; i < count; i += 1) await sheet.getByRole("button", { name: new RegExp(`^Return a ${gem}`) }).click();
  }
  await sheet.getByRole("button", { name: "Return and finish" }).click();
};

/** Perform an engine action the way a person would. */
const perform = async (page, action) => {
  switch (action.type) {
    case "take_gems": {
      for (const [gem, count] of Object.entries(action.gems)) {
        for (let i = 0; i < count; i += 1) await page.locator(`[data-anchor="bank:${gem}"]`).click();
      }
      await button(page, /^Take \d$/).click();
      if (action.discard) await returnTokens(page, action.discard);
      break;
    }
    case "purchase_card":
      await page.locator(`[data-anchor="slot:${action.level}:${action.cardIndex}"] button`).click();
      await button(page, /^Buy/).click();
      break;
    case "purchase_reserved_card":
      await page.locator(".reserve li").nth(action.cardIndex).locator("button").click();
      await button(page, /^Buy/).click();
      break;
    case "reserve_card":
      await page.locator(`[data-anchor="slot:${action.level}:${action.cardIndex}"] button`).click();
      await button(page, /^Reserve/).last().click();
      if (action.discard) await returnTokens(page, action.discard);
      break;
    case "reserve_deck":
      await page.locator(`[data-anchor="deck:${action.level}"]`).click();
      await page.locator("dialog").getByRole("button", { name: /^Reserve/ }).click();
      if (action.discard) await returnTokens(page, action.discard);
      break;
    case "select_noble":
      await page.locator(".noble-choice-button").nth(action.nobleIndex).click();
      break;
    case "end_turn":
      if (await button(page, "No moves: pass").isVisible()) await button(page, "No moves: pass").click();
      else {
        await button(page, "Menu").click();
        await button(page, "Pass this turn").click();
      }
      await dialog(page, "Pass this turn?").getByRole("button", { name: "Pass", exact: true }).click();
      break;
  }
};

/** Mostly the greedy player, but it also draws blind and overfills its hand. */
const decide = (game, rng, seen) => {
  const greedy = chooseAction(game, rng);
  if (game.showNobleSelection || greedy.type.startsWith("purchase")) return greedy;
  const player = game.players[game.currentPlayer];
  const held = Object.values(player.gems).reduce((a, b) => a + b, 0);
  const available = Object.keys(GEM).filter((gem) => gem !== "gold" && game.gems[gem] > 0);
  const legal = (action) => !applyGameAction(game, player.userId, action).error;
  if (held >= 8 && available.length >= 3 && !seen.discard) {
    const gems = Object.fromEntries(available.slice(0, 3).map((gem) => [gem, 1]));
    const discard = {};
    let excess = held + 3 - 10;
    for (const gem of Object.keys(GEM)) {
      const give = Math.min(excess, player.gems[gem]);
      if (give > 0) discard[gem] = give;
      excess -= Math.max(0, give);
    }
    if (legal({ type: "take_gems", gems, discard })) return { type: "take_gems", gems, discard };
  }
  if (!seen.reserve_deck && player.reservedCards.length < 3 && held < 10) return { type: "reserve_deck", level: 1 };
  return greedy;
};

const fullGame = (browser, base, { players, viewport, seed }) => async () => {
  const { page, finish } = await openPage(browser, { viewport, reducedMotion: "reduce" });
  await page.goto(base);
  await button(page, /Pass and play/).click();
  for (let i = 2; i < players; i += 1) await button(page, "Add a player").click();
  for (let i = 0; i < players; i += 1) await page.getByLabel(`Name for seat ${i + 1}`, { exact: true }).fill(`P${i + 1}`);
  await button(page, "Deal the cards").click();
  await page.locator(".table").waitFor();
  const rng = seededRng(seed);
  const seen = {};
  let game = await state(page);
  assert.equal(game.players.length, players);
  for (let move = 0; !game.isGameOver; move += 1) {
    assert.ok(move < 400, "game should finish");
    const action = decide(game, rng, seen);
    const expected = applyGameAction(game, game.players[game.currentPlayer].userId, action);
    assert.equal(expected.error, undefined);
    await perform(page, action);
    await waitVersion(page, game.stateVersion + 1);
    game = await state(page);
    assert.deepEqual(game.players, expected.state.players, `move ${move} (${action.type}) did what the engine says`);
    seen[action.type] = true;
    if (action.discard) seen.discard = true;
  }
  for (const kind of ["take_gems", "discard", "reserve_deck", "purchase_card", "purchase_reserved_card"]) assert.ok(seen[kind], `played a ${kind}`);
  const results = page.locator("dialog.results");
  await results.waitFor();
  assert.equal(await results.locator("tbody tr").count(), players);
  assert.match(await results.locator("h2").innerText(), /win/);
  const before = game.players.map((p) => p.name);
  await results.getByRole("button", { name: "Play again" }).click();
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).gameState.stateVersion === 0, KEY);
  assert.deepEqual((await state(page)).players.map((p) => p.name), [...before.slice(1), before[0]], "the start moves round");
  await finish();
};

const mixedTable = (browser, base) => async () => {
  const { page, finish } = await openPage(browser, { viewport: SIZES.phone });
  await page.goto(`${base}/new/friends`);
  await page.getByLabel("Name for seat 1", { exact: true }).fill("Ana");
  await page.getByLabel("Name for seat 2", { exact: true }).fill("Ben");
  for (const [seat, level] of [[3, "Hard"], [4, "Expert"]]) {
    await button(page, "Add a player").click();
    await page.getByRole("group", { name: `Seat ${seat} is played by` }).getByText("Computer").click();
    await page.getByRole("group", { name: `Difficulty for seat ${seat}` }).getByText(level).click();
  }
  await page.getByLabel("Shuffle who goes first").uncheck();
  await button(page, "Deal the cards").click();
  await page.locator(".table").waitFor();
  assert.deepEqual((await read(page)).seats, [null, null, "hard", "expert"]);

  // Ana draws blind. Ben must not see it, and Ana gets it back face down.
  await perform(page, { type: "reserve_deck", level: 2 });
  await page.getByText("Ben's turn").first().waitFor();
  await page.locator(".rival", { hasText: "Ana" }).click();
  await page.getByRole("img", { name: "Level 2 card, face down" }).waitFor();
  await button(page, "Close").click();
  await perform(page, { type: "take_gems", gems: { ruby: 1, onyx: 1, diamond: 1 } });

  await page.locator(".status", { hasText: "is thinking" }).waitFor();
  assert.equal(await page.locator(".me-name").innerText(), "Ben", "the screen stays with the last person while bots play");
  await page.getByText("Ana's turn").first().waitFor({ timeout: 30_000 });
  const game = await state(page);
  assert.equal(game.log.filter((entry) => entry.playerIndex >= 2).length, 2, "both computers moved");
  assert.equal(await page.locator(".rival .level-badge").count(), 2);
  await button(page, /^Reserved level 2 card, face down/).click();
  await page.locator("dialog .price").waitFor();
  await button(page, "Close").click();

  // Setup is remembered, and so is the game after a reload.
  await page.reload();
  await page.getByText("Ana's turn").first().waitFor();
  assert.equal((await state(page)).stateVersion, game.stateVersion);
  await button(page, "Menu").click();
  await button(page, "Save and exit").click();
  await button(page, /Resume your game/).waitFor();
  await button(page, /Pass and play/).click();
  assert.equal(await page.getByLabel("Name for seat 2", { exact: true }).inputValue(), "Ben");
  assert.ok(await page.getByRole("group", { name: "Difficulty for seat 4" }).getByLabel("Expert").isChecked());
  await finish();
};

const quiet = () => {
  const game = playOut(2, 3, () => true);
  return structuredClone(game);
};

const tokenRules = (browser, base) => async () => {
  const { page, finish } = await openPage(browser, { viewport: SIZES.phone });
  const game = quiet();
  game.gems = { ...zero, diamond: 4, sapphire: 3, ruby: 2, emerald: 2, onyx: 0, gold: 5 };
  game.players[0].gems = { ...zero, ruby: 4, emerald: 5 };
  await openSave(page, base, saved(game, [null, null]));
  const bank = (gem) => page.locator(`[data-anchor="bank:${gem}"]`);
  const says = async (text) => page.locator(".hint-message", { hasText: text }).waitFor();

  await bank("gold").click({ force: true });
  await says("Gold only comes with a reserve");
  await bank("onyx").click({ force: true });
  await says("out of onyx");
  await bank("sapphire").click();
  await bank("sapphire").click({ force: true });
  await says("A pair needs 4");
  await bank("diamond").click();
  await bank("diamond").click({ force: true });
  await says("only thing you take");
  await bank("ruby").click();
  await bank("emerald").click({ force: true });
  await says("Three tokens is the most");
  await button(page, "Undo token choice").click({ timeout: 6000 });
  assert.equal(await page.locator(".bank-token.is-staged").count(), 0);
  assert.equal((await state(page)).stateVersion, 0, "nothing was sent while choosing");

  // 9 + 3 tokens: two must go back, and backing out of the picker is free.
  for (const gem of ["diamond", "sapphire", "ruby"]) await bank(gem).click();
  await button(page, "Take 3").click();
  await dialog(page, "Return 2 tokens").waitFor();
  assert.ok(await button(page, "Pick 2 more").isDisabled());
  await button(page, "Close").click();
  assert.equal((await state(page)).stateVersion, 0);
  await button(page, "Take 3").click();
  await returnTokens(page, { emerald: 1, ruby: 1 });
  await waitVersion(page, 1);
  assert.deepEqual((await state(page)).players[0].gems, { ...zero, diamond: 1, sapphire: 1, ruby: 4, emerald: 4 });
  await finish();
};

const reserveAtLimit = (browser, base) => async () => {
  const { page, finish } = await openPage(browser, { viewport: SIZES.side });
  const game = quiet();
  game.players[0].gems = { ...zero, ruby: 5, emerald: 5 };
  game.players[1].gems = { ...zero, ruby: 5, emerald: 5 };
  await openSave(page, base, saved(game, [null, null]));
  await page.locator('[data-anchor="slot:3:0"] button').click();
  await button(page, /^Reserve \+/).click();
  await dialog(page, "Return 1 token").waitFor();
  await button(page, "Skip the gold").click();
  await waitVersion(page, 1);
  assert.equal((await state(page)).players[0].gems.gold, 0);
  await perform(page, { type: "reserve_deck", level: 3, discard: { ruby: 1 } });
  await waitVersion(page, 2);
  const ben = (await state(page)).players[1];
  assert.deepEqual([ben.gems.gold, ben.gems.ruby, ben.reservedCards[0].faceDown], [1, 4, true]);
  await finish();
};

const nobleChoice = (browser, base) => async () => {
  const { page, finish } = await openPage(browser, { viewport: SIZES.phone });
  const game = quiet();
  const own = (gem, count) => Array.from({ length: count }, () => cheap(gem, { onyx: 1 }, 0));
  game.players[0].purchasedCards = [...own("ruby", 4), ...own("emerald", 4), ...own("onyx", 3)];
  game.players[0].gems = { ...zero, diamond: 1 };
  game.visibleCards.level1[0] = cheap("onyx", { diamond: 1 });
  game.nobles = [
    { id: "noble-suleiman", points: 3, requirements: { onyx: 4, ruby: 4 } },
    { id: "noble-mary", points: 3, requirements: { emerald: 4, onyx: 4 } },
  ];
  await openSave(page, base, saved(game, [null, null]));
  await page.locator('[data-anchor="slot:1:0"] button').focus();
  await page.keyboard.press("Enter");
  await dialog(page, "Level 1 onyx").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement?.closest("[data-anchor]")?.getAttribute("data-anchor")), "slot:1:0", "focus returns to the card");
  await page.keyboard.press("Enter");
  await button(page, /^Buy/).focus();
  await page.keyboard.press("Enter");
  await dialog(page, "Two nobles want to visit").waitFor();
  await page.keyboard.press("Escape");
  await button(page, /^Choose Philippa Dunmore/).click();
  await waitVersion(page, 2);
  const after = await state(page);
  assert.deepEqual(after.players[0].nobles.map((noble) => noble.id), ["noble-mary"]);
  assert.equal(after.currentPlayer, 1);
  await finish();
};

const ending = (browser, base) => async () => {
  const { page, finish } = await openPage(browser, { viewport: SIZES.desktop, reducedMotion: "reduce" });
  const game = quiet();
  // The start player reaches 15, then the last player draws level in every way.
  for (const player of game.players) {
    player.purchasedCards = Array.from({ length: 2 }, () => cheap("ruby", { onyx: 1 }, 5));
    player.gems = { ...zero, diamond: 1 };
  }
  game.visibleCards.level1[0] = cheap("ruby", { diamond: 1 }, 5);
  game.visibleCards.level1[1] = cheap("ruby", { diamond: 1 }, 5);
  await openSave(page, base, saved(game, [null, null]));
  await perform(page, { type: "purchase_card", level: 1, cardIndex: 0 });
  await page.getByText("Final round: Marguerite has 15").waitFor();
  await perform(page, { type: "purchase_card", level: 1, cardIndex: 1 });
  await page.getByRole("heading", { name: "Marguerite and Bram share the win" }).waitFor();
  assert.equal(await page.locator(".scores .is-winner").count(), 2);
  await finish();
};

const versusComputer = (browser, base) => async () => {
  const { page, finish } = await openPage(browser, { viewport: SIZES.side });
  // A crowded late game with three computers has to run to its end by itself.
  const late = crowd(playOut(4, 5, (s) => s.currentPlayer === 0 && s.players.some((p) => p.purchasedCards.length >= 9)));
  late.players[0].purchasedCards.push(...Array.from({ length: 3 }, () => cheap("ruby", { onyx: 1 }, 5)));
  await openSave(page, base, saved(late, [null, "easy", "medium", "expert"]));
  assert.equal(await page.locator(".rival .level-badge").count(), 3);
  const rng = seededRng(1);
  let game = await state(page);
  await perform(page, chooseAction(game, rng));
  await waitVersion(page, game.stateVersion + 1);
  await page.locator("dialog.results").waitFor({ timeout: 40_000 });
  game = await state(page);
  assert.ok(game.isGameOver);
  assert.equal(await page.locator(".results .level-badge").count(), 3, "results show each computer's level");
  await finish();
};

const onlineFlow = (browser, base) => async () => {
  const { page, finish } = await openPage(browser, { viewport: SIZES.phone });
  await page.goto(`${base}/r/BRINE4?mock=new`);
  await page.getByRole("heading", { name: "Join room BRINE4" }).waitFor();
  await page.getByLabel("What should we call you?").fill("Robin");
  await button(page, "Join the room").click();
  await page.getByText("Waiting for Amara to start").waitFor();
  assert.equal(new URL(page.url()).pathname, "/r/BRINE4");
  await button(page, "Leave room").click();
  await dialog(page, "Leave this room?").getByRole("button", { name: "Leave", exact: true }).click();
  await page.getByRole("heading", { name: "Open rooms" }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/online");

  await page.getByLabel("Room code").fill("nope");
  await button(page, "Join").and(page.locator('[type="submit"]')).click();
  await page.getByRole("alert").getByText("No room with that code").waitFor();
  await button(page, "Dismiss").click();

  await button(page, "Create a room").click();
  await page.getByRole("group", { name: "Seats" }).getByText("3").click();
  await button(page, "Create room").click();
  await page.getByText("1 of 3").waitFor();
  assert.ok(await button(page, "Waiting for a second player").isDisabled());
  for (const level of ["Hard", "Easy"]) {
    await button(page, "Add computer").click();
    await page.getByRole("group", { name: "Difficulty" }).getByText(level).click();
    await button(page, "Add to the table").click();
  }
  await button(page, "Change Bram's level").click();
  await page.getByRole("group", { name: "Difficulty" }).getByText("Expert").click();
  await button(page, "Done").click();
  assert.deepEqual(await page.locator(".rooms .level-badge").allInnerTexts(), ["Hard", "Expert"]);
  await button(page, "Start with 3 players").click();

  await page.locator(".table").waitFor();
  assert.match(await page.locator(".timer").innerText(), /^(1:00|0:5\d)$/, "countdown ignores the device clock");
  await perform(page, { type: "take_gems", gems: { ruby: 1, onyx: 1, emerald: 1 } });
  await page.locator(".status", { hasText: "Pilar" }).first().waitFor();
  await page.getByText("Your turn").first().waitFor({ timeout: 20_000 });
  await button(page, "Menu").click();
  await button(page, "Leave game").click();
  await dialog(page, "Leave the game?").getByRole("button", { name: "Leave", exact: true }).click();
  await page.getByRole("heading", { name: "Open rooms" }).waitFor();

  await page.goto(`${base}/online?mock=autoplay`);
  await button(page, /Take back control/).click();
  await button(page, /Take back control/).waitFor({ state: "detached" });
  await page.goto(`${base}/online?mock=reconnecting`);
  await page.getByText("Reconnecting…").waitFor();
  await finish();
};

await withServer(5310, async (base) => {
  const browser = await chromium.launch();
  const jobs = [
    { name: "two people play a whole game on a phone", run: fullGame(browser, base, { players: 2, viewport: SIZES.phone, seed: 7 }) },
    { name: "four people play a whole game on a phone held sideways", run: fullGame(browser, base, { players: 4, viewport: SIZES.side, seed: 12 }) },
    { name: "three people play a whole game on a desktop", run: fullGame(browser, base, { players: 3, viewport: SIZES.desktop, seed: 23 }) },
    { name: "two people, a hard and an expert computer; blind reserve; resume", run: mixedTable(browser, base) },
    { name: "token rules, undo and returning tokens", run: tokenRules(browser, base) },
    { name: "reserving at the ten token limit", run: reserveAtLimit(browser, base) },
    { name: "choosing between two nobles, by keyboard", run: nobleChoice(browser, base) },
    { name: "final round and a shared win", run: ending(browser, base) },
    { name: "three computers of different levels finish a game", run: versusComputer(browser, base) },
  ];
  if (!process.env.BASE_URL) jobs.push({ name: "online screens against the mock store", run: onlineFlow(browser, base) });
  await runJobs(jobs);
  await browser.close();
});
