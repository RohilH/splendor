// Runs before the local Worker starts: makes sure .dev.vars has a secret and
// that the assets directory exists (it is empty until `npm run build`).
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const vars = new URL(".dev.vars", root);

if (!existsSync(vars)) {
  const example = readFileSync(new URL(".dev.vars.example", root), "utf8");
  writeFileSync(vars, example.replace("replace-me", randomBytes(48).toString("base64url")));
  console.log("Created .dev.vars with a random local SESSION_SECRET.");
}
mkdirSync(new URL("dist", root), { recursive: true });
