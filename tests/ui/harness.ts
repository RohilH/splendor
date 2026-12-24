import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/* eslint-disable @typescript-eslint/no-explicit-any */
const require = createRequire(import.meta.url);

/** The machine's own Playwright; override with PLAYWRIGHT=/path/to/playwright. */
export const { chromium } = (() => {
  for (const name of [process.env.PLAYWRIGHT, "playwright", "/opt/node22/lib/node_modules/playwright"]) {
    try {
      if (name) return require(name);
    } catch {
      // Try the next location.
    }
  }
  throw new Error("Playwright not found. Install it or set PLAYWRIGHT to its path.");
})() as { chromium: any };

const root = fileURLToPath(new URL("../..", import.meta.url));

/** Uses BASE_URL when given; otherwise runs a dev server for the test's lifetime. */
export const withServer = async (port: number, run: (base: string) => Promise<void>) => {
  if (process.env.BASE_URL) return run(process.env.BASE_URL.replace(/\/$/, ""));
  const base = `http://localhost:${port}`;
  const server: ChildProcess = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", String(port), "--strictPort"], { cwd: root, stdio: "ignore" });
  try {
    for (let i = 0; ; i += 1) {
      const up = await fetch(base).then((r) => r.ok, () => false);
      if (up) break;
      if (i > 120 || server.exitCode !== null) throw new Error(`Dev server did not start on port ${port}.`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await run(base);
  } finally {
    server.kill();
  }
};

/** Run jobs with a few pages at once and report every failure. */
export const runJobs = async (jobs: Array<{ name: string; run: () => Promise<void> }>, lanes = 4) => {
  const failures: string[] = [];
  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const started = Date.now();
        try {
          await job.run();
          console.log(`  ok    ${job.name} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
        } catch (error) {
          failures.push(job.name);
          console.log(`  FAIL  ${job.name}\n        ${String(error instanceof Error ? error.message : error).split("\n").slice(0, 12).join("\n        ")}`);
        }
      }
    }),
  );
  console.log(failures.length === 0 ? `\nAll ${jobs.length} passed.` : `\n${failures.length} of ${jobs.length} failed.`);
  if (failures.length > 0) process.exitCode = 1;
};

/** A page that fails its test on any console error or uncaught exception. */
export const openPage = async (browser: any, options: Record<string, unknown> = {}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  // tsx wraps named functions in a helper that page.evaluate code then expects.
  await context.addInitScript("globalThis.__name = (fn) => fn");
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const problems: string[] = [];
  page.on("console", (m: any) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e: Error) => problems.push(e.message));
  return {
    page,
    finish: async () => {
      await context.close();
      if (problems.length > 0) throw new Error(`Console errors: ${problems.join(" | ")}`);
    },
  };
};
