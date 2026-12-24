// Minimal check that the built site works in a real browser, including the
// Content-Security-Policy. To be extended for the final UI.
import { createRequire } from "node:module";
import { assert, LocalWorker, runSuite, waitFor } from "./lib.mjs";

// Playwright is not a dependency; use a global install.
const { chromium } = createRequire(import.meta.url)("playwright");

const server = new LocalWorker(8730);
const problems = [];
let browser;

const openPage = async (path = "/") => {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto(server.url + path);
  return page;
};

const signIn = async (page, name) => {
  await page.getByRole("button", { name: "Play Online Multiplayer" }).click();
  await page.getByRole("textbox").first().fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText(`Playing as ${name}`).waitFor();
};

await runSuite("browser", server, {
  "invite links load the site": async () => {
    browser = await chromium.launch();
    const page = await openPage("/r/ABC234");
    await page.getByRole("button").first().waitFor();
  },

  "two browsers meet in a room, play, and survive a reload": async () => {
    const ann = await openPage();
    await signIn(ann, "Ann");
    await ann.getByRole("button", { name: "Create New Room" }).click();
    const roomLabel = await ann.getByText(/^Room:/).first().textContent();
    const code = roomLabel.match(/[A-Z0-9]{6}/)[0];

    const bea = await openPage();
    await signIn(bea, "Bea");
    await bea.getByText(code).waitFor();
    await bea.getByPlaceholder("Enter room code").fill(code);
    await bea.getByRole("button", { name: "Join Room" }).click();
    await ann.getByText("Bea").waitFor();
    await ann.getByRole("button", { name: "Start Game" }).click();

    const turnText = (page) => page.getByText(/Your Turn|Waiting for/).first();
    for (const page of [ann, bea]) await turnText(page).waitFor();
    const active = await waitFor(async () => {
      for (const page of [ann, bea]) if (await page.getByText("Your Turn").count()) return page;
      return null;
    }, "somebody's turn");
    await active.getByRole("button", { name: "End Turn" }).click();
    await active.getByText(/Waiting for/).first().waitFor();

    await active.reload();
    await active.getByRole("button", { name: "Play Online Multiplayer" }).click();
    await active.getByText(/Waiting for/).first().waitFor();
  },

  "no console errors or blocked resources": async () => {
    assert(problems.length === 0, `browser reported: ${problems.join("\n")}`);
  },
});
await browser?.close();
