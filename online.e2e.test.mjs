// Runs the online end-to-end suites in parallel, each with its own local
// Worker. Pick some with: node online.e2e.test.mjs games browser
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ALL = ["games", "resilience", "browser"];
const suites = process.argv.length > 2 ? process.argv.slice(2) : ALL;

const run = (suite) =>
  new Promise((resolve) => {
    if (!ALL.includes(suite)) {
      console.error(`Unknown suite "${suite}". Available: ${ALL.join(", ")}`);
      resolve(1);
      return;
    }
    const file = fileURLToPath(new URL(`worker/e2e/${suite}.mjs`, import.meta.url));
    spawn(process.execPath, [file], { stdio: "inherit" }).on("exit", (code) => resolve(code ?? 1));
  });

const codes = await Promise.all(suites.map(run));
process.exitCode = codes.some((code) => code !== 0) ? 1 : 0;
