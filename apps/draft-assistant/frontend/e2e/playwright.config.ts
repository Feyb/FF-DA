import { defineConfig, devices } from "@playwright/test";

// A random port, so that several worktrees can run side by side. Workers load this file again
// and get the port from the environment.
const port = (process.env["E2E_PORT"] ??= String(20_000 + Math.floor(Math.random() * 20_000)));
const baseURL = `http://localhost:${port}/FF-DA/`;
const onCi = !!process.env["CI"];

export default defineConfig({
  testDir: ".",
  outputDir: "../test-results",
  fullyParallel: true,
  forbidOnly: onCi,
  retries: onCi ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "../playwright-report" }]],
  // The Trades page calculates its suggestions for seconds on a busy machine.
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    actionTimeout: 10_000,
    ...devices["Desktop Chrome"],
    serviceWorkers: "block",
    colorScheme: "light",
    locale: "en-US",
    timezoneId: "UTC",
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    {
      name: "phone",
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
  webServer: {
    command: `node serve-dist.mjs ${port}`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
