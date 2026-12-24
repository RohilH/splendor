/** Screenshots for reviewing the design: npx tsx tests/ui/shots.ts <outDir> <scene,...> [size,...] [scale] */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { scenes } from "./fixtures";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ?? "/opt/node22/lib/node_modules/playwright");
const BASE = process.env.BASE_URL ?? "http://localhost:5300";
const [, , out, sceneArg, sizeArg, scale = "1"] = process.argv;
const SIZES = "360x640,390x844,844x390,667x375,768x1024,1024x768,1280x720,1440x900,1920x1080";
mkdirSync(out, { recursive: true });

const saves: Record<string, string> = scenes();
const jobs = sceneArg.split(",").flatMap((scene) => (sizeArg || SIZES).split(",").map((size) => ({ scene, size })));
const browser = await chromium.launch();

/** scene = save[:action] or a path starting with "/" */
const shoot = async ({ scene, size }: { scene: string; size: string }) => {
  const [width, height] = size.split("x").map(Number);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(scale) });
  page.on("console", (m: { type(): string; text(): string }) => m.type() === "error" && console.log(scene, size, m.text()));
  page.on("pageerror", (e: Error) => console.log(scene, size, e.message));
  const [base, action] = scene.split(":");
  if (saves[base]) await page.addInitScript((s: string) => localStorage.setItem("fivestone.local-game", s), saves[base]);
  await page.goto(BASE + (base.startsWith("/") ? base : "/play"));
  await page.waitForTimeout(base === "over" ? 3400 : 1300);
  const click = (selector: string) => page.locator(selector).first().click({ force: true, timeout: 5000 });
  if (action === "stage") for (let i = 0; i < 3; i += 1) await click('.bank-token.is-open:not(.is-staged)');
  if (action === "card") await click('[data-anchor="slot:2:1"] button');
  if (action === "deck") await click('[data-anchor="deck:2"]');
  if (action === "rival") await click(".rival");
  if (action === "noble") await click(".nobles button");
  if (action === "menu") await click(".area-menu");
  if (action === "log") await click(".area-log");
  if (action === "gold") await click('button[aria-label^="Gold,"]');
  if (action === "discard") {
    for (let i = 0; i < 3; i += 1) await click(".bank-token.is-open:not(.is-staged)");
    await click(".staging .button-primary");
  }
  if (action?.startsWith("text=")) await page.getByRole("button", { name: action.slice(5) }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${scene.replace(/[^a-z0-9]+/gi, "_")}-${size}.png` });
  await page.close();
};
await Promise.all([0, 1, 2].map(async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await shoot(job); }));
await browser.close();
