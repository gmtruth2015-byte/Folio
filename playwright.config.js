import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL: "http://127.0.0.1:1432",
    channel: process.env.FOLIO_TEST_BROWSER || undefined,
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 1432 --strictPort",
    url: "http://127.0.0.1:1432",
    reuseExistingServer: false,
  },
});
