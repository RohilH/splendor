/**
 * Layout checks at every supported size: npm run test:layout
 * No page scrolling, nothing interactive clipped or covered, big enough targets.
 */
import { scenes } from "./fixtures";
import { chromium, openPage, runJobs, withServer } from "./harness";

const SIZES = [
  [360, 640], [390, 844], [844, 390], [667, 375], [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080],
  // Real browsers lose height to toolbars and widths vary.
  [320, 568], [390, 664], [740, 340], [932, 430], [820, 1180], [1180, 820], [1366, 768],
];

const audit = () => {
  const issues: string[] = [];
  const w = innerWidth;
  const h = innerHeight;
  const doc = document.documentElement;
  if (doc.scrollWidth > w || doc.scrollHeight > h) issues.push(`page overflows: ${doc.scrollWidth}x${doc.scrollHeight}`);
  const dialog = document.querySelector("dialog[open]");
  const scope = dialog ?? document.body;
  const name = (el: Element) => el.getAttribute("aria-label")?.slice(0, 40) || el.textContent?.slice(0, 40) || el.className;

  const scroller = (el: Element) => el.closest(".sheet-body, .page-body, .home");
  scope.querySelectorAll<HTMLElement>("button, input, a").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    const scrolls = scroller(el);
    if (r.left < -0.5 || r.right > w + 0.5) issues.push(`off to the side: ${name(el)} ${Math.round(r.left)}..${Math.round(r.right)}`);
    if (!scrolls || scrolls.classList.contains("home")) {
      if (r.top < -0.5 || r.bottom > h + 0.5) issues.push(`cut off: ${name(el)} ${Math.round(r.top)}..${Math.round(r.bottom)}`);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && !el.contains(hit) && !hit.contains(el)) issues.push(`covered: ${name(el)} by ${hit.className || hit.tagName}`);
    }
    if (el.matches(".button, .icon-button, .bank-token, .entry, .menu-item, .field, .discard-token, .discard-back") && (r.height < 43.5 || r.width < 40)) {
      issues.push(`small target: ${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  });
  // Text and counters that must never be cut.
  scope.querySelectorAll<HTMLElement>(".rival-counts, .bonus-strip, .holding .tokens, .face-cost, .noble-needs, .status-text, .hint, .button, .staging, .segmented label > span").forEach((el) => {
    if (el.getClientRects().length > 0 && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 3)) {
      issues.push(`content clipped: .${el.className} "${el.textContent?.slice(0, 30)}" ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`);
    }
  });
  // Rows must not run into each other.
  const areas = [...document.querySelectorAll<HTMLElement>(".table > [class*='area-'], .dock > *")].filter((el) => el.offsetWidth > 0);
  areas.forEach((a, i) =>
    areas.slice(i + 1).forEach((b) => {
      const p = a.getBoundingClientRect();
      const q = b.getBoundingClientRect();
      if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) {
        issues.push(`overlap: .${a.classList[0]} and .${b.classList[0]}`);
      }
    }),
  );
  const card = document.querySelector<HTMLElement>(".board .slot-card")?.getBoundingClientRect();
  if (card && !dialog && (card.width < 44 || card.height < 60)) issues.push(`tiny cards: ${card.width}x${card.height}`);
  return [...new Set(issues)];
};

await withServer(5311, async (base) => {
  const browser = await chromium.launch();
  const saves: Record<string, string> = scenes();
  const views: Array<[string, string, string | null, string[]]> = [
    ["home", "/", null, []],
    ["home with a saved game", "/", saves.late, []],
    ["setup", "/new/computer", null, [".add-seat", ".add-seat"]],
    ["opening", "/play", saves.start, []],
    ["middle", "/play", saves.mid, []],
    ["crowded", "/play", saves.late, []],
    ["crowded, shared screen", "/play", saves.pass, []],
    ["tokens chosen", "/play", saves.late, ["stage", "stage", "stage"]],
    ["returning tokens", "/play", saves.late, ["stage", "stage", "stage", ".staging .button-primary", ".discard-token", ".discard-token"]],
    ["card sheet", "/play", saves.late, ['[data-anchor="slot:3:3"] button']],
    ["rival sheet", "/play", saves.late, [".rival"]],
    ["menu", "/play", saves.late, [".area-menu"]],
    ["results", "/play", saves.over, ["wait"]],
  ];
  await runJobs(
    SIZES.map(([width, height]) => ({
      name: `${width}x${height}`,
      run: async () => {
        const { page, finish } = await openPage(browser, { viewport: { width, height }, reducedMotion: "reduce" });
        const found: string[] = [];
        await page.goto(`${base}/icons/icon.svg`);
        for (const [label, path, save, taps] of views) {
          await page.evaluate((s: string | null) => (s ? localStorage.setItem("fivestone.local-game", s) : localStorage.clear()), save);
          await page.goto(base + path);
          await page.locator(".table, .home, .page").first().waitFor();
          await page.evaluate(() => document.fonts.ready);
          for (const tap of taps) {
            if (tap === "wait") await page.locator(".results").waitFor();
            else await page.locator(tap === "stage" ? ".bank-token.is-open:not(.is-staged)" : tap).first().click();
          }
          await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
          await page.waitForTimeout(50);
          for (const issue of await page.evaluate(audit)) found.push(`${label}: ${issue}`);
        }
        await finish();
        if (found.length > 0) throw new Error(found.join("\n"));
      },
    })),
    6,
  );
  await browser.close();
});
