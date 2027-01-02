// Runs the same checks as the pull request workflow, all at once. See docs/adr/0013.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const full = process.argv.includes("--full");
const cwd = fileURLToPath(new URL("..", import.meta.url));
const env = { ...process.env };

if (!env.CHROME_BIN) {
  const { chromium } = await import("@playwright/test");
  const bundled = chromium.executablePath();
  if (existsSync(bundled)) env.CHROME_BIN = bundled;
}

function run(script) {
  const start = Date.now();
  return new Promise((resolve) => {
    let output = "";
    const child = spawn(`pnpm run ${script}`, { cwd, env, shell: true });
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", (error) => (output += error.stack));
    child.on("close", (code) => {
      const ok = code === 0;
      const seconds = Math.round((Date.now() - start) / 1000);
      if (!ok) console.log(output);
      console.log(`${ok ? "ok  " : "FAIL"} ${script} (${seconds}s)`);
      resolve(ok);
    });
  });
}

const scripts = ["fmt:check", "lint", "test:scripts", "test:ci"];
if (full) scripts.push("e2e");

const results = await Promise.all(scripts.map(run));
process.exitCode = results.every(Boolean) ? 0 : 1;
